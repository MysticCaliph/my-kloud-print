import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import {
  createCombinedOfficialReceiptPdfBytes,
  createEcoStampSheetPdfBytes,
  createOfficialReceiptPdfBytes,
  type EcoSheetLayout,
  type OfficialReceiptData,
} from '@/lib/pdf-stamper'

export const runtime = 'nodejs'

let cachedLogoBytes: Uint8Array | null = null
let cachedSealBytes: Uint8Array | null = null

async function getProjectLogoBytes(): Promise<Uint8Array | undefined> {
  if (cachedLogoBytes) return cachedLogoBytes
  try {
    const buf = await readFile(path.join(process.cwd(), 'public', 'logo.jpg'))
    if (buf.byteLength > 0) {
      cachedLogoBytes = new Uint8Array(buf)
      return cachedLogoBytes
    }
  } catch {
    // Fallback to vector icon if file is not available
  }
  return undefined
}

async function getProjectSealBytes(): Promise<Uint8Array | undefined> {
  if (cachedSealBytes) return cachedSealBytes
  try {
    const buf = await readFile(path.join(process.cwd(), 'public', 'paid-seal-watermark.png'))
    if (buf.byteLength > 0) {
      cachedSealBytes = new Uint8Array(buf)
      return cachedSealBytes
    }
  } catch {
    // Fallback to vector seal if file is not available
  }
  return undefined
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
}

