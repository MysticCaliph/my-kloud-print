'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowDownToLine,
  BookOpen,
  FileSpreadsheet,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { Navbar } from '@/components/Navbar'
import { Button } from '@/components/ui/button'
import {
  KUET_DEPARTMENTS,
  TEACHER_DESIGNATIONS,
  TERM_OPTIONS,
  YEAR_OPTIONS,
  formatDepartmentHeading,
} from '@/lib/kuet-departments'
import {
  DEFAULT_TOPSHEET_DATA,
  generateTopsheetPdfFile,
  type TopsheetFormData,
  type TopsheetTemplate,
} from '@/lib/topsheet-pdf'
import { setPendingTopsheetPdf } from '@/lib/topsheet-handoff'
import { useSupabaseAccount } from '@/lib/supabase/use-account'
import { cn } from '@/lib/utils'

const STORAGE_KEY = 'printkloud:topsheet-student-v1'

interface SavedStudentPrefs {
  departmentShort?: string
  studentName?: string
  studentRoll?: string
  studentGroup?: string
  studentSection?: string
  year?: string
  term?: string
}

function formatPreviewDate(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`
  return trimmed
}

function LiveA4Preview({ data }: { data: TopsheetFormData }) {
  const deptHeading = formatDepartmentHeading(data.departmentShort)
  const teacherDeptHeading = formatDepartmentHeading(data.teacherDepartmentShort)
  const secondTeacherDeptHeading = formatDepartmentHeading(data.secondTeacherDepartmentShort)

  return (
    <div className="mx-auto w-full max-w-[540px]">
      <div
        className="relative aspect-[210/297] w-full overflow-hidden rounded-lg border border-white/15 bg-white text-black shadow-2xl shadow-black/50"
        style={{ fontFamily: '"DejaVu Serif", Georgia, "Times New Roman", serif' }}
      >
        {data.template === 'sessional' ? (
          <div className="flex h-full flex-col px-[10.5%] pb-[7%] pt-[7.5%]">
            {/* Header: KUET Crest Left + Title Right */}
            <div className="flex items-center justify-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/kuet-logo.png"
                alt="KUET Crest"
                className="h-12 w-auto shrink-0 object-contain sm:h-14"
              />
              <div
                className="text-center leading-tight"
                style={{ fontFamily: '"Sketch Chalk", "DejaVu Serif", serif' }}
              >
                <p className="text-[15px] tracking-tight sm:text-[18px]">
                  Khulna University of
                </p>
                <p className="text-[15px] tracking-tight sm:text-[18px]">
                  Engineering{' '}
                  <span
                    className="font-normal"
                    style={{ fontFamily: '"Cabin Sketch", serif' }}
                  >
                    &amp;
                  </span>{' '}
                  Technology
                </p>
              </div>
            </div>

            {/* Boxed Heading */}
            <div className="mt-4 flex justify-center">
              <div className="border border-black px-5 py-0.5 text-[9.5px] font-bold tracking-wide uppercase sm:text-[10.5px]">
                {(data.sessionalHeading || 'SESSIONAL REPORT').toUpperCase()}
              </div>
            </div>

            {/* Underlined Fields */}
            <div className="mt-5 space-y-2.5 text-[8.8px] sm:text-[9.8px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate">{deptHeading}</span>
                <div className="flex shrink-0 items-baseline gap-1">
                  <span>Course No.</span>
                  <span
                    className="inline-block min-w-[60px] border-b border-black px-1 font-bold sm:min-w-[74px]"
                    style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}
                  >
                    {data.courseNo || '\u00A0'}
                  </span>
                </div>
              </div>

              <div className="flex items-baseline gap-1.5">
                <span className="shrink-0">Experiment No.</span>
                <span
                  className="inline-block w-[46%] border-b border-black px-1 font-bold"
                  style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}
                >
                  {data.experimentNo || '\u00A0'}
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="shrink-0">Name of the Experiment</span>
                  <span
                    className="min-w-0 flex-1 truncate border-b border-black px-1"
                    style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}
                  >
                    {data.experimentName || '\u00A0'}
                  </span>
                </div>
                <div className="w-full border-b border-black text-[9px] leading-none">
                  &nbsp;
                </div>
              </div>
            </div>

            {/* Remarks Box */}
            <div className="mt-4 flex-1 border border-black p-2">
              <p className="text-[9.5px] font-bold italic sm:text-[10.5px]">Remarks</p>
            </div>

            {/* Bottom Metadata — Strictly Aligned Labels, Colons & Values */}
            <div className="mt-5 grid grid-cols-2 items-end gap-2 text-[8.5px] sm:text-[9.5px]">
              <div className="space-y-1.5 pb-0.5">
                {[
                  ['Date of Performance', formatPreviewDate(data.dateOfPerformance)],
                  ['Date of Submission', formatPreviewDate(data.submissionDate)],
                ].map(([label, val]) => (
                  <div key={label} className="grid grid-cols-[96px_8px_1fr] items-baseline sm:grid-cols-[106px_8px_1fr]">
                    <span className="whitespace-nowrap">{label}</span>
                    <span>:</span>
                    <span
                      className="truncate"
                      style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}
                    >
                      {val}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 pl-2">
                {[
                  ['Name', data.studentName],
                  ['Roll No.', data.studentRoll],
                  ['Group No.', data.studentGroup],
                  ['Year', data.year],
                  ['Semester', data.term],
                ].map(([label, value]) => (
                  <div key={label} className="grid grid-cols-[54px_8px_1fr] items-baseline sm:grid-cols-[60px_8px_1fr]">
                    <span className="whitespace-nowrap">{label}</span>
                    <span>:</span>
                    <span
                      className="truncate"
                      style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}
                    >
                      {value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col px-[11%] pb-[8.5%] pt-[7%]">
            {/* Centered KUET Crest */}
            <div className="flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/kuet-logo.png"
                alt="KUET Crest"
                className="h-14 w-auto object-contain sm:h-16"
              />
            </div>

            {/* University Name */}
            <div
              className="mt-2.5 text-center leading-tight"
              style={{ fontFamily: '"Sketch Chalk", "DejaVu Serif", serif' }}
            >
              <p className="text-[18px] sm:text-[21px]">Khulna University of</p>
              <p className="text-[18px] sm:text-[21px]">
                Engineering{' '}
                <span
                  className="font-normal"
                  style={{ fontFamily: '"Cabin Sketch", serif' }}
                >
                  &amp;
                </span>{' '}
                Technology
              </p>
            </div>

            {/* Department Subtitle */}
            <p className="mt-3 text-center text-[10px] leading-snug sm:text-[11.5px]">
              {deptHeading}
            </p>

            {/* Strictly Aligned Course & Assignment Details */}
            <div className="mt-5 space-y-2 text-[9.5px] sm:text-[10.8px]">
              {[
                ['Course Title', data.courseTitle],
                ['Course No.', data.courseNo],
                ['Assignment No.', data.assignmentNo],
                ['Topic', data.topic],
                ['Submission Date', formatPreviewDate(data.submissionDate)],
              ].map(([label, val]) => (
                <div key={label} className="grid grid-cols-[94px_8px_1fr] items-baseline sm:grid-cols-[106px_8px_1fr]">
                  <span className="whitespace-nowrap">{label}</span>
                  <span>:</span>
                  <span
                    className="line-clamp-2"
                    style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}
                  >
                    {val}
                  </span>
                </div>
              ))}
            </div>

            {/* Submitted To | Submitted By Table — Uniform Left Alignment */}
            <div className="mt-auto grid min-h-[34%] grid-cols-2 border border-black text-[9px] sm:text-[10px]">
              <div className="border-r border-black p-2.5">
                <p className="font-bold sm:text-[11px]">Submitted To:</p>
                {data.teacherName && (
                  <div className="mt-2 leading-snug">
                    <p
                      className="font-bold"
                      style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}
                    >
                      {data.teacherName}
                    </p>
                    {data.teacherDesignation && (
                      <p style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}>
                        {data.teacherDesignation}
                      </p>
                    )}
                    <p style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}>
                      {teacherDeptHeading}
                    </p>
                    <p>KUET, Khulna</p>
                  </div>
                )}
                {data.secondTeacherName && (
                  <div className="mt-2.5 leading-snug">
                    <p
                      className="font-bold"
                      style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}
                    >
                      {data.secondTeacherName}
                    </p>
                    {data.secondTeacherDesignation && (
                      <p style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}>
                        {data.secondTeacherDesignation}
                      </p>
                    )}
                    <p style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}>
                      {secondTeacherDeptHeading}
                    </p>
                    <p>KUET, Khulna</p>
                  </div>
                )}
              </div>

              <div className="flex flex-col p-2.5 text-left">
                <p className="font-bold sm:text-[11px]">Submitted By:</p>
                <div className="mt-2 space-y-1">
                  {[
                    ['Name', data.studentName, true],
                    ['Roll', data.studentRoll, true],
                    ['Year', data.year, false],
                    ['Semester', data.term, false],
                    ...(data.studentSection ? [['Section', data.studentSection, false]] : []),
                    ...(data.studentGroup ? [['Group', data.studentGroup, false]] : []),
                  ].map(([label, value, isBold]) => (
                    <div
                      key={String(label)}
                      className="grid grid-cols-[48px_8px_1fr] items-baseline sm:grid-cols-[54px_8px_1fr]"
                    >
                      <span className="whitespace-nowrap">{String(label)}</span>
                      <span>:</span>
                      <span
                        className={cn('break-words', isBold && 'font-bold')}
                        style={{ fontFamily: '"Digital Strip", "DejaVu Serif", serif' }}
                      >
                        {String(value)}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[8.5px] leading-snug sm:text-[9.2px]">{deptHeading}</p>
              </div>
            </div>
          </div>
        )}

        {/* 30% Transparent PrintKloud Logo in Bottom-Right Corner */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/printkloud-watermark.png"
          alt="PrintKloud watermark"
          className="pointer-events-none absolute bottom-3 right-3 size-7 select-none object-contain opacity-30 sm:size-8"
        />
      </div>
    </div>
  )
}

const DRAFT_SESSION_KEY = 'printkloud:topsheet-draft:v1'

export function TopsheetBuilder() {
  const router = useRouter()
  const { account } = useSupabaseAccount()
  const [form, setForm] = useState<TopsheetFormData>(DEFAULT_TOPSHEET_DATA)
  const [showSecondTeacher, setShowSecondTeacher] = useState(false)
  const [isDraftHydrated, setIsDraftHydrated] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [isSendingToPrint, setIsSendingToPrint] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    try {
      const sessionRaw = sessionStorage.getItem(DRAFT_SESSION_KEY)
      if (sessionRaw) {
        const parsed = JSON.parse(sessionRaw) as {
          form?: Partial<TopsheetFormData>
          showSecondTeacher?: boolean
        }
        if (parsed?.form) {
          setForm((prev) => ({ ...prev, ...parsed.form }))
          if (typeof parsed.showSecondTeacher === 'boolean') {
            setShowSecondTeacher(parsed.showSecondTeacher)
          }
          setIsDraftHydrated(true)
          return
        }
      }

      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const saved = JSON.parse(raw) as SavedStudentPrefs
        setForm((prev) => ({
          ...prev,
          departmentShort: saved.departmentShort || prev.departmentShort,
          teacherDepartmentShort: saved.departmentShort || prev.teacherDepartmentShort,
          secondTeacherDepartmentShort: saved.departmentShort || prev.secondTeacherDepartmentShort,
          studentName: saved.studentName || prev.studentName,
          studentRoll: saved.studentRoll || prev.studentRoll,
          studentGroup: saved.studentGroup || prev.studentGroup,
          studentSection: saved.studentSection || prev.studentSection,
          year: saved.year || prev.year,
          term: saved.term || prev.term,
        }))
      }
    } catch {
      // Ignore storage read errors
    } finally {
      setIsDraftHydrated(true)
    }
  }, [])

  useEffect(() => {
    if (!isDraftHydrated) return
    try {
      sessionStorage.setItem(
        DRAFT_SESSION_KEY,
        JSON.stringify({ form, showSecondTeacher }),
      )
    } catch {
      // Ignore storage write errors
    }
  }, [isDraftHydrated, form, showSecondTeacher])

  useEffect(() => {
    if (!account?.name) return
    setForm((prev) => (prev.studentName ? prev : { ...prev, studentName: account.name }))
  }, [account?.name])

  function updateField<K extends keyof TopsheetFormData>(key: K, value: TopsheetFormData[K]) {
    setForm((prev) => {
      const next = { ...prev, [key]: value }
      if (
        key === 'departmentShort' ||
        key === 'studentName' ||
        key === 'studentRoll' ||
        key === 'studentGroup' ||
        key === 'studentSection' ||
        key === 'year' ||
        key === 'term'
      ) {
        try {
          const prefs: SavedStudentPrefs = {
            departmentShort: next.departmentShort,
            studentName: next.studentName,
            studentRoll: next.studentRoll,
            studentGroup: next.studentGroup,
            studentSection: next.studentSection,
            year: next.year,
            term: next.term,
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
        } catch {
          // Ignore storage write errors
        }
      }
      return next
    })
  }

  function switchTemplate(template: TopsheetTemplate) {
    setForm((prev) => ({ ...prev, template }))
  }

  function handleResetCourseFields() {
    setForm((prev) => ({
      ...prev,
      courseNo: '',
      courseTitle: '',
      experimentNo: '',
      experimentName: '',
      assignmentNo: '',
      topic: '',
      dateOfPerformance: '',
      submissionDate: '',
    }))
    setError(null)
  }

  async function handleDownloadPdf() {
    setError(null)
    setIsDownloading(true)
    try {
      const pdfFile = await generateTopsheetPdfFile(form)
      const url = URL.createObjectURL(pdfFile)
      const a = document.createElement('a')
      a.href = url
      a.download = pdfFile.name
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate topsheet PDF.')
    } finally {
      setIsDownloading(false)
    }
  }

  async function handlePrintTopsheet() {
    setError(null)
    setIsSendingToPrint(true)
    try {
      const pdfFile = await generateTopsheetPdfFile(form)
      setPendingTopsheetPdf({
        file: pdfFile,
        name: pdfFile.name,
        size: pdfFile.size,
        pageCount: 1,
      })
      router.push('/?from=topsheet')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not prepare topsheet for printing.')
      setIsSendingToPrint(false)
    }
  }

  const inputClass =
    'h-10 w-full rounded-lg border border-border bg-background/70 px-3 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/15'
  const selectClass =
    'h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/15'

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />

      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-7 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-primary">
              KUET · A4 READY
            </span>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              KUET Topsheet Generator
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Generate clean A4 Sessional Report and Assignment Cover pages for all 21 KUET departments—download free or print directly on PrintKloud.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetCourseFields}
            className="inline-flex h-9 items-center gap-1.5 self-start rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:self-auto"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Clear course fields
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {error}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
          {/* Left Column: Interactive Form */}
          <div className="flex flex-col gap-5">
            {/* Template Selector */}
            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold text-foreground">1. Choose Topsheet Style</h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => switchTemplate('sessional')}
                  className={cn(
                    'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all',
                    form.template === 'sessional'
                      ? 'border-primary bg-primary/10 ring-2 ring-primary/35'
                      : 'border-border bg-background/50 hover:border-muted-foreground/40',
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
                    <FileSpreadsheet className="size-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">Sessional Report</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Official KUET lab format with Remarks box
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => switchTemplate('assignment')}
                  className={cn(
                    'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all',
                    form.template === 'assignment'
                      ? 'border-primary bg-primary/10 ring-2 ring-primary/35'
                      : 'border-border bg-background/50 hover:border-muted-foreground/40',
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
                    <BookOpen className="size-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">Assignment Cover</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Classic KUET cover with Submitted To / By table
                    </p>
                  </div>
                </button>
              </div>
            </section>

            {/* Course & Report Information */}
            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold text-foreground">
                2. Course &amp; {form.template === 'sessional' ? 'Experiment' : 'Assignment'} Details
              </h2>

              <div className="mt-4 space-y-3.5">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                  <span>Department (KUET)</span>
                  <select
                    value={form.departmentShort}
                    onChange={(e) => {
                      const dept = e.target.value
                      updateField('departmentShort', dept)
                      setForm((prev) => ({
                        ...prev,
                        departmentShort: dept,
                        teacherDepartmentShort: prev.teacherName ? prev.teacherDepartmentShort : dept,
                      }))
                    }}
                    className={selectClass}
                  >
                    {KUET_DEPARTMENTS.map((dept) => (
                      <option key={dept.short} value={dept.short}>
                        {dept.short} — {dept.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                    <span>Course No.</span>
                    <input
                      type="text"
                      placeholder="e.g. IEM 1102 / CSE 2106"
                      value={form.courseNo}
                      onChange={(e) => updateField('courseNo', e.target.value)}
                      className={inputClass}
                    />
                  </label>

                  {form.template === 'sessional' ? (
                    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                      <span>Experiment No.</span>
                      <input
                        type="text"
                        placeholder="e.g. 01"
                        value={form.experimentNo}
                        onChange={(e) => updateField('experimentNo', e.target.value)}
                        className={inputClass}
                      />
                    </label>
                  ) : (
                    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                      <span>Assignment No.</span>
                      <input
                        type="text"
                        placeholder="e.g. 01"
                        value={form.assignmentNo}
                        onChange={(e) => updateField('assignmentNo', e.target.value)}
                        className={inputClass}
                      />
                    </label>
                  )}
                </div>

                {form.template === 'sessional' ? (
                  <>
                    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                      <span>Name of the Experiment</span>
                      <input
                        type="text"
                        placeholder="e.g. Verification of Ohm's Law and Kirchhoff's Laws"
                        value={form.experimentName}
                        onChange={(e) => updateField('experimentName', e.target.value)}
                        className={inputClass}
                      />
                    </label>

                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                        <span>Date of Performance</span>
                        <input
                          type="date"
                          value={form.dateOfPerformance}
                          onChange={(e) => updateField('dateOfPerformance', e.target.value)}
                          className={inputClass}
                        />
                      </label>

                      <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                        <span>Date of Submission</span>
                        <input
                          type="date"
                          value={form.submissionDate}
                          onChange={(e) => updateField('submissionDate', e.target.value)}
                          className={inputClass}
                        />
                      </label>
                    </div>
                  </>
                ) : (
                  <>
                    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                      <span>Course Title</span>
                      <input
                        type="text"
                        placeholder="e.g. Engineering Mechanics / Data Structures"
                        value={form.courseTitle}
                        onChange={(e) => updateField('courseTitle', e.target.value)}
                        className={inputClass}
                      />
                    </label>

                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                        <span>Topic / Title</span>
                        <input
                          type="text"
                          placeholder="e.g. Analysis of Inventory Control Models"
                          value={form.topic}
                          onChange={(e) => updateField('topic', e.target.value)}
                          className={inputClass}
                        />
                      </label>

                      <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                        <span>Submission Date</span>
                        <input
                          type="date"
                          value={form.submissionDate}
                          onChange={(e) => updateField('submissionDate', e.target.value)}
                          className={inputClass}
                        />
                      </label>
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* Submitted To (Assignment Cover Template Only) */}
            {form.template === 'assignment' && (
              <section className="rounded-xl border border-border bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-foreground">
                    3. Submitted To (Course Teacher)
                  </h2>
                  {!showSecondTeacher && (
                    <button
                      type="button"
                      onClick={() => setShowSecondTeacher(true)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <Plus className="size-3.5" />
                      Add 2nd Teacher
                    </button>
                  )}
                </div>

                <div className="mt-4 space-y-3.5">
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                      <span>Teacher Name</span>
                      <input
                        type="text"
                        placeholder="e.g. Dr. Md. Rahman"
                        value={form.teacherName}
                        onChange={(e) => updateField('teacherName', e.target.value)}
                        className={inputClass}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                      <span>Designation</span>
                      <select
                        value={form.teacherDesignation}
                        onChange={(e) => updateField('teacherDesignation', e.target.value)}
                        className={selectClass}
                      >
                        {TEACHER_DESIGNATIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                    <span>Teacher&apos;s Department</span>
                    <select
                      value={form.teacherDepartmentShort}
                      onChange={(e) => updateField('teacherDepartmentShort', e.target.value)}
                      className={selectClass}
                    >
                      {KUET_DEPARTMENTS.map((dept) => (
                        <option key={dept.short} value={dept.short}>
                          {dept.short} — {dept.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  {showSecondTeacher && (
                    <div className="space-y-3.5 rounded-lg border border-border/80 bg-background/40 p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground">2nd Teacher</span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowSecondTeacher(false)
                            updateField('secondTeacherName', '')
                          }}
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                          Remove
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                          <span>2nd Teacher Name</span>
                          <input
                            type="text"
                            placeholder="e.g. Md. Karim"
                            value={form.secondTeacherName}
                            onChange={(e) => updateField('secondTeacherName', e.target.value)}
                            className={inputClass}
                          />
                        </label>
                        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                          <span>Designation</span>
                          <select
                            value={form.secondTeacherDesignation}
                            onChange={(e) =>
                              updateField('secondTeacherDesignation', e.target.value)
                            }
                            className={selectClass}
                          >
                            {TEACHER_DESIGNATIONS.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                        <span>2nd Teacher&apos;s Department</span>
                        <select
                          value={form.secondTeacherDepartmentShort}
                          onChange={(e) =>
                            updateField('secondTeacherDepartmentShort', e.target.value)
                          }
                          className={selectClass}
                        >
                          {KUET_DEPARTMENTS.map((dept) => (
                            <option key={dept.short} value={dept.short}>
                              {dept.short} — {dept.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Submitted By (Student Details) */}
            <section className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  {form.template === 'assignment' ? '4.' : '3.'} Student Information
                </h2>
                <span className="text-[11px] text-muted-foreground">Auto-saved for next time</span>
              </div>

              <div className="mt-4 space-y-3.5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                    <span>Student Name</span>
                    <input
                      type="text"
                      placeholder="e.g. S.M. Waliur Rahman Hasan"
                      value={form.studentName}
                      onChange={(e) => updateField('studentName', e.target.value)}
                      className={inputClass}
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                    <span>Roll No.</span>
                    <input
                      type="text"
                      placeholder="e.g. 2511051"
                      value={form.studentRoll}
                      onChange={(e) => updateField('studentRoll', e.target.value)}
                      className={inputClass}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                    <span>Year</span>
                    <select
                      value={form.year}
                      onChange={(e) => updateField('year', e.target.value)}
                      className={selectClass}
                    >
                      {YEAR_OPTIONS.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                    <span>Semester</span>
                    <select
                      value={form.term}
                      onChange={(e) => updateField('term', e.target.value)}
                      className={selectClass}
                    >
                      {TERM_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                    <span>Group No.</span>
                    <input
                      type="text"
                      placeholder="e.g. A1"
                      value={form.studentGroup}
                      onChange={(e) => updateField('studentGroup', e.target.value)}
                      className={inputClass}
                    />
                  </label>

                  {form.template === 'assignment' && (
                    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                      <span>Section (Opt.)</span>
                      <input
                        type="text"
                        placeholder="e.g. A"
                        value={form.studentSection}
                        onChange={(e) => updateField('studentSection', e.target.value)}
                        className={inputClass}
                      />
                    </label>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Right Column: Live A4 Preview + Download & Print Actions */}
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">Live A4 Preview</h2>
                <span className="font-mono text-[11px] text-muted-foreground">
                  A4 (210 × 297 mm) · 1 Page
                </span>
              </div>

              <LiveA4Preview data={form} />

              <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleDownloadPdf()}
                  disabled={isDownloading || isSendingToPrint}
                  className="h-11 gap-2 font-semibold"
                >
                  {isDownloading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ArrowDownToLine className="size-4" />
                  )}
                  Download PDF
                </Button>

                <Button
                  type="button"
                  onClick={() => void handlePrintTopsheet()}
                  disabled={isDownloading || isSendingToPrint}
                  className="h-11 gap-2 font-semibold"
                >
                  {isSendingToPrint ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Printer className="size-4" />
                  )}
                  Print Topsheet (৳1.75)
                </Button>
              </div>

              <p className="text-center text-[11px] text-muted-foreground">
                Generates a print-ready A4 PDF with DejaVu Serif typography, KUET crest, and 30% PrintKloud corner mark.
              </p>
            </div>
          </aside>
        </div>
      </main>
    </div>
  )
}
