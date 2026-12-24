import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

const CODE_PATTERN = /^[A-Z0-9_-]{2,32}$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function parseExpiresAtInput(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null }
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Expiry date must be a valid date.' }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: true, value: null }
  }
  // If YYYY-MM-DD is provided, treat it as valid through end-of-day (23:59:59.999) in Bangladesh time (+06:00)
  const normalized = DATE_ONLY_PATTERN.test(trimmed)
    ? `${trimmed}T23:59:59.999+06:00`
    : trimmed
  const parsed = new Date(normalized)
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: 'Enter a valid expiry date.' }
  }
  return { ok: true, value: parsed.toISOString() }
}

function jsonError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status })
}

async function authorizeOperator() {
  let supabase
  try {
    supabase = await createSupabaseServerClient()
  } catch (error) {
    console.error('Admin promo auth config error:', error)
    return { errorResponse: jsonError('Authentication is not configured on the server.', 503) }
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return { errorResponse: jsonError('User not authenticated.', 401) }
  }

  let supabaseAdmin
  try {
    supabaseAdmin = createSupabaseAdminClient()
  } catch (error) {
    console.error('Admin promo admin client error:', error)
    return { errorResponse: jsonError('Promo code service is not configured.', 503) }
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  if (profileError) {
    console.error('Admin promo role lookup error:', profileError)
    return { errorResponse: jsonError('Could not verify operator access.', 503) }
  }
  if (profile?.role !== 'operator' && profile?.role !== 'admin') {
    return { errorResponse: jsonError('Unauthorized: Operator access required.', 403) }
  }

  return { user, supabaseAdmin }
}

export async function GET() {
  const auth = await authorizeOperator()
  if ('errorResponse' in auth) return auth.errorResponse
  const { supabaseAdmin } = auth

  const [{ data: codes, error: codesError }, { data: redemptions, error: redemptionsError }] =
    await Promise.all([
      supabaseAdmin
        .from('promo_codes')
        .select('id, code, discount_percent, max_uses_per_user, is_active, expires_at, created_at')
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('promo_code_redemptions')
        .select('promo_code_id, user_id, discount_poisha'),
    ])

  if (codesError) {
    console.error('Fetch promo codes failed:', codesError)
    if (codesError.code === '42703') {
      return jsonError(
        'Database column "expires_at" is missing. Please run the latest promo_code_expiry SQL migration in Supabase.',
        500,
      )
    }
    return jsonError(codesError.message, 500)
  }

  const usageStats = new Map<
    string,
    { totalUses: number; uniqueUsers: Set<string>; totalDiscountPoisha: number }
  >()
  if (!redemptionsError && redemptions) {
    for (const r of redemptions) {
      const entry = usageStats.get(r.promo_code_id) ?? {
        totalUses: 0,
        uniqueUsers: new Set<string>(),
        totalDiscountPoisha: 0,
      }
      entry.totalUses += 1
      if (r.user_id) entry.uniqueUsers.add(r.user_id)
      entry.totalDiscountPoisha += Number(r.discount_poisha || 0)
      usageStats.set(r.promo_code_id, entry)
    }
  }

  return NextResponse.json({
    success: true,
    codes: (codes ?? []).map((item) => {
      const stats = usageStats.get(item.id)
      return {
        id: item.id,
        code: item.code,
        discountPercent: item.discount_percent,
        maxUsesPerUser: item.max_uses_per_user,
        isActive: item.is_active,
        expiresAt: item.expires_at ?? null,
        createdAt: item.created_at,
        totalUses: stats?.totalUses ?? 0,
        uniqueUsers: stats?.uniqueUsers.size ?? 0,
        totalDiscountBdt: (stats?.totalDiscountPoisha ?? 0) / 100,
      }
    }),
  })
}

export async function POST(request: Request) {
  const auth = await authorizeOperator()
  if ('errorResponse' in auth) return auth.errorResponse
  const { user, supabaseAdmin } = auth

  let body: {
    code?: unknown
    discountPercent?: unknown
    maxUsesPerUser?: unknown
    expiresAt?: unknown
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return jsonError('Request must contain valid JSON.', 400)
  }

  const normalizedCode =
    typeof body.code === 'string' ? body.code.trim().toUpperCase() : ''
  const discountPercent = Number(body.discountPercent)
  const rawMaxUses = body.maxUsesPerUser

  if (!CODE_PATTERN.test(normalizedCode)) {
    return jsonError(
      'Code must be 2–32 characters using only letters, numbers, hyphens, or underscores.',
      400,
    )
  }
  if (!Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > 100) {
    return jsonError('Discount percentage must be a whole number between 1 and 100.', 400)
  }

  let maxUsesPerUser: number | null = null
  if (rawMaxUses !== null && rawMaxUses !== undefined && rawMaxUses !== '' && rawMaxUses !== 'unlimited') {
    const parsedMax = Number(rawMaxUses)
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 10000) {
      return jsonError('Per-account limit must be Unlimited or a whole number between 1 and 10000.', 400)
    }
    maxUsesPerUser = parsedMax
  }

  const parsedExpiry = parseExpiresAtInput(body.expiresAt)
  if (!parsedExpiry.ok) {
    return jsonError(parsedExpiry.error, 400)
  }

  const { data: created, error } = await supabaseAdmin
    .from('promo_codes')
    .insert({
      code: normalizedCode,
      discount_percent: discountPercent,
      max_uses_per_user: maxUsesPerUser,
      expires_at: parsedExpiry.value,
      is_active: true,
      created_by: user.id,
    })
    .select('id, code, discount_percent, max_uses_per_user, is_active, expires_at, created_at')
    .single()

  if (error) {
    if (error.code === '23505') {
      return jsonError(`Redeem code "${normalizedCode}" already exists.`, 409)
    }
    if (error.code === '42703') {
      return jsonError(
        'Database column "expires_at" is missing. Please run the promo_code_expiry SQL migration in Supabase.',
        500,
      )
    }
    console.error('Create promo code failed:', error)
    return jsonError(error.message, 500)
  }

  return NextResponse.json(
    {
      success: true,
      code: {
        id: created.id,
        code: created.code,
        discountPercent: created.discount_percent,
        maxUsesPerUser: created.max_uses_per_user,
        isActive: created.is_active,
        expiresAt: created.expires_at ?? null,
        createdAt: created.created_at,
        totalUses: 0,
        uniqueUsers: 0,
        totalDiscountBdt: 0,
      },
    },
    { status: 201 },
  )
}

