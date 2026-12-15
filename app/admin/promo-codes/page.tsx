'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  CheckCircle2,
  Infinity as InfinityIcon,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  Tag,
  Trash2,
} from 'lucide-react'
import { Navbar } from '@/components/Navbar'
import { cn } from '@/lib/utils'

interface AdminPromoCode {
  id: string
  code: string
  discountPercent: number
  maxUsesPerUser: number | null
  isActive: boolean
  createdAt: string
  totalUses: number
  uniqueUsers: number
  totalDiscountBdt: number
}

type LimitPreset = '1' | '5' | 'unlimited' | 'custom'

const DISCOUNT_PRESETS = [10, 15, 20, 25, 50, 100] as const

const DATE_FORMAT = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
})

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : DATE_FORMAT.format(date)
}

export default function AdminPromoCodesPage() {
  const [codes, setCodes] = useState<AdminPromoCode[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  // Create form state
  const [codeInput, setCodeInput] = useState('')
  const [discountPercent, setDiscountPercent] = useState('10')
  const [limitPreset, setLimitPreset] = useState<LimitPreset>('1')
  const [customLimit, setCustomLimit] = useState('3')
  const [isCreating, setIsCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const fetchCodes = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/promo-codes')
      const result = (await response.json()) as {
        success?: boolean
        codes?: AdminPromoCode[]
        error?: string
      }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not load promo codes.')
      }
      setCodes(result.codes ?? [])
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load promo codes.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchCodes()
  }, [fetchCodes])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 4000)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setToast(null)

    const cleanCode = codeInput.trim().toUpperCase()
    const pct = Number(discountPercent)
    let maxUsesPerUser: number | null = null

    if (limitPreset === '1') maxUsesPerUser = 1
    else if (limitPreset === '5') maxUsesPerUser = 5
    else if (limitPreset === 'unlimited') maxUsesPerUser = null
    else maxUsesPerUser = Number(customLimit)

    setIsCreating(true)
    try {
      const response = await fetch('/api/admin/promo-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: cleanCode,
          discountPercent: pct,
          maxUsesPerUser,
        }),
      })
      const result = (await response.json()) as {
        success?: boolean
        code?: AdminPromoCode
        error?: string
      }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not create redeem code.')
      }
      setCodeInput('')
      setDiscountPercent('10')
      setLimitPreset('1')
      setToast(`Created redeem code "${cleanCode}" (${pct}% off).`)
      await fetchCodes()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create redeem code.')
    } finally {
      setIsCreating(false)
    }
  }

  async function handleToggleActive(item: AdminPromoCode) {
    setBusyId(item.id)
    setError(null)
    try {
      const response = await fetch('/api/admin/promo-codes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, isActive: !item.isActive }),
      })
      const result = (await response.json()) as { success?: boolean; error?: string }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not update promo code.')
      }
      setToast(
        `${item.code} is now ${!item.isActive ? 'active' : 'paused'}.`,
      )
      await fetchCodes()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update promo code.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(item: AdminPromoCode) {
    if (!window.confirm(`Delete redeem code "${item.code}"? This cannot be undone.`)) return
    setBusyId(item.id)
    setError(null)
    try {
      const response = await fetch(`/api/admin/promo-codes?id=${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      })
      const result = (await response.json()) as { success?: boolean; error?: string }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not delete promo code.')
      }
      setToast(`Deleted redeem code "${item.code}".`)
      await fetchCodes()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete promo code.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <main className="min-h-screen bg-[#090d16] text-slate-100">
      <Navbar />
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-9">
        <header className="mb-7 flex flex-col gap-4 border-b border-white/[0.07] pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-teal-200"
            >
              <ArrowLeft className="size-3.5" />
              Back to Admin Dashboard
            </Link>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">
              Redeem &amp; Promo Codes
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Create percentage-off codes with per-account usage limits (1, 5, custom, or unlimited).
            </p>
          </div>
          <span className="hidden size-11 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-300 sm:flex">
            <Tag className="size-5" aria-hidden="true" />
          </span>
        </header>

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
          >
            {error}
          </div>
        )}

        {toast && (
          <div
            role="status"
            className="mb-6 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300"
          >
            <CheckCircle2 className="size-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
          {/* Left: Create Promo Code Form */}
          <section className="h-fit rounded-2xl border border-white/[0.08] bg-[#101722] p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <Plus className="size-4 text-teal-300" />
              Create New Redeem Code
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Percentage applies to the printing subtotal of an order.
            </p>

            <form onSubmit={handleCreate} className="mt-5 space-y-4">
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-slate-200">Redeem Code</span>
                <input
                  required
                  type="text"
                  maxLength={32}
                  placeholder="e.g. KUET20, LAB10, FREEPRINT"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm uppercase text-white placeholder:normal-case placeholder:text-slate-600 outline-none focus:border-teal-300/60"
                />
              </label>

              <div className="space-y-2">
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium text-slate-200">Percentage Off (%)</span>
                  <input
                    required
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(e.target.value)}
                    className="h-10 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm text-white outline-none focus:border-teal-300/60"
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DISCOUNT_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setDiscountPercent(String(pct))}
                      className={cn(
                        'rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors',
                        Number(discountPercent) === pct
                          ? 'border-teal-300/50 bg-teal-300/15 text-teal-200'
                          : 'border-white/[0.08] bg-[#0b111b] text-slate-400 hover:text-white',
                      )}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-medium text-slate-200">
                  Usage Limit Per Account
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: '1', label: '1 per account' },
                      { value: '5', label: '5 per account' },
                      { value: 'unlimited', label: 'Unlimited' },
                      { value: 'custom', label: 'Custom limit' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setLimitPreset(opt.value)}
                      className={cn(
                        'rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
                        limitPreset === opt.value
                          ? 'border-teal-300/50 bg-teal-300/15 text-teal-200'
                          : 'border-white/[0.08] bg-[#0b111b] text-slate-400 hover:text-white',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {limitPreset === 'custom' && (
                  <input
                    required
                    type="number"
                    min={1}
                    max={10000}
                    step={1}
                    value={customLimit}
                    onChange={(e) => setCustomLimit(e.target.value)}
                    placeholder="Max uses per account"
                    className="mt-2 h-10 w-full rounded-lg border border-white/[0.12] bg-[#0b111b] px-3 font-mono text-sm text-white outline-none focus:border-teal-300/60"
                  />
                )}
              </div>

              <button
                type="submit"
                disabled={isCreating || !codeInput.trim()}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-teal-300 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-teal-200 disabled:opacity-50"
              >
                {isCreating ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Creating…
                  </>
                ) : (
                  <>
                    <Plus className="size-4" />
                    Add Redeem Code
                  </>
                )}
              </button>
            </form>
          </section>

          {/* Right: Promo Codes List */}
          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101722]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4 sm:px-6">
              <div>
                <h2 className="text-base font-semibold text-white">Active &amp; Past Codes</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {codes.length} {codes.length === 1 ? 'code' : 'codes'} configured
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchCodes()}
                className="rounded-lg border border-white/[0.08] bg-[#0b111b] px-3 py-1.5 text-xs text-slate-400 hover:text-white"
              >
                Refresh
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-white/[0.07] bg-white/[0.015] text-[10px] font-semibold tracking-[0.14em] text-slate-500">
                    <th className="px-5 py-3">CODE</th>
                    <th className="px-4 py-3">DISCOUNT</th>
                    <th className="px-4 py-3">PER ACCOUNT</th>
                    <th className="px-4 py-3">REDEMPTIONS</th>
                    <th className="px-4 py-3">STATUS</th>
                    <th className="px-5 py-3 text-right">ACTIONS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.055] text-xs">
                  {isLoading ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                        Loading redeem codes…
                      </td>
                    </tr>
                  ) : codes.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                        No redeem codes yet. Create your first promo code on the left.
                      </td>
                    </tr>
                  ) : (
                    codes.map((item) => (
                      <tr key={item.id} className="hover:bg-white/[0.018]">
                        <td className="px-5 py-4">
                          <span className="inline-flex rounded-md border border-teal-300/25 bg-teal-300/10 px-2.5 py-1 font-mono text-xs font-semibold text-teal-200">
                            {item.code}
                          </span>
                          <p className="mt-1 text-[11px] text-slate-500">
                            Added {formatDate(item.createdAt)}
                          </p>
                        </td>
                        <td className="px-4 py-4 font-mono text-sm font-semibold text-emerald-300">
                          {item.discountPercent}% OFF
                        </td>
                        <td className="px-4 py-4 text-slate-200">
                          {item.maxUsesPerUser === null ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/25 bg-sky-400/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
                              <InfinityIcon className="size-3" />
                              Unlimited
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-200">
                              {item.maxUsesPerUser} / account
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-4">
                          <p className="font-mono text-slate-200">
                            {item.totalUses} {item.totalUses === 1 ? 'use' : 'uses'}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {item.uniqueUsers} {item.uniqueUsers === 1 ? 'user' : 'users'} · ৳
                            {item.totalDiscountBdt.toFixed(2)} off
                          </p>
                        </td>
                        <td className="px-4 py-4">
                          <span
                            className={cn(
                              'inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase',
                              item.isActive
                                ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                                : 'border-slate-500/30 bg-slate-500/10 text-slate-400',
                            )}
                          >
                            {item.isActive ? 'ACTIVE' : 'PAUSED'}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleToggleActive(item)}
                              title={item.isActive ? 'Pause code' : 'Activate code'}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.09] bg-[#151e2b] px-2.5 text-xs text-slate-300 transition-colors hover:border-teal-300/30 hover:text-white disabled:opacity-50"
                            >
                              {item.isActive ? (
                                <>
                                  <PauseCircle className="size-3.5 text-amber-300" />
                                  Pause
                                </>
                              ) : (
                                <>
                                  <PlayCircle className="size-3.5 text-emerald-300" />
                                  Activate
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleDelete(item)}
                              aria-label={`Delete ${item.code}`}
                              className="inline-flex size-8 items-center justify-center rounded-lg border border-white/[0.09] bg-[#151e2b] text-slate-400 transition-colors hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}
