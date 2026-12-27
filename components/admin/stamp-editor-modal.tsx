'use client'

import { useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowDownRight,
  ArrowDownToLine,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Gift,
  Loader2,
  Pencil,
  SlidersHorizontal,
  X,
} from 'lucide-react'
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
import type { EditableAdminOrder } from '@/components/admin/edit-order-modal'

export interface StampTargetOrder extends EditableAdminOrder {
  userId: string | null
  status: 'PENDING' | 'PRINTED' | 'DISPATCHED' | 'DELIVERED' | 'CANCELLED'
}

interface CombinedOrderDraft {
  id: string
  token: string
  status: StampTargetOrder['status']
  userId: string | null
  oldTotalPoisha: number
  paperSize: PaperSize
  printSide: 'SINGLE' | 'DUPLEX'
  slidesPerPage: SlidesPerPage
  totalPages: string
  copies: string
  deliveryOption: string
  deliveryAddress: string
  deliveryNotes: string
  discountPercent: number
}

const FLAT_OFF_PRESETS = [0, 5, 10, 20, 50] as const
const PERCENT_OFF_PRESETS = [0, 5, 10, 15, 20, 50] as const
const COMBINED_OFF_PRESETS = [0, 10, 20, 30, 50] as const

export function StampEditorModal({
  orders,
  onClose,
  onCompleted,
}: {
  orders: StampTargetOrder[]
  onClose: () => void
  onCompleted: (message: string) => void
}) {
  const isOpen = orders.length > 0
  const isCombined = orders.length > 1
  const singleOrder = orders.length === 1 ? orders[0] : null

  // Shared receiving places
  const [receivingPlaces, setReceivingPlaces] = useState<string[]>([
    ...DEFAULT_RECEIVING_PLACE_LABELS,
  ])

  // Single-order editable fields
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [paperSize, setPaperSize] = useState<PaperSize>('A4')
  const [printSide, setPrintSide] = useState<'SINGLE' | 'DUPLEX'>('SINGLE')
  const [slidesPerPage, setSlidesPerPage] = useState<SlidesPerPage>(1)
  const [totalPages, setTotalPages] = useState('1')
  const [copies, setCopies] = useState('1')
  const [deliveryOption, setDeliveryOption] = useState('Not specified (Customer skipped)')
  const [deliveryAddress, setDeliveryAddress] = useState('')
  const [deliveryNotes, setDeliveryNotes] = useState('')
  const [discountPercent, setDiscountPercent] = useState('0')
  const [adminDiscountBdt, setAdminDiscountBdt] = useState('0')
  const [adminDiscountLabel, setAdminDiscountLabel] = useState('Cashback / Special Off')
  const [acceptOrder, setAcceptOrder] = useState(false)
  const [showSpecs, setShowSpecs] = useState(false)

  // Combined-order editable fields
  const [combinedDrafts, setCombinedDrafts] = useState<CombinedOrderDraft[]>([])
  const [expandedCombinedId, setExpandedCombinedId] = useState<string | null>(null)
  const [combinedCustomerName, setCombinedCustomerName] = useState('')
  const [combinedCustomerPhone, setCombinedCustomerPhone] = useState('')
  const [combinedDeliveryOverride, setCombinedDeliveryOverride] = useState('')
  const [combinedCustomAddress, setCombinedCustomAddress] = useState('')
  const [combinedPercentOff, setCombinedPercentOff] = useState('')
  const [combinedFlatOffBdt, setCombinedFlatOffBdt] = useState('0')
  const [combinedOffLabel, setCombinedOffLabel] = useState('Cashback / Bundle Off')
  const [acceptCombinedOrders, setAcceptCombinedOrders] = useState(false)

  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen) return
    setError(null)
    setShowSpecs(false)
    setExpandedCombinedId(null)

    if (singleOrder) {
      setCustomerName(singleOrder.customerName)
      setCustomerPhone(singleOrder.phone || '')
      setPaperSize(singleOrder.paperSize === 'Legal' ? 'Legal' : 'A4')
      setPrintSide(singleOrder.printSide === 'DUPLEX' ? 'DUPLEX' : 'SINGLE')
      setSlidesPerPage(normalizeSlidesPerPage(singleOrder.slidesPerPage))
      setTotalPages(String(singleOrder.pages))
      setCopies(String(singleOrder.copies))
      setDeliveryOption(singleOrder.deliveryOption?.trim() || 'Not specified (Customer skipped)')
      setDeliveryAddress(singleOrder.deliveryAddress ?? '')
      setDeliveryNotes(singleOrder.deliveryNotes ?? '')
      setDiscountPercent(String(singleOrder.discountPercent ?? 0))
      setAdminDiscountBdt(
        singleOrder.adminDiscountPoisha > 0
          ? String(Number((singleOrder.adminDiscountPoisha / 100).toFixed(2)))
          : '0',
      )
      setAdminDiscountLabel(singleOrder.adminDiscountLabel?.trim() || 'Cashback / Special Off')
      setAcceptOrder(singleOrder.status === 'PENDING')
    } else if (orders.length > 1) {
      const drafts: CombinedOrderDraft[] = orders.map((o) => ({
        id: o.id,
        token: o.token,
        status: o.status,
        userId: o.userId,
        oldTotalPoisha: o.totalPoisha,
        paperSize: o.paperSize === 'Legal' ? 'Legal' : 'A4',
        printSide: o.printSide === 'DUPLEX' ? 'DUPLEX' : 'SINGLE',
        slidesPerPage: normalizeSlidesPerPage(o.slidesPerPage),
        totalPages: String(o.pages),
        copies: String(o.copies),
        deliveryOption: o.deliveryOption?.trim() || 'Not specified (Customer skipped)',
        deliveryAddress: o.deliveryAddress ?? '',
        deliveryNotes: o.deliveryNotes ?? '',
        discountPercent: o.discountPercent ?? 0,
      }))
      setCombinedDrafts(drafts)

      const firstEditable = orders.find((o) => o.status !== 'CANCELLED') ?? orders[0]
      setCombinedCustomerName(firstEditable.customerName)
      setCombinedCustomerPhone(firstEditable.phone || '')

      const uniquePlaces = Array.from(
        new Set(orders.map((o) => o.deliveryOption?.trim() || 'Not specified (Customer skipped)')),
      )
      setCombinedDeliveryOverride(uniquePlaces.length === 1 ? uniquePlaces[0] : '')
      setCombinedCustomAddress(
        uniquePlaces.length === 1 && isCustomDeliveryOption(uniquePlaces[0])
          ? firstEditable.deliveryAddress ?? ''
          : '',
      )

      const uniquePercents = Array.from(new Set(orders.map((o) => o.discountPercent ?? 0)))
      setCombinedPercentOff(uniquePercents.length === 1 ? String(uniquePercents[0]) : '')

      const existingTotalAdminOffPoisha = orders
        .filter((o) => o.status !== 'CANCELLED')
        .reduce((sum, o) => sum + Math.max(0, o.adminDiscountPoisha ?? 0), 0)
      setCombinedFlatOffBdt(
        existingTotalAdminOffPoisha > 0
          ? String(Number((existingTotalAdminOffPoisha / 100).toFixed(2)))
          : '0',
      )
      const existingLabel = orders.find((o) => o.adminDiscountLabel?.trim())?.adminDiscountLabel
      setCombinedOffLabel(existingLabel?.trim() || 'Cashback / Bundle Off')
      setAcceptCombinedOrders(orders.some((o) => o.status === 'PENDING'))
    }

    void fetch('/api/receiving-places')
      .then((res) => res.json() as Promise<{ success?: boolean; places?: ReceivingPlace[] }>)
      .then((data) => {
        if (data.success && Array.isArray(data.places)) {
          setReceivingPlaces(data.places.map((p) => p.label))
        }
      })
      .catch(() => {})
  }, [isOpen, singleOrder, orders])

  if (!isOpen) return null

  function buildStampUrl() {
    if (orders.length === 1) {
      return `/api/print/stamp?id=${encodeURIComponent(orders[0].id)}&t=${Date.now()}`
    }
    return `/api/print/stamp?ids=${encodeURIComponent(orders.map((o) => o.id).join(','))}&t=${Date.now()}`
  }

  function handleDownloadAsIs() {
    window.open(buildStampUrl(), '_blank')
    onClose()
  }

  const baseDeliveryOptions = Array.from(
    new Set([
      ...receivingPlaces,
      'Direct Collection from Shop Counter',
      CUSTOM_DELIVERY_OPTION,
      'Not specified (Customer skipped)',
    ]),
  )

  // ---- COMBINED MULTI-ORDER STAMP EDIT & CASHBACK MODE ----
  if (isCombined) {
    const updateDraft = (id: string, patch: Partial<CombinedOrderDraft>) => {
      setCombinedDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)))
    }

    const applyPercentToAll = (raw: string) => {
      setCombinedPercentOff(raw)
      if (raw.trim() === '') return
      const pct = Math.min(100, Math.max(0, Math.floor(Number(raw) || 0)))
      setCombinedDrafts((prev) =>
        prev.map((d) => (d.status === 'CANCELLED' ? d : { ...d, discountPercent: pct })),
      )
    }

    const applyDeliveryToAll = (nextOption: string) => {
      setCombinedDeliveryOverride(nextOption)
      if (!nextOption) return
      setCombinedDrafts((prev) =>
        prev.map((d) =>
          d.status === 'CANCELLED'
            ? d
            : {
                ...d,
                deliveryOption: nextOption,
                deliveryAddress: isCustomDeliveryOption(nextOption) ? combinedCustomAddress : '',
              },
        ),
      )
    }

    // Calculate live price for every order in the combined stamp
    const evaluatedDrafts = combinedDrafts.map((d) => {
      const pCount = Number(d.totalPages)
      const cCount = Number(d.copies)
      const valid =
        Number.isSafeInteger(pCount) &&
        pCount >= 1 &&
        pCount <= 2000 &&
        Number.isSafeInteger(cCount) &&
        cCount >= 1 &&
        cCount <= MAX_COPIES
      const price = valid
        ? calculatePrice(pCount, {
            color: 'bw',
            paperSize: d.paperSize,
            side: d.printSide === 'DUPLEX' ? 'duplex' : 'single',
            slidesPerPage: d.slidesPerPage,
            copies: cCount,
            deliveryOption: d.deliveryOption,
            discountPercent: d.discountPercent,
          })
        : null
      return { draft: d, valid, price }
    })

    const allDraftsValid = evaluatedDrafts.every((e) => e.draft.status === 'CANCELLED' || e.valid)
    const editableEvaluated = evaluatedDrafts.filter((e) => e.draft.status !== 'CANCELLED')

    const combinedPrintSubtotalPoisha = editableEvaluated.reduce(
      (sum, e) => sum + (e.price?.printCostPoisha ?? 0),
      0,
    )
    const combinedPercentDiscountPoisha = editableEvaluated.reduce(
      (sum, e) => sum + (e.price?.discountPoisha ?? 0),
      0,
    )
    const combinedDeliveryFeePoisha = editableEvaluated.reduce(
      (sum, e) => sum + (e.price?.deliveryFeePoisha ?? 0),
      0,
    )
    const combinedPreFlatTotalPoisha = editableEvaluated.reduce(
      (sum, e) => sum + (e.price?.grandTotalPoisha ?? e.draft.oldTotalPoisha),
      0,
    )

    const requestedFlatOffPoisha = Math.max(0, Math.round((Number(combinedFlatOffBdt) || 0) * 100))
    const clampedCombinedFlatOffPoisha = Math.min(requestedFlatOffPoisha, combinedPreFlatTotalPoisha)

    // Sequentially allocate clampedCombinedFlatOffPoisha across editable orders so none goes below 0
    let remainingFlatPoisha = clampedCombinedFlatOffPoisha
    const allocationById = new Map<string, { flatOffPoisha: number; finalTotalPoisha: number }>()
    for (const e of evaluatedDrafts) {
      if (e.draft.status === 'CANCELLED') {
        allocationById.set(e.draft.id, {
          flatOffPoisha: 0,
          finalTotalPoisha: e.draft.oldTotalPoisha,
        })
        continue
      }
      const orderPreFlat = e.price?.grandTotalPoisha ?? e.draft.oldTotalPoisha
      const offForThis = Math.min(remainingFlatPoisha, orderPreFlat)
      remainingFlatPoisha -= offForThis
      allocationById.set(e.draft.id, {
        flatOffPoisha: offForThis,
        finalTotalPoisha: Math.max(0, orderPreFlat - offForThis),
      })
    }

    const oldCombinedTotalPoisha = combinedDrafts.reduce((sum, d) => sum + d.oldTotalPoisha, 0)
    const newCombinedTotalPoisha = combinedDrafts.reduce(
      (sum, d) => sum + (allocationById.get(d.id)?.finalTotalPoisha ?? d.oldTotalPoisha),
      0,
    )
    const combinedDeltaPoisha = newCombinedTotalPoisha - oldCombinedTotalPoisha
    const hasPending = editableEvaluated.some((e) => e.draft.status === 'PENDING')
    const hasLinkedWallets = editableEvaluated.some((e) => Boolean(e.draft.userId))

    const combinedOptionList =
      combinedDeliveryOverride && !baseDeliveryOptions.includes(combinedDeliveryOverride)
        ? [combinedDeliveryOverride, ...baseDeliveryOptions]
        : baseDeliveryOptions

    async function handleCombinedSubmit(e: React.FormEvent<HTMLFormElement>) {
      e.preventDefault()
      if (!allDraftsValid) {
        setError('Check that all orders have valid page counts (1–2000) and copies.')
        return
      }
      for (const item of editableEvaluated) {
        if (isCustomDeliveryOption(item.draft.deliveryOption) && !item.draft.deliveryAddress.trim()) {
          setError(`Enter a custom delivery place for ${item.draft.token}.`)
          setExpandedCombinedId(item.draft.id)
          return
        }
      }

      const stampTab = window.open('about:blank', '_blank')
      setIsSaving(true)
      setError(null)
      try {
        const res = await fetch('/api/admin/edit-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: combinedCustomerName.trim() || undefined,
            customerPhone: combinedCustomerPhone.trim() || undefined,
            adminDiscountLabel: combinedOffLabel.trim() || 'Cashback / Bundle Off',
            acceptOrders: acceptCombinedOrders,
            orders: editableEvaluated.map(({ draft }) => ({
              jobId: draft.id,
              totalPages: Number(draft.totalPages),
              paperSize: draft.paperSize,
              printSide: draft.printSide,
              slidesPerPage: draft.slidesPerPage,
              copies: Number(draft.copies),
              deliveryOption: draft.deliveryOption,
              deliveryAddress: isCustomDeliveryOption(draft.deliveryOption)
                ? draft.deliveryAddress.trim()
                : '',
              deliveryNotes: draft.deliveryNotes.trim(),
              discountPercent: draft.discountPercent,
              adminDiscountPoisha: allocationById.get(draft.id)?.flatOffPoisha ?? 0,
            })),
          }),
        })
        const result = (await res.json()) as {
          success?: boolean
          totalDeltaPoisha?: number
          totalRefundedPoisha?: number
          error?: string
        }
        if (!res.ok || !result.success) {
          throw new Error(result.error ?? 'Could not save combined stamp edits.')
        }

        const stampUrl = buildStampUrl()
        if (stampTab) {
          stampTab.location.href = stampUrl
        } else {
          window.open(stampUrl, '_blank')
        }

        const delta = Number(result.totalDeltaPoisha ?? 0)
        const summary =
          delta < 0
            ? `Sent ${formatBDT(Math.abs(delta) / 100)} cashback back to wallet & opened combined stamp (${orders.length} orders).`
            : delta > 0
              ? `Deducted ${formatBDT(delta / 100)} from wallet & opened combined stamp (${orders.length} orders).`
              : `Saved combined stamp edits & opened PDF (${orders.length} orders).`
        onCompleted(summary)
        onClose()
      } catch (err) {
        stampTab?.close()
        setError(err instanceof Error ? err.message : 'Could not save combined stamp edits.')
      } finally {
        setIsSaving(false)
      }
    }

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="combined-stamp-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          aria-hidden="true"
          onClick={onClose}
        />
        <div className="relative z-10 max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#101722] p-6 shadow-2xl shadow-black/40">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Gift className="size-4 text-emerald-300" aria-hidden="true" />
                <h2 id="combined-stamp-title" className="text-lg font-semibold text-white">
                  Edit Combined Stamp &amp; Cashback ({orders.length} Orders)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Edit stamp details, tweak individual orders, or give a % / ৳ off (cashback refunded directly to customer&apos;s wallet).
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close combined stamp modal"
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

          <form onSubmit={handleCombinedSubmit} className="mt-5 space-y-4">
            {/* 1. Give Off / Cashback Section (Flat ৳ + % Off) */}
            <div className="space-y-3 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.06] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-emerald-200">
                  <Gift className="size-4" />
                  Give Off / Cashback on Combined Order
                </span>
                {combinedDeliveryFeePoisha > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCombinedFlatOffBdt(
                        String(Number((combinedDeliveryFeePoisha / 100).toFixed(2))),
                      )
                      setCombinedOffLabel('Delivery Fee Waived')
                    }}
                    className="rounded-md border border-emerald-300/40 bg-emerald-300/15 px-2 py-0.5 text-[11px] font-medium text-emerald-100 hover:bg-emerald-300/25"
                  >
                    Free Delivery (-{formatBDT(combinedDeliveryFeePoisha / 100)})
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-200">
                      Total Flat Off / Cashback (৳ BDT)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={Number((combinedPreFlatTotalPoisha / 100).toFixed(2))}
                      step="0.5"
                      value={combinedFlatOffBdt}
                      onChange={(e) => setCombinedFlatOffBdt(e.target.value)}
                      placeholder="0"
                      className="h-9 rounded-lg border border-emerald-400/30 bg-[#0b111b] px-3 font-mono text-sm text-white outline-none focus:border-emerald-300"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {COMBINED_OFF_PRESETS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCombinedFlatOffBdt(String(amt))}
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                          Number(combinedFlatOffBdt) === amt
                            ? 'border-emerald-300/60 bg-emerald-300/20 text-emerald-100'
                            : 'border-white/10 bg-[#0b111b] text-slate-400 hover:text-white'
                        }`}
                      >
                        ৳{amt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-200">
                      Percentage Off All Orders (%)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={combinedPercentOff}
                      placeholder="Mixed / keep per-order"
                      onChange={(e) => applyPercentToAll(e.target.value)}
                      className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm text-white placeholder:font-sans placeholder:text-xs placeholder:text-slate-600 outline-none focus:border-teal-300/60"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {PERCENT_OFF_PRESETS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => applyPercentToAll(String(pct))}
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                          combinedPercentOff !== '' && Number(combinedPercentOff) === pct
                            ? 'border-teal-300/60 bg-teal-300/20 text-teal-100'
                            : 'border-white/10 bg-[#0b111b] text-slate-400 hover:text-white'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {clampedCombinedFlatOffPoisha > 0 && (
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-slate-300">Label Shown on Combined Stamp</span>
                  <input
                    type="text"
                    maxLength={60}
                    value={combinedOffLabel}
                    onChange={(e) => setCombinedOffLabel(e.target.value)}
                    placeholder="Cashback / Bundle Off"
                    className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-xs text-white outline-none focus:border-teal-300/60"
                  />
                </label>
              )}

              {hasPending && (
                <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={acceptCombinedOrders}
                    onChange={(e) => setAcceptCombinedOrders(e.target.checked)}
                    className="size-4 rounded border-white/20 bg-[#0b111b] accent-emerald-400"
                  />
                  <span>Accept pending orders (mark as Printed) &amp; send cashback</span>
                </label>
              )}
            </div>

            {/* 2. Shared Combined Stamp Header Info */}
            <div className="space-y-3 rounded-xl border border-white/[0.07] bg-[#0b111b]/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Combined Stamp Details
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-slate-300">Customer Name</span>
                  <input
                    type="text"
                    maxLength={120}
                    value={combinedCustomerName}
                    onChange={(e) => setCombinedCustomerName(e.target.value)}
                    className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-sm text-white outline-none focus:border-teal-300/50"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-slate-300">Phone Number</span>
                  <input
                    type="text"
                    maxLength={40}
                    value={combinedCustomerPhone}
                    onChange={(e) => setCombinedCustomerPhone(e.target.value)}
                    className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm text-white outline-none focus:border-teal-300/50"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-slate-300">Delivery Place (Apply to All)</span>
                <select
                  value={combinedDeliveryOverride}
                  onChange={(e) => applyDeliveryToAll(e.target.value)}
                  className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-xs text-slate-100 outline-none focus:border-teal-300/50"
                >
                  <option value="">Keep each order&apos;s delivery place</option>
                  {combinedOptionList.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              {combinedDeliveryOverride && isCustomDeliveryOption(combinedDeliveryOverride) && (
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-amber-300">Custom Delivery Location *</span>
                  <input
                    required
                    type="text"
                    maxLength={200}
                    value={combinedCustomAddress}
                    onChange={(e) => {
                      const val = e.target.value
                      setCombinedCustomAddress(val)
                      setCombinedDrafts((prev) =>
                        prev.map((d) =>
                          d.status === 'CANCELLED' ? d : { ...d, deliveryAddress: val },
                        ),
                      )
                    }}
                    placeholder="e.g. Lalan Shah Hall Room 304"
                    className="h-9 rounded-lg border border-amber-500/40 bg-[#0b111b] px-3 text-xs text-white outline-none focus:border-amber-400"
                  />
                </label>
              )}
            </div>

            {/* 3. Per-Order Expandable Editor List */}
            <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#0b111b]/60 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Included Orders ({combinedDrafts.length})
                </p>
                <span className="text-[11px] text-slate-500">
                  Click Edit on any order to change pages, copies, or notes
                </span>
              </div>

              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                {evaluatedDrafts.map(({ draft }) => {
                  const alloc = allocationById.get(draft.id)
                  const isExpanded = expandedCombinedId === draft.id
                  const isCancelledRow = draft.status === 'CANCELLED'
                  const newRowTotal = alloc?.finalTotalPoisha ?? draft.oldTotalPoisha

                  return (
                    <div
                      key={draft.id}
                      className="rounded-lg border border-white/[0.08] bg-[#101722] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-teal-200">
                              {draft.token}
                            </span>
                            <span className="truncate text-[11px] text-slate-400">
                              {draft.paperSize} · {draft.printSide === 'DUPLEX' ? 'Duplex' : 'Single'}
                              {draft.slidesPerPage > 1 ? ` · ${draft.slidesPerPage}/pg` : ''} ·{' '}
                              {draft.totalPages}p × {draft.copies}
                            </span>
                          </div>
                          {draft.deliveryNotes && !isExpanded && (
                            <p className="mt-0.5 truncate text-[11px] italic text-slate-500">
                              Note: {draft.deliveryNotes}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <div className="text-right font-mono">
                            {newRowTotal !== draft.oldTotalPoisha ? (
                              <>
                                <span className="mr-1.5 text-[11px] text-slate-500 line-through">
                                  {formatBDT(draft.oldTotalPoisha / 100)}
                                </span>
                                <span className="font-semibold text-emerald-300">
                                  {formatBDT(newRowTotal / 100)}
                                </span>
                              </>
                            ) : (
                              <span className="font-semibold text-white">
                                {formatBDT(newRowTotal / 100)}
                              </span>
                            )}
                          </div>
                          {!isCancelledRow && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCombinedId(isExpanded ? null : draft.id)
                              }
                              className="inline-flex h-7 items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2 text-[11px] font-medium text-slate-300 hover:border-teal-300/40 hover:text-white"
                            >
                              <Pencil className="size-3" />
                              {isExpanded ? 'Done' : 'Edit'}
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && !isCancelledRow && (
                        <div className="mt-3 space-y-2.5 border-t border-white/[0.07] pt-3">
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                            <label className="flex flex-col gap-1 text-[11px]">
                              <span className="text-slate-400">Paper</span>
                              <select
                                value={draft.paperSize}
                                onChange={(e) =>
                                  updateDraft(draft.id, {
                                    paperSize: e.target.value === 'Legal' ? 'Legal' : 'A4',
                                  })
                                }
                                className="h-8 rounded border border-white/15 bg-[#0b111b] px-2 text-xs text-white"
                              >
                                <option value="A4">A4</option>
                                <option value="Legal">Legal</option>
                              </select>
                            </label>
                            <label className="flex flex-col gap-1 text-[11px]">
                              <span className="text-slate-400">Side</span>
                              <select
                                value={draft.printSide}
                                onChange={(e) =>
                                  updateDraft(draft.id, {
                                    printSide: e.target.value === 'DUPLEX' ? 'DUPLEX' : 'SINGLE',
                                  })
                                }
                                className="h-8 rounded border border-white/15 bg-[#0b111b] px-2 text-xs text-white"
                              >
                                <option value="SINGLE">Single</option>
                                <option value="DUPLEX">Duplex</option>
                              </select>
                            </label>
                            <label className="flex flex-col gap-1 text-[11px]">
                              <span className="text-slate-400">Slides/pg</span>
                              <select
                                value={draft.slidesPerPage}
                                onChange={(e) =>
                                  updateDraft(draft.id, {
                                    slidesPerPage: Number(e.target.value) as SlidesPerPage,
                                  })
                                }
                                className="h-8 rounded border border-white/15 bg-[#0b111b] px-2 text-xs text-white"
                              >
                                {SLIDES_PER_PAGE_OPTIONS.map((n) => (
                                  <option key={n} value={n}>
                                    {n === 1 ? '1' : `${n}/pg`}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="flex flex-col gap-1 text-[11px]">
                              <span className="text-slate-400">Pages</span>
                              <input
                                type="number"
                                min={1}
                                max={2000}
                                value={draft.totalPages}
                                onChange={(e) =>
                                  updateDraft(draft.id, { totalPages: e.target.value })
                                }
                                className="h-8 rounded border border-white/15 bg-[#0b111b] px-2 font-mono text-xs text-white"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-[11px]">
                              <span className="text-slate-400">Copies</span>
                              <input
                                type="number"
                                min={1}
                                max={MAX_COPIES}
                                value={draft.copies}
                                onChange={(e) =>
                                  updateDraft(draft.id, { copies: e.target.value })
                                }
                                className="h-8 rounded border border-white/15 bg-[#0b111b] px-2 font-mono text-xs text-white"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr]">
                            <label className="flex flex-col gap-1 text-[11px]">
                              <span className="text-slate-400">Order % Off</span>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={draft.discountPercent}
                                onChange={(e) => {
                                  setCombinedPercentOff('')
                                  updateDraft(draft.id, {
                                    discountPercent: Math.min(
                                      100,
                                      Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                    ),
                                  })
                                }}
                                className="h-8 rounded border border-white/15 bg-[#0b111b] px-2 font-mono text-xs text-white"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-[11px]">
                              <span className="text-slate-400">Printing / Stamp Note</span>
                              <input
                                type="text"
                                maxLength={500}
                                value={draft.deliveryNotes}
                                onChange={(e) =>
                                  updateDraft(draft.id, { deliveryNotes: e.target.value })
                                }
                                placeholder="Note shown under this order on combined stamp..."
                                className="h-8 rounded border border-white/15 bg-[#0b111b] px-2.5 text-xs text-white placeholder:text-slate-600"
                              />
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* 4. Live Combined Summary & Wallet Preview */}
            <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-[#0b111b] p-3.5 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <span>Combined Orders Subtotal</span>
                <span className="font-mono">{formatBDT(combinedPrintSubtotalPoisha / 100)}</span>
              </div>
              {combinedPercentDiscountPoisha > 0 && (
                <div className="flex items-center justify-between text-emerald-400">
                  <span>Percentage / Promo Discount</span>
                  <span className="font-mono">
                    - {formatBDT(combinedPercentDiscountPoisha / 100)}
                  </span>
                </div>
              )}
              {clampedCombinedFlatOffPoisha > 0 && (
                <div className="flex items-center justify-between text-emerald-300">
                  <span>{combinedOffLabel.trim() || 'Cashback / Bundle Off'}</span>
                  <span className="font-mono">
                    - {formatBDT(clampedCombinedFlatOffPoisha / 100)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-slate-400">
                <span>Combined Delivery / Service Fee</span>
                <span className="font-mono">
                  {combinedDeliveryFeePoisha > 0
                    ? `+ ${formatBDT(combinedDeliveryFeePoisha / 100)}`
                    : '৳0.00'}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-white/[0.07] pt-2 text-sm">
                <span className="text-slate-400">
                  Paid:{' '}
                  <span className="font-mono text-slate-300">
                    {formatBDT(oldCombinedTotalPoisha / 100)}
                  </span>
                </span>
                <span className="font-semibold text-white">
                  New Combined Stamp Total:{' '}
                  <span className="font-mono text-teal-200">
                    {formatBDT(newCombinedTotalPoisha / 100)}
                  </span>
                </span>
              </div>

              <div
                className={
                  combinedDeltaPoisha < 0
                    ? 'mt-1.5 flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 font-medium text-emerald-200'
                    : combinedDeltaPoisha > 0
                      ? 'mt-1.5 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 font-medium text-amber-200'
                      : 'mt-1.5 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-slate-400'
                }
              >
                {combinedDeltaPoisha < 0 ? (
                  <>
                    <ArrowDownRight className="size-4 shrink-0 text-emerald-300" />
                    <span>
                      {hasLinkedWallets ? (
                        <>
                          Will send <strong>+{formatBDT(Math.abs(combinedDeltaPoisha) / 100)}</strong>{' '}
                          cashback back to customer&apos;s wallet &amp; notify them, then open the updated
                          combined stamp.
                        </>
                      ) : (
                        <>
                          Manual/walk-in orders — combined stamp total will update to{' '}
                          <strong>{formatBDT(newCombinedTotalPoisha / 100)}</strong>.
                        </>
                      )}
                    </span>
                  </>
                ) : combinedDeltaPoisha > 0 ? (
                  <>
                    <ArrowUpRight className="size-4 shrink-0 text-amber-300" />
                    <span>
                      {hasLinkedWallets
                        ? `Will deduct ${formatBDT(combinedDeltaPoisha / 100)} from customer's wallet & update combined stamp.`
                        : `Combined stamp total will update to ${formatBDT(newCombinedTotalPoisha / 100)}.`}
                    </span>
                  </>
                ) : (
                  <span>No wallet balance change — updated details will be saved before download.</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleDownloadAsIs}
                disabled={isSaving}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/10 bg-[#151e2b] px-3.5 text-xs font-medium text-slate-200 hover:border-teal-300/35 hover:text-white disabled:opacity-50"
              >
                <ArrowDownToLine className="size-3.5" />
                Download As-Is
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 rounded-lg px-3 text-xs font-medium text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || !allDraftsValid}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-300 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-teal-200 disabled:opacity-50"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Saving…
                    </>
                  ) : combinedDeltaPoisha < 0 ? (
                    <>
                      <Gift className="size-3.5" />
                      Send Cashback &amp; Download Combined Stamp
                    </>
                  ) : (
                    <>
                      <ArrowDownToLine className="size-3.5" />
                      Save &amp; Download Combined Stamp
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    )
  }

  // ---- SINGLE-ORDER STAMP EDIT & CASHBACK MODE ----
  const order = singleOrder!
  const isCancelled = order.status === 'CANCELLED'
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

  const requestedFlatOffPoisha = Math.max(0, Math.round((Number(adminDiscountBdt) || 0) * 100))
  const clampedFlatOffPoisha = price
    ? Math.min(requestedFlatOffPoisha, price.grandTotalPoisha)
    : requestedFlatOffPoisha
  const oldTotalPoisha = order.totalPoisha
  const newTotalPoisha = price
    ? Math.max(0, price.grandTotalPoisha - clampedFlatOffPoisha)
    : oldTotalPoisha
  const deltaPoisha = newTotalPoisha - oldTotalPoisha

  const optionList = baseDeliveryOptions.includes(deliveryOption)
    ? baseDeliveryOptions
    : [deliveryOption, ...baseDeliveryOptions]

  async function handleSingleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isCancelled || !validPages || !validCopies || !price) return
    if (isCustomPlace && !deliveryAddress.trim()) {
      setError('Enter the custom delivery location / place name.')
      return
    }

    const stampTab = window.open('about:blank', '_blank')
    setIsSaving(true)
    setError(null)
    try {
      const response = await fetch('/api/admin/edit-order', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId: order.id,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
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
          acceptOrder: order.status === 'PENDING' && acceptOrder,
        }),
      })
      const result = (await response.json()) as {
        success?: boolean
        deltaPoisha?: number
        walletAdjusted?: boolean
        error?: string
      }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not save stamp changes.')
      }

      const stampUrl = buildStampUrl()
      if (stampTab) {
        stampTab.location.href = stampUrl
      } else {
        window.open(stampUrl, '_blank')
      }

      const appliedDelta = Number(result.deltaPoisha ?? 0)
      const deltaMsg =
        appliedDelta < 0
          ? result.walletAdjusted
            ? `Sent ${formatBDT(Math.abs(appliedDelta) / 100)} cashback back to ${customerName || order.customerName}'s wallet.`
            : `Applied ${formatBDT(Math.abs(appliedDelta) / 100)} off on stamp.`
          : appliedDelta > 0
            ? `Deducted ${formatBDT(appliedDelta / 100)} from wallet.`
            : 'Updated stamp details.'

      onCompleted(`${order.token} · ${deltaMsg}`)
      onClose()
    } catch (err) {
      stampTab?.close()
      setError(err instanceof Error ? err.message : 'Could not update stamp.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stamp-editor-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
        aria-hidden="true"
        onClick={onClose}
      />

      <div className="relative z-10 max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#101722] p-6 shadow-2xl shadow-black/40">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ArrowDownToLine className="size-4 text-teal-300" aria-hidden="true" />
              <h2 id="stamp-editor-title" className="text-lg font-semibold text-white">
                Stamp &amp; Cashback — {order.token}
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Edit stamp info or give the customer an off (cashback goes straight to their wallet), or download as-is.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stamp editor"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        {isCancelled ? (
          <div className="mt-5 space-y-4">
            <p className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5 text-xs text-rose-200">
              This order is cancelled and cannot be edited or refunded again, but you can still download its PDF stamp.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-lg px-4 text-sm font-medium text-slate-400 hover:text-white"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleDownloadAsIs}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-300 px-4 text-sm font-semibold text-slate-950 hover:bg-teal-200"
              >
                <ArrowDownToLine className="size-4" />
                Download PDF Stamp
              </button>
            </div>
          </div>
        ) : (
          <>
            {error && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSingleSubmit} className="mt-5 space-y-4">
              {/* 1. Give Off / Cashback Section */}
              <div className="space-y-3 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.06] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-emerald-200">
                    <Gift className="size-4" />
                    Give Off / Send Cashback to Customer
                  </span>
                  {price && price.deliveryFeePoisha > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAdminDiscountBdt(String(Number((price.deliveryFeePoisha / 100).toFixed(2))))
                        setAdminDiscountLabel('Delivery Fee Waived')
                      }}
                      className="rounded-md border border-emerald-300/40 bg-emerald-300/15 px-2 py-0.5 text-[11px] font-medium text-emerald-100 hover:bg-emerald-300/25"
                    >
                      Free Delivery (-{formatBDT(price.deliveryFee)})
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="flex flex-col gap-1 text-xs">
                      <span className="font-medium text-slate-200">Flat Off / Cashback (৳ BDT)</span>
                      <input
                        type="number"
                        min={0}
                        max={price ? Number((price.grandTotalPoisha / 100).toFixed(2)) : 10000}
                        step="0.5"
                        value={adminDiscountBdt}
                        onChange={(e) => setAdminDiscountBdt(e.target.value)}
                        className="h-9 rounded-lg border border-emerald-400/30 bg-[#0b111b] px-3 font-mono text-sm text-white outline-none focus:border-emerald-300"
                      />
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {FLAT_OFF_PRESETS.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setAdminDiscountBdt(String(amt))}
                          className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            Number(adminDiscountBdt) === amt
                              ? 'border-emerald-300/60 bg-emerald-300/20 text-emerald-100'
                              : 'border-white/10 bg-[#0b111b] text-slate-400 hover:text-white'
                          }`}
                        >
                          ৳{amt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex flex-col gap-1 text-xs">
                      <span className="font-medium text-slate-200">Percentage Off (%)</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={discountPercent}
                        onChange={(e) => setDiscountPercent(e.target.value)}
                        className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm text-white outline-none focus:border-teal-300/60"
                      />
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {PERCENT_OFF_PRESETS.map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setDiscountPercent(String(pct))}
                          className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            Number(discountPercent) === pct
                              ? 'border-teal-300/60 bg-teal-300/20 text-teal-100'
                              : 'border-white/10 bg-[#0b111b] text-slate-400 hover:text-white'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {clampedFlatOffPoisha > 0 && (
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-300">Label Shown on Stamp</span>
                    <input
                      type="text"
                      maxLength={60}
                      value={adminDiscountLabel}
                      onChange={(e) => setAdminDiscountLabel(e.target.value)}
                      placeholder="Cashback / Special Off"
                      className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-xs text-white outline-none focus:border-teal-300/60"
                    />
                  </label>
                )}

                {order.status === 'PENDING' && (
                  <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={acceptOrder}
                      onChange={(e) => setAcceptOrder(e.target.checked)}
                      className="size-4 rounded border-white/20 bg-[#0b111b] accent-emerald-400"
                    />
                    <span>Accept order (mark as Printed) &amp; apply changes</span>
                  </label>
                )}
              </div>

              {/* 2. Editable Stamp Details */}
              <div className="space-y-3 rounded-xl border border-white/[0.07] bg-[#0b111b]/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Stamp Details
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-300">Customer Name</span>
                    <input
                      type="text"
                      maxLength={120}
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-sm text-white outline-none focus:border-teal-300/50"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-300">Phone Number</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm text-white outline-none focus:border-teal-300/50"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-slate-300">Delivery Place</span>
                  <select
                    value={deliveryOption}
                    onChange={(e) => setDeliveryOption(e.target.value)}
                    className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-xs text-slate-100 outline-none focus:border-teal-300/50"
                  >
                    {optionList.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                {isCustomPlace && (
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-amber-300">Custom Delivery Location *</span>
                    <input
                      required
                      type="text"
                      maxLength={200}
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="e.g. Lalan Shah Hall Room 304"
                      className="h-9 rounded-lg border border-amber-500/40 bg-[#0b111b] px-3 text-xs text-white outline-none focus:border-amber-400"
                    />
                  </label>
                )}

                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-slate-300">Printing / Stamp Notes</span>
                  <input
                    type="text"
                    maxLength={500}
                    value={deliveryNotes}
                    onChange={(e) => setDeliveryNotes(e.target.value)}
                    placeholder="Optional note shown on stamp..."
                    className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 text-xs text-white placeholder:text-slate-600 outline-none focus:border-teal-300/50"
                  />
                </label>

                {/* Collapsible Order Specs */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowSpecs((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-200 hover:text-teal-100"
                  >
                    <SlidersHorizontal className="size-3.5" />
                    <span>
                      Print Specs ({paperSize} · {printSide === 'DUPLEX' ? 'Duplex' : 'Single'}
                      {slidesPerPage > 1 ? ` · ${slidesPerPage}/pg` : ''} · {totalPages}p × {copies})
                    </span>
                    {showSpecs ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                  </button>

                  {showSpecs && (
                    <div className="mt-3 space-y-3 border-t border-white/[0.07] pt-3">
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="text-slate-400">Paper size</span>
                          <select
                            value={paperSize}
                            onChange={(e) => setPaperSize(e.target.value === 'Legal' ? 'Legal' : 'A4')}
                            className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-2.5 text-xs text-white"
                          >
                            <option value="A4">A4</option>
                            <option value="Legal">Legal</option>
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="text-slate-400">Print side</span>
                          <select
                            value={printSide}
                            onChange={(e) => setPrintSide(e.target.value === 'DUPLEX' ? 'DUPLEX' : 'SINGLE')}
                            className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-2.5 text-xs text-white"
                          >
                            <option value="SINGLE">Single</option>
                            <option value="DUPLEX">Duplex</option>
                          </select>
                        </label>
                      </div>
                      <div className="grid grid-cols-3 gap-2.5">
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="text-slate-400">Slides / pg</span>
                          <select
                            value={slidesPerPage}
                            onChange={(e) => setSlidesPerPage(Number(e.target.value) as SlidesPerPage)}
                            className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-2 text-xs text-white"
                          >
                            {SLIDES_PER_PAGE_OPTIONS.map((n) => (
                              <option key={n} value={n}>
                                {n === 1 ? '1 (Normal)' : `${n}/pg`}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="text-slate-400">Pages</span>
                          <input
                            required
                            type="number"
                            min={1}
                            max={2000}
                            value={totalPages}
                            onChange={(e) => setTotalPages(e.target.value)}
                            className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-2.5 font-mono text-xs text-white"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="text-slate-400">Copies</span>
                          <input
                            required
                            type="number"
                            min={1}
                            max={MAX_COPIES}
                            value={copies}
                            onChange={(e) => setCopies(e.target.value)}
                            className="h-9 rounded-lg border border-white/[0.12] bg-[#0b111b] px-2.5 font-mono text-xs text-white"
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Live Stamp & Wallet Cashback Preview */}
              <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-[#0b111b] p-3.5 text-xs">
                <div className="flex items-center justify-between text-slate-400">
                  <span>Order Subtotal</span>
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
                  <span>Delivery / Service Fee</span>
                  <span className="font-mono">
                    {price && price.deliveryFeePoisha > 0 ? `+ ${formatBDT(price.deliveryFee)}` : '৳0.00'}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-white/[0.07] pt-2 text-sm">
                  <span className="text-slate-400">
                    Paid: <span className="font-mono text-slate-300">{formatBDT(oldTotalPoisha / 100)}</span>
                  </span>
                  <span className="font-semibold text-white">
                    New Stamp Total:{' '}
                    <span className="font-mono text-teal-200">{formatBDT(newTotalPoisha / 100)}</span>
                  </span>
                </div>

                {price && (
                  <div
                    className={
                      deltaPoisha < 0
                        ? 'mt-1.5 flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 font-medium text-emerald-200'
                        : deltaPoisha > 0
                          ? 'mt-1.5 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 font-medium text-amber-200'
                          : 'mt-1.5 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-slate-400'
                    }
                  >
                    {deltaPoisha < 0 ? (
                      <>
                        <ArrowDownRight className="size-4 shrink-0 text-emerald-300" />
                        <span>
                          {order.userId ? (
                            <>
                              Will send <strong>+{formatBDT(Math.abs(deltaPoisha) / 100)}</strong> cashback
                              to <strong>{customerName || order.customerName}&apos;s</strong> wallet &amp;
                              notify them.
                            </>
                          ) : (
                            <>
                              Walk-in order (no linked wallet) — stamp total will update to{' '}
                              <strong>{formatBDT(newTotalPoisha / 100)}</strong>.
                            </>
                          )}
                        </span>
                      </>
                    ) : deltaPoisha > 0 ? (
                      <>
                        <ArrowUpRight className="size-4 shrink-0 text-amber-300" />
                        <span>
                          {order.userId ? (
                            <>
                              Will deduct <strong>{formatBDT(deltaPoisha / 100)}</strong> from{' '}
                              {customerName || order.customerName}&apos;s wallet.
                            </>
                          ) : (
                            <>Walk-in order — stamp total will update to {formatBDT(newTotalPoisha / 100)}.</>
                          )}
                        </span>
                      </>
                    ) : (
                      <span>No wallet change — updated stamp info will be saved before download.</span>
                    )}
                  </div>
                )}
              </div>

              {/* 4. Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadAsIs}
                  disabled={isSaving}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/10 bg-[#151e2b] px-3.5 text-xs font-medium text-slate-200 transition-colors hover:border-teal-300/35 hover:text-white disabled:opacity-50"
                >
                  <ArrowDownToLine className="size-3.5" />
                  Download As-Is
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-10 rounded-lg px-3 text-xs font-medium text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving || !validPages || !validCopies}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-300 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-teal-200 disabled:opacity-50"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Saving…
                      </>
                    ) : deltaPoisha < 0 ? (
                      <>
                        <Gift className="size-3.5" />
                        Send Cashback &amp; Download Stamp
                      </>
                    ) : (
                      <>
                        <ArrowDownToLine className="size-3.5" />
                        Save &amp; Download Stamp
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
