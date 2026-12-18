'use client'

import type { UploadedPdf } from '@/components/dashboard/upload-zone'
import type { PaperSize, PrintOptions, UploadMethod } from '@/lib/print'

export interface AppliedPromoState {
  code: string
  discountPercent: number
  maxUsesPerUser: number | null
  remainingUses: number | null
}

export interface PrintDraftFormState {
  uploadMethod: UploadMethod
  selectedPages: number[]
  manualPageCount: number
  deliveryOption: string
  customDeliveryAddress: string
  printingNotes: string
  options: PrintOptions
  promoInput: string
  appliedPromo: AppliedPromoState | null
}

export interface SubmittedJobSummary {
  userId?: string
  name: string
  total: number
  printCost: number
  deliveryFee: number
  paymentMethod: 'wallet' | 'delivery'
  token: string
  uploadMethod: UploadMethod
  paperSize: PaperSize
  printSide: 'single' | 'duplex'
  slidesPerPage: number
  pages: number
  copies: number
  customerName: string
  customerPhone: string
  deliveryOption: string
  deliveryAddress: string
  deliveryNotes: string
  jobId?: string
}

const DRAFT_FORM_KEY = 'printkloud:print-draft:v1'
const LAST_JOB_KEY = 'printkloud:last-job:v1'
const IDB_NAME = 'printkloud-drafts'
const IDB_VERSION = 1
const IDB_STORE = 'files'
const IDB_PDF_KEY = 'current-pdf'

interface StoredPdfRecord {
  file: Blob
  name: string
  size: number
  pageCount: number
}

// Layer 1: In-memory cache — survives Next.js SPA route navigation instantaneously (0ms),
// even for 50 MB PDFs or browsers where IndexedDB / sessionStorage is restricted.
let memoryDraftForm: PrintDraftFormState | null = null
let memoryDraftPdf: UploadedPdf | null = null
let memoryLastJob: SubmittedJobSummary | null = null

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null)
  }

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(IDB_NAME, IDB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE)
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export function loadPrintDraftForm(): PrintDraftFormState | null {
  if (memoryDraftForm) return memoryDraftForm
  if (typeof window === 'undefined') return null

  try {
    const raw = window.sessionStorage.getItem(DRAFT_FORM_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PrintDraftFormState>
    if (!parsed || typeof parsed !== 'object') return null

    const uploadMethod: UploadMethod =
      parsed.uploadMethod === 'WHATSAPP' || parsed.uploadMethod === 'TELEGRAM'
        ? parsed.uploadMethod
        : 'DIRECT'

    const options: PrintOptions = {
      color: 'bw',
      paperSize: parsed.options?.paperSize === 'Legal' ? 'Legal' : 'A4',
      side: parsed.options?.side === 'duplex' ? 'duplex' : 'single',
      slidesPerPage:
        parsed.options?.slidesPerPage === 2 ||
        parsed.options?.slidesPerPage === 4 ||
        parsed.options?.slidesPerPage === 6
          ? parsed.options.slidesPerPage
          : 1,
      copies:
        typeof parsed.options?.copies === 'number' &&
        Number.isFinite(parsed.options.copies) &&
        parsed.options.copies >= 1
          ? Math.floor(parsed.options.copies)
          : 1,
    }

    const restored: PrintDraftFormState = {
      uploadMethod,
      selectedPages: Array.isArray(parsed.selectedPages)
        ? parsed.selectedPages.filter((p): p is number => typeof p === 'number' && p >= 1)
        : [],
      manualPageCount:
        typeof parsed.manualPageCount === 'number' &&
        Number.isFinite(parsed.manualPageCount) &&
        parsed.manualPageCount >= 1
          ? Math.floor(parsed.manualPageCount)
          : 1,
      deliveryOption: typeof parsed.deliveryOption === 'string' ? parsed.deliveryOption : '',
      customDeliveryAddress:
        typeof parsed.customDeliveryAddress === 'string' ? parsed.customDeliveryAddress : '',
      printingNotes: typeof parsed.printingNotes === 'string' ? parsed.printingNotes : '',
      options,
      promoInput: typeof parsed.promoInput === 'string' ? parsed.promoInput : '',
      appliedPromo:
        parsed.appliedPromo &&
        typeof parsed.appliedPromo.code === 'string' &&
        typeof parsed.appliedPromo.discountPercent === 'number'
          ? {
              code: parsed.appliedPromo.code,
              discountPercent: parsed.appliedPromo.discountPercent,
              maxUsesPerUser: parsed.appliedPromo.maxUsesPerUser ?? null,
              remainingUses: parsed.appliedPromo.remainingUses ?? null,
            }
          : null,
    }

    memoryDraftForm = restored
    return restored
  } catch {
    return null
  }
}

export function savePrintDraftForm(draft: PrintDraftFormState): void {
  memoryDraftForm = draft
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(DRAFT_FORM_KEY, JSON.stringify(draft))
  } catch {
    // Ignore storage quota / privacy errors; in-memory cache remains active
  }
}

