-- =============================================================================
-- MPAVS Migration 3: public verification, coupon generation and expiry
-- All sensitive logic runs here, on the backend, as SECURITY DEFINER functions.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Secrets held in Supabase Vault (encrypted at rest). Generated once per database.
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'mpavs_coupon_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'mpavs_coupon_key',
      'Symmetric key used to encrypt MPAVS coupon codes at rest');
  end if;
  if not exists (select 1 from vault.secrets where name = 'mpavs_hash_pepper') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'mpavs_hash_pepper',
      'Pepper used when hashing client network addresses and tokens');
  end if;
end $$;

create or replace function private.secret(p_name text) returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_name
$$;
revoke execute on function private.secret(text) from public, authenticated, anon;

create or replace function private.sha256_hex(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(p, 'sha256'), 'hex')
$$;

-- -----------------------------------------------------------------------------
-- Normalisation and matching
-- -----------------------------------------------------------------------------

-- Service numbers: upper case, all whitespace removed.
create or replace function public.normalize_service_number(p text) returns text
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p, ''), '\s+', '', 'g'))
$$;

-- Names: upper case, full stops and commas treated as spaces, repeated spaces collapsed.
create or replace function public.normalize_name(p text) returns text
language sql immutable set search_path = '' as $$
  select upper(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '[.,]', ' ', 'g'), '\s+', ' ', 'g')))
$$;

-- Same name tokens, sorted, so "MUSA IBRAHIM" matches "IBRAHIM MUSA".
create or replace function private.name_tokens_sorted(p text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(t, ' ' order by t), '')
  from unnest(string_to_array(public.normalize_name(p), ' ')) as t
  where t <> ''
$$;

create or replace function private.name_matches(p_submitted text, p_stored text, p_any_order boolean)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when public.normalize_name(p_submitted) = '' then false
    when public.normalize_name(p_submitted) = public.normalize_name(p_stored) then true
    when p_any_order then private.name_tokens_sorted(p_submitted) = private.name_tokens_sorted(p_stored)
    else false
  end
$$;

grant execute on function public.normalize_service_number(text), public.normalize_name(text) to authenticated;

-- Keep stored service numbers and names in canonical form.
create or replace function private.personnel_normalize() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.service_number := public.normalize_service_number(new.service_number);
  new.full_name := regexp_replace(btrim(new.full_name), '\s+', ' ', 'g');
  new.rank := regexp_replace(btrim(new.rank), '\s+', ' ', 'g');
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end $$;

create trigger personnel_normalize before insert or update on public.personnel
  for each row execute function private.personnel_normalize();

-- -----------------------------------------------------------------------------
-- Client fingerprint for rate limiting: salted hash of the caller's IP address.
-- The raw address is never stored.
-- -----------------------------------------------------------------------------
create or replace function private.client_hash() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  ip text;
begin
  ip := coalesce(
    h ->> 'cf-connecting-ip',
    btrim(split_part(h ->> 'x-forwarded-for', ',', 1)),
    h ->> 'x-real-ip',
    'unknown'
  );
  return left(private.sha256_hex(ip || ':' || coalesce(private.secret('mpavs_hash_pepper'), '')), 32);
end $$;

create or replace function private.user_agent() returns text
language sql stable set search_path = '' as $$
  select left(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'user-agent', ''), 200)
$$;

-- -----------------------------------------------------------------------------
-- Coupon helpers
-- -----------------------------------------------------------------------------
-- 32-character alphabet without look-alike characters (no 0/O, 1/I).
create or replace function private.random_code(p_len integer) returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea := extensions.gen_random_bytes(p_len);
  r text := '';
begin
  for i in 0 .. p_len - 1 loop
    r := r || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);   -- 256 is a multiple of 32: no bias
  end loop;
  return r;
end $$;

create or replace function private.decrypt_code(p bytea) returns text
language sql stable security definer set search_path = '' as $$
  select extensions.pgp_sym_decrypt(p, private.secret('mpavs_coupon_key'))
