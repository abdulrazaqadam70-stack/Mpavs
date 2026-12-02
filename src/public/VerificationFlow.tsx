import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertOctagon, ArrowLeft, Award, ArrowRight, Check, CheckCircle2, Clock, Copy, Download, Hash, Info, Loader2, Lock,
  PauseCircle, Printer, RefreshCw, ShieldAlert, Ticket, User, WifiOff, XCircle,
} from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Field, Input, cx } from '../components/ui';
import { fmtDateTime } from '../lib/format';
import { supabase, supabaseConfigured } from '../lib/supabase';
import type { PublicCoupon, ServiceCode } from '../lib/types';
import { CouponCard } from './CouponCard';

type VerifiedPerson = { full_name: string; rank: string; service: ServiceCode; service_name: string; service_number: string; is_test_data: boolean };

type Stage =
  | { kind: 'form' }
  | { kind: 'processing' }
  | { kind: 'success'; token: string; person: VerifiedPerson; hasCoupon: boolean; generationEnabled: boolean }
  | { kind: 'not_verified' }
  | { kind: 'suspended' }
  | { kind: 'inactive' }
  | { kind: 'service_not_eligible' }
  | { kind: 'rate_limited' }
  | { kind: 'portal_closed' }
  | { kind: 'error' }
  | { kind: 'generating'; person: VerifiedPerson }
  | { kind: 'coupon'; coupon: PublicCoupon; existing: boolean }
  | { kind: 'coupon_blocked'; reason: 'cooldown' | 'limit_reached' | 'generation_disabled' | 'invalid_token' | 'not_eligible'; next?: string };

