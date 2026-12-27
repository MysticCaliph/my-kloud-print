'use client'

import { useEffect, useState } from 'react'
import { Check, LayoutGrid, Printer, RotateCcw, Sparkles, X } from 'lucide-react'
import { formatBDT } from '@/lib/print'

export interface EcoSheetOrderSummary {
  id: string
  token: string
  customerName: string
  total: number
}

const LAST_SLOT_STORAGE_KEY = 'printkloud:eco-sheet-last-slot:v1'

interface StoredSlotMemory {
  perPage: 4 | 6
  lastSlot: number
  savedAt: string
}

function readLastSlotMemory(): StoredSlotMemory | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LAST_SLOT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredSlotMemory>
    if (
      (parsed.perPage === 4 || parsed.perPage === 6) &&
      typeof parsed.lastSlot === 'number' &&
      parsed.lastSlot >= 1 &&
      parsed.lastSlot <= parsed.perPage
    ) {
      return {
        perPage: parsed.perPage,
        lastSlot: parsed.lastSlot,
        savedAt: String(parsed.savedAt ?? ''),
      }
    }
    return null
  } catch {
    return null
  }
}

function saveLastSlotMemory(perPage: 4 | 6, lastSlot: number) {
  if (typeof window === 'undefined') return
  try {
    const payload: StoredSlotMemory = {
      perPage,
      lastSlot,
      savedAt: new Date().toISOString(),
    }
    window.localStorage.setItem(LAST_SLOT_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore storage quota errors
  }
}

function buildSequentialSlots(startSlot: number, count: number, perPage: 4 | 6): number[] {
  const result: number[] = []
  for (let s = startSlot; s <= perPage && result.length < count; s++) {
    result.push(s)
  }
  return result
}

export function EcoSheetModal({
  orders,
  initialPerPage,
  onClose,
}: {
  orders: EcoSheetOrderSummary[]
  initialPerPage: 4 | 6
  onClose: () => void
}) {
  const isOpen = orders.length > 0
  const [perPage, setPerPage] = useState<4 | 6>(initialPerPage)
  const [combineIntoOneSlot, setCombineIntoOneSlot] = useState(false)
  const [selectedSlots, setSelectedSlots] = useState<number[]>([])
  const [lastMemory, setLastMemory] = useState<StoredSlotMemory | null>(null)

  useEffect(() => {
    if (!isOpen) return
    setPerPage(initialPerPage)
    setCombineIntoOneSlot(false)
    setSelectedSlots(buildSequentialSlots(1, Math.min(orders.length, initialPerPage), initialPerPage))
    setLastMemory(readLastSlotMemory())
  }, [isOpen, initialPerPage, orders.length])

  if (!isOpen) return null

  const effectiveStampCount = combineIntoOneSlot && orders.length > 1 ? 1 : orders.length
  const maxSlotsOnPage1 = Math.min(effectiveStampCount, perPage)
  const slotNumbers = Array.from({ length: perPage }, (_, idx) => idx + 1)

  const combinedTotal = orders.reduce((sum, o) => sum + o.total, 0)
  const primaryCustomerName = orders[0]?.customerName ?? 'Customer'

  // Map each chosen slot number to either an individual order or the single combined bundle
  const orderBySlot = new Map<number, EcoSheetOrderSummary>()
  if (combineIntoOneSlot && orders.length > 1) {
    const slotNum = selectedSlots[0]
    if (slotNum) {
      orderBySlot.set(slotNum, {
        id: 'combined',
        token: `COMBINED (${orders.length} orders)`,
        customerName: primaryCustomerName,
        total: combinedTotal,
      })
    }
  } else {
    selectedSlots.forEach((slotNum, idx) => {
      if (orders[idx]) {
        orderBySlot.set(slotNum, orders[idx])
      }
    })
  }

  const overflowCount = Math.max(0, effectiveStampCount - selectedSlots.length)
  const nextContinueSlot =
    lastMemory && lastMemory.perPage === perPage && lastMemory.lastSlot < perPage
      ? lastMemory.lastSlot + 1
      : null

  function handleChangePerPage(nextPerPage: 4 | 6) {
    setPerPage(nextPerPage)
    const count = combineIntoOneSlot && orders.length > 1 ? 1 : orders.length
    setSelectedSlots(buildSequentialSlots(1, Math.min(count, nextPerPage), nextPerPage))
  }

  function handleToggleCombineMode(nextCombined: boolean) {
    setCombineIntoOneSlot(nextCombined)
    const startSlot = selectedSlots[0] ?? 1
    const count = nextCombined && orders.length > 1 ? 1 : orders.length
    setSelectedSlots(buildSequentialSlots(startSlot, Math.min(count, perPage), perPage))
  }

  function handleApplyStartSlot(startSlot: number) {
    const next = buildSequentialSlots(startSlot, Math.min(effectiveStampCount, perPage), perPage)
    setSelectedSlots(next)
  }

  function handleToggleSlot(slotNum: number) {
    if (combineIntoOneSlot && orders.length > 1) {
      setSelectedSlots([slotNum])
      return
    }
    setSelectedSlots((prev) => {
      if (prev.includes(slotNum)) {
        return prev.filter((s) => s !== slotNum)
      }
      if (prev.length < maxSlotsOnPage1) {
        return [...prev, slotNum].sort((a, b) => a - b)
      }
      if (maxSlotsOnPage1 === 1) {
        return [slotNum]
      }
      return [...prev.slice(1), slotNum].sort((a, b) => a - b)
    })
  }

  function handlePrintSheet() {
    if (selectedSlots.length === 0) return
    const highestUsedOnLastPage =
      overflowCount > 0
        ? ((overflowCount - 1) % perPage) + 1
        : Math.max(...selectedSlots)
    saveLastSlotMemory(perPage, highestUsedOnLastPage)

    const idsParam = encodeURIComponent(orders.map((o) => o.id).join(','))
    const slotsParam = encodeURIComponent(selectedSlots.join(','))
    const combineQuery = combineIntoOneSlot && orders.length > 1 ? '&combine=1' : ''
    const url = `/api/print/stamp?ids=${idsParam}&mode=sheet&perPage=${perPage}&slots=${slotsParam}${combineQuery}&t=${Date.now()}`
    window.open(url, '_blank')
    onClose()
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="eco-sheet-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
        aria-hidden="true"
        onClick={onClose}
      />

      <div className="relative z-10 max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#101722] p-6 shadow-2xl shadow-black/40">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <LayoutGrid className="size-4 text-emerald-300" aria-hidden="true" />
              <h2 id="eco-sheet-modal-title" className="text-lg font-semibold text-white">
                Eco A4 Stamp Sheet — Choose Slots
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Pick exact positions on the A4 page to reuse half-printed sheets without wasting paper or ink.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Eco Sheet slot picker"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Layout Switcher (4/A4 vs 6/A4) */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#0b111b] p-1">
            {([6, 4] as const).map((layout) => (
              <button
                key={layout}
                type="button"
                onClick={() => handleChangePerPage(layout)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  perPage === layout
                    ? 'bg-emerald-400/20 text-emerald-200'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {layout} per A4 ({layout === 6 ? '2×3' : '2×2'})
              </button>
            ))}
          </div>

          <span className="text-xs text-slate-400">
            <strong className="font-mono text-white">{orders.length}</strong>{' '}
            {orders.length === 1 ? 'order' : 'orders'} selected
          </span>
        </div>

        {/* Separate vs Combined into 1 Slot toggle (when 2+ orders selected) */}
        {orders.length > 1 && (
          <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-white/[0.08] bg-[#0b111b] p-1.5">
            <button
              type="button"
              onClick={() => handleToggleCombineMode(false)}
              className={`rounded-lg px-3 py-2 text-left transition-colors ${
                !combineIntoOneSlot
                  ? 'border border-emerald-400/40 bg-emerald-400/15 text-emerald-100'
                  : 'border border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <p className="text-xs font-semibold">Separate ({orders.length} slots)</p>
              <p className="mt-0.5 text-[10px] opacity-80">1 stamp per order</p>
            </button>
            <button
              type="button"
              onClick={() => handleToggleCombineMode(true)}
              className={`rounded-lg px-3 py-2 text-left transition-colors ${
                combineIntoOneSlot
                  ? 'border border-teal-300/45 bg-teal-300/15 text-teal-100'
                  : 'border border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <p className="text-xs font-semibold">Combined Stamp (1 slot)</p>
              <p className="mt-0.5 text-[10px] opacity-80">
                All {orders.length} orders merged in 1 slot
              </p>
            </button>
          </div>
        )}

        {/* Smart 1-click Continue & Row Presets */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {nextContinueSlot !== null && (
            <button
              type="button"
              onClick={() => handleApplyStartSlot(nextContinueSlot)}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-400/45 bg-emerald-400/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-400/25"
            >
              <Sparkles className="size-3" />
              Continue from Slot {nextContinueSlot}
            </button>
          )}
          <button
            type="button"
            onClick={() => handleApplyStartSlot(1)}
            className="rounded-md border border-white/10 bg-[#0b111b] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-300/40 hover:text-white"
          >
            Top (1–2)
          </button>
          {perPage === 6 ? (
            <>
              <button
                type="button"
                onClick={() => handleApplyStartSlot(3)}
                className="rounded-md border border-white/10 bg-[#0b111b] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-300/40 hover:text-white"
              >
                Middle (3–4)
              </button>
              <button
                type="button"
                onClick={() => handleApplyStartSlot(5)}
                className="rounded-md border border-white/10 bg-[#0b111b] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-300/40 hover:text-white"
              >
                Bottom (5–6)
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleApplyStartSlot(3)}
              className="rounded-md border border-white/10 bg-[#0b111b] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-300/40 hover:text-white"
            >
              Bottom (3–4)
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              setSelectedSlots(buildSequentialSlots(1, maxSlotsOnPage1, perPage))
            }
            title="Reset to slots 1..N"
            className="ml-auto inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] text-slate-400 hover:text-white"
          >
            <RotateCcw className="size-3" />
            Reset
          </button>
        </div>

        {/* Visual Interactive A4 Page Preview */}
        <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#0b111b] p-4">
          <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
            <span>A4 Page 1 Preview (click any slot to place or clear)</span>
            <span>Unused slots stay 100% blank</span>
          </div>

          <div
            className={`mx-auto grid max-w-[360px] grid-cols-2 gap-2 rounded-lg border border-slate-700/80 bg-white/[0.03] p-2.5 ${
              perPage === 6 ? 'grid-rows-3' : 'grid-rows-2'
            }`}
          >
            {slotNumbers.map((slotNum) => {
              const assignedOrder = orderBySlot.get(slotNum)
              const isSelected = Boolean(assignedOrder)
              return (
                <button
                  key={slotNum}
                  type="button"
                  onClick={() => handleToggleSlot(slotNum)}
                  className={`group relative flex flex-col justify-between rounded-lg border border-dashed p-2.5 text-left transition-all ${
                    perPage === 6 ? 'min-h-[82px]' : 'min-h-[112px]'
                  } ${
                    isSelected
                      ? 'border-emerald-400/70 bg-emerald-400/15 text-white shadow-sm'
                      : 'border-white/15 bg-[#0b111b]/80 text-slate-500 hover:border-teal-300/45 hover:bg-white/[0.04] hover:text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        isSelected
                          ? 'bg-emerald-400/25 text-emerald-100'
                          : 'bg-white/[0.05] text-slate-400'
                      }`}
                    >
                      Slot {slotNum}
                    </span>
                    {isSelected && <Check className="size-3.5 text-emerald-300" />}
                  </div>

                  {assignedOrder ? (
                    <div className="mt-1.5 space-y-0.5">
                      <p className="truncate font-mono text-[11px] font-semibold text-teal-200">
                        {assignedOrder.token}
                      </p>
                      <p className="truncate text-[11px] text-slate-200">
                        {assignedOrder.customerName}
                      </p>
                      <p className="font-mono text-[10px] text-emerald-200/90">
                        {formatBDT(assignedOrder.total)}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-auto text-[10px] italic text-slate-600 group-hover:text-slate-400">
                      Blank (reusable)
                    </p>
                  )}
                </button>
              )
            })}
          </div>

          {overflowCount > 0 && (
            <p className="mt-3 rounded-lg border border-teal-400/25 bg-teal-400/10 px-3 py-2 text-[11px] text-teal-200">
              {selectedSlots.length} {selectedSlots.length === 1 ? 'order' : 'orders'} placed on Page 1
              (Slots {selectedSlots.join(', ')}). The remaining{' '}
              <strong>
                {overflowCount} {overflowCount === 1 ? 'order' : 'orders'}
              </strong>{' '}
              will automatically continue on Page 2 starting from Slot 1.
            </p>
          )}
          {selectedSlots.length === 0 && (
            <p className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200">
              Click at least 1 slot above to place your {orders.length === 1 ? 'stamp' : 'stamps'}.
            </p>
          )}
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            {selectedSlots.length > 0
              ? `Printing on Page 1 Slot${selectedSlots.length > 1 ? 's' : ''}: ${selectedSlots.join(', ')}`
              : 'No slots selected'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg px-3.5 text-xs font-medium text-slate-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedSlots.length === 0}
              onClick={handlePrintSheet}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-400 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-300 disabled:opacity-50"
            >
              <Printer className="size-3.5" />
              Generate Eco A4 PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
