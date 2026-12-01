-- =============================================================================
-- MPAVS: Military Personnel Air Travel Verification and Coupon Management System
-- Migration 1: core schema, types, relationships and constraints
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists supabase_vault;
create extension if not exists pg_trgm with schema extensions;

-- Helper schema for internal functions. It is NOT exposed through the REST API.
create schema if not exists private;
revoke all on schema private from public;

-- -----------------------------------------------------------------------------
-- Enumerated types
-- -----------------------------------------------------------------------------
create type public.service_code as enum ('NA', 'NN', 'NAF');            -- Army, Navy, Air Force
create type public.personnel_status as enum ('active', 'inactive', 'suspended');
create type public.admin_role as enum ('dhq_super_admin', 'service_admin', 'verification_officer');
create type public.verification_outcome as enum (
  'success', 'not_found', 'name_mismatch', 'inactive', 'suspended',
  'service_not_eligible', 'rate_limited', 'invalid_input', 'portal_closed'
);
create type public.coupon_status as enum ('generated', 'redeemed', 'expired', 'cancelled', 'revoked');

-- -----------------------------------------------------------------------------
-- Services (reference table)
-- -----------------------------------------------------------------------------
create table public.services (
  code        public.service_code primary key,
  name        text not null unique,
  short_name  text not null unique,
  sort_order  smallint not null default 0
);

insert into public.services (code, name, short_name, sort_order) values
  ('NA',  'Nigerian Army',      'Army',      1),
  ('NN',  'Nigerian Navy',      'Navy',      2),
  ('NAF', 'Nigerian Air Force', 'Air Force', 3);

-- -----------------------------------------------------------------------------
-- Administrative users (linked 1:1 to Supabase Auth users)
-- -----------------------------------------------------------------------------
create table public.admin_users (
  id             uuid primary key references auth.users (id) on delete cascade,
  email          text not null unique,
  full_name      text not null check (char_length(full_name) between 2 and 120),
  rank_title     text check (rank_title is null or char_length(rank_title) <= 60),
  role           public.admin_role not null,
  service        public.service_code references public.services (code),
  is_active      boolean not null default true,
  mfa_required   boolean not null default true,
  created_at     timestamptz not null default now(),
  created_by     uuid references public.admin_users (id) on delete set null,
  updated_at     timestamptz not null default now(),
  last_login_at  timestamptz,
  -- DHQ administrators are not tied to a Service; Service administrators must be.
  constraint admin_service_scope check (
    (role = 'dhq_super_admin' and service is null)
    or (role = 'service_admin' and service is not null)
    or (role = 'verification_officer')
  )
);

-- -----------------------------------------------------------------------------
-- Central personnel database (serving personnel only)
-- -----------------------------------------------------------------------------
create table public.personnel (
  id              uuid primary key default gen_random_uuid(),
  service_number  text not null unique
                  check (service_number ~ '^[A-Z0-9][A-Z0-9/\-]{2,29}$'),
  full_name       text not null check (char_length(full_name) between 3 and 150),
  service         public.service_code not null references public.services (code),
  rank            text not null check (char_length(rank) between 2 and 60),
  status          public.personnel_status not null default 'active',
  status_reason   text check (status_reason is null or char_length(status_reason) <= 300),
  is_test_data    boolean not null default false,
  registered_at   timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.admin_users (id) on delete set null,
  updated_by      uuid references public.admin_users (id) on delete set null,
  upload_batch_id uuid
);
comment on column public.personnel.is_test_data is 'TRUE for invented sample records used for development and demonstration. Never genuine personnel.';

create index personnel_service_idx on public.personnel (service, status);
create index personnel_name_trgm_idx on public.personnel using gin (full_name extensions.gin_trgm_ops);
create index personnel_sn_trgm_idx on public.personnel using gin (service_number extensions.gin_trgm_ops);
create index personnel_registered_idx on public.personnel (registered_at desc);

-- -----------------------------------------------------------------------------
-- Bulk upload batches (import summaries and rejection reports)
-- -----------------------------------------------------------------------------
create table public.upload_batches (
  id             uuid primary key default gen_random_uuid(),
  service        public.service_code not null references public.services (code),
  file_name      text not null check (char_length(file_name) <= 255),
  mode           text not null check (mode in ('insert_only', 'upsert')),
  uploaded_by    uuid references public.admin_users (id) on delete set null,
  created_at     timestamptz not null default now(),
  total_rows     integer not null default 0,
  inserted_rows  integer not null default 0,
  updated_rows   integer not null default 0,
  rejected_rows  integer not null default 0,
  rejections     jsonb not null default '[]'::jsonb
);
create index upload_batches_service_idx on public.upload_batches (service, created_at desc);

