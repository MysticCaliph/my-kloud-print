'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  Check,
  FileText,
  LayoutGrid,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  UserRound,
} from 'lucide-react'
import { formatBDT, normalizeSlidesPerPage, type PaperSize, type SlidesPerPage } from '@/lib/print'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

type OrderStatus = 'PENDING' | 'PRINTED' | 'DISPATCHED' | 'DELIVERED' | 'CANCELLED'
type StatusFilter = 'PENDING' | 'PRINTED' | 'ALL'

interface SheetOrder {
  id: string
  token: string
  customerName: string
  phone: string
  pages: number
  paperSize: PaperSize
  printSide: 'SINGLE' | 'DUPLEX'
  slidesPerPage: SlidesPerPage
  copies: number
  total: number
  status: OrderStatus
  placedAt: string
}

const LAST_SLOT_STORAGE_KEY = 'printkloud:eco-sheet-last-slot:v1'

interface StoredSlotMemory {
  perPage: 4 | 6
  lastSlot: number
  savedAt: string
}

function normalizeStatus(value: string): OrderStatus {
  const status = value.toUpperCase()
  if (
    status === 'PRINTED' ||
    status === 'DISPATCHED' ||
    status === 'DELIVERED' ||
    status === 'CANCELLED'
  ) {
    return status
  }
  return 'PENDING'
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
    window.localStorage.setItem(
      LAST_SLOT_STORAGE_KEY,
      JSON.stringify({ perPage, lastSlot, savedAt: new Date().toISOString() }),
    )
  } catch {
    // Ignore storage errors
  }
}

function buildSequentialSlots(startSlot: number, count: number, perPage: 4 | 6): number[] {
  const result: number[] = []
  for (let s = startSlot; s <= perPage && result.length < count; s++) {
    result.push(s)
  }
  return result
}

