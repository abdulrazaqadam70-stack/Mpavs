-- =============================================================================
-- MPAVS DEVELOPMENT SEED — TEST DATA ONLY
-- Every personnel record below is INVENTED for development and demonstration.
-- None of it is genuine military personnel information. Records are flagged
-- is_test_data = true and use service numbers beginning with "TST-".
-- Do NOT run this seed against a production database.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Test administrator accounts (local development only).
-- Password for all: Mpavs!Demo2026  — change immediately in any shared environment.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v_id uuid;
begin
  for r in select * from (values
    ('dhq.admin@mpavs.test',        'Test DHQ Super Administrator', 'Air Cdre (TEST)', 'dhq_super_admin'::public.admin_role,      null::public.service_code),
    ('army.admin@mpavs.test',       'Test Army Administrator',      'Col (TEST)',      'service_admin'::public.admin_role,        'NA'::public.service_code),
    ('navy.admin@mpavs.test',       'Test Navy Administrator',      'Capt (TEST)',     'service_admin'::public.admin_role,        'NN'::public.service_code),
    ('airforce.admin@mpavs.test',   'Test Air Force Administrator', 'Gp Capt (TEST)',  'service_admin'::public.admin_role,        'NAF'::public.service_code),
    ('verification.officer@mpavs.test', 'Test Verification Officer', 'Maj (TEST)',     'verification_officer'::public.admin_role, null::public.service_code)
  ) as t(email, full_name, rank_title, role, service) loop
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', r.email,
            extensions.crypt('Mpavs!Demo2026', extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', r.full_name), now(), now(),
            '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_id, v_id::text,
            jsonb_build_object('sub', v_id::text, 'email', r.email, 'email_verified', true), 'email', now(), now(), now());
    insert into public.admin_users (id, email, full_name, rank_title, role, service)
    values (v_id, r.email, r.full_name, r.rank_title, r.role, r.service);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Invented personnel records (TEST DATA)
-- ---------------------------------------------------------------------------
do $$
declare
  first_names text[] := array['Adamu','Chinedu','Oluwaseun','Ibrahim','Ngozi','Emeka','Aisha','Tunde','Fatima','Obinna',
    'Halima','Segun','Zainab','Ikechukwu','Bola','Musa','Amaka','Yusuf','Funmilayo','Uche','Hauwa','Kunle','Chiamaka',
    'Abubakar','Temitope','Nnamdi','Hadiza','Babajide','Ifeoma','Suleiman','Kemi','Danjuma','Ebere','Aminu','Yetunde',
    'Garba','Chidinma','Olumide','Rakiya','Victor','Blessing','Sani','Folake','Joseph','Patience','Bashir','Grace',
    'Lawal','Esther','Mohammed'];
  surnames text[] := array['Okafor','Adeyemi','Bello','Eze','Ogunleye','Abdullahi','Nwosu','Afolabi','Usman','Okeke',
    'Balogun','Danladi','Ibekwe','Olatunji','Yakubu','Chukwu','Adebayo','Mohammed','Onyekachi','Akande','Garba',
    'Nwachukwu','Oyelaran','Shehu','Obi','Lawal','Ekwueme','Ajayi','Idris','Anyanwu','Salami','Umar','Okonkwo',
    'Fashola','Aliyu','Ezeani','Oladipo','Tanko','Uzor','Babatunde'];
  army_ranks text[] := array['Private','Lance Corporal','Corporal','Sergeant','Staff Sergeant','Warrant Officer',
    'Second Lieutenant','Lieutenant','Captain','Major','Lieutenant Colonel','Colonel'];
  navy_ranks text[] := array['Ordinary Seaman','Able Seaman','Leading Seaman','Petty Officer','Chief Petty Officer',
    'Warrant Officer','Sub-Lieutenant','Lieutenant','Lieutenant Commander','Commander','Captain'];
  af_ranks text[] := array['Aircraftman','Lance Corporal','Corporal','Sergeant','Flight Sergeant','Warrant Officer',
    'Pilot Officer','Flying Officer','Flight Lieutenant','Squadron Leader','Wing Commander','Group Captain'];
  svc public.service_code;
  ranks text[];
  n integer;
  i integer;
  v_status public.personnel_status;
  v_name text;
