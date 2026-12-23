import { PDFDocument } from 'pdf-lib'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanLectureTitle } from '@/lib/lectures'

// Standard Telegram Bot API getFile limit is 20 MB
export const TELEGRAM_GET_FILE_MAX_BYTES = 20 * 1024 * 1024

export interface LecturesTelegramConfig {
  botToken: string | null
  chatId: string | null
  chatTitle: string | null
  lastSeenChatId: string | null
  lastSeenChatTitle: string | null
  webhookSecret: string
  webhookUrl: string | null
  webhookConnectedAt: string | null
}

interface LectureSettingsRow {
  id: number
  telegram_bot_token: string | null
  telegram_chat_id: string | null
  telegram_chat_title: string | null
  last_seen_chat_id: string | null
  last_seen_chat_title: string | null
  webhook_secret: string
  webhook_url: string | null
  webhook_connected_at: string | null
}

export async function getLecturesTelegramConfig(
  supabaseAdmin: SupabaseClient,
): Promise<LecturesTelegramConfig> {
  const { data } = await supabaseAdmin
    .from('lecture_settings')
    .select(
      'id, telegram_bot_token, telegram_chat_id, telegram_chat_title, last_seen_chat_id, last_seen_chat_title, webhook_secret, webhook_url, webhook_connected_at',
    )
    .eq('id', 1)
    .maybeSingle<LectureSettingsRow>()

  const envToken = process.env.TELEGRAM_LECTURES_BOT_TOKEN?.trim() || null
  const envChatId = process.env.TELEGRAM_LECTURES_CHAT_ID?.trim() || null

  return {
    botToken: envToken || data?.telegram_bot_token?.trim() || null,
    chatId: data?.telegram_chat_id?.trim() || envChatId || null,
    chatTitle: data?.telegram_chat_title?.trim() || null,
    lastSeenChatId: data?.last_seen_chat_id?.trim() || null,
    lastSeenChatTitle: data?.last_seen_chat_title?.trim() || null,
    webhookSecret: data?.webhook_secret || '',
    webhookUrl: data?.webhook_url || null,
    webhookConnectedAt: data?.webhook_connected_at || null,
  }
}

export async function downloadTelegramFileBuffer(
  botToken: string,
  fileId: string,
): Promise<{ buffer: Uint8Array; filePath: string; fileSize: number }> {
  const metaRes = await fetch(
    `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
    { cache: 'no-store' },
  )
  const metaJson = (await metaRes.json()) as {
    ok: boolean
    description?: string
    result?: { file_path?: string; file_size?: number }
  }

  if (!metaRes.ok || !metaJson.ok || !metaJson.result?.file_path) {
    throw new Error(
      metaJson.description || 'Could not locate this lecture file in Telegram.',
    )
  }

  const filePath = metaJson.result.file_path
  const fileSize = Number(metaJson.result.file_size ?? 0)
  if (fileSize > TELEGRAM_GET_FILE_MAX_BYTES) {
    throw new Error(
      'This file exceeds Telegram Bot API 20 MB download limit for online preview.',
    )
  }

  const downloadRes = await fetch(
    `https://api.telegram.org/file/bot${botToken}/${filePath}`,
    { cache: 'no-store' },
  )
  if (!downloadRes.ok) {
    throw new Error(`Failed to fetch PDF file from Telegram (${downloadRes.status}).`)
  }

  const arrayBuffer = await downloadRes.arrayBuffer()
  const buffer = new Uint8Array(arrayBuffer)
  if (buffer.byteLength === 0) {
    throw new Error('Downloaded PDF file from Telegram was empty.')
  }

  return { buffer, filePath, fileSize: buffer.byteLength }
}

export async function countPdfPagesFromBytes(bytes: Uint8Array): Promise<number | null> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
    const count = doc.getPageCount()
    return count > 0 ? count : null
  } catch {
    return null
  }
}

