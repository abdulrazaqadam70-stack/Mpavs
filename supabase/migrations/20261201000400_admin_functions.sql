-- =============================================================================
-- MPAVS Migration 4: administrative functions (all audited, all authorised here)
-- =============================================================================

create or replace function private.require_admin() returns public.admin_users
language plpgsql stable security definer set search_path = '' as $$
declare a public.admin_users;
begin
  if not private.admin_ok() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  select * into a from public.admin_users where id = auth.uid();
  return a;
end $$;

create or replace function private.require_dhq() returns public.admin_users
language plpgsql stable security definer set search_path = '' as $$
declare a public.admin_users;
begin
  a := private.require_admin();
  if a.role <> 'dhq_super_admin' then
    raise exception 'Only DHQ Super Administrators can perform this action' using errcode = '42501';
  end if;
  return a;
end $$;

create or replace function private.require_manage(s public.service_code) returns public.admin_users
language plpgsql stable security definer set search_path = '' as $$
declare a public.admin_users;
begin
  a := private.require_admin();
  if not private.can_manage_service(s) then
    raise exception 'You can only manage personnel records of your own Service' using errcode = '42501';
  end if;
  return a;
end $$;

-- Validation of a single personnel record. Returns NULL when valid, otherwise a clear reason.
create or replace function private.personnel_problem(p_sn text, p_name text, p_rank text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(btrim(p_sn), '') = '' then return 'Service number is required'; end if;
  if public.normalize_service_number(p_sn) !~ '^[A-Z0-9][A-Z0-9/\-]{2,29}$' then
    return 'Service number must be 3 to 30 characters using letters, digits, "/" or "-"';
  end if;
  if coalesce(btrim(p_name), '') = '' then return 'Full name is required'; end if;
  if char_length(btrim(p_name)) not between 3 and 150 then return 'Full name must be 3 to 150 characters'; end if;
  if btrim(p_name) !~ '^[A-Za-z][A-Za-z .,''-]*$' then
    return 'Full name may contain only letters, spaces, full stops, commas, apostrophes and hyphens';
  end if;
  if coalesce(btrim(p_rank), '') = '' then return 'Rank is required'; end if;
  if char_length(btrim(p_rank)) not between 2 and 60 then return 'Rank must be 2 to 60 characters'; end if;
  if btrim(p_rank) !~ '^[A-Za-z][A-Za-z0-9 .()/''-]*$' then return 'Rank contains characters that are not allowed'; end if;
  return null;
end $$;

-- -----------------------------------------------------------------------------
-- Admin session events
-- -----------------------------------------------------------------------------
create or replace function public.admin_record_login() returns void
language plpgsql security definer set search_path = '' as $$
declare a public.admin_users;
begin
  a := private.require_admin();
  update public.admin_users set last_login_at = now() where id = a.id;
  perform private.audit('admin.login', 'admin_user', a.email, a.service, 'success',
    jsonb_build_object('aal', auth.jwt() ->> 'aal'));
end $$;

create or replace function public.admin_record_logout() returns void
language plpgsql security definer set search_path = '' as $$
declare a public.admin_users;
begin
  select * into a from public.admin_users where id = auth.uid();
  if found then
    perform private.audit('admin.logout', 'admin_user', a.email, a.service, 'success', '{}');
  end if;
end $$;

-- Failed sign-in attempts (called by the login page). Rate limited to stop log flooding.
create or replace function public.log_failed_login(p_email text, p_stage text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_client text := private.client_hash();
begin
  if (select count(*) from public.audit_logs
       where action = 'admin.login' and outcome = 'failure'
         and details ->> 'client' = v_client and created_at > now() - interval '1 hour') >= 30 then
    return;
  end if;
  insert into public.audit_logs (actor_label, action, entity_type, entity_ref, outcome, details)
  values ('public', 'admin.login', 'admin_user', left(lower(coalesce(p_email, '')), 120), 'failure',
          jsonb_build_object('stage', left(coalesce(p_stage, 'password'), 20), 'client', v_client));
end $$;

-- -----------------------------------------------------------------------------
-- Personnel management
-- -----------------------------------------------------------------------------
create or replace function public.admin_create_personnel(
  p_service_number text, p_full_name text, p_service public.service_code, p_rank text,
  p_status public.personnel_status default 'active', p_is_test_data boolean default false
) returns public.personnel
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users := private.require_manage(p_service);
  v_problem text := private.personnel_problem(p_service_number, p_full_name, p_rank);
  v_p public.personnel;
begin
  if v_problem is not null then
    raise exception '%', v_problem using errcode = '22023';
  end if;
  if exists (select 1 from public.personnel where service_number = public.normalize_service_number(p_service_number)) then
    perform private.audit('personnel.create', 'personnel', public.normalize_service_number(p_service_number),
      p_service, 'failure', jsonb_build_object('reason', 'duplicate service number'));
    raise exception 'A personnel record with service number % already exists',
      public.normalize_service_number(p_service_number) using errcode = '23505';
  end if;

  insert into public.personnel (service_number, full_name, service, rank, status, is_test_data, created_by, updated_by)
  values (p_service_number, p_full_name, p_service, p_rank, coalesce(p_status, 'active'),
          coalesce(p_is_test_data, false), a.id, a.id)
  returning * into v_p;

  perform private.audit('personnel.create', 'personnel', v_p.service_number, v_p.service, 'success',
    jsonb_build_object('rank', v_p.rank, 'status', v_p.status, 'is_test_data', v_p.is_test_data));
  return v_p;
end $$;

create or replace function public.admin_update_personnel(
  p_id uuid, p_service_number text, p_full_name text, p_rank text
) returns public.personnel
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users;
  v_old public.personnel;
  v_new public.personnel;
  v_problem text := private.personnel_problem(p_service_number, p_full_name, p_rank);
  v_changes jsonb := '{}'::jsonb;
begin
  select * into v_old from public.personnel where id = p_id for update;
  if not found then raise exception 'Personnel record not found' using errcode = 'P0002'; end if;
  a := private.require_manage(v_old.service);
  if v_problem is not null then raise exception '%', v_problem using errcode = '22023'; end if;

  if public.normalize_service_number(p_service_number) <> v_old.service_number
     and exists (select 1 from public.personnel where service_number = public.normalize_service_number(p_service_number)) then
    raise exception 'Another record already uses service number %', public.normalize_service_number(p_service_number)
      using errcode = '23505';
  end if;

  update public.personnel
     set service_number = p_service_number, full_name = p_full_name, rank = p_rank, updated_by = a.id
   where id = p_id
  returning * into v_new;

  if v_new.service_number <> v_old.service_number then
    v_changes := v_changes || jsonb_build_object('service_number', jsonb_build_array(v_old.service_number, v_new.service_number));
  end if;
  if v_new.full_name <> v_old.full_name then
    v_changes := v_changes || jsonb_build_object('full_name', jsonb_build_array(v_old.full_name, v_new.full_name));
  end if;
  if v_new.rank <> v_old.rank then
    v_changes := v_changes || jsonb_build_object('rank', jsonb_build_array(v_old.rank, v_new.rank));
  end if;

  perform private.audit('personnel.update', 'personnel', v_new.service_number, v_new.service, 'success',
    jsonb_build_object('changes', v_changes));
  return v_new;
end $$;

-- Activate, suspend or deactivate one or more records. Optionally revokes unused coupons.
create or replace function public.admin_set_personnel_status(
  p_ids uuid[], p_status public.personnel_status, p_reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users := private.require_admin();
  r public.personnel;
  v_updated integer := 0;
  v_revoked integer := 0;
  n integer;
  v_revoke boolean := coalesce(private.setting_bool('revoke_on_status_change'), true);
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    raise exception 'No records selected' using errcode = '22023';
  end if;
  if cardinality(p_ids) > 1000 then
    raise exception 'At most 1,000 records can be changed at once' using errcode = '22023';
  end if;
  if p_status <> 'active' and coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required when suspending or deactivating a record' using errcode = '22023';
  end if;

  -- Check scope for every record before changing any of them.
  if exists (select 1 from public.personnel p where p.id = any (p_ids) and not private.can_manage_service(p.service)) then
    raise exception 'You can only manage personnel records of your own Service' using errcode = '42501';
  end if;

  for r in select * from public.personnel where id = any (p_ids) and status <> p_status for update loop
    update public.personnel
       set status = p_status, status_reason = nullif(left(btrim(p_reason), 300), ''), updated_by = a.id
     where id = r.id;
    v_updated := v_updated + 1;

    n := 0;
    if p_status <> 'active' and v_revoke then
      update public.coupons
         set status = 'revoked', status_changed_at = now(), status_changed_by = a.id,
             status_reason = 'Personnel record ' || p_status::text
       where personnel_id = r.id and status = 'generated';
      get diagnostics n = row_count;
      v_revoked := v_revoked + n;
    end if;

    perform private.audit(
      case p_status when 'active' then 'personnel.activate'
                    when 'suspended' then 'personnel.suspend'
                    else 'personnel.deactivate' end,
      'personnel', r.service_number, r.service, 'success',
      jsonb_build_object('from', r.status, 'to', p_status, 'reason', p_reason, 'coupons_revoked', n));
  end loop;

  return jsonb_build_object('updated', v_updated, 'coupons_revoked', v_revoked);
end $$;

-- Permanently remove a record (for example, a record entered in error, or a person who has retired).
-- Records with coupon history cannot be removed; set them inactive instead so history stays intact.
create or replace function public.admin_delete_personnel(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users;
  v_p public.personnel;
begin
  select * into v_p from public.personnel where id = p_id for update;
  if not found then raise exception 'Personnel record not found' using errcode = 'P0002'; end if;
  a := private.require_manage(v_p.service);
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required to remove a record' using errcode = '22023';
  end if;
  if exists (select 1 from public.coupons where personnel_id = p_id) then
    raise exception 'This record has coupon history and cannot be removed. Set it to Inactive instead.'
      using errcode = '23503';
  end if;
  delete from public.personnel where id = p_id;
  perform private.audit('personnel.delete', 'personnel', v_p.service_number, v_p.service, 'success',
    jsonb_build_object('reason', left(p_reason, 300), 'full_name', v_p.full_name));
end $$;

-- -----------------------------------------------------------------------------
-- Bulk import. Rows are JSON objects with service_number, full_name, rank and optional status/service.
-- Every row is validated here; nothing from the browser is trusted.
-- -----------------------------------------------------------------------------
create or replace function public.admin_bulk_import(
  p_service public.service_code, p_file_name text, p_mode text, p_rows jsonb, p_is_test_data boolean default false
) returns public.upload_batches
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users := private.require_manage(p_service);
  v_batch public.upload_batches;
  v_row jsonb;
  v_idx integer := 0;
  v_rownum integer;
  v_sn text; v_name text; v_rank text; v_status_txt text; v_service_txt text;
  v_status public.personnel_status;
  v_problem text;
  v_existing public.personnel;
  v_seen text[] := '{}';
  v_rejections jsonb := '[]'::jsonb;
  v_ins integer := 0; v_upd integer := 0; v_rej integer := 0;
begin
  if p_mode not in ('insert_only', 'upsert') then
    raise exception 'Unknown import mode' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Rows must be a list' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'The file contains no data rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 10000 then
    raise exception 'A single upload may contain at most 10,000 rows' using errcode = '22023';
  end if;

  insert into public.upload_batches (service, file_name, mode, uploaded_by, total_rows)
  values (p_service, left(regexp_replace(coalesce(p_file_name, 'upload'), '[^A-Za-z0-9 ._()-]', '_', 'g'), 255),
          p_mode, a.id, jsonb_array_length(p_rows))
  returning * into v_batch;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_idx := v_idx + 1;
    v_rownum := coalesce((v_row ->> '_row')::integer, v_idx + 1);
    v_sn := public.normalize_service_number(v_row ->> 'service_number');
    v_name := btrim(coalesce(v_row ->> 'full_name', ''));
    v_rank := btrim(coalesce(v_row ->> 'rank', ''));
    v_status_txt := lower(btrim(coalesce(v_row ->> 'status', '')));
    v_service_txt := upper(btrim(coalesce(v_row ->> 'service', '')));
    v_problem := private.personnel_problem(v_sn, v_name, v_rank);

    if v_problem is null and v_status_txt in ('retired', 'retiree', 'rtd') then
      v_problem := 'Retired personnel are outside the scope of MPAVS and cannot be registered';
    elsif v_problem is null and v_status_txt <> '' and v_status_txt not in ('active', 'inactive', 'suspended') then
      v_problem := 'Status must be Active, Inactive or Suspended';
    end if;

    if v_problem is null and v_service_txt <> '' and v_service_txt not in (
         p_service::text,
         upper((select name from public.services where code = p_service)),
         upper((select short_name from public.services where code = p_service))) then
      v_problem := 'Service column does not match the Service selected for this upload';
    end if;

    if v_problem is null and v_sn = any (v_seen) then
      v_problem := 'Duplicate service number within this file';
    end if;

    if v_problem is null then
      v_seen := v_seen || v_sn;
      v_status := coalesce(nullif(v_status_txt, ''), 'active')::public.personnel_status;
      select * into v_existing from public.personnel where service_number = v_sn;
      if found then
        if v_existing.service <> p_service then
          v_problem := 'Service number is already registered under a different Service';
        elsif p_mode = 'insert_only' then
          v_problem := 'Service number already exists in the database (duplicate)';
        else
          update public.personnel
             set full_name = v_name, rank = v_rank, status = v_status, updated_by = a.id, upload_batch_id = v_batch.id,
                 status_reason = case when v_status <> v_existing.status then 'Changed by bulk upload' else status_reason end
           where id = v_existing.id;
          if v_status <> 'active' and v_existing.status = 'active'
             and coalesce(private.setting_bool('revoke_on_status_change'), true) then
            update public.coupons
               set status = 'revoked', status_changed_at = now(), status_changed_by = a.id,
                   status_reason = 'Personnel record ' || v_status::text || ' by bulk upload'
             where personnel_id = v_existing.id and status = 'generated';
          end if;
          v_upd := v_upd + 1;
        end if;
      else
        insert into public.personnel (service_number, full_name, service, rank, status, is_test_data,
                                      created_by, updated_by, upload_batch_id)
        values (v_sn, v_name, p_service, v_rank, v_status, coalesce(p_is_test_data, false), a.id, a.id, v_batch.id);
        v_ins := v_ins + 1;
      end if;
    end if;

    if v_problem is not null then
      v_rej := v_rej + 1;
      if jsonb_array_length(v_rejections) < 2000 then
        v_rejections := v_rejections || jsonb_build_object(
          'row', v_rownum, 'service_number', left(coalesce(v_row ->> 'service_number', ''), 40),
          'full_name', left(v_name, 150), 'reason', v_problem);
      end if;
    end if;
  end loop;

  update public.upload_batches
     set inserted_rows = v_ins, updated_rows = v_upd, rejected_rows = v_rej, rejections = v_rejections
   where id = v_batch.id
  returning * into v_batch;

  perform private.audit('personnel.bulk_upload', 'upload_batch', v_batch.id::text, p_service,
    case when v_ins + v_upd > 0 or v_rej = 0 then 'success' else 'failure' end,
    jsonb_build_object('file_name', v_batch.file_name, 'mode', p_mode, 'total', v_batch.total_rows,
                       'inserted', v_ins, 'updated', v_upd, 'rejected', v_rej, 'is_test_data', p_is_test_data));
  return v_batch;
end $$;

-- -----------------------------------------------------------------------------
-- Coupon management (DHQ)
-- -----------------------------------------------------------------------------
create or replace function public.admin_change_coupon_status(p_id uuid, p_action text, p_reason text)
returns public.coupons
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users := private.require_dhq();
  v_c public.coupons;
begin
  if p_action not in ('cancel', 'revoke') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  perform private.expire_due_coupons();
  select * into v_c from public.coupons where id = p_id for update;
  if not found then raise exception 'Coupon not found' using errcode = 'P0002'; end if;
  if v_c.status <> 'generated' then
    raise exception 'Only coupons with status Generated can be %ed (this coupon is %)', p_action, v_c.status
      using errcode = '22023';
  end if;
  update public.coupons
     set status = case p_action when 'cancel' then 'cancelled'::public.coupon_status else 'revoked'::public.coupon_status end,
         status_changed_at = now(), status_changed_by = a.id, status_reason = left(btrim(p_reason), 300)
   where id = p_id
  returning * into v_c;
  perform private.audit('coupon.' || p_action, 'coupon', v_c.reference, v_c.service, 'success',
    jsonb_build_object('reason', left(p_reason, 300)));
  return v_c;
end $$;

-- Record a redemption manually. Prepared for a future airline redemption arrangement.
create or replace function public.admin_record_redemption(p_id uuid, p_external_reference text, p_notes text)
returns public.coupons
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users := private.require_dhq();
  v_c public.coupons;
begin
  select * into v_c from public.coupons where id = p_id for update;
  if not found then raise exception 'Coupon not found' using errcode = 'P0002'; end if;
  if v_c.status <> 'generated' or v_c.expires_at <= now() then
    raise exception 'Only valid, unexpired coupons can be recorded as redeemed' using errcode = '22023';
  end if;
  insert into public.coupon_redemptions (coupon_id, source, external_reference, recorded_by, notes)
  values (p_id, 'manual', nullif(left(btrim(p_external_reference), 120), ''), a.id, nullif(left(btrim(p_notes), 500), ''));
  update public.coupons
     set usage_count = usage_count + 1,
         status = case when usage_count + 1 >= usage_limit then 'redeemed'::public.coupon_status else status end,
         status_changed_at = now(), status_changed_by = a.id
   where id = p_id
  returning * into v_c;
  perform private.audit('coupon.redeem', 'coupon', v_c.reference, v_c.service, 'success',
    jsonb_build_object('source', 'manual', 'external_reference', p_external_reference, 'usage_count', v_c.usage_count));
  return v_c;
end $$;

-- -----------------------------------------------------------------------------
-- Settings (DHQ). Every change is validated and audited with old and new values.
-- -----------------------------------------------------------------------------
create or replace function public.admin_update_setting(p_key text, p_value jsonb) returns public.system_settings
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users := private.require_dhq();
  v_old public.system_settings;
  v_new public.system_settings;
  v_int integer;
begin
  select * into v_old from public.system_settings where key = p_key for update;
  if not found then raise exception 'Unknown setting' using errcode = 'P0002'; end if;

  if jsonb_typeof(v_old.value) = 'boolean' then
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'Value must be true or false' using errcode = '22023'; end if;
  elsif jsonb_typeof(v_old.value) = 'number' then
    if jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}') !~ '^\d+$' then
      raise exception 'Value must be a whole number' using errcode = '22023';
    end if;
    v_int := (p_value #>> '{}')::integer;
    if (p_key = 'coupon_expiry_days' and v_int not between 1 and 365)
       or (p_key = 'coupon_usage_limit' and v_int not between 1 and 100)
       or (p_key = 'coupon_max_active' and v_int not between 1 and 10)
       or (p_key = 'coupon_max_per_period' and v_int not between 0 and 100)
       or (p_key = 'coupon_period_days' and v_int not between 1 and 730)
       or (p_key = 'coupon_cooldown_hours' and v_int not between 0 and 8760)
       or (p_key = 'verification_ip_limit_per_hour' and v_int not between 1 and 1000)
       or (p_key = 'verification_sn_fail_limit_per_hour' and v_int not between 1 and 100)
       or (p_key = 'verification_token_minutes' and v_int not between 1 and 120)
       or (p_key = 'export_row_limit' and v_int not between 100 and 100000)
       or (p_key = 'alert_failed_verifications_per_hour' and v_int not between 1 and 100000)
       or (p_key = 'alert_expiring_coupons_days' and v_int not between 1 and 60) then
      raise exception 'Value is outside the allowed range for this setting' using errcode = '22023';
    end if;
  elsif p_key = 'eligible_services' then
    if jsonb_typeof(p_value) <> 'array'
       or exists (select 1 from jsonb_array_elements_text(p_value) x where x not in ('NA', 'NN', 'NAF')) then
      raise exception 'Eligible Services must be a list of NA, NN and NAF' using errcode = '22023';
    end if;
  end if;

  update public.system_settings set value = p_value, updated_at = now(), updated_by = a.id
   where key = p_key returning * into v_new;
  perform private.audit('settings.update', 'setting', p_key, null, 'success',
    jsonb_build_object('from', v_old.value, 'to', p_value));
  return v_new;
end $$;

-- Update an administrator's role, scope or MFA requirement (account creation and
-- activation go through the admin-users edge function, which also manages sign-in).
create or replace function public.admin_update_admin_user(
  p_id uuid, p_full_name text, p_rank_title text, p_role public.admin_role,
  p_service public.service_code, p_mfa_required boolean
) returns public.admin_users
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users := private.require_dhq();
  v_old public.admin_users;
  v_new public.admin_users;
begin
  select * into v_old from public.admin_users where id = p_id for update;
  if not found then raise exception 'Administrator not found' using errcode = 'P0002'; end if;
  if p_id = a.id and p_role <> 'dhq_super_admin' then
    raise exception 'You cannot remove your own DHQ Super Administrator role' using errcode = '22023';
  end if;
  update public.admin_users
     set full_name = btrim(p_full_name), rank_title = nullif(btrim(p_rank_title), ''), role = p_role,
         service = case when p_role = 'dhq_super_admin' then null else p_service end,
         mfa_required = coalesce(p_mfa_required, true), updated_at = now()
   where id = p_id
  returning * into v_new;
  perform private.audit('admin_user.update', 'admin_user', v_new.email, v_new.service, 'success',
    jsonb_build_object('from', jsonb_build_object('role', v_old.role, 'service', v_old.service, 'mfa_required', v_old.mfa_required),
                       'to',   jsonb_build_object('role', v_new.role, 'service', v_new.service, 'mfa_required', v_new.mfa_required)));
  return v_new;
end $$;

-- Record that a report was exported (protects against untracked data downloads).
create or replace function public.admin_log_export(p_report text, p_format text, p_rows integer, p_filters jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  a public.admin_users := private.require_admin();
  v_limit integer := coalesce(private.setting_int('export_row_limit'), 10000);
begin
  if p_format not in ('xlsx', 'pdf', 'csv') then
    raise exception 'Unknown export format' using errcode = '22023';
  end if;
  if p_report = 'audit' and a.role <> 'dhq_super_admin' then
    raise exception 'Only DHQ can export the audit trail' using errcode = '42501';
  end if;
  perform private.audit('report.export', 'report', left(p_report, 40), a.service,
    case when p_rows <= v_limit then 'success' else 'failure' end,
    jsonb_build_object('format', p_format, 'rows', p_rows, 'filters', p_filters));
  if p_rows > v_limit then
    raise exception 'Exports are limited to % rows. Narrow the filters and try again.', v_limit using errcode = '22023';
  end if;
  return v_limit;
end $$;

-- -----------------------------------------------------------------------------
-- Dashboard summary, scoped to the caller's Service
-- -----------------------------------------------------------------------------
create or replace function public.admin_dashboard(
  p_from timestamptz, p_to timestamptz, p_service public.service_code default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  a public.admin_users := private.require_admin();
  v_scope public.service_code := private.admin_scope();
  v_svc public.service_code := coalesce(v_scope, p_service);
  v_from timestamptz := coalesce(p_from, now() - interval '30 days');
  v_to timestamptz := coalesce(p_to, now());
  v_days integer;
  v_result jsonb;
  v_alerts jsonb := '[]'::jsonb;
  v_failed_hour integer;
  v_threshold integer := coalesce(private.setting_int('alert_failed_verifications_per_hour'), 25);
  v_expiring integer;
  v_exp_days integer := coalesce(private.setting_int('alert_expiring_coupons_days'), 3);
  v_rej_batches integer;
begin
  perform private.expire_due_coupons();
  v_days := greatest(1, least(366, ceil(extract(epoch from (v_to - v_from)) / 86400)::integer));

  -- Alerts
  select count(*) into v_failed_hour from public.verification_requests
   where outcome <> 'success' and created_at > now() - interval '1 hour'
     and (v_svc is null or service = v_svc);
  if v_failed_hour >= v_threshold then
    v_alerts := v_alerts || jsonb_build_object('level', 'critical', 'title', 'Unusual failed verification activity',
      'detail', v_failed_hour || ' failed verification attempts in the last hour.');
  end if;
  select count(*) into v_expiring from public.coupons
   where status = 'generated' and expires_at between now() and now() + make_interval(days => v_exp_days)
     and (v_svc is null or service = v_svc);
  if v_expiring > 0 then
    v_alerts := v_alerts || jsonb_build_object('level', 'info', 'title', 'Coupons expiring soon',
      'detail', v_expiring || ' coupon(s) expire within ' || v_exp_days || ' day(s).');
  end if;
  if coalesce(private.setting_bool('alert_on_upload_rejections'), true) then
    select count(*) into v_rej_batches from public.upload_batches
     where rejected_rows > 0 and created_at > now() - interval '7 days' and (v_svc is null or service = v_svc);
    if v_rej_batches > 0 then
      v_alerts := v_alerts || jsonb_build_object('level', 'warning', 'title', 'Uploads with rejected rows',
        'detail', v_rej_batches || ' bulk upload(s) in the last 7 days had rejected rows to review.');
    end if;
  end if;
  if not coalesce(private.setting_bool('verification_portal_enabled'), true) then
    v_alerts := v_alerts || jsonb_build_object('level', 'warning', 'title', 'Public portal is closed',
      'detail', 'Personnel cannot verify their details until the portal is reopened in Settings.');
  end if;
  if not coalesce(private.setting_bool('coupon_generation_enabled'), true) then
    v_alerts := v_alerts || jsonb_build_object('level', 'warning', 'title', 'Coupon generation is paused',
      'detail', 'Verified personnel cannot generate new coupons.');
  end if;
  if not coalesce(private.setting_bool('require_admin_mfa'), true) then
    v_alerts := v_alerts || jsonb_build_object('level', 'critical', 'title', 'Administrator MFA is switched off',
      'detail', 'Re-enable multi-factor authentication in Settings.');
  end if;

  select jsonb_build_object(
    'scope', v_scope,
    'service', v_svc,
    'from', v_from,
    'to', v_to,
    'personnel', (
      select jsonb_build_object(
        'total', count(*),
        'by_service', jsonb_build_object(
          'NA', count(*) filter (where service = 'NA'),
          'NN', count(*) filter (where service = 'NN'),
          'NAF', count(*) filter (where service = 'NAF')),
        'by_status', jsonb_build_object(
          'active', count(*) filter (where status = 'active'),
          'suspended', count(*) filter (where status = 'suspended'),
          'inactive', count(*) filter (where status = 'inactive')),
        'test_data', count(*) filter (where is_test_data),
        'added_in_range', count(*) filter (where registered_at between v_from and v_to))
      from public.personnel where v_svc is null or service = v_svc),
    'verifications', (
      select jsonb_build_object(
        'success', count(*) filter (where outcome = 'success'),
        'failed', count(*) filter (where outcome <> 'success'),
        'by_outcome', coalesce((select jsonb_object_agg(o, c) from (
            select outcome::text o, count(*) c from public.verification_requests
             where created_at between v_from and v_to and (v_svc is null or service = v_svc)
             group by outcome) x), '{}'::jsonb))
      from public.verification_requests
      where created_at between v_from and v_to and (v_svc is null or service = v_svc)),
    'coupons', (
      select jsonb_build_object(
        'generated_in_range', count(*) filter (where generated_at between v_from and v_to),
        'total', count(*),
        'by_status', jsonb_build_object(
          'generated', count(*) filter (where status = 'generated'),
          'redeemed', count(*) filter (where status = 'redeemed'),
          'expired', count(*) filter (where status = 'expired'),
          'cancelled', count(*) filter (where status = 'cancelled'),
          'revoked', count(*) filter (where status = 'revoked')))
      from public.coupons where v_svc is null or service = v_svc),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'day', d.dt::date,
          'success', coalesce(v.s, 0), 'failed', coalesce(v.f, 0), 'coupons', coalesce(c.n, 0)) order by d.dt), '[]'::jsonb)
      from generate_series(date_trunc('day', v_to) - make_interval(days => v_days - 1), date_trunc('day', v_to), interval '1 day') d(dt)
      left join (
        select date_trunc('day', created_at) dt,
               count(*) filter (where outcome = 'success') s, count(*) filter (where outcome <> 'success') f
          from public.verification_requests
         where created_at between v_from and v_to and (v_svc is null or service = v_svc)
         group by 1) v on v.dt = d.dt
      left join (
        select date_trunc('day', generated_at) dt, count(*) n from public.coupons
         where generated_at between v_from and v_to and (v_svc is null or service = v_svc)
         group by 1) c on c.dt = d.dt),
    'recent_activity', (
      select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) from (
        select l.created_at, l.actor_label, l.action, l.entity_ref, l.service, l.outcome
          from public.audit_logs l
         where (v_svc is null or l.service = v_svc)
           and (a.role = 'dhq_super_admin' or l.action not like 'admin%')
         order by l.created_at desc limit 12) x),
    'alerts', v_alerts
  ) into v_result;

  return v_result;
end $$;

-- -----------------------------------------------------------------------------
-- Grants: administrative functions are callable only by signed-in users;
-- each one checks role, Service scope and MFA itself.
-- -----------------------------------------------------------------------------
grant execute on function
  public.admin_record_login(),
  public.admin_record_logout(),
  public.admin_create_personnel(text, text, public.service_code, text, public.personnel_status, boolean),
  public.admin_update_personnel(uuid, text, text, text),
  public.admin_set_personnel_status(uuid[], public.personnel_status, text),
  public.admin_delete_personnel(uuid, text),
  public.admin_bulk_import(public.service_code, text, text, jsonb, boolean),
  public.admin_change_coupon_status(uuid, text, text),
  public.admin_record_redemption(uuid, text, text),
  public.admin_update_setting(text, jsonb),
  public.admin_update_admin_user(uuid, text, text, public.admin_role, public.service_code, boolean),
  public.admin_log_export(text, text, integer, jsonb),
  public.admin_dashboard(timestamptz, timestamptz, public.service_code)
to authenticated;

grant execute on function public.log_failed_login(text, text) to anon, authenticated;
