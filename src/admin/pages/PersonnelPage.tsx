import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, MoreHorizontal, PauseCircle, Pencil, Plus, Search, ShieldOff, Trash2, Upload, Users, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { usePermissions } from '../../auth/AuthProvider';
import {
  Alert, Badge, Button, Checkbox, EmptyState, Field, Input, Menu, MenuItem, Modal, PageHeader, Pagination, Panel, Select,
  ServiceChip, TestBadge, Textarea, useToast,
} from '../../components/ui';
import { FilterBar, SkeletonRows, TableWrap, Td, Th, Tr } from '../../components/ui/table';
import { PERSONNEL_STATUS, RANKS, SERVICES } from '../../lib/constants';
import { fmtDate, fmtNum, safeSearch } from '../../lib/format';
import { friendlyError, supabase } from '../../lib/supabase';
import type { Personnel, PersonnelStatus, ServiceCode } from '../../lib/types';

const PAGE = 25;

export function PersonnelPage() {
  const perm = usePermissions();
  const toast = useToast();
  const [rows, setRows] = useState<Personnel[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [service, setService] = useState<ServiceCode | ''>('');
  const [status, setStatus] = useState<PersonnelStatus | ''>('');
  const [testOnly, setTestOnly] = useState<'' | 'test' | 'real'>('');
  const [sort, setSort] = useState({ key: 'registered_at', asc: false });
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Personnel | 'new' | null>(null);
  const [statusAction, setStatusAction] = useState<{ ids: string[]; to: PersonnelStatus } | null>(null);
  const [removing, setRemoving] = useState<Personnel | null>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(q), 280); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(0); }, [debounced, service, status, testOnly, sort]);

  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('personnel').select('*', { count: 'exact' });
    const s = safeSearch(debounced);
    if (s) query = query.or(`full_name.ilike.*${s}*,service_number.ilike.*${s.replace(/\s+/g, '')}*`);
    if (service) query = query.eq('service', service);
    if (status) query = query.eq('status', status);
    if (testOnly) query = query.eq('is_test_data', testOnly === 'test');
    query = query.order(sort.key, { ascending: sort.asc }).order('id').range(page * PAGE, page * PAGE + PAGE - 1);
    const { data, count, error: e } = await query;
    if (e) setError(friendlyError(e)); else { setRows(data as Personnel[]); setTotal(count ?? 0); setError(null); }
    setLoading(false);
  }, [debounced, service, status, testOnly, sort, page]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setSelected(new Set()); }, [rows]);

  const onSort = (key: string) => setSort((s) => ({ key, asc: s.key === key ? !s.asc : true }));
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const filtersOn = !!(q || service || status || testOnly);

  return (
    <div>
      <PageHeader eyebrow="Module A · Central database" title="Personnel database"
        description={perm.scope ? `Serving personnel records of your Service. Only records you are authorised to see are shown.` : 'Serving personnel records of the Nigerian Army, Navy and Air Force.'}
        actions={perm.canManagePersonnel && (
          <>
            <Link to="/admin/personnel/upload"><Button variant="secondary" icon={<Upload className="size-4" />}>Bulk upload</Button></Link>
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Register personnel</Button>
          </>
        )} />

      <Panel>
        <FilterBar>
          <div className="min-w-[220px] flex-1">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or service number" aria-label="Search personnel" leading={<Search className="size-4" />} />
          </div>
          {perm.scope === null && (
            <div className="w-[160px]">
              <Select aria-label="Filter by Service" value={service} onChange={(e) => setService(e.target.value as ServiceCode | '')}>
                <option value="">All Services</option>
                {SERVICES.map((s) => <option key={s.code} value={s.code}>{s.short}</option>)}
              </Select>
            </div>
          )}
          <div className="w-[150px]">
            <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as PersonnelStatus | '')}>
              <option value="">Any status</option>
              <option value="active">Active</option><option value="suspended">Suspended</option><option value="inactive">Inactive</option>
            </Select>
          </div>
          <div className="w-[150px]">
            <Select aria-label="Filter by data type" value={testOnly} onChange={(e) => setTestOnly(e.target.value as '' | 'test' | 'real')}>
              <option value="">All records</option><option value="test">Test data only</option><option value="real">Live records only</option>
            </Select>
          </div>
          {filtersOn && <Button variant="quiet" size="sm" icon={<X className="size-3.5" />} onClick={() => { setQ(''); setService(''); setStatus(''); setTestOnly(''); }}>Clear</Button>}
          <div className="ml-auto text-[12.5px] text-muted tabular">{fmtNum(total)} records</div>
        </FilterBar>

        <AnimatePresence>
          {selected.size > 0 && perm.canManagePersonnel && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 bg-navy-900 px-5 py-2.5 text-white sm:px-6">
                <span className="mr-2 text-[13px] font-semibold">{selected.size} selected</span>
                <Button size="sm" variant="ghost" className="text-white hover:bg-white/10" icon={<CheckCircle2 className="size-3.5" />} onClick={() => setStatusAction({ ids: [...selected], to: 'active' })}>Activate</Button>
                <Button size="sm" variant="ghost" className="text-white hover:bg-white/10" icon={<PauseCircle className="size-3.5" />} onClick={() => setStatusAction({ ids: [...selected], to: 'suspended' })}>Suspend</Button>
                <Button size="sm" variant="ghost" className="text-white hover:bg-white/10" icon={<ShieldOff className="size-3.5" />} onClick={() => setStatusAction({ ids: [...selected], to: 'inactive' })}>Deactivate</Button>
                <button className="ml-auto text-[12.5px] text-white/60 hover:text-white" onClick={() => setSelected(new Set())}>Clear selection</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {error && <div className="p-5"><Alert tone="bad">{error}</Alert></div>}

        <TableWrap>
          <thead>
            <tr>
              {perm.canManagePersonnel && (
                <Th className="w-10"><Checkbox label="Select all on this page" checked={allSelected} indeterminate={!allSelected && selected.size > 0}
                  onChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())} /></Th>
              )}
              <Th sortKey="service_number" sort={sort} onSort={onSort}>Service no.</Th>
              <Th sortKey="full_name" sort={sort} onSort={onSort}>Full name</Th>
              <Th sortKey="rank" sort={sort} onSort={onSort}>Rank</Th>
              <Th sortKey="service" sort={sort} onSort={onSort}>Service</Th>
              <Th sortKey="status" sort={sort} onSort={onSort}>Status</Th>
              <Th sortKey="registered_at" sort={sort} onSort={onSort}>Registered</Th>
              <Th sortKey="updated_at" sort={sort} onSort={onSort}>Last updated</Th>
              {perm.canManagePersonnel && <Th className="w-12"><span className="sr-only">Actions</span></Th>}
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? <SkeletonRows cols={perm.canManagePersonnel ? 9 : 7} /> : rows.map((p) => (
              <Tr key={p.id} selected={selected.has(p.id)}>
                {perm.canManagePersonnel && (
                  <Td><Checkbox label={`Select ${p.full_name}`} checked={selected.has(p.id)} onChange={(v) => setSelected((s) => { const n = new Set(s); if (v) n.add(p.id); else n.delete(p.id); return n; })} /></Td>
                )}
                <Td className="whitespace-nowrap font-mono text-[12.5px] font-medium text-ink">{p.service_number}</Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <span className="whitespace-nowrap font-semibold text-ink">{p.full_name}</span>
                    {p.is_test_data && <TestBadge />}
                  </div>
                </Td>
                <Td className="whitespace-nowrap text-ink/80">{p.rank}</Td>
                <Td><ServiceChip code={p.service} /></Td>
                <Td><span title={p.status_reason ?? undefined}><Badge tone={PERSONNEL_STATUS[p.status].tone}>{PERSONNEL_STATUS[p.status].label}</Badge></span></Td>
                <Td className="whitespace-nowrap text-muted tabular">{fmtDate(p.registered_at)}</Td>
                <Td className="whitespace-nowrap text-muted tabular">{fmtDate(p.updated_at)}</Td>
                {perm.canManagePersonnel && (
                  <Td>
                    <Menu label={`Actions for ${p.full_name}`} trigger={<span className="grid size-8 place-items-center rounded-lg text-muted hover:bg-navy-50 hover:text-ink"><MoreHorizontal className="size-4" /></span>}>
                      {(close) => (
                        <>
                          <MenuItem icon={<Pencil />} onClick={() => { close(); setEditing(p); }}>Edit record</MenuItem>
                          {p.status !== 'active' && <MenuItem icon={<CheckCircle2 />} onClick={() => { close(); setStatusAction({ ids: [p.id], to: 'active' }); }}>Activate</MenuItem>}
                          {p.status !== 'suspended' && <MenuItem icon={<PauseCircle />} onClick={() => { close(); setStatusAction({ ids: [p.id], to: 'suspended' }); }}>Suspend</MenuItem>}
                          {p.status !== 'inactive' && <MenuItem icon={<ShieldOff />} onClick={() => { close(); setStatusAction({ ids: [p.id], to: 'inactive' }); }}>Deactivate</MenuItem>}
                          <div className="my-1 h-px bg-line" />
                          <MenuItem danger icon={<Trash2 />} onClick={() => { close(); setRemoving(p); }}>Remove record</MenuItem>
                        </>
                      )}
                    </Menu>
                  </Td>
                )}
              </Tr>
            ))}
          </tbody>
        </TableWrap>
        {!loading && rows.length === 0 && (
          <EmptyState icon={<Users className="size-5" />} title={filtersOn ? 'No matching records' : 'No personnel records yet'}
            action={!filtersOn && perm.canManagePersonnel ? <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Register personnel</Button> : undefined}>
            {filtersOn ? 'Try a different search or clear the filters.' : 'Register personnel individually or upload a file.'}
          </EmptyState>
        )}
        <Pagination page={page} pageSize={PAGE} total={total} onPage={setPage} />
      </Panel>

      <PersonnelForm open={editing !== null} record={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onSaved={(msg) => { setEditing(null); toast({ tone: 'ok', title: msg }); load(); }} />
      <StatusModal action={statusAction} onClose={() => setStatusAction(null)}
        onDone={(msg) => { setStatusAction(null); toast({ tone: 'ok', title: msg }); load(); }} />
      <RemoveModal record={removing} onClose={() => setRemoving(null)}
        onDone={() => { setRemoving(null); toast({ tone: 'ok', title: 'Record removed' }); load(); }} />
    </div>
  );
}

