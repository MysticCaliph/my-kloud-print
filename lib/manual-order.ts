import {
  calculateDeliveryFeePoisha,
  calculatePrintCostPoisha,
  normalizeSlidesPerPage,
  type PaperSize,
} from '@/lib/print'

export type ManualPaperSize = 'A4' | 'LEGAL'
export type ManualPrintSide = 'SINGLE' | 'DUPLEX'

export function calculateManualOrderCostPoisha(
  paperSize: ManualPaperSize,
  side: ManualPrintSide,
  totalPages: number,
  copies: number,
  deliveryOption?: string | null,
  slidesPerPage: number = 1,
) {
  const normalizedPaper: PaperSize = paperSize === 'LEGAL' ? 'Legal' : 'A4'
  const nUp = normalizeSlidesPerPage(slidesPerPage)
  const printPoisha = calculatePrintCostPoisha(totalPages, normalizedPaper, side, copies, nUp)
  const deliveryPoisha = calculateDeliveryFeePoisha(totalPages, copies, deliveryOption, nUp)
  return printPoisha + deliveryPoisha
}
