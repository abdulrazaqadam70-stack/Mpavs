import { motion } from 'motion/react';
import { ArrowLeft, KeyRound, Lock, Mail, ShieldCheck, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { Alert, Button, Field, Input, Logo, Spinner } from '../components/ui';
import { supabase, supabaseConfigured } from '../lib/supabase';

function AuthShell({ children, title, subtitle }: { children: ReactNode; title: string; subtitle: string }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-navy-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="pointer-events-none absolute -left-40 top-1/3 h-[480px] w-[480px] rounded-full bg-[radial-gradient(closest-side,rgb(47_95_179/0.3),transparent)]" aria-hidden />
        <div className="relative"><Logo light /></div>
        <div className="relative max-w-md">
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.18em] text-gold-300">Administrative Command</div>
          <h2 className="mt-3 font-display text-[34px] font-extrabold leading-tight tracking-[-0.02em]">Central personnel verification and coupon control</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/60">Restricted to authorised DHQ and Service administrators. All activity is recorded in the audit trail.</p>
        </div>
        <div className="relative flex items-center gap-2 text-[12px] text-white/45"><Lock className="size-3.5" /> Protected by multi-factor authentication and role-based access control</div>
      </aside>
      <main className="flex items-center justify-center bg-paper px-4 py-12 sm:px-8">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} className="w-full max-w-[400px]">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h1 className="font-display text-[26px] font-extrabold tracking-[-0.02em] text-ink">{title}</h1>
          <p className="mt-1.5 text-[14px] text-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </motion.div>
      </main>
    </div>
  );
}

export function LoginPage() {
  const { session, profile, ready, signedOutReason, loading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!loading && ready) return <Navigate to="/admin" replace />;
  if (!loading && session && profile) return <Navigate to="/admin/mfa" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) { setError('Enter your email address and password.'); return; }
    setBusy(true);
    const { data, error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err || !data.session) {
      setBusy(false);
      await supabase.rpc('log_failed_login', { p_email: email.trim(), p_stage: 'password' });
      setError(/rate|too many/i.test(err?.message ?? '') ? 'Too many sign-in attempts. Please wait a few minutes.' : 'The email address or password is incorrect.');
      return;
    }
    const { data: prof } = await supabase.from('admin_users').select('is_active').eq('id', data.session.user.id).maybeSingle();
    if (!prof || !prof.is_active) {
      await supabase.auth.signOut();
      setBusy(false);
      setError('This account does not have administrative access. Contact DHQ.');
      return;
    }
    setBusy(false);
    navigate('/admin/mfa', { replace: true });
  }

  return (
    <AuthShell title="Administrator sign in" subtitle="Use the credentials issued to you by Defence Headquarters.">
      {!supabaseConfigured && <Alert tone="warn" className="mb-5" title="Not connected">Supabase settings are missing from this build.</Alert>}
      {signedOutReason && <Alert tone="info" className="mb-5">{signedOutReason}</Alert>}
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email address" htmlFor="email">
          <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} leading={<Mail className="size-4" />} className="h-11" />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} leading={<KeyRound className="size-4" />} className="h-11" />
        </Field>
        {error && <Alert tone="bad">{error}</Alert>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>Continue</Button>
      </form>
      <Link to="/" className="focus-ring mt-8 inline-flex items-center gap-1.5 rounded text-[13px] font-medium text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> Back to the verification portal
      </Link>
    </AuthShell>
  );
}

/** Second step: enrol an authenticator app (first time) or enter its 6-digit code. */
export function MfaPage() {
  const { session, profile, loading, mfaRequired, aal, refresh, signOut } = useAuth();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<'loading' | 'enroll' | 'challenge'>('loading');
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const recorded = useRef(false);

  useEffect(() => {
    if (loading || !session || !profile) return;
    if (!mfaRequired || aal === 'aal2') {
      if (!recorded.current) {
        recorded.current = true;
        supabase.rpc('admin_record_login').then(() => navigate('/admin', { replace: true }));
      }
      return;
    }
    (async () => {
      const { data } = await supabase.auth.mfa.listFactors();
      const verified = data?.totp.find((f) => f.status === 'verified');
      if (verified) { setFactorId(verified.id); setPhase('challenge'); return; }
      // Remove any half-finished enrolment, then start a fresh one.
      for (const f of data?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: en, error: e } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `MPAVS ${new Date().toISOString().slice(0, 10)}` });
      if (e || !en) { setError('Could not start authenticator set-up. Please sign in again.'); return; }
      setFactorId(en.id); setQr(en.totp.qr_code); setSecret(en.totp.secret); setPhase('enroll');
    })();
  }, [loading, session, profile, mfaRequired, aal, navigate]);

  if (!loading && !session) return <Navigate to="/admin/login" replace />;

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    if (!/^\d{6}$/.test(code)) { setError('Enter the 6-digit code from your authenticator app.'); return; }
    setBusy(true); setError(null);
    const { data: ch, error: ce } = await supabase.auth.mfa.challenge({ factorId });
    if (ce || !ch) { setBusy(false); setError('Could not verify the code. Try again.'); return; }
    const { error: ve } = await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code });
    if (ve) {
      setBusy(false); setCode('');
      await supabase.rpc('log_failed_login', { p_email: profile?.email ?? '', p_stage: 'mfa' });
      setError('That code is not valid. Check your authenticator app and try again.');
      return;
    }
    await refresh();
  }

  return (
    <AuthShell
      title={phase === 'enroll' ? 'Set up your authenticator' : 'Two-step verification'}
      subtitle={phase === 'enroll' ? 'Administrator accounts are protected with a second sign-in step.' : 'Enter the 6-digit code from your authenticator app.'}>
      {phase === 'loading' && !error && <div className="flex justify-center py-10"><Spinner /></div>}
      {phase === 'enroll' && qr && (
        <div className="mb-6 rounded-2xl border border-line bg-white p-5">
          <ol className="space-y-2 text-[13.5px] text-ink/80">
            <li className="flex gap-2"><Smartphone className="mt-0.5 size-4 shrink-0 text-navy-500" />1. Open an authenticator app such as Microsoft Authenticator or Google Authenticator.</li>
            <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-navy-500" />2. Scan this code, then enter the 6-digit code shown.</li>
          </ol>
          <div className="mt-4 flex justify-center rounded-xl bg-paper p-4">
            <img src={qr} alt="QR code for your authenticator app" className="size-44" />
          </div>
          {secret && (
            <details className="mt-3 text-[12.5px] text-muted">
              <summary className="cursor-pointer font-medium">Can’t scan? Enter this key manually</summary>
              <code className="mt-2 block break-all rounded-lg bg-paper px-3 py-2 font-mono text-[12px] text-ink">{secret}</code>
            </details>
          )}
        </div>
      )}
      {(phase === 'enroll' || phase === 'challenge') && (
        <form onSubmit={verify} className="space-y-4" noValidate>
          <Field label="Authentication code" htmlFor="otp">
            <Input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} autoFocus
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000"
              className="h-12 text-center font-mono text-[22px] tracking-[0.5em]" />
          </Field>
          {error && <Alert tone="bad">{error}</Alert>}
          <Button type="submit" size="lg" className="w-full" loading={busy}>Verify and sign in</Button>
        </form>
      )}
      {phase === 'loading' && error && <Alert tone="bad">{error}</Alert>}
      <button onClick={() => signOut()} className="focus-ring mt-8 inline-flex items-center gap-1.5 rounded text-[13px] font-medium text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> Use a different account
      </button>
    </AuthShell>
  );
}