$$;
revoke execute on function private.decrypt_code(bytea) from public, authenticated, anon;

-- Mark coupons past their expiry date as expired. Safe to call often.
create or replace function private.expire_due_coupons() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.coupons
     set status = 'expired', status_changed_at = now(), status_reason = 'Expiry date reached'
   where status = 'generated' and expires_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Public, display-safe JSON for a coupon (includes the code: only returned to the verified holder).
create or replace function private.coupon_public_json(c public.coupons, p public.personnel) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'reference',       c.reference,
    'code',            private.decrypt_code(c.code_encrypted),
    'status',          c.status,
    'generated_at',    c.generated_at,
    'expires_at',      c.expires_at,
    'usage_limit',     c.usage_limit,
    'full_name',       p.full_name,
    'rank',            p.rank,
    'service',         p.service,
    'service_name',    (select s.name from public.services s where s.code = p.service),
    'service_number',  p.service_number,
    'is_test_data',    c.is_test_data
  )
$$;

-- -----------------------------------------------------------------------------
-- Public configuration (safe to show to anyone)
-- -----------------------------------------------------------------------------
create or replace function public.get_public_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'portal_enabled',            coalesce(private.setting_bool('verification_portal_enabled'), true),
    'coupon_generation_enabled', coalesce(private.setting_bool('coupon_generation_enabled'), true),
    'coupon_expiry_days',        private.setting_int('coupon_expiry_days'),
    'eligible_services',         coalesce(private.setting('eligible_services'), '[]'::jsonb)
  )
$$;