export async function PATCH(request: Request) {
  const auth = await authorizeOperator()
  if ('errorResponse' in auth) return auth.errorResponse
  const { supabaseAdmin } = auth

  let body: {
    id?: unknown
    isActive?: unknown
    discountPercent?: unknown
    maxUsesPerUser?: unknown
    expiresAt?: unknown
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return jsonError('Request must contain valid JSON.', 400)
  }

  if (typeof body.id !== 'string' || !UUID_PATTERN.test(body.id)) {
    return jsonError('A valid promo code ID is required.', 400)
  }

  const updates: Record<string, unknown> = {}
  if (typeof body.isActive === 'boolean') {
    updates.is_active = body.isActive
  }
  if (body.discountPercent !== undefined) {
    const pct = Number(body.discountPercent)
    if (!Number.isInteger(pct) || pct < 1 || pct > 100) {
      return jsonError('Discount percentage must be a whole number between 1 and 100.', 400)
    }
    updates.discount_percent = pct
  }
  if (body.maxUsesPerUser !== undefined) {
    if (body.maxUsesPerUser === null || body.maxUsesPerUser === '' || body.maxUsesPerUser === 'unlimited') {
      updates.max_uses_per_user = null
    } else {
      const parsed = Number(body.maxUsesPerUser)
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10000) {
        return jsonError('Per-account limit must be Unlimited or a whole number between 1 and 10000.', 400)
      }
      updates.max_uses_per_user = parsed
    }
  }
  if (body.expiresAt !== undefined) {
    const parsedExpiry = parseExpiresAtInput(body.expiresAt)
    if (!parsedExpiry.ok) {
      return jsonError(parsedExpiry.error, 400)
    }
    updates.expires_at = parsedExpiry.value
  }

  if (Object.keys(updates).length === 0) {
    return jsonError('No valid fields to update.', 400)
  }

  const { error } = await supabaseAdmin
    .from('promo_codes')
    .update(updates)
    .eq('id', body.id)

  if (error) {
    console.error('Update promo code failed:', error)
    return jsonError(error.message, 500)
  }

  return NextResponse.json({ success: true })
}

export async function DELETE(request: Request) {
  const auth = await authorizeOperator()
  if ('errorResponse' in auth) return auth.errorResponse
  const { supabaseAdmin } = auth

  const id = new URL(request.url).searchParams.get('id')
  if (!id || !UUID_PATTERN.test(id)) {
    return jsonError('A valid promo code ID is required.', 400)
  }

  const { error } = await supabaseAdmin.from('promo_codes').delete().eq('id', id)
  if (error) {
    console.error('Delete promo code failed:', error)
    return jsonError(error.message, 500)
  }

  return NextResponse.json({ success: true })
}
