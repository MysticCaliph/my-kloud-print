'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Fragment } from 'react'
import {
  ArrowDownToLine,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  FileText,
  MapPin,
  PackageCheck,
  Pencil,
  Phone,
  Plus,
  Printer,
  Search,
  Tag,
  Truck,
  UserRound,
} from 'lucide-react'
import { Navbar } from '@/components/Navbar'
import { EditOrderModal, type EditableAdminOrder } from '@/components/admin/edit-order-modal'
import { EcoSheetModal } from '@/components/admin/eco-sheet-modal'
import { ManualOrderModal } from '@/components/admin/manual-order-modal'
import { StampEditorModal, type StampTargetOrder } from '@/components/admin/stamp-editor-modal'
import { normalizeSlidesPerPage, type SlidesPerPage } from '@/lib/print'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

type OrderStatus = 'PENDING' | 'PRINTED' | 'DISPATCHED' | 'DELIVERED' | 'CANCELLED'
type PrintSide = 'SINGLE' | 'DUPLEX'
type UploadMethod = 'DIRECT' | 'WHATSAPP' | 'TELEGRAM' | 'LIBRARY'
type PaperSize = 'A4' | 'Legal'

interface PrintOrder {
  id: string
  userId: string | null
  token: string
  customerName: string
  phone: string
  deliveryOption: string | null
  deliveryAddress: string | null
  deliveryNotes: string | null
  pages: number
  paperSize: PaperSize
  printSide: PrintSide
  slidesPerPage: SlidesPerPage
  uploadMethod: UploadMethod
  copies: number
  total: number
  totalPoisha: number
  promoCode: string | null
  discountPercent: number
  adminDiscountPoisha: number
  adminDiscountLabel: string | null
  status: OrderStatus
  placedAt: string
}

const STATUSES: OrderStatus[] = ['PENDING', 'PRINTED', 'DISPATCHED', 'DELIVERED', 'CANCELLED']
const MASTER_STATUSES: OrderStatus[] = [
  'PENDING',
  'PRINTED',
  'DISPATCHED',
  'DELIVERED',
  'CANCELLED',
]
const FILTERS = ['ALL', ...STATUSES] as const
type StatusFilter = (typeof FILTERS)[number]

const STATUS_STYLE: Record<OrderStatus, string> = {
  PENDING: 'border-amber-400/20 bg-amber-400/10 text-amber-300',
  PRINTED: 'border-sky-400/20 bg-sky-400/10 text-sky-300',
  DISPATCHED: 'border-violet-400/20 bg-violet-400/10 text-violet-300',
  DELIVERED: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300',
  CANCELLED: 'border-rose-400/20 bg-rose-400/10 text-rose-300',
}

const DATE_TIME = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
})
const DATE_LABEL = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
})

function formatBDT(amount: number) {
  return `৳${amount.toFixed(2)}`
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

function formatPlacedAt(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : DATE_TIME.format(date)
}

function getLocalDateKey(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'unknown'
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  accent,
}: {
  label: string
  value: string
  hint: string
  icon: typeof Printer
  accent: string
}) {
  return (
    <article className="rounded-2xl border border-white/[0.07] bg-[#101722] p-5 shadow-[0_8px_30px_rgba(0,0,0,0.12)]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-slate-400">{label}</p>
          <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-50">{value}</p>
        </div>
        <span className={`flex size-11 items-center justify-center rounded-xl ${accent}`}>
          <Icon className="size-5" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-4 flex items-center gap-1.5 text-xs text-slate-500">
        <ArrowUpRight className="size-3.5 text-emerald-400" aria-hidden="true" />
        {hint}
      </div>
    </article>
  )
}

