'use client'

import { useEffect, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/app/lib/supabase/client'
import { Loader2, AlertCircle, Eye, EyeOff, Check } from 'lucide-react'
import CmpdWordmark from '@/components/CmpdWordmark'
import CmpdLoader from '@/components/CmpdLoader'

function AcceptInviteForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = createClient()
  const token = searchParams.get('token')

  const [validating, setValidating] = useState(true)
  const [validityError, setValidityError] = useState<string | null>(null)
  const [email, setEmail] = useState<string | null>(null)

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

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
            setValidityError('This invite link has expired. Ask your trainer to send a new one.')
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

      setSuccess(true)
      setTimeout(() => {
        // Full page load, so nothing cached from a previous account shows.
        window.location.replace('/dashboard')
      }, 1200)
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
          <div className="w-14 h-14 rounded-full bg-red-500/10 flex items-center justify-center mb-5">
            <AlertCircle className="w-7 h-7 text-red-400" />
          </div>
          <h1 className="text-[30px] font-bold tracking-tight text-white leading-tight">Invite unavailable</h1>
          <p className="text-zinc-400 text-[15px] mt-1.5 mb-8">{validityError}</p>
          <button onClick={() => router.push('/login')} className="w-full h-14 flex items-center justify-center gap-2 bg-yellow-400 disabled:opacity-60 text-black font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform">
            Go to sign in
          </button>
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
