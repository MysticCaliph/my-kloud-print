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
const MAX_BATCH_ORDERS = 50

function jsonError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status })
}

async function authorizeOperator() {
  let supabase
  try {
    supabase = await createSupabaseServerClient()
  } catch (error) {
    console.error('Admin edit order auth config error:', error)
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
    console.error('Admin edit order client error:', error)
    return { errorResponse: jsonError('Order editing service is not configured on the server.', 503) }
  }

  const { data: operator, error: operatorError } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  if (operatorError) {
    console.error('Admin edit order operator check error:', operatorError)
    return { errorResponse: jsonError('Could not verify operator access.', 503) }
  }
  if (operator?.role !== 'operator' && operator?.role !== 'admin') {
    return { errorResponse: jsonError('Unauthorized: Operator access required.', 403) }
  }

  return { user, supabaseAdmin }
}

export async function PATCH(request: Request) {
  const auth = await authorizeOperator()
  if ('errorResponse' in auth) return auth.errorResponse
  const { supabaseAdmin } = auth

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
  const customerName =
    typeof body.customerName === 'string' && body.customerName.trim()
      ? body.customerName.trim().slice(0, 120)
      : null
  const customerPhone =
    typeof body.customerPhone === 'string' && body.customerPhone.trim()
      ? body.customerPhone.trim().slice(0, 40)
      : null
  const discountPercent = Math.min(
    100,
    Math.max(0, Math.floor(Number(body.discountPercent) || 0)),
  )
  const rawAdminDiscountPoisha =
    body.adminDiscountPoisha !== undefined
      ? Math.round(Number(body.adminDiscountPoisha) || 0)
      : body.adminDiscountBdt !== undefined
        ? Math.round((Number(body.adminDiscountBdt) || 0) * 100)
        : 0
  if (!Number.isFinite(rawAdminDiscountPoisha) || rawAdminDiscountPoisha < 0) {
    return jsonError('Cashback / off amount must be 0 or greater.', 400)
  }
  const adminDiscountLabel =
    typeof body.adminDiscountLabel === 'string' && body.adminDiscountLabel.trim()
      ? body.adminDiscountLabel.trim().slice(0, 60)
      : null
  const acceptOrder = Boolean(body.acceptOrder)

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

  const clampedAdminDiscountPoisha = Math.min(
    Math.max(0, rawAdminDiscountPoisha),
    price.grandTotalPoisha,
  )
  const finalTotalPoisha = Math.max(0, price.grandTotalPoisha - clampedAdminDiscountPoisha)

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
    p_total_cost_poisha: finalTotalPoisha,
    p_customer_name: customerName,
    p_customer_phone: customerPhone,
    p_admin_discount_poisha: clampedAdminDiscountPoisha,
    p_admin_discount_label: clampedAdminDiscountPoisha > 0 ? adminDiscountLabel : null,
    p_new_status: acceptOrder ? 'PRINTED' : null,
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
    wallet_adjusted?: boolean
  }

  return NextResponse.json({
    success: true,
    oldTotalPoisha: Number(result.old_total_poisha ?? 0),
    newTotalPoisha: Number(result.new_total_poisha ?? finalTotalPoisha),
    deltaPoisha: Number(result.delta_poisha ?? 0),
    adminDiscountPoisha: clampedAdminDiscountPoisha,
    walletAdjusted: Boolean(result.wallet_adjusted),
  })
}

