import type { Metadata } from 'next'
import { TopsheetBuilder } from '@/components/topsheet/topsheet-builder'

export const metadata: Metadata = {
  title: 'KUET Topsheet Generator | PrintKloud',
  description:
    'Generate free, print-ready KUET Sessional Report and Assignment cover pages for all 21 departments and print directly on PrintKloud.',
}

export default function TopsheetPage() {
  return <TopsheetBuilder />
}
