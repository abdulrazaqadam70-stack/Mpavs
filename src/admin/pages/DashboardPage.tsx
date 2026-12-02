import { motion } from 'motion/react';
import { AlertTriangle, ArrowUpRight, CheckCircle2, Info, RefreshCw, ShieldAlert, Ticket, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth, usePermissions } from '../../auth/AuthProvider';
import { Alert, AnimatedNumber, Button, Panel, PanelHeader, Segmented, Select, Skeleton, TestBadge, cx } from '../../components/ui';
import { COUPON_STATUS, SERVICES, SERVICE_HEX, actionLabel, serviceName } from '../../lib/constants';
import { fmtNum, isoDaysAgo, pct, timeAgo } from '../../lib/format';
import { friendlyError, supabase } from '../../lib/supabase';
import type { CouponStatus, DashboardData, ServiceCode } from '../../lib/types';

const RANGES = [{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }] as const;
type Range = (typeof RANGES)[number]['value'];

const COUPON_HEX: Record<CouponStatus, string> = {
  generated: '#2f5fb3', redeemed: '#1f7a4f', expired: '#98a1b0', cancelled: '#b8892e', revoked: '#b42318',
};

const tooltipStyle = {
  contentStyle: { borderRadius: 12, border: '1px solid #e4e7ec', boxShadow: '0 12px 30px -12px rgb(6 15 33 / .25)', fontSize: 12.5, padding: '8px 12px' },
  labelStyle: { fontWeight: 600, color: '#0e1726', marginBottom: 4 },
};

const stagger = (i: number) => ({ initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { delay: 0.04 * i, duration: 0.45, ease: [0.22, 1, 0.36, 1] as const } });