-- -----------------------------------------------------------------------------
-- PUBLIC: verify personnel details
-- Returns a status and, on success, a short-lived single-use token for coupon generation.
-- Deliberately does not say whether it was the name or the service number that failed.
-- -----------------------------------------------------------------------------
create or replace function public.verify_personnel(p_full_name text, p_service_number text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sn       text := public.normalize_service_number(left(coalesce(p_service_number, ''), 60));
  v_name_raw text := left(btrim(coalesce(p_full_name, '')), 160);
  v_client   text := private.client_hash();
  v_ua       text := private.user_agent();
  v_p        public.personnel;
  v_outcome  public.verification_outcome;
  v_req_id   uuid;
  v_token    text;
  v_expires  timestamptz;
  v_coupon   public.coupons;
  v_eligible jsonb := coalesce(private.setting('eligible_services'), '[]'::jsonb);
begin
  -- 1. Portal open?
  if not coalesce(private.setting_bool('verification_portal_enabled'), true) then
    v_outcome := 'portal_closed';
  -- 2. Rate limit per client network address
  elsif (select count(*) from public.verification_requests
          where client_hash = v_client and created_at > now() - interval '1 hour')
        >= coalesce(private.setting_int('verification_ip_limit_per_hour'), 10) then
    v_outcome := 'rate_limited';
  -- 3. Input validation
  elsif char_length(public.normalize_name(v_name_raw)) not between 3 and 150
        or v_name_raw ~ '[<>{}\[\]\\;=$`|]'
        or v_sn !~ '^[A-Z0-9][A-Z0-9/\-]{2,29}$' then
    v_outcome := 'invalid_input';
  -- 4. Lock out a service number after repeated failures (prevents name guessing)
  elsif (select count(*) from public.verification_requests
          where submitted_service_number = v_sn and created_at > now() - interval '1 hour'
            and outcome in ('name_mismatch', 'not_found'))
        >= coalesce(private.setting_int('verification_sn_fail_limit_per_hour'), 5) then
    v_outcome := 'rate_limited';
  else
    select * into v_p from public.personnel where service_number = v_sn;
    if not found then
      v_outcome := 'not_found';
    elsif not private.name_matches(v_name_raw, v_p.full_name,
                                   coalesce(private.setting_bool('verification_name_any_order'), true)) then
      v_outcome := 'name_mismatch';
    elsif v_p.status = 'suspended' then
      v_outcome := 'suspended';
    elsif v_p.status = 'inactive' then
      v_outcome := 'inactive';
    elsif not (v_eligible ? v_p.service::text) then
      v_outcome := 'service_not_eligible';
    else
      v_outcome := 'success';
    end if;
  end if;

  insert into public.verification_requests
    (submitted_service_number, submitted_name, personnel_id, service, outcome, client_hash, user_agent)
  values (
    left(v_sn, 40), left(v_name_raw, 160),
    case when v_outcome in ('success', 'suspended', 'inactive', 'service_not_eligible') then v_p.id end,
    case when v_p.id is not null then v_p.service end,
    v_outcome, v_client, v_ua
  )
  returning id into v_req_id;

  if v_outcome <> 'success' then
    -- Collapse not_found and name_mismatch into one public answer.
    return jsonb_build_object('status',
      case when v_outcome in ('not_found', 'name_mismatch', 'invalid_input') then 'not_verified'
           else v_outcome::text end);
  end if;

  -- Success: issue a single-use token (only its hash is stored)
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_expires := now() + make_interval(mins => coalesce(private.setting_int('verification_token_minutes'), 15));
  insert into public.verification_tokens (token_hash, verification_request_id, personnel_id, expires_at)
  values (private.sha256_hex(v_token), v_req_id, v_p.id, v_expires);

  perform private.expire_due_coupons();
  select * into v_coupon from public.coupons
   where personnel_id = v_p.id and status = 'generated' and expires_at > now()
   order by generated_at desc limit 1;

  return jsonb_build_object(
    'status', 'success',
    'token', v_token,
    'token_expires_at', v_expires,
    'coupon_generation_enabled', coalesce(private.setting_bool('coupon_generation_enabled'), true),
    'personnel', jsonb_build_object(
      'full_name', v_p.full_name,
      'rank', v_p.rank,
      'service', v_p.service,
      'service_name', (select name from public.services where code = v_p.service),
      'service_number', v_p.service_number,
      'is_test_data', v_p.is_test_data
    ),
    'has_active_coupon', v_coupon.id is not null
  );
end $$;

-- -----------------------------------------------------------------------------
-- PUBLIC: generate a coupon using a verification token
-- -----------------------------------------------------------------------------
create or replace function public.generate_coupon(p_token text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_t        public.verification_tokens;
  v_p        public.personnel;
  v_c        public.coupons;
  v_code     text;
  v_hash     text;
  v_ref      text;
  v_active   integer;
  v_period   integer;
  v_last     timestamptz;
  v_next     timestamptz;
  v_max_active integer := greatest(coalesce(private.setting_int('coupon_max_active'), 1), 1);
  v_max_period integer := coalesce(private.setting_int('coupon_max_per_period'), 0);
  v_period_days integer := coalesce(private.setting_int('coupon_period_days'), 365);
  v_cooldown integer := coalesce(private.setting_int('coupon_cooldown_hours'), 0);
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'invalid_token');
  end if;

  select * into v_t from public.verification_tokens
   where token_hash = private.sha256_hex(p_token) for update;
  if not found or v_t.used_at is not null or v_t.expires_at <= now() then
    return jsonb_build_object('status', 'invalid_token');
  end if;

  -- Lock the personnel row so two simultaneous requests cannot both issue a coupon.
  select * into v_p from public.personnel where id = v_t.personnel_id for update;
  if not found or v_p.status <> 'active'
     or not (coalesce(private.setting('eligible_services'), '[]'::jsonb) ? v_p.service::text) then
    return jsonb_build_object('status', 'not_eligible');
  end if;

  perform private.expire_due_coupons();

  -- Existing active coupon(s)
  select count(*) into v_active from public.coupons
   where personnel_id = v_p.id and status = 'generated' and expires_at > now();
  if v_active >= v_max_active then
    select * into v_c from public.coupons
     where personnel_id = v_p.id and status = 'generated' and expires_at > now()
     order by generated_at desc limit 1;
    return jsonb_build_object('status', 'existing', 'coupon', private.coupon_public_json(v_c, v_p));
  end if;

  if not coalesce(private.setting_bool('coupon_generation_enabled'), true) then
    return jsonb_build_object('status', 'generation_disabled');
  end if;

  -- Cool-down since last coupon (cancelled / revoked coupons do not count)
  select max(generated_at) into v_last from public.coupons
   where personnel_id = v_p.id and status not in ('cancelled', 'revoked');
  if v_cooldown > 0 and v_last is not null and v_last > now() - make_interval(hours => v_cooldown) then
    v_next := v_last + make_interval(hours => v_cooldown);
    perform private.audit('coupon.generate', 'personnel', v_p.service_number, v_p.service, 'failure',
      jsonb_build_object('reason', 'cooldown', 'next_allowed_at', v_next));
    return jsonb_build_object('status', 'cooldown', 'next_allowed_at', v_next);
  end if;

  -- Per-period limit
  if v_max_period > 0 then
    select count(*), min(generated_at) into v_period, v_last from (
      select generated_at from public.coupons
       where personnel_id = v_p.id and status not in ('cancelled', 'revoked')
         and generated_at > now() - make_interval(days => v_period_days)
       order by generated_at desc
    ) x;
    if v_period >= v_max_period then
      v_next := v_last + make_interval(days => v_period_days);
      perform private.audit('coupon.generate', 'personnel', v_p.service_number, v_p.service, 'failure',
        jsonb_build_object('reason', 'period_limit', 'next_allowed_at', v_next));
      return jsonb_build_object('status', 'limit_reached', 'next_allowed_at', v_next);
    end if;
  end if;

  -- Generate a unique, hard-to-guess code: MPV-XXXX-XXXX-XXXX (60 bits of randomness)
  loop
    v_code := 'MPV-' || private.random_code(4) || '-' || private.random_code(4) || '-' || private.random_code(4);
    v_hash := private.sha256_hex(v_code);
    exit when not exists (select 1 from public.coupons where code_hash = v_hash);
  end loop;

  v_ref := 'MPAVS-' || to_char(now(), 'YY') || '-' || v_p.service::text || '-'
           || lpad(nextval('public.coupon_reference_seq')::text, 6, '0');

  insert into public.coupons (reference, code_hash, code_encrypted, code_hint, personnel_id, service,
                              verification_request_id, expires_at, usage_limit, is_test_data)
  values (
    v_ref, v_hash,
    extensions.pgp_sym_encrypt(v_code, private.secret('mpavs_coupon_key'), 'cipher-algo=aes256'),
    'MPV-••••-••••-' || right(v_code, 4),
    v_p.id, v_p.service, v_t.verification_request_id,
    now() + make_interval(days => greatest(coalesce(private.setting_int('coupon_expiry_days'), 30), 1)),
    greatest(coalesce(private.setting_int('coupon_usage_limit'), 1), 1),
    v_p.is_test_data
  )
  returning * into v_c;

  update public.verification_tokens set used_at = now() where token_hash = v_t.token_hash;

  perform private.audit('coupon.generate', 'coupon', v_c.reference, v_c.service, 'success',
    jsonb_build_object('service_number', v_p.service_number, 'expires_at', v_c.expires_at));

  return jsonb_build_object('status', 'generated', 'coupon', private.coupon_public_json(v_c, v_p));
end $$;

-- Public functions: callable by anyone (they enforce their own rules).
grant execute on function public.get_public_config() to anon, authenticated;
grant execute on function public.verify_personnel(text, text) to anon, authenticated;
grant execute on function public.generate_coupon(text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Scheduled housekeeping (pg_cron): expire coupons and purge old tokens hourly.
-- -----------------------------------------------------------------------------
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('mpavs-expire-coupons', '5 * * * *', 'select private.expire_due_coupons()');
  perform cron.schedule('mpavs-purge-tokens', '15 * * * *',
    $q$delete from public.verification_tokens where expires_at < now() - interval '1 day'$q$);
exception when others then
  raise notice 'pg_cron not available (%). Coupons are still expired on every read.', sqlerrm;
end $$;
