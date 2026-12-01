import { clsx } from 'clsx';
import { AnimatePresence, animate, motion, useInView, useReducedMotion } from 'motion/react';
import {
  forwardRef, useCallback, useContext, useEffect, useId, useRef, useState, createContext,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Anchor, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Info, Loader2, Plane, Shield, X, XCircle } from 'lucide-react';
import type { ServiceCode } from '../../lib/types';
import type { Tone } from '../../lib/constants';

export const cx = clsx;

/* ------------------------------------------------------------------ Button */
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'gold' | 'danger' | 'quiet';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
}

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-navy-900 text-white hover:bg-navy-800 shadow-[0_1px_0_rgb(255_255_255/0.08)_inset,0_1px_2px_rgb(6_15_33/0.3)]',
  secondary: 'bg-white text-ink border border-line hover:border-navy-200 hover:bg-navy-50/60 shadow-[0_1px_2px_rgb(14_23_38/0.04)]',
  ghost: 'text-navy-700 hover:bg-navy-50',
  quiet: 'text-muted hover:text-ink hover:bg-navy-50/70',
  gold: 'bg-gold-400 text-navy-950 hover:bg-gold-300 shadow-[0_1px_0_rgb(255_255_255/0.35)_inset,0_6px_18px_-8px_rgb(184_137_46/0.7)]',
  danger: 'bg-bad text-white hover:bg-[#9a1d14]',
};
const sizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-[10px]',
  lg: 'h-12 px-6 text-[15px] gap-2.5 rounded-xl',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, iconRight, className, children, disabled, ...rest }, ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        'focus-ring relative inline-flex select-none items-center justify-center font-semibold tracking-[-0.005em] whitespace-nowrap',
        'transition-[background-color,border-color,color,box-shadow,transform] duration-150 active:scale-[0.98]',
        'disabled:pointer-events-none disabled:opacity-50',
        variants[variant], sizes[size], className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
      {!loading && iconRight}
    </button>
  );
});

/* ------------------------------------------------------------------ Fields */
export function Field({ label, hint, error, children, htmlFor, optional }: {
  label: string; hint?: ReactNode; error?: string | null; children: ReactNode; htmlFor?: string; optional?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="flex items-baseline justify-between text-[13px] font-semibold text-ink">
        <span>{label}</span>
        {optional && <span className="text-xs font-normal text-muted">Optional</span>}
      </label>
      {children}
      <AnimatePresence initial={false} mode="wait">
        {error ? (
          <motion.p key="e" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="flex items-center gap-1.5 text-[12.5px] font-medium text-bad" role="alert">
            <XCircle className="size-3.5 shrink-0" aria-hidden /> {error}
          </motion.p>
        ) : hint ? (
          <motion.p key="h" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[12.5px] text-muted">{hint}</motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

const inputBase =
  'w-full rounded-[10px] border bg-white text-[14.5px] text-ink placeholder:text-[#98a1b0] outline-none transition-[border-color,box-shadow] duration-150 ' +
  'border-line hover:border-navy-200 focus:border-navy-500 focus:shadow-[0_0_0_4px_rgb(60_83_131/0.12)] disabled:bg-paper disabled:text-muted';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; leading?: ReactNode }>(
  function Input({ className, invalid, leading, ...rest }, ref) {
    return (
      <div className="relative">
        {leading && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">{leading}</span>}
        <input
          ref={ref}
          aria-invalid={invalid || undefined}
          className={cx(inputBase, 'h-10 px-3', leading && 'pl-9', invalid && 'border-bad focus:border-bad focus:shadow-[0_0_0_4px_rgb(180_35_24/0.12)]', className)}
          {...rest}
        />
      </div>
    );
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(inputBase, 'min-h-[84px] px-3 py-2.5', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <div className="relative">
      <select ref={ref} className={cx(inputBase, 'h-10 appearance-none pl-3 pr-9', className)} {...rest}>{children}</select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
    </div>
  );
});

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('focus-ring relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50',
        checked ? 'bg-navy-800' : 'bg-[#d5dae3]')}
    >
      <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 38 }}
        className={cx('absolute size-5 rounded-full bg-white shadow', checked ? 'right-0.5' : 'left-0.5')} />
    </button>
  );
}

export function Checkbox({ checked, onChange, label, indeterminate }: { checked: boolean; onChange: (v: boolean) => void; label: string; indeterminate?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate; }, [indeterminate]);
  return (
    <input ref={ref} type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)}
      className="focus-ring size-4 cursor-pointer rounded border-line accent-navy-800" />
  );
}

