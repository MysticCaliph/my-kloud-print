export interface LectureFileItem {
  id: string
  topicId: string
  courseName: string
  title: string
  originalFilename: string
  caption: string | null
  fileSizeBytes: number
  pageCount: number | null
  isActive: boolean
  createdAt: string
}

export interface LectureTopicGroup {
  id: string
  telegramThreadId: number
  courseName: string
  isActive: boolean
  sortOrder: number
  createdAt: string
  files: LectureFileItem[]
}

/** Converts a raw PDF filename like "Ch_03-Thermodynamics_Slides.pdf" into a clean display title. */
export function cleanLectureTitle(filename: string, caption?: string | null): string {
  const trimmedCaption = caption?.trim()
  if (trimmedCaption && trimmedCaption.length <= 120 && !trimmedCaption.includes('\n')) {
    return trimmedCaption
  }
  const withoutExt = filename.replace(/\.pdf$/i, '')
  const cleaned = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return cleaned || 'Lecture Notes'
}

export function maskSecretToken(token: string | null | undefined): string | null {
  if (!token) return null
  const trimmed = token.trim()
  if (trimmed.length <= 10) return '••••••••'
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`
}
