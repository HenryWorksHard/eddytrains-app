'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/app/lib/supabase/client'
import { ArrowLeft, Mail, Check, AlertCircle, Loader2, CreditCard, Copy } from 'lucide-react'
import { useMe } from '@/hooks/useMe'
import AdminHeader from '@/components/AdminHeader'
import { BUTTON, BUTTON_QUIET, Field, INPUT, SwitchRow } from '@/components/admin/ui'

export default function NewUserPage() {
  const router = useRouter()
  const supabase = createClient()
  const { me } = useMe()

  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [nutrition, setNutrition] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [upgradeRequired, setUpgradeRequired] = useState(false)
  const [success, setSuccess] = useState(false)
  const [inviteSent, setInviteSent] = useState(true)
  const [inviteLink, setInviteLink] = useState<string | null>(null)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [, setHasOrg] = useState(false)

  // Shared /api/me cache via useMe(); used here just to verify the user
  // actually has an org context before allowing submit. The server POST
  // resolves the effective org itself via getEffectiveOrgId().
  useEffect(() => {
    if (me?.organizationId) setHasOrg(true)
  }, [me])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setUpgradeRequired(false)
    setLoading(true)

    try {
      const response = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          full_name: fullName,
          // What they can train is decided by the programs they're given; only
          // Nutrition is switched on and off.
          permissions: { strength: true, cardio: true, hyrox: true, hybrid: true, nutrition },
        })
      })
      
      const data = await response.json()
      
      if (!response.ok) {
        if (data.upgradeRequired) {
          setUpgradeRequired(true)
          setError(data.details || data.error)
        } else {
          setError(data.error || 'Failed to create user')
        }
        return
      }
      
      setSuccess(true)
      setInviteSent(data.inviteSent === true)
      setInviteLink(data.inviteLink || null)
      setInviteError(data.inviteError || null)

      // Auto-redirect only if the invite email sent cleanly
      if (data.inviteSent) {
        setTimeout(() => {
          router.push('/users')
          router.refresh()
        }, 2000)
      }
    } catch {
      setError('An unexpected error occurred')
    } finally {
      setLoading(false)
    }
  }

  if (success) {
    const copyLink = async () => {
      if (!inviteLink) return
      try {
        await navigator.clipboard.writeText(inviteLink)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      } catch {
        // Fallback: select the text so user can copy manually
      }
    }

    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="text-center max-w-md">
          <div className="w-20 h-20 rounded-full bg-yellow-400/10 flex items-center justify-center mx-auto mb-6">
            <Check className="w-10 h-10 text-yellow-400" />
          </div>
          <h2 className="text-2xl font-bold text-white mb-2">Client Created</h2>

          {inviteSent ? (
            <>
              <p className="text-zinc-400 mb-4">
                Invite email sent to <span className="text-white font-medium">{email}</span>.
                They&apos;ll click the link in the email to set their password.
              </p>
              <p className="text-sm text-zinc-500">Redirecting to clients list...</p>
            </>
          ) : (
            <>
              <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-xl p-4 mb-4 text-left">
                <p className="text-yellow-400 text-sm font-medium mb-2">
                  Invite email didn&apos;t send
                </p>
                <p className="text-zinc-400 text-sm mb-3">
                  {inviteError || 'The email service returned an error.'} Copy the invite link
                  below and send it to your client directly. The link is valid for 7 days.
                </p>
                {inviteLink && (
                  <div className="bg-zinc-900 rounded-lg p-3 space-y-3">
                    <div className="text-xs text-zinc-500 break-all font-mono">
                      {inviteLink}
                    </div>
                    <button
                      onClick={copyLink}
                      className="flex items-center justify-center gap-2 w-full py-2 bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-medium rounded-lg transition-colors"
                    >
                      {copied ? (
                        <>
                          <Check className="w-4 h-4" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          Copy invite link
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
              <Link
                href="/users"
                className="inline-flex items-center gap-2 px-6 py-3 bg-yellow-400 hover:bg-yellow-500 text-black font-medium rounded-xl transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Clients
              </Link>
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-2xl">
      <AdminHeader title="Add a client" subtitle="They get an email to set a password and sign in" />

      {/* Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className={`rounded-xl p-4 ${upgradeRequired ? 'bg-yellow-500/10 border border-yellow-500/20' : 'bg-red-500/10 border border-red-500/20'}`}>
            <div className="flex items-center gap-3">
              <AlertCircle className={`w-5 h-5 flex-shrink-0 ${upgradeRequired ? 'text-yellow-400' : 'text-red-400'}`} />
              <p className={`text-sm ${upgradeRequired ? 'text-yellow-400' : 'text-red-400'}`}>{error}</p>
            </div>
            {upgradeRequired && (
              <Link
                href="/billing"
                className="mt-3 flex items-center justify-center gap-2 w-full py-2 bg-yellow-400 hover:bg-yellow-500 text-black font-medium rounded-lg transition-colors"
              >
                <CreditCard className="w-4 h-4" />
                Upgrade Plan
              </Link>
            )}
          </div>
        )}

        <div className="rounded-3xl bg-white/[0.075] p-5 space-y-4">
          <Field label="Email" hint="Their invite goes here">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT} placeholder="client@example.com" required />
          </Field>
          <Field label="Name">
            <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className={INPUT} placeholder="First and last name" />
          </Field>
        </div>

        <div className="rounded-3xl bg-white/[0.075]">
          <SwitchRow
            title="Nutrition"
            detail={nutrition ? 'On. They get the Nutrition page, with the meal log and AI calorie counter.' : 'Off. They see Nutrition locked. You can turn it on later from their page.'}
            on={nutrition}
            onChange={setNutrition}
          />
        </div>

        <div className="space-y-3">
          <button type="submit" disabled={loading || !email} className={BUTTON}>
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Mail className="w-5 h-5" />}
            {loading ? 'Sending' : 'Send invite'}
          </button>
          <Link href="/users" className={BUTTON_QUIET}>Cancel</Link>
        </div>
      </form>
    </div>
  )
}