// Apply edits, % discount, and/or flat cashback across multiple selected orders (for combined stamps)
export async function POST(request: Request) {
  const auth = await authorizeOperator()
  if ('errorResponse' in auth) return auth.errorResponse
  const { supabaseAdmin } = auth

  interface BatchOrderEditInput {
    jobId?: unknown
    totalPages?: unknown
    paperSize?: unknown
    printSide?: unknown
    slidesPerPage?: unknown
    copies?: unknown
    deliveryOption?: unknown
    deliveryAddress?: unknown
    deliveryNotes?: unknown
    discountPercent?: unknown
    adminDiscountPoisha?: unknown
  }

  let body: {
    orders?: BatchOrderEditInput[]
    jobIds?: unknown
    totalCashbackBdt?: unknown
    customerName?: unknown
    customerPhone?: unknown
    adminDiscountLabel?: unknown
    acceptOrders?: unknown
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return jsonError('Request must contain valid JSON.', 400)
  }

  const sharedCustomerName =
    typeof body.customerName === 'string' && body.customerName.trim()
      ? body.customerName.trim().slice(0, 120)
      : null
  const sharedCustomerPhone =
    typeof body.customerPhone === 'string' && body.customerPhone.trim()
      ? body.customerPhone.trim().slice(0, 40)
      : null
  const adminDiscountLabel =
    typeof body.adminDiscountLabel === 'string' && body.adminDiscountLabel.trim()
      ? body.adminDiscountLabel.trim().slice(0, 60)
      : 'Cashback / Bundle Off'
  const acceptOrders = Boolean(body.acceptOrders)

  // Full per-order payload from Combined Stamp Editor Modal
  if (Array.isArray(body.orders) && body.orders.length > 0) {
    if (body.orders.length > MAX_BATCH_ORDERS) {
      return jsonError(`Select at most ${MAX_BATCH_ORDERS} orders at a time.`, 400)
    }

    const parsedItems: Array<{
      jobId: string
      totalPages: number
      paperSize: PaperSize
      printSide: 'SINGLE' | 'DUPLEX'
      slidesPerPage: ReturnType<typeof normalizeSlidesPerPage>
      copies: number
      deliveryOption: string
      deliveryAddress: string
      deliveryNotes: string
      discountPercent: number
      requestedAdminDiscountPoisha: number
    }> = []

    const seenIds = new Set<string>()
    for (const item of body.orders) {
      const jobId = typeof item.jobId === 'string' ? item.jobId.trim() : ''
      if (!UUID_PATTERN.test(jobId) || seenIds.has(jobId)) {
        return jsonError('Every order must have a valid, unique job ID.', 400)
      }
      seenIds.add(jobId)

      const totalPages = Number(item.totalPages)
      const copies = Number(item.copies)
      if (!Number.isSafeInteger(totalPages) || totalPages < 1 || totalPages > MAX_PAGES) {
        return jsonError(`Total pages must be between 1 and ${MAX_PAGES}.`, 400)
      }
      if (!Number.isSafeInteger(copies) || copies < 1 || copies > MAX_COPIES) {
        return jsonError(`Copies must be between 1 and ${MAX_COPIES}.`, 400)
      }

      const rawPaper = typeof item.paperSize === 'string' ? item.paperSize.trim() : ''
      const paperSize: PaperSize = rawPaper.toUpperCase() === 'LEGAL' ? 'Legal' : 'A4'
      const printSide: 'SINGLE' | 'DUPLEX' =
        typeof item.printSide === 'string' && item.printSide.toUpperCase() === 'DUPLEX'
          ? 'DUPLEX'
          : 'SINGLE'
      const slidesPerPage = normalizeSlidesPerPage(item.slidesPerPage)
      const deliveryOption =
        typeof item.deliveryOption === 'string' && item.deliveryOption.trim()
          ? item.deliveryOption.trim().slice(0, 200)
          : 'Not specified (Customer skipped)'
      const deliveryAddress =
        typeof item.deliveryAddress === 'string' ? item.deliveryAddress.trim().slice(0, 200) : ''
      if (isCustomDeliveryOption(deliveryOption) && !deliveryAddress) {
        return jsonError(
          'Enter a custom delivery location / place name for "Any Other Place (Charge Applicable)".',
          400,
        )
      }
      const deliveryNotes =
        typeof item.deliveryNotes === 'string' ? item.deliveryNotes.trim().slice(0, 500) : ''
      const discountPercent = Math.min(
        100,
        Math.max(0, Math.floor(Number(item.discountPercent) || 0)),
      )
      const requestedAdminDiscountPoisha = Math.max(
        0,
        Math.round(Number(item.adminDiscountPoisha) || 0),
      )

      parsedItems.push({
        jobId,
        totalPages,
        paperSize,
        printSide,
        slidesPerPage,
        copies,
        deliveryOption,
        deliveryAddress,
        deliveryNotes,
        discountPercent,
        requestedAdminDiscountPoisha,
      })
    }

    const { data: existingJobs, error: lookupError } = await supabaseAdmin
      .from('print_jobs')
      .select('id, status')
      .in(
        'id',
        parsedItems.map((i) => i.jobId),
      )

    if (lookupError || !existingJobs) {
      return jsonError('Could not load selected orders.', 500)
    }

    const statusById = new Map(existingJobs.map((j) => [j.id, String(j.status || '')]))
    let totalDeltaPoisha = 0
    let updatedCount = 0

    for (const item of parsedItems) {
      const currentStatus = (statusById.get(item.jobId) || '').toLowerCase()
      if (!statusById.has(item.jobId) || currentStatus === 'cancelled' || currentStatus === 'canceled') {
        continue
      }

      const price = calculatePrice(item.totalPages, {
        color: 'bw',
        paperSize: item.paperSize,
        side: item.printSide === 'DUPLEX' ? 'duplex' : 'single',
        slidesPerPage: item.slidesPerPage,
        copies: item.copies,
        deliveryOption: item.deliveryOption,
        discountPercent: item.discountPercent,
      })

      const clampedAdminDiscountPoisha = Math.min(
        item.requestedAdminDiscountPoisha,
        price.grandTotalPoisha,
      )
      const finalTotalPoisha = Math.max(0, price.grandTotalPoisha - clampedAdminDiscountPoisha)
      const isPending = !['printed', 'dispatched', 'delivered', 'cancelled', 'canceled'].includes(
        currentStatus,
      )

      const { data: rpcData, error: rpcError } = await supabaseAdmin.rpc('admin_edit_print_job', {
        p_job_id: item.jobId,
        p_total_pages: item.totalPages,
        p_paper_size: item.paperSize,
        p_print_side: item.printSide,
        p_slides_per_page: item.slidesPerPage,
        p_copies: item.copies,
        p_delivery_option: item.deliveryOption,
        p_delivery_address: isCustomDeliveryOption(item.deliveryOption) ? item.deliveryAddress : '',
        p_delivery_notes: item.deliveryNotes,
        p_discount_percent: price.discountPercent,
        p_discount_poisha: price.discountPoisha,
        p_total_cost_poisha: finalTotalPoisha,
        p_customer_name: sharedCustomerName,
        p_customer_phone: sharedCustomerPhone,
        p_admin_discount_poisha: clampedAdminDiscountPoisha,
        p_admin_discount_label: clampedAdminDiscountPoisha > 0 ? adminDiscountLabel : null,
        p_new_status: acceptOrders && isPending ? 'PRINTED' : null,
      })

      if (rpcError) {
        console.error('Combined edit RPC failed for job:', item.jobId, rpcError)
        const status = rpcError.message.toLowerCase().includes('insufficient') ? 400 : 500
        return jsonError(rpcError.message, status)
      }

      const result = (rpcData ?? {}) as { delta_poisha?: number }
      totalDeltaPoisha += Number(result.delta_poisha ?? 0)
      updatedCount += 1
    }

    return NextResponse.json({
      success: true,
      updatedCount,
      totalDeltaPoisha,
      totalRefundedPoisha: totalDeltaPoisha < 0 ? Math.abs(totalDeltaPoisha) : 0,
    })
  }

  // Fallback legacy simple batch cashback payload ({ jobIds, totalCashbackBdt })
  const rawIds = Array.isArray(body.jobIds) ? body.jobIds : []
  const jobIds = Array.from(
    new Set(
      rawIds
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim())
        .filter((v) => UUID_PATTERN.test(v)),
    ),
  )

  if (jobIds.length === 0 || jobIds.length > MAX_BATCH_ORDERS) {
    return jsonError(`Select between 1 and ${MAX_BATCH_ORDERS} valid orders.`, 400)
  }

  const requestedCashbackPoisha = Math.round((Number(body.totalCashbackBdt) || 0) * 100)
  if (!Number.isFinite(requestedCashbackPoisha) || requestedCashbackPoisha < 0) {
    return jsonError('Cashback / off amount must be 0 or greater.', 400)
  }

  const { data: jobs, error: jobsError } = await supabaseAdmin
    .from('print_jobs')
    .select(
      'id, status, total_pages, paper_size, print_side, slides_per_page, copies, delivery_option, delivery_address, delivery_notes, discount_percent, discount_poisha, admin_discount_poisha, total_cost_poisha',
    )
    .in('id', jobIds)

  if (jobsError || !jobs || jobs.length === 0) {
    return jsonError('Could not load the selected orders.', 404)
  }

  const jobsById = new Map(jobs.map((j) => [j.id, j]))
  const orderedJobs = jobIds
    .map((id) => jobsById.get(id))
    .filter((j): j is (typeof jobs)[number] => Boolean(j))
    .filter((j) => !['cancelled', 'canceled'].includes(String(j.status || '').toLowerCase()))

  if (orderedJobs.length === 0) {
    return jsonError('No editable (non-cancelled) orders were found.', 400)
  }

  let remainingOffPoisha = requestedCashbackPoisha
  let totalDeltaPoisha = 0
  let updatedCount = 0

  for (const job of orderedJobs) {
    const currentTotalPoisha = Math.max(0, Number(job.total_cost_poisha ?? 0))
    const existingAdminDiscount = Math.max(0, Number(job.admin_discount_poisha ?? 0))
    const extraOffForThisJob = Math.min(remainingOffPoisha, currentTotalPoisha)
    remainingOffPoisha -= extraOffForThisJob

    const isPending = !['printed', 'dispatched', 'delivered', 'cancelled', 'canceled'].includes(
      String(job.status || '').toLowerCase(),
    )
    const shouldUpdateStatus = acceptOrders && isPending

    if (extraOffForThisJob === 0 && !shouldUpdateStatus) {
      continue
    }

    const newAdminDiscountPoisha = existingAdminDiscount + extraOffForThisJob
    const newTotalPoisha = Math.max(0, currentTotalPoisha - extraOffForThisJob)

    const { data: rpcData, error: rpcError } = await supabaseAdmin.rpc('admin_edit_print_job', {
      p_job_id: job.id,
      p_total_pages: job.total_pages,
      p_paper_size: job.paper_size === 'LEGAL' ? 'Legal' : job.paper_size,
      p_print_side: job.print_side === 'DUPLEX' ? 'DUPLEX' : 'SINGLE',
      p_slides_per_page: normalizeSlidesPerPage(job.slides_per_page),
      p_copies: job.copies,
      p_delivery_option: job.delivery_option || 'Not specified (Customer skipped)',
      p_delivery_address: job.delivery_address || '',
      p_delivery_notes: job.delivery_notes || '',
      p_discount_percent: Number(job.discount_percent ?? 0),
      p_discount_poisha: Number(job.discount_poisha ?? 0),
      p_total_cost_poisha: newTotalPoisha,
      p_customer_name: sharedCustomerName,
      p_customer_phone: sharedCustomerPhone,
      p_admin_discount_poisha: newAdminDiscountPoisha,
      p_admin_discount_label: newAdminDiscountPoisha > 0 ? adminDiscountLabel : null,
      p_new_status: shouldUpdateStatus ? 'PRINTED' : null,
    })

    if (rpcError) {
      console.error('Batch cashback RPC failed for job:', job.id, rpcError)
      return jsonError(rpcError.message, 500)
    }

    const result = (rpcData ?? {}) as { delta_poisha?: number }
    totalDeltaPoisha += Number(result.delta_poisha ?? 0)
    updatedCount += 1
  }

  return NextResponse.json({
    success: true,
    updatedCount,
    totalDeltaPoisha,
    totalRefundedPoisha: totalDeltaPoisha < 0 ? Math.abs(totalDeltaPoisha) : 0,
  })
}