const ease = [0.22, 1, 0.36, 1] as const;
const minDelay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const NAME_RE = /^[A-Za-z][A-Za-z .,'-]*$/;
const RANK_RE = /^[A-Za-z0-9][A-Za-z0-9 .()\/'-]{0,59}$/;
const SN_RE = /^[A-Za-z0-9][A-Za-z0-9/\- ]{2,34}$/;

export function VerificationFlow() {
  const [stage, setStage] = useState<Stage>({ kind: 'form' });
  const [rank, setRank] = useState('');
  const [name, setName] = useState('');
  const [sn, setSn] = useState('');
  const [touched, setTouched] = useState(false);

  const nameErr = !name.trim() ? 'Enter your full name as it appears on your service record.'
    : name.trim().length < 3 ? 'Your full name looks too short.'
    : !NAME_RE.test(name.trim()) ? 'Use letters, spaces, hyphens and apostrophes only.' : null;
  const rankErr = !rank.trim() ? 'Enter your rank as recorded by your Service.'
    : !RANK_RE.test(rank.trim()) ? 'Use letters, numbers, spaces, full stops and hyphens only.' : null;
  const snErr = !sn.trim() ? 'Enter your service number.'
    : !SN_RE.test(sn.trim()) ? 'Use letters, numbers, “/” and “-” only (3 to 30 characters).' : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (rankErr || nameErr || snErr) return;
    setStage({ kind: 'processing' });
    try {
      const [{ data, error }] = await Promise.all([
        supabase.rpc('verify_personnel', { p_full_name: name.trim(), p_service_number: sn.trim(), p_rank: rank.trim() }),
        minDelay(1100),
      ]);
      if (error || !data) throw error ?? new Error('No response');
      const r = data as { status: string; token?: string; personnel?: VerifiedPerson; has_active_coupon?: boolean; coupon_generation_enabled?: boolean };
      if (r.status === 'success' && r.token && r.personnel) {
        setStage({ kind: 'success', token: r.token, person: r.personnel, hasCoupon: !!r.has_active_coupon, generationEnabled: r.coupon_generation_enabled !== false });
      } else if (['not_verified', 'suspended', 'inactive', 'service_not_eligible', 'rate_limited', 'portal_closed'].includes(r.status)) {
        setStage({ kind: r.status } as Stage);
      } else {
        setStage({ kind: 'not_verified' });
      }
    } catch {
      setStage({ kind: 'error' });
    }
  }

  async function generate(token: string, person: VerifiedPerson) {
    setStage({ kind: 'generating', person });
    try {
      const [{ data, error }] = await Promise.all([supabase.rpc('generate_coupon', { p_token: token }), minDelay(1400)]);
      if (error || !data) throw error ?? new Error('No response');
      const r = data as { status: string; coupon?: PublicCoupon; next_allowed_at?: string };
      if ((r.status === 'generated' || r.status === 'existing') && r.coupon) {
        setStage({ kind: 'coupon', coupon: r.coupon, existing: r.status === 'existing' });
      } else {
        setStage({ kind: 'coupon_blocked', reason: (r.status as 'cooldown') ?? 'invalid_token', next: r.next_allowed_at });
      }
    } catch {
      setStage({ kind: 'error' });
    }
  }

  const reset = (clear = false) => {
    if (clear) { setRank(''); setName(''); setSn(''); setTouched(false); }
    setStage({ kind: 'form' });
  };

  return (
    <div className="relative">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={stage.kind} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.32, ease }}>
          {stage.kind === 'form' && (
            <form onSubmit={submit} noValidate className="space-y-5">
              {!supabaseConfigured && (
                <div className="rounded-xl bg-warn-soft px-4 py-3 text-[13px] text-warn ring-1 ring-inset ring-warn/20">
                  The portal is not connected to its database yet. Add the Supabase settings to enable verification.
                </div>
              )}
              <Field label="Rank" htmlFor="rank" error={touched ? rankErr : null}
                hint="As recorded by your Service, for example: SLt, Maj Gen, Cpl. Capitals do not matter.">
                <Input id="rank" name="rank" autoComplete="off" value={rank} maxLength={60}
                  onChange={(e) => setRank(e.target.value)} invalid={touched && !!rankErr} placeholder="Enter your rank"
                  leading={<Award className="size-4" />} className="h-12 text-[15px]" />
              </Field>
              <Field label="Full name" htmlFor="full_name" error={touched ? nameErr : null}
                hint="Without your rank, exactly as recorded by your Service, for example: Ibrahim Musa Danladi">
                <Input id="full_name" name="full_name" autoComplete="name" value={name} maxLength={150}
                  onChange={(e) => setName(e.target.value)} invalid={touched && !!nameErr} placeholder="Enter your full name"
                  leading={<User className="size-4" />} className="h-12 text-[15px]" />
              </Field>
              <Field label="Service number" htmlFor="service_number" error={touched ? snErr : null}
                hint="Letters and numbers exactly as issued, for example: NA/12345">
                <Input id="service_number" name="service_number" autoComplete="off" autoCapitalize="characters" spellCheck={false}
                  value={sn} maxLength={35} onChange={(e) => setSn(e.target.value)} invalid={touched && !!snErr}
                  placeholder="Enter your service number" leading={<Hash className="size-4" />} className="h-12 font-mono text-[15px] uppercase tracking-wide placeholder:font-sans placeholder:normal-case placeholder:tracking-normal" />
              </Field>
              <Button type="submit" size="lg" className="w-full" iconRight={<ArrowRight className="size-4" />}>Verify Details</Button>
              <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-muted">
                <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Your details are checked securely against the central record of serving personnel. Repeated attempts are limited to protect your record.
              </p>
            </form>
          )}

          {stage.kind === 'processing' && <Processing />}

          {stage.kind === 'success' && (
            <ResultShell tone="ok" icon={<SuccessMark />} eyebrow="Eligibility confirmed" title="VERIFICATION SUCCESSFUL">
              <p>Your personnel details have been verified successfully. You are eligible to generate your military air-travel concession coupon.</p>
              <PersonSummary person={stage.person} />
              {stage.hasCoupon && (
                <div className="mt-4 flex gap-2.5 rounded-xl bg-info-soft px-4 py-3 text-[13px] text-ink/80 ring-1 ring-inset ring-info/15">
                  <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
                  You already hold an active coupon. You can view it again below; a new one is not issued while it is valid.
                </div>
              )}
              {!stage.generationEnabled && !stage.hasCoupon ? (
                <div className="mt-4 flex gap-2.5 rounded-xl bg-warn-soft px-4 py-3 text-[13px] text-ink/80 ring-1 ring-inset ring-warn/15">
                  <PauseCircle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
                  Coupon generation is temporarily paused by Defence Headquarters. Please try again later.
                </div>
              ) : (
                <Button size="lg" variant="gold" className="mt-6 w-full tracking-[0.04em]" icon={<Ticket className="size-[18px]" />}
                  onClick={() => generate(stage.token, stage.person)}>
                  {stage.hasCoupon ? 'VIEW MY ACTIVE COUPON' : 'GENERATE COUPON CODE'}
                </Button>
              )}
              <BackLink onClick={() => reset(true)}>Verify a different person</BackLink>
            </ResultShell>
          )}

          {stage.kind === 'generating' && <Generating />}

          {stage.kind === 'coupon' && <CouponResult coupon={stage.coupon} existing={stage.existing} onDone={() => reset(true)} />}

          {stage.kind === 'not_verified' && (
            <ResultShell tone="bad" icon={<XCircle className="size-7" />} eyebrow="Details not matched" title="VERIFICATION UNSUCCESSFUL">
              <p>The details supplied could not be verified. Please check your information or contact your Service administrator.</p>
              <ul className="mt-4 space-y-1.5 text-[13px] text-muted">
                <li className="flex gap-2"><Check className="mt-0.5 size-3.5 shrink-0 text-navy-400" />Enter your full name exactly as it appears on your service record.</li>
                <li className="flex gap-2"><Check className="mt-0.5 size-3.5 shrink-0 text-navy-400" />Check every character of your service number, including “/”.</li>
              </ul>
              <Button className="mt-6 w-full" size="lg" variant="secondary" icon={<RefreshCw className="size-4" />} onClick={() => reset()}>Check details and try again</Button>
            </ResultShell>
          )}

          {stage.kind === 'suspended' && (
            <ResultShell tone="warn" icon={<ShieldAlert className="size-7" />} eyebrow="Record suspended" title="Your record is currently suspended">
              <p>Your details match a personnel record, but the record is suspended and is not eligible for the air-travel concession at this time.</p>
              <p className="mt-3">Please contact your Service administrator for assistance.</p>
              <BackLink onClick={() => reset(true)}>Return to verification</BackLink>
            </ResultShell>
          )}

          {stage.kind === 'inactive' && (
            <ResultShell tone="neutral" icon={<PauseCircle className="size-7" />} eyebrow="Record inactive" title="Your record is not active">
              <p>Your details match a personnel record, but the record is not active and is not eligible for the air-travel concession.</p>
              <p className="mt-3">If you believe this is incorrect, please contact your Service administrator.</p>
              <BackLink onClick={() => reset(true)}>Return to verification</BackLink>
            </ResultShell>
          )}

          {stage.kind === 'service_not_eligible' && (
            <ResultShell tone="neutral" icon={<PauseCircle className="size-7" />} eyebrow="Not currently available" title="Concession not open for your Service">
              <p>The air-travel concession is not currently open to personnel of your Service. Please check with your Service administrator.</p>
              <BackLink onClick={() => reset(true)}>Return to verification</BackLink>
            </ResultShell>
          )}

          {stage.kind === 'rate_limited' && (
            <ResultShell tone="warn" icon={<Clock className="size-7" />} eyebrow="Too many attempts" title="Please wait before trying again">
              <p>For the security of personnel records, verification attempts are limited. Please wait up to an hour and try again.</p>
              <p className="mt-3 text-muted">If you continue to have difficulty, contact your Service administrator.</p>
              <BackLink onClick={() => reset()}>Return to verification</BackLink>
            </ResultShell>
          )}

          {stage.kind === 'portal_closed' && (
            <ResultShell tone="neutral" icon={<PauseCircle className="size-7" />} eyebrow="Scheduled maintenance" title="Verification is temporarily unavailable">
              <p>The verification portal is closed for maintenance by Defence Headquarters. Please try again later.</p>
              <BackLink onClick={() => reset()}>Return</BackLink>
            </ResultShell>
          )}

          {stage.kind === 'error' && (
            <ResultShell tone="bad" icon={<WifiOff className="size-7" />} eyebrow="Temporary system error" title="We could not complete your request">
              <p>The verification service is temporarily unavailable or your connection was interrupted. No information has been lost.</p>
              <Button className="mt-6 w-full" size="lg" variant="secondary" icon={<RefreshCw className="size-4" />} onClick={() => reset()}>Try again</Button>
            </ResultShell>
          )}

          {stage.kind === 'coupon_blocked' && <Blocked reason={stage.reason} next={stage.next} onBack={() => reset(true)} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

function ResultShell({ tone, icon, eyebrow, title, children }: { tone: 'ok' | 'bad' | 'warn' | 'neutral'; icon: ReactNode; eyebrow: string; title: string; children: ReactNode }) {
  const ring = { ok: 'bg-ok-soft text-ok', bad: 'bg-bad-soft text-bad', warn: 'bg-warn-soft text-warn', neutral: 'bg-[#eef0f3] text-[#4a5465]' }[tone];
  return (
    <div role="status" aria-live="polite">
      <div className={cx('mb-5 grid size-14 place-items-center rounded-2xl', ring)}>{icon}</div>
      <div className={cx('text-[11.5px] font-bold uppercase tracking-[0.16em]', { ok: 'text-ok', bad: 'text-bad', warn: 'text-warn', neutral: 'text-muted' }[tone])}>{eyebrow}</div>
      <h3 className="mt-1.5 font-display text-[22px] font-extrabold leading-tight tracking-[-0.01em] text-ink">{title}</h3>
      <div className="mt-3 text-[14.5px] leading-relaxed text-ink/75">{children}</div>
    </div>
  );
}

function BackLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="focus-ring mt-5 inline-flex items-center gap-1.5 rounded-md text-[13px] font-semibold text-navy-600 hover:text-navy-900">
      <ArrowLeft className="size-3.5" /> {children}
    </button>
  );
}