export function getMemoryDraftPdf(): UploadedPdf | null {
  return memoryDraftPdf
}

export async function loadDraftPdf(): Promise<UploadedPdf | null> {
  if (memoryDraftPdf) return memoryDraftPdf

  const db = await openDraftDb()
  if (!db) return null

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const store = tx.objectStore(IDB_STORE)
      const req = store.get(IDB_PDF_KEY)

      req.onsuccess = () => {
        const record = req.result as StoredPdfRecord | undefined
        if (!record || !record.file || typeof record.name !== 'string') {
          resolve(null)
          return
        }

        const fileObj =
          record.file instanceof File
            ? record.file
            : new File([record.file], record.name, {
                type: record.file.type || 'application/pdf',
              })

        const restored: UploadedPdf = {
          file: fileObj,
          name: record.name,
          size: typeof record.size === 'number' ? record.size : fileObj.size,
          pageCount: typeof record.pageCount === 'number' && record.pageCount >= 1 ? record.pageCount : 1,
        }
        memoryDraftPdf = restored
        resolve(restored)
      }
      req.onerror = () => resolve(null)
      tx.oncomplete = () => db.close()
      tx.onabort = () => db.close()
    } catch {
      db.close()
      resolve(null)
    }
  })
}

export async function saveDraftPdf(pdf: UploadedPdf | null): Promise<void> {
  memoryDraftPdf = pdf

  const db = await openDraftDb()
  if (!db) return

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      const store = tx.objectStore(IDB_STORE)
      if (pdf) {
        const record: StoredPdfRecord = {
          file: pdf.file,
          name: pdf.name,
          size: pdf.size,
          pageCount: pdf.pageCount,
        }
        store.put(record, IDB_PDF_KEY)
      } else {
        store.delete(IDB_PDF_KEY)
      }
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
      tx.onabort = () => {
        db.close()
        resolve()
      }
    } catch {
      db.close()
      resolve()
    }
  })
}

export function loadLastSubmittedJob(): SubmittedJobSummary | null {
  if (memoryLastJob) return memoryLastJob
  if (typeof window === 'undefined') return null

  try {
    const raw = window.sessionStorage.getItem(LAST_JOB_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SubmittedJobSummary
    if (!parsed || typeof parsed.token !== 'string') return null
    memoryLastJob = parsed
    return parsed
  } catch {
    return null
  }
}

export function saveLastSubmittedJob(job: SubmittedJobSummary | null): void {
  memoryLastJob = job
  if (typeof window === 'undefined') return
  try {
    if (job) {
      window.sessionStorage.setItem(LAST_JOB_KEY, JSON.stringify(job))
    } else {
      window.sessionStorage.removeItem(LAST_JOB_KEY)
    }
  } catch {
    // Ignore storage errors
  }
}

export async function clearPrintDraft(): Promise<void> {
  memoryDraftForm = null
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(DRAFT_FORM_KEY)
    } catch {
      // Ignore storage errors
    }
  }
  await saveDraftPdf(null)
}
