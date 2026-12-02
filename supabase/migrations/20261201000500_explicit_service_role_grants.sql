-- =============================================================================
-- MPAVS Migration 5: explicit privileges for the service role.
-- Projects created with "Grant API access to new tables automatically" switched off
-- give no default table privileges through the Data API. The admin-users edge function
-- (which runs with the service-role key on the server) needs these. anon and
-- authenticated keep only the narrow grants made in migration 2.
-- =============================================================================
grant usage on schema public to service_role;
grant select, insert, update on public.admin_users, public.system_settings to service_role;
grant select, insert on public.audit_logs to service_role;
grant select on public.services, public.personnel, public.coupons, public.verification_requests,
  public.upload_batches, public.coupon_redemptions to service_role;
grant usage on schema public to anon, authenticated;