alter table public.personnel
  add constraint personnel_upload_batch_fk foreign key (upload_batch_id)
  references public.upload_batches (id) on delete set null;

-- -----------------------------------------------------------------------------
-- Verification requests (every public verification attempt)
-- -----------------------------------------------------------------------------
create table public.verification_requests (
  id                         uuid primary key default gen_random_uuid(),
  created_at                 timestamptz not null default now(),
  submitted_service_number   text not null,
  submitted_name             text not null,
  personnel_id               uuid references public.personnel (id) on delete set null,
  service                    public.service_code references public.services (code),
  outcome                    public.verification_outcome not null,
  client_hash                text,               -- salted hash of client IP, never the raw IP
  user_agent                 text
);
create index verification_requests_created_idx on public.verification_requests (created_at desc);
create index verification_requests_client_idx on public.verification_requests (client_hash, created_at desc);
create index verification_requests_sn_idx on public.verification_requests (submitted_service_number, created_at desc);
create index verification_requests_service_idx on public.verification_requests (service, outcome, created_at desc);

-- Short-lived, single-use tokens issued after a successful verification.
-- Only a hash of the token is stored. A coupon can only be generated with a valid token.
create table public.verification_tokens (
  token_hash               text primary key,
  verification_request_id  uuid not null references public.verification_requests (id) on delete cascade,
  personnel_id             uuid not null references public.personnel (id) on delete cascade,
  created_at               timestamptz not null default now(),
  expires_at               timestamptz not null,
  used_at                  timestamptz
);
create index verification_tokens_expiry_idx on public.verification_tokens (expires_at);

-- -----------------------------------------------------------------------------
-- Coupons
-- -----------------------------------------------------------------------------
create sequence public.coupon_reference_seq start 1001;

create table public.coupons (
  id                       uuid primary key default gen_random_uuid(),
  reference                text not null unique,                 -- human reference, e.g. MPAVS-26-NA-001001
  code_hash                text not null unique,                 -- sha256 of the code, for future redemption lookups
  code_encrypted           bytea not null,                       -- code encrypted at rest (key held in Supabase Vault)
  code_hint                text not null,                        -- masked code for administrators, e.g. MPV-••••-••••-7KQ2
  personnel_id             uuid not null references public.personnel (id) on delete restrict,
  service                  public.service_code not null references public.services (code),
  verification_request_id  uuid references public.verification_requests (id) on delete set null,
  status                   public.coupon_status not null default 'generated',
  generated_at             timestamptz not null default now(),
  expires_at               timestamptz not null,
  usage_limit              integer not null check (usage_limit between 1 and 100),
  usage_count              integer not null default 0 check (usage_count >= 0),
  status_changed_at        timestamptz,
  status_changed_by        uuid references public.admin_users (id) on delete set null,
  status_reason            text check (status_reason is null or char_length(status_reason) <= 300),
  is_test_data             boolean not null default false,
  constraint coupon_usage_within_limit check (usage_count <= usage_limit),
  constraint coupon_expiry_after_generation check (expires_at > generated_at)
);
create index coupons_personnel_idx on public.coupons (personnel_id, status);
create index coupons_service_idx on public.coupons (service, status, generated_at desc);
create index coupons_generated_idx on public.coupons (generated_at desc);
create index coupons_expiry_idx on public.coupons (expires_at) where status = 'generated';

-- Redemption events: ready for a future Air Peace validation / redemption arrangement.
-- Today only DHQ can record a redemption manually; no airline integration exists.
create table public.coupon_redemptions (
  id                  uuid primary key default gen_random_uuid(),
  coupon_id           uuid not null references public.coupons (id) on delete restrict,
  redeemed_at         timestamptz not null default now(),
  source              text not null check (source in ('manual', 'airline_api')),
  external_reference  text check (external_reference is null or char_length(external_reference) <= 120),
  recorded_by         uuid references public.admin_users (id) on delete set null,
  notes               text check (notes is null or char_length(notes) <= 500)
);
create index coupon_redemptions_coupon_idx on public.coupon_redemptions (coupon_id);

