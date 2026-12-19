'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowDownToLine,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  Loader2,
  MapPin,
  Printer,
  RefreshCw,
  Search,
  StickyNote,
  Tag,
  X,
} from 'lucide-react'
import { Navbar } from '@/components/Navbar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { AccountDialog } from '@/components/dashboard/account-dialog'
import { PageRangePicker } from '@/components/dashboard/page-range-picker'
import { PrintOptionsPanel } from '@/components/dashboard/print-options-panel'
import { PriceEstimator } from '@/components/dashboard/price-estimator'
import { SubmitAction } from '@/components/dashboard/submit-action'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  CUSTOM_DELIVERY_OPTION,
  calculatePrice,
  formatBDT,
  formatFileSize,
  isCustomDeliveryOption,
  pagesToRange,
  type PrintOptions,
} from '@/lib/print'
import { DEFAULT_RECEIVING_PLACE_LABELS, type ReceivingPlace } from '@/lib/receiving-places'
import type { LectureFileItem, LectureTopicGroup } from '@/lib/lectures'
import { useSupabaseAccount } from '@/lib/supabase/use-account'
import { cn } from '@/lib/utils'

const DEFAULT_OPTIONS: PrintOptions = {
  color: 'bw',
  paperSize: 'A4',
  side: 'single',
  slidesPerPage: 1,
  copies: 1,
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
})

function formatAddedDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : DATE_FORMAT.format(date)
}

interface SubmittedLectureOrder {
  token: string
  jobId?: string
  lectureTitle: string
  courseName: string
  pages: number
  paperSize: 'A4' | 'Legal'
  printSide: 'single' | 'duplex'
  slidesPerPage: number
  copies: number
  total: number
  deliveryFee: number
}

