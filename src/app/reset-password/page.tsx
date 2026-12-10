'use client'

import { useState } from 'react'
import Link from 'next/link'
import { MailCheck } from 'lucide-react'
import CmpdWordmark from '@/components/CmpdWordmark'

export default function ResetPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')

    try {
      const res = await fetch('/api/auth/send-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (!res.ok) throw new Error('Failed to send reset email')
      setSent(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reset email')
    } finally {
      setLoading(false)
    }
  }

  // Dec 2026 redesign: the same look as the sign-in screen.
  if (sent) {
    return (
      <div className="plain-black min-h-screen flex items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <CmpdWordmark width={132} className="mb-9" />
          <div className="w-14 h-14 rounded-full bg-white/10 flex items-center justify-center mb-5">
            <MailCheck className="w-7 h-7 text-yellow-400" />
          </div>
          <h1 className="text-[30px] font-bold tracking-tight text-white leading-tight">Check your email</h1>
          <p className="text-zinc-400 text-[15px] mt-1.5 mb-8">
            We sent a reset link to <span className="text-white">{email}</span>
          </p>
          <Link href="/login" className="w-full h-14 flex items-center justify-center gap-2 bg-white/10 text-white font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform">
            Back to sign in
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="plain-black min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-10">
          <CmpdWordmark width={132} className="mb-9" />
          <h1 className="text-[30px] font-bold tracking-tight text-white leading-tight">Reset your password</h1>
          <p className="text-zinc-400 text-[15px] mt-1.5">We&apos;ll email you a link to set a new one</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="bg-red-500/10 rounded-2xl px-4 py-3.5 text-red-400 text-sm">{error}</div>}

          <div>
            <label htmlFor="email" className="block text-[13px] font-medium text-zinc-400 mb-1.5 pl-1">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              className="w-full h-14 px-4 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-500 outline-none focus:ring-2 focus:ring-yellow-400"
            />
          </div>

          <button type="submit" disabled={loading} className="w-full h-14 flex items-center justify-center gap-2 bg-yellow-400 disabled:opacity-60 text-black font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform !mt-7">
            {loading ? 'Sending...' : 'Send reset link'}
          </button>
        </form>

        <p className="text-center mt-6">
          <Link href="/login" className="text-[14px] text-zinc-400 hover:text-yellow-400 transition-colors">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
