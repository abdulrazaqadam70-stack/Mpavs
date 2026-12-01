import { motion } from 'motion/react';
import { ClipboardList, FileBarChart2, FileDown, FileSpreadsheet, ScanSearch, Ticket, Upload, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePermissions } from '../../auth/AuthProvider';
import { Alert, Button, Field, Input, PageHeader, Panel, PanelHeader, Select, Skeleton, cx, useToast } from '../../components/ui';
import { TableWrap, Td, Th, Tr } from '../../components/ui/table';
import { COUPON_STATUS, OUTCOMES, PERSONNEL_STATUS, SERVICES, actionLabel, serviceName } from '../../lib/constants';
import { downloadPdf, downloadXlsx } from '../../lib/files';
import { fmtDateTime, fmtNum, isoDaysAgo } from '../../lib/format';
import { friendlyError, supabase } from '../../lib/supabase';
import type { CouponStatus, PersonnelStatus, ServiceCode, VerificationOutcome } from '../../lib/types';

type ReportKey = 'personnel' | 'verifications' | 'coupons' | 'uploads' | 'audit';

interface ReportDef {
  key: ReportKey; title: string; description: string; icon: ReactNode; dateColumn: string;
  table: string; select: string; headers: string[]; row: (r: Record<string, any>) => (string | number)[]; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const REPORTS: ReportDef[] = [
  { key: 'personnel', title: 'Personnel register', description: 'Serving personnel records by Service and status', icon: <Users className="size-4" />, dateColumn: 'registered_at',
    table: 'personnel', select: 'service_number, full_name, rank, service, status, is_test_data, registered_at, updated_at',
    headers: ['Service number', 'Full name', 'Rank', 'Service', 'Status', 'Test data', 'Registered', 'Last updated'],
    row: (r) => [r.service_number, r.full_name, r.rank, serviceName(r.service), PERSONNEL_STATUS[r.status as PersonnelStatus].label, r.is_test_data ? 'Yes' : 'No', fmtDateTime(r.registered_at), fmtDateTime(r.updated_at)] },
  { key: 'verifications', title: 'Verification activity', description: 'Verification attempts and their outcomes', icon: <ScanSearch className="size-4" />, dateColumn: 'created_at',
    table: 'verification_requests', select: 'created_at, submitted_name, submitted_service_number, service, outcome',
    headers: ['Date and time', 'Submitted name', 'Submitted service number', 'Service', 'Outcome'],
    row: (r) => [fmtDateTime(r.created_at), r.submitted_name, r.submitted_service_number, r.service ? serviceName(r.service) : '—', OUTCOMES[r.outcome as VerificationOutcome].label] },
  { key: 'coupons', title: 'Coupon register', description: 'Coupons generated, with status and expiry', icon: <Ticket className="size-4" />, dateColumn: 'generated_at',
    table: 'coupons', select: 'reference, code_hint, service, status, generated_at, expires_at, usage_count, usage_limit, is_test_data, personnel(full_name, service_number)',
    headers: ['Reference', 'Masked code', 'Personnel', 'Service number', 'Service', 'Status', 'Generated', 'Expires', 'Uses'],
    row: (r) => [r.reference, r.code_hint, r.personnel?.full_name ?? '', r.personnel?.service_number ?? '', serviceName(r.service), COUPON_STATUS[r.status as CouponStatus].label, fmtDateTime(r.generated_at), fmtDateTime(r.expires_at), `${r.usage_count}/${r.usage_limit}`] },
  { key: 'uploads', title: 'Data upload report', description: 'Bulk uploads with accepted and rejected rows', icon: <Upload className="size-4" />, dateColumn: 'created_at',
    table: 'upload_batches', select: 'created_at, file_name, service, mode, total_rows, inserted_rows, updated_rows, rejected_rows',
    headers: ['Date and time', 'File', 'Service', 'Mode', 'Rows', 'Added', 'Updated', 'Rejected'],
    row: (r) => [fmtDateTime(r.created_at), r.file_name, serviceName(r.service), r.mode === 'upsert' ? 'Update existing' : 'Reject duplicates', r.total_rows, r.inserted_rows, r.updated_rows, r.rejected_rows] },
  { key: 'audit', title: 'Audit trail', description: 'Administrative and system activity (DHQ only)', icon: <ClipboardList className="size-4" />, dateColumn: 'created_at',
    table: 'audit_logs', select: 'created_at, actor_label, action, entity_ref, service, outcome',
    headers: ['Date and time', 'User account', 'Action', 'Record reference', 'Service', 'Outcome'],
    row: (r) => [fmtDateTime(r.created_at), r.actor_label, actionLabel(r.action), r.entity_ref ?? '', r.service ? serviceName(r.service) : '', r.outcome] },
];

export function ReportsPage() {
  const perm = usePermissions();
  const toast = useToast();
  const reports = REPORTS.filter((r) => r.key !== 'audit' || perm.canViewAudit);
  const [key, setKey] = useState<ReportKey>('personnel');
  const def = reports.find((r) => r.key === key)!;
  const [service, setService] = useState<ServiceCode | ''>('');
  const [from, setFrom] = useState(isoDaysAgo(90).slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [pStatus, setPStatus] = useState<PersonnelStatus | ''>('');
  const [vOutcome, setVOutcome] = useState<VerificationOutcome | '' | 'failed'>('');
  const [cStatus, setCStatus] = useState<CouponStatus | ''>('');
  const [preview, setPreview] = useState<Record<string, unknown>[] | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null);

  const filters = useMemo(() => ({ report: key, service: service || 'all', from, to, personnel_status: pStatus || undefined, verification_outcome: vOutcome || undefined, coupon_status: cStatus || undefined }), [key, service, from, to, pStatus, vOutcome, cStatus]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const build = (q: any) => {
    if (service) q = q.eq('service', service);
    if (from) q = q.gte(def.dateColumn, new Date(`${from}T00:00:00`).toISOString());
    if (to) q = q.lte(def.dateColumn, new Date(`${to}T23:59:59.999`).toISOString());
    if (key === 'personnel' && pStatus) q = q.eq('status', pStatus);
    if (key === 'verifications' && vOutcome) q = vOutcome === 'failed' ? q.neq('outcome', 'success') : q.eq('outcome', vOutcome);
    if (key === 'coupons' && cStatus) q = q.eq('status', cStatus);
    return q.order(def.dateColumn, { ascending: false });
  };

  useEffect(() => {
    let live = true;
    setPreview(null);
    build(supabase.from(def.table).select(def.select, { count: 'exact' })).range(0, 9).then(({ data, count: c, error: e }: { data: Record<string, unknown>[] | null; count: number | null; error: unknown }) => {
      if (!live) return;
      if (e) { setError(friendlyError(e)); setPreview([]); return; }
      setError(null); setPreview(data ?? []); setCount(c ?? 0);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  async function exportAs(format: 'xlsx' | 'pdf') {
    setBusy(format);
    try {
      const { error: le } = await supabase.rpc('admin_log_export', { p_report: key, p_format: format, p_rows: count, p_filters: filters });
      if (le) throw le;
      const all: Record<string, unknown>[] = [];
      for (let offset = 0; offset < count; offset += 1000) {
        const { data, error: e } = await build(supabase.from(def.table).select(def.select)).range(offset, offset + 999);
        if (e) throw e;
        all.push(...((data as Record<string, unknown>[]) ?? []));
      }
      const rows = all.map(def.row);
      const stamp = new Date().toISOString().slice(0, 10);
      const subtitle = `${service ? serviceName(service) : 'All Services'} · ${from || 'start'} to ${to || 'today'} · ${fmtNum(rows.length)} rows`;
      if (format === 'xlsx') await downloadXlsx(`MPAVS-${key}-${stamp}.xlsx`, def.title, def.headers, rows);
      else await downloadPdf({ title: def.title, subtitle, headers: def.headers, rows, fileName: `MPAVS-${key}-${stamp}.pdf` });
      toast({ tone: 'ok', title: 'Report downloaded', body: `${fmtNum(rows.length)} rows · export recorded in the audit trail` });
    } catch (e) {
      toast({ tone: 'bad', title: 'Export failed', body: friendlyError(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <PageHeader eyebrow="Module F · Reporting" title="Reports" description="Filter, preview and download reports in Excel or PDF. Each download is recorded in the audit trail and limited to your authorised scope." />
      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        <Panel className="h-fit p-2">
          <ul>
            {reports.map((r) => (
              <li key={r.key}>
                <button onClick={() => setKey(r.key)} className={cx('focus-ring relative flex w-full items-start gap-3 rounded-xl px-3.5 py-3 text-left transition-colors', key === r.key ? 'bg-navy-50' : 'hover:bg-paper')}>
                  {key === r.key && <motion.span layoutId="report-pick" className="absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-gold-500" />}
                  <span className={cx('mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg', key === r.key ? 'bg-navy-900 text-gold-300' : 'bg-paper text-navy-500')}>{r.icon}</span>
                  <span><span className="block text-[13.5px] font-semibold text-ink">{r.title}</span><span className="block text-[12px] text-muted">{r.description}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        <div className="min-w-0 space-y-5">
          <Panel>
            <PanelHeader title="Filters" description={def.description} />
            <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-4">
              {perm.scope === null && (
                <Field label="Service" htmlFor="r-svc"><Select id="r-svc" value={service} onChange={(e) => setService(e.target.value as ServiceCode | '')}>
                  <option value="">All Services</option>{SERVICES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
                </Select></Field>
              )}
              <Field label="From" htmlFor="r-from"><Input id="r-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
              <Field label="To" htmlFor="r-to"><Input id="r-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
              {key === 'personnel' && (
                <Field label="Personnel status" htmlFor="r-ps"><Select id="r-ps" value={pStatus} onChange={(e) => setPStatus(e.target.value as PersonnelStatus | '')}>
                  <option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="inactive">Inactive</option>
                </Select></Field>
              )}
              {key === 'verifications' && (
                <Field label="Verification outcome" htmlFor="r-vo"><Select id="r-vo" value={vOutcome} onChange={(e) => setVOutcome(e.target.value as VerificationOutcome | '')}>
                  <option value="">All outcomes</option><option value="success">Verified</option><option value="failed">All unsuccessful</option>
                  {(Object.keys(OUTCOMES) as VerificationOutcome[]).filter((o) => o !== 'success').map((o) => <option key={o} value={o}>{OUTCOMES[o].label}</option>)}
                </Select></Field>
              )}
              {key === 'coupons' && (
                <Field label="Coupon status" htmlFor="r-cs"><Select id="r-cs" value={cStatus} onChange={(e) => setCStatus(e.target.value as CouponStatus | '')}>
                  <option value="">Any status</option>{(Object.keys(COUPON_STATUS) as CouponStatus[]).map((k) => <option key={k} value={k}>{COUPON_STATUS[k].label}</option>)}
                </Select></Field>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4 sm:px-6">
              <div className="flex items-baseline gap-2">
                <FileBarChart2 className="size-4 self-center text-navy-400" />
                <span className="font-display text-[22px] font-extrabold tabular text-ink">{preview ? fmtNum(count) : '…'}</span>
                <span className="text-[13px] text-muted">rows match</span>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" icon={<FileSpreadsheet className="size-4" />} loading={busy === 'xlsx'} disabled={!count || !!busy} onClick={() => exportAs('xlsx')}>Download Excel</Button>
                <Button icon={<FileDown className="size-4" />} loading={busy === 'pdf'} disabled={!count || !!busy} onClick={() => exportAs('pdf')}>Download PDF</Button>
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Preview" description="First 10 rows" />
            {error && <div className="p-5"><Alert tone="bad">{error}</Alert></div>}
            <div className="mt-4">
              <TableWrap>
                <thead><tr>{def.headers.map((h) => <Th key={h}>{h}</Th>)}</tr></thead>
                <tbody>
                  {!preview && <tr><td colSpan={def.headers.length} className="p-6"><Skeleton className="h-24 w-full" /></td></tr>}
                  {preview?.map((r, i) => <Tr key={i}>{def.row(r).map((c, j) => <Td key={j} className="whitespace-nowrap text-[13px]">{c}</Td>)}</Tr>)}
                  {preview && preview.length === 0 && <tr><td colSpan={def.headers.length} className="p-10 text-center text-[13.5px] text-muted">No rows match these filters.</td></tr>}
                </tbody>
              </TableWrap>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