export function LecturesLibrary() {
  const { account, refresh } = useSupabaseAccount()
  const balance = account?.balance ?? null

  const [topics, setTopics] = useState<LectureTopicGroup[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selectedTopicId, setSelectedTopicId] = useState<string>('ALL')
  const [searchQuery, setSearchQuery] = useState('')

  // Preview state
  const [previewFile, setPreviewFile] = useState<LectureFileItem | null>(null)
  const [isPreviewLoading, setIsPreviewLoading] = useState(false)

  // Order configurator state
  const [orderFile, setOrderFile] = useState<LectureFileItem | null>(null)
  const [isInspectingPages, setIsInspectingPages] = useState(false)
  const [selectedPages, setSelectedPages] = useState<number[]>([])
  const [options, setOptions] = useState<PrintOptions>(DEFAULT_OPTIONS)
  const [receivingPlaces, setReceivingPlaces] = useState<string[]>([
    ...DEFAULT_RECEIVING_PLACE_LABELS,
  ])
  const [deliveryOption, setDeliveryOption] = useState('')
  const [customDeliveryAddress, setCustomDeliveryAddress] = useState('')
  const [printingNotes, setPrintingNotes] = useState('')
  const [promoInput, setPromoInput] = useState('')
  const [isValidatingPromo, setIsValidatingPromo] = useState(false)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string
    discountPercent: number
    maxUsesPerUser: number | null
    remainingUses: number | null
  } | null>(null)

  const [isAccountOpen, setIsAccountOpen] = useState(false)
  const [isCheckoutPromptOpen, setIsCheckoutPromptOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submissionError, setSubmissionError] = useState<string | null>(null)
  const [lastOrder, setLastOrder] = useState<SubmittedLectureOrder | null>(null)

  const fetchLectures = useCallback(async () => {
    setIsLoading(true)
    setLoadError(null)
    try {
      const res = await fetch('/api/lectures', { cache: 'no-store' })
      const data = (await res.json()) as {
        success?: boolean
        topics?: LectureTopicGroup[]
        error?: string
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not load class lectures.')
      }
      setTopics(data.topics ?? [])
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load class lectures.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchLectures()
  }, [fetchLectures])

  useEffect(() => {
    let active = true
    void fetch('/api/receiving-places')
      .then((res) => res.json() as Promise<{ success?: boolean; places?: ReceivingPlace[] }>)
      .then((data) => {
        if (!active || !data.success || !Array.isArray(data.places)) return
        setReceivingPlaces(data.places.map((p) => p.label))
      })
      .catch(() => {
        // Keep default receiving places on transient failure
      })
    return () => {
      active = false
    }
  }, [])

  const allFiles = useMemo(() => topics.flatMap((topic) => topic.files), [topics])

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return topics
      .filter((topic) => selectedTopicId === 'ALL' || topic.id === selectedTopicId)
      .map((topic) => {
        if (!q) return topic
        const courseMatches = topic.courseName.toLowerCase().includes(q)
        const matchingFiles = courseMatches
          ? topic.files
          : topic.files.filter(
              (f) =>
                f.title.toLowerCase().includes(q) ||
                f.originalFilename.toLowerCase().includes(q) ||
                (f.caption?.toLowerCase().includes(q) ?? false),
            )
        return { ...topic, files: matchingFiles }
      })
      .filter((topic) => topic.files.length > 0 || (selectedTopicId === topic.id && !q))
  }, [topics, selectedTopicId, searchQuery])

  async function selectLectureForOrder(file: LectureFileItem) {
    setSubmissionError(null)
    setPreviewFile(null)
    setOrderFile(file)
    setOptions(DEFAULT_OPTIONS)
    setPromoError(null)

    if (file.pageCount && file.pageCount > 0) {
      setSelectedPages(Array.from({ length: file.pageCount }, (_, i) => i + 1))
      return
    }

    // Backfill page count automatically by loading the PDF preview endpoint once
    setSelectedPages([])
    setIsInspectingPages(true)
    try {
      const res = await fetch(`/api/lectures/${file.id}/preview`)
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(errData.error || 'Could not inspect PDF pages.')
      }
      const bytes = await res.arrayBuffer()
      const { PDFDocument } = await import('pdf-lib')
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
      const count = doc.getPageCount()
      if (count < 1) throw new Error('Could not determine the page count of this lecture.')

      const updated: LectureFileItem = { ...file, pageCount: count }
      setOrderFile(updated)
      setSelectedPages(Array.from({ length: count }, (_, i) => i + 1))
      setTopics((prev) =>
        prev.map((topic) => ({
          ...topic,
          files: topic.files.map((f) => (f.id === file.id ? { ...f, pageCount: count } : f)),
        })),
      )
    } catch (err) {
      setSubmissionError(
        err instanceof Error ? err.message : 'Could not inspect this PDF file right now.',
      )
    } finally {
      setIsInspectingPages(false)
    }
  }

  function openPreview(file: LectureFileItem) {
    setPreviewFile(file)
    setIsPreviewLoading(true)
  }

  const isCustomPlace = isCustomDeliveryOption(deliveryOption)
  const effectivePageCount = selectedPages.length

  const price = calculatePrice(effectivePageCount, {
    ...options,
    deliveryOption,
    discountPercent: appliedPromo?.discountPercent ?? 0,
  })

  const hasJob = Boolean(orderFile) && !isInspectingPages && selectedPages.length > 0

  async function handleApplyPromoCode() {
    const code = promoInput.trim().toUpperCase()
    if (!code) {
      setPromoError('Enter a redeem code first.')
      return
    }
    setPromoError(null)
    setIsValidatingPromo(true)
    try {
      const response = await fetch('/api/promo/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
      const result = (await response.json()) as {
        valid?: boolean
        code?: string
        discountPercent?: number
        maxUsesPerUser?: number | null
        remainingUses?: number | null
        error?: string
      }
      if (!response.ok || !result.valid || !result.code || !result.discountPercent) {
        setAppliedPromo(null)
        setPromoError(result.error ?? 'Invalid redeem code.')
        return
      }
      setAppliedPromo({
        code: result.code,
        discountPercent: result.discountPercent,
        maxUsesPerUser: result.maxUsesPerUser ?? null,
        remainingUses: result.remainingUses ?? null,
      })
      setPromoInput(result.code)
    } catch {
      setPromoError('Could not check redeem code right now. Please try again.')
    } finally {
      setIsValidatingPromo(false)
    }
  }

  async function handleSubmitOrder() {
    if (!orderFile || !hasJob) return
    if (isCustomPlace && !customDeliveryAddress.trim()) {
      setSubmissionError(
        'Please enter your custom delivery location / place name for "Any Other Place (Charge Applicable)".',
      )
      return
    }
    if (!account) {
      setIsCheckoutPromptOpen(true)
      return
    }
    if (balance === null || price.grandTotal > balance) return

    setSubmissionError(null)
    setIsSubmitting(true)

    try {
      if (!account.phone.trim()) {
        throw new Error('Add a phone number to your account before submitting a print job.')
      }

      const formData = new FormData()
      formData.append('userId', account.id)
      formData.append('uploadMethod', 'LIBRARY')
      formData.append('lectureFileId', orderFile.id)
      formData.append('totalPages', String(selectedPages.length))
      formData.append('selectedPages', JSON.stringify(selectedPages))
      formData.append(
        'pageRange',
        orderFile.pageCount && selectedPages.length === orderFile.pageCount
          ? 'All'
          : pagesToRange(selectedPages),
      )
      formData.append('paperSize', options.paperSize)
      formData.append('printSide', options.side === 'duplex' ? 'DUPLEX' : 'SINGLE')
      formData.append('slidesPerPage', String(options.slidesPerPage))
      formData.append('colorMode', 'bw')
      formData.append('copies', String(options.copies))
      formData.append('totalCostPoisha', String(price.grandTotalPoisha))
      formData.append('customerPhone', account.phone)
      formData.append('deliveryOption', deliveryOption)
      if (isCustomPlace && customDeliveryAddress.trim()) {
        formData.append('deliveryAddress', customDeliveryAddress.trim())
      }
      if (printingNotes.trim()) {
        formData.append('deliveryNotes', printingNotes.trim())
      }
      if (appliedPromo) {
        formData.append('promoCode', appliedPromo.code)
      }

      const response = await fetch('/api/print/submit', {
        method: 'POST',
        body: formData,
      })

      const result = (await response.json().catch(() => ({}))) as {
        success?: boolean
        token?: string
        job_id?: string
        error?: string
      }

      if (!response.ok || !result.success || !result.token) {
        throw new Error(result.error ?? 'Order submission failed. Please try again.')
      }

      setLastOrder({
        token: result.token,
        jobId: result.job_id,
        lectureTitle: orderFile.title,
        courseName: orderFile.courseName,
        pages: selectedPages.length,
        paperSize: options.paperSize,
        printSide: options.side,
        slidesPerPage: options.slidesPerPage,
        copies: options.copies,
        total: price.grandTotal,
        deliveryFee: price.deliveryFee,
      })
      await refresh()

      setOrderFile(null)
      setSelectedPages([])
      setOptions(DEFAULT_OPTIONS)
      setDeliveryOption('')
      setCustomDeliveryAddress('')
      setPrintingNotes('')
      setAppliedPromo(null)
      setPromoInput('')
      setPromoError(null)
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : 'Order submission failed.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <TooltipProvider>
      <Navbar />

      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        {/* Page Header */}
        <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-1">
            <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-teal-400/25 bg-teal-400/10 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-teal-200 uppercase">
              <BookOpen className="size-3.5" aria-hidden="true" />
              Pre-Uploaded Class Materials
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Class Lectures &amp; Slides
            </h1>
            <p className="text-sm text-muted-foreground text-pretty">
              Preview course lectures right here and order printed copies instantly — no file upload needed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void fetchLectures()}
              disabled={isLoading}
              className="gap-1.5"
            >
              <RefreshCw className={cn('size-3.5', isLoading && 'animate-spin')} aria-hidden="true" />
              Refresh
            </Button>
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <Printer className="size-3.5 text-primary" aria-hidden="true" />
              Upload Own PDF
            </Link>
          </div>
        </div>

        {/* Success Confirmation Banner */}
        {lastOrder && (
          <div
            role="status"
            className="mb-7 overflow-hidden rounded-2xl border border-primary/40 bg-primary/10 p-5 shadow-lg"
          >
            <div className="flex items-start gap-3.5">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-foreground">
                    Lecture Print Order Submitted!
                  </h2>
                  <span className="font-mono text-sm font-bold text-primary">{lastOrder.token}</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">
                    [{lastOrder.courseName}] {lastOrder.lectureTitle}
                  </span>{' '}
                  — Charged{' '}
                  <span className="font-mono font-semibold text-foreground">
                    {formatBDT(lastOrder.total)}
                  </span>{' '}
                  ({lastOrder.pages} pages · {lastOrder.paperSize} ·{' '}
                  {lastOrder.printSide === 'duplex' ? 'Duplex' : 'Single'}
                  {lastOrder.slidesPerPage > 1 ? ` · ${lastOrder.slidesPerPage} slides/pg` : ''} · ×
                  {lastOrder.copies}
                  {lastOrder.deliveryFee > 0
                    ? ` · includes ${formatBDT(lastOrder.deliveryFee)} delivery fee`
                    : ''}
                  ).
                </p>
                {lastOrder.jobId && (
                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    <a
                      href={`/api/print/stamp?id=${lastOrder.jobId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                    >
                      <ArrowDownToLine className="size-3.5" />
                      Download Official Order Receipt
                    </a>
                    <Link
                      href="/account"
                      className="inline-flex h-9 items-center rounded-lg border border-primary/30 bg-primary/10 px-3 text-xs font-medium text-primary hover:bg-primary/20"
                    >
                      Track in My Account
                    </Link>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLastOrder(null)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Search & Course Topic Filter Bar */}
        <div className="mb-6 flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search course name, lecture title, or filename..."
              className="h-10 w-full rounded-lg border border-border bg-background/80 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>

          {topics.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter by course">
              <button
                type="button"
                role="tab"
                aria-selected={selectedTopicId === 'ALL'}
                onClick={() => setSelectedTopicId('ALL')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                  selectedTopicId === 'ALL'
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-border bg-background/60 text-muted-foreground hover:text-foreground',
                )}
              >
                All Courses
                <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px]">
                  {allFiles.length}
                </span>
              </button>

              {topics.map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedTopicId === topic.id}
                  onClick={() => setSelectedTopicId(topic.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                    selectedTopicId === topic.id
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border bg-background/60 text-muted-foreground hover:text-foreground',
                  )}
                >
                  <FolderOpen className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                  <span>{topic.courseName}</span>
                  <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px]">
                    {topic.files.length}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Loading / Error / Empty / Courses Grid */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card py-20 text-center">
            <Loader2 className="size-8 animate-spin text-primary" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">Loading class lectures…</p>
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive"
          >
            {loadError}
          </div>
        ) : filteredTopics.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center">
            <BookOpen className="size-10 text-muted-foreground/50" aria-hidden="true" />
            <h2 className="mt-2 text-base font-semibold text-foreground">
              {allFiles.length === 0 ? 'No class lectures uploaded yet' : 'No matching lectures found'}
            </h2>
            <p className="max-w-md text-sm text-muted-foreground">
              {allFiles.length === 0
                ? 'Course materials uploaded to the PrintKloud Telegram topics will appear here automatically for preview and one-tap printing.'
                : 'Try clearing your search filter or picking another course above.'}
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {filteredTopics.map((topic) => (
              <section key={topic.id} aria-label={topic.courseName} className="space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-8 items-center justify-center rounded-lg border border-teal-400/20 bg-teal-400/10 text-teal-200">
                      <FolderOpen className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="text-base font-semibold text-foreground">{topic.courseName}</h2>
                      <p className="text-xs text-muted-foreground">
                        {topic.files.length} {topic.files.length === 1 ? 'file' : 'files'} available
                      </p>
                    </div>
                  </div>
                </div>

                {topic.files.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border bg-card/40 px-4 py-6 text-center text-xs text-muted-foreground">
                    No PDF lectures uploaded in this course yet.
                  </p>
                ) : (
                  <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                    {topic.files.map((file) => {
                      const estA4Single =
                        file.pageCount && file.pageCount > 0
                          ? calculatePrice(file.pageCount, {
                              paperSize: 'A4',
                              side: 'single',
                              slidesPerPage: 1,
                              copies: 1,
                            }).grandTotal
                          : null

                      return (
                        <article
                          key={file.id}
                          className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
                        >
                          <div className="flex items-start gap-3">
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-300">
                              <FileText className="size-5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <h3
                                className="line-clamp-2 text-sm font-semibold text-foreground"
                                title={file.title}
                              >
                                {file.title}
                              </h3>
                              <p
                                className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground"
                                title={file.originalFilename}
                              >
                                {file.originalFilename}
                              </p>
                              {file.caption && file.caption !== file.title && (
                                <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
                                  {file.caption}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="space-y-3">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                              <span className="rounded-md border border-border bg-background/70 px-2 py-0.5 font-mono text-foreground">
                                {file.pageCount ? `${file.pageCount} pages` : 'PDF'}
                              </span>
                              {file.fileSizeBytes > 0 && (
                                <span className="font-mono">{formatFileSize(file.fileSizeBytes)}</span>
                              )}
                              {estA4Single !== null && (
                                <span className="ml-auto font-mono font-medium text-teal-200">
                                  From {formatBDT(estA4Single)}
                                </span>
                              )}
                            </div>

                            {file.createdAt && (
                              <p className="text-[10px] text-muted-foreground/75">
                                Added {formatAddedDate(file.createdAt)}
                              </p>
                            )}

                            <div className="grid grid-cols-2 gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openPreview(file)}
                                className="h-9 gap-1.5 text-xs"
                              >
                                <Eye className="size-3.5" aria-hidden="true" />
                                Preview
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => void selectLectureForOrder(file)}
                                className="h-9 gap-1.5 text-xs"
                              >
                                <Printer className="size-3.5" aria-hidden="true" />
                                Order Print
                              </Button>
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </main>

      {/* Live PDF Preview Dialog */}
      <Dialog
        open={Boolean(previewFile)}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewFile(null)
            setIsPreviewLoading(false)
          }
        }}
      >
        <DialogContent className="flex h-[90dvh] w-[96vw] max-w-5xl flex-col gap-3 p-4 sm:p-5">
          {previewFile && (
            <>
              <DialogHeader className="shrink-0 space-y-1 text-left">
                <div className="flex flex-wrap items-center gap-2 pr-8">
                  <span className="rounded-full border border-teal-400/25 bg-teal-400/10 px-2.5 py-0.5 text-[11px] font-medium text-teal-200">
                    {previewFile.courseName}
                  </span>
                  {previewFile.pageCount && (
                    <span className="font-mono text-xs text-muted-foreground">
                      {previewFile.pageCount} pages
                    </span>
                  )}
                  {previewFile.fileSizeBytes > 0 && (
                    <span className="font-mono text-xs text-muted-foreground">
                      · {formatFileSize(previewFile.fileSizeBytes)}
                    </span>
                  )}
                </div>
                <DialogTitle className="truncate text-base sm:text-lg">
                  {previewFile.title}
                </DialogTitle>
                <DialogDescription className="truncate font-mono text-xs">
                  {previewFile.originalFilename}
                </DialogDescription>
              </DialogHeader>

              <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl border border-border bg-background">
                {isPreviewLoading && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-background/90">
                    <Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" />
                    <p className="text-xs text-muted-foreground">Loading PDF preview…</p>
                  </div>
                )}
                <iframe
                  src={`/api/lectures/${previewFile.id}/preview#toolbar=1&navpanes=0`}
                  title={`Preview of ${previewFile.title}`}
                  onLoad={() => setIsPreviewLoading(false)}
                  className="h-full w-full border-0"
                />
              </div>

              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 pt-1">
                <a
                  href={`/api/lectures/${previewFile.id}/preview`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  Open Fullscreen PDF
                </a>

                <Button
                  type="button"
                  onClick={() => void selectLectureForOrder(previewFile)}
                  className="h-9 gap-2"
                >
                  <Printer className="size-4" aria-hidden="true" />
                  Order Print (No Upload Needed)
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Zero-Upload Print Order Configurator Dialog */}
      <Dialog
        open={Boolean(orderFile)}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) {
            setOrderFile(null)
            setSubmissionError(null)
          }
        }}
      >
        <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-4xl flex-col gap-0 overflow-hidden p-0">
          {orderFile && (
            <>
              <div className="shrink-0 border-b border-border bg-card px-5 py-4 pr-12">
                <DialogHeader className="text-left">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-teal-400/25 bg-teal-400/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200">
                      {orderFile.courseName}
                    </span>
                    <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary uppercase">
                      Instant Library Print
                    </span>
                  </div>
                  <DialogTitle className="mt-1 truncate text-base sm:text-lg">
                    {orderFile.title}
                  </DialogTitle>
                  <DialogDescription className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="truncate font-mono">{orderFile.originalFilename}</span>
                    {orderFile.pageCount && (
                      <span className="font-mono text-foreground">· {orderFile.pageCount} pages</span>
                    )}
                    <button
                      type="button"
                      onClick={() => openPreview(orderFile)}
                      className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
                    >
                      <Eye className="size-3" />
                      Preview PDF
                    </button>
                  </DialogDescription>
                </DialogHeader>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
                {submissionError && (
                  <div
                    role="alert"
                    className="mb-5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                  >
                    {submissionError}
                  </div>
                )}

                {isInspectingPages ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                    <Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" />
                    <p className="text-sm text-muted-foreground">
                      Verifying exact PDF page count…
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-6 lg:grid-cols-[1fr_310px]">
                    <div className="flex min-w-0 flex-col gap-5">
                      {/* Page Range Selection */}
                      {orderFile.pageCount && orderFile.pageCount > 0 && (
                        <section className="rounded-xl border border-border bg-card/70 p-4">
                          <PageRangePicker
                            totalPages={orderFile.pageCount}
                            selectedPages={selectedPages}
                            onChange={setSelectedPages}
                          />
                        </section>
                      )}

                      {/* Print Options (A4/Legal, Single/Duplex, Slides per Page, Copies) */}
                      <PrintOptionsPanel options={options} onChange={setOptions} />

                      {/* Delivery / Receiving Place */}
                      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
                        <div className="mb-3 flex items-center gap-2">
                          <MapPin className="size-4 text-primary" aria-hidden="true" />
                          <h3 className="text-sm font-semibold">Receiving Place</h3>
                        </div>
                        <div className="flex flex-col gap-2">
                          {receivingPlaces.map((place) => {
                            const selected = deliveryOption === place
                            return (
                              <button
                                key={place}
                                type="button"
                                onClick={() => setDeliveryOption(selected ? '' : place)}
                                className={cn(
                                  'flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left text-xs font-medium transition-colors sm:text-sm',
                                  selected
                                    ? 'border-primary bg-primary/10 text-foreground'
                                    : 'border-border bg-background/50 text-muted-foreground hover:border-muted-foreground/40 hover:text-foreground',
                                )}
                              >
                                <span>{place}</span>
                                <span className="shrink-0 font-mono text-[11px] text-emerald-400">
                                  Free
                                </span>
                              </button>
                            )
                          })}

                          <button
                            type="button"
                            onClick={() =>
                              setDeliveryOption(isCustomPlace ? '' : CUSTOM_DELIVERY_OPTION)
                            }
                            className={cn(
                              'flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left text-xs font-medium transition-colors sm:text-sm',
                              isCustomPlace
                                ? 'border-amber-400 bg-amber-400/10 text-foreground'
                                : 'border-border bg-background/50 text-muted-foreground hover:border-muted-foreground/40 hover:text-foreground',
                            )}
                          >
                            <span>{CUSTOM_DELIVERY_OPTION}</span>
                            <span className="shrink-0 font-mono text-[11px] text-amber-300">
                              ৳20 / ৳30
                            </span>
                          </button>
                        </div>

                        {isCustomPlace && (
                          <div className="mt-3 space-y-1.5">
                            <label
                              htmlFor="lecture-custom-delivery"
                              className="block text-xs font-medium text-foreground"
                            >
                              Enter your custom delivery location / place name *
                            </label>
                            <input
                              id="lecture-custom-delivery"
                              type="text"
                              required
                              value={customDeliveryAddress}
                              onChange={(e) => setCustomDeliveryAddress(e.target.value)}
                              placeholder="e.g., Lalan Shah Hall Room 304, KUET Main Gate..."
                              className="h-10 w-full rounded-lg border border-amber-400/40 bg-background px-3 text-sm text-foreground outline-none focus:border-amber-400"
                            />
                            <p className="text-[11px] text-muted-foreground">
                              Tiered charge: ৳20.00 up to 50 printed pages, ৳30.00 above 50 printed pages.
                            </p>
                          </div>
                        )}
                      </section>

                      {/* Optional Printing Notes */}
                      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
                        <label
                          htmlFor="lecture-printing-notes"
                          className="mb-2 flex items-center gap-2 text-sm font-semibold"
                        >
                          <StickyNote className="size-4 text-primary" aria-hidden="true" />
                          Additional Printing Instructions / Notes (Optional)
                        </label>
                        <textarea
                          id="lecture-printing-notes"
                          rows={2}
                          value={printingNotes}
                          onChange={(e) => setPrintingNotes(e.target.value)}
                          placeholder="e.g., Staple top-left, spiral bind, etc."
                          className="w-full rounded-lg border border-border bg-background/70 p-2.5 text-sm text-foreground outline-none focus:border-primary"
                        />
                      </section>
                    </div>

                    {/* Right Column: Promo + Price Estimator + Submit */}
                    <div className="flex flex-col gap-4">
                      {/* Redeem Code */}
                      <section className="rounded-xl border border-border bg-card p-4">
                        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          <Tag className="size-3.5 text-primary" aria-hidden="true" />
                          Redeem Code
                        </div>
                        {appliedPromo ? (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
                            <span className="font-mono font-semibold text-emerald-300">
                              {appliedPromo.code} (-{appliedPromo.discountPercent}%)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setAppliedPromo(null)
                                setPromoInput('')
                                setPromoError(null)
                              }}
                              className="text-muted-foreground hover:text-foreground"
                              aria-label="Remove redeem code"
                            >
                              <X className="size-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={promoInput}
                              onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                              placeholder="Enter code"
                              className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 font-mono text-xs uppercase text-foreground outline-none focus:border-primary"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isValidatingPromo}
                              onClick={() => void handleApplyPromoCode()}
                              className="h-9 px-3 text-xs"
                            >
                              {isValidatingPromo ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                'Apply'
                              )}
                            </Button>
                          </div>
                        )}
                        {promoError && (
                          <p className="mt-1.5 text-xs text-destructive">{promoError}</p>
                        )}
                      </section>

                      <PriceEstimator
                        selectedPages={effectivePageCount}
                        options={options}
                        price={price}
                        deliveryOption={deliveryOption}
                        deliveryAddress={isCustomPlace ? customDeliveryAddress : ''}
                        appliedPromoCode={appliedPromo?.code ?? null}
                      />

                      <SubmitAction
                        isSignedIn={Boolean(account)}
                        isWalletReady={!account || balance !== null}
                        isGuest={!account}
                        hasJob={hasJob}
                        balance={balance}
                        grandTotal={price.grandTotal}
                        isSubmitting={isSubmitting}
                        onSubmit={() => void handleSubmitOrder()}
                      />
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Sign-in Prompt Dialog */}
      <Dialog open={isCheckoutPromptOpen} onOpenChange={setIsCheckoutPromptOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Sign in to order print</DialogTitle>
            <DialogDescription>
              Sign in with your PrintKloud account to pay from your wallet and track your lecture print order.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIsCheckoutPromptOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setIsCheckoutPromptOpen(false)
                setIsAccountOpen(true)
              }}
            >
              Sign in / Register
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AccountDialog
        open={isAccountOpen}
        onOpenChange={setIsAccountOpen}
        account={account}
      />
    </TooltipProvider>
  )
}