function StatusBadge({ status }: { status: OrderStatus }) {
  const Icon =
    status === 'PENDING'
      ? Clock3
      : status === 'PRINTED'
        ? Printer
        : status === 'DISPATCHED'
          ? Truck
          : status === 'DELIVERED'
            ? PackageCheck
            : Check

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold tracking-[0.08em] ${STATUS_STYLE[status]}`}
    >
      <Icon className="size-3" aria-hidden="true" />
      {status}
    </span>
  )
}

export default function AdminPage() {
  const [orders, setOrders] = useState<PrintOrder[]>([])
  const [totalRevenueBDT, setTotalRevenueBDT] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<StatusFilter>('ALL')
  const [isManualOrderOpen, setIsManualOrderOpen] = useState(false)
  const [editingOrder, setEditingOrder] = useState<EditableAdminOrder | null>(null)
  const [stampTargetOrders, setStampTargetOrders] = useState<StampTargetOrder[]>([])
  const [ecoSheetModalState, setEcoSheetModalState] = useState<{
    orders: PrintOrder[]
    perPage: 4 | 6
  } | null>(null)
  const [manualOrderNotice, setManualOrderNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null)
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([])

  const fetchPrintJobs = useCallback(async () => {
    try {
      const supabase = createSupabaseBrowserClient()
      const [ordersResult, revenueResult, profilesResult] = await Promise.all([
        supabase
          .from('print_jobs')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('print_jobs')
          .select('status, total_cost_poisha')
          .not('status', 'in', '("CANCELLED","cancelled","canceled","rejected")'),
        supabase
          .from('profiles')
          .select('id, full_name'),
      ])

      if (ordersResult.error || revenueResult.error) {
        if (ordersResult.error) {
          console.error('Admin Fetch Error Details:', ordersResult.error)
        }
        if (revenueResult.error) {
          console.error('Admin Revenue Fetch Error Details:', revenueResult.error)
        }
        setLoadError(
          ordersResult.error?.message ??
            revenueResult.error?.message ??
            'Could not load print jobs.',
        )
        return
      }

      const profileNameMap = new Map<string, string>()
      if (profilesResult.data) {
        for (const p of profilesResult.data) {
          if (p.id && typeof p.full_name === 'string' && p.full_name.trim()) {
            profileNameMap.set(p.id, p.full_name.trim())
          }
        }
      }

      setOrders(
        ordersResult.data.map((job) => {
          const customerName =
            (typeof job.customer_name === 'string' && job.customer_name.trim()) ||
            (job.user_id ? profileNameMap.get(job.user_id) : undefined) ||
            'Guest / Walk-in'

          return {
            id: job.id,
            userId: job.user_id ?? null,
            token: job.token,
            customerName,
            phone: job.customer_phone ?? '',
            deliveryOption: job.delivery_option,
            deliveryAddress: job.delivery_address ?? null,
            deliveryNotes: job.delivery_notes ?? null,
            pages: job.total_pages,
            paperSize: job.paper_size === 'LEGAL' ? 'Legal' : job.paper_size,
            printSide: (job.print_side?.toUpperCase() === 'DUPLEX' ? 'DUPLEX' : 'SINGLE') as PrintSide,
            slidesPerPage: normalizeSlidesPerPage(job.slides_per_page),
            uploadMethod: (job.upload_method?.toUpperCase() || 'DIRECT') as UploadMethod,
            copies: job.copies,
            total: Number(job.total_cost_poisha) / 100,
            totalPoisha: Number(job.total_cost_poisha ?? 0),
            promoCode: job.promo_code ?? null,
            discountPercent: Number(job.discount_percent ?? 0),
            adminDiscountPoisha: Number(job.admin_discount_poisha ?? 0),
            adminDiscountLabel: job.admin_discount_label ?? null,
            status: normalizeStatus(job.status),
            placedAt: job.created_at,
          }
        }),
      )
      setTotalRevenueBDT(
        revenueResult.data
          .filter(
            (job) =>
              !['cancelled', 'canceled', 'rejected'].includes(
                String(job.status).trim().toLowerCase(),
              ),
          )
          .reduce((total, job) => total + Number(job.total_cost_poisha) / 100, 0),
      )
      setLoadError(null)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load print jobs.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchPrintJobs()
    const refreshTimer = window.setInterval(() => void fetchPrintJobs(), 15000)
    return () => window.clearInterval(refreshTimer)
  }, [fetchPrintJobs])

  const metrics = useMemo(
    () => {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      return {
        orderCount: orders.filter((order) => new Date(order.placedAt) >= today).length,
        pendingCount: orders.filter((order) => order.status === 'PENDING').length,
        dispatchedCount: orders.filter((order) => order.status === 'DISPATCHED').length,
        revenue: totalRevenueBDT,
      }
    },
    [orders, totalRevenueBDT],
  )

  const visibleOrders = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return orders.filter((order) => {
      const matchesFilter = filter === 'ALL' || order.status === filter
      const matchesQuery =
        !normalizedQuery ||
        order.token.toLowerCase().includes(normalizedQuery) ||
        order.customerName.toLowerCase().includes(normalizedQuery) ||
        order.phone.toLowerCase().replace(/[\s-]/g, '').includes(normalizedQuery.replace(/[\s-]/g, ''))
      return matchesFilter && matchesQuery
    })
  }, [filter, orders, query])

  const ordersByDate = useMemo<Record<string, PrintOrder[]>>(() => {
    return visibleOrders.reduce<Record<string, PrintOrder[]>>((groups, order) => {
      const dateKey = getLocalDateKey(order.placedAt)
      const dateGroup = groups[dateKey] ?? []
      dateGroup.push(order)
      groups[dateKey] = dateGroup
      return groups
    }, {})
  }, [visibleOrders])

  const groupedDateKeys = useMemo(
    () =>
      Object.keys(ordersByDate).sort((a, b) => {
        if (a === 'unknown') return 1
        if (b === 'unknown') return -1
        return b.localeCompare(a)
      }),
    [ordersByDate],
  )

  // Drop selected IDs that no longer exist after a refresh
  useEffect(() => {
    const validIds = new Set(orders.map((order) => order.id))
    setSelectedOrderIds((prev) => {
      const next = prev.filter((id) => validIds.has(id))
      return next.length === prev.length ? prev : next
    })
  }, [orders])

  const selectedIdSet = useMemo(() => new Set(selectedOrderIds), [selectedOrderIds])

  const selectedOrders = useMemo(() => {
    const byId = new Map(orders.map((order) => [order.id, order]))
    return selectedOrderIds
      .map((id) => byId.get(id))
      .filter((order): order is PrintOrder => Boolean(order))
  }, [orders, selectedOrderIds])

  const selectedTotalBDT = useMemo(
    () => selectedOrders.reduce((sum, order) => sum + order.total, 0),
    [selectedOrders],
  )

  const allVisibleSelected =
    visibleOrders.length > 0 && visibleOrders.every((order) => selectedIdSet.has(order.id))

  function toggleOrderSelection(orderId: string) {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId],
    )
  }

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleOrders.map((order) => order.id))
      setSelectedOrderIds((prev) => prev.filter((id) => !visibleSet.has(id)))
    } else {
      setSelectedOrderIds((prev) => {
        const next = [...prev]
        const existing = new Set(prev)
        for (const order of visibleOrders) {
          if (!existing.has(order.id)) {
            next.push(order.id)
          }
        }
        return next
      })
    }
  }

  function toStampTargetOrder(order: PrintOrder): StampTargetOrder {
    return {
      id: order.id,
      userId: order.userId,
      token: order.token,
      customerName: order.customerName,
      phone: order.phone,
      deliveryOption: order.deliveryOption,
      deliveryAddress: order.deliveryAddress,
      deliveryNotes: order.deliveryNotes,
      pages: order.pages,
      paperSize: order.paperSize,
      printSide: order.printSide,
      slidesPerPage: order.slidesPerPage,
      copies: order.copies,
      promoCode: order.promoCode,
      discountPercent: order.discountPercent,
      adminDiscountPoisha: order.adminDiscountPoisha,
      adminDiscountLabel: order.adminDiscountLabel,
      total: order.total,
      totalPoisha: order.totalPoisha,
      status: order.status,
    }
  }

  function handleDownloadCombinedStamp() {
    if (selectedOrders.length === 0) return
    setStampTargetOrders(selectedOrders.map(toStampTargetOrder))
  }

  function handlePrintEcoStampSheet(perPage: 4 | 6) {
    if (selectedOrders.length === 0) return
    setEcoSheetModalState({ orders: selectedOrders, perPage })
  }

  function handleSelectPendingOrders() {
    const pendingIds = visibleOrders
      .filter((order) => order.status === 'PENDING')
      .map((order) => order.id)
    if (pendingIds.length === 0) return
    setSelectedOrderIds(pendingIds)
  }

  async function handleStatusUpdate(jobId: string, newStatus: string) {
    setUpdatingOrderId(jobId)
    setActionError(null)
    try {
      const supabase = createSupabaseBrowserClient()
      if (newStatus.toUpperCase() === 'CANCELLED') {
        const { error } = await supabase.rpc('cancel_and_refund_job', {
          p_job_id: jobId,
        })
        if (error) {
          alert('Failed to cancel order: ' + error.message)
          setActionError(error.message)
          return
        }
        alert('Order cancelled and wallet refunded successfully')
      } else {
        const { error } = await supabase
          .from('print_jobs')
          .update({ status: newStatus })
          .eq('id', jobId)
        if (error) {
          alert('Failed to update status: ' + error.message)
          setActionError(error.message)
          return
        }
      }
      await fetchPrintJobs()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update order status.')
    } finally {
      setUpdatingOrderId(null)
    }
  }

  return (
    <main className="min-h-screen bg-[#090d16] text-slate-100">
      <Navbar />
      <div className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
        <header className="mb-7 flex flex-col gap-4 border-b border-white/[0.07] pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-4">
            <div>
            <span className="rounded-md border border-white/10 px-1.5 py-0.5 text-[9px] font-semibold tracking-[0.13em] text-slate-500">
              OPERATOR
            </span>
            <h1 className="mt-2 text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Print shop dashboard
            </h1>
            </div>
            <Link
              href="/admin/credits"
              className="inline-flex h-10 items-center rounded-lg border border-teal-300/20 bg-teal-300/10 px-3.5 text-sm font-medium text-teal-100 transition-colors hover:bg-teal-300/15"
            >
              Manage User Credits
            </Link>
            <Link
              href="/admin/promo-codes"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-emerald-300/20 bg-emerald-300/10 px-3.5 text-sm font-medium text-emerald-100 transition-colors hover:bg-emerald-300/15"
            >
              <Tag className="size-4" aria-hidden="true" />
              Promo Codes
            </Link>
            <Link
              href="/admin/receiving-places"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-violet-300/20 bg-violet-300/10 px-3.5 text-sm font-medium text-violet-100 transition-colors hover:bg-violet-300/15"
            >
              <MapPin className="size-4" aria-hidden="true" />
              Receiving Places
            </Link>
            <Link
              href="/admin/lectures"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-cyan-300/20 bg-cyan-300/10 px-3.5 text-sm font-medium text-cyan-100 transition-colors hover:bg-cyan-300/15"
            >
              <BookOpen className="size-4" aria-hidden="true" />
              Class Lectures
            </Link>
            <button
              type="button"
              onClick={() => {
                setManualOrderNotice(null)
                setIsManualOrderOpen(true)
              }}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-sky-300/20 bg-sky-300/10 px-3.5 text-sm font-medium text-sky-100 transition-colors hover:bg-sky-300/15"
            >
              <Plus className="size-4" aria-hidden="true" />
              Manual print job
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
            <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#101722] px-3.5 py-2.5">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-40" />
                <span className="relative inline-flex size-2.5 rounded-full bg-emerald-400" />
              </span>
              <div>
                <p className="text-xs font-medium text-slate-200">Operator online</p>
                <p className="text-[10px] text-slate-500">KUET · Khulna</p>
              </div>
            </div>
          </div>
        </header>

        <section aria-label="Today's overview" className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Today's total orders"
            value={String(metrics.orderCount).padStart(2, '0')}
            hint="Orders received today"
            icon={FileText}
            accent="bg-sky-400/10 text-sky-300"
          />
          <MetricCard
            label="Pending queue"
            value={String(metrics.pendingCount).padStart(2, '0')}
            hint="Waiting to be printed"
            icon={Clock3}
            accent="bg-amber-400/10 text-amber-300"
          />
          <MetricCard
            label="Out for delivery"
            value={String(metrics.dispatchedCount).padStart(2, '0')}
            hint="Currently with a rider"
            icon={Truck}
            accent="bg-violet-400/10 text-violet-300"
          />
          <MetricCard
            label="Total revenue"
            value={formatBDT(metrics.revenue)}
            hint="Gross value of all print jobs"
            icon={CircleDollarSign}
            accent="bg-emerald-400/10 text-emerald-300"
          />
        </section>

        <section className="mt-8 overflow-hidden rounded-2xl border border-white/[0.07] bg-[#101722] shadow-[0_12px_45px_rgba(0,0,0,0.16)]">
          <div className="flex flex-col gap-5 border-b border-white/[0.07] p-5 sm:p-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold text-white">Print queue</h2>
                  <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-xs text-slate-400">
                    {visibleOrders.length}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-500">
                  Review jobs, prepare documents, and move each order through fulfillment.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                {visibleOrders.some((o) => o.status === 'PENDING') && (
                  <button
                    type="button"
                    onClick={handleSelectPendingOrders}
                    className="rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-3 py-2 text-xs font-medium text-emerald-200 transition-colors hover:border-emerald-400/45 hover:bg-emerald-400/15"
                  >
                    Select Pending ({visibleOrders.filter((o) => o.status === 'PENDING').length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void fetchPrintJobs()}
                  className="rounded-lg border border-white/[0.07] bg-[#0b111b] px-3 py-2 text-xs text-slate-400 transition-colors hover:text-slate-200"
                >
                  Refresh jobs
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full lg:max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search token, customer name, or phone..."
                  aria-label="Search token, customer name, or phone"
                  className="h-10 w-full rounded-lg border border-white/[0.09] bg-[#0b111b] pl-9 pr-3 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-teal-300/50 focus:ring-2 focus:ring-teal-300/10"
                />
              </div>
              <div className="flex gap-1 overflow-x-auto rounded-lg border border-white/[0.07] bg-[#0b111b] p-1">
                {FILTERS.map((status) => {
                  const selected = filter === status
                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setFilter(status)}
                      aria-pressed={selected}
                      className={`shrink-0 rounded-md px-3 py-2 text-[10px] font-semibold tracking-[0.08em] transition-colors ${
                        selected
                          ? 'bg-teal-300/10 text-teal-200 shadow-sm'
                          : 'text-slate-500 hover:bg-white/[0.04] hover:text-slate-200'
                      }`}
                    >
                      {status}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {(loadError || actionError) && (
            <p role="alert" className="border-b border-rose-400/20 bg-rose-400/[0.06] px-5 py-3 text-sm text-rose-300">
              {actionError ?? loadError}
            </p>
          )}
          {manualOrderNotice && (
            <p role="status" className="border-b border-emerald-400/20 bg-emerald-400/[0.06] px-5 py-3 text-sm text-emerald-300">
              {manualOrderNotice}
            </p>
          )}

          {selectedOrderIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-300/20 bg-teal-300/[0.06] px-5 py-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-teal-100">
                <span className="inline-flex items-center rounded-md border border-teal-300/30 bg-teal-300/15 px-2 py-0.5 font-semibold text-teal-200">
                  {selectedOrderIds.length} {selectedOrderIds.length === 1 ? 'order' : 'orders'} selected
                </span>
                <span className="text-slate-300">
                  Combined total:{' '}
                  <strong className="font-mono font-semibold text-white">
                    {formatBDT(selectedTotalBDT)}
                  </strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintEcoStampSheet(4)}
                  title="Print selected orders as 4 ink-saving stamps per A4 sheet with cut lines"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-400/15 px-3 text-xs font-semibold text-emerald-100 transition-colors hover:border-emerald-400/60 hover:bg-emerald-400/25"
                >
                  <Printer className="size-3.5" aria-hidden="true" />
                  Eco Sheet (4/A4)
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintEcoStampSheet(6)}
                  title="Print selected orders as 6 compact ink-saving stamps per A4 sheet with cut lines"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 text-xs font-semibold text-emerald-200 transition-colors hover:border-emerald-400/55 hover:bg-emerald-400/20"
                >
                  <Printer className="size-3.5" aria-hidden="true" />
                  Eco Sheet (6/A4)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCombinedStamp}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-teal-300/35 bg-teal-300/15 px-3.5 text-xs font-semibold text-teal-100 transition-colors hover:border-teal-300/60 hover:bg-teal-300/25"
                >
                  <ArrowDownToLine className="size-3.5" aria-hidden="true" />
                  {selectedOrderIds.length === 1
                    ? 'Edit / Download PDF Stamp'
                    : `Edit / Download Combined Stamp (${selectedOrderIds.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrderIds([])}
                  className="inline-flex h-9 items-center rounded-lg border border-white/[0.09] bg-[#0b111b] px-3 text-xs font-medium text-slate-400 transition-colors hover:border-white/20 hover:text-slate-200"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1160px] border-collapse text-left">
              <thead>
                <tr className="border-b border-white/[0.07] bg-white/[0.015]">
                  <th scope="col" className="w-11 py-3.5 pl-5 pr-2">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      disabled={visibleOrders.length === 0}
                      aria-label="Select all visible orders for combined stamp"
                      className="size-4 cursor-pointer rounded border-white/20 bg-[#0b111b] accent-teal-400"
                    />
                  </th>
                  {['ORDER TOKEN', 'CUSTOMER INFO', 'DOCUMENT SPECS', 'TOTAL PRICE', 'STATUS', 'ACTIONS'].map(
                    (heading) => (
                      <th
                        key={heading}
                        scope="col"
                        className="px-5 py-3.5 text-[10px] font-semibold tracking-[0.14em] text-slate-500"
                      >
                        {heading}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.055]">
                {isLoading && (
                  <tr>
                    <td colSpan={7} className="px-5 py-16 text-center text-sm text-slate-400">
                      Loading print jobs…
                    </td>
                  </tr>
                )}
                {groupedDateKeys.map((dateKey) => {
                  const groupOrders = ordersByDate[dateKey]
                  const groupDate =
                    dateKey === 'unknown' ? null : new Date(`${dateKey}T12:00:00`)
                  const isToday =
                    groupDate?.toLocaleDateString() === new Date().toLocaleDateString()
                  const dateLabel = groupDate
                    ? isToday
                      ? `Today - ${DATE_LABEL.format(groupDate)}`
                      : DATE_LABEL.format(groupDate)
                    : 'Date unavailable'

                  return (
                    <Fragment key={`group-${dateKey}`}>
                      <tr
                        key={`date-${dateKey}`}
                        className="sticky top-[68px] z-20 bg-[#151e2b]"
                      >
                        <th
                          colSpan={7}
                          scope="rowgroup"
                          className="border-y border-white/[0.08] px-5 pt-3 pb-5 text-left text-xs font-semibold text-slate-200 shadow-sm"
                        >
                          <span aria-hidden="true">📅 </span>
                          {dateLabel} ({groupOrders.length} {groupOrders.length === 1 ? 'order' : 'orders'})
                        </th>
                      </tr>
                      {groupOrders.map((order) => {
                  const isSelected = selectedIdSet.has(order.id)
                  const statusActions =
                    order.status === 'PENDING'
                      ? [
                          { value: 'PRINTED', label: 'Mark Printed' },
                          { value: 'CANCELLED', label: 'Cancel Order' },
                        ]
                      : order.status === 'PRINTED'
                        ? [{ value: 'DISPATCHED', label: 'Out for Delivery' }]
                        : order.status === 'DISPATCHED'
                          ? [{ value: 'DELIVERED', label: 'Mark Delivered' }]
                          : []
                  return (
                    <tr
                      key={order.token}
                      className={cn(
                        'transition-colors hover:bg-white/[0.018]',
                        isSelected && 'bg-teal-300/[0.04]',
                      )}
                    >
                      <td className="w-11 py-4 pl-5 pr-2 align-middle">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleOrderSelection(order.id)}
                          aria-label={`Select order ${order.token}`}
                          className="size-4 cursor-pointer rounded border-white/20 bg-[#0b111b] accent-teal-400"
                        />
                      </td>
                      <td className="px-5 py-4 align-middle">
                        <span className="inline-flex rounded-md border border-white/[0.09] bg-[#0b111b] px-2.5 py-1.5 font-mono text-xs font-medium tracking-wide text-teal-200">
                          {order.token}
                        </span>
                        <span
                          className={cn(
                            'ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide',
                            order.uploadMethod === 'WHATSAPP'
                              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : order.uploadMethod === 'TELEGRAM'
                                ? 'border border-sky-500/30 bg-sky-500/10 text-sky-300'
                                : order.uploadMethod === 'LIBRARY'
                                  ? 'border border-cyan-400/30 bg-cyan-400/10 text-cyan-200'
                                  : 'border border-teal-500/30 bg-teal-500/10 text-teal-300',
                          )}
                        >
                          {order.uploadMethod}
                        </span>
                        <p className="mt-1.5 text-[11px] text-slate-600">{formatPlacedAt(order.placedAt)}</p>
                      </td>
                      <td className="max-w-[250px] px-5 py-4 align-middle">
                        <div className="flex items-center gap-2 text-xs font-semibold text-white">
                          <UserRound className="size-3.5 shrink-0 text-teal-400" aria-hidden="true" />
                          <span className="truncate">{order.customerName}</span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 text-xs font-medium text-slate-200">
                          <Phone className="size-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                          {order.phone || 'N/A'}
                        </div>
                        <p className="mt-1.5 text-xs leading-5 text-slate-500">
                          Delivery: {order.deliveryOption || 'None'}
                        </p>
                        {order.deliveryAddress && (
                          <p className="mt-1 text-[11px] font-medium leading-4 text-amber-300">
                            Place: {order.deliveryAddress}
                          </p>
                        )}
                        {order.deliveryNotes && (
                          <p className="mt-1 text-[11px] italic leading-4 text-teal-300/90">
                            Note: {order.deliveryNotes}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-4 align-middle">
                        <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
                          <FileText className="size-3.5 text-slate-500" aria-hidden="true" />
                          {order.pages} pages
                        </div>
                        <div className="mt-1.5 text-xs text-slate-500">
                          <span className="text-slate-400">
                            {order.paperSize} · {order.printSide === 'DUPLEX' ? 'Duplex' : 'Single'}
                            {order.slidesPerPage > 1 ? ` · ${order.slidesPerPage} slides/pg` : ''} · B&W
                          </span>
                          <span className="mx-1.5 text-slate-700">·</span>
                          {order.copies} {order.copies === 1 ? 'copy' : 'copies'}
                        </div>
                        {order.deliveryNotes && (
                          <p className="mt-1 max-w-[240px] truncate text-[11px] text-amber-300/80" title={order.deliveryNotes}>
                            Instructions: {order.deliveryNotes}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-4 align-middle">
                        <span className="font-mono text-sm font-semibold tabular-nums text-slate-100">
                          {formatBDT(order.total)}
                        </span>
                        {order.promoCode && (
                          <span className="mt-1 block w-fit rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                            {order.promoCode} (-{order.discountPercent}%)
                          </span>
                        )}
                        {order.adminDiscountPoisha > 0 && (
                          <span className="mt-1 block w-fit rounded border border-teal-400/30 bg-teal-400/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-200">
                            Off -{formatBDT(order.adminDiscountPoisha / 100)}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 align-middle">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="px-5 py-4 align-middle">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setStampTargetOrders([toStampTargetOrder(order)])}
                            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.09] bg-[#151e2b] px-3 text-xs font-medium text-slate-300 transition-colors hover:border-teal-300/30 hover:bg-teal-300/[0.06] hover:text-teal-100"
                          >
                            <ArrowDownToLine className="size-3.5" aria-hidden="true" />
                            Download PDF Stamp
                          </button>
                          {order.status !== 'CANCELLED' && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingOrder({
                                  id: order.id,
                                  token: order.token,
                                  customerName: order.customerName,
                                  phone: order.phone,
                                  deliveryOption: order.deliveryOption,
                                  deliveryAddress: order.deliveryAddress,
                                  deliveryNotes: order.deliveryNotes,
                                  pages: order.pages,
                                  paperSize: order.paperSize,
                                  printSide: order.printSide,
                                  slidesPerPage: order.slidesPerPage,
                                  copies: order.copies,
                                  promoCode: order.promoCode,
                                  discountPercent: order.discountPercent,
                                  adminDiscountPoisha: order.adminDiscountPoisha,
                                  adminDiscountLabel: order.adminDiscountLabel,
                                  total: order.total,
                                  totalPoisha: order.totalPoisha,
                                })
                              }
                              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-300/20 bg-amber-300/[0.08] px-3 text-xs font-medium text-amber-200 transition-colors hover:border-amber-300/40 hover:bg-amber-300/15"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                              Edit
                            </button>
                          )}
                          {statusActions.length > 0 ? (
                            <label className="relative">
                              <span className="sr-only">Actions for {order.token}</span>
                              <select
                                value=""
                                disabled={updatingOrderId === order.id}
                                onChange={(event) => {
                                  if (event.target.value) {
                                    void handleStatusUpdate(order.id, event.target.value)
                                  }
                                }}
                                className="h-9 appearance-none rounded-lg border border-white/[0.09] bg-[#0b111b] py-0 pl-3 pr-8 text-xs font-medium text-slate-300 outline-none transition-colors hover:border-white/20 focus:border-teal-300/50 disabled:opacity-50"
                              >
                                <option value="">Status action</option>
                                {statusActions.map((action) => (
                                  <option key={action.value} value={action.value}>
                                    {action.label}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown
                                className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500"
                                aria-hidden="true"
                              />
                            </label>
                          ) : (
                            <span className="inline-flex h-9 items-center gap-1.5 px-2 text-xs text-emerald-300/80">
                              <Check className="size-3.5" aria-hidden="true" />
                              {order.status === 'CANCELLED' ? 'Cancelled' : 'Complete'}
                            </span>
                          )}
                          <label className="relative">
                            <span className="sr-only">Set exact status for {order.token}</span>
                            <select
                              value={MASTER_STATUSES.includes(order.status) ? order.status : ''}
                              disabled={updatingOrderId === order.id}
                              onChange={(event) => {
                                if (event.target.value) {
                                  void handleStatusUpdate(order.id, event.target.value)
                                }
                              }}
                              className="h-9 appearance-none rounded-lg border border-white/[0.09] bg-[#0b111b] py-0 pl-3 pr-8 text-xs font-medium text-slate-300 outline-none transition-colors hover:border-white/20 focus:border-teal-300/50 disabled:opacity-50"
                            >
                              {!MASTER_STATUSES.includes(order.status) && (
                                <option value="">Set status</option>
                              )}
                              {MASTER_STATUSES.map((status) => (
                                <option key={status} value={status}>
                                  {status}
                                </option>
                              ))}
                            </select>
                            <ChevronDown
                              className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500"
                              aria-hidden="true"
                            />
                          </label>
                        </div>
                      </td>
                    </tr>
                  )
                      })}
                    </Fragment>
                  )
                })}
                {!isLoading && !loadError && visibleOrders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-16 text-center">
                      <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-white/[0.04] text-slate-500">
                        <Search className="size-5" aria-hidden="true" />
                      </div>
                      <p className="mt-3 text-sm font-medium text-slate-300">
                        {orders.length === 0
                          ? 'No print jobs found.'
                          : 'No print jobs match your search or status filter.'}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {orders.length === 0
                          ? 'New print jobs will appear here automatically.'
                          : 'Try another token, phone number, or status filter.'}
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <footer className="flex flex-col gap-2 border-t border-white/[0.07] px-5 py-3.5 text-[11px] text-slate-600 sm:flex-row sm:items-center sm:justify-between">
            <p>Showing {visibleOrders.length} of {orders.length} print jobs</p>
            <p>Automatically refreshes every 15 seconds</p>
          </footer>
        </section>
      </div>
      <ManualOrderModal
        open={isManualOrderOpen}
        onOpenChange={setIsManualOrderOpen}
        onCreated={() => {
          setManualOrderNotice('Manual print job created.')
          void fetchPrintJobs()
        }}
      />
      <EditOrderModal
        order={editingOrder}
        onClose={() => setEditingOrder(null)}
        onSaved={(msg) => {
          setManualOrderNotice(msg)
          void fetchPrintJobs()
        }}
      />
      <StampEditorModal
        orders={stampTargetOrders}
        onClose={() => setStampTargetOrders([])}
        onCompleted={(msg) => {
          setManualOrderNotice(msg)
          void fetchPrintJobs()
        }}
      />
      <EcoSheetModal
        orders={
          ecoSheetModalState
            ? ecoSheetModalState.orders.map((o) => ({
                id: o.id,
                token: o.token,
                customerName: o.customerName,
                total: o.total,
              }))
            : []
        }
        initialPerPage={ecoSheetModalState?.perPage ?? 6}
        onClose={() => setEcoSheetModalState(null)}
      />
    </main>
  )
}