const MAX_COMBINED_ORDERS = 50
const JOB_SELECT_FIELDS =
  'id, token, user_id, customer_name, customer_phone, delivery_option, delivery_address, delivery_notes, total_pages, paper_size, color_mode, print_side, slides_per_page, upload_method, copies, total_cost_poisha, promo_code, discount_percent, discount_poisha, admin_discount_poisha, admin_discount_label, created_at, original_filename'

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams
  const rawIdsParam = searchParams.get('ids')
  const rawSingleId = searchParams.get('id')
  const mode = (searchParams.get('mode') || '').trim().toLowerCase()
  const isEcoSheet = mode === 'sheet'
  const perPage: EcoSheetLayout = searchParams.get('perPage') === '6' ? 6 : 4
  const combineParam = (searchParams.get('combine') || '').trim().toLowerCase()
  const combineIntoSingleSlot = combineParam === '1' || combineParam === 'true'
  const rawSlotsParam = searchParams.get('slots')
  const requestedSlots = rawSlotsParam
    ? rawSlotsParam
        .split(',')
        .map((v) => Math.floor(Number(v.trim())))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= perPage)
    : undefined

  const requestedIds = Array.from(
    new Set(
      (rawIdsParam ? rawIdsParam.split(',') : rawSingleId ? [rawSingleId] : [])
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  )

  if (requestedIds.length === 0) {
    return jsonError('A print job ID is required.', 400)
  }
  if (requestedIds.length > MAX_COMBINED_ORDERS) {
    return jsonError(`You can combine at most ${MAX_COMBINED_ORDERS} orders at a time.`, 400)
  }

  let supabase
  try {
    supabase = await createSupabaseServerClient()
  } catch (error) {
    console.error('Print stamp authentication configuration error:', error)
    return jsonError('Authentication is not configured on the server.', 503)
  }

  let user
  try {
    const {
      data: { user: authenticatedUser },
      error,
    } = await supabase.auth.getUser()
    if (error) throw error
    if (!authenticatedUser) return jsonError('User not authenticated.', 401)
    user = authenticatedUser
  } catch (error) {
    console.error('Print stamp authentication failed:', error)
    return jsonError('Could not verify the signed-in user.', 503)
  }

  let supabaseAdmin
  try {
    supabaseAdmin = createSupabaseAdminClient()
  } catch (error) {
    console.error('Print stamp administrative configuration error:', error)
    return jsonError('Print stamp service is not configured on the server.', 503)
  }

  const [{ data: profile, error: profileError }, { data: jobs, error: jobError }] =
    await Promise.all([
      supabaseAdmin.from('profiles').select('role').eq('id', user.id).maybeSingle(),
      supabaseAdmin.from('print_jobs').select(JOB_SELECT_FIELDS).in('id', requestedIds),
    ])

  if (profileError) {
    console.error('Print stamp role lookup failed:', profileError)
    return jsonError('Could not verify access permissions.', 503)
  }
  if (jobError) {
    console.error('Print stamp job lookup failed:', jobError)
    return jsonError('Could not load the print job.', 500)
  }
  if (!jobs || jobs.length === 0) {
    return jsonError('Print job not found.', 404)
  }

  const isOperatorOrAdmin = profile?.role === 'operator' || profile?.role === 'admin'

  if (requestedIds.length > 1 || isEcoSheet) {
    if (!isOperatorOrAdmin) {
      return jsonError('Only operators and admins can generate combined or batch stamp sheets.', 403)
    }
  } else {
    const singleJob = jobs[0]
    const isJobOwner = Boolean(singleJob.user_id && singleJob.user_id === user.id)
    if (!isOperatorOrAdmin && !isJobOwner) {
      return jsonError('You do not have permission to view this receipt.', 403)
    }
  }

  // Preserve the exact selection order requested by the admin
  const jobsById = new Map(jobs.map((job) => [job.id, job]))
  const orderedJobs = requestedIds
    .map((jobId) => jobsById.get(jobId))
    .filter((job): job is (typeof jobs)[number] => Boolean(job))

  if (orderedJobs.length === 0) {
    return jsonError('Print job not found.', 404)
  }

  // Batch-resolve missing customer names from profiles
  const missingNameUserIds = Array.from(
    new Set(
      orderedJobs
        .filter((job) => !(typeof job.customer_name === 'string' && job.customer_name.trim()))
        .map((job) => job.user_id)
        .filter((uid): uid is string => Boolean(uid)),
    ),
  )

  const profileNameMap = new Map<string, string>()
  if (missingNameUserIds.length > 0) {
    const { data: customerProfiles } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name')
      .in('id', missingNameUserIds)
    if (customerProfiles) {
      for (const customerProfile of customerProfiles) {
        if (customerProfile.id && customerProfile.full_name?.trim()) {
          profileNameMap.set(customerProfile.id, customerProfile.full_name.trim())
        }
      }
    }
  }

  try {
    const [logoBytes, sealBytes] = await Promise.all([
      getProjectLogoBytes(),
      getProjectSealBytes(),
    ])

    const receiptItems: OfficialReceiptData[] = orderedJobs.map((job) => {
      const resolvedCustomerName =
        (typeof job.customer_name === 'string' && job.customer_name.trim()) ||
        (job.user_id ? profileNameMap.get(job.user_id) : undefined) ||
        'Guest / Walk-in'

      return {
        order_token: job.token,
        customer_name: resolvedCustomerName,
        customer_phone: job.customer_phone,
        upload_method: job.upload_method || 'DIRECT',
        paper_size: job.paper_size,
        print_side: job.print_side || 'SINGLE',
        slides_per_page: job.slides_per_page ?? 1,
        page_count: job.total_pages,
        total_pages: job.total_pages,
        copies: job.copies,
        total_cost_poisha: job.total_cost_poisha,
        promo_code: job.promo_code,
        discount_percent: job.discount_percent,
        discount_poisha: job.discount_poisha,
        admin_discount_poisha: job.admin_discount_poisha,
        admin_discount_label: job.admin_discount_label,
        delivery_option: job.delivery_option,
        delivery_address: job.delivery_address,
        delivery_notes: job.delivery_notes,
        created_at: job.created_at,
        job_title: job.original_filename,
        logo_bytes: logoBytes,
        seal_bytes: sealBytes,
      }
    })

    if (isEcoSheet) {
      const pdfBytes = await createEcoStampSheetPdfBytes(receiptItems, perPage, {
        slots: requestedSlots && requestedSlots.length > 0 ? requestedSlots : undefined,
        combineIntoSingleSlot,
      })
      const filename =
        combineIntoSingleSlot && receiptItems.length > 1
          ? `Eco-Combined-Stamp-${receiptItems.length}-Orders-Slot-${requestedSlots?.[0] ?? 1}.pdf`
          : `Eco-Stamp-Sheet-${receiptItems.length}-Orders-${perPage}up.pdf`
      return new NextResponse(pdfBytes, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${filename}"`,
        },
      })
    }

    if (receiptItems.length === 1) {
      const pdfBytes = await createOfficialReceiptPdfBytes(receiptItems[0])
      const filenameToken = String(orderedJobs[0].token).replace(/[^A-Za-z0-9_-]/g, '_')
      return new NextResponse(pdfBytes, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="Receipt-${filenameToken}.pdf"`,
        },
      })
    }

    const pdfBytes = await createCombinedOfficialReceiptPdfBytes(receiptItems)
    return new NextResponse(pdfBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Combined-Receipt-${receiptItems.length}-Orders.pdf"`,
      },
    })
  } catch (error) {
    console.error('Print stamp PDF generation failed:', error)
    return jsonError(
      error instanceof Error ? error.message : 'Could not generate the print receipt.',
      500,
    )
  }
}
