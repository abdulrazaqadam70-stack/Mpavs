import { motion, useReducedMotion } from 'motion/react';
import { ArrowDown, BadgeCheck, CircleSlash, FileCheck2, KeyRound, Lock, ShieldCheck, Ticket, UserCheck } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo, ServiceIcon } from '../components/ui';
import { SERVICES } from '../lib/constants';
import { VerificationFlow } from './VerificationFlow';

const ease = [0.22, 1, 0.36, 1] as const;

export function LandingPage() {
  const reduce = useReducedMotion();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  const toVerify = () => document.getElementById('verify')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });

  const fade = (delay = 0) => ({
    initial: reduce ? false : { opacity: 0, y: 18 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.7, delay, ease },
  });

  return (
    <div className="min-h-screen bg-paper">
      {/* ---------------------------------------------------------------- Header */}
      <header className={`fixed inset-x-0 top-0 z-40 transition-[background-color,box-shadow,backdrop-filter] duration-300 ${scrolled ? 'bg-navy-950/85 shadow-[0_1px_0_rgb(255_255_255/0.06)] backdrop-blur-md' : 'bg-transparent'}`}>
        <div className="mx-auto flex h-[68px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="focus-ring rounded-lg" aria-label="MPAVS home"><Logo light /></Link>
          <nav className="hidden items-center gap-1 text-[13.5px] font-medium text-white/70 md:flex" aria-label="Portal">
            <a href="#verify" className="rounded-lg px-3 py-2 hover:text-white">Verify details</a>
            <a href="#how" className="rounded-lg px-3 py-2 hover:text-white">How it works</a>
            <a href="#eligibility" className="rounded-lg px-3 py-2 hover:text-white">Eligibility</a>
          </nav>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11.5px] font-medium text-white/70 sm:inline-flex" title="Connections are encrypted with TLS">
              <Lock className="size-3 text-[#6fd3a2]" /> Secure connection
            </span>
            <button onClick={toVerify} className="focus-ring rounded-lg bg-white/10 px-3 py-1.5 text-[13px] font-semibold text-white ring-1 ring-white/15 hover:bg-white/15 md:hidden">Verify</button>
          </div>
        </div>
      </header>

      {/* ---------------------------------------------------------------- Hero */}
      <section className="relative overflow-hidden bg-navy-950 pb-28 pt-32 text-white sm:pb-36 sm:pt-40">
        <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="pointer-events-none absolute left-1/2 top-0 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(47_95_179/0.28),transparent)]" aria-hidden />
        <div className="pointer-events-none absolute -bottom-40 right-[-10%] h-[420px] w-[620px] rounded-full bg-[radial-gradient(closest-side,rgb(207_168_80/0.12),transparent)]" aria-hidden />
        <svg className="pointer-events-none absolute inset-x-0 bottom-0 w-full text-paper" viewBox="0 0 1440 64" preserveAspectRatio="none" aria-hidden>
          <path d="M0 64h1440V24C1180 52 900 64 720 64S260 52 0 24Z" fill="currentColor" />
        </svg>

        <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
          <motion.div {...fade(0)} className="mb-6 inline-flex items-center gap-2 rounded-full border border-gold-400/25 bg-gold-400/[0.07] px-3 py-1 text-[11.5px] font-semibold uppercase tracking-[0.18em] text-gold-300">
            <span className="size-1.5 rounded-full bg-gold-400" /> <span className="hidden sm:inline">Defence Headquarters · </span>Official Portal
          </motion.div>
          <motion.h1 {...fade(0.08)} className="max-w-4xl font-display text-[34px] font-extrabold leading-[1.06] tracking-[-0.025em] sm:text-[52px] lg:text-[60px]">
            MILITARY PERSONNEL AIR TRAVEL <span className="text-gold-300">VERIFICATION</span>
          </motion.h1>
          <motion.p {...fade(0.16)} className="mt-6 max-w-2xl text-[16px] leading-relaxed text-white/70 sm:text-[18px]">
            An official verification platform for eligible serving personnel of the Nigerian Armed Forces to confirm their details and obtain military air-travel concession coupon codes.
          </motion.p>
          <motion.div {...fade(0.24)} className="mt-9 flex flex-wrap items-center gap-4">
            <button onClick={toVerify}
              className="focus-ring group inline-flex h-[52px] items-center gap-2.5 rounded-xl bg-gold-400 px-6 text-[15px] font-bold text-navy-950 shadow-[0_10px_30px_-10px_rgb(207_168_80/0.8)] transition-[background-color,transform] hover:bg-gold-300 active:scale-[0.98]">
              <UserCheck className="size-[18px]" /> Verify Personnel Details
              <ArrowDown className="size-4 transition-transform group-hover:translate-y-0.5" />
            </button>
            <span className="text-[13px] text-white/50">Takes less than a minute · Name and service number only</span>
          </motion.div>

          <motion.ul {...fade(0.34)} className="mt-14 grid max-w-3xl grid-cols-3 gap-2 sm:gap-4" aria-label="Participating Services">
            {SERVICES.map((s) => (
              <li key={s.code} className="flex flex-col items-start gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-3 sm:flex-row sm:items-center sm:gap-3 sm:px-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-gold-300 ring-1 ring-white/10">
                  <ServiceIcon code={s.code} className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-white/90 sm:text-[14px]">{s.short}</span>
                  <span className="hidden text-[11.5px] text-white/45 sm:block">{s.name}</span>
                </span>
              </li>
            ))}
          </motion.ul>
        </div>
      </section>

      {/* ---------------------------------------------------------------- Verify */}
      <section id="verify" className="relative z-10 -mt-16 scroll-mt-24 px-4 pb-20 sm:-mt-24 sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[1fr_1.05fr] lg:gap-10">
          <motion.aside initial={reduce ? false : { opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ duration: 0.6, ease }}
            className="order-2 pt-2 lg:order-1 lg:pt-28">
            <div className="text-[11.5px] font-bold uppercase tracking-[0.16em] text-gold-600">Personnel verification</div>
            <h2 className="mt-2 font-display text-[26px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[30px]">Confirm your eligibility in two fields</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Enter your full name and service number exactly as recorded by your Service. Your details are matched securely against the central database of serving personnel.
            </p>
            <ul className="mt-7 space-y-4">
              <Point icon={<BadgeCheck className="size-4" />} title="Serving personnel only">Active records of the Nigerian Army, Navy and Air Force are eligible.</Point>
              <Point icon={<KeyRound className="size-4" />} title="Your record stays private">The portal never displays the personnel database. Only your own verified details are shown to you.</Point>
              <Point icon={<Ticket className="size-4" />} title="Instant coupon code">Once verified, generate a unique coupon code to download, print or copy.</Point>
            </ul>
          </motion.aside>

          <motion.div initial={reduce ? false : { opacity: 0, y: 32 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.3, ease }}
            className="order-1 lg:order-2">
            <div className="rounded-[22px] border border-white/60 bg-white p-6 shadow-[0_30px_80px_-30px_rgb(6_15_33/0.45),0_2px_6px_rgb(6_15_33/0.06)] sm:p-8">
              <div className="mb-6 flex items-center justify-between gap-3 border-b border-line pb-5">
                <div>
                  <h2 className="font-display text-[19px] font-extrabold text-ink">Verify your details</h2>
                  <p className="mt-0.5 text-[13px] text-muted">All fields are required</p>
                </div>
                <span className="grid size-10 place-items-center rounded-xl bg-navy-900 text-gold-300"><ShieldCheck className="size-5" /></span>
              </div>
              <VerificationFlow />
            </div>
          </motion.div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- How it works */}
      <section id="how" className="scroll-mt-24 border-t border-line bg-white px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="max-w-2xl">
            <div className="text-[11.5px] font-bold uppercase tracking-[0.16em] text-gold-600">How it works</div>
            <h2 className="mt-2 font-display text-[26px] font-extrabold tracking-[-0.02em] text-ink sm:text-[32px]">From verification to coupon in three steps</h2>
          </div>
          <ol className="mt-10 grid gap-px overflow-hidden rounded-2xl bg-line ring-1 ring-line md:grid-cols-3">
            {[
              { n: '01', icon: <FileCheck2 className="size-5" />, t: 'Submit your details', d: 'Provide your full name and service number. No other personal information is requested.' },
              { n: '02', icon: <ShieldCheck className="size-5" />, t: 'Secure verification', d: 'Your details are checked on our secure servers against the central record of serving personnel.' },
              { n: '03', icon: <Ticket className="size-5" />, t: 'Generate your coupon', d: 'Verified personnel receive a unique coupon code with a reference and expiry date.' },
            ].map((s, i) => (
              <motion.li key={s.n} initial={reduce ? false : { opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.08, duration: 0.5, ease }}
                className="bg-white p-7">
                <div className="flex items-center justify-between">
                  <span className="grid size-10 place-items-center rounded-xl bg-navy-50 text-navy-700">{s.icon}</span>
                  <span className="font-mono text-[13px] font-semibold text-navy-200">{s.n}</span>
                </div>
                <h3 className="mt-5 font-display text-[17px] font-bold text-ink">{s.t}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{s.d}</p>
              </motion.li>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------------------------------------------------------------- Eligibility */}
      <section id="eligibility" className="scroll-mt-24 px-4 py-20 sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-2">
          <div>
            <div className="text-[11.5px] font-bold uppercase tracking-[0.16em] text-gold-600">Eligibility</div>
            <h2 className="mt-2 font-display text-[26px] font-extrabold tracking-[-0.02em] text-ink sm:text-[32px]">Who can use this portal</h2>
            <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-muted">
              The concession is for serving personnel whose records are active in the central database maintained by their Service and Defence Headquarters.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card icon={<BadgeCheck className="size-4" />} tone="ok" title="Eligible">Serving personnel of the Nigerian Army, Navy or Air Force with an active record.</Card>
            <Card icon={<CircleSlash className="size-4" />} tone="bad" title="Not eligible">Retired personnel, and records that are suspended or inactive.</Card>
            <Card icon={<Ticket className="size-4" />} tone="neutral" title="Coupon use">Coupon codes are used on the official Air Peace website under the approved concession terms.</Card>
            <Card icon={<Lock className="size-4" />} tone="neutral" title="What MPAVS does not do">MPAVS does not book flights, show fares or schedules, take payments or issue tickets.</Card>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- Footer */}
      <footer className="bg-navy-950 px-4 py-10 text-white/60 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <Logo light />
          <p className="max-w-md text-[12.5px] leading-relaxed">
            Military Personnel Air Travel Verification and Coupon Management System. For assistance, contact your Service administrator.
          </p>
          <Link to="/admin/login" className="focus-ring rounded text-[12.5px] font-medium text-white/50 hover:text-white">Administrator sign in</Link>
        </div>
      </footer>
    </div>
  );
}

function Point({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-white text-navy-700 shadow-card ring-1 ring-line">{icon}</span>
      <div>
        <div className="text-[14.5px] font-semibold text-ink">{title}</div>
        <p className="mt-0.5 text-[13.5px] leading-relaxed text-muted">{children}</p>
      </div>
    </li>
  );
}

function Card({ icon, title, children, tone }: { icon: ReactNode; title: string; children: ReactNode; tone: 'ok' | 'bad' | 'neutral' }) {
  const t = { ok: 'bg-ok-soft text-ok', bad: 'bg-bad-soft text-bad', neutral: 'bg-navy-50 text-navy-700' }[tone];
  return (
    <div className="rounded-2xl border border-line bg-white p-5">
      <span className={`grid size-8 place-items-center rounded-lg ${t}`}>{icon}</span>
      <h3 className="mt-3.5 text-[14.5px] font-bold text-ink">{title}</h3>
      <p className="mt-1 text-[13.5px] leading-relaxed text-muted">{children}</p>
    </div>
  );
}
