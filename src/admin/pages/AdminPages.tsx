import { motion } from 'motion/react';
import { Copy, KeyRound, MoreHorizontal, Pencil, Plus, Power, Save, ShieldCheck, Smartphone, UserCog } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import {
  Alert, Badge, Button, Checkbox, EmptyState, Field, Input, Menu, MenuItem, Modal, PageHeader, Panel, PanelHeader, Select, ServiceChip, Spinner, Switch, cx, useToast,
} from '../../components/ui';
import { SkeletonRows, TableWrap, Td, Th, Tr } from '../../components/ui/table';
import { ROLE_LABEL, SERVICES, roleTitle } from '../../lib/constants';
import { fmtDateTime, timeAgo } from '../../lib/format';
import { friendlyError, supabase } from '../../lib/supabase';
import type { AdminRole, AdminUser, ServiceCode, SettingRow } from '../../lib/types';

/* =================================================================== Administrators */
async function callAdminFn(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body });
  if (error) {
    let msg = 'The request could not be completed.';
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return data as { ok: boolean; temporary_password?: string };
}

export function UsersPage() {
  const { profile } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState<AdminUser[] | null>(null);
  const [editing, setEditing] = useState<AdminUser | 'new' | null>(null);
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const [confirm, setConfirm] = useState<{ user: AdminUser; kind: 'deactivate' | 'activate' | 'reset_password' | 'reset_mfa' } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from('admin_users').select('*').order('role').order('full_name');
    setRows((data as AdminUser[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function runConfirm() {
    if (!confirm) return;
    setBusy(true);
    try {
      const { user, kind } = confirm;
      const res = await callAdminFn(kind === 'activate' || kind === 'deactivate'
        ? { action: 'set_active', user_id: user.id, active: kind === 'activate' }
        : { action: kind, user_id: user.id });
      if (res.temporary_password) setSecret({ email: user.email, password: res.temporary_password });
      toast({ tone: 'ok', title: { activate: 'Account activated', deactivate: 'Account deactivated', reset_password: 'Password reset', reset_mfa: 'Authenticator reset' }[kind] });
      setConfirm(null);
      load();
    } catch (e) {
      toast({ tone: 'bad', title: 'Action failed', body: e instanceof Error ? e.message : undefined });
    } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader eyebrow="Module E · Access management" title="Administrators"
        description="Create and manage DHQ, Service and verification officer accounts. Every administrator signs in with a password and an authenticator app."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add administrator</Button>} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {([['dhq_super_admin', 'Full access to all Services, settings, users and the audit trail'], ['service_admin', 'Manages personnel records of one Service'],
          ['verification_officer', 'Read-only monitoring of verifications and coupons'], ['mfa', 'Authenticator app required for every administrator']] as const).map(([k, d]) => (
          <div key={k} className="rounded-2xl border border-line bg-white px-4 py-3.5">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">{k === 'mfa' ? <ShieldCheck className="size-4 text-gold-600" /> : <UserCog className="size-4 text-navy-500" />}{k === 'mfa' ? 'Multi-factor sign-in' : ROLE_LABEL[k]}</div>
            <div className="mt-0.5 text-[12.5px] text-muted">{d}</div>
            {k !== 'mfa' && <div className="mt-2 font-display text-[20px] font-bold tabular">{rows?.filter((r) => r.role === k).length ?? '–'}</div>}
          </div>
        ))}
      </div>

      <Panel>
        <TableWrap>
          <thead><tr><Th>Name</Th><Th>Role</Th><Th>Service scope</Th><Th>Status</Th><Th>Last sign-in</Th><Th className="w-12"><span className="sr-only">Actions</span></Th></tr></thead>
          <tbody>
            {!rows ? <SkeletonRows cols={6} rows={5} /> : rows.map((u) => (
              <Tr key={u.id}>
                <Td><div className="font-semibold text-ink">{u.rank_title ? `${u.rank_title} ` : ''}{u.full_name}{u.id === profile?.id && <span className="ml-2 text-[11.5px] font-medium text-muted">(you)</span>}</div><div className="text-[12px] text-muted">{u.email}</div></Td>
                <Td className="whitespace-nowrap">{roleTitle(u.role, u.service)}</Td>
                <Td>{u.service ? <ServiceChip code={u.service} /> : <span className="text-[12.5px] font-medium text-muted">All Services</span>}</Td>
                <Td>{u.is_active ? <Badge tone="ok">Active</Badge> : <Badge tone="neutral">Deactivated</Badge>}</Td>
                <Td className="whitespace-nowrap text-muted" title={fmtDateTime(u.last_login_at)}>{u.last_login_at ? timeAgo(u.last_login_at) : 'Never'}</Td>
                <Td>
                  <Menu label={`Actions for ${u.full_name}`} trigger={<span className="grid size-8 place-items-center rounded-lg text-muted hover:bg-navy-50 hover:text-ink"><MoreHorizontal className="size-4" /></span>}>
                    {(close) => (
                      <>
                        <MenuItem icon={<Pencil />} onClick={() => { close(); setEditing(u); }}>Edit role and scope</MenuItem>
                        <MenuItem icon={<KeyRound />} onClick={() => { close(); setConfirm({ user: u, kind: 'reset_password' }); }}>Reset password</MenuItem>
                        <MenuItem icon={<Smartphone />} onClick={() => { close(); setConfirm({ user: u, kind: 'reset_mfa' }); }}>Reset authenticator</MenuItem>
                        {u.id !== profile?.id && <><div className="my-1 h-px bg-line" />
                          <MenuItem danger={u.is_active} icon={<Power />} onClick={() => { close(); setConfirm({ user: u, kind: u.is_active ? 'deactivate' : 'activate' }); }}>{u.is_active ? 'Deactivate account' : 'Reactivate account'}</MenuItem></>}
                      </>
                    )}
                  </Menu>
                </Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
        {rows && rows.length === 0 && <EmptyState icon={<UserCog className="size-5" />} title="No administrators" />}
      </Panel>

      <AdminForm open={editing !== null} user={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onCreated={(email, password) => { setEditing(null); setSecret({ email, password }); load(); }}
        onSaved={() => { setEditing(null); toast({ tone: 'ok', title: 'Administrator updated' }); load(); }} />

      <Modal open={!!confirm} onClose={() => setConfirm(null)} size="sm"
        title={confirm ? { deactivate: 'Deactivate account', activate: 'Reactivate account', reset_password: 'Reset password', reset_mfa: 'Reset authenticator' }[confirm.kind] : ''}
        description={confirm?.user.email}
        footer={<><Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button><Button variant={confirm?.kind === 'deactivate' ? 'danger' : 'primary'} loading={busy} onClick={runConfirm}>Confirm</Button></>}>
        <p className="text-[13.5px] text-ink/75">
          {confirm?.kind === 'deactivate' && 'The administrator will lose access immediately and cannot sign in until reactivated.'}
          {confirm?.kind === 'activate' && 'The administrator will be able to sign in again.'}
          {confirm?.kind === 'reset_password' && 'A new temporary password will be generated and shown once. Share it securely.'}
          {confirm?.kind === 'reset_mfa' && 'Their authenticator app is removed. They will set up a new one at next sign-in.'}
        </p>
      </Modal>

      <Modal open={!!secret} onClose={() => setSecret(null)} size="sm" title="Temporary password" description={secret?.email}
        footer={<Button onClick={() => setSecret(null)}>Done</Button>}>
        <Alert tone="warn" className="mb-4">This password is shown once. Share it through a secure channel. The administrator sets up their authenticator at first sign-in.</Alert>
        <div className="flex items-center gap-2 rounded-xl bg-navy-950 px-4 py-3">
          <code className="flex-1 break-all font-mono text-[15px] text-white">{secret?.password}</code>
          <Button size="sm" variant="gold" icon={<Copy className="size-3.5" />} onClick={() => secret && navigator.clipboard.writeText(secret.password)}>Copy</Button>
        </div>
      </Modal>
    </div>
  );
}

function AdminForm({ open, user, onClose, onCreated, onSaved }: { open: boolean; user: AdminUser | null; onClose: () => void; onCreated: (email: string, pw: string) => void; onSaved: () => void }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [rank, setRank] = useState('');
  const [role, setRole] = useState<AdminRole>('service_admin');
  const [service, setService] = useState<ServiceCode | ''>('NA');
  const [mfa, setMfa] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setEmail(user?.email ?? ''); setName(user?.full_name ?? ''); setRank(user?.rank_title ?? '');
    setRole(user?.role ?? 'service_admin'); setService(user ? user.service ?? '' : 'NA'); setMfa(user?.mfa_required ?? true); setError(null);
  }, [open, user]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) { setError('Enter the full name.'); return; }
    if (role === 'service_admin' && !service) { setError('Choose the Service this administrator manages.'); return; }
    setBusy(true);
    try {
      if (user) {
        const { error: err } = await supabase.rpc('admin_update_admin_user', { p_id: user.id, p_full_name: name.trim(), p_rank_title: rank.trim(), p_role: role, p_service: role === 'dhq_super_admin' ? null : service || null, p_mfa_required: mfa });
        if (err) throw new Error(friendlyError(err));
        onSaved();
      } else {
        const res = await callAdminFn({ action: 'create', email: email.trim(), full_name: name.trim(), rank_title: rank.trim(), role, service: role === 'dhq_super_admin' ? null : service || null });
        onCreated(email.trim(), res.temporary_password ?? '');
      }
    } catch (e2) { setError(e2 instanceof Error ? e2.message : 'Could not save.'); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title={user ? 'Edit administrator' : 'Add administrator'} description={user ? user.email : 'A temporary password is generated for the new account.'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="aform" loading={busy}>{user ? 'Save changes' : 'Create account'}</Button></>}>
      <form id="aform" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {!user && <div className="sm:col-span-2"><Field label="Official email address" htmlFor="a-email"><Input id="a-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field></div>}
        <Field label="Full name" htmlFor="a-name"><Input id="a-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>
        <Field label="Rank or title" htmlFor="a-rank" optional><Input id="a-rank" value={rank} onChange={(e) => setRank(e.target.value)} maxLength={60} /></Field>
        <Field label="Role" htmlFor="a-role">
          <Select id="a-role" value={role} onChange={(e) => setRole(e.target.value as AdminRole)}>
            {(Object.keys(ROLE_LABEL) as AdminRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        </Field>
        <Field label="Service scope" htmlFor="a-svc" hint={role === 'verification_officer' ? 'Leave as All Services for a DHQ-level officer.' : undefined}>
          <Select id="a-svc" value={role === 'dhq_super_admin' ? '' : service} disabled={role === 'dhq_super_admin'} onChange={(e) => setService(e.target.value as ServiceCode | '')}>
            {role !== 'service_admin' && <option value="">All Services</option>}
            {SERVICES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </Select>
        </Field>
        {user && (
          <label className="flex items-start gap-3 rounded-xl border border-line px-3.5 py-3 sm:col-span-2">
            <Checkbox label="Require authenticator app" checked={mfa} onChange={setMfa} />
            <span className="text-[13px] text-ink/80"><b className="font-semibold text-ink">Require authenticator app at sign-in.</b> Strongly recommended for every administrator.</span>
          </label>
        )}
        {error && <div className="sm:col-span-2"><Alert tone="bad">{error}</Alert></div>}
      </form>
    </Modal>
  );
}

/* =================================================================== Settings */
const CATEGORY: Record<SettingRow['category'], { title: string; description: string }> = {
  coupon: { title: 'Coupon rules', description: 'Expiry, usage limits and generation restrictions' },
  verification: { title: 'Verification rules', description: 'Portal availability, name matching and abuse protection' },
  eligibility: { title: 'Eligibility', description: 'Which personnel may verify and generate coupons' },
  security: { title: 'Security', description: 'Administrator sign-in and data downloads' },
  notifications: { title: 'Notifications and alerts', description: 'When the dashboard raises alerts' },
};

export function SettingsPage() {
  const toast = useToast();
  const [rows, setRows] = useState<SettingRow[] | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('system_settings').select('*').order('key');
    if (e) setError(friendlyError(e));
    setRows((data as SettingRow[]) ?? []);
    setDraft(Object.fromEntries(((data as SettingRow[]) ?? []).map((r) => [r.key, r.value])));
  }, []);
  useEffect(() => { load(); }, [load]);

  const grouped = useMemo(() => {
    const g: Partial<Record<SettingRow['category'], SettingRow[]>> = {};
    rows?.forEach((r) => { (g[r.category] ??= []).push(r); });
    return g;
  }, [rows]);

  async function save(key: string, value: unknown) {
    setSaving(key);
    const { error: e } = await supabase.rpc('admin_update_setting', { p_key: key, p_value: value });
    setSaving(null);
    if (e) { toast({ tone: 'bad', title: 'Setting not saved', body: friendlyError(e) }); setDraft((d) => ({ ...d, [key]: rows?.find((r) => r.key === key)?.value })); return; }
    toast({ tone: 'ok', title: 'Setting saved', body: 'The change is recorded in the audit trail.' });
    load();
  }

  if (!rows) return <div className="grid place-items-center py-24"><Spinner /></div>;

  return (
    <div>
      <PageHeader eyebrow="Module G · System settings" title="System settings" description="Configure coupon rules, verification rules and security. Every change takes effect immediately and is recorded in the audit trail with its old and new value." />
      {error && <Alert tone="bad" className="mb-5">{error}</Alert>}
      <div className="grid gap-5 xl:grid-cols-2">
        {(Object.keys(CATEGORY) as SettingRow['category'][]).filter((c) => grouped[c]?.length).map((c, i) => (
          <motion.div key={c} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
            <Panel className="h-full">
              <PanelHeader title={CATEGORY[c].title} description={CATEGORY[c].description} />
              <ul className="mt-3 divide-y divide-line">
                {grouped[c]!.map((s) => {
                  const v = draft[s.key];
                  const dirty = JSON.stringify(v) !== JSON.stringify(s.value);
                  return (
                    <li key={s.key} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4 sm:px-6">
                      <div className="min-w-0 flex-1 basis-[240px]">
                        <div className="text-[13.5px] font-semibold text-ink">{s.label}</div>
                        <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{s.description}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        {typeof s.value === 'boolean' && (
                          <Switch label={s.label} checked={v as boolean} disabled={saving === s.key} onChange={(nv) => { setDraft((d) => ({ ...d, [s.key]: nv })); save(s.key, nv); }} />
                        )}
                        {typeof s.value === 'number' && (
                          <>
                            <Input aria-label={s.label} type="number" min={0} value={String(v ?? '')} className="w-24 text-right tabular"
                              onChange={(e) => setDraft((d) => ({ ...d, [s.key]: e.target.value === '' ? '' : Number(e.target.value) }))} />
                            <Button size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty || v === ''} loading={saving === s.key} icon={<Save className="size-3.5" />} onClick={() => save(s.key, v)}>Save</Button>
                          </>
                        )}
                        {Array.isArray(s.value) && s.key === 'eligible_services' && (
                          <div className="flex flex-wrap gap-1.5">
                            {SERVICES.map((svc) => {
                              const on = (v as string[]).includes(svc.code);
                              return (
                                <button key={svc.code} type="button" disabled={saving === s.key}
                                  onClick={() => { const nv = on ? (v as string[]).filter((x) => x !== svc.code) : [...(v as string[]), svc.code]; setDraft((d) => ({ ...d, [s.key]: nv })); save(s.key, nv); }}
                                  className={cx('focus-ring rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold ring-1 ring-inset transition-colors', on ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-muted ring-line hover:text-ink')}>
                                  {svc.short}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          </motion.div>
        ))}
      </div>
      <p className="mt-6 text-[12.5px] text-muted">Only active personnel can ever be verified; suspended, inactive and retired personnel are always refused. This rule is fixed and cannot be changed here.</p>
    </div>
  );
}
