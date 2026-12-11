import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const supabaseAdmin = createSupabaseAdminClient()
    const { error } = await supabaseAdmin.from('profiles').select('id').limit(1)
    if (error) {
      console.error('Health check database ping failed:', error)
      return NextResponse.json(
        { status: 'degraded', database: 'error', timestamp: new Date().toISOString() },
        { status: 503 },
      )
    }

    return NextResponse.json(
      { status: 'ok', database: 'connected', timestamp: new Date().toISOString() },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      },
    )
  } catch (error) {
    console.error('Health check configuration error:', error)
    return NextResponse.json(
      { status: 'error', database: 'unconfigured', timestamp: new Date().toISOString() },
      { status: 503 },
    )
  }
}
