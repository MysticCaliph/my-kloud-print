import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { cleanLectureTitle, maskSecretToken, type LectureFileItem, type LectureTopicGroup } from '@/lib/lectures'
import {
  countPdfPagesFromBytes,
  downloadTelegramFileBuffer,
  getLecturesTelegramConfig,
  TELEGRAM_GET_FILE_MAX_BYTES,
} from '@/lib/telegram-lectures'

export const runtime = 'nodejs'

async function requireOperator() {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return { error: NextResponse.json({ error: 'Unauthorized.' }, { status: 401 }) }
  }

  const supabaseAdmin = createSupabaseAdminClient()
  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  if (profileError || (profile?.role !== 'operator' && profile?.role !== 'admin')) {
    return { error: NextResponse.json({ error: 'Admin access required.' }, { status: 403 }) }
  }

  return { supabaseAdmin, user }
}

export async function GET() {
  const auth = await requireOperator()
  if ('error' in auth) return auth.error
  const { supabaseAdmin } = auth

  const config = await getLecturesTelegramConfig(supabaseAdmin)

  let botUsername: string | null = null
  let botId: number | null = null
  let canReadAllGroupMessages = false
  let botChatStatus: string | null = null
  let liveWebhookUrl: string | null = null
  let pendingUpdateCount = 0
  let lastWebhookError: string | null = null

  if (config.botToken) {
    try {
      const [meRes, whRes] = await Promise.all([
        fetch(`https://api.telegram.org/bot${config.botToken}/getMe`, { cache: 'no-store' }),
        fetch(`https://api.telegram.org/bot${config.botToken}/getWebhookInfo`, { cache: 'no-store' }),
      ])
      const meJson = (await meRes.json()) as {
        ok: boolean
        result?: {
          id?: number
          username?: string
          can_read_all_group_messages?: boolean
        }
      }
      const whJson = (await whRes.json()) as {
        ok: boolean
        result?: {
          url?: string
          pending_update_count?: number
          last_error_message?: string
        }
      }
      if (meJson.ok && meJson.result) {
        botId = typeof meJson.result.id === 'number' ? meJson.result.id : null
        botUsername = meJson.result.username ?? null
        canReadAllGroupMessages = Boolean(meJson.result.can_read_all_group_messages)
      }
      if (whJson.ok && whJson.result) {
        liveWebhookUrl = whJson.result.url || null
        pendingUpdateCount = Number(whJson.result.pending_update_count ?? 0)
        lastWebhookError = whJson.result.last_error_message || null
      }
      if (botId && config.chatId) {
        const memberRes = await fetch(
          `https://api.telegram.org/bot${config.botToken}/getChatMember?chat_id=${encodeURIComponent(config.chatId)}&user_id=${botId}`,
          { cache: 'no-store' },
        )
        const memberJson = (await memberRes.json()) as {
          ok: boolean
          result?: { status?: string }
        }
        if (memberJson.ok && memberJson.result?.status) {
          botChatStatus = memberJson.result.status
        }
      }
    } catch {
      // Non-blocking status check
    }
  }

  const botIsAdmin = botChatStatus === 'administrator' || botChatStatus === 'creator'
  const canReceiveGroupFiles = botIsAdmin || canReadAllGroupMessages

  const [{ data: topicsData, error: topicsErr }, { data: filesData, error: filesErr }] =
    await Promise.all([
      supabaseAdmin
        .from('lecture_topics')
        .select('id, telegram_thread_id, course_name, is_active, sort_order, created_at')
        .order('sort_order', { ascending: true })
        .order('course_name', { ascending: true }),
      supabaseAdmin
        .from('lecture_files')
        .select(
          'id, topic_id, title, original_filename, caption, file_size_bytes, page_count, is_active, created_at',
        )
        .order('created_at', { ascending: false }),
    ])

  if (topicsErr || filesErr) {
    return NextResponse.json({ error: 'Could not load lecture library data.' }, { status: 500 })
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

  return NextResponse.json({
    success: true,
    settings: {
      hasBotToken: Boolean(config.botToken),
      maskedBotToken: maskSecretToken(config.botToken),
      botUsername,
      chatId: config.chatId,
      chatTitle: config.chatTitle,
      lastSeenChatId: config.lastSeenChatId,
      lastSeenChatTitle: config.lastSeenChatTitle,
      webhookUrl: liveWebhookUrl || config.webhookUrl,
      webhookConnected: Boolean(liveWebhookUrl),
      webhookConnectedAt: config.webhookConnectedAt,
      pendingUpdateCount,
      lastWebhookError,
      canReadAllGroupMessages,
      botChatStatus,
      botIsAdmin,
      canReceiveGroupFiles,
    },
    topics: Array.from(topicMap.values()),
  })
}

export async function POST(request: Request) {
  const auth = await requireOperator()
  if ('error' in auth) return auth.error
  const { supabaseAdmin } = auth

  const contentType = request.headers.get('content-type') || ''

  // Handle direct PDF upload from Admin Panel -> pushes into Telegram Topic & saves to DB
  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData()
    const fileValue = form.get('file')
    const topicId = String(form.get('topicId') || '').trim()
    const customTitle = String(form.get('title') || '').trim()
    const caption = String(form.get('caption') || '').trim()

    if (!topicId) {
      return NextResponse.json({ error: 'Select a course topic first.' }, { status: 400 })
    }
    if (!(fileValue instanceof File) || fileValue.size === 0) {
      return NextResponse.json({ error: 'Attach a valid PDF file.' }, { status: 400 })
    }
    if (fileValue.size > TELEGRAM_GET_FILE_MAX_BYTES) {
      return NextResponse.json(
        { error: 'Direct lecture uploads must be 20 MB or smaller so students can preview them online.' },
        { status: 400 },
      )
    }
    if (
      !fileValue.name.toLowerCase().endsWith('.pdf') &&
      fileValue.type !== 'application/pdf'
    ) {
      return NextResponse.json({ error: 'Only PDF files are supported.' }, { status: 400 })
    }

    const config = await getLecturesTelegramConfig(supabaseAdmin)
    if (!config.botToken || !config.chatId) {
      return NextResponse.json(
        { error: 'Configure the Telegram Lectures Bot and Group ID first.' },
        { status: 400 },
      )
    }

    const { data: topic, error: topicError } = await supabaseAdmin
      .from('lecture_topics')
      .select('id, telegram_chat_id, telegram_thread_id, course_name')
      .eq('id', topicId)
      .maybeSingle()

    if (topicError || !topic) {
      return NextResponse.json({ error: 'Selected course topic was not found.' }, { status: 404 })
    }

    const bytes = new Uint8Array(await fileValue.arrayBuffer())
    const pageCount = await countPdfPagesFromBytes(bytes)
    if (!pageCount) {
      return NextResponse.json({ error: 'The uploaded file is not a valid PDF.' }, { status: 400 })
    }

    const safeFilename = fileValue.name.replace(/[\\/\r\n"]/g, '_').trim() || 'lecture.pdf'
    const tgForm = new FormData()
    tgForm.append('chat_id', topic.telegram_chat_id || config.chatId)
    if (Number(topic.telegram_thread_id) > 0) {
      tgForm.append('message_thread_id', String(topic.telegram_thread_id))
    }
    if (caption) {
      tgForm.append('caption', caption)
    }
    tgForm.append(
      'document',
      new Blob([bytes], { type: 'application/pdf' }),
      safeFilename,
    )

    const tgRes = await fetch(`https://api.telegram.org/bot${config.botToken}/sendDocument`, {
      method: 'POST',
      body: tgForm,
    })
    const tgJson = (await tgRes.json()) as {
      ok: boolean
      description?: string
      result?: {
        message_id: number
        document?: {
          file_id: string
          file_unique_id: string
          file_name?: string
          file_size?: number
        }
      }
    }

    if (!tgRes.ok || !tgJson.ok || !tgJson.result?.document?.file_id) {
      return NextResponse.json(
        { error: tgJson.description || 'Telegram rejected the PDF upload.' },
        { status: 502 },
      )
    }

    const doc = tgJson.result.document
    const finalTitle = customTitle || cleanLectureTitle(safeFilename, caption || null)

    const { data: inserted, error: insertError } = await supabaseAdmin
      .from('lecture_files')
      .upsert(
        {
          topic_id: topic.id,
          telegram_chat_id: topic.telegram_chat_id || config.chatId,
          telegram_thread_id: Number(topic.telegram_thread_id ?? 0),
          telegram_message_id: tgJson.result.message_id,
          telegram_file_id: doc.file_id,
          telegram_file_unique_id: doc.file_unique_id,
          title: finalTitle,
          original_filename: safeFilename,
          caption: caption || null,
          file_size_bytes: doc.file_size ?? bytes.byteLength,
          page_count: pageCount,
          mime_type: 'application/pdf',
          is_active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'telegram_chat_id,telegram_message_id' },
      )
      .select('id, title, page_count')
      .single()

    if (insertError) {
      console.error('Admin lecture upload DB save failed:', insertError)
      return NextResponse.json({ error: 'Uploaded to Telegram, but failed to save in database.' }, { status: 500 })
    }

    return NextResponse.json({ success: true, file: inserted })
  }

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 })
  }

  const action = String(body.action || '')
  const config = await getLecturesTelegramConfig(supabaseAdmin)

  if (action === 'connect_webhook') {
    if (!config.botToken) {
      return NextResponse.json(
        { error: 'Telegram Lectures Bot Token is not configured.' },
        { status: 400 },
      )
    }
    const reqUrl = new URL(request.url)
    const origin =
      typeof body.origin === 'string' && body.origin.startsWith('https://')
        ? body.origin.replace(/\/$/, '')
        : `${reqUrl.protocol}//${reqUrl.host}`

    if (!origin.startsWith('https://')) {
      return NextResponse.json(
        {
          error:
            'Telegram webhooks require an HTTPS URL. Click "Connect Webhook" on your live production site (https://www.printkloud.me/admin/lectures).',
        },
        { status: 400 },
      )
    }

    const webhookUrl = `${origin}/api/telegram/lectures-webhook`
    const tgRes = await fetch(`https://api.telegram.org/bot${config.botToken}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: config.webhookSecret,
        allowed_updates: ['message', 'edited_message', 'channel_post', 'edited_channel_post'],
      }),
    })
    const tgJson = (await tgRes.json()) as { ok: boolean; description?: string }
    if (!tgRes.ok || !tgJson.ok) {
      return NextResponse.json(
        { error: tgJson.description || 'Failed to register Telegram webhook.' },
        { status: 502 },
      )
    }

    await supabaseAdmin
      .from('lecture_settings')
      .update({
        webhook_url: webhookUrl,
        webhook_connected_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)

    return NextResponse.json({ success: true, webhookUrl })
  }

  if (action === 'update_settings') {
    const nextChatId =
      typeof body.chatId === 'string' && body.chatId.trim() ? body.chatId.trim() : config.chatId
    const nextBotToken =
      typeof body.botToken === 'string' && body.botToken.trim()
        ? body.botToken.trim()
        : config.botToken

    let resolvedTitle = config.chatTitle
    if (nextBotToken && nextChatId) {
      try {
        const chatRes = await fetch(
          `https://api.telegram.org/bot${nextBotToken}/getChat?chat_id=${encodeURIComponent(nextChatId)}`,
          { cache: 'no-store' },
        )
        const chatJson = (await chatRes.json()) as {
          ok: boolean
          description?: string
          result?: { title?: string; is_forum?: boolean }
        }
        if (!chatRes.ok || !chatJson.ok) {
          return NextResponse.json(
            {
              error: `Telegram could not access group "${nextChatId}": ${chatJson.description || 'Make sure the bot is added as an Admin in the group.'}`,
            },
            { status: 400 },
          )
        }
        resolvedTitle = chatJson.result?.title?.trim() || resolvedTitle
      } catch {
        return NextResponse.json(
          { error: 'Could not verify Telegram group right now.' },
          { status: 502 },
        )
      }
    }

    const updatePayload: Record<string, unknown> = {
      telegram_chat_id: nextChatId,
      telegram_chat_title: resolvedTitle,
      updated_at: new Date().toISOString(),
    }
    if (typeof body.botToken === 'string' && body.botToken.trim()) {
      updatePayload.telegram_bot_token = body.botToken.trim()
    }

    const { error } = await supabaseAdmin
      .from('lecture_settings')
      .update(updatePayload)
      .eq('id', 1)
    if (error) {
      return NextResponse.json({ error: 'Could not save Telegram settings.' }, { status: 500 })
    }

    return NextResponse.json({ success: true, chatId: nextChatId, chatTitle: resolvedTitle })
  }

  if (action === 'create_topic') {
    const courseName = typeof body.courseName === 'string' ? body.courseName.trim() : ''
    if (!courseName || courseName.length > 128) {
      return NextResponse.json(
        { error: 'Enter a valid course name (1 to 128 characters).' },
        { status: 400 },
      )
    }
    if (!config.botToken || !config.chatId) {
      return NextResponse.json(
        { error: 'Configure the Telegram bot and group first.' },
        { status: 400 },
      )
    }

    // Create a real Forum Topic inside the Telegram group so uploads there stay synced!
    const tgRes = await fetch(`https://api.telegram.org/bot${config.botToken}/createForumTopic`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: config.chatId,
        name: courseName,
      }),
    })
    const tgJson = (await tgRes.json()) as {
      ok: boolean
      description?: string
      result?: { message_thread_id?: number; name?: string }
    }

    if (!tgRes.ok || !tgJson.ok || !tgJson.result?.message_thread_id) {
      return NextResponse.json(
        {
          error:
            tgJson.description ||
            'Could not create Telegram topic. Ensure the bot has "Manage Topics" admin permission in the group.',
        },
        { status: 502 },
      )
    }

    const threadId = tgJson.result.message_thread_id
    const { data: topic, error: topicErr } = await supabaseAdmin
      .from('lecture_topics')
      .upsert(
        {
          telegram_chat_id: config.chatId,
          telegram_thread_id: threadId,
          course_name: tgJson.result.name || courseName,
          is_active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'telegram_chat_id,telegram_thread_id' },
      )
      .select('id, course_name, telegram_thread_id')
      .single()

    if (topicErr) {
      return NextResponse.json({ error: 'Created topic in Telegram, but failed to save in DB.' }, { status: 500 })
    }

    return NextResponse.json({ success: true, topic })
  }

  if (action === 'refresh_pages') {
    const fileId = typeof body.fileId === 'string' ? body.fileId.trim() : ''
    if (!fileId) {
      return NextResponse.json({ error: 'Lecture file ID is required.' }, { status: 400 })
    }
    if (!config.botToken) {
      return NextResponse.json({ error: 'Telegram lectures bot is not configured.' }, { status: 400 })
    }

    const { data: lecture } = await supabaseAdmin
      .from('lecture_files')
      .select('id, telegram_file_id')
      .eq('id', fileId)
      .maybeSingle()
    if (!lecture) {
      return NextResponse.json({ error: 'Lecture file not found.' }, { status: 404 })
    }

    try {
      const { buffer, fileSize } = await downloadTelegramFileBuffer(
        config.botToken,
        lecture.telegram_file_id,
      )
      const detectedPages = await countPdfPagesFromBytes(buffer)
      if (!detectedPages) {
        return NextResponse.json({ error: 'Could not read PDF page count.' }, { status: 400 })
      }
      await supabaseAdmin
        .from('lecture_files')
        .update({
          page_count: detectedPages,
          file_size_bytes: fileSize,
          updated_at: new Date().toISOString(),
        })
        .eq('id', lecture.id)

      return NextResponse.json({ success: true, pageCount: detectedPages })
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Failed to inspect PDF from Telegram.' },
        { status: 502 },
      )
    }
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}

