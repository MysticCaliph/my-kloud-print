import { NextResponse } from 'next/server'
import { DEFAULT_RECEIVING_PLACE_LABELS } from '@/lib/receiving-places'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const supabaseAdmin = createSupabaseAdminClient()
    const { data, error } = await supabaseAdmin
      .from('receiving_places')
      .select('id, label, is_active, sort_order, created_at')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })

    if (error) throw error

    return NextResponse.json(
      {
        success: true,
        places: (data ?? []).map((row) => ({
          id: row.id,
          label: row.label,
          isActive: row.is_active,
          sortOrder: row.sort_order,
          createdAt: row.created_at,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    console.error('Failed to load receiving places, using fallback defaults:', error)
    return NextResponse.json(
      {
        success: true,
        places: DEFAULT_RECEIVING_PLACE_LABELS.map((label, idx) => ({
          id: `default-${idx + 1}`,
          label,
          isActive: true,
          sortOrder: idx + 1,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
