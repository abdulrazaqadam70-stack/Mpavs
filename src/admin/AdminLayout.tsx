import { AnimatePresence, motion } from 'motion/react';
import {
  Bell, ChevronsLeft, ChevronsRight, ClipboardList, FileBarChart2, LayoutDashboard, LogOut, Menu as MenuIcon,
  ScanSearch, Settings, ShieldCheck, Ticket, Upload, UserCog, Users, X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth, usePermissions } from '../auth/AuthProvider';
import { Logo, Menu, MenuItem, Spinner, cx } from '../components/ui';
import { roleTitle, actionLabel } from '../lib/constants';
import { timeAgo } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { DashboardData } from '../lib/types';

interface NavItem { to: string; label: string; icon: ReactNode; show: boolean; end?: boolean }

export function RequireAdmin() {
  const { loading, session, profile, ready } = useAuth();
  if (loading) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (!session || !profile || !profile.is_active) return <Navigate to="/admin/login" replace />;
  if (!ready) return <Navigate to="/admin/mfa" replace />;
  return <AdminLayout />;
}

function AdminLayout() {
  const { profile, signOut } = useAuth();
  const perm = usePermissions();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('mpavs-sidebar') === 'collapsed'; } catch { return false; }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  useEffect(() => { try { localStorage.setItem('mpavs-sidebar', collapsed ? 'collapsed' : 'open'); } catch { /* ignore */ } }, [collapsed]);

  const groups: { label: string; items: NavItem[] }[] = [
    { label: 'Overview', items: [
      { to: '/admin', label: 'Dashboard', icon: <LayoutDashboard />, show: true, end: true },
    ] },
    { label: 'Personnel', items: [
      { to: '/admin/personnel', label: 'Personnel database', icon: <Users />, show: true, end: true },
      { to: '/admin/personnel/upload', label: 'Bulk upload', icon: <Upload />, show: perm.canManagePersonnel },
    ] },
    { label: 'Activity', items: [
      { to: '/admin/verifications', label: 'Verifications', icon: <ScanSearch />, show: true },
      { to: '/admin/coupons', label: 'Coupons', icon: <Ticket />, show: true },
      { to: '/admin/reports', label: 'Reports', icon: <FileBarChart2 />, show: true },
      { to: '/admin/audit', label: 'Audit trail', icon: <ClipboardList />, show: perm.canViewAudit },
    ] },
    { label: 'Administration', items: [
      { to: '/admin/users', label: 'Administrators', icon: <UserCog />, show: perm.canManageUsers },
      { to: '/admin/settings', label: 'System settings', icon: <Settings />, show: perm.canManageSettings },
    ] },
  ];

  const sidebar = (isMobile: boolean) => (
    <div className="flex h-full flex-col">
      <div className={cx('flex h-16 items-center border-b border-white/[0.06]', collapsed && !isMobile ? 'justify-center px-2' : 'justify-between px-5')}>
        <Link to="/admin" className="focus-ring rounded-lg"><Logo light compact={collapsed && !isMobile} /></Link>
        {isMobile && (
          <button onClick={() => setMobileOpen(false)} className="focus-ring rounded-lg p-1.5 text-white/60 hover:text-white" aria-label="Close menu"><X className="size-5" /></button>
        )}
      </div>
      <nav className="scrollbar-thin flex-1 overflow-y-auto px-3 py-4" aria-label="Administration">
        {groups.map((g) => {
          const items = g.items.filter((i) => i.show);
          if (!items.length) return null;
          return (
            <div key={g.label} className="mb-5">
              {!(collapsed && !isMobile) && <div className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-white/35">{g.label}</div>}
              <ul className="space-y-0.5">
                {items.map((i) => (
                  <li key={i.to}>
                    <NavLink to={i.to} end={i.end} title={collapsed && !isMobile ? i.label : undefined}
                      className={({ isActive }) => cx(
                        'focus-ring group relative flex items-center gap-3 rounded-lg py-2 text-[13.5px] font-medium transition-colors [&>svg]:size-[18px] [&>svg]:shrink-0',
                        collapsed && !isMobile ? 'justify-center px-2' : 'px-3',
                        isActive ? 'bg-white/[0.08] text-white' : 'text-white/60 hover:bg-white/[0.04] hover:text-white',
                      )}>
                      {({ isActive }) => (
                        <>
                          {isActive && <motion.span layoutId={`nav-${isMobile}`} className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-gold-400" />}
                          {i.icon}
                          {!(collapsed && !isMobile) && <span className="truncate">{i.label}</span>}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="border-t border-white/[0.06] p-3">
        {!(collapsed && !isMobile) && (
          <div className="mb-2 rounded-xl bg-white/[0.04] px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-gold-300"><ShieldCheck className="size-3.5" /> Secured session</div>
            <div className="mt-0.5 text-[11.5px] text-white/45">MFA verified · auto sign-out after 15 min idle</div>
          </div>
        )}
        {!isMobile && (
          <button onClick={() => setCollapsed((c) => !c)}
            className={cx('focus-ring flex w-full items-center gap-2 rounded-lg py-2 text-[12.5px] font-medium text-white/50 hover:bg-white/[0.04] hover:text-white', collapsed ? 'justify-center' : 'px-3')}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" /> Collapse</>}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-paper">
      {/* Desktop sidebar */}
      <motion.aside animate={{ width: collapsed ? 76 : 256 }} transition={{ type: 'spring', stiffness: 380, damping: 38 }}
        className="fixed inset-y-0 left-0 z-30 hidden overflow-hidden bg-navy-950 lg:block">
        {sidebar(false)}
      </motion.aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-navy-950/50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside className="fixed inset-y-0 left-0 z-50 w-[272px] bg-navy-950 lg:hidden" initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: 'spring', stiffness: 400, damping: 40 }}>
              {sidebar(true)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className={cx('min-w-0 transition-[padding] duration-300 ease-out', collapsed ? 'lg:pl-[76px]' : 'lg:pl-[256px]')}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line/80 bg-white/85 px-4 backdrop-blur-md sm:px-6">
          <button onClick={() => setMobileOpen(true)} className="focus-ring -ml-1 rounded-lg p-2 text-ink lg:hidden" aria-label="Open menu"><MenuIcon className="size-5" /></button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-medium text-muted">{roleTitle(profile!.role, profile!.service)}</div>
            <div className="truncate font-display text-[14.5px] font-bold text-ink">Military Personnel Air Travel Verification</div>
          </div>
          <Notifications />
          <Menu label="Account menu" trigger={
            <span className="flex items-center gap-2.5 rounded-lg py-1 pl-1 pr-2 hover:bg-navy-50">
              <span className="grid size-8 place-items-center rounded-full bg-navy-900 text-[12px] font-bold text-gold-300">
                {profile!.full_name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}
              </span>
              <span className="hidden text-left sm:block">
                <span className="block max-w-[160px] truncate text-[13px] font-semibold text-ink">{profile!.full_name}</span>
                <span className="block max-w-[160px] truncate text-[11.5px] text-muted">{profile!.email}</span>
              </span>
            </span>
          }>
            {(close) => (
              <>
                <div className="border-b border-line px-2.5 pb-2.5 pt-1.5">
                  <div className="text-[13px] font-semibold text-ink">{profile!.rank_title ? `${profile!.rank_title} ` : ''}{profile!.full_name}</div>
                  <div className="text-[12px] text-muted">{roleTitle(profile!.role, profile!.service)}</div>
                </div>
                <div className="pt-1.5">
                  <MenuItem icon={<LogOut />} onClick={() => { close(); signOut(); }}>Sign out</MenuItem>
                </div>
              </>
            )}
          </Menu>
        </header>
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <AnimatePresence mode="wait">
            <motion.div key={location.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}

function Notifications() {
  const [data, setData] = useState<Pick<DashboardData, 'alerts' | 'recent_activity'> | null>(null);
  const [seen, setSeen] = useState(false);
  const load = () => supabase.rpc('admin_dashboard', { p_from: new Date(Date.now() - 7 * 864e5).toISOString(), p_to: new Date().toISOString() })
    .then(({ data: d }) => d && setData(d as DashboardData));
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, []);
  const count = (data?.alerts.length ?? 0);
  return (
    <Menu label="Notifications" trigger={
      <span className="relative grid size-9 place-items-center rounded-lg text-muted hover:bg-navy-50 hover:text-ink" onClick={() => setSeen(true)}>
        <Bell className="size-[18px]" />
        {count > 0 && !seen && <span className="absolute right-1.5 top-1.5 grid size-4 place-items-center rounded-full bg-bad text-[9.5px] font-bold text-white">{count}</span>}
      </span>
    }>
      {() => (
        <div className="w-[min(340px,85vw)]">
          <div className="px-2.5 pb-2 pt-1 text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">Alerts</div>
          {data?.alerts.length ? data.alerts.map((a, i) => (
            <div key={i} className="mb-1 flex gap-2.5 rounded-lg px-2.5 py-2 hover:bg-paper">
              <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', a.level === 'critical' ? 'bg-bad' : a.level === 'warning' ? 'bg-warn' : 'bg-info')} />
              <div><div className="text-[13px] font-semibold text-ink">{a.title}</div><div className="text-[12px] text-muted">{a.detail}</div></div>
            </div>
          )) : <div className="px-2.5 py-2 text-[13px] text-muted">No alerts.</div>}
          <div className="mt-1 border-t border-line px-2.5 pb-1 pt-2.5 text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">Recent activity</div>
          {(data?.recent_activity ?? []).slice(0, 5).map((r, i) => (
            <div key={i} className="flex items-baseline justify-between gap-3 px-2.5 py-1.5 text-[12.5px]">
              <span className="truncate text-ink">{actionLabel(r.action)} <span className="text-muted">{r.entity_ref}</span></span>
              <span className="shrink-0 text-muted">{timeAgo(r.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </Menu>
  );
}
