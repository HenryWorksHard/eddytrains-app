'use client'

import { useEffect, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/app/lib/supabase/client'
import { Loader2, AlertCircle, Eye, EyeOff, Check } from 'lucide-react'
import CmpdWordmark from '@/components/CmpdWordmark'
import CmpdLoader from '@/components/CmpdLoader'
import { isNative } from '@/lib/native'
import { APP_STORE_URL } from '@/app/lib/app-store'

function AcceptInviteForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = createClient()
  const token = searchParams.get('token')

  const [validating, setValidating] = useState(true)
  const [validityError, setValidityError] = useState<string | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  // An expired link: the address it was for, and how sending a new one went.
  const [expiredEmail, setExpiredEmail] = useState<string | null>(null)
  const [resend, setResend] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 'home' goes straight to the dashboard. 'app' is a client in a browser:
  // they stop on a screen that points them at the iPhone app first.
  const [success, setSuccess] = useState<null | 'home' | 'app'>(null)
  const [onIphone, setOnIphone] = useState(false)

  useEffect(() => {
    if (!token) {
      setValidityError('No invite token in the link. Please use the link from your email.')
      setValidating(false)
      return
    }

    fetch(`/api/accept-invite?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok || !data.valid) {
          if (data.reason === 'expired') {
            setValidityError('This link has expired. We can email you a new one.')
            setExpiredEmail(data.email ?? null)
          } else if (data.reason === 'used') {
            setValidityError('This invite link has already been used. Try signing in instead.')
          } else {
            setValidityError('This invite link is invalid.')
          }
        } else {
          setEmail(data.email)
        }
      })
      .catch(() => setValidityError('Could not verify your invite link. Please try again.'))
      .finally(() => setValidating(false))
  }, [token])

  const sendNewLink = async () => {
    setResend('sending')
    try {
      const r = await fetch('/api/auth/send-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: expiredEmail }),
      })
      setResend(r.ok ? 'sent' : 'failed')
    } catch {
      setResend('failed')
    }
  }

  // Full page load, so nothing cached from a previous account shows.
  const goHome = () => window.location.replace('/dashboard')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (password.length < 8) {
      setError('Password must be at least 8 characters')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }

    setSubmitting(true)
    try {
      const response = await fetch('/api/accept-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      const data = await response.json()

      if (!response.ok) {
        setError(data.error || 'Could not set your password')
        return
      }

      // Password set. Now sign them in with the new credentials.
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: data.email,
        password,
      })

      if (signInError) {
        // Password was set but sign-in failed for some reason — fall back to login page
        setError('Password set, but automatic sign-in failed. Please sign in with your new password.')
        setTimeout(() => router.push('/login'), 2000)
        return
      }

      // A client setting up in a browser (the email's link opens Safari) is
      // shown the App Store before the website, so they train in the app.
      if (data.role === 'client' && !isNative()) {
        setOnIphone(/iPhone|iPod/.test(navigator.userAgent))
        setSuccess('app')
        return
      }

      setSuccess('home')
      setTimeout(goHome, 1200)
    } catch {
      setError('An unexpected error occurred')
    } finally {
      setSubmitting(false)
    }
  }

  // Dec 2026 redesign: the same look as the sign-in screen. This is the
  // first screen a new client sees, so it matches the app from the start.
  if (validating) return <CmpdLoader />

  if (validityError) {
    return (
      <div className="plain-black min-h-screen flex items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <CmpdWordmark width={132} className="mb-9" />
          {resend === 'sent' ? (
            <div className="w-14 h-14 rounded-full bg-yellow-400 flex items-center justify-center mb-5">
              <Check className="w-7 h-7 text-black" strokeWidth={3} />
            </div>
          ) : (
            <div className="w-14 h-14 rounded-full bg-red-500/10 flex items-center justify-center mb-5">
              <AlertCircle className="w-7 h-7 text-red-400" />
            </div>
          )}
          <h1 className="text-[30px] font-bold tracking-tight text-white leading-tight">
            {resend === 'sent' ? 'Check your email' : expiredEmail ? 'Link expired' : 'Invite unavailable'}
          </h1>
          <p className="text-zinc-400 text-[15px] mt-1.5 mb-8" role="status">
            {resend === 'sent'
              ? `We sent a new link to ${expiredEmail}. It works for one hour. Set your password from there.`
              : resend === 'failed' ? 'That did not send. Check your connection and try again.' : validityError}
          </p>
          {expiredEmail && resend !== 'sent' && (
            <button onClick={sendNewLink} disabled={resend === 'sending'} className="w-full h-14 mb-3 flex items-center justify-center bg-yellow-400 disabled:opacity-60 text-black font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform">
              {resend === 'sending' ? 'Sending...' : 'Email me a new link'}
            </button>
          )}
          <button onClick={() => router.push('/login')} className={`w-full h-14 flex items-center justify-center font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform ${expiredEmail ? 'bg-white/10 text-white' : 'bg-yellow-400 text-black'}`}>
            Go to sign in
          </button>
        </div>
      </div>
    )
  }

  if (success === 'app') {
    const appLink = (
      <a
        href={APP_STORE_URL}
        className={`w-full h-14 flex items-center justify-center font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform ${
          onIphone ? 'bg-yellow-400 text-black' : 'bg-white/10 text-white'
        }`}
      >
        Get the iPhone app
      </a>
    )
    const webButton = (
      <button
        type="button"
        onClick={goHome}
        className={`w-full h-14 flex items-center justify-center font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform ${
          onIphone ? 'bg-white/10 text-white' : 'bg-yellow-400 text-black'
        }`}
      >
        {onIphone ? 'Continue in the browser' : 'Continue'}
      </button>
    )
    return (
      <div className="plain-black min-h-screen flex items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <CmpdWordmark width={132} className="mb-9" />
          <div className="w-14 h-14 rounded-full bg-yellow-400 flex items-center justify-center mb-5">
            <Check className="w-7 h-7 text-black" strokeWidth={3} />
          </div>
          <h1 className="text-[30px] font-bold tracking-tight text-white leading-tight">You&apos;re in</h1>
          <p className="text-zinc-400 text-[15px] mt-1.5 mb-8">
            {onIphone
              ? 'Now get the CMPD Fitness app and sign in with '
              : 'Your account is ready. On iPhone, get the CMPD Fitness app and sign in with '}
            <span className="text-white">{email}</span> and the password you just set.
          </p>
          <div className="space-y-3">
            {onIphone ? appLink : webButton}
            {onIphone ? webButton : appLink}
          </div>
        </div>
      </div>
    )
  }

  if (success) {
    return (
      <div className="plain-black min-h-screen flex items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <CmpdWordmark width={132} className="mb-9" />
          <div className="w-14 h-14 rounded-full bg-yellow-400 flex items-center justify-center mb-5">
            <Check className="w-7 h-7 text-black" strokeWidth={3} />
          </div>
          <h1 className="text-[30px] font-bold tracking-tight text-white leading-tight">You&apos;re in</h1>
          <p className="text-zinc-400 text-[15px] mt-1.5">Taking you to your home screen...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="plain-black min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-10">
          <CmpdWordmark width={132} className="mb-9" />
          <h1 className="text-[30px] font-bold tracking-tight text-white leading-tight">Set your password</h1>
          {email && (
            <p className="text-zinc-400 text-[15px] mt-1.5">
              Creating your account for <span className="text-white">{email}</span>
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-center gap-3 bg-red-500/10 rounded-2xl px-4 py-3.5 text-red-400">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <p className="text-sm">{error}</p>
            </div>
          )}

          <div>
            <label htmlFor="new-password" className="block text-[13px] font-medium text-zinc-400 mb-1.5 pl-1">New password</label>
            <div className="relative">
              <input
                id="new-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                required
                minLength={8}
                className="w-full h-14 pl-4 pr-14 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-500 outline-none focus:ring-2 focus:ring-yellow-400"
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
          </div>

          <div>
            <label htmlFor="confirm-password" className="block text-[13px] font-medium text-zinc-400 mb-1.5 pl-1">Confirm password</label>
            <input
              id="confirm-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Type it again"
              required
              minLength={8}
              className="w-full h-14 px-4 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-500 outline-none focus:ring-2 focus:ring-yellow-400"
            />
          </div>

          <button type="submit" disabled={submitting} className="w-full h-14 flex items-center justify-center gap-2 bg-yellow-400 disabled:opacity-60 text-black font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform !mt-7">
            {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Set password and sign in'}
          </button>
        </form>
      </div>
    </div>
  )
}

export default function AcceptInvitePage() {
  return (
    <Suspense
      fallback={<CmpdLoader />}
    >
      <AcceptInviteForm />
    </Suspense>
  )
}