function PersonSummary({ person }: { person: VerifiedPerson }) {
  return (
    <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-line text-[13px] ring-1 ring-line">
      {[
        ['Name', `${person.rank} ${person.full_name}`],
        ['Service', person.service_name],
        ['Service number', person.service_number],
        ['Eligibility', 'Eligible'],
      ].map(([k, v]) => (
        <div key={k} className="bg-white px-3.5 py-2.5">
          <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">{k}</dt>
          <dd className={cx('mt-0.5 font-semibold text-ink', k === 'Service number' && 'font-mono', k === 'Eligibility' && 'text-ok')}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function SuccessMark() {
  const reduce = useReducedMotion();
  return (
    <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
      <motion.circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="2.2"
        initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.55, ease }} />
      <motion.path d="m10.5 16.5 3.8 3.8 7.4-8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"
        initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4, delay: 0.45, ease }} />
    </svg>
  );
}

const STEPS = ['Securing connection', 'Matching service number', 'Confirming name and status'];

function Processing() {
  const reduce = useReducedMotion();
  return (
    <div className="py-6" role="status" aria-live="polite" aria-label="Verifying your details">
      <div className="relative mx-auto mb-7 grid size-24 place-items-center">
        {!reduce && [0, 1].map((i) => (
          <motion.span key={i} className="absolute inset-0 rounded-full border border-navy-300"
            initial={{ scale: 0.6, opacity: 0.7 }} animate={{ scale: 1.25, opacity: 0 }}
            transition={{ duration: 1.8, repeat: Infinity, delay: i * 0.9, ease: 'easeOut' }} />
        ))}
        <div className="grid size-16 place-items-center rounded-full bg-navy-900 text-gold-300 shadow-pop">
          <Loader2 className="size-7 animate-spin" />
        </div>
      </div>
      <h3 className="text-center font-display text-[19px] font-bold text-ink">Verifying your details</h3>
      <ol className="mx-auto mt-5 max-w-xs space-y-2.5">
        {STEPS.map((s, i) => (
          <motion.li key={s} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.3 }}
            className="flex items-center gap-2.5 text-[13.5px] text-muted">
            <motion.span initial={{ backgroundColor: '#e4e7ec' }} animate={{ backgroundColor: '#1d3058' }} transition={{ delay: 0.35 + i * 0.3 }}
              className="grid size-4 place-items-center rounded-full"><Check className="size-2.5 text-white" /></motion.span>
            {s}
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

function Generating() {
  const reduce = useReducedMotion();
  return (
    <div className="py-8 text-center" role="status" aria-live="polite">
      <div className="relative mx-auto mb-6 h-28 w-48">
        <motion.div className="absolute inset-0 overflow-hidden rounded-xl bg-navy-900 shadow-pop"
          initial={reduce ? false : { rotateX: 25, y: 18, opacity: 0 }} animate={{ rotateX: 0, y: 0, opacity: 1 }} transition={{ duration: 0.6, ease }}>
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gold-400" />
          <div className="absolute left-4 top-5 h-2 w-16 rounded bg-white/15" />
          <div className="absolute left-4 top-11 flex gap-1.5">
            {Array.from({ length: 3 }).map((_, i) => (
              <motion.div key={i} className="h-5 w-10 rounded bg-white/10"
                animate={reduce ? undefined : { opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.2 }} />
            ))}
          </div>
          {!reduce && (
            <motion.div className="absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/15 to-transparent"
              initial={{ x: -80 }} animate={{ x: 220 }} transition={{ duration: 1.3, repeat: Infinity, ease: 'easeInOut' }} />
          )}
        </motion.div>
      </div>
      <h3 className="font-display text-[19px] font-bold text-ink">Issuing your coupon</h3>
      <p className="mt-1.5 text-[13.5px] text-muted">Generating a unique, secure coupon code…</p>
    </div>
  );
}

function Blocked({ reason, next, onBack }: { reason: 'cooldown' | 'limit_reached' | 'generation_disabled' | 'invalid_token' | 'not_eligible'; next?: string; onBack: () => void }) {
  const copy = {
    cooldown: ['Please wait before generating another coupon', `A new coupon can be generated from ${next ? fmtDateTime(next) : 'later'}.`],
    limit_reached: ['Coupon limit reached', `You have reached the number of coupons allowed in the current period. You can generate another from ${next ? fmtDateTime(next) : 'a later date'}.`],
    generation_disabled: ['Coupon generation is paused', 'Defence Headquarters has temporarily paused coupon generation. Please try again later.'],
    invalid_token: ['Your verification has expired', 'For security, a verification is valid for a short time only and can be used once. Please verify your details again.'],
    not_eligible: ['Not eligible', 'Your record is no longer eligible for a coupon. Please contact your Service administrator.'],
  }[reason];
  return (
    <ResultShell tone={reason === 'invalid_token' ? 'neutral' : 'warn'} icon={<AlertOctagon className="size-7" />} eyebrow="Coupon not issued" title={copy[0]}>
      <p>{copy[1]}</p>
      <BackLink onClick={onBack}>Return to verification</BackLink>
    </ResultShell>
  );
}

function CouponResult({ coupon, existing, onDone }: { coupon: PublicCoupon; existing: boolean; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const reduce = useReducedMotion();

  async function copy() {
    try {
      await navigator.clipboard.writeText(coupon.code);
    } catch {
      const t = document.createElement('textarea');
      t.value = coupon.code; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  }

  async function download() {
    if (!ref.current) return;
    setBusy(true);
    try {
      const [{ toPng }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
      const png = await toPng(ref.current, { pixelRatio: 3, cacheBust: true, backgroundColor: '#f5f6f8' });
      const img = new Image();
      img.src = png;
      await img.decode();
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const w = 170;
      const h = (img.height / img.width) * w;
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13); pdf.setTextColor(11, 26, 51);
      pdf.text('MPAVS · Military Air-Travel Concession Coupon', 20, 20);
      pdf.addImage(png, 'PNG', 20, 28, w, h);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9.5); pdf.setTextColor(80, 90, 105);
      pdf.text(pdf.splitTextToSize('Your coupon code is to be used on the official Air Peace website in accordance with the approved military air-travel concession terms.', w), 20, 36 + h);
      pdf.save(`MPAVS-coupon-${coupon.reference}.pdf`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="no-print mb-5 flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-ok-soft text-ok"><CheckCircle2 className="size-5" /></div>
        <div>
          <h3 className="font-display text-[19px] font-extrabold text-ink">{existing ? 'Your active coupon' : 'Coupon issued'}</h3>
          <p className="text-[13.5px] text-muted">{existing ? 'You already hold this valid coupon. A new one is not issued while it remains valid.' : 'Keep this code safe. It is personal to you.'}</p>
        </div>
      </div>

      <motion.div initial={reduce ? false : { opacity: 0, y: 24, rotateX: 18, scale: 0.96 }} animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
        transition={{ duration: 0.7, ease }} style={{ transformPerspective: 900 }}>
        <CouponCard ref={ref} coupon={coupon} />
      </motion.div>

      <div className="no-print mt-4 grid grid-cols-3 gap-2">
        <Button variant={copied ? 'secondary' : 'primary'} onClick={copy} icon={copied ? <Check className="size-4 text-ok" /> : <Copy className="size-4" />} className="px-2">
          <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy Coupon Code'}</span><span className="sm:hidden">{copied ? 'Copied' : 'Copy'}</span>
        </Button>
        <Button variant="secondary" onClick={download} loading={busy} icon={<Download className="size-4" />} className="px-2">
          <span className="hidden sm:inline">Download Coupon</span><span className="sm:hidden">Download</span>
        </Button>
        <Button variant="secondary" onClick={() => window.print()} icon={<Printer className="size-4" />} className="px-2">
          <span className="hidden sm:inline">Print Coupon</span><span className="sm:hidden">Print</span>
        </Button>
      </div>

      <div className="no-print mt-5 rounded-xl border border-gold-200 bg-gold-50/70 px-4 py-3.5 text-[13.5px] leading-relaxed text-ink/80">
        <div className="mb-1 flex items-center gap-2 font-semibold text-gold-700"><Info className="size-4" /> How to use your coupon</div>
        Your coupon code is to be used on the official Air Peace website in accordance with the approved military air-travel concession terms.
      </div>
      <p className="no-print mt-3 text-[12px] leading-relaxed text-muted">
        MPAVS confirms eligibility and issues coupon codes only. It does not book flights, process payments or issue tickets. Acceptance of a code is subject to the arrangement agreed with the airline.
      </p>
      <div className="no-print"><BackLink onClick={onDone}>Finish</BackLink></div>
    </div>
  );
}
