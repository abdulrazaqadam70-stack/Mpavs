-- =============================================================================
-- MPAVS Migration 2: role-based access control helpers and Row Level Security
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Lock down default privileges. Supabase grants broad defaults to the anon and
-- authenticated roles; MPAVS grants only what each role needs, explicitly.
-- -----------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated, public;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;
alter default privileges in schema private revoke execute on functions from public;

grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- Settings helpers
-- -----------------------------------------------------------------------------
create or replace function private.setting(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from public.system_settings where key = p_key
$$;

create or replace function private.setting_int(p_key text) returns integer
language sql stable security definer set search_path = '' as $$
  select (value #>> '{}')::integer from public.system_settings where key = p_key
$$;

create or replace function private.setting_bool(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (value #>> '{}')::boolean from public.system_settings where key = p_key
$$;

-- -----------------------------------------------------------------------------
-- Identity helpers
-- -----------------------------------------------------------------------------

-- The calling administrator, only if active. Does not check MFA.
create or replace function private.current_admin() returns public.admin_users
language sql stable security definer set search_path = '' as $$
  select a.* from public.admin_users a where a.id = auth.uid() and a.is_active
$$;

-- TRUE when the caller is an active administrator who has satisfied MFA policy.
create or replace function private.admin_ok() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  a public.admin_users;
begin
  select * into a from public.admin_users where id = auth.uid() and is_active;
  if not found then
    return false;
  end if;
  if a.mfa_required and coalesce(private.setting_bool('require_admin_mfa'), true) then
    return coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
  end if;
  return true;
end $$;

create or replace function private.is_dhq() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.admin_ok() and exists (
    select 1 from public.admin_users where id = auth.uid() and role = 'dhq_super_admin'
  )
$$;

-- May the caller VIEW records of service s?
create or replace function private.can_view_service(s public.service_code) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.admin_ok() and exists (
    select 1 from public.admin_users a
    where a.id = auth.uid()
      and (a.role = 'dhq_super_admin' or a.service is null or a.service = s)
  )
$$;

-- May the caller CHANGE records of service s? (DHQ, or the Service's own administrator)
create or replace function private.can_manage_service(s public.service_code) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.admin_ok() and exists (
    select 1 from public.admin_users a
    where a.id = auth.uid()
      and (a.role = 'dhq_super_admin' or (a.role = 'service_admin' and a.service = s))
  )
$$;

-- The service scope of the caller: NULL means all Services.
create or replace function private.admin_scope() returns public.service_code
language sql stable security definer set search_path = '' as $$
  select case when a.role = 'dhq_super_admin' then null else a.service end
  from public.admin_users a where a.id = auth.uid() and a.is_active
$$;

grant execute on function private.admin_ok(), private.is_dhq(),
  private.can_view_service(public.service_code), private.can_manage_service(public.service_code),
  private.admin_scope(), private.current_admin() to authenticated;

-- -----------------------------------------------------------------------------
-- Audit helper (internal; only called from SECURITY DEFINER functions)
-- -----------------------------------------------------------------------------
create or replace function private.audit(
  p_action text, p_entity_type text, p_entity_ref text, p_service public.service_code,
  p_outcome text, p_details jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users;
begin
  select * into a from public.admin_users where id = auth.uid();
  insert into public.audit_logs (actor_id, actor_label, actor_role, action, entity_type, entity_ref, service, outcome, details)
  values (
    a.id,
    coalesce(a.email, case when auth.uid() is null then 'public' else 'unknown' end),
    case when a.id is null then null
         when a.role = 'service_admin' then 'service_admin:' || a.service::text
         else a.role::text end,
    p_action, p_entity_type, p_entity_ref, p_service, p_outcome, coalesce(p_details, '{}'::jsonb)
  );
end $$;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.services              enable row level security;
alter table public.admin_users           enable row level security;
alter table public.personnel             enable row level security;
alter table public.upload_batches        enable row level security;
alter table public.verification_requests enable row level security;
alter table public.verification_tokens   enable row level security;
alter table public.coupons               enable row level security;
alter table public.coupon_redemptions    enable row level security;
alter table public.audit_logs            enable row level security;
alter table public.system_settings       enable row level security;


-- services: any authenticated admin can read the reference list
create policy services_read on public.services for select to authenticated using (true);

-- admin_users: each admin reads their own row (even before MFA, so the app can route them);
-- DHQ reads all.
create policy admin_users_self on public.admin_users for select to authenticated
  using (id = auth.uid());
create policy admin_users_dhq on public.admin_users for select to authenticated
  using (private.is_dhq());

-- personnel: read within scope. All writes go through audited functions.
create policy personnel_read on public.personnel for select to authenticated
  using (private.can_view_service(service));

-- upload batches: read within scope
create policy upload_batches_read on public.upload_batches for select to authenticated
  using (private.can_view_service(service));

-- verification requests: read within scope (unmatched requests, which have no service, are DHQ / all-Service officers only)
create policy verification_requests_read on public.verification_requests for select to authenticated
  using (
    case when service is null then (private.admin_ok() and private.admin_scope() is null)
         else private.can_view_service(service) end
  );

-- verification tokens: never readable through the API (no policy).

-- coupons and redemptions: read within scope
create policy coupons_read on public.coupons for select to authenticated
  using (private.can_view_service(service));
create policy coupon_redemptions_read on public.coupon_redemptions for select to authenticated
  using (exists (select 1 from public.coupons c where c.id = coupon_id and private.can_view_service(c.service)));

-- audit logs: DHQ only
create policy audit_logs_read on public.audit_logs for select to authenticated
  using (private.is_dhq());

-- settings: any admin who passed MFA may read
create policy system_settings_read on public.system_settings for select to authenticated
  using (private.admin_ok());

-- -----------------------------------------------------------------------------
-- Table privileges for the authenticated role (read-only; RLS filters rows).
-- The anon (public) role gets NO table access at all.
-- -----------------------------------------------------------------------------
grant select on public.services, public.admin_users, public.personnel, public.upload_batches,
  public.verification_requests, public.coupon_redemptions, public.audit_logs, public.system_settings
  to authenticated;

-- Coupons: never expose the encrypted code or its hash, even to administrators.
grant select (id, reference, code_hint, personnel_id, service, verification_request_id, status,
  generated_at, expires_at, usage_limit, usage_count, status_changed_at, status_changed_by,
  status_reason, is_test_data) on public.coupons to authenticated;
