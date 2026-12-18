import { Calculator, Tag, Truck } from 'lucide-react'
import { formatBDT, type PrintOptions, type calculatePrice } from '@/lib/print'

interface PriceEstimatorProps {
  selectedPages: number
  options: PrintOptions
  price: ReturnType<typeof calculatePrice>
  deliveryOption?: string
  deliveryAddress?: string
  appliedPromoCode?: string | null
}

function Row({
  label,
  value,
  muted,
  highlight,
  discount,
}: {
  label: string
  value: string
  muted?: boolean
  highlight?: boolean
  discount?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <dt
        className={
          discount
            ? 'flex items-center gap-1.5 font-medium text-emerald-400'
            : highlight
              ? 'font-medium text-amber-300'
              : muted
                ? 'text-muted-foreground'
                : 'font-medium text-foreground'
        }
      >
        {discount && <Tag className="size-3.5 shrink-0" aria-hidden="true" />}
        {label}
      </dt>
      <dd
        className={
          discount
            ? 'font-mono font-semibold tabular-nums text-emerald-400'
            : highlight
              ? 'font-mono font-semibold tabular-nums text-amber-300'
              : 'font-mono tabular-nums'
        }
      >
        {value}
      </dd>
    </div>
  )
}

export function PriceEstimator({
  selectedPages,
  options,
  price,
  deliveryAddress,
  appliedPromoCode,
}: PriceEstimatorProps) {
  const isDuplex = options.side === 'duplex'
  const hasDeliveryFee = price.deliveryFeePoisha > 0
  const hasDiscount = price.discountPoisha > 0
  const isMultiSlide = price.slidesPerPage > 1

  return (
    <section aria-labelledby="estimate-heading" className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Calculator className="size-4 text-muted-foreground" aria-hidden="true" />
        <h2 id="estimate-heading" className="text-base font-semibold">
          Instant estimate
        </h2>
      </div>

      <div className="rounded-lg border border-dashed border-border bg-background/50 p-3 text-center font-mono text-xs text-muted-foreground tabular-nums">
        {isMultiSlide ? (
          <>
            <span className="text-foreground">{selectedPages}</span> slides ÷{' '}
            <span className="text-foreground">{price.slidesPerPage}</span> ={' '}
            <span className="text-foreground">{price.effectivePagesPerCopy}</span> printed{' '}
            {price.effectivePagesPerCopy === 1 ? 'side' : 'sides'} ×{' '}
            <span className="text-foreground">{options.copies}</span>{' '}
            {options.copies === 1 ? 'copy' : 'copies'}
          </>
        ) : isDuplex ? (
          <>
            <span className="text-foreground">{selectedPages}</span> pages (
            <span className="text-foreground">{price.sheets / options.copies}</span> sheets/copy) ×{' '}
            <span className="text-foreground">{options.copies}</span>{' '}
            {options.copies === 1 ? 'copy' : 'copies'}
          </>
        ) : (
          <>
            <span className="text-foreground">{selectedPages}</span> pages ×{' '}
            <span className="text-foreground">{formatBDT(price.rate)}</span> ×{' '}
            <span className="text-foreground">{options.copies}</span>{' '}
            {options.copies === 1 ? 'copy' : 'copies'}
          </>
        )}
      </div>

      <dl className="flex flex-col gap-2.5" aria-live="polite">
        <Row
          label={isMultiSlide ? 'Source slides / pages' : 'Selected pages'}
          value={`${selectedPages}`}
          muted
        />
        <Row
          label="Slides per page"
          value={
            isMultiSlide
              ? `${price.slidesPerPage} / pg (${price.effectivePagesPerCopy} sides)`
              : '1 / pg (Normal)'
          }
          muted
        />
        <Row label="Print mode" value="Black & White" muted />
        <Row
          label={`Rate (${options.paperSize} ${isDuplex ? 'Duplex' : 'Single'})`}
          value={
            isDuplex
              ? `${formatBDT(price.duplexSheetRate)}/sheet`
              : `${formatBDT(price.rate)}/page`
          }
          muted
        />
        <Row label="Copies" value={`× ${options.copies}`} muted />
        <Row
          label="Total printed sides"
          value={`${price.totalPrintedPages} ${price.totalPrintedPages === 1 ? 'side' : 'sides'}`}
          muted
        />

        <div className="my-0.5 border-t border-border/60" />

        <Row label="Printing Cost" value={formatBDT(price.printCost)} />

        {hasDiscount && (
          <Row
            label={
              appliedPromoCode
                ? `Promo (${appliedPromoCode} · ${price.discountPercent}% off)`
                : `Promo (${price.discountPercent}% off)`
            }
            value={`- ${formatBDT(price.discount)}`}
            discount
          />
        )}

        <Row
          label={
            hasDeliveryFee
              ? `Delivery Charge (${price.totalPrintedPages <= 50 ? '≤50 pgs' : '>50 pgs'})`
              : 'Delivery Charge'
          }
          value={hasDeliveryFee ? `+ ${formatBDT(price.deliveryFee)}` : '৳0.00 (Free)'}
          muted={!hasDeliveryFee}
          highlight={hasDeliveryFee}
        />

        {hasDeliveryFee && deliveryAddress?.trim() && (
          <div className="flex items-center gap-1.5 rounded-md border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200">
            <Truck className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Place: {deliveryAddress.trim()}</span>
          </div>
        )}

        <div className="my-1 border-t border-border" />

        <div className="flex items-end justify-between gap-4">
          <dt className="text-sm font-semibold">Total Cost</dt>
          <dd className="font-mono text-3xl font-semibold tracking-tight text-primary tabular-nums">
            {formatBDT(price.grandTotal)}
          </dd>
        </div>
      </dl>

      <p className="text-xs text-muted-foreground">
        {options.paperSize} · {isDuplex ? 'Duplex (double-sided)' : 'Single-sided'}
        {isMultiSlide ? ` · ${price.slidesPerPage} slides/pg` : ''} ·{' '}
        {price.sheets} {price.sheets === 1 ? 'sheet' : 'sheets'} of paper
        {hasDiscount ? ` · Saved ${formatBDT(price.discount)}` : ''}
        {hasDeliveryFee ? ` · Includes ${formatBDT(price.deliveryFee)} delivery fee` : ''}
      </p>
    </section>
  )
}
