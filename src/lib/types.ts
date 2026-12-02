export type ServiceCode = 'NA' | 'NN' | 'NAF';
export type PersonnelStatus = 'active' | 'inactive' | 'suspended';
export type AdminRole = 'dhq_super_admin' | 'service_admin' | 'verification_officer';
export type CouponStatus = 'generated' | 'redeemed' | 'expired' | 'cancelled' | 'revoked';
export type VerificationOutcome =
  | 'success' | 'not_found' | 'name_mismatch' | 'inactive' | 'suspended'
  | 'service_not_eligible' | 'rate_limited' | 'invalid_input' | 'portal_closed';

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  rank_title: string | null;
  role: AdminRole;
  service: ServiceCode | null;
  is_active: boolean;
  mfa_required: boolean;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface Personnel {
  id: string;
  service_number: string;
  full_name: string;
  service: ServiceCode;
  rank: string;
  status: PersonnelStatus;
  status_reason: string | null;
  is_test_data: boolean;
  registered_at: string;
  updated_at: string;
}

export interface UploadBatch {
  id: string;
  service: ServiceCode;
  file_name: string;
  mode: 'insert_only' | 'upsert';
  created_at: string;
  total_rows: number;
  inserted_rows: number;
  updated_rows: number;
  rejected_rows: number;
  rejections: { row: number; service_number: string; full_name: string; reason: string }[];
}

export interface CouponRow {
  id: string;
  reference: string;
  code_hint: string;
  personnel_id: string;
  service: ServiceCode;
  status: CouponStatus;
  generated_at: string;
  expires_at: string;
  usage_limit: number;
  usage_count: number;
  status_changed_at: string | null;
  status_reason: string | null;
  is_test_data: boolean;
  personnel?: { full_name: string; service_number: string; rank: string } | null;
}

export interface VerificationRow {
  id: string;
  created_at: string;
  submitted_service_number: string;
  submitted_name: string;
  personnel_id: string | null;
  service: ServiceCode | null;
  outcome: VerificationOutcome;
  personnel?: { full_name: string; rank: string } | null;
}

export interface AuditRow {
  id: number;
  created_at: string;
  actor_label: string;
  actor_role: string | null;
  action: string;
  entity_type: string | null;
  entity_ref: string | null;
  service: ServiceCode | null;
  outcome: 'success' | 'failure';
  details: Record<string, unknown>;
}

export interface SettingRow {
  key: string;
  value: unknown;
  category: 'coupon' | 'verification' | 'eligibility' | 'security' | 'notifications';
  label: string;
  description: string;
  updated_at: string;
}

/** The coupon as shown to the verified holder (from the public functions). */
export interface PublicCoupon {
  reference: string;
  code: string;
  status: CouponStatus;
  generated_at: string;
  expires_at: string;
  usage_limit: number;
  full_name: string;
  rank: string;
  service: ServiceCode;
  service_name: string;
  service_number: string;
  is_test_data: boolean;
}

export interface DashboardData {
  scope: ServiceCode | null;
  service: ServiceCode | null;
  from: string;
  to: string;
  personnel: {
    total: number;
    by_service: Record<ServiceCode, number>;
    by_status: Record<PersonnelStatus, number>;
    test_data: number;
    added_in_range: number;
  };
  verifications: { success: number; failed: number; by_outcome: Partial<Record<VerificationOutcome, number>> };
  coupons: { generated_in_range: number; total: number; by_status: Record<CouponStatus, number> };
  series: { day: string; success: number; failed: number; coupons: number }[];
  recent_activity: { created_at: string; actor_label: string; action: string; entity_ref: string | null; service: ServiceCode | null; outcome: string }[];
  alerts: { level: 'critical' | 'warning' | 'info'; title: string; detail: string }[];
}