/* ------------------------------------------------------------------ Badge */
const toneClass: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok ring-ok/15',
  warn: 'bg-warn-soft text-warn ring-warn/15',
  bad: 'bg-bad-soft text-bad ring-bad/15',
  info: 'bg-info-soft text-info ring-info/15',
  neutral: 'bg-[#eef0f3] text-[#4a5465] ring-[#4a5465]/10',
  gold: 'bg-gold-50 text-gold-700 ring-gold-500/20',
};
const dotClass: Record<Tone, string> = {
  ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', info: 'bg-info', neutral: 'bg-[#8a93a3]', gold: 'bg-gold-500',
};
export function Badge({ tone = 'neutral', children, dot = true, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold ring-1 ring-inset', toneClass[tone], className)}>
      {dot && <span className={cx('size-1.5 rounded-full', dotClass[tone])} aria-hidden />}
      {children}
    </span>
  );
}

export function TestBadge({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex items-center rounded-md border border-dashed border-gold-500/60 bg-gold-50 px-1.5 py-px font-mono text-[10.5px] font-semibold uppercase tracking-wider text-gold-700', className)}>
      Test data
    </span>
  );
}

/* ------------------------------------------------------------------ Panels */
export function Panel({ children, className, as: As = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' }) {
  return <As className={cx('rounded-2xl border border-line/80 bg-white shadow-card', className)}>{children}</As>;
}

export function PanelHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{eyebrow}</div>}
        <h2 className="font-display text-[16px] font-bold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <motion.header initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-2 text-[11.5px] font-semibold uppercase tracking-[0.16em] text-gold-600">{eyebrow}</div>}
        <h1 className="font-display text-[26px] font-extrabold leading-tight text-ink sm:text-[30px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[14.5px] leading-relaxed text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </motion.header>
  );
}

