'use client'

import type { UploadedPdf } from '@/components/dashboard/upload-zone'

let pendingTopsheetPdf: UploadedPdf | null = null

export function setPendingTopsheetPdf(pdf: UploadedPdf) {
  pendingTopsheetPdf = pdf
}

export function consumePendingTopsheetPdf(): UploadedPdf | null {
  const value = pendingTopsheetPdf
  pendingTopsheetPdf = null
  return value
}
