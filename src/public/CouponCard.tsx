import { forwardRef } from 'react';
import { fmtDate, fmtDateTime } from '../lib/format';
import type { PublicCoupon } from '../lib/types';
import { ServiceIcon, cx } from '../components/ui';
import { COUPON_STATUS } from '../lib/constants';

/** The digital coupon. Rendered as a self-contained card so it can be printed or saved as an image. */
export const CouponCard = forwardRef<HTMLDivElement, { coupon: PublicCoupon }>(function CouponCard({ coupon }, ref) {
  const status = COUPON_STATUS[coupon.status];
  return (
    <div ref={ref} className="print-area relative overflow-hidden rounded-[22px] bg-navy-950 text-white shadow-pop" style={{ fontFamily: 'Inter, sans-serif' }}>
      {/* background treatment */}
      <div className="guilloche pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-gold-400/10 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-gold-600 via-gold-300 to-gold-600" aria-hidden />

      <div className="relative px-6 pt-6 sm:px-8 sm:pt-7">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-gold-300">Military Air-Travel Concession</div>
            <div className="mt-1 font-display text-[19px] font-extrabold tracking-[-0.01em]">Concession Coupon</div>
          </div>
          <div className="flex items-center gap-2 rounded-full bg-white/[0.07] py-1 pl-1.5 pr-3 ring-1 ring-white/10">
            <span className="grid size-6 place-items-center rounded-full bg-gold-400/15 text-gold-300">
              <ServiceIcon code={coupon.service} className="size-3.5" />
            </span>
            <span className="text-[12px] font-semibold text-white/85">{coupon.service_name}</span>
          </div>
        </div>

        {coupon.is_test_data && (
          <div className="mt-4 rounded-lg border border-dashed border-gold-300/60 bg-gold-400/10 px-3 py-1.5 text-center font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-200">
            Test data · Not a valid concession
          </div>
        )}

        <div className="mt-6">
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">Coupon code</div>
          <div className="mt-1.5 break-all font-mono text-[26px] font-semibold tracking-[0.08em] text-white sm:text-[32px]" aria-label={`Coupon code ${coupon.code.split('').join(' ')}`}>
            {coupon.code}
          </div>
          <div className="mt-1 font-mono text-[11.5px] text-white/40">Ref. {coupon.reference}</div>
        </div>
      </div>

      {/* perforation */}
      <div className="relative my-5 flex items-center" aria-hidden>
        <span className="absolute -left-3 size-6 rounded-full bg-[var(--app-bg)]" />
        <span className="mx-5 h-px flex-1 border-t border-dashed border-white/20" />
        <span className="absolute -right-3 size-6 rounded-full bg-[var(--app-bg)]" />
      </div>

      <dl className="relative grid grid-cols-2 gap-x-6 gap-y-4 px-6 pb-6 text-[13px] sm:grid-cols-3 sm:px-8 sm:pb-7">
        <div className="col-span-2 sm:col-span-2">
          <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/45">Personnel name</dt>
          <dd className="mt-1 font-semibold text-white">{coupon.rank} {coupon.full_name}</dd>
        </div>
        <div>
          <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/45">Service number</dt>
          <dd className="mt-1 font-mono font-medium text-white">{coupon.service_number}</dd>
        </div>
        <div>
          <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/45">Date generated</dt>
          <dd className="mt-1 font-medium text-white" title={fmtDateTime(coupon.generated_at)}>{fmtDate(coupon.generated_at)}</dd>
        </div>
        <div>
          <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/45">Expiry date</dt>
          <dd className="mt-1 font-medium text-gold-200">{fmtDate(coupon.expires_at)}</dd>
        </div>
        <div>
          <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/45">Status</dt>
          <dd className="mt-1">
            <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-semibold',
              coupon.status === 'generated' ? 'bg-[#6fd3a2]/15 text-[#8fe0b8]' : 'bg-white/10 text-white/80')}>
              <span className={cx('size-1.5 rounded-full', coupon.status === 'generated' ? 'bg-[#6fd3a2]' : 'bg-white/60')} />
              {coupon.status === 'generated' ? 'Valid' : status.label}
            </span>
          </dd>
        </div>
      </dl>

      <div className="relative border-t border-white/10 bg-white/[0.03] px-6 py-3.5 text-[11.5px] leading-relaxed text-white/55 sm:px-8">
        Use limit: {coupon.usage_limit} · Issued by MPAVS, Defence Headquarters. Personal to the named holder and not transferable.
      </div>
    </div>
  );
});
