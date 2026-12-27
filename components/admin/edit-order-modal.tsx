'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, ArrowDownRight, ArrowUpRight, Loader2, Pencil, X } from 'lucide-react'
import {
  CUSTOM_DELIVERY_OPTION,
  MAX_COPIES,
  SLIDES_PER_PAGE_OPTIONS,
  calculatePrice,
  formatBDT,
  isCustomDeliveryOption,
  normalizeSlidesPerPage,
  type PaperSize,
  type SlidesPerPage,
} from '@/lib/print'
import { DEFAULT_RECEIVING_PLACE_LABELS, type ReceivingPlace } from '@/lib/receiving-places'

export interface EditableAdminOrder {
  id: string
  token: string
  customerName: string
  phone: string
  deliveryOption: string | null
  deliveryAddress: string | null
  deliveryNotes: string | null
  pages: number
  paperSize: PaperSize
  printSide: 'SINGLE' | 'DUPLEX'
  slidesPerPage: SlidesPerPage
  copies: number
  promoCode: string | null
  discountPercent: number
  adminDiscountPoisha: number
  adminDiscountLabel: string | null
  total: number
  totalPoisha: number
}

const DELIVERY_OPTIONS = [
  'Get the printed copy next class (8:00 AM - 9:40 AM)',
  'Receive from DR MA Rashid Hall (8:00 PM - 8:30 PM)',
  'Pick up from Laboratory School or Mohona Shop (Anytime)',
  'Direct Collection from Shop Counter',
  CUSTOM_DELIVERY_OPTION,
  'Not specified (Customer skipped)',
]

