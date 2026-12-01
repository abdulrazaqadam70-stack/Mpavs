import { Ban, CircleSlash, ClipboardList, Eye, MoreHorizontal, ScanSearch, Search, Ticket, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { usePermissions } from '../../auth/AuthProvider';
import {
  Alert, Badge, Button, EmptyState, Field, Input, Menu, MenuItem, Modal, PageHeader, Pagination, Panel, Select, ServiceChip, TestBadge, Textarea, cx, useToast,
} from '../../components/ui';
import { FilterBar, SkeletonRows, TableWrap, Td, Th, Tr } from '../../components/ui/table';
import { COUPON_STATUS, OUTCOMES, SERVICES, actionLabel } from '../../lib/constants';
import { fmtDateTime, fmtNum, isoDaysAgo, safeSearch } from '../../lib/format';
import { friendlyError, supabase } from '../../lib/supabase';
import type { AuditRow, CouponRow, CouponStatus, ServiceCode, VerificationOutcome, VerificationRow } from '../../lib/types';

const PAGE = 25;

function DateRange({ from, to, onFrom, onTo }: { from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <Input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => onFrom(e.target.value)} className="w-[150px]" />
      <span className="text-muted">–</span>
      <Input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => onTo(e.target.value)} className="w-[150px]" />
    </div>
  );
}
const endOfDay = (d: string) => new Date(`${d}T23:59:59.999`).toISOString();
const startOfDay = (d: string) => new Date(`${d}T00:00:00`).toISOString();
const today = () => new Date().toISOString().slice(0, 10);

