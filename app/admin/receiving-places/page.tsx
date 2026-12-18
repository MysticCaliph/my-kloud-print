'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  Loader2,
  MapPin,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { Navbar } from '@/components/Navbar'
import type { ReceivingPlace } from '@/lib/receiving-places'
import { cn } from '@/lib/utils'

export default function AdminReceivingPlacesPage() {
  const [places, setPlaces] = useState<ReceivingPlace[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const [newLabel, setNewLabel] = useState('')
  const [isCreating, setIsCreating] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingLabel, setEditingLabel] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const fetchPlaces = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/receiving-places')
      const result = (await response.json()) as {
        success?: boolean
        places?: ReceivingPlace[]
        error?: string
      }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not load receiving places.')
      }
      setPlaces(result.places ?? [])
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load receiving places.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchPlaces()
  }, [fetchPlaces])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 4000)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function handleAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const clean = newLabel.trim()
    if (!clean) return
    setIsCreating(true)
    setError(null)
    try {
      const response = await fetch('/api/admin/receiving-places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: clean }),
      })
      const result = (await response.json()) as { success?: boolean; error?: string }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not add receiving place.')
      }
      setNewLabel('')
      setToast('New receiving place added and live for customers.')
      await fetchPlaces()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add receiving place.')
    } finally {
      setIsCreating(false)
    }
  }

  async function handleSaveEdit(id: string) {
    const clean = editingLabel.trim()
    if (clean.length < 2) {
      setError('Receiving place name must be at least 2 characters.')
      return
    }
    setBusyId(id)
    setError(null)
    try {
      const response = await fetch('/api/admin/receiving-places', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, label: clean }),
      })
      const result = (await response.json()) as { success?: boolean; error?: string }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not update receiving place.')
      }
      setEditingId(null)
      setEditingLabel('')
      setToast('Receiving place updated.')
      await fetchPlaces()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update receiving place.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleToggleActive(place: ReceivingPlace) {
    setBusyId(place.id)
    setError(null)
    try {
      const response = await fetch('/api/admin/receiving-places', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: place.id, isActive: !place.isActive }),
      })
      const result = (await response.json()) as { success?: boolean; error?: string }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not change status.')
      }
      setToast(
        !place.isActive
          ? 'Receiving place is now visible to customers.'
          : 'Receiving place hidden from customers.',
      )
      await fetchPlaces()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change status.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleReorder(index: number, direction: -1 | 1) {
    const swapIndex = index + direction
    if (swapIndex < 0 || swapIndex >= places.length) return
    const current = places[index]
    const target = places[swapIndex]
    setBusyId(current.id)
    setError(null)
    try {
      const currentOrder = current.sortOrder
      const targetOrder =
        target.sortOrder === currentOrder ? currentOrder + direction : target.sortOrder

      await Promise.all([
        fetch('/api/admin/receiving-places', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: current.id, sortOrder: targetOrder }),
        }),
        fetch('/api/admin/receiving-places', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: target.id, sortOrder: currentOrder }),
        }),
      ])
      await fetchPlaces()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reorder receiving places.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(place: ReceivingPlace) {
    if (!window.confirm(`Delete "${place.label}" from receiving places?`)) return
    setBusyId(place.id)
    setError(null)
    try {
      const response = await fetch(
        `/api/admin/receiving-places?id=${encodeURIComponent(place.id)}`,
        { method: 'DELETE' },
      )
      const result = (await response.json()) as { success?: boolean; error?: string }
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? 'Could not delete receiving place.')
      }
      setToast('Receiving place removed.')
      await fetchPlaces()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete receiving place.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <main className="min-h-screen bg-[#090d16] text-slate-100">
      <Navbar />
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:py-9">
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
              Receiving Places
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Add, edit, reorder, or hide the free pickup &amp; receiving places shown to customers on the print order page.
            </p>
          </div>
          <span className="hidden size-11 items-center justify-center rounded-xl border border-violet-400/20 bg-violet-400/10 text-violet-300 sm:flex">
            <MapPin className="size-5" aria-hidden="true" />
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

        {/* Add New Receiving Place */}
        <section className="mb-6 rounded-2xl border border-white/[0.08] bg-[#101722] p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Plus className="size-4 text-teal-300" />
            Add New Receiving Place
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Free campus pickup/handoff locations appear directly on the customer order page (above &ldquo;Any Other Place&rdquo;).
          </p>
          <form onSubmit={handleAdd} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <input
              required
              type="text"
              maxLength={200}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="e.g. Receive from Amar Ekushey Hall Gate (9:00 PM - 9:30 PM)"
              className="h-10 min-w-0 flex-1 rounded-lg border border-white/[0.12] bg-[#0b111b] px-3.5 text-sm text-white placeholder:text-slate-600 outline-none focus:border-teal-300/60"
            />
            <button
              type="submit"
              disabled={isCreating || !newLabel.trim()}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-teal-300 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-teal-200 disabled:opacity-50"
            >
              {isCreating ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Adding…
                </>
              ) : (
                <>
                  <Plus className="size-4" />
                  Add Place
                </>
              )}
            </button>
          </form>
        </section>

        {/* Receiving Places List */}
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101722]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-semibold text-white">Configured Receiving Places</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                {places.filter((p) => p.isActive).length} active of {places.length} total
              </p>
            </div>
            <button
              type="button"
              onClick={() => void fetchPlaces()}
              className="rounded-lg border border-white/[0.08] bg-[#0b111b] px-3 py-1.5 text-xs text-slate-400 hover:text-white"
            >
              Refresh
            </button>
          </div>

          {isLoading ? (
            <div className="px-5 py-12 text-center text-sm text-slate-400">
              Loading receiving places…
            </div>
          ) : places.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-slate-400">
              No receiving places configured yet. Add one above.
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {places.map((place, index) => {
                const isEditing = editingId === place.id
                const isBusy = busyId === place.id

                return (
                  <li
                    key={place.id}
                    className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-white/[0.015] sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          disabled={index === 0 || isBusy}
                          onClick={() => void handleReorder(index, -1)}
                          aria-label="Move up"
                          className="rounded p-0.5 text-slate-500 hover:bg-white/[0.06] hover:text-white disabled:opacity-25"
                        >
                          <ArrowUp className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === places.length - 1 || isBusy}
                          onClick={() => void handleReorder(index, 1)}
                          aria-label="Move down"
                          className="rounded p-0.5 text-slate-500 hover:bg-white/[0.06] hover:text-white disabled:opacity-25"
                        >
                          <ArrowDown className="size-3.5" />
                        </button>
                      </div>

                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                            <input
                              type="text"
                              maxLength={200}
                              value={editingLabel}
                              onChange={(e) => setEditingLabel(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  void handleSaveEdit(place.id)
                                } else if (e.key === 'Escape') {
                                  setEditingId(null)
                                }
                              }}
                              autoFocus
                              className="h-9 min-w-0 flex-1 rounded-lg border border-teal-300/50 bg-[#0b111b] px-3 text-sm text-white outline-none"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveEdit(place.id)}
                                className="inline-flex h-9 items-center gap-1 rounded-lg bg-teal-300 px-3 text-xs font-semibold text-slate-950 hover:bg-teal-200 disabled:opacity-50"
                              >
                                <Check className="size-3.5" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/10 px-2.5 text-xs text-slate-400 hover:text-white"
                              >
                                <X className="size-3.5" />
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <p
                              className={cn(
                                'text-sm font-medium',
                                place.isActive ? 'text-slate-100' : 'text-slate-500 line-through',
                              )}
                            >
                              {place.label}
                            </p>
                            <span
                              className={cn(
                                'rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase',
                                place.isActive
                                  ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                                  : 'border-slate-500/30 bg-slate-500/10 text-slate-400',
                              )}
                            >
                              {place.isActive ? 'ACTIVE' : 'HIDDEN'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {!isEditing && (
                      <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-auto">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingId(place.id)
                            setEditingLabel(place.label)
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.09] bg-[#151e2b] px-2.5 text-xs text-slate-300 transition-colors hover:border-teal-300/30 hover:text-white disabled:opacity-50"
                        >
                          <Pencil className="size-3.5 text-teal-300" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleActive(place)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.09] bg-[#151e2b] px-2.5 text-xs text-slate-300 transition-colors hover:border-teal-300/30 hover:text-white disabled:opacity-50"
                        >
                          {place.isActive ? (
                            <>
                              <PauseCircle className="size-3.5 text-amber-300" />
                              Hide
                            </>
                          ) : (
                            <>
                              <PlayCircle className="size-3.5 text-emerald-300" />
                              Show
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(place)}
                          aria-label={`Delete ${place.label}`}
                          className="inline-flex size-8 items-center justify-center rounded-lg border border-white/[0.09] bg-[#151e2b] text-slate-400 transition-colors hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}
