import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function jsonError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status })
}

async function authorizeOperator() {
  let supabase
  try {
    supabase = await createSupabaseServerClient()
  } catch (error) {
    console.error('Admin receiving places auth config error:', error)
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
    console.error('Admin receiving places admin client error:', error)
    return { errorResponse: jsonError('Receiving places service is not configured.', 503) }
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  if (profileError) {
    console.error('Admin receiving places role lookup failed:', profileError)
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

  const { data, error } = await supabaseAdmin
    .from('receiving_places')
    .select('id, label, is_active, sort_order, created_at')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (error) {
    console.error('Fetch receiving places failed:', error)
    return jsonError(error.message, 500)
  }

  return NextResponse.json({
    success: true,
    places: (data ?? []).map((row) => ({
      id: row.id,
      label: row.label,
      isActive: row.is_active,
      sortOrder: row.sort_order,
      createdAt: row.created_at,
    })),
  })
}

export async function POST(request: Request) {
  const auth = await authorizeOperator()
  if ('errorResponse' in auth) return auth.errorResponse
  const { supabaseAdmin } = auth

  let body: { label?: unknown; sortOrder?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return jsonError('Request must contain valid JSON.', 400)
  }

  const label = typeof body.label === 'string' ? body.label.trim() : ''
  if (label.length < 2 || label.length > 200) {
    return jsonError('Receiving place name must be between 2 and 200 characters.', 400)
  }

  let sortOrder = Number(body.sortOrder)
  if (!Number.isInteger(sortOrder)) {
    const { data: maxRow } = await supabaseAdmin
      .from('receiving_places')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1)
      .maybeSingle()
    sortOrder = (maxRow?.sort_order ?? 0) + 1
  }

  const { data: created, error } = await supabaseAdmin
    .from('receiving_places')
    .insert({
      label,
      is_active: true,
      sort_order: sortOrder,
    })
    .select('id, label, is_active, sort_order, created_at')
    .single()

  if (error) {
    console.error('Create receiving place failed:', error)
    return jsonError(error.message, 500)
  }

  return NextResponse.json(
    {
      success: true,
      place: {
        id: created.id,
        label: created.label,
        isActive: created.is_active,
        sortOrder: created.sort_order,
        createdAt: created.created_at,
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
    label?: unknown
    isActive?: unknown
    sortOrder?: unknown
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return jsonError('Request must contain valid JSON.', 400)
  }

  if (typeof body.id !== 'string' || !UUID_PATTERN.test(body.id)) {
    return jsonError('A valid receiving place ID is required.', 400)
  }

  const updates: Record<string, unknown> = {}
  if (body.label !== undefined) {
    const cleanLabel = typeof body.label === 'string' ? body.label.trim() : ''
    if (cleanLabel.length < 2 || cleanLabel.length > 200) {
      return jsonError('Receiving place name must be between 2 and 200 characters.', 400)
    }
    updates.label = cleanLabel
  }
  if (typeof body.isActive === 'boolean') {
    updates.is_active = body.isActive
  }
  if (body.sortOrder !== undefined) {
    const parsedOrder = Number(body.sortOrder)
    if (!Number.isInteger(parsedOrder)) {
      return jsonError('Sort order must be a whole number.', 400)
    }
    updates.sort_order = parsedOrder
  }

  if (Object.keys(updates).length === 0) {
    return jsonError('No valid fields to update.', 400)
  }

  const { error } = await supabaseAdmin
    .from('receiving_places')
    .update(updates)
    .eq('id', body.id)

  if (error) {
    console.error('Update receiving place failed:', error)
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
    return jsonError('A valid receiving place ID is required.', 400)
  }

  const { error } = await supabaseAdmin
    .from('receiving_places')
    .delete()
    .eq('id', id)

  if (error) {
    console.error('Delete receiving place failed:', error)
    return jsonError(error.message, 500)
  }

  return NextResponse.json({ success: true })
}