export interface TelegramMessagePayload {
  message_id?: number
  message_thread_id?: number
  is_topic_message?: boolean
  chat?: {
    id?: number | string
    title?: string
    type?: string
    is_forum?: boolean
  }
  caption?: string
  document?: {
    file_id?: string
    file_unique_id?: string
    file_name?: string
    mime_type?: string
    file_size?: number
  }
  forum_topic_created?: {
    name?: string
  }
  forum_topic_edited?: {
    name?: string
  }
  reply_to_message?: {
    forum_topic_created?: {
      name?: string
    }
    forum_topic_edited?: {
      name?: string
    }
  }
}

export interface TelegramUpdatePayload {
  update_id?: number
  message?: TelegramMessagePayload
  edited_message?: TelegramMessagePayload
  channel_post?: TelegramMessagePayload
  edited_channel_post?: TelegramMessagePayload
}

function isPdfDocument(doc: NonNullable<TelegramMessagePayload['document']>): boolean {
  const mime = (doc.mime_type || '').toLowerCase()
  const name = (doc.file_name || '').toLowerCase()
  return mime === 'application/pdf' || name.endsWith('.pdf')
}

export async function processTelegramLectureUpdate(
  supabaseAdmin: SupabaseClient,
  update: TelegramUpdatePayload,
): Promise<{ handled: boolean; reason?: string }> {
  const msg =
    update.message ??
    update.edited_message ??
    update.channel_post ??
    update.edited_channel_post

  if (!msg || !msg.chat?.id) {
    return { handled: false, reason: 'No message or chat in update' }
  }

  const incomingChatId = String(msg.chat.id)
  const incomingChatTitle = msg.chat.title?.trim() || null

  // Safety guard: never ingest print orders from the separate Print Shop orders channel
  const printShopChatId = process.env.TELEGRAM_CHAT_ID?.trim()
  const config = await getLecturesTelegramConfig(supabaseAdmin)

  if (printShopChatId && incomingChatId === printShopChatId && config.chatId !== incomingChatId) {
    return { handled: false, reason: 'Ignored Print Shop order channel update' }
  }

  // Record last seen chat to help admin auto-detect if not configured yet
  if (!config.chatId) {
    await supabaseAdmin
      .from('lecture_settings')
      .update({
        last_seen_chat_id: incomingChatId,
        last_seen_chat_title: incomingChatTitle,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
    return { handled: false, reason: 'Lectures chat ID not bound yet (recorded last seen chat)' }
  }

  if (incomingChatId !== config.chatId) {
    await supabaseAdmin
      .from('lecture_settings')
      .update({
        last_seen_chat_id: incomingChatId,
        last_seen_chat_title: incomingChatTitle,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
    return { handled: false, reason: 'Update from non-lectures chat ignored' }
  }

  // Sync group title if changed
  if (incomingChatTitle && incomingChatTitle !== config.chatTitle) {
    await supabaseAdmin
      .from('lecture_settings')
      .update({
        telegram_chat_title: incomingChatTitle,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
  }

  const isTopicRenameEvent = Boolean(msg.forum_topic_edited?.name?.trim())
  const isTopicCreateEvent = Boolean(msg.forum_topic_created?.name?.trim())
  const isForumTopicMessage =
    !msg.chat?.is_forum || Boolean(msg.is_topic_message) || isTopicCreateEvent || isTopicRenameEvent
  const threadId =
    isForumTopicMessage && typeof msg.message_thread_id === 'number' ? msg.message_thread_id : 0
  const explicitTopicName =
    msg.forum_topic_edited?.name?.trim() ||
    msg.forum_topic_created?.name?.trim() ||
    msg.reply_to_message?.forum_topic_edited?.name?.trim() ||
    msg.reply_to_message?.forum_topic_created?.name?.trim() ||
    null

  // 1. Handle topic creation / rename events (even without a document)
  if (isTopicCreateEvent || isTopicRenameEvent) {
    const courseName =
      explicitTopicName || (threadId === 0 ? 'General Materials' : `Course Topic #${threadId}`)

    await supabaseAdmin.from('lecture_topics').upsert(
      {
        telegram_chat_id: incomingChatId,
        telegram_thread_id: threadId,
        course_name: courseName,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'telegram_chat_id,telegram_thread_id' },
    )
    return { handled: true, reason: `Topic synced: ${courseName}` }
  }

  // 2. Handle PDF document uploads / caption edits
  const doc = msg.document
  if (!doc || !doc.file_id || !doc.file_unique_id || !isPdfDocument(doc)) {
    return { handled: false, reason: 'Message does not contain a PDF document' }
  }

  const messageId = typeof msg.message_id === 'number' ? msg.message_id : 0
  if (!messageId) {
    return { handled: false, reason: 'Missing message_id' }
  }

  // Ensure the parent Course Topic exists
  const { data: existingTopic } = await supabaseAdmin
    .from('lecture_topics')
    .select('id, course_name')
    .eq('telegram_chat_id', incomingChatId)
    .eq('telegram_thread_id', threadId)
    .maybeSingle()

  let topicId = existingTopic?.id as string | undefined

  if (!topicId) {
    const courseName =
      explicitTopicName || (threadId === 0 ? 'General Materials' : `Course Topic #${threadId}`)
    const { data: insertedTopic, error: topicInsertError } = await supabaseAdmin
      .from('lecture_topics')
      .upsert(
        {
          telegram_chat_id: incomingChatId,
          telegram_thread_id: threadId,
          course_name: courseName,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'telegram_chat_id,telegram_thread_id' },
      )
      .select('id')
      .single()

    if (topicInsertError || !insertedTopic) {
      console.error('Failed to upsert lecture topic:', topicInsertError)
      throw new Error('Could not save lecture course topic.')
    }
    topicId = insertedTopic.id as string
  } else if (
    explicitTopicName &&
    existingTopic &&
    (existingTopic.course_name.startsWith('Course Topic #') ||
      existingTopic.course_name === 'General Materials')
  ) {
    // Upgrade placeholder name when Telegram reveals the real forum topic title
    await supabaseAdmin
      .from('lecture_topics')
      .update({
        course_name: explicitTopicName,
        updated_at: new Date().toISOString(),
      })
      .eq('id', topicId)
  }

  const originalFilename = (doc.file_name || `Lecture-${messageId}.pdf`)
    .replace(/[\\/\r\n"]/g, '_')
    .trim()
  const caption = msg.caption?.trim() || null
  const title = cleanLectureTitle(originalFilename, caption)
  const fileSizeBytes = Math.max(0, Number(doc.file_size ?? 0))

  // Try to count exact PDF pages automatically if <= 20 MB and botToken is available
  let pageCount: number | null = null
  if (config.botToken && fileSizeBytes > 0 && fileSizeBytes <= TELEGRAM_GET_FILE_MAX_BYTES) {
    try {
      const { buffer } = await downloadTelegramFileBuffer(config.botToken, doc.file_id)
      pageCount = await countPdfPagesFromBytes(buffer)
    } catch (err) {
      console.error('Auto page-count detection failed during Telegram ingest:', err)
    }
  }

  const { data: existingFile } = await supabaseAdmin
    .from('lecture_files')
    .select('id, page_count')
    .eq('telegram_chat_id', incomingChatId)
    .eq('telegram_message_id', messageId)
    .maybeSingle()

  const { error: fileUpsertError } = await supabaseAdmin.from('lecture_files').upsert(
    {
      topic_id: topicId,
      telegram_chat_id: incomingChatId,
      telegram_thread_id: threadId,
      telegram_message_id: messageId,
      telegram_file_id: doc.file_id,
      telegram_file_unique_id: doc.file_unique_id,
      title,
      original_filename: originalFilename,
      caption,
      file_size_bytes: fileSizeBytes,
      page_count: pageCount ?? existingFile?.page_count ?? null,
      mime_type: doc.mime_type || 'application/pdf',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'telegram_chat_id,telegram_message_id' },
  )

  if (fileUpsertError) {
    console.error('Failed to upsert lecture file:', fileUpsertError)
    throw new Error('Could not save lecture PDF metadata.')
  }

  return { handled: true, reason: `Synced PDF: ${originalFilename}` }
}