begin
  foreach svc in array array['NA','NN','NAF']::public.service_code[] loop
    ranks := case svc when 'NA' then army_ranks when 'NN' then navy_ranks else af_ranks end;
    n := case svc when 'NA' then 96 when 'NN' then 58 else 64 end;
    for i in 1 .. n loop
      v_status := case when i % 23 = 0 then 'suspended' when i % 17 = 0 then 'inactive' else 'active' end;
      v_name := first_names[1 + ((i * 7 + length(svc::text)) % array_length(first_names, 1))] || ' '
             || case when i % 4 = 0 then first_names[1 + ((i * 3) % array_length(first_names, 1))] || ' ' else '' end
             || surnames[1 + ((i * 11 + length(svc::text) * 5) % array_length(surnames, 1))];
      insert into public.personnel (service_number, full_name, service, rank, status, status_reason, is_test_data, registered_at, updated_at)
      values (
        'TST-' || svc::text || '/' || lpad((case svc when 'NA' then 10000 when 'NN' then 20000 else 30000 end + i)::text, 5, '0'),
        v_name, svc, ranks[1 + (i % array_length(ranks, 1))], v_status,
        case v_status when 'suspended' then 'TEST: under administrative review' when 'inactive' then 'TEST: record inactive' end,
        true,
        now() - make_interval(days => 90 - (i % 85)),
        now() - make_interval(days => (i % 20))
      );
    end loop;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Simulated verification and coupon history over the last 30 days (TEST DATA)
-- so dashboards have something to show. Generated with the real functions'
-- encryption, so codes behave exactly like live ones.
-- ---------------------------------------------------------------------------
do $$
declare
  p record;
  d integer;
  v_req uuid;
  v_code text;
  v_at timestamptz;
  k integer := 0;
begin
  for p in select * from public.personnel where status = 'active' order by service_number loop
    k := k + 1;
    exit when k > 120;
    d := (k * 7) % 30;
    v_at := now() - make_interval(days => d, hours => (k % 9));
    -- one failed attempt for some people (typo in the name)
    if k % 5 = 0 then
      insert into public.verification_requests (created_at, submitted_service_number, submitted_name, service, outcome, client_hash, user_agent)
      values (v_at - interval '3 minutes', p.service_number, 'TEST typo', null, 'not_found', 'seed', 'seed');
    end if;
    insert into public.verification_requests (created_at, submitted_service_number, submitted_name, personnel_id, service, outcome, client_hash, user_agent)
    values (v_at, p.service_number, p.full_name, p.id, p.service, 'success', 'seed', 'seed')
    returning id into v_req;

    if k % 4 <> 0 then
      v_code := 'MPV-' || private.random_code(4) || '-' || private.random_code(4) || '-' || private.random_code(4);
      insert into public.coupons (reference, code_hash, code_encrypted, code_hint, personnel_id, service,
                                  verification_request_id, status, generated_at, expires_at, usage_limit, usage_count,
                                  is_test_data, status_reason, status_changed_at)
      values (
        'MPAVS-' || to_char(v_at, 'YY') || '-' || p.service::text || '-' || lpad(nextval('public.coupon_reference_seq')::text, 6, '0'),
        private.sha256_hex(v_code),
        extensions.pgp_sym_encrypt(v_code, private.secret('mpavs_coupon_key'), 'cipher-algo=aes256'),
        'MPV-••••-••••-' || right(v_code, 4),
        p.id, p.service, v_req,
        case when k % 13 = 0 then 'redeemed' when k % 19 = 0 then 'cancelled' else 'generated' end::public.coupon_status,
        v_at,
        v_at + case when k % 6 = 0 then interval '2 days' else interval '30 days' end,
        1,
        case when k % 13 = 0 then 1 else 0 end,
        true,
        case when k % 19 = 0 then 'TEST: issued in error' end,
        case when k % 13 = 0 or k % 19 = 0 then v_at + interval '1 day' end
      );
    end if;
  end loop;

  -- A few blocked / suspended attempts
  insert into public.verification_requests (created_at, submitted_service_number, submitted_name, personnel_id, service, outcome, client_hash, user_agent)
  select now() - make_interval(days => (row_number() over ())::integer % 20), service_number, full_name, id, service,
         case status when 'suspended' then 'suspended'::public.verification_outcome else 'inactive'::public.verification_outcome end,
         'seed', 'seed'
  from public.personnel where status <> 'active';

  perform private.expire_due_coupons();

  insert into public.audit_logs (actor_label, action, entity_type, entity_ref, outcome, details)
  values ('system', 'system.seed', 'database', 'test-data', 'success',
          jsonb_build_object('note', 'Development seed loaded. All personnel records are invented TEST DATA.'));
end $$;