export function DashboardPage() {
  const { profile } = useAuth();
  const perm = usePermissions();
  const [range, setRange] = useState<Range>('30');
  const [service, setService] = useState<ServiceCode | ''>('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: d, error: e } = await supabase.rpc('admin_dashboard', {
      p_from: isoDaysAgo(Number(range) - 1), p_to: new Date().toISOString(), p_service: service || null,
    });
    if (e) setError(friendlyError(e)); else { setData(d as DashboardData); setError(null); }
    setLoading(false);
  }, [range, service]);
  useEffect(() => { load(); }, [load]);

  const series = useMemo(() => (data?.series ?? []).map((s) => ({
    ...s, label: new Date(s.day).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
  })), [data]);

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const scopeLabel = data?.service ? serviceName(data.service) : 'All Services';

  const p = data?.personnel;
  const v = data?.verifications;
  const c = data?.coupons;
  const totalVer = (v?.success ?? 0) + (v?.failed ?? 0);

  return (
    <div>
      <motion.div {...stagger(0)} className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-gold-600">Command overview · {scopeLabel}</div>
          <h1 className="mt-1.5 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink sm:text-[32px]">{greet}, {profile?.full_name.split(' ')[0]}</h1>
          <p className="mt-1 text-[14px] text-muted">Personnel records, verification activity and coupon issuance at a glance.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {perm.scope === null && (
            <div className="w-[170px]">
              <Select aria-label="Service filter" value={service} onChange={(e) => setService(e.target.value as ServiceCode | '')}>
                <option value="">All Services</option>
                {SERVICES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </Select>
            </div>
          )}
          <Segmented value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.value, label: r.label }))} />
          <Button variant="secondary" size="md" onClick={load} aria-label="Refresh" icon={<RefreshCw className={cx('size-4', loading && 'animate-spin')} />} />
        </div>
      </motion.div>

      {error && <Alert tone="bad" className="mb-6">{error}</Alert>}

      {/* Row 1: personnel hero + verification summary */}
      <div className="grid gap-5 xl:grid-cols-[1.35fr_1fr]">
        <motion.section {...stagger(1)} className="relative overflow-hidden rounded-2xl bg-navy-950 p-6 text-white shadow-pop sm:p-7">
          <div className="hero-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden />
          <div className="pointer-events-none absolute -right-20 -top-28 size-80 rounded-full bg-[radial-gradient(closest-side,rgb(47_95_179/0.35),transparent)]" aria-hidden />
          <div className="relative">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-white/50">Total personnel records</div>
                <div className="mt-2 font-display text-[48px] font-extrabold leading-none tracking-[-0.03em] sm:text-[56px]">
                  {p ? <AnimatedNumber value={p.total} /> : <Skeleton className="h-12 w-40 bg-white/10" />}
                </div>
                {p && <div className="mt-2 text-[13px] text-white/55">+{fmtNum(p.added_in_range)} registered in the last {range} days</div>}
              </div>
              {p && p.test_data > 0 && <TestBadge className="border-gold-300/50 bg-gold-400/10 text-gold-200" />}
            </div>

            {/* Service distribution: segmented bar */}
            <div className="mt-7">
              <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-white/5" role="img"
                aria-label={p ? SERVICES.map((s) => `${s.name} ${p.by_service[s.code]}`).join(', ') : 'Loading'}>
                {p && SERVICES.map((s) => p.by_service[s.code] > 0 && (
                  <motion.div key={s.code} initial={{ width: 0 }} animate={{ width: `${pct(p.by_service[s.code], p.total)}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                    style={{ backgroundColor: SERVICE_HEX[s.code] }} className="h-full first:rounded-l-full last:rounded-r-full" />
                ))}
              </div>
              <div className="mt-5 grid grid-cols-3 gap-3">
                {SERVICES.filter((s) => !data?.service || data.service === s.code).map((s) => (
                  <div key={s.code} className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[12px] font-medium text-white/60">
                      <span className="size-2 rounded-sm" style={{ backgroundColor: SERVICE_HEX[s.code] }} />
                      <span className="truncate">{s.short}</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-display text-[22px] font-bold tabular sm:text-[26px]">{p ? <AnimatedNumber value={p.by_service[s.code]} /> : '—'}</span>
                      {p && <span className="text-[12px] text-white/45">{pct(p.by_service[s.code], p.total)}%</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Status strip */}
            <div className="mt-6 grid grid-cols-3 divide-x divide-white/10 rounded-xl bg-white/[0.04] ring-1 ring-white/[0.06]">
              {([['active', 'Active', '#6fd3a2'], ['suspended', 'Suspended', '#f0b44c'], ['inactive', 'Inactive', '#a3acbb']] as const).map(([k, label, col]) => (
                <div key={k} className="px-4 py-3">
                  <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-white/55"><span className="size-1.5 rounded-full" style={{ background: col }} />{label}</div>
                  <div className="mt-0.5 font-display text-[19px] font-bold tabular">{p ? <AnimatedNumber value={p.by_status[k]} /> : '—'}</div>
                </div>
              ))}
            </div>
          </div>
        </motion.section>

        <motion.div {...stagger(2)}>
          <Panel className="h-full">
            <PanelHeader eyebrow={`Last ${range} days`} title="Verification outcomes" actions={<Link to="/admin/verifications" className="focus-ring inline-flex items-center gap-1 rounded text-[12.5px] font-semibold text-navy-600 hover:text-navy-900">View all <ArrowUpRight className="size-3.5" /></Link>} />
            <div className="grid grid-cols-2 gap-px px-5 pt-5 sm:px-6">
              <div>
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-muted"><CheckCircle2 className="size-3.5 text-ok" /> Successful</div>
                <div className="mt-1 font-display text-[34px] font-extrabold leading-none tracking-[-0.02em] text-ink">{v ? <AnimatedNumber value={v.success} /> : <Skeleton className="h-9 w-20" />}</div>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-muted"><XCircle className="size-3.5 text-bad" /> Unsuccessful</div>
                <div className="mt-1 font-display text-[34px] font-extrabold leading-none tracking-[-0.02em] text-ink">{v ? <AnimatedNumber value={v.failed} /> : <Skeleton className="h-9 w-20" />}</div>
              </div>
            </div>
            <div className="px-5 pt-4 sm:px-6">
              <div className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-[#eef0f3]">
                <motion.div className="h-full rounded-l-full bg-ok" initial={{ width: 0 }} animate={{ width: `${pct(v?.success ?? 0, totalVer)}%` }} transition={{ duration: 0.8 }} />
                <motion.div className="h-full rounded-r-full bg-bad" initial={{ width: 0 }} animate={{ width: `${pct(v?.failed ?? 0, totalVer)}%` }} transition={{ duration: 0.8 }} />
              </div>
              <div className="mt-1.5 text-[12px] text-muted">{pct(v?.success ?? 0, totalVer)}% success rate across {fmtNum(totalVer)} attempts</div>
            </div>
            <div className="h-[170px] px-2 pb-3 pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series} margin={{ top: 4, right: 12, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gOk" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1f7a4f" stopOpacity={0.18} /><stop offset="100%" stopColor="#1f7a4f" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#eef0f3" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5b6577' }} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5b6577' }} tickLine={false} axisLine={false} width={40} />
                  <Tooltip {...tooltipStyle} cursor={{ stroke: '#c4d0e4', strokeWidth: 1 }} />
                  <Area type="monotone" dataKey="success" name="Successful" stroke="#1f7a4f" strokeWidth={2} fill="url(#gOk)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} />
                  <Area type="monotone" dataKey="failed" name="Unsuccessful" stroke="#b42318" strokeWidth={2} fill="transparent" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </motion.div>
      </div>

      {/* Row 2: coupons */}
      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <motion.div {...stagger(3)}>
          <Panel className="h-full">
            <PanelHeader eyebrow="All time" title="Coupon status" actions={<Link to="/admin/coupons" className="focus-ring inline-flex items-center gap-1 rounded text-[12.5px] font-semibold text-navy-600 hover:text-navy-900">Manage <ArrowUpRight className="size-3.5" /></Link>} />
            <div className="flex flex-col items-center gap-5 p-5 sm:flex-row sm:p-6">
              <div className="relative size-[150px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={c ? (Object.keys(COUPON_HEX) as CouponStatus[]).map((k) => ({ name: COUPON_STATUS[k].label, value: c.by_status[k], key: k })) : []}
                      dataKey="value" innerRadius={52} outerRadius={72} paddingAngle={2} stroke="#fff" strokeWidth={2} startAngle={90} endAngle={-270}>
                      {(Object.keys(COUPON_HEX) as CouponStatus[]).map((k) => <Cell key={k} fill={COUPON_HEX[k]} />)}
                    </Pie>
                    <Tooltip {...tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                  <div><div className="font-display text-[24px] font-extrabold leading-none text-ink">{c ? <AnimatedNumber value={c.total} /> : '—'}</div><div className="mt-1 text-[11px] text-muted">coupons</div></div>
                </div>
              </div>
              <ul className="w-full space-y-1.5">
                {(Object.keys(COUPON_HEX) as CouponStatus[]).map((k) => (
                  <li key={k} className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="flex items-center gap-2 text-ink/80"><span className="size-2.5 rounded-sm" style={{ background: COUPON_HEX[k] }} />{COUPON_STATUS[k].label}</span>
                    <span className="font-semibold tabular text-ink">{fmtNum(c?.by_status[k])}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Panel>
        </motion.div>

        <motion.div {...stagger(4)}>
          <Panel className="h-full">
            <PanelHeader eyebrow={`Last ${range} days`} title="Coupon generation trend"
              description={c ? `${fmtNum(c.generated_in_range)} coupons generated in this period` : undefined} />
            <div className="h-[230px] px-2 pb-4 pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series} margin={{ top: 4, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#eef0f3" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5b6577' }} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5b6577' }} tickLine={false} axisLine={false} width={40} />
                  <Tooltip {...tooltipStyle} cursor={{ fill: '#f2f5fa' }} />
                  <Bar dataKey="coupons" name="Coupons generated" fill="#1d3058" radius={[4, 4, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </motion.div>
      </div>

      {/* Row 3: alerts, activity, status breakdown */}
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <motion.div {...stagger(5)}>
          <Panel className="h-full">
            <PanelHeader title="System alerts" description="Conditions needing attention" />
            <ul className="space-y-2 p-5 sm:p-6">
              {!data && <Skeleton className="h-16 w-full" />}
              {data && data.alerts.length === 0 && (
                <li className="flex items-center gap-3 rounded-xl bg-ok-soft/60 px-4 py-3 text-[13px] text-ok"><CheckCircle2 className="size-4" /> All systems normal. No alerts.</li>
              )}
              {data?.alerts.map((a, i) => {
                const Icon = a.level === 'critical' ? ShieldAlert : a.level === 'warning' ? AlertTriangle : Info;
                const tone = a.level === 'critical' ? 'bg-bad-soft text-bad' : a.level === 'warning' ? 'bg-warn-soft text-warn' : 'bg-info-soft text-info';
                return (
                  <li key={i} className="flex gap-3 rounded-xl border border-line px-3.5 py-3">
                    <span className={cx('grid size-8 shrink-0 place-items-center rounded-lg', tone)}><Icon className="size-4" /></span>
                    <div className="min-w-0"><div className="text-[13.5px] font-semibold text-ink">{a.title}</div><div className="text-[12.5px] text-muted">{a.detail}</div></div>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </motion.div>

        <motion.div {...stagger(6)} className="lg:col-span-1">
          <Panel className="h-full">
            <PanelHeader title="Recent activity" actions={perm.canViewAudit ? <Link to="/admin/audit" className="focus-ring inline-flex items-center gap-1 rounded text-[12.5px] font-semibold text-navy-600 hover:text-navy-900">Audit trail <ArrowUpRight className="size-3.5" /></Link> : undefined} />
            <ol className="relative mx-5 my-5 space-y-4 border-l border-line pl-5 sm:mx-6">
              {!data && <Skeleton className="h-24 w-full" />}
              {data?.recent_activity.slice(0, 7).map((r, i) => (
                <li key={i} className="relative">
                  <span className={cx('absolute -left-[25px] top-1.5 size-2 rounded-full ring-4 ring-white', r.outcome === 'success' ? 'bg-navy-500' : 'bg-bad')} />
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[13px] font-semibold text-ink">{actionLabel(r.action)}</span>
                    <span className="shrink-0 text-[11.5px] text-muted">{timeAgo(r.created_at)}</span>
                  </div>
                  <div className="truncate text-[12px] text-muted">{r.entity_ref ?? '—'} · {r.actor_label}</div>
                </li>
              ))}
              {data && data.recent_activity.length === 0 && <li className="text-[13px] text-muted">No recent activity.</li>}
            </ol>
          </Panel>
        </motion.div>

        <motion.div {...stagger(7)}>
          <Panel className="h-full">
            <PanelHeader title="Verification breakdown" description={`Outcomes, last ${range} days`} />
            <ul className="space-y-3 p-5 sm:p-6">
              {v && Object.entries(v.by_outcome).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map(([k, n]) => (
                <li key={k}>
                  <div className="flex justify-between text-[12.5px]"><span className="text-ink/80">{({ success: 'Verified', not_found: 'Not found', name_mismatch: 'Name mismatch', suspended: 'Suspended', inactive: 'Inactive', rate_limited: 'Rate limited', invalid_input: 'Invalid input', service_not_eligible: 'Service not eligible', portal_closed: 'Portal closed' } as Record<string, string>)[k] ?? k}</span><span className="font-semibold tabular">{fmtNum(n)}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#eef0f3]">
                    <motion.div className={cx('h-full rounded-full', k === 'success' ? 'bg-ok' : k === 'suspended' || k === 'rate_limited' ? 'bg-warn' : k === 'inactive' ? 'bg-[#8a93a3]' : 'bg-bad')}
                      initial={{ width: 0 }} animate={{ width: `${pct(n ?? 0, totalVer)}%` }} transition={{ duration: 0.8 }} />
                  </div>
                </li>
              ))}
              {v && totalVer === 0 && <li className="text-[13px] text-muted">No verification attempts in this period.</li>}
              {!v && <Skeleton className="h-24 w-full" />}
            </ul>
          </Panel>
        </motion.div>
      </div>

      {p && p.test_data > 0 && (
        <p className="mt-6 flex items-center gap-2 text-[12px] text-muted"><Ticket className="size-3.5" /> {fmtNum(p.test_data)} records are labelled test data. They are invented for demonstration and are not genuine personnel.</p>
      )}
    </div>
  );
}
