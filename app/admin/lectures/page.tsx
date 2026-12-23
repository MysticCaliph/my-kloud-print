'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  FolderPlus,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { Navbar } from '@/components/Navbar'
import { formatFileSize } from '@/lib/print'
import type { LectureFileItem, LectureTopicGroup } from '@/lib/lectures'
import { cn } from '@/lib/utils'

interface AdminLectureSettings {
  hasBotToken: boolean
  maskedBotToken: string | null
  botUsername: string | null
  chatId: string | null
  chatTitle: string | null
  lastSeenChatId: string | null
  lastSeenChatTitle: string | null
  webhookUrl: string | null
  webhookConnected: boolean
  webhookConnectedAt: string | null
  pendingUpdateCount: number
  lastWebhookError: string | null
  canReadAllGroupMessages?: boolean
  botChatStatus?: string | null
  botIsAdmin?: boolean
  canReceiveGroupFiles?: boolean
}

export default function AdminLecturesPage() {
  const [settings, setSettings] = useState<AdminLectureSettings | null>(null)
  const [topics, setTopics] = useState<LectureTopicGroup[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  // Telegram settings form
  const [chatIdInput, setChatIdInput] = useState('')
  const [botTokenInput, setBotTokenInput] = useState('')
  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const [isConnectingWebhook, setIsConnectingWebhook] = useState(false)

  // New topic form
  const [newCourseName, setNewCourseName] = useState('')
  const [isCreatingTopic, setIsCreatingTopic] = useState(false)

  // Direct admin PDF upload form
  const [uploadTopicId, setUploadTopicId] = useState('')
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploadCaption, setUploadCaption] = useState('')
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Inline editing states
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null)
  const [editingTopicName, setEditingTopicName] = useState('')
  const [editingFileId, setEditingFileId] = useState<string | null>(null)
  const [editingFileTitle, setEditingFileTitle] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const fetchAdminLectures = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/lectures', { cache: 'no-store' })
      const data = (await res.json()) as {
        success?: boolean
        settings?: AdminLectureSettings
        topics?: LectureTopicGroup[]
        error?: string
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not load lecture library settings.')
      }
      setSettings(data.settings ?? null)
      setTopics(data.topics ?? [])
      if (data.settings?.chatId) {
        setChatIdInput(data.settings.chatId)
      }
      if (data.topics && data.topics.length > 0) {
        setUploadTopicId((prev) => prev || data.topics![0].id)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load lecture library settings.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchAdminLectures()
  }, [fetchAdminLectures])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 4500)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function handleConnectWebhook() {
    setError(null)
    setToast(null)
    setIsConnectingWebhook(true)
    try {
      const res = await fetch('/api/admin/lectures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'connect_webhook',
          origin: window.location.origin,
        }),
      })
      const data = (await res.json()) as { success?: boolean; webhookUrl?: string; error?: string }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not connect Telegram webhook.')
      }
      setToast(`Webhook connected to ${data.webhookUrl}`)
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect Telegram webhook.')
    } finally {
      setIsConnectingWebhook(false)
    }
  }

  async function handleSaveSettings(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setToast(null)
    setIsSavingSettings(true)
    try {
      const res = await fetch('/api/admin/lectures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_settings',
          chatId: chatIdInput.trim(),
          botToken: botTokenInput.trim() || undefined,
        }),
      })
      const data = (await res.json()) as {
        success?: boolean
        chatTitle?: string | null
        error?: string
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not update Telegram settings.')
      }
      setBotTokenInput('')
      setToast(
        `Saved Telegram group${data.chatTitle ? ` "${data.chatTitle}"` : ''} successfully.`,
      )
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update Telegram settings.')
    } finally {
      setIsSavingSettings(false)
    }
  }

  async function handleCreateTopic(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const clean = newCourseName.trim()
    if (!clean) return
    setError(null)
    setToast(null)
    setIsCreatingTopic(true)
    try {
      const res = await fetch('/api/admin/lectures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_topic', courseName: clean }),
      })
      const data = (await res.json()) as {
        success?: boolean
        topic?: { id: string; course_name: string }
        error?: string
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not create course topic.')
      }
      setNewCourseName('')
      if (data.topic?.id) setUploadTopicId(data.topic.id)
      setToast(`Created course topic "${clean}" in Telegram and website library.`)
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create course topic.')
    } finally {
      setIsCreatingTopic(false)
    }
  }

  async function handleDirectUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!uploadFile || !uploadTopicId) {
      setError('Choose a course topic and a PDF file to upload.')
      return
    }
    setError(null)
    setToast(null)
    setIsUploading(true)
    try {
      const formData = new FormData()
      formData.append('topicId', uploadTopicId)
      formData.append('file', uploadFile, uploadFile.name)
      if (uploadTitle.trim()) formData.append('title', uploadTitle.trim())
      if (uploadCaption.trim()) formData.append('caption', uploadCaption.trim())

      const res = await fetch('/api/admin/lectures', {
        method: 'POST',
        body: formData,
      })
      const data = (await res.json()) as {
        success?: boolean
        file?: { title: string; page_count: number }
        error?: string
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not upload lecture PDF.')
      }
      setUploadFile(null)
      setUploadTitle('')
      setUploadCaption('')
      if (fileInputRef.current) fileInputRef.current.value = ''
      setToast(
        `Uploaded "${data.file?.title || uploadFile.name}" (${data.file?.page_count ?? '?'} pages) to Telegram & library!`,
      )
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload lecture PDF.')
    } finally {
      setIsUploading(false)
    }
  }

  async function handleRenameTopic(topicId: string) {
    const clean = editingTopicName.trim()
    if (!clean) return
    setBusyId(topicId)
    setError(null)
    try {
      const res = await fetch('/api/admin/lectures', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'topic', id: topicId, courseName: clean }),
      })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not rename topic.')
      setEditingTopicId(null)
      setToast(`Renamed course to "${clean}".`)
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename topic.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleToggleTopic(topic: LectureTopicGroup) {
    setBusyId(topic.id)
    setError(null)
    try {
      const res = await fetch('/api/admin/lectures', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'topic', id: topic.id, isActive: !topic.isActive }),
      })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not update visibility.')
      setToast(
        `"${topic.courseName}" is now ${!topic.isActive ? 'visible' : 'hidden'} to students.`,
      )
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update topic visibility.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteTopic(topic: LectureTopicGroup) {
    const confirmed = window.confirm(
      `Remove course "${topic.courseName}" and all ${topic.files.length} lecture files from the website library?`,
    )
    if (!confirmed) return
    setBusyId(topic.id)
    setError(null)
    try {
      const res = await fetch(`/api/admin/lectures?target=topic&id=${encodeURIComponent(topic.id)}`, {
        method: 'DELETE',
      })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not delete topic.')
      setToast(`Deleted course "${topic.courseName}" from website library.`)
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete topic.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleRenameFile(fileId: string) {
    const clean = editingFileTitle.trim()
    if (!clean) return
    setBusyId(fileId)
    setError(null)
    try {
      const res = await fetch('/api/admin/lectures', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'file', id: fileId, title: clean }),
      })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not rename file.')
      setEditingFileId(null)
      setToast(`Renamed lecture to "${clean}".`)
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename file.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleToggleFile(file: LectureFileItem) {
    setBusyId(file.id)
    setError(null)
    try {
      const res = await fetch('/api/admin/lectures', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'file', id: file.id, isActive: !file.isActive }),
      })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not update file.')
      setToast(`"${file.title}" is now ${!file.isActive ? 'visible' : 'hidden'}.`)
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update file visibility.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleRefreshPages(file: LectureFileItem) {
    setBusyId(file.id)
    setError(null)
    try {
      const res = await fetch('/api/admin/lectures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'refresh_pages', fileId: file.id }),
      })
      const data = (await res.json()) as {
        success?: boolean
        pageCount?: number
        error?: string
      }
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not verify page count.')
      setToast(`Verified "${file.title}": ${data.pageCount} pages.`)
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify page count.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteFile(file: LectureFileItem) {
    const confirmed = window.confirm(`Remove "${file.title}" from the website lecture library?`)
    if (!confirmed) return
    setBusyId(file.id)
    setError(null)
    try {
      const res = await fetch(`/api/admin/lectures?target=file&id=${encodeURIComponent(file.id)}`, {
        method: 'DELETE',
      })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not delete lecture file.')
      setToast(`Removed "${file.title}" from library.`)
      await fetchAdminLectures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete lecture file.')
    } finally {
      setBusyId(null)
    }
  }

  const totalFiles = topics.reduce((sum, t) => sum + t.files.length, 0)

  return (
    <main className="min-h-screen bg-[#090d16] text-slate-100">
      <Navbar />
      <div className="mx-auto max-w-6xl px-4 py-7 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="mb-7 flex flex-col gap-4 border-b border-white/[0.07] pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to Admin Dashboard
            </Link>
            <h1 className="mt-2 flex items-center gap-2.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">
              <BookOpen className="size-6 text-teal-300" aria-hidden="true" />
              Class Lectures &amp; Telegram Sync
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Upload PDFs in your Telegram Forum Topics — each topic becomes a course on{' '}
              <Link href="/lectures" className="text-teal-200 underline underline-offset-4">
                /lectures
              </Link>{' '}
              with live PDF preview and instant zero-upload printing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void fetchAdminLectures()}
              disabled={isLoading}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 text-sm font-medium text-slate-200 hover:bg-white/[0.08]"
            >
              <RefreshCw className={cn('size-4', isLoading && 'animate-spin')} />
              Refresh
            </button>
            <Link
              href="/lectures"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-teal-300/25 bg-teal-300/10 px-3.5 text-sm font-medium text-teal-100 hover:bg-teal-300/20"
            >
              <Eye className="size-4" />
              View Student Page
            </Link>
          </div>
        </header>

        {toast && (
          <div
            role="status"
            className="mb-6 flex items-center gap-2.5 rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200"
          >
            <CheckCircle2 className="size-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        {/* Telegram Connection Card */}
        <section className="mb-7 rounded-2xl border border-white/[0.07] bg-[#101722] p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">Telegram Group &amp; Bot Sync</h2>
              <p className="mt-1 text-xs text-slate-400">
                Bot:{' '}
                <span className="font-mono text-teal-200">
                  {settings?.botUsername ? `@${settings.botUsername}` : settings?.maskedBotToken || 'Not set'}
                </span>{' '}
                · Group:{' '}
                <span className="font-medium text-slate-200">
                  {settings?.chatTitle || 'Not connected'}
                </span>{' '}
                {settings?.chatId && (
                  <span className="font-mono text-slate-400">({settings.chatId})</span>
                )}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium',
                    settings?.webhookConnected
                      ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                      : 'border-amber-400/30 bg-amber-400/10 text-amber-300',
                  )}
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      settings?.webhookConnected ? 'bg-emerald-400' : 'bg-amber-400',
                    )}
                  />
                  {settings?.webhookConnected ? 'Auto-Sync Webhook Active' : 'Webhook Not Connected'}
                </span>
                {settings?.webhookUrl && (
                  <span className="truncate font-mono text-[11px] text-slate-500">
                    {settings.webhookUrl}
                  </span>
                )}
              </div>
              {settings?.lastWebhookError && (
                <p className="mt-2 text-xs text-amber-300">
                  Last Telegram webhook notice: {settings.lastWebhookError}
                </p>
              )}
              {settings?.hasBotToken && settings?.chatId && settings?.canReceiveGroupFiles === false && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-amber-400/35 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100"
                >
                  <p className="font-semibold text-amber-200">
                    Action required in Telegram: Bot cannot see uploaded PDFs yet
                  </p>
                  <p className="mt-1 text-amber-100/90">
                    <span className="font-mono">
                      @{settings.botUsername || 'your_bot'}
                    </span>{' '}
                    is currently a regular <span className="font-mono">{settings.botChatStatus || 'member'}</span>{' '}
                    with Group Privacy ON, so Telegram hides group file uploads from the webhook.
                    Promote it to <strong>Administrator</strong> in{' '}
                    <strong>{settings.chatTitle || 'your Telegram group'}</strong> (enable{' '}
                    <em>Manage Topics</em> too), then re-upload or forward your PDFs so they sync.
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleConnectWebhook()}
              disabled={isConnectingWebhook || !settings?.hasBotToken}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-teal-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-teal-400 disabled:opacity-50"
            >
              {isConnectingWebhook ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Link2 className="size-4" />
              )}
              {settings?.webhookConnected ? 'Reconnect Webhook' : 'Connect Auto-Sync Webhook'}
            </button>
          </div>

          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="mt-5 grid gap-3 border-t border-white/[0.06] pt-4 sm:grid-cols-[1fr_1fr_auto]"
          >
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              <span>Telegram Supergroup ID (with Topics enabled)</span>
              <input
                type="text"
                value={chatIdInput}
                onChange={(e) => setChatIdInput(e.target.value)}
                placeholder="-1005766412533"
                className="h-10 rounded-lg border border-white/10 bg-[#090d16] px-3 font-mono text-sm text-white outline-none focus:border-teal-400"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              <span>Update Bot Token (leave blank to keep current)</span>
              <input
                type="password"
                value={botTokenInput}
                onChange={(e) => setBotTokenInput(e.target.value)}
                placeholder={settings?.maskedBotToken || 'Paste Telegram bot token'}
                className="h-10 rounded-lg border border-white/10 bg-[#090d16] px-3 font-mono text-sm text-white outline-none focus:border-teal-400"
              />
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={isSavingSettings}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.06] px-4 text-sm font-medium text-white hover:bg-white/[0.12] disabled:opacity-50 sm:w-auto"
              >
                {isSavingSettings && <Loader2 className="size-4 animate-spin" />}
                Save Settings
              </button>
            </div>
          </form>

          <div className="mt-4 rounded-xl border border-white/[0.06] bg-[#090d16]/70 p-3.5 text-xs leading-relaxed text-slate-400">
            <strong className="text-slate-200">How Telegram Topic Sync works:</strong> Create any
            Topic in your Telegram group <span className="text-slate-200">{settings?.chatTitle || '-1005766412533'}</span>{' '}
            named after the course (e.g. <span className="font-mono text-teal-200">CSE 2101 - Data Structures</span>)
            and upload PDF files inside that topic. Make sure <span className="font-mono text-teal-200">@{settings?.botUsername || 'pdfkloudbot'}</span>{' '}
            is an <strong className="text-slate-200">Administrator</strong> in the group (so Telegram sends topic &amp; PDF updates). PDFs up to 20 MB automatically detect exact page counts and appear live on <span className="font-mono">/lectures</span>!
          </div>
        </section>

        {/* Create Topic + Direct Upload Row */}
        <div className="mb-7 grid gap-5 lg:grid-cols-2">
          {/* Create Course Topic */}
          <form
            onSubmit={(e) => void handleCreateTopic(e)}
            className="rounded-2xl border border-white/[0.07] bg-[#101722] p-5"
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <FolderPlus className="size-4 text-teal-300" />
              Create New Course Topic
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Creates a real Forum Topic inside your Telegram group and adds it to the website immediately.
            </p>
            <div className="mt-4 flex gap-2">
              <input
                type="text"
                required
                value={newCourseName}
                onChange={(e) => setNewCourseName(e.target.value)}
                placeholder="e.g., ME 1201 - Engineering Mechanics"
                className="h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#090d16] px-3 text-sm text-white outline-none focus:border-teal-400"
              />
              <button
                type="submit"
                disabled={isCreatingTopic}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-teal-500 px-4 text-sm font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
              >
                {isCreatingTopic ? <Loader2 className="size-4 animate-spin" /> : 'Create'}
              </button>
            </div>
          </form>

          {/* Direct Upload PDF into a Course Topic */}
          <form
            onSubmit={(e) => void handleDirectUpload(e)}
            className="rounded-2xl border border-white/[0.07] bg-[#101722] p-5"
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Upload className="size-4 text-sky-300" />
              Upload Lecture PDF from Web (Syncs to Telegram)
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Optional shortcut: upload a PDF (max 20 MB) here and it is pushed to the selected Telegram Topic automatically.
            </p>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              <select
                value={uploadTopicId}
                onChange={(e) => setUploadTopicId(e.target.value)}
                required
                className="h-10 rounded-lg border border-white/10 bg-[#090d16] px-3 text-sm text-white outline-none focus:border-teal-400"
              >
                <option value="">Select course topic…</option>
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.courseName}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Lecture title (optional)"
                className="h-10 rounded-lg border border-white/10 bg-[#090d16] px-3 text-sm text-white outline-none focus:border-teal-400"
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="min-w-0 flex-1 text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-xs file:font-medium file:text-white hover:file:bg-white/15"
              />
              <button
                type="submit"
                disabled={isUploading || !uploadFile || !uploadTopicId}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                {isUploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                Upload PDF
              </button>
            </div>
          </form>
        </div>

        {/* Courses & Lecture Files List */}
        <section className="rounded-2xl border border-white/[0.07] bg-[#101722] p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">
                Synced Courses &amp; Lecture Files
              </h2>
              <p className="text-xs text-slate-400">
                {topics.length} {topics.length === 1 ? 'course' : 'courses'} · {totalFiles}{' '}
                {totalFiles === 1 ? 'PDF file' : 'PDF files'}
              </p>
            </div>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="size-6 animate-spin text-teal-300" />
            </div>
          ) : topics.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-12 text-center text-sm text-slate-400">
              No courses synced yet. Create a course topic above or upload a PDF inside any topic in your Telegram group!
            </div>
          ) : (
            <div className="space-y-5">
              {topics.map((topic) => (
                <div
                  key={topic.id}
                  className={cn(
                    'rounded-xl border p-4',
                    topic.isActive
                      ? 'border-white/[0.08] bg-[#090d16]/70'
                      : 'border-white/[0.05] bg-[#090d16]/30 opacity-65',
                  )}
                >
                  {/* Topic Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
                    {editingTopicId === topic.id ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          type="text"
                          value={editingTopicName}
                          onChange={(e) => setEditingTopicName(e.target.value)}
                          className="h-9 flex-1 rounded-lg border border-teal-400/50 bg-[#101722] px-3 text-sm text-white outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameTopic(topic.id)}
                          disabled={busyId === topic.id}
                          className="inline-flex size-9 items-center justify-center rounded-lg bg-teal-500 text-slate-950"
                          aria-label="Save course name"
                        >
                          <Check className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTopicId(null)}
                          className="inline-flex size-9 items-center justify-center rounded-lg border border-white/10 text-slate-300"
                          aria-label="Cancel rename"
                        >
                          <X className="size-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-white">{topic.courseName}</h3>
                        <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-slate-400">
                          Thread #{topic.telegramThreadId}
                        </span>
                        <span className="rounded-md bg-teal-400/10 px-2 py-0.5 font-mono text-[10px] text-teal-200">
                          {topic.files.length} files
                        </span>
                        {!topic.isActive && (
                          <span className="rounded-md bg-amber-400/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                            Hidden
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTopicId(topic.id)
                          setEditingTopicName(topic.courseName)
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 px-2.5 text-xs text-slate-300 hover:bg-white/[0.06]"
                      >
                        <Pencil className="size-3" />
                        Rename
                      </button>
                      <button
                        type="button"
                        disabled={busyId === topic.id}
                        onClick={() => void handleToggleTopic(topic)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 px-2.5 text-xs text-slate-300 hover:bg-white/[0.06]"
                      >
                        {topic.isActive ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                        {topic.isActive ? 'Hide' : 'Show'}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === topic.id}
                        onClick={() => void handleDeleteTopic(topic)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-400/20 bg-rose-400/10 px-2.5 text-xs text-rose-300 hover:bg-rose-400/20"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </div>
                  </div>

                  {/* Files inside this Topic */}
                  {topic.files.length === 0 ? (
                    <p className="pt-3 text-xs text-slate-500">
                      No PDFs uploaded in this topic yet.
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-white/[0.05]">
                      {topic.files.map((file) => (
                        <li
                          key={file.id}
                          className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <FileText className="size-4 shrink-0 text-rose-300" />
                            {editingFileId === file.id ? (
                              <div className="flex flex-1 items-center gap-1.5">
                                <input
                                  type="text"
                                  value={editingFileTitle}
                                  onChange={(e) => setEditingFileTitle(e.target.value)}
                                  className="h-8 flex-1 rounded-md border border-teal-400/50 bg-[#101722] px-2.5 text-xs text-white outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleRenameFile(file.id)}
                                  className="inline-flex size-8 items-center justify-center rounded-md bg-teal-500 text-slate-950"
                                >
                                  <Check className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingFileId(null)}
                                  className="inline-flex size-8 items-center justify-center rounded-md border border-white/10 text-slate-300"
                                >
                                  <X className="size-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-slate-100">
                                  {file.title}
                                  {!file.isActive && (
                                    <span className="ml-2 rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                                      Hidden
                                    </span>
                                  )}
                                </p>
                                <p className="truncate font-mono text-[11px] text-slate-500">
                                  {file.originalFilename} ·{' '}
                                  {file.pageCount ? `${file.pageCount} pages` : 'Pages pending'} ·{' '}
                                  {formatFileSize(file.fileSizeBytes)}
                                </p>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <a
                              href={`/api/lectures/${file.id}/preview`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-[11px] text-slate-300 hover:bg-white/[0.06]"
                            >
                              <Eye className="size-3" />
                              Preview
                            </a>
                            <button
                              type="button"
                              disabled={busyId === file.id}
                              onClick={() => void handleRefreshPages(file)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-[11px] text-slate-300 hover:bg-white/[0.06]"
                              title="Re-read PDF page count from Telegram"
                            >
                              <RefreshCw className={cn('size-3', busyId === file.id && 'animate-spin')} />
                              Pages
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFileId(file.id)
                                setEditingFileTitle(file.title)
                              }}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-[11px] text-slate-300 hover:bg-white/[0.06]"
                            >
                              <Pencil className="size-3" />
                            </button>
                            <button
                              type="button"
                              disabled={busyId === file.id}
                              onClick={() => void handleToggleFile(file)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-[11px] text-slate-300 hover:bg-white/[0.06]"
                            >
                              {file.isActive ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === file.id}
                              onClick={() => void handleDeleteFile(file)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-400/20 bg-rose-400/10 px-2 text-[11px] text-rose-300 hover:bg-rose-400/20"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