export async function PATCH(request: Request) {
  const auth = await requireOperator()
  if ('error' in auth) return auth.error
  const { supabaseAdmin } = auth

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 })
  }

  const target = String(body.target || '')
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (!id) {
    return NextResponse.json({ error: 'ID is required.' }, { status: 400 })
  }

  if (target === 'topic') {
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof body.courseName === 'string' && body.courseName.trim()) {
      updates.course_name = body.courseName.trim().slice(0, 128)
    }
    if (typeof body.isActive === 'boolean') {
      updates.is_active = body.isActive
    }
    if (typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)) {
      updates.sort_order = Math.floor(body.sortOrder)
    }

    const { error } = await supabaseAdmin.from('lecture_topics').update(updates).eq('id', id)
    if (error) {
      return NextResponse.json({ error: 'Could not update course topic.' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  }

  if (target === 'file') {
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof body.title === 'string' && body.title.trim()) {
      updates.title = body.title.trim().slice(0, 160)
    }
    if (typeof body.isActive === 'boolean') {
      updates.is_active = body.isActive
    }
    if (typeof body.pageCount === 'number' && Number.isInteger(body.pageCount) && body.pageCount > 0) {
      updates.page_count = body.pageCount
    }
    if (typeof body.topicId === 'string' && body.topicId.trim()) {
      updates.topic_id = body.topicId.trim()
    }

    const { error } = await supabaseAdmin.from('lecture_files').update(updates).eq('id', id)
    if (error) {
      return NextResponse.json({ error: 'Could not update lecture file.' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  }

  return NextResponse.json({ error: 'Target must be "topic" or "file".' }, { status: 400 })
}

export async function DELETE(request: Request) {
  const auth = await requireOperator()
  if ('error' in auth) return auth.error
  const { supabaseAdmin } = auth

  const url = new URL(request.url)
  const target = url.searchParams.get('target') || ''
  const id = url.searchParams.get('id') || ''
  if (!id) {
    return NextResponse.json({ error: 'ID is required.' }, { status: 400 })
  }

  if (target === 'topic') {
    const { error } = await supabaseAdmin.from('lecture_topics').delete().eq('id', id)
    if (error) {
      return NextResponse.json({ error: 'Could not delete course topic.' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  }

  if (target === 'file') {
    const { error } = await supabaseAdmin.from('lecture_files').delete().eq('id', id)
    if (error) {
      return NextResponse.json({ error: 'Could not delete lecture file.' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  }

  return NextResponse.json({ error: 'Target must be "topic" or "file".' }, { status: 400 })
}