function EcoStampSheetsContent() {
  const searchParams = useSearchParams()
  const initialIdsParam = searchParams.get('ids') || ''

  const [orders, setOrders] = useState<SheetOrder[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL')

  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([])
  const [didApplyQueryIds, setDidApplyQueryIds] = useState(false)

  const [perPage, setPerPage] = useState<4 | 6>(6)
  const [combineIntoOneSlot, setCombineIntoOneSlot] = useState(false)
  const [selectedSlots, setSelectedSlots] = useState<number[]>([])
  const [lastMemory, setLastMemory] = useState<StoredSlotMemory | null>(null)

  const fetchOrders = useCallback(async () => {
    setIsLoading(true)
    try {
      const supabase = createSupabaseBrowserClient()
      const [{ data: jobsData, error: jobsError }, { data: profilesData }] = await Promise.all([
        supabase
          .from('print_jobs')
          .select(
            'id, token, user_id, customer_name, customer_phone, total_pages, paper_size, print_side, slides_per_page, copies, total_cost_poisha, status, created_at',
          )
          .order('created_at', { ascending: false })
          .limit(120),
        supabase.from('profiles').select('id, full_name'),
      ])

      if (jobsError) {
        setLoadError(jobsError.message)
        return
      }

      const nameMap = new Map<string, string>()
      for (const p of profilesData ?? []) {
        if (p.id && typeof p.full_name === 'string' && p.full_name.trim()) {
          nameMap.set(p.id, p.full_name.trim())
        }
      }

      setOrders(
        (jobsData ?? []).map((job) => ({
          id: job.id,
          token: job.token,
          customerName:
            (typeof job.customer_name === 'string' && job.customer_name.trim()) ||
            (job.user_id ? nameMap.get(job.user_id) : undefined) ||
            'Guest / Walk-in',
          phone: job.customer_phone ?? '',
          pages: job.total_pages,
          paperSize: job.paper_size === 'LEGAL' ? 'Legal' : 'A4',
          printSide: job.print_side?.toUpperCase() === 'DUPLEX' ? 'DUPLEX' : 'SINGLE',
          slidesPerPage: normalizeSlidesPerPage(job.slides_per_page),
          copies: job.copies,
          total: Number(job.total_cost_poisha ?? 0) / 100,
          status: normalizeStatus(job.status),
          placedAt: job.created_at,
        })),
      )
      setLoadError(null)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load orders.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchOrders()
    setLastMemory(readLastSlotMemory())
  }, [fetchOrders])

  // Pre-select IDs if navigated via /admin/stamp-sheets?ids=...
  useEffect(() => {
    if (didApplyQueryIds || orders.length === 0 || !initialIdsParam) return
    const validIds = new Set(orders.map((o) => o.id))
    const parsed = Array.from(
      new Set(
        initialIdsParam
          .split(',')
          .map((s) => s.trim())
          .filter((id) => validIds.has(id)),
      ),
    )
    if (parsed.length > 0) {
      setSelectedOrderIds(parsed)
    }
    setDidApplyQueryIds(true)
  }, [didApplyQueryIds, initialIdsParam, orders])

  const selectedOrders = useMemo(() => {
    const byId = new Map(orders.map((o) => [o.id, o]))
    return selectedOrderIds
      .map((id) => byId.get(id))
      .filter((o): o is SheetOrder => Boolean(o))
  }, [orders, selectedOrderIds])

  const effectiveStampCount =
    combineIntoOneSlot && selectedOrders.length > 1 ? 1 : selectedOrders.length
  const maxSlotsOnPage1 = Math.min(effectiveStampCount, perPage)

  // Keep selectedSlots cleanly synchronized when selected orders count or mode changes
  useEffect(() => {
    if (effectiveStampCount === 0) {
      setSelectedSlots([])
      return
    }
    setSelectedSlots((prev) => {
      const validPrev = prev.filter((s) => s >= 1 && s <= perPage)
      if (validPrev.length === maxSlotsOnPage1) return validPrev
      if (validPrev.length > maxSlotsOnPage1) {
        return validPrev.slice(0, maxSlotsOnPage1)
      }
      const next = [...validPrev]
      const startFrom = next.length > 0 ? Math.max(...next) + 1 : 1
      for (let s = startFrom; s <= perPage && next.length < maxSlotsOnPage1; s++) {
        if (!next.includes(s)) next.push(s)
      }
      for (let s = 1; s <= perPage && next.length < maxSlotsOnPage1; s++) {
        if (!next.includes(s)) next.push(s)
      }
      return next.sort((a, b) => a - b)
    })
  }, [effectiveStampCount, maxSlotsOnPage1, perPage])

  const visibleOrders = useMemo(() => {
    const q = query.trim().toLowerCase()
    return orders.filter((order) => {
      if (order.status === 'CANCELLED') return false
      const matchesStatus = statusFilter === 'ALL' || order.status === statusFilter
      const matchesQuery =
        !q ||
        order.token.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.phone.toLowerCase().includes(q)
      return matchesStatus && matchesQuery
    })
  }, [orders, query, statusFilter])

  const selectedIdSet = useMemo(() => new Set(selectedOrderIds), [selectedOrderIds])

  const orderBySlot = useMemo(() => {
    const map = new Map<number, { token: string; customerName: string; total: number }>()
    if (selectedOrders.length === 0) return map
    if (combineIntoOneSlot && selectedOrders.length > 1) {
      const slotNum = selectedSlots[0]
      if (slotNum) {
        map.set(slotNum, {
          token: `COMBINED (${selectedOrders.length} orders)`,
          customerName: selectedOrders[0].customerName,
          total: selectedOrders.reduce((s, o) => s + o.total, 0),
        })
      }
    } else {
      selectedSlots.forEach((slotNum, idx) => {
        const order = selectedOrders[idx]
        if (order) {
          map.set(slotNum, {
            token: order.token,
            customerName: order.customerName,
            total: order.total,
          })
        }
      })
    }
    return map
  }, [combineIntoOneSlot, selectedOrders, selectedSlots])

  const overflowCount = Math.max(0, effectiveStampCount - selectedSlots.length)
  const nextContinueSlot =
    lastMemory && lastMemory.perPage === perPage && lastMemory.lastSlot < perPage
      ? lastMemory.lastSlot + 1
      : null
  const slotNumbers = Array.from({ length: perPage }, (_, idx) => idx + 1)

  function toggleOrder(id: string) {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  function handleSelectPending() {
    const pendingIds = orders.filter((o) => o.status === 'PENDING').map((o) => o.id)
    setSelectedOrderIds(pendingIds)
  }

  function handleChangePerPage(nextPerPage: 4 | 6) {
    setPerPage(nextPerPage)
    const count = combineIntoOneSlot && selectedOrders.length > 1 ? 1 : selectedOrders.length
    setSelectedSlots(buildSequentialSlots(1, Math.min(count, nextPerPage), nextPerPage))
  }

  function handleToggleCombine(nextCombined: boolean) {
    setCombineIntoOneSlot(nextCombined)
    const startSlot = selectedSlots[0] ?? 1
    const count = nextCombined && selectedOrders.length > 1 ? 1 : selectedOrders.length
    setSelectedSlots(buildSequentialSlots(startSlot, Math.min(count, perPage), perPage))
  }

  function handleApplyStartSlot(startSlot: number) {
    if (effectiveStampCount === 0) return
    setSelectedSlots(buildSequentialSlots(startSlot, Math.min(effectiveStampCount, perPage), perPage))
  }

  function handleToggleSlot(slotNum: number) {
    if (effectiveStampCount === 0) return
    if (combineIntoOneSlot && selectedOrders.length > 1) {
      setSelectedSlots([slotNum])
      return
    }
    setSelectedSlots((prev) => {
      if (prev.includes(slotNum)) return prev.filter((s) => s !== slotNum)
      if (prev.length < maxSlotsOnPage1) return [...prev, slotNum].sort((a, b) => a - b)
      if (maxSlotsOnPage1 === 1) return [slotNum]
      return [...prev.slice(1), slotNum].sort((a, b) => a - b)
    })
  }

  function handlePrintEcoSheet() {
    if (selectedOrders.length === 0 || selectedSlots.length === 0) return
    const highestUsedOnLastPage =
      overflowCount > 0
        ? ((overflowCount - 1) % perPage) + 1
        : Math.max(...selectedSlots)
    saveLastSlotMemory(perPage, highestUsedOnLastPage)
    setLastMemory(readLastSlotMemory())

    const idsParam = encodeURIComponent(selectedOrders.map((o) => o.id).join(','))
    const slotsParam = encodeURIComponent(selectedSlots.join(','))
    const combineQuery = combineIntoOneSlot && selectedOrders.length > 1 ? '&combine=1' : ''
    window.open(
      `/api/print/stamp?ids=${idsParam}&mode=sheet&perPage=${perPage}&slots=${slotsParam}${combineQuery}&t=${Date.now()}`,
      '_blank',
    )
  }

  const pendingCount = orders.filter((o) => o.status === 'PENDING').length

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-6 flex flex-col gap-4 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-200">
            <LayoutGrid className="size-3" />
            Paper &amp; Ink Saver
          </span>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">
            Eco A4 Stamp Sheets (4 / 6 Slots)
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Pack 4 or 6 ink-saving stamps onto one A4 sheet, place combined stamps in a single slot, and reuse partially printed pages.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchOrders()}
          disabled={isLoading}
          className="inline-flex h-10 items-center gap-2 self-start rounded-lg border border-white/10 bg-[#101722] px-3.5 text-xs font-medium text-slate-200 hover:bg-white/[0.06] sm:self-auto"
        >
          <RefreshCw className={cn('size-3.5', isLoading && 'animate-spin')} />
          Refresh orders
        </button>
      </header>

      {loadError && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {loadError}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_430px]">
        {/* Left Column: Order Picker */}
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101722]">
          <div className="space-y-3 border-b border-white/[0.07] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-white">1. Select Orders to Stamp</h2>
                <span className="rounded-full bg-white/[0.07] px-2 py-0.5 font-mono text-[11px] text-teal-200">
                  {selectedOrders.length} selected
                </span>
              </div>
              <div className="flex items-center gap-2">
                {pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={handleSelectPending}
                    className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-400/20"
                  >
                    Select Pending ({pendingCount})
                  </button>
                )}
                {selectedOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedOrderIds([])}
                    className="rounded-lg border border-white/10 bg-[#0b111b] px-2.5 py-1.5 text-xs text-slate-400 hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search token, customer, or phone..."
                  className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#0b111b] pl-9 pr-3 text-xs text-white placeholder:text-slate-600 outline-none focus:border-teal-300/50"
                />
              </div>
              <div className="inline-flex rounded-lg border border-white/[0.07] bg-[#0b111b] p-0.5">
                {(['ALL', 'PENDING', 'PRINTED'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={cn(
                      'rounded-md px-2.5 py-1.5 text-[10px] font-semibold tracking-wider transition-colors',
                      statusFilter === st
                        ? 'bg-teal-300/15 text-teal-200'
                        : 'text-slate-500 hover:text-slate-200',
                    )}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="max-h-[620px] divide-y divide-white/[0.05] overflow-y-auto">
            {isLoading ? (
              <p className="px-5 py-14 text-center text-sm text-slate-400">Loading print jobs…</p>
            ) : visibleOrders.length === 0 ? (
              <p className="px-5 py-14 text-center text-sm text-slate-400">
                No matching orders found.
              </p>
            ) : (
              visibleOrders.map((order) => {
                const checked = selectedIdSet.has(order.id)
                return (
                  <label
                    key={order.id}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/[0.025] sm:px-5',
                      checked && 'bg-emerald-400/[0.05]',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOrder(order.id)}
                        className="size-4 shrink-0 cursor-pointer rounded border-white/20 bg-[#0b111b] accent-emerald-400"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-teal-200">
                            {order.token}
                          </span>
                          <span
                            className={cn(
                              'rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider',
                              order.status === 'PENDING'
                                ? 'border-amber-400/25 bg-amber-400/10 text-amber-300'
                                : order.status === 'PRINTED'
                                  ? 'border-sky-400/25 bg-sky-400/10 text-sky-300'
                                  : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
                            )}
                          >
                            {order.status}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-300">
                          <span className="inline-flex items-center gap-1 font-medium text-white">
                            <UserRound className="size-3 text-slate-500" />
                            {order.customerName}
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <FileText className="size-3 text-slate-500" />
                            {order.paperSize} · {order.printSide === 'DUPLEX' ? 'Duplex' : 'Single'}
                            {order.slidesPerPage > 1 ? ` · ${order.slidesPerPage}/pg` : ''} ·{' '}
                            {order.pages}p × {order.copies}
                          </span>
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold text-slate-100">
                      {formatBDT(order.total)}
                    </span>
                  </label>
                )
              })
            )}
          </div>
        </section>

        {/* Right Column: Sticky Visual A4 Slot Picker */}
        <section className="h-fit space-y-4 rounded-2xl border border-white/[0.08] bg-[#101722] p-5 xl:sticky xl:top-[84px]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">2. Choose A4 Layout &amp; Slots</h2>
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#0b111b] p-0.5">
              {([6, 4] as const).map((layout) => (
                <button
                  key={layout}
                  type="button"
                  onClick={() => handleChangePerPage(layout)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                    perPage === layout
                      ? 'bg-emerald-400/20 text-emerald-200'
                      : 'text-slate-400 hover:text-white',
                  )}
                >
                  {layout}/A4
                </button>
              ))}
            </div>
          </div>

          {selectedOrders.length > 1 && (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/[0.08] bg-[#0b111b] p-1.5">
              <button
                type="button"
                onClick={() => handleToggleCombine(false)}
                className={cn(
                  'rounded-lg border px-2.5 py-2 text-left transition-colors',
                  !combineIntoOneSlot
                    ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-100'
                    : 'border-transparent text-slate-400 hover:text-white',
                )}
              >
                <p className="text-xs font-semibold">Separate ({selectedOrders.length} slots)</p>
                <p className="mt-0.5 text-[10px] opacity-80">1 stamp per order</p>
              </button>
              <button
                type="button"
                onClick={() => handleToggleCombine(true)}
                className={cn(
                  'rounded-lg border px-2.5 py-2 text-left transition-colors',
                  combineIntoOneSlot
                    ? 'border-teal-300/45 bg-teal-300/15 text-teal-100'
                    : 'border-transparent text-slate-400 hover:text-white',
                )}
              >
                <p className="text-xs font-semibold">Combined (1 slot)</p>
                <p className="mt-0.5 text-[10px] opacity-80">Merge all in 1 slot</p>
              </button>
            </div>
          )}

          {/* Quick Slot Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            {nextContinueSlot !== null && (
              <button
                type="button"
                disabled={effectiveStampCount === 0}
                onClick={() => handleApplyStartSlot(nextContinueSlot)}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-400/45 bg-emerald-400/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-400/25 disabled:opacity-40"
              >
                <Sparkles className="size-3" />
                Continue from Slot {nextContinueSlot}
              </button>
            )}
            <button
              type="button"
              disabled={effectiveStampCount === 0}
              onClick={() => handleApplyStartSlot(1)}
              className="rounded-md border border-white/10 bg-[#0b111b] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-300/40 hover:text-white disabled:opacity-40"
            >
              Top (1–2)
            </button>
            {perPage === 6 ? (
              <>
                <button
                  type="button"
                  disabled={effectiveStampCount === 0}
                  onClick={() => handleApplyStartSlot(3)}
                  className="rounded-md border border-white/10 bg-[#0b111b] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-300/40 hover:text-white disabled:opacity-40"
                >
                  Middle (3–4)
                </button>
                <button
                  type="button"
                  disabled={effectiveStampCount === 0}
                  onClick={() => handleApplyStartSlot(5)}
                  className="rounded-md border border-white/10 bg-[#0b111b] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-300/40 hover:text-white disabled:opacity-40"
                >
                  Bottom (5–6)
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={effectiveStampCount === 0}
                onClick={() => handleApplyStartSlot(3)}
                className="rounded-md border border-white/10 bg-[#0b111b] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-teal-300/40 hover:text-white disabled:opacity-40"
              >
                Bottom (3–4)
              </button>
            )}
            <button
              type="button"
              disabled={effectiveStampCount === 0}
              onClick={() => setSelectedSlots(buildSequentialSlots(1, maxSlotsOnPage1, perPage))}
              className="ml-auto inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] text-slate-400 hover:text-white disabled:opacity-40"
            >
              <RotateCcw className="size-3" />
              Reset
            </button>
          </div>

          {/* Interactive Visual A4 Grid */}
          <div className="rounded-xl border border-white/[0.08] bg-[#0b111b] p-3.5">
            <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
              <span>A4 Page 1 (click any slot)</span>
              <span>Empty slots stay blank</span>
            </div>

            <div
              className={cn(
                'grid grid-cols-2 gap-2 rounded-lg border border-slate-700/80 bg-white/[0.025] p-2.5',
                perPage === 6 ? 'grid-rows-3' : 'grid-rows-2',
              )}
            >
              {slotNumbers.map((slotNum) => {
                const assigned = orderBySlot.get(slotNum)
                const isSelected = Boolean(assigned)
                return (
                  <button
                    key={slotNum}
                    type="button"
                    disabled={effectiveStampCount === 0}
                    onClick={() => handleToggleSlot(slotNum)}
                    className={cn(
                      'group relative flex flex-col justify-between rounded-lg border border-dashed p-2.5 text-left transition-all disabled:cursor-not-allowed disabled:opacity-50',
                      perPage === 6 ? 'min-h-[84px]' : 'min-h-[116px]',
                      isSelected
                        ? 'border-emerald-400/70 bg-emerald-400/15 text-white'
                        : 'border-white/15 bg-[#0b111b]/80 text-slate-500 hover:border-teal-300/45 hover:bg-white/[0.04] hover:text-slate-300',
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          'rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                          isSelected
                            ? 'bg-emerald-400/25 text-emerald-100'
                            : 'bg-white/[0.05] text-slate-400',
                        )}
                      >
                        Slot {slotNum}
                      </span>
                      {isSelected && <Check className="size-3.5 text-emerald-300" />}
                    </div>

                    {assigned ? (
                      <div className="mt-1.5 space-y-0.5">
                        <p className="truncate font-mono text-[11px] font-semibold text-teal-200">
                          {assigned.token}
                        </p>
                        <p className="truncate text-[11px] text-slate-200">
                          {assigned.customerName}
                        </p>
                        <p className="font-mono text-[10px] text-emerald-200/90">
                          {formatBDT(assigned.total)}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-auto text-[10px] italic text-slate-600">Blank (reusable)</p>
                    )}
                  </button>
                )
              })}
            </div>

            {overflowCount > 0 && (
              <p className="mt-2.5 rounded-lg border border-teal-400/25 bg-teal-400/10 px-3 py-2 text-[11px] text-teal-200">
                {selectedSlots.length} on Page 1; remaining <strong>{overflowCount}</strong> continue
                automatically on Page 2 from Slot 1.
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={selectedOrders.length === 0 || selectedSlots.length === 0}
            onClick={handlePrintEcoSheet}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-300 disabled:opacity-45"
          >
            <Printer className="size-4" />
            {selectedOrders.length === 0
              ? 'Select orders on the left first'
              : combineIntoOneSlot && selectedOrders.length > 1
                ? `Print Combined Stamp in Slot ${selectedSlots[0] ?? 1}`
                : `Generate Eco A4 PDF (${selectedOrders.length} ${
                    selectedOrders.length === 1 ? 'stamp' : 'stamps'
                  })`}
          </button>
        </section>
      </div>
    </main>
  )
}

export default function AdminStampSheetsPage() {
  return (
    <Suspense
      fallback={
        <div className="px-6 py-16 text-center text-sm text-slate-400">
          Loading Eco A4 Stamp Sheets…
        </div>
      }
    >
      <EcoStampSheetsContent />
    </Suspense>
  )
}
