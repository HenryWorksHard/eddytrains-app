'use client'

import { useRouter } from 'next/navigation'
import { Lock, Mail } from 'lucide-react'
import { createClient } from '@/app/lib/supabase/client'
import { signOutAndClear } from '@/app/lib/auth-helpers'
import CmpdWordmark from '@/components/CmpdWordmark'

export default function AccessPausedPage() {
  const router = useRouter()
  const supabase = createClient()

  const handleLogout = async () => {
    await signOutAndClear(supabase)
    // A full page load, not router.push: the in-memory SWR cache would
    // otherwise survive, and the next person to sign in on this phone would
    // briefly see this account's Home, meals and workout.
    window.location.replace('/login')
  }

  // Dec 2026 redesign: the same look as the sign-in screen.
  return (
    <div className="plain-black min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <CmpdWordmark width={132} className="mb-9" />
        <div className="w-14 h-14 rounded-full bg-white/10 flex items-center justify-center mb-5">
          <Lock className="w-7 h-7 text-yellow-400" />
        </div>
        <h1 className="text-[30px] font-bold tracking-tight text-white leading-tight">Your access is paused</h1>
        <p className="text-zinc-400 text-[15px] mt-1.5 mb-8">
          Your trainer has paused your access to the app. Reach out to them to pick up where you left off.
        </p>

        <div className="space-y-3">
          <a
            href="mailto:contact@cmpdcollective.com"
            className="w-full h-14 flex items-center justify-center gap-2 bg-white/10 text-white font-medium text-[17px] rounded-full active:scale-[0.98] transition-transform"
          >
            <Mail className="w-[18px] h-[18px]" />
            Contact support
          </a>
          <button
            onClick={handleLogout}
            className="w-full h-14 flex items-center justify-center bg-yellow-400 text-black font-semibold text-[17px] rounded-full active:scale-[0.98] transition-transform"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  )
}
