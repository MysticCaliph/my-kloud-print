import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import {
  getLecturesTelegramConfig,
  processTelegramLectureUpdate,
  type TelegramUpdatePayload,
} from '@/lib/telegram-lectures'

export const runtime = 'nodejs'

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

export async function POST(request: Request) {
  let supabaseAdmin
  try {
    supabaseAdmin = createSupabaseAdminClient()
  } catch (error) {
    console.error('Telegram lectures webhook admin client error:', error)
    return NextResponse.json({ ok: false, error: 'Server not configured' }, { status: 503 })
  }

  const config = await getLecturesTelegramConfig(supabaseAdmin)
  const incomingSecret = request.headers.get('x-telegram-bot-api-secret-token') || ''

  if (!config.webhookSecret || !incomingSecret || !safeEqualStrings(incomingSecret, config.webhookSecret)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized webhook request' }, { status: 401 })
  }

  let update: TelegramUpdatePayload
  try {
    update = (await request.json()) as TelegramUpdatePayload
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON payload' }, { status: 400 })
  }

  try {
    const result = await processTelegramLectureUpdate(supabaseAdmin, update)
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    console.error('Telegram lectures webhook processing failed:', error)
    // Return 200 to prevent Telegram from retrying an unrecoverable update indefinitely
    return NextResponse.json({ ok: true, handled: false, error: 'Processing error logged' })
  }
}