function PersonnelForm({ open, record, onClose, onSaved }: { open: boolean; record: Personnel | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const perm = usePermissions();
  const [sn, setSn] = useState('');
  const [name, setName] = useState('');
  const [service, setService] = useState<ServiceCode>('NA');
  const [rank, setRank] = useState('');
  const [status, setStatus] = useState<PersonnelStatus>('active');
  const [isTest, setIsTest] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSn(record?.service_number ?? ''); setName(record?.full_name ?? ''); setRank(record?.rank ?? '');
    setService(record?.service ?? perm.scope ?? 'NA'); setStatus(record?.status ?? 'active'); setIsTest(record?.is_test_data ?? true);
    setError(null); setTouched(false);
  }, [open, record, perm.scope]);

  const errs = {
    sn: !sn.trim() ? 'Service number is required' : !/^[A-Za-z0-9][A-Za-z0-9/\- ]{2,34}$/.test(sn.trim()) ? 'Use letters, digits, “/” or “-” (3–30 characters)' : null,
    name: !name.trim() ? 'Full name is required' : name.trim().length < 3 ? 'Full name is too short' : !/^[A-Za-z][A-Za-z .,'-]*$/.test(name.trim()) ? 'Letters, spaces, full stops, apostrophes and hyphens only' : null,
    rank: !rank.trim() ? 'Rank is required' : null,
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (errs.sn || errs.name || errs.rank) return;
    setBusy(true); setError(null);
    const res = record
      ? await supabase.rpc('admin_update_personnel', { p_id: record.id, p_service_number: sn.trim(), p_full_name: name.trim(), p_rank: rank.trim() })
      : await supabase.rpc('admin_create_personnel', { p_service_number: sn.trim(), p_full_name: name.trim(), p_service: service, p_rank: rank.trim(), p_status: status, p_is_test_data: isTest });
    setBusy(false);
    if (res.error) { setError(friendlyError(res.error)); return; }
    onSaved(record ? 'Record updated' : 'Personnel registered');
  }

  const ranks = RANKS[service];
  return (
    <Modal open={open} onClose={onClose} title={record ? 'Edit personnel record' : 'Register personnel'}
      description={record ? `${record.service_number} · changes are recorded in the audit trail` : 'Add a serving member of the Armed Forces to the central database.'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="pform" type="submit" loading={busy}>{record ? 'Save changes' : 'Register'}</Button></>}>
      <form id="pform" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2">
          <Field label="Full name" htmlFor="pf-name" error={touched ? errs.name : null}>
            <Input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} invalid={touched && !!errs.name} />
          </Field>
        </div>
        <Field label="Service number" htmlFor="pf-sn" error={touched ? errs.sn : null} hint="Stored in capitals without spaces">
          <Input id="pf-sn" value={sn} onChange={(e) => setSn(e.target.value)} className="font-mono uppercase" maxLength={35} invalid={touched && !!errs.sn} />
        </Field>
        <Field label="Service" htmlFor="pf-svc">
          <Select id="pf-svc" value={service} disabled={!!record || perm.scope !== null} onChange={(e) => { setService(e.target.value as ServiceCode); setRank(''); }}>
            {SERVICES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label="Rank" htmlFor="pf-rank" error={touched ? errs.rank : null}>
          <Input id="pf-rank" list="rank-options" value={rank} onChange={(e) => setRank(e.target.value)} maxLength={60} invalid={touched && !!errs.rank} placeholder="Choose or type a rank" />
          <datalist id="rank-options">{ranks.map((r) => <option key={r} value={r} />)}</datalist>
        </Field>
        {!record && (
          <Field label="Status" htmlFor="pf-status">
            <Select id="pf-status" value={status} onChange={(e) => setStatus(e.target.value as PersonnelStatus)}>
              <option value="active">Active</option><option value="suspended">Suspended</option><option value="inactive">Inactive</option>
            </Select>
          </Field>
        )}
        {!record && (
          <label className="flex items-start gap-3 rounded-xl border border-dashed border-gold-500/40 bg-gold-50/60 px-3.5 py-3 sm:col-span-2">
            <Checkbox label="Mark as test data" checked={isTest} onChange={setIsTest} />
            <span className="text-[13px] text-ink/80"><b className="font-semibold text-ink">Mark as test data.</b> Keep this on until live personnel data has been approved for upload.</span>
          </label>
        )}
        {error && <div className="sm:col-span-2"><Alert tone="bad">{error}</Alert></div>}
      </form>
    </Modal>
  );
}

