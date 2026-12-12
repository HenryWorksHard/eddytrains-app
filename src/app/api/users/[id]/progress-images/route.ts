import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthContext, unauthorized, forbidden, authorizeUserAccess } from '@/app/lib/auth-guard'
import { signStorageUrls } from '@/app/lib/storage-urls'

function getAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    }
  )
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await getAuthContext()
    if (!ctx) return unauthorized()
    const { id: userId } = await params
    const gate = await authorizeUserAccess(ctx, userId)
    if (!gate.profile) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    if (!gate.allowed) return forbidden()
    const adminClient = getAdminClient()

    const { data, error } = await adminClient
      .from('progress_images')
      .select('*')
      .eq('client_id', userId)
      .order('created_at', { ascending: false })
    
    if (error) {
      console.error('Error fetching progress images:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    
    // The progress-images bucket is private and the stored image_url is the
    // public-style URL, which 404s. Sign each photo here, after the access
    // check above (self, same-org trainer roles, super_admin), with the
    // service-role client: the storage read policy only covers trainer and
    // company_admin, so the caller's own session can't be relied on to sign.
    // ownerId limits signing to this client's own folder.
    const rows = data || []
    const signed = await signStorageUrls(
      adminClient,
      'progress-images',
      rows.map((row) => row.image_url as string | null),
      { ownerId: userId },
    )

    return NextResponse.json(
      { data: rows.map((row, i) => ({ ...row, signed_url: signed[i] })) },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (error) {
    console.error('Progress images fetch error:', error)
    return NextResponse.json({ error: 'Failed to fetch progress images' }, { status: 500 })
  }
}
