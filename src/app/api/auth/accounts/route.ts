import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/app/lib/supabase/server'
import { getVerifiedUser } from '@/app/lib/auth-claims'
import { signStorageUrls } from '@/app/lib/storage-urls'
import { IMPERSONATION_COOKIE } from '@/app/lib/impersonation'
import { MAX_KEPT, readJar, writeJar, type KeptAccount } from '@/app/lib/account-jar'

/**
 * The account switcher (see lib/account-jar.ts for where sign-ins are kept).
 *
 *   GET                          the account in use and the others, no tokens
 *   POST { action: 'keep' }      remember the account in use, before signing in to another
 *   POST { action: 'switch', id }
 *   POST { action: 'next', leaving }  after a sign-out: open the next account, if there is one
 *   POST { action: 'clear' }     sign the others out too
 *
 * Middleware leaves this path alone, so nothing else renews a session or
 * writes its cookies while one is being swapped for another.
 */

const NO_SESSION = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } }
const service = () => createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, NO_SESSION)

const AUTH_URL = `${process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, '')}/auth/v1`
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? ''

/**
 * A fresh session from a kept refresh token. Asked for directly rather than
 * through a Supabase client: the client retries for 30 seconds when sign-in
 * is down, with someone looking at a stuck menu, and a refused token wipes
 * the session of the client that tried it.
 */
async function renew(rt: string): Promise<{ id: string; access: string; refresh: string } | 'gone' | 'retry'> {
  try {
    const res = await fetch(`${AUTH_URL}/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: rt }),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    if (res.status === 429 || res.status >= 500) return 'retry'
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.access_token || !data.refresh_token || !data.user?.id) return 'gone'
    return { id: data.user.id, access: data.access_token, refresh: data.refresh_token }
  } catch {
    return 'retry'
  }
}

const homeFor = (role: string | null | undefined) => (role === 'super_admin' ? '/platform' : '/dashboard')

/** Admin first, then trainers, then clients, so the list never reorders. */
const RANK: Record<string, number> = { super_admin: 0, company_admin: 1, admin: 2, trainer: 3, client: 4 }

/** Swap the signed-in session for a kept one. */
async function open(session: SupabaseClient, account: KeptAccount): Promise<'ok' | 'gone' | 'retry'> {
  const fresh = await renew(account.rt)
  if (typeof fresh === 'string') return fresh
  if (fresh.id !== account.id) return 'gone'
  account.rt = fresh.refresh // the old one is spent, whatever happens next
  const { error } = await session.auth.setSession({ access_token: fresh.access, refresh_token: fresh.refresh })
  return error ? 'retry' : 'ok'
}

export async function GET() {
  const session = await createClient()
  const user = await getVerifiedUser(session)
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const kept = (await readJar(await cookies())).filter((a) => a.id !== user.id)
  const admin = service()
  const { data, error } = await admin
    .from('profiles')
    .select('id, full_name, email, role, profile_picture_url')
    .in('id', [user.id, ...kept.map((a) => a.id)])
  if (error || !data) return NextResponse.json({ error: 'unavailable' }, { status: 503 })

  const accounts = await Promise.all(
    data.map(async (p) => ({
      id: p.id as string,
      name: (p.full_name as string | null)?.trim() || (p.email as string | null) || 'Account',
      email: p.email as string | null,
      role: (p.role as string | null) || 'client',
      picture: p.profile_picture_url
        ? (await signStorageUrls(admin, 'profile-pictures', [p.profile_picture_url], { ownerId: p.id }))[0]
        : null,
    })),
  )
  const current = accounts.find((a) => a.id === user.id)
  if (!current) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const others = accounts
    .filter((a) => a.id !== user.id)
    .sort((a, b) => (RANK[a.role] ?? 9) - (RANK[b.role] ?? 9) || a.name.localeCompare(b.name))
  return NextResponse.json({ current, others, full: others.length >= MAX_KEPT }, { headers: { 'cache-control': 'no-store' } })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { action?: unknown; id?: unknown; leaving?: unknown } | null
  const store = await cookies()
  const jar = await readJar(store)
  const session = await createClient()

  // What the last account left behind: viewing-as, and middleware's short
  // copy of its role.
  const clearLeftovers = () => {
    store.set(IMPERSONATION_COOKIE, '', { path: '/', maxAge: 0 })
    store.set('cmpd-profile-cache', '', { path: '/', maxAge: 0 })
  }
  const arrive = async (id: string) => {
    clearLeftovers()
    const { data } = await service().from('profiles').select('role').eq('id', id).single()
    return NextResponse.json({ to: homeFor(data?.role) })
  }
  /** The account in use, as it would be kept. */
  const inUse = async (): Promise<KeptAccount | null> => {
    const user = await getVerifiedUser(session)
    if (!user) return null
    const { data } = await session.auth.getSession()
    return data.session?.refresh_token ? { id: user.id, rt: data.session.refresh_token } : null
  }

  if (body?.action === 'keep') {
    const me = await inUse()
    if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    const rest = jar.filter((a) => a.id !== me.id)
    if (rest.length >= MAX_KEPT) {
      return NextResponse.json({ error: `You can have up to ${MAX_KEPT + 1} accounts on one device.` }, { status: 409 })
    }
    await writeJar(store, [me, ...rest])
    return NextResponse.json({ ok: true })
  }

  if (body?.action === 'switch') {
    const target = jar.find((a) => a.id === body.id)
    if (!target) return NextResponse.json({ error: 'gone' }, { status: 410 })
    const me = await inUse()
    if (me?.id === target.id) return arrive(target.id)
    const result = await open(session, target)
    if (result === 'retry') {
      await writeJar(store, jar)
      return NextResponse.json({ error: 'unavailable' }, { status: 503 })
    }
    const rest = jar.filter((a) => a.id !== target.id && a.id !== me?.id)
    if (result === 'gone') {
      await writeJar(store, rest)
      return NextResponse.json({ error: 'gone' }, { status: 410 })
    }
    await writeJar(store, me ? [me, ...rest] : rest)
    return arrive(target.id)
  }

  if (body?.action === 'next') {
    // Only after a sign-out: with someone still signed in there is no next.
    if (await getVerifiedUser(session)) return NextResponse.json({ error: 'still signed in' }, { status: 409 })
    let rest = jar.filter((a) => a.id !== body.leaving)
    clearLeftovers()
    for (const account of [...rest]) {
      const result = await open(session, account)
      if (result === 'retry') break
      rest = rest.filter((a) => a.id !== account.id)
      if (result === 'ok') {
        await writeJar(store, rest)
        return arrive(account.id)
      }
    }
    await writeJar(store, rest)
    return NextResponse.json({ to: '/login' })
  }

  if (body?.action === 'clear') {
    await Promise.all(
      jar.map(async (account) => {
        const fresh = await renew(account.rt)
        if (typeof fresh === 'string') return
        await fetch(`${AUTH_URL}/logout?scope=local`, {
          method: 'POST',
          headers: { apikey: ANON_KEY, Authorization: `Bearer ${fresh.access}` },
          signal: AbortSignal.timeout(8000),
        })
      }),
    ).catch((e) => console.error('[accounts] could not end every kept session:', e))
    await writeJar(store, [])
    clearLeftovers()
    return NextResponse.json({ to: '/login' })
  }

  return NextResponse.json({ error: 'bad request' }, { status: 400 })
}
