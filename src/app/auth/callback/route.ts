import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/app/lib/supabase/server'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  // Only a same-site path. "//evil.com", or a backslash after the slash, would turn
  // `${origin}${next}` into a redirect off the site.
  const requested = searchParams.get('next') ?? '/dashboard'
  const next = /^\/(?![\/\\])/.test(requested) ? requested : '/dashboard'

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`)
    }
    console.error('OAuth callback error:', error)
  }

  return NextResponse.redirect(`${origin}/login?error=oauth_failed`)
}
