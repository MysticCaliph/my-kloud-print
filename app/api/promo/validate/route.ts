import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

const CODE_PATTERN = /^[A-Z0-9_-]{2,32}$/

function jsonError(error: string, status: number) {
  return NextResponse.json({ valid: false, error }, { status })
}

export async function POST(request: Request) {
  let body: { code?: unknown }
  try {
    body = (await request.json()) as { code?: unknown }
  } catch {
    return jsonError('Invalid request payload.', 400)
  }

  const normalizedCode =
    typeof body.code === 'string' ? body.code.trim().toUpperCase() : ''

  if (!CODE_PATTERN.test(normalizedCode)) {
    return jsonError('Enter a valid redeem code (letters, numbers, - or _).', 400)
  }

  let supabaseAdmin
  try {
    supabaseAdmin = createSupabaseAdminClient()
  } catch (error) {
    console.error('Promo validation admin client error:', error)
    return jsonError('Promo code service is temporarily unavailable.', 503)
  }

  const { data: promo, error: promoError } = await supabaseAdmin
    .from('promo_codes')
    .select('id, code, discount_percent, max_uses_per_user, is_active, expires_at')
    .eq('code', normalizedCode)
    .maybeSingle()

  if (promoError) {
    console.error('Promo code lookup failed:', promoError)
    return jsonError('Could not verify redeem code right now.', 500)
  }
  if (!promo) {
    return jsonError('Invalid redeem code. Please check the spelling and try again.', 404)
  }
  if (!promo.is_active) {
    return jsonError('This redeem code is no longer active.', 400)
  }
  if (promo.expires_at) {
    const expiresTime = new Date(promo.expires_at).getTime()
    if (!Number.isNaN(expiresTime) && expiresTime <= Date.now()) {
      const formattedExpiry = new Intl.DateTimeFormat('en-BD', {
        dateStyle: 'medium',
        timeZone: 'Asia/Dhaka',
      }).format(new Date(expiresTime))
      return jsonError(`This redeem code expired on ${formattedExpiry}.`, 400)
    }
  }

  // Check per-account limit if the user is signed in
  let usedCount = 0
  let signedInUserId: string | null = null
  try {
    const supabase = await createSupabaseServerClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    signedInUserId = user?.id ?? null
  } catch {
    signedInUserId = null
  }

  if (signedInUserId && promo.max_uses_per_user !== null) {
    const { count, error: countError } = await supabaseAdmin
      .from('promo_code_redemptions')
      .select('id', { count: 'exact', head: true })
      .eq('promo_code_id', promo.id)
      .eq('user_id', signedInUserId)

    if (countError) {
      console.error('Promo redemption count lookup failed:', countError)
      return jsonError('Could not verify redeem code usage limit.', 500)
    }

    usedCount = count ?? 0
    if (usedCount >= promo.max_uses_per_user) {
      return jsonError(
        `You have already used "${promo.code}" the maximum ${promo.max_uses_per_user} ${
          promo.max_uses_per_user === 1 ? 'time' : 'times'
        } allowed for your account.`,
        400,
      )
    }
  }

  const remainingUses =
    promo.max_uses_per_user === null
      ? null
      : Math.max(0, promo.max_uses_per_user - usedCount)

  return NextResponse.json({
    valid: true,
    code: promo.code,
    discountPercent: promo.discount_percent,
    maxUsesPerUser: promo.max_uses_per_user,
    expiresAt: promo.expires_at ?? null,
    usedCount,
    remainingUses,
  })
}