/* ------------------------------------------------------------------ Feedback */
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-5 animate-spin text-navy-500', className)} aria-label="Loading" />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-md bg-[#eceff3]', className)} />;
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 grid size-12 place-items-center rounded-2xl bg-navy-50 text-navy-500">{icon ?? <Info className="size-5" />}</div>
      <h3 className="font-display text-[15px] font-bold text-ink">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-[13.5px] text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Alert({ tone = 'info', title, children, className }: { tone?: 'info' | 'ok' | 'warn' | 'bad'; title?: ReactNode; children?: ReactNode; className?: string }) {
  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'bad' ? XCircle : tone === 'warn' ? AlertTriangle : Info;
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={cx('flex gap-3 rounded-xl px-4 py-3 text-[13.5px] ring-1 ring-inset', toneClass[tone], className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 text-ink/85">
        {title && <div className="font-semibold text-ink">{title}</div>}
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Animated number */
export function AnimatedNumber({ value, className, format = (n) => new Intl.NumberFormat('en-GB').format(Math.round(n)) }: {
  value: number; className?: string; format?: (n: number) => string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const prev = useRef(0);
  useEffect(() => {
    if (!ref.current) return;
    if (reduce || !inView) { ref.current.textContent = format(value); return; }
    const controls = animate(prev.current, value, {
      duration: 0.9, ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => { if (ref.current) ref.current.textContent = format(v); },
    });
    prev.current = value;
    return () => controls.stop();
  }, [value, inView, reduce, format]);
  return <span ref={ref} className={cx('tabular', className)}>{format(0)}</span>;
}

/* ------------------------------------------------------------------ Modal */
export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; };
  }, [open, onClose]);
  const w = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6">
          <motion.div className="absolute inset-0 bg-navy-950/45 backdrop-blur-[2px]" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
          <motion.div
            role="dialog" aria-modal="true" aria-labelledby={id}
            initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className={cx('relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-pop sm:rounded-2xl', w)}
          >
            <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
              <div>
                <h2 id={id} className="font-display text-[17px] font-bold text-ink">{title}</h2>
                {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
              </div>
              <button onClick={onClose} className="focus-ring -mr-2 rounded-lg p-1.5 text-muted hover:bg-navy-50 hover:text-ink" aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            <div className="overflow-y-auto px-6 py-5">{children}</div>
            {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-paper/60 px-6 py-3.5">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ------------------------------------------------------------------ Dropdown menu */
export function Menu({ trigger, children, align = 'right', label }: { trigger: ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="focus-ring rounded-lg">{trigger}</button>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" initial={{ opacity: 0, y: -4, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.97 }}
            transition={{ duration: 0.14 }}
            className={cx('absolute z-40 mt-1.5 min-w-[200px] origin-top-right rounded-xl border border-line bg-white p-1.5 shadow-pop', align === 'right' ? 'right-0' : 'left-0')}>
            {children(() => setOpen(false))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function MenuItem({ icon, children, onClick, danger, disabled }: { icon?: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button role="menuitem" type="button" disabled={disabled} onClick={onClick}
      className={cx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium transition-colors disabled:opacity-40',
        danger ? 'text-bad hover:bg-bad-soft' : 'text-ink hover:bg-navy-50')}>
      {icon && <span className="text-muted [&>svg]:size-4">{icon}</span>}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ Tabs (segmented) */
export function Segmented<T extends string>({ value, onChange, options, size = 'md' }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; size?: 'sm' | 'md';
}) {
  const id = useId();
  return (
    <div role="tablist" className="inline-flex rounded-[10px] bg-[#eceff3] p-0.5">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} type="button" onClick={() => onChange(o.value)}
          className={cx('focus-ring relative rounded-lg font-semibold transition-colors', size === 'sm' ? 'px-2.5 py-1 text-[12.5px]' : 'px-3.5 py-1.5 text-[13px]',
            o.value === value ? 'text-ink' : 'text-muted hover:text-ink')}>
          {o.value === value && (
            <motion.span layoutId={id} className="absolute inset-0 rounded-lg bg-white shadow-[0_1px_3px_rgb(14_23_38/0.12)]"
              transition={{ type: 'spring', stiffness: 500, damping: 40 }} />
          )}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Pagination */
export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-[13px] text-muted">
      <span className="tabular">Showing <b className="font-semibold text-ink">{from.toLocaleString('en-GB')}–{to.toLocaleString('en-GB')}</b> of {total.toLocaleString('en-GB')}</span>
      <div className="flex items-center gap-1">
        <Button variant="quiet" size="sm" onClick={() => onPage(page - 1)} disabled={page === 0} icon={<ChevronLeft className="size-4" />} aria-label="Previous page" />
        <span className="tabular px-2 font-medium text-ink">{page + 1} / {pages}</span>
        <Button variant="quiet" size="sm" onClick={() => onPage(page + 1)} disabled={page + 1 >= pages} icon={<ChevronRight className="size-4" />} aria-label="Next page" />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Toasts */
interface ToastItem { id: number; tone: 'ok' | 'bad' | 'info'; title: string; body?: string }
const ToastCtx = createContext<(t: Omit<ToastItem, 'id'>) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-3), { ...t, id }]);
    setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), 5200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:items-end sm:px-6" aria-live="polite">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, y: 16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 24 }}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl bg-navy-950 px-4 py-3 text-white shadow-pop">
              {t.tone === 'ok' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#6fd3a2]" /> : t.tone === 'bad' ? <XCircle className="mt-0.5 size-4 shrink-0 text-[#ff8a80]" /> : <Info className="mt-0.5 size-4 shrink-0 text-gold-300" />}
              <div className="min-w-0 text-[13.5px]">
                <div className="font-semibold">{t.title}</div>
                {t.body && <div className="mt-0.5 text-white/70">{t.body}</div>}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

/* ------------------------------------------------------------------ Identity */
export function Logo({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 40 40" className="size-9 shrink-0" aria-hidden>
        <rect width="40" height="40" rx="10" fill={light ? 'rgb(255 255 255 / 0.06)' : '#0b1a33'} stroke={light ? 'rgb(255 255 255 / 0.12)' : 'none'} />
        <path d="M20 7.5 30 11.3v8.2c0 6.6-4.3 11.7-10 13.2-5.7-1.5-10-6.6-10-13.2v-8.2L20 7.5Z" fill="none" stroke="#cfa850" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="m15.3 20.2 3.2 3.2 6.3-6.9" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {!compact && (
        <div className="leading-none">
          <div className={cx('font-display text-[17px] font-extrabold tracking-[0.06em]', light ? 'text-white' : 'text-ink')}>MPAVS</div>
          <div className={cx('mt-1 text-[10.5px] font-medium uppercase tracking-[0.14em]', light ? 'text-white/55' : 'text-muted')}>Defence Headquarters</div>
        </div>
      )}
    </div>
  );
}

export function ServiceIcon({ code, className }: { code: ServiceCode; className?: string }) {
  const C = code === 'NA' ? Shield : code === 'NN' ? Anchor : Plane;
  return <C className={className} aria-hidden />;
}

export function ServiceChip({ code }: { code: ServiceCode }) {
  const color = { NA: 'text-army bg-army/10', NN: 'text-navy-svc bg-navy-svc/10', NAF: 'text-airforce bg-airforce/10' }[code];
  const label = { NA: 'Army', NN: 'Navy', NAF: 'Air Force' }[code];
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[12px] font-semibold', color)}>
      <ServiceIcon code={code} className="size-3.5" />
      <span className="text-ink/80">{label}</span>
    </span>
  );
}
