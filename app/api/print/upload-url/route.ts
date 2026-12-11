import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

const STORAGE_BUCKET = 'print-files'
const MAX_FILE_SIZE = 50 * 1024 * 1024 // 52,428,800 bytes

function jsonError(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status })
}

export async function POST(request: Request) {
  let supabase
  try {
    supabase = await createSupabaseServerClient()
  } catch (error) {
    console.error('Upload URL auth configuration error:', error)
    return jsonError('Authentication is not configured on the server.', 503)
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return jsonError('User not authenticated.', 401)
  }

  let body: { filename?: unknown; size?: unknown }
  try {
    body = (await request.json()) as { filename?: unknown; size?: unknown }
  } catch {
    return jsonError('Invalid JSON payload.', 400)
  }

  const filename = typeof body.filename === 'string' ? body.filename.trim() : 'document.pdf'
  const size = typeof body.size === 'number' ? body.size : 0

  if (!filename.toLowerCase().endsWith('.pdf')) {
    return jsonError('Only PDF files are accepted for direct upload.', 400)
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_FILE_SIZE) {
    return jsonError(
      'File size must be between 1 byte and 50 MB (52,428,800 bytes). For larger files, choose WhatsApp or Telegram.',
      400,
    )
  }

  let supabaseAdmin
  try {
    supabaseAdmin = createSupabaseAdminClient()
  } catch (error) {
    console.error('Upload URL admin configuration error:', error)
    return jsonError('Upload service is not configured on the server.', 503)
  }

  const safeName = filename.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) || 'document.pdf'
  const storagePath = `${user.id}/${randomUUID()}-${safeName}`

  const { data, error } = await supabaseAdmin.storage
    .from(STORAGE_BUCKET)
    .createSignedUploadUrl(storagePath)

  if (error || !data) {
    console.error('Signed upload URL generation failed:', error)
    return jsonError('Could not prepare direct file upload. Please try again.', 500)
  }

  return NextResponse.json({
    success: true,
    storagePath,
    signedUrl: data.signedUrl,
    token: data.token,
  })
}
