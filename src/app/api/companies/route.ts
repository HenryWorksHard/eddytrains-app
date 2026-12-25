import { NextResponse } from 'next/server'
import { getAuthContext, unauthorized, forbidden } from '@/app/lib/auth-guard'
import { getSupabaseAdmin } from '@/lib/supabase-admin'

// Add or change a company (a gym or studio with several trainers and its own
// price). Super admin only. Removing one is in [id]/route.ts.

const text = (v: unknown, max = 120) => String(v ?? '').trim().slice(0, max)
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

/** The fields both forms share, or what is wrong with them. */
function details(body: Record<string, unknown>) {
  const name = text(body.name)
  const slug = text(body.slug, 60).toLowerCase()
  const priceText = text(body.customMonthlyPrice, 10)
  const price = priceText === '' ? null : Number(priceText)
  const maxTrainers = Number(text(body.maxTrainers, 6) || 5)
  if (!name || !SLUG.test(slug)) return { error: 'Give the company a name, and a short link name using letters, numbers and dashes.' }
  if (price !== null && (!Number.isInteger(price) || price < 0)) return { error: 'The monthly price should be a whole number of dollars.' }
  if (!Number.isInteger(maxTrainers) || maxTrainers < 1) return { error: 'The number of trainers should be 1 or more.' }
  return { row: { name, slug, custom_monthly_price: price, max_trainers: maxTrainers } }
}

export async function POST(req: Request) {
  const ctx = await getAuthContext()
  if (!ctx) return unauthorized()
  if (ctx.role !== 'super_admin') return forbidden()

  const body = await req.json().catch(() => ({}))
  const { row, error } = details(body)
  if (!row) return bad(error!)
  const email = text(body.adminEmail, 254).toLowerCase()
  const password = String(body.adminPassword ?? '')
  if (!email.includes('@') || password.length < 6) return bad('The company needs an admin email and a password of 6 characters or more.')

  const admin = getSupabaseAdmin()
  const { data: taken } = await admin.from('organizations').select('id').eq('slug', row.slug).maybeSingle()
  if (taken) return bad('That link name is already taken.')

  const { data: auth, error: authError } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (authError || !auth.user) return bad(authError?.message ?? 'Could not create the admin login.')
  const userId = auth.user.id

  // From here on, anything that fails takes the new login away again, so the
  // same email can be used for another try.
  const { data: org, error: orgError } = await admin
    .from('organizations')
    .insert({ ...row, owner_id: userId, organization_type: 'company', subscription_status: 'active' })
    .select('id')
    .single()
  if (orgError || !org) {
    console.error('[companies] create failed:', orgError?.message)
    await admin.auth.admin.deleteUser(userId)
    return bad('Could not create the company.', 500)
  }
  const { error: profileError } = await admin.from('profiles').upsert({
    id: userId,
    email,
    full_name: text(body.adminFullName) || null,
    role: 'company_admin',
    organization_id: org.id,
    company_id: org.id,
    is_active: true,
  })
  if (profileError) {
    console.error('[companies] admin profile failed:', profileError.message)
    await admin.from('organizations').delete().eq('id', org.id)
    await admin.auth.admin.deleteUser(userId)
    return bad('Could not create the company admin.', 500)
  }
  return NextResponse.json({ ok: true, id: org.id })
}

export async function PATCH(req: Request) {
  const ctx = await getAuthContext()
  if (!ctx) return unauthorized()
  if (ctx.role !== 'super_admin') return forbidden()

  const body = await req.json().catch(() => ({}))
  const { row, error } = details(body)
  if (!row) return bad(error!)

  const admin = getSupabaseAdmin()
  const { data: taken } = await admin.from('organizations').select('id').eq('slug', row.slug).neq('id', text(body.id)).maybeSingle()
  if (taken) return bad('That link name is already taken.')
  const { data, error: saveError } = await admin.from('organizations').update(row).eq('id', text(body.id)).eq('organization_type', 'company').select('id').maybeSingle()
  if (saveError) {
    console.error('[companies] update failed:', saveError.message)
    return bad('Could not save the company.', 500)
  }
  return data ? NextResponse.json({ ok: true }) : bad('That company was not found.', 404)
}