function StatusModal({ action, onClose, onDone }: { action: { ids: string[]; to: PersonnelStatus } | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setReason(''); setError(null); }, [action]);
  if (!action) return <Modal open={false} onClose={onClose} title="">{null}</Modal>;
  const verb = { active: 'Activate', suspended: 'Suspend', inactive: 'Deactivate' }[action.to];
  async function go() {
    if (action!.to !== 'active' && !reason.trim()) { setError('Give a reason. It is recorded in the audit trail.'); return; }
    setBusy(true);
    const { data, error: e } = await supabase.rpc('admin_set_personnel_status', { p_ids: action!.ids, p_status: action!.to, p_reason: reason.trim() });
    setBusy(false);
    if (e) { setError(friendlyError(e)); return; }
    const r = data as { updated: number; coupons_revoked: number };
    onDone(`${r.updated} record(s) updated${r.coupons_revoked ? `, ${r.coupons_revoked} coupon(s) revoked` : ''}`);
  }
  return (
    <Modal open onClose={onClose} size="sm" title={`${verb} ${action.ids.length === 1 ? 'record' : `${action.ids.length} records`}`}
      description={action.to === 'active' ? 'The person will be able to verify and generate coupons.' : 'The person will no longer be able to verify. Unused coupons are revoked if that setting is on.'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={action.to === 'active' ? 'primary' : 'danger'} loading={busy} onClick={go}>{verb}</Button></>}>
      <Field label="Reason" htmlFor="st-reason" optional={action.to === 'active'}>
        <Textarea id="st-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={action.to === 'suspended' ? 'For example: administrative review' : 'For example: record entered in error'} />
      </Field>
      {error && <Alert tone="bad" className="mt-3">{error}</Alert>}
    </Modal>
  );
}

function RemoveModal({ record, onClose, onDone }: { record: Personnel | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setReason(''); setError(null); }, [record]);
  async function go() {
    if (!reason.trim()) { setError('Give a reason for removing this record.'); return; }
    setBusy(true);
    const { error: e } = await supabase.rpc('admin_delete_personnel', { p_id: record!.id, p_reason: reason.trim() });
    setBusy(false);
    if (e) { setError(friendlyError(e)); return; }
    onDone();
  }
  return (
    <Modal open={!!record} onClose={onClose} size="sm" title="Remove personnel record"
      description={record ? `${record.service_number} · ${record.full_name}` : ''}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} onClick={go}>Remove permanently</Button></>}>
      <p className="mb-4 text-[13.5px] text-ink/75">Use this for records entered in error or for personnel who have retired, since MPAVS holds serving personnel only. Records with coupon history cannot be removed; deactivate them instead.</p>
      <Field label="Reason" htmlFor="rm-reason">
        <Textarea id="rm-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="For example: retired from service" />
      </Field>
      {error && <Alert tone="bad" className="mt-3">{error}</Alert>}
    </Modal>
  );
}
