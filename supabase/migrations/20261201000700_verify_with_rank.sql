-- =============================================================================
-- MPAVS Migration 7: verification requires rank as well as name and service number.
-- Rank comparison ignores capitals, spaces, full stops and hyphens
-- ("maj gen", "Maj. Gen" and "MAJGEN" all match a record stored as "Maj Gen").
-- A wrong rank is treated exactly like a wrong name (same public answer, same lockout).
-- =============================================================================

create or replace function private.normalize_rank(p text) returns text
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p, ''), '[\s.\-]+', '', 'g'))
$$;

create or replace function public.verify_personnel(p_full_name text, p_service_number text, p_rank text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sn       text := public.normalize_service_number(left(coalesce(p_service_number, ''), 60));
  v_name_raw text := left(btrim(coalesce(p_full_name, '')), 160);
  v_rank_raw text := left(btrim(coalesce(p_rank, '')), 60);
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
        or private.normalize_rank(v_rank_raw) = ''
        or v_rank_raw ~ '[<>{}\[\]\\;=$`|]'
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
                                   coalesce(private.setting_bool('verification_name_any_order'), true))
          or private.normalize_rank(v_rank_raw) <> private.normalize_rank(v_p.rank) then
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
    left(v_sn, 40), left(btrim(v_rank_raw || ' ' || v_name_raw), 160),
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

-- The two-argument version no longer applies; nobody may call it.
revoke execute on function public.verify_personnel(text, text) from public, anon, authenticated;
grant execute on function public.verify_personnel(text, text, text) to anon, authenticated;
revoke execute on function public.verify_personnel(text, text, text) from public;
