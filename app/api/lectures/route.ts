import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import type { LectureFileItem, LectureTopicGroup } from '@/lib/lectures'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const supabaseAdmin = createSupabaseAdminClient()

    const [{ data: topicsData, error: topicsError }, { data: filesData, error: filesError }] =
      await Promise.all([
        supabaseAdmin
          .from('lecture_topics')
          .select('id, telegram_thread_id, course_name, is_active, sort_order, created_at')
          .eq('is_active', true)
          .order('sort_order', { ascending: true })
          .order('course_name', { ascending: true }),
        supabaseAdmin
          .from('lecture_files')
          .select(
            'id, topic_id, title, original_filename, caption, file_size_bytes, page_count, is_active, created_at',
          )
          .eq('is_active', true)
          .order('created_at', { ascending: false }),
      ])

    if (topicsError) {
      console.error('Public lecture topics fetch failed:', topicsError)
      return NextResponse.json({ error: 'Could not load class courses.' }, { status: 500 })
    }
    if (filesError) {
      console.error('Public lecture files fetch failed:', filesError)
      return NextResponse.json({ error: 'Could not load class lecture files.' }, { status: 500 })
    }

    const topicMap = new Map<string, LectureTopicGroup>()
    for (const row of topicsData ?? []) {
      topicMap.set(row.id, {
        id: row.id,
        telegramThreadId: Number(row.telegram_thread_id ?? 0),
        courseName: row.course_name,
        isActive: Boolean(row.is_active),
        sortOrder: Number(row.sort_order ?? 0),
        createdAt: row.created_at,
        files: [],
      })
    }

    for (const row of filesData ?? []) {
      const parent = topicMap.get(row.topic_id)
      if (!parent) continue
      const item: LectureFileItem = {
        id: row.id,
        topicId: row.topic_id,
        courseName: parent.courseName,
        title: row.title,
        originalFilename: row.original_filename,
        caption: row.caption ?? null,
        fileSizeBytes: Number(row.file_size_bytes ?? 0),
        pageCount: row.page_count != null ? Number(row.page_count) : null,
        isActive: Boolean(row.is_active),
        createdAt: row.created_at,
      }
      parent.files.push(item)
    }

    const topics = Array.from(topicMap.values())
    return NextResponse.json({
      success: true,
      topics,
      totalFiles: topics.reduce((sum, t) => sum + t.files.length, 0),
    })
  } catch (error) {
    console.error('GET /api/lectures failed:', error)
    return NextResponse.json({ error: 'Could not load class lectures.' }, { status: 500 })
  }
}
