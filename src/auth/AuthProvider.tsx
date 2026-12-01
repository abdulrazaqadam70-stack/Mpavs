import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import type { AdminUser } from '../lib/types';

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: AdminUser | null;
  /** 'aal1' after password, 'aal2' after authenticator code */
  aal: 'aal1' | 'aal2' | null;
  /** True when this administrator must complete MFA before seeing data */
  mfaRequired: boolean;
  /** Fully signed in: profile active and MFA satisfied */
  ready: boolean;
  refresh: () => Promise<void>;
  signOut: (reason?: 'idle' | 'manual') => Promise<void>;
  signedOutReason: string | null;
}

const Ctx = createContext<AuthState | null>(null);
const IDLE_MINUTES = 15;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AdminUser | null>(null);
  const [aal, setAal] = useState<'aal1' | 'aal2' | null>(null);
  const [mfaRequired, setMfaRequired] = useState(true);
  const [signedOutReason, setSignedOutReason] = useState<string | null>(null);

  const load = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) {
      setProfile(null); setAal(null); setLoading(false);
      return;
    }
    const [{ data: prof }, { data: level }] = await Promise.all([
      supabase.from('admin_users').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    const p = (prof as AdminUser | null) ?? null;
    setProfile(p);
    setAal((level?.currentLevel as 'aal1' | 'aal2' | null) ?? 'aal1');
    if (p) {
      // The MFA policy setting is readable only once data access is allowed. If it is
      // readable at aal1 and switched off, MFA is not required; otherwise it is.
      const { data: setting } = await supabase.from('system_settings').select('value').eq('key', 'require_admin_mfa').maybeSingle();
      setMfaRequired(p.mfa_required && !(setting && setting.value === false));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'TOKEN_REFRESHED' || event === 'MFA_CHALLENGE_VERIFIED' || event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Defer to avoid calling Supabase inside the auth callback.
        setTimeout(() => load(s), 0);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const signOut = useCallback(async (reason: 'idle' | 'manual' = 'manual') => {
    try { await supabase.rpc('admin_record_logout'); } catch { /* ignore */ }
    await supabase.auth.signOut();
    setSignedOutReason(reason === 'idle' ? `You were signed out after ${IDLE_MINUTES} minutes of inactivity.` : null);
  }, []);

  // Idle timeout for administrator sessions.
  const lastActive = useRef(Date.now());
  useEffect(() => {
    if (!session) return;
    const bump = () => { lastActive.current = Date.now(); };
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const timer = setInterval(() => {
      if (Date.now() - lastActive.current > IDLE_MINUTES * 60_000) signOut('idle');
    }, 30_000);
    return () => { events.forEach((e) => window.removeEventListener(e, bump)); clearInterval(timer); };
  }, [session, signOut]);

  const value = useMemo<AuthState>(() => ({
    loading, session, profile, aal, mfaRequired,
    ready: !!session && !!profile && profile.is_active && (!mfaRequired || aal === 'aal2'),
    refresh: async () => { const { data } = await supabase.auth.getSession(); await load(data.session); },
    signOut, signedOutReason,
  }), [loading, session, profile, aal, mfaRequired, load, signOut, signedOutReason]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}

/** Permission helpers derived from the profile. The database enforces the same rules. */
export function usePermissions() {
  const { profile } = useAuth();
  const role = profile?.role;
  return {
    isDhq: role === 'dhq_super_admin',
    canManagePersonnel: role === 'dhq_super_admin' || role === 'service_admin',
    canManageCoupons: role === 'dhq_super_admin',
    canViewAudit: role === 'dhq_super_admin',
    canManageUsers: role === 'dhq_super_admin',
    canManageSettings: role === 'dhq_super_admin',
    scope: role === 'dhq_super_admin' ? null : profile?.service ?? null,
  };
}