/* =================================================================== Verifications */
export function VerificationsPage() {
  const perm = usePermissions();
  const [rows, setRows] = useState<VerificationRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [outcome, setOutcome] = useState<VerificationOutcome | '' | 'failed'>('');
  const [service, setService] = useState<ServiceCode | ''>('');
  const [from, setFrom] = useState(isoDaysAgo(30).slice(0, 10));
  const [to, setTo] = useState(today());
  const [page, setPage] = useState(0);

  useEffect(() => { const t = setTimeout(() => setDebounced(q), 280); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(0); }, [debounced, outcome, service, from, to]);

  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('verification_requests')
      .select('id, created_at, submitted_service_number, submitted_name, personnel_id, service, outcome, personnel(full_name, rank)', { count: 'exact' });
    const s = safeSearch(debounced);
    if (s) query = query.or(`submitted_name.ilike.*${s}*,submitted_service_number.ilike.*${s.replace(/\s+/g, '').toUpperCase()}*`);
    if (outcome === 'failed') query = query.neq('outcome', 'success'); else if (outcome) query = query.eq('outcome', outcome);
    if (service) query = query.eq('service', service);
    if (from) query = query.gte('created_at', startOfDay(from));
    if (to) query = query.lte('created_at', endOfDay(to));
    const { data, count, error: e } = await query.order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (e) setError(friendlyError(e)); else { setRows(data as unknown as VerificationRow[]); setTotal(count ?? 0); setError(null); }
    setLoading(false);
  }, [debounced, outcome, service, from, to, page]);
  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <PageHeader eyebrow="Module B · Verification portal" title="Verification activity"
        description="Every verification attempt made on the public portal, with its outcome. Unmatched attempts are only visible to DHQ and all-Service officers." />
      <Panel>
        <FilterBar>
          <div className="min-w-[200px] flex-1"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search submitted name or number" aria-label="Search" leading={<Search className="size-4" />} /></div>
          <div className="w-[170px]">
            <Select aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value as VerificationOutcome | '')}>
              <option value="">All outcomes</option><option value="success">Verified</option><option value="failed">All unsuccessful</option>
              {(Object.keys(OUTCOMES) as VerificationOutcome[]).filter((o) => o !== 'success').map((o) => <option key={o} value={o}>{OUTCOMES[o].label}</option>)}
            </Select>
          </div>
          {perm.scope === null && (
            <div className="w-[150px]"><Select aria-label="Service" value={service} onChange={(e) => setService(e.target.value as ServiceCode | '')}>
              <option value="">All Services</option>{SERVICES.map((s) => <option key={s.code} value={s.code}>{s.short}</option>)}
            </Select></div>
          )}
          <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
          <div className="ml-auto text-[12.5px] text-muted tabular">{fmtNum(total)} attempts</div>
        </FilterBar>
        {error && <div className="p-5"><Alert tone="bad">{error}</Alert></div>}
        <TableWrap>
          <thead><tr><Th>Date and time</Th><Th>Submitted name</Th><Th>Submitted service no.</Th><Th>Matched record</Th><Th>Service</Th><Th>Outcome</Th></tr></thead>
          <tbody>
            {loading && rows.length === 0 ? <SkeletonRows cols={6} /> : rows.map((r) => (
              <Tr key={r.id}>
                <Td className="whitespace-nowrap text-muted tabular">{fmtDateTime(r.created_at)}</Td>
                <Td className="max-w-[220px] truncate font-medium text-ink">{r.submitted_name}</Td>
                <Td className="whitespace-nowrap font-mono text-[12.5px]">{r.submitted_service_number}</Td>
                <Td className="whitespace-nowrap text-ink/80">{r.personnel ? `${r.personnel.rank} ${r.personnel.full_name}` : <span className="text-muted">—</span>}</Td>
                <Td>{r.service ? <ServiceChip code={r.service} /> : <span className="text-muted">—</span>}</Td>
                <Td><Badge tone={OUTCOMES[r.outcome].tone}>{OUTCOMES[r.outcome].label}</Badge></Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
        {!loading && rows.length === 0 && <EmptyState icon={<ScanSearch className="size-5" />} title="No verification attempts">Nothing matches these filters.</EmptyState>}
        <Pagination page={page} pageSize={PAGE} total={total} onPage={setPage} />
      </Panel>
    </div>
  );
}

/* =================================================================== Coupons */
export function CouponsPage() {
  const perm = usePermissions();
  const toast = useToast();
  const [rows, setRows] = useState<CouponRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState<CouponStatus | ''>('');
  const [service, setService] = useState<ServiceCode | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [action, setAction] = useState<{ coupon: CouponRow; kind: 'cancel' | 'revoke' | 'redeem' } | null>(null);
  const [detail, setDetail] = useState<CouponRow | null>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(q), 280); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(0); }, [debounced, status, service, from, to]);

  const load = useCallback(async () => {
    setLoading(true);
    const s = safeSearch(debounced);
    // Searching by personnel name or service number uses an inner join on personnel.
    let query = supabase.from('coupons')
      .select(`id, reference, code_hint, personnel_id, service, status, generated_at, expires_at, usage_limit, usage_count, status_changed_at, status_reason, is_test_data, personnel${s ? '!inner' : ''}(full_name, service_number, rank)`, { count: 'exact' });
    if (s) query = query.or(`full_name.ilike.*${s}*,service_number.ilike.*${s.replace(/\s+/g, '')}*`, { referencedTable: 'personnel' });
    if (status) query = query.eq('status', status);
    if (service) query = query.eq('service', service);
    if (from) query = query.gte('generated_at', startOfDay(from));
    if (to) query = query.lte('generated_at', endOfDay(to));
    const { data, count, error: e } = await query.order('generated_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (e) setError(friendlyError(e)); else { setRows(data as unknown as CouponRow[]); setTotal(count ?? 0); setError(null); }
    setLoading(false);
  }, [debounced, status, service, from, to, page]);
  useEffect(() => { load(); }, [load]);

  const expiringSoon = (c: CouponRow) => c.status === 'generated' && new Date(c.expires_at).getTime() - Date.now() < 3 * 864e5;

  return (
    <div>
      <PageHeader eyebrow="Module C · Coupon management" title="Coupons"
        description="Coupons generated by verified personnel. Codes are encrypted and shown masked; only the verified holder sees the full code." />
      <Panel>
        <FilterBar>
          <div className="min-w-[200px] flex-1"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search personnel name or service number" aria-label="Search coupons" leading={<Search className="size-4" />} /></div>
          <div className="w-[150px]"><Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as CouponStatus | '')}>
            <option value="">Any status</option>{(Object.keys(COUPON_STATUS) as CouponStatus[]).map((k) => <option key={k} value={k}>{COUPON_STATUS[k].label}</option>)}
          </Select></div>
          {perm.scope === null && (
            <div className="w-[150px]"><Select aria-label="Service" value={service} onChange={(e) => setService(e.target.value as ServiceCode | '')}>
              <option value="">All Services</option>{SERVICES.map((s) => <option key={s.code} value={s.code}>{s.short}</option>)}
            </Select></div>
          )}
          <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
          {(q || status || service || from || to) && <Button variant="quiet" size="sm" icon={<X className="size-3.5" />} onClick={() => { setQ(''); setStatus(''); setService(''); setFrom(''); setTo(''); }}>Clear</Button>}
          <div className="ml-auto text-[12.5px] text-muted tabular">{fmtNum(total)} coupons</div>
        </FilterBar>
        {error && <div className="p-5"><Alert tone="bad">{error}</Alert></div>}
        <TableWrap>
          <thead><tr><Th>Reference</Th><Th>Code</Th><Th>Personnel</Th><Th>Service</Th><Th>Generated</Th><Th>Expires</Th><Th>Status</Th><Th className="w-12"><span className="sr-only">Actions</span></Th></tr></thead>
          <tbody>
            {loading && rows.length === 0 ? <SkeletonRows cols={8} /> : rows.map((c) => (
              <Tr key={c.id}>
                <Td className="whitespace-nowrap font-mono text-[12.5px] font-medium text-ink"><div className="flex items-center gap-2">{c.reference}{c.is_test_data && <TestBadge />}</div></Td>
                <Td className="whitespace-nowrap font-mono text-[12.5px] text-muted">{c.code_hint}</Td>
                <Td className="whitespace-nowrap"><div className="font-semibold text-ink">{c.personnel?.full_name}</div><div className="font-mono text-[11.5px] text-muted">{c.personnel?.service_number}</div></Td>
                <Td><ServiceChip code={c.service} /></Td>
                <Td className="whitespace-nowrap text-muted tabular">{fmtDateTime(c.generated_at)}</Td>
                <Td className={cx('whitespace-nowrap tabular', expiringSoon(c) ? 'font-semibold text-warn' : 'text-muted')}>{fmtDateTime(c.expires_at)}</Td>
                <Td><span title={c.status_reason ?? undefined}><Badge tone={COUPON_STATUS[c.status].tone}>{COUPON_STATUS[c.status].label}</Badge></span></Td>
                <Td>
                  <Menu label={`Actions for ${c.reference}`} trigger={<span className="grid size-8 place-items-center rounded-lg text-muted hover:bg-navy-50 hover:text-ink"><MoreHorizontal className="size-4" /></span>}>
                    {(close) => (
                      <>
                        <MenuItem icon={<Eye />} onClick={() => { close(); setDetail(c); }}>View history</MenuItem>
                        {perm.canManageCoupons && c.status === 'generated' && (
                          <>
                            <MenuItem icon={<Ticket />} onClick={() => { close(); setAction({ coupon: c, kind: 'redeem' }); }}>Record redemption</MenuItem>
                            <div className="my-1 h-px bg-line" />
                            <MenuItem icon={<CircleSlash />} onClick={() => { close(); setAction({ coupon: c, kind: 'cancel' }); }}>Cancel coupon</MenuItem>
                            <MenuItem danger icon={<Ban />} onClick={() => { close(); setAction({ coupon: c, kind: 'revoke' }); }}>Revoke coupon</MenuItem>
                          </>
                        )}
                      </>
                    )}
                  </Menu>
                </Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
        {!loading && rows.length === 0 && <EmptyState icon={<Ticket className="size-5" />} title="No coupons found">Nothing matches these filters.</EmptyState>}
        <Pagination page={page} pageSize={PAGE} total={total} onPage={setPage} />
      </Panel>
      <CouponActionModal action={action} onClose={() => setAction(null)} onDone={(m) => { setAction(null); toast({ tone: 'ok', title: m }); load(); }} />
      <CouponHistoryModal coupon={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

function CouponActionModal({ action, onClose, onDone }: { action: { coupon: CouponRow; kind: 'cancel' | 'revoke' | 'redeem' } | null; onClose: () => void; onDone: (m: string) => void }) {
  const [reason, setReason] = useState('');
  const [ext, setExt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setReason(''); setExt(''); setError(null); }, [action]);
  if (!action) return <Modal open={false} onClose={onClose} title="">{null}</Modal>;
  const { coupon, kind } = action;
  const title = { cancel: 'Cancel coupon', revoke: 'Revoke coupon', redeem: 'Record redemption' }[kind];
  async function go() {
    setBusy(true); setError(null);
    const res = kind === 'redeem'
      ? await supabase.rpc('admin_record_redemption', { p_id: coupon.id, p_external_reference: ext, p_notes: reason })
      : await supabase.rpc('admin_change_coupon_status', { p_id: coupon.id, p_action: kind, p_reason: reason });
    setBusy(false);
    if (res.error) { setError(friendlyError(res.error)); return; }
    onDone(kind === 'redeem' ? 'Redemption recorded' : kind === 'cancel' ? 'Coupon cancelled' : 'Coupon revoked');
  }
  return (
    <Modal open onClose={onClose} size="sm" title={title} description={`${coupon.reference} · ${coupon.personnel?.full_name ?? ''}`}
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button variant={kind === 'redeem' ? 'primary' : 'danger'} loading={busy} onClick={go}>{title}</Button></>}>
      {kind === 'redeem' ? (
        <div className="space-y-4">
          <Alert tone="info">Use this only when the airline has confirmed the coupon was used. There is no automatic link to Air Peace at this stage.</Alert>
          <Field label="Airline booking or confirmation reference" htmlFor="ext" optional><Input id="ext" value={ext} onChange={(e) => setExt(e.target.value)} maxLength={120} /></Field>
          <Field label="Notes" htmlFor="notes" optional><Textarea id="notes" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-[13.5px] text-ink/75">{kind === 'cancel' ? 'Cancel a coupon that was issued in error or is no longer needed.' : 'Revoke a coupon that must not be used, for example after a change in eligibility.'} The holder will be able to generate a new coupon only if the coupon rules allow it.</p>
          <Field label="Reason" htmlFor="reason"><Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
        </div>
      )}
      {error && <Alert tone="bad" className="mt-3">{error}</Alert>}
    </Modal>
  );
}

function CouponHistoryModal({ coupon, onClose }: { coupon: CouponRow | null; onClose: () => void }) {
  const perm = usePermissions();
  const [events, setEvents] = useState<AuditRow[] | null>(null);
  const [others, setOthers] = useState<CouponRow[]>([]);
  useEffect(() => {
    if (!coupon) return;
    setEvents(null);
    supabase.from('coupons').select('id, reference, status, generated_at, expires_at, service, code_hint, personnel_id, usage_limit, usage_count, status_changed_at, status_reason, is_test_data')
      .eq('personnel_id', coupon.personnel_id).order('generated_at', { ascending: false }).then(({ data }) => setOthers((data as CouponRow[]) ?? []));
    if (perm.canViewAudit) {
      supabase.from('audit_logs').select('*').eq('entity_ref', coupon.reference).order('created_at').then(({ data }) => setEvents((data as AuditRow[]) ?? []));
    } else setEvents([]);
  }, [coupon, perm.canViewAudit]);
  return (
    <Modal open={!!coupon} onClose={onClose} size="lg" title="Coupon details" description={coupon ? `${coupon.reference} · ${coupon.personnel?.full_name}` : ''}>
      {coupon && (
        <div className="space-y-6">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[['Status', <Badge key="s" tone={COUPON_STATUS[coupon.status].tone}>{COUPON_STATUS[coupon.status].label}</Badge>], ['Masked code', coupon.code_hint], ['Uses', `${coupon.usage_count} of ${coupon.usage_limit}`],
              ['Generated', fmtDateTime(coupon.generated_at)], ['Expires', fmtDateTime(coupon.expires_at)], ['Status reason', coupon.status_reason ?? '—']].map(([k, v]) => (
              <div key={k as string}><dt className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted">{k}</dt><dd className="mt-1 text-[13.5px] font-medium text-ink">{v}</dd></div>
            ))}
          </dl>
          <div>
            <h3 className="mb-2 text-[13px] font-bold text-ink">Coupon history for this person</h3>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {others.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                  <span className="font-mono">{o.reference}</span><span className="text-muted">{fmtDateTime(o.generated_at)}</span><Badge tone={COUPON_STATUS[o.status].tone}>{COUPON_STATUS[o.status].label}</Badge>
                </li>
              ))}
            </ul>
          </div>
          {perm.canViewAudit && (
            <div>
              <h3 className="mb-2 text-[13px] font-bold text-ink">Audit events</h3>
              <ol className="space-y-2 border-l border-line pl-4">
                {(events ?? []).map((e) => (
                  <li key={e.id} className="text-[13px]"><span className="font-semibold">{actionLabel(e.action)}</span> <span className="text-muted">· {e.actor_label} · {fmtDateTime(e.created_at)}</span></li>
                ))}
                {events && events.length === 0 && <li className="text-[13px] text-muted">No audit events.</li>}
              </ol>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/* =================================================================== Audit trail */
export function AuditPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [category, setCategory] = useState('');
  const [outcome, setOutcome] = useState('');
  const [service, setService] = useState<ServiceCode | ''>('');
  const [from, setFrom] = useState(isoDaysAgo(30).slice(0, 10));
  const [to, setTo] = useState(today());
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<AuditRow | null>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(q), 280); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(0); }, [debounced, category, outcome, service, from, to]);

  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('audit_logs').select('*', { count: 'exact' });
    const s = safeSearch(debounced);
    if (s) query = query.or(`actor_label.ilike.*${s}*,entity_ref.ilike.*${s}*,action.ilike.*${s}*`);
    if (category) query = query.like('action', `${category}.%`);
    if (outcome) query = query.eq('outcome', outcome);
    if (service) query = query.eq('service', service);
    if (from) query = query.gte('created_at', startOfDay(from));
    if (to) query = query.lte('created_at', endOfDay(to));
    const { data, count, error: e } = await query.order('id', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (e) setError(friendlyError(e)); else { setRows(data as AuditRow[]); setTotal(count ?? 0); setError(null); }
    setLoading(false);
  }, [debounced, category, outcome, service, from, to, page]);
  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <PageHeader eyebrow="Module F · Audit trail" title="Audit trail" description="An append-only record of administrative and system activity. Entries cannot be edited or deleted." />
      <Panel>
        <FilterBar>
          <div className="min-w-[200px] flex-1"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search user, record or action" aria-label="Search audit trail" leading={<Search className="size-4" />} /></div>
          <div className="w-[160px]"><Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All activity</option><option value="personnel">Personnel</option><option value="coupon">Coupons</option><option value="admin">Sign-ins</option>
            <option value="admin_user">Administrators</option><option value="settings">Settings</option><option value="report">Report exports</option>
          </Select></div>
          <div className="w-[130px]"><Select aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">Any outcome</option><option value="success">Success</option><option value="failure">Failure</option>
          </Select></div>
          <div className="w-[140px]"><Select aria-label="Service" value={service} onChange={(e) => setService(e.target.value as ServiceCode | '')}>
            <option value="">All Services</option>{SERVICES.map((s) => <option key={s.code} value={s.code}>{s.short}</option>)}
          </Select></div>
          <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
        </FilterBar>
        {error && <div className="p-5"><Alert tone="bad">{error}</Alert></div>}
        <TableWrap>
          <thead><tr><Th>Date and time</Th><Th>User account</Th><Th>Action</Th><Th>Record reference</Th><Th>Service</Th><Th>Outcome</Th></tr></thead>
          <tbody>
            {loading && rows.length === 0 ? <SkeletonRows cols={6} /> : rows.map((r) => (
              <Tr key={r.id} onClick={() => setDetail(r)}>
                <Td className="whitespace-nowrap text-muted tabular">{fmtDateTime(r.created_at)}</Td>
                <Td className="max-w-[220px] truncate text-ink">{r.actor_label}</Td>
                <Td className="whitespace-nowrap font-medium text-ink">{actionLabel(r.action)}</Td>
                <Td className="max-w-[200px] truncate font-mono text-[12.5px] text-ink/80">{r.entity_ref ?? '—'}</Td>
                <Td>{r.service ? <ServiceChip code={r.service} /> : <span className="text-muted">—</span>}</Td>
                <Td><Badge tone={r.outcome === 'success' ? 'ok' : 'bad'}>{r.outcome === 'success' ? 'Success' : 'Failure'}</Badge></Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
        {!loading && rows.length === 0 && <EmptyState icon={<ClipboardList className="size-5" />} title="No audit entries">Nothing matches these filters.</EmptyState>}
        <Pagination page={page} pageSize={PAGE} total={total} onPage={setPage} />
      </Panel>
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? actionLabel(detail.action) : ''} description={detail ? `${fmtDateTime(detail.created_at)} · entry #${detail.id}` : ''}>
        {detail && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-4 text-[13.5px]">
              {[['User account', detail.actor_label], ['Role', detail.actor_role ?? '—'], ['Action code', detail.action], ['Record', detail.entity_ref ?? '—'], ['Outcome', detail.outcome]].map(([k, v]) => (
                <div key={k}><dt className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted">{k}</dt><dd className="mt-0.5 break-all font-medium text-ink">{v}</dd></div>
              ))}
            </dl>
            <div>
              <div className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted">Details</div>
              <pre className="scrollbar-thin max-h-72 overflow-auto rounded-xl bg-navy-950 p-4 font-mono text-[12px] leading-relaxed text-white/85">{JSON.stringify(detail.details, null, 2)}</pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
