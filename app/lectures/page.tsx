import type { Metadata } from 'next'
import { LecturesLibrary } from '@/components/lectures/lectures-library'

export const metadata: Metadata = {
  title: 'Class Lectures Library — PrintKloud',
  description:
    'Browse pre-uploaded KUET class lectures and slides, preview PDFs online, and order printed copies instantly without uploading.',
}

export default function LecturesPage() {
  return <LecturesLibrary />
}