export function EditOrderModal({
  order,
  onClose,
  onSaved,
}: {
  order: EditableAdminOrder | null
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [paperSize, setPaperSize] = useState<PaperSize>('A4')
  const [printSide, setPrintSide] = useState<'SINGLE' | 'DUPLEX'>('SINGLE')
  const [slidesPerPage, setSlidesPerPage] = useState<SlidesPerPage>(1)
  const [totalPages, setTotalPages] = useState('1')
  const [copies, setCopies] = useState('1')
  const [deliveryOption, setDeliveryOption] = useState('Not specified (Customer skipped)')
  const [receivingPlaces, setReceivingPlaces] = useState<string[]>([
    ...DEFAULT_RECEIVING_PLACE_LABELS,
  ])
  const [deliveryAddress, setDeliveryAddress] = useState('')
  const [deliveryNotes, setDeliveryNotes] = useState('')
  const [discountPercent, setDiscountPercent] = useState('0')
  const [adminDiscountBdt, setAdminDiscountBdt] = useState('0')
  const [adminDiscountLabel, setAdminDiscountLabel] = useState('Cashback / Special Off')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!order) return
    setPaperSize(order.paperSize === 'Legal' ? 'Legal' : 'A4')
    setPrintSide(order.printSide === 'DUPLEX' ? 'DUPLEX' : 'SINGLE')
    setSlidesPerPage(normalizeSlidesPerPage(order.slidesPerPage))
    setTotalPages(String(order.pages))
    setCopies(String(order.copies))
    setDeliveryOption(order.deliveryOption?.trim() || 'Not specified (Customer skipped)')
    setDeliveryAddress(order.deliveryAddress ?? '')
    setDeliveryNotes(order.deliveryNotes ?? '')
    setDiscountPercent(String(order.discountPercent ?? 0))
    setAdminDiscountBdt(
      order.adminDiscountPoisha > 0
        ? String(Number((order.adminDiscountPoisha / 100).toFixed(2)))
        : '0',
    )
    setAdminDiscountLabel(order.adminDiscountLabel?.trim() || 'Cashback / Special Off')
    setError(null)
    void fetch('/api/receiving-places')
      .then((res) => res.json() as Promise<{ success?: boolean; places?: ReceivingPlace[] }>)
      .then((data) => {
        if (data.success && Array.isArray(data.places)) {
          setReceivingPlaces(data.places.map((p) => p.label))
        }
      })
      .catch(() => {})
  }, [order])

  if (!order) return null

  const pageCount = Number(totalPages)
  const copyCount = Number(copies)
  const discountPct = Math.min(100, Math.max(0, Math.floor(Number(discountPercent) || 0)))
  const validPages = Number.isSafeInteger(pageCount) && pageCount >= 1 && pageCount <= 2000
  const validCopies = Number.isSafeInteger(copyCount) && copyCount >= 1 && copyCount <= MAX_COPIES
  const isCustomPlace = isCustomDeliveryOption(deliveryOption)

  const price =
    validPages && validCopies
      ? calculatePrice(pageCount, {
          color: 'bw',
          paperSize,
          side: printSide === 'DUPLEX' ? 'duplex' : 'single',
          slidesPerPage,
          copies: copyCount,
          deliveryOption,
          discountPercent: discountPct,
        })
      : null

  const oldTotalPoisha = order.totalPoisha
  const requestedFlatOffPoisha = Math.max(0, Math.round((Number(adminDiscountBdt) || 0) * 100))
  const clampedFlatOffPoisha = price
    ? Math.min(requestedFlatOffPoisha, price.grandTotalPoisha)
    : requestedFlatOffPoisha
  const newTotalPoisha = price
    ? Math.max(0, price.grandTotalPoisha - clampedFlatOffPoisha)
    : oldTotalPoisha
  const deltaPoisha = newTotalPoisha - oldTotalPoisha

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!order || !validPages || !validCopies || !price) return
    if (isCustomPlace && !deliveryAddress.trim()) {
      setError('Enter the custom delivery location / place name.')
      return
    }

    setIsSaving(true)
    setError(null)
    try {
      const response = await fetch('/api/admin/edit-order', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId: order.id,
          totalPages: pageCount,
          paperSize,
          printSide,
          slidesPerPage,
          copies: copyCount,
          deliveryOption,
          deliveryAddress: isCustomPlace ? deliveryAddress.trim() : '',
          deliveryNotes: deliveryNotes.trim(),
          discountPercent: discountPct,
          adminDiscountPoisha: clampedFlatOffPoisha,
          adminDiscountLabel: adminDiscountLabel.trim() || 'Cashback / Special Off',
        }),
      })
      const result = (await response.json()) as {
        success?: boolean
        deltaPoisha?: number
        newTotalPoisha?: number
        error?: string
      }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not save order changes.')
      }

      const appliedDelta = Number(result.deltaPoisha ?? 0)
      const deltaSummary =
        appliedDelta > 0
          ? `Deducted ${formatBDT(appliedDelta / 100)} from ${order.customerName}'s wallet.`
          : appliedDelta < 0
            ? `Refunded ${formatBDT(Math.abs(appliedDelta) / 100)} to ${order.customerName}'s wallet.`
            : 'No wallet balance change.'

      onSaved(`Updated ${order.token} · ${deltaSummary}`)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update print order.')
    } finally {
      setIsSaving(false)
    }
  }

  // Combine live receiving places + standard admin options + preserve order's existing value
  const baseOptions = Array.from(
    new Set([
      ...receivingPlaces,
      'Direct Collection from Shop Counter',
      CUSTOM_DELIVERY_OPTION,
      'Not specified (Customer skipped)',
    ]),
  )
  const optionList = baseOptions.includes(deliveryOption)
    ? baseOptions
    : [deliveryOption, ...baseOptions]

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-order-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
        aria-hidden="true"
        onClick={onClose}
      />

      <div className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#101722] p-6 shadow-2xl shadow-black/40">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Pencil className="size-4 text-teal-300" aria-hidden="true" />
              <h2 id="edit-order-title" className="text-lg font-semibold text-white">
                Edit Order {order.token}
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Customer: <span className="font-medium text-slate-200">{order.customerName}</span> (
              {order.phone || 'N/A'})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit dialog"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
          >
            <AlertCircle className="size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-200">Paper size</span>
              <select
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value === 'Legal' ? 'Legal' : 'A4')}
                className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-sm text-slate-100 outline-none focus:border-teal-300/50"
              >
                <option value="A4">A4 (৳1.75 Single / ৳2.00 Duplex)</option>
                <option value="Legal">Legal (৳3.00 Single / ৳3.50 Duplex)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-200">Print side</span>
              <select
                value={printSide}
                onChange={(e) => setPrintSide(e.target.value === 'DUPLEX' ? 'DUPLEX' : 'SINGLE')}
                className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-sm text-slate-100 outline-none focus:border-teal-300/50"
              >
                <option value="SINGLE">Single-sided</option>
                <option value="DUPLEX">Duplex (Both sides)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-200">Slides / pg</span>
              <select
                value={slidesPerPage}
                onChange={(e) => setSlidesPerPage(Number(e.target.value) as SlidesPerPage)}
                className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-sm text-slate-100 outline-none focus:border-teal-300/50"
              >
                {SLIDES_PER_PAGE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? '(Normal)' : 'slides/pg'}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-200">Pages</span>
              <input
                required
                type="number"
                min={1}
                max={2000}
                step={1}
                value={totalPages}
                onChange={(e) => setTotalPages(e.target.value)}
                className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm text-slate-100 outline-none focus:border-teal-300/50"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-200">Copies</span>
              <input
                required
                type="number"
                min={1}
                max={MAX_COPIES}
                step={1}
                value={copies}
                onChange={(e) => setCopies(e.target.value)}
                className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm text-slate-100 outline-none focus:border-teal-300/50"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_130px]">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-200">Delivery arrangement</span>
              <select
                value={deliveryOption}
                onChange={(e) => setDeliveryOption(e.target.value)}
                className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-sm text-slate-100 outline-none focus:border-teal-300/50"
              >
                {optionList.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-200">Discount (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                value={discountPercent}
                onChange={(e) => setDiscountPercent(e.target.value)}
                className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm text-slate-100 outline-none focus:border-teal-300/50"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[150px_1fr]">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-emerald-300">Flat Off / Cashback (৳)</span>
              <input
                type="number"
                min={0}
                max={price ? Number((price.grandTotalPoisha / 100).toFixed(2)) : 10000}
                step="0.5"
                value={adminDiscountBdt}
                onChange={(e) => setAdminDiscountBdt(e.target.value)}
                className="h-10 rounded-lg border border-emerald-400/30 bg-[#0b111b] px-3 font-mono text-sm text-slate-100 outline-none focus:border-emerald-300"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-200">Cashback Label on Stamp</span>
              <input
                type="text"
                maxLength={60}
                value={adminDiscountLabel}
                onChange={(e) => setAdminDiscountLabel(e.target.value)}
                placeholder="Cashback / Special Off"
                className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-sm text-slate-100 outline-none focus:border-teal-300/50"
              />
            </label>
          </div>

          {isCustomPlace && (
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-amber-300">
                Custom Delivery Location / Place Name *
              </span>
              <input
                required
                type="text"
                maxLength={200}
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="e.g. Lalan Shah Hall Room 304..."
                className="h-10 rounded-lg border border-amber-500/40 bg-[#0b111b] px-3 text-sm text-slate-100 outline-none focus:border-amber-400"
              />
            </label>
          )}

          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-slate-200">Printing Instructions / Notes</span>
            <textarea
              rows={2}
              maxLength={500}
              value={deliveryNotes}
              onChange={(e) => setDeliveryNotes(e.target.value)}
              placeholder="Optional operator notes..."
              className="rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 outline-none focus:border-teal-300/50"
            />
          </label>

          {/* Live Price & Wallet Adjustment Preview */}
          <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0b111b] p-3.5 text-xs">
            <div className="flex items-center justify-between text-slate-400">
              <span>Printing Cost ({price ? `${price.effectivePagesPerCopy} printed sides × ${copyCount}` : '—'})</span>
              <span className="font-mono">{price ? formatBDT(price.printCost) : '—'}</span>
            </div>
            {price && price.discountPoisha > 0 && (
              <div className="flex items-center justify-between text-emerald-400">
                <span>Discount ({price.discountPercent}% off)</span>
                <span className="font-mono">- {formatBDT(price.discount)}</span>
              </div>
            )}
            {clampedFlatOffPoisha > 0 && (
              <div className="flex items-center justify-between text-emerald-300">
                <span>{adminDiscountLabel.trim() || 'Cashback / Special Off'}</span>
                <span className="font-mono">- {formatBDT(clampedFlatOffPoisha / 100)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-slate-400">
              <span>Delivery Charge</span>
              <span className="font-mono">
                {price && price.deliveryFeePoisha > 0 ? `+ ${formatBDT(price.deliveryFee)}` : '৳0.00'}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-white/[0.07] pt-2 text-sm">
              <span className="text-slate-400">
                Previous: <span className="font-mono text-slate-300">{formatBDT(oldTotalPoisha / 100)}</span>
              </span>
              <span className="font-semibold text-white">
                New Total:{' '}
                <span className="font-mono text-teal-200">
                  {price ? formatBDT(newTotalPoisha / 100) : '—'}
                </span>
              </span>
            </div>

            {price && (
              <div
                className={
                  deltaPoisha > 0
                    ? 'mt-1 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 font-medium text-amber-200'
                    : deltaPoisha < 0
                      ? 'mt-1 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-medium text-emerald-200'
                      : 'mt-1 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-slate-400'
                }
              >
                {deltaPoisha > 0 ? (
                  <>
                    <ArrowUpRight className="size-4 shrink-0 text-amber-300" />
                    <span>
                      Will <strong>deduct {formatBDT(deltaPoisha / 100)}</strong> from{' '}
                      {order.customerName}&apos;s wallet
                    </span>
                  </>
                ) : deltaPoisha < 0 ? (
                  <>
                    <ArrowDownRight className="size-4 shrink-0 text-emerald-300" />
                    <span>
                      Will <strong>refund +{formatBDT(Math.abs(deltaPoisha) / 100)}</strong> to{' '}
                      {order.customerName}&apos;s wallet
                    </span>
                  </>
                ) : (
                  <span>No change in price — customer wallet balance will remain unchanged.</span>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg px-4 text-sm font-medium text-slate-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || !validPages || !validCopies}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-300 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-teal-200 disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Saving…
                </>
              ) : (
                'Save & Adjust Wallet'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
