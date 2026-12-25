'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/app/lib/supabase/client'
import { Eye, EyeOff, AlertCircle } from 'lucide-react'
import CmpdWordmark from '@/components/CmpdWordmark'
import AppLoading from '@/components/AppLoading'
import { useIsNativeApp } from '@/hooks/useIsNativeApp'
import { ADD_EMAIL_KEY, openAs, postAccounts } from '@/app/lib/accounts'

export default function LoginPage() {
  return (
    <Suspense fallback={<AppLoading message="Loading..." />}>
      <LoginInner />
    </Suspense>
  )
}

function LoginInner() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [appleLoading, setAppleLoading] = useState(false)
  const [redirecting, setRedirecting] = useState(false)
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = createClient()
  const isNativeApp = useIsNativeApp()

  const urlError = searchParams?.get('error')

  // "Add account" in the menu: the account in use stays on this device, and
  // the menu switches between them.
  const adding = searchParams?.has('add') ?? false
  const [again, setAgain] = useState(false)
  useEffect(() => {
    if (!adding) return
    let saved: string | null = null
    try {
      saved = sessionStorage.getItem(ADD_EMAIL_KEY)
      sessionStorage.removeItem(ADD_EMAIL_KEY)
    } catch {
      // They type it instead.
    }
    if (!saved) return
    setEmail(saved)
    setAgain(true)
  }, [adding])

  const handleAppleSignIn = async () => {
    setError(null)
    setAppleLoading(true)
    try {
      if (isNativeApp) {
        // Native: open OAuth flow in SFSafariViewController via @capacitor/browser.
        // Supabase will redirect back to our universal-link callback URL after auth.
        const { Browser } = await import('@capacitor/browser')
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: 'apple',
          options: {
            redirectTo: 'https://app.cmpdcollective.com/auth/callback',
            skipBrowserRedirect: true,
          },
        })
        if (error) {
          setError(error.message)
          return
        }
        if (data?.url) {
          await Browser.open({ url: data.url })
        }
      } else {
        // Web: standard redirect flow
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'apple',
          options: { redirectTo: `${window.location.origin}/auth/callback` },
        })
        if (error) {
          setError(error.message)
        }
      }
    } catch (e) {
      console.error('Apple sign in error:', e)
      setError('Apple sign in is not available right now. Try email instead.')
    } finally {
      setAppleLoading(false)
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      if (adding) {
        // Keep the account in use first: signing in replaces its session. A
        // 401 means nobody is signed in any more, so there's nothing to keep.
        const kept = await postAccounts({ action: 'keep' })
        if (!kept.ok && kept.status !== 401) {
          const problem = (await kept.json().catch(() => null))?.error
          setError(kept.status === 409 && problem ? problem : 'Could not add an account right now. Please try again.')
          return
        }
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (error) {
        setError(error.message)
        return
      }

      if (data.user) {
        // Get user profile for role-based redirect
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', data.user.id)
          .single()

        const role = profile?.role || 'client'

        // Show redirecting state
        setRedirecting(true)

        // Redirect based on role - all roles allowed. openAs drops the last
        // account's small copies (a super admin's tabs would flash up for a
        // trainer) and does a full page load rather than router.push, so
        // nothing cached in memory from a previous account on this phone (an
        // expired session never runs sign-out) can show under the new one.
        openAs(role === 'super_admin' ? '/platform' : '/dashboard')
      }
    } catch {
      setError('An unexpected error occurred')
    } finally {
      setLoading(false)
    }
  }

  // Show loading screen while redirecting
  if (redirecting) {
    return <AppLoading message="Signing you in..." />
  }

  // Dec 2026 redesign: the form sits straight on the aurora (no card), with
  // the same glass fields and round yellow button as the rest of the app.
  return (
    <div className="plain-black fixed inset-0 flex items-center justify-center px-6 overflow-hidden overscroll-none">
      <div className="w-full max-w-sm">
        <div className="mb-10">
          <CmpdWordmark width={132} className="mb-9" />
          <h1 className="text-[30px] font-bold tracking-tight text-white leading-tight">{adding ? 'Add an account' : 'Welcome back'}</h1>
          <p className="text-zinc-400 text-[15px] mt-1.5">
            {!adding
              ? 'Sign in to your account'
              : again
                ? 'That account was signed out. Sign in again to switch to it.'
                : 'You stay signed in to the one you have. Switch between them from the menu.'}
          </p>
        </div>

        <div>
          {(error || urlError) && (
            <div className="flex items-center gap-3 bg-red-500/10 rounded-2xl px-4 py-3.5 text-red-400 mb-5">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <p className="text-sm">
                {error || (urlError === 'oauth_failed' ? 'Sign in failed. Please try again.' : 'Sign in failed.')}
              </p>
            </div>
          )}

          {/* Sign in with Apple — hidden for v1.0. Current users are trainer-invited
              (email+password). Apple OAuth creates a NEW user by email, which collides
              with existing invited accounts. Re-enable once self-serve signup exists
              or identity-linking is handled properly. Handler + wiring kept so it's a
              one-line flip to bring back.
              See docs/push-notifications-v1.1.md era for context. */}
          {false && (
            <>
              <button
                type="button"
                onClick={handleAppleSignIn}
                disabled={appleLoading || loading}
                className="w-full h-14 flex items-center justify-center gap-2 bg-white text-black disabled:opacity-50 font-semibold rounded-full transition-colors"
                aria-label="Sign in with Apple"
              >
                {appleLoading ? (
                  <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                ) : (
                  <>
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 384 512"
                      aria-hidden="true"
                      className="w-5 h-5 fill-black"
                    >
                      <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zM256 84.4c28.2-33.5 25.6-64 24.8-75-24.9 1.4-53.7 17-70.1 36.1-18.1 20.5-28.7 45.9-26.4 74.4 26.9 2.1 51.5-11.7 71.7-35.5z" />
                    </svg>
                    Sign in with Apple
                  </>
                )}
              </button>

              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-white/10"></div>
                </div>
                <div className="relative flex justify-center text-[13px]">
                  <span className="bg-black px-3 text-zinc-500">or</span>
                </div>
              </div>
            </>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-[13px] font-medium text-zinc-400 mb-1.5 pl-1">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-14 px-4 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-500 outline-none focus:ring-2 focus:ring-yellow-400"
                placeholder="you@example.com"
                required
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-[13px] font-medium text-zinc-400 mb-1.5 pl-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-14 pl-4 pr-14 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-500 outline-none focus:ring-2 focus:ring-yellow-400"
                  placeholder="Password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
              <div className="mt-2.5 text-right">
                <Link
                  href="/reset-password"
                  className="text-[14px] text-zinc-400 hover:text-yellow-400 transition-colors"
                >
                  Forgot password?
                </Link>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-14 !mt-7 flex items-center justify-center gap-2 bg-yellow-400 disabled:opacity-60 text-black font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform"
            >
              {loading ? (
                <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" />
              ) : (
                'Sign in'
              )}
            </button>
          </form>

          {adding && (
            <button
              type="button"
              onClick={() => (window.history.length > 1 ? router.back() : router.replace('/dashboard'))}
              className="w-full h-14 mt-3 rounded-full bg-white/10 text-white font-medium text-[17px] active:scale-[0.98] transition-transform"
            >
              Cancel
            </button>
          )}

          {!isNativeApp && !adding && (
            <p className="mt-6 text-center text-zinc-400 text-sm">
              Personal trainer?{' '}
              <a href="/signup" className="text-yellow-400 hover:text-yellow-300">
                Start your free trial
              </a>
            </p>
          )}
        </div>

        {/* Both reachable without an account on purpose: someone locked out
            needs the support page most, and App Store review opens them. */}
        <div className="mt-10 flex items-center justify-center gap-3 text-[13px] text-zinc-500">
          <Link href="/privacy" className="hover:text-zinc-300">
            Privacy policy
          </Link>
          <span aria-hidden="true">&middot;</span>
          <Link href="/support" className="hover:text-zinc-300">
            Support
          </Link>
        </div>
      </div>
    </div>
  )
}
