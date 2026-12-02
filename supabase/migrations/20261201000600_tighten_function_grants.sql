-- Functions get EXECUTE for PUBLIC by default, which a schema-level default-privilege
-- revoke does not remove. Make the grants explicit: only the four public portal
-- functions are callable without signing in.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.proname like 'admin\_%' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
grant execute on function public.get_public_config(), public.verify_personnel(text, text),
  public.generate_coupon(text), public.log_failed_login(text, text) to anon, authenticated;
grant execute on function public.normalize_service_number(text), public.normalize_name(text) to authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'private'::regnamespace and p.prokind = 'f' loop
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;