-- -----------------------------------------------------------------------------
-- Audit trail (append-only)
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  actor_id     uuid references public.admin_users (id) on delete set null,
  actor_label  text not null,              -- email of the administrator, or 'public' / 'system'
  actor_role   text,
  action       text not null,              -- e.g. personnel.create, coupon.revoke
  entity_type  text,
  entity_ref   text,                       -- relevant record reference
  service      public.service_code,
  outcome      text not null check (outcome in ('success', 'failure')),
  details      jsonb not null default '{}'::jsonb
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_action_idx on public.audit_logs (action, created_at desc);
create index audit_logs_service_idx on public.audit_logs (service, created_at desc);

create or replace function private.audit_logs_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Audit log entries cannot be modified or deleted';
end $$;

create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function private.audit_logs_immutable();

-- -----------------------------------------------------------------------------
-- System settings
-- -----------------------------------------------------------------------------
create table public.system_settings (
  key          text primary key,
  value        jsonb not null,
  category     text not null check (category in ('coupon', 'verification', 'eligibility', 'security', 'notifications')),
  label        text not null,
  description  text not null,
  updated_at   timestamptz not null default now(),
  updated_by   uuid references public.admin_users (id) on delete set null
);

insert into public.system_settings (key, value, category, label, description) values
  ('coupon_expiry_days',          '30',   'coupon', 'Coupon expiry period (days)', 'Number of days a generated coupon remains valid.'),
  ('coupon_usage_limit',          '1',    'coupon', 'Coupon usage limit', 'Maximum number of times a coupon may be used, subject to the airline arrangement.'),
  ('coupon_generation_enabled',   'true', 'coupon', 'Coupon generation enabled', 'When switched off, verified personnel cannot generate new coupons.'),
  ('coupon_max_active',           '1',    'coupon', 'Active coupons per person', 'Maximum number of unexpired, unused coupons a person may hold at one time.'),
  ('coupon_max_per_period',       '6',    'coupon', 'Coupons per period', 'Maximum coupons a person may generate within the period below. 0 means no limit.'),
  ('coupon_period_days',          '365',  'coupon', 'Coupon period (days)', 'Rolling period used for the per-period coupon limit.'),
  ('coupon_cooldown_hours',       '24',   'coupon', 'Cool-down between coupons (hours)', 'Minimum time between two coupons for the same person. 0 means none.'),
  ('revoke_on_status_change',     'true', 'coupon', 'Revoke coupons on suspension', 'Automatically revoke unused coupons when a person is suspended or made inactive.'),
  ('verification_portal_enabled', 'true', 'verification', 'Public portal open', 'When switched off, the public verification portal shows a maintenance notice.'),
  ('verification_ip_limit_per_hour', '10', 'verification', 'Attempts per device per hour', 'Maximum verification attempts from one network address in an hour.'),
  ('verification_sn_fail_limit_per_hour', '5', 'verification', 'Failed attempts per service number per hour', 'Further attempts against a service number are blocked for an hour after this many failures.'),
  ('verification_name_any_order', 'true', 'verification', 'Accept names in any order', 'Accept the same names in a different order, for example surname first. Spelling must still match.'),
  ('verification_token_minutes',  '15',   'verification', 'Verification validity (minutes)', 'How long a successful verification remains valid for coupon generation.'),
  ('eligible_services',           '["NA","NN","NAF"]', 'eligibility', 'Eligible Services', 'Services whose active personnel may verify and generate coupons.'),
  ('require_admin_mfa',           'true', 'security', 'Require MFA for administrators', 'Administrators must complete authenticator-app verification before accessing data.'),
  ('export_row_limit',            '10000', 'security', 'Report export row limit', 'Maximum number of rows in a single Excel or PDF export.'),
  ('alert_failed_verifications_per_hour', '25', 'notifications', 'Failed verification alert threshold', 'Raise a dashboard alert when failed verifications in the last hour reach this number.'),
  ('alert_on_upload_rejections',  'true', 'notifications', 'Alert on rejected upload rows', 'Raise a dashboard alert when a bulk upload contains rejected rows.'),
  ('alert_expiring_coupons_days', '3',    'notifications', 'Expiring coupon alert window (days)', 'Highlight coupons that expire within this many days.');
