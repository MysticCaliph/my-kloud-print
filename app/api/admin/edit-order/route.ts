import { NextResponse } from 'next/server'
import {
  MAX_COPIES,
  calculatePrice,
  isCustomDeliveryOption,
  normalizeSlidesPerPage,
  type PaperSize,
} from '@/lib/print'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_PAGES = 2000

function jsonError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status })
}

export async function PATCH(request: Request) {
  let supabase
  try {
    supabase = await createSupabaseServerClient()
  } catch (error) {
    console.error('Admin edit order auth config error:', error)
    return jsonError('Authentication is not configured on the server.', 503)
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return jsonError('User not authenticated.', 401)
  }

  let supabaseAdmin
  try {
    supabaseAdmin = createSupabaseAdminClient()
  } catch (error) {
    console.error('Admin edit order client error:', error)
    return jsonError('Order editing service is not configured on the server.', 503)
  }

  const { data: operator, error: operatorError } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  if (operatorError) {
    console.error('Admin edit order operator check error:', operatorError)
    return jsonError('Could not verify operator access.', 503)
  }
  if (operator?.role !== 'operator' && operator?.role !== 'admin') {
    return jsonError('Unauthorized: Operator access required.', 403)
  }

  let body: Record<string, unknown>
  try {
    const parsed: unknown = await request.json()
    if (typeof parsed !== 'object' || parsed === null) {
      return jsonError('A JSON payload is required.', 400)
    }
    body = parsed as Record<string, unknown>
  } catch {
    return jsonError('Request must contain valid JSON.', 400)
  }

  const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : ''
  if (!UUID_PATTERN.test(jobId)) {
    return jsonError('A valid print job ID is required.', 400)
  }

  const totalPages = Number(body.totalPages)
  const copies = Number(body.copies)
  const rawPaperSize = typeof body.paperSize === 'string' ? body.paperSize.trim() : ''
  const paperSize: PaperSize =
    rawPaperSize.toUpperCase() === 'LEGAL' ? 'Legal' : 'A4'
  const dbPaperSize = rawPaperSize.toUpperCase() === 'LEGAL' ? 'Legal' : 'A4'
  const printSide: 'SINGLE' | 'DUPLEX' =
    typeof body.printSide === 'string' && body.printSide.toUpperCase() === 'DUPLEX'
      ? 'DUPLEX'
      : 'SINGLE'
  const slidesPerPage = normalizeSlidesPerPage(body.slidesPerPage)
  const deliveryOption =
    typeof body.deliveryOption === 'string' && body.deliveryOption.trim()
      ? body.deliveryOption.trim().slice(0, 200)
      : 'Not specified (Customer skipped)'
  const deliveryAddress =
    typeof body.deliveryAddress === 'string' ? body.deliveryAddress.trim().slice(0, 200) : ''
  const deliveryNotes =
    typeof body.deliveryNotes === 'string' ? body.deliveryNotes.trim().slice(0, 500) : ''
  const discountPercent = Math.min(
    100,
    Math.max(0, Math.floor(Number(body.discountPercent) || 0)),
  )

  if (!Number.isSafeInteger(totalPages) || totalPages < 1 || totalPages > MAX_PAGES) {
    return jsonError(`Total pages must be between 1 and ${MAX_PAGES}.`, 400)
  }
  if (!Number.isSafeInteger(copies) || copies < 1 || copies > MAX_COPIES) {
    return jsonError(`Copies must be between 1 and ${MAX_COPIES}.`, 400)
  }
  if (isCustomDeliveryOption(deliveryOption) && !deliveryAddress) {
    return jsonError(
      'Enter a custom delivery location / place name for "Any Other Place (Charge Applicable)".',
      400,
    )
  }

  const price = calculatePrice(totalPages, {
    color: 'bw',
    paperSize,
    side: printSide === 'DUPLEX' ? 'duplex' : 'single',
    slidesPerPage,
    copies,
    deliveryOption,
    discountPercent,
  })

  const { data: rpcData, error: rpcError } = await supabaseAdmin.rpc('admin_edit_print_job', {
    p_job_id: jobId,
    p_total_pages: totalPages,
    p_paper_size: dbPaperSize,
    p_print_side: printSide,
    p_slides_per_page: slidesPerPage,
    p_copies: copies,
    p_delivery_option: deliveryOption,
    p_delivery_address: isCustomDeliveryOption(deliveryOption) ? deliveryAddress : '',
    p_delivery_notes: deliveryNotes,
    p_discount_percent: price.discountPercent,
    p_discount_poisha: price.discountPoisha,
    p_total_cost_poisha: price.grandTotalPoisha,
  })

  if (rpcError) {
    console.error('Admin edit print job RPC failed:', rpcError)
    const status = rpcError.message.toLowerCase().includes('insufficient') ? 400 : 500
    return jsonError(rpcError.message, status)
  }

  const result = (rpcData ?? {}) as {
    old_total_poisha?: number
    new_total_poisha?: number
    delta_poisha?: number
  }

  return NextResponse.json({
    success: true,
    oldTotalPoisha: Number(result.old_total_poisha ?? 0),
    newTotalPoisha: Number(result.new_total_poisha ?? price.grandTotalPoisha),
    deltaPoisha: Number(result.delta_poisha ?? 0),
  })
}
