import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import {
  countPdfPagesFromBytes,
  downloadTelegramFileBuffer,
  getLecturesTelegramConfig,
} from '@/lib/telegram-lectures'

export const runtime = 'nodejs'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Invalid lecture file ID.' }, { status: 400 })
  }

  let supabaseAdmin
  try {
    supabaseAdmin = createSupabaseAdminClient()
  } catch {
    return NextResponse.json({ error: 'Lecture preview service is not configured.' }, { status: 503 })
  }

  const { data: lecture, error: lectureError } = await supabaseAdmin
    .from('lecture_files')
    .select(
      'id, topic_id, telegram_file_id, original_filename, page_count, is_active, lecture_topics!inner(is_active)',
    )
    .eq('id', id)
    .maybeSingle()

  if (lectureError) {
    console.error('Lecture preview lookup failed:', lectureError)
    return NextResponse.json({ error: 'Could not load lecture file.' }, { status: 500 })
  }
  if (!lecture) {
    return NextResponse.json({ error: 'Lecture file not found.' }, { status: 404 })
  }

  const topicInfo = Array.isArray(lecture.lecture_topics)
    ? lecture.lecture_topics[0]
    : lecture.lecture_topics
  const isPubliclyVisible = Boolean(lecture.is_active && topicInfo?.is_active)

  if (!isPubliclyVisible) {
    // Allow signed-in operators/admins to preview hidden lectures
    let isOperator = false
    try {
      const supabase = await createSupabaseServerClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (user) {
        const { data: profile } = await supabaseAdmin
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .maybeSingle()
        isOperator = profile?.role === 'operator' || profile?.role === 'admin'
      }
    } catch {
      isOperator = false
    }
    if (!isOperator) {
      return NextResponse.json({ error: 'Lecture file not found.' }, { status: 404 })
    }
  }

  const config = await getLecturesTelegramConfig(supabaseAdmin)
  if (!config.botToken) {
    return NextResponse.json(
      { error: 'Telegram lectures bot is not configured on the server.' },
      { status: 503 },
    )
  }

  try {
    const { buffer } = await downloadTelegramFileBuffer(
      config.botToken,
      lecture.telegram_file_id,
    )

    // Backfill page_count automatically if missing
    if (lecture.page_count == null) {
      const detectedPages = await countPdfPagesFromBytes(buffer)
      if (detectedPages) {
        await supabaseAdmin
          .from('lecture_files')
          .update({ page_count: detectedPages, updated_at: new Date().toISOString() })
          .eq('id', lecture.id)
      }
    }

    const url = new URL(request.url)
    const forceDownload = url.searchParams.get('download') === '1'
    const safeName = (lecture.original_filename || 'lecture.pdf').replace(/["\r\n\\]/g, '_')

    return new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${forceDownload ? 'attachment' : 'inline'}; filename="${safeName}"`,
        'Content-Length': String(buffer.byteLength),
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    console.error('Lecture PDF preview stream failed:', error)
    const message =
      error instanceof Error ? error.message : 'Could not fetch this PDF from Telegram.'
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
