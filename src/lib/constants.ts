import type { AdminRole, CouponStatus, PersonnelStatus, ServiceCode, VerificationOutcome } from './types';

export const SERVICES: { code: ServiceCode; name: string; short: string; color: string }[] = [
  { code: 'NA', name: 'Nigerian Army', short: 'Army', color: 'var(--color-army)' },
  { code: 'NN', name: 'Nigerian Navy', short: 'Navy', color: 'var(--color-navy-svc)' },
  { code: 'NAF', name: 'Nigerian Air Force', short: 'Air Force', color: 'var(--color-airforce)' },
];

// Raw hex values for charts (must match the CSS tokens above).
export const SERVICE_HEX: Record<ServiceCode, string> = { NA: '#2a9d8f', NN: '#2f5fb3', NAF: '#b8892e' };

export const serviceName = (c: ServiceCode | null | undefined) => SERVICES.find((s) => s.code === c)?.name ?? 'All Services';
export const serviceShort = (c: ServiceCode | null | undefined) => SERVICES.find((s) => s.code === c)?.short ?? 'All';

export const RANKS: Record<ServiceCode, string[]> = {
  NA: ['Private', 'Lance Corporal', 'Corporal', 'Sergeant', 'Staff Sergeant', 'Warrant Officer', 'Master Warrant Officer',
    'Army Warrant Officer', 'Second Lieutenant', 'Lieutenant', 'Captain', 'Major', 'Lieutenant Colonel', 'Colonel',
    'Brigadier General', 'Major General', 'Lieutenant General', 'General'],
  NN: ['Ordinary Seaman', 'Able Seaman', 'Leading Seaman', 'Petty Officer', 'Chief Petty Officer', 'Warrant Chief Petty Officer',
    'Sub-Lieutenant', 'Lieutenant', 'Lieutenant Commander', 'Commander', 'Captain', 'Commodore', 'Rear Admiral', 'Vice Admiral', 'Admiral'],
  NAF: ['Aircraftman', 'Lance Corporal', 'Corporal', 'Sergeant', 'Flight Sergeant', 'Warrant Officer', 'Master Warrant Officer',
    'Air Warrant Officer', 'Pilot Officer', 'Flying Officer', 'Flight Lieutenant', 'Squadron Leader', 'Wing Commander',
    'Group Captain', 'Air Commodore', 'Air Vice Marshal', 'Air Marshal', 'Air Chief Marshal'],
};

export const PERSONNEL_STATUS: Record<PersonnelStatus, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'ok' },
  suspended: { label: 'Suspended', tone: 'warn' },
  inactive: { label: 'Inactive', tone: 'neutral' },
};

export const COUPON_STATUS: Record<CouponStatus, { label: string; tone: Tone }> = {
  generated: { label: 'Generated', tone: 'info' },
  redeemed: { label: 'Redeemed', tone: 'ok' },
  expired: { label: 'Expired', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'warn' },
  revoked: { label: 'Revoked', tone: 'bad' },
};

export const OUTCOMES: Record<VerificationOutcome, { label: string; tone: Tone }> = {
  success: { label: 'Verified', tone: 'ok' },
  not_found: { label: 'Not found', tone: 'bad' },
  name_mismatch: { label: 'Name mismatch', tone: 'bad' },
  inactive: { label: 'Inactive record', tone: 'neutral' },
  suspended: { label: 'Suspended record', tone: 'warn' },
  service_not_eligible: { label: 'Service not eligible', tone: 'neutral' },
  rate_limited: { label: 'Blocked (rate limit)', tone: 'bad' },
  invalid_input: { label: 'Invalid input', tone: 'neutral' },
  portal_closed: { label: 'Portal closed', tone: 'neutral' },
};

export const ROLE_LABEL: Record<AdminRole, string> = {
  dhq_super_admin: 'DHQ Super Administrator',
  service_admin: 'Service Administrator',
  verification_officer: 'Verification Officer',
};

export function roleTitle(role: AdminRole, service: ServiceCode | null) {
  if (role === 'service_admin' && service) return `${serviceName(service)} Administrator`;
  if (role === 'verification_officer' && service) return `Verification Officer · ${serviceShort(service)}`;
  return ROLE_LABEL[role];
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral' | 'gold';

export const ACTION_LABEL: Record<string, string> = {
  'personnel.create': 'Registered personnel',
  'personnel.update': 'Updated personnel record',
  'personnel.activate': 'Activated personnel',
  'personnel.suspend': 'Suspended personnel',
  'personnel.deactivate': 'Deactivated personnel',
  'personnel.delete': 'Removed personnel record',
  'personnel.bulk_upload': 'Bulk upload',
  'coupon.generate': 'Coupon generated',
  'coupon.cancel': 'Coupon cancelled',
  'coupon.revoke': 'Coupon revoked',
  'coupon.redeem': 'Redemption recorded',
  'admin.login': 'Administrator sign-in',
  'admin.logout': 'Administrator sign-out',
  'admin_user.create': 'Administrator created',
  'admin_user.update': 'Administrator updated',
  'admin_user.activate': 'Administrator activated',
  'admin_user.deactivate': 'Administrator deactivated',
  'admin_user.reset_password': 'Password reset',
  'admin_user.reset_mfa': 'MFA reset',
  'settings.update': 'Setting changed',
  'report.export': 'Report exported',
  'system.seed': 'Test data loaded',
};
export const actionLabel = (a: string) => ACTION_LABEL[a] ?? a;
