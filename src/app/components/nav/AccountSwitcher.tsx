'use client'

import { useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import { acquireLoader, releaseLoader } from '@/components/loaderOverlay'
import { ADD_ACCOUNT_PATH, ADD_EMAIL_KEY, roleLabel, switchAccount, type Account, type Accounts } from '../../lib/accounts'

export function Face({ account, size }: { account: Account; size: string }) {
  const [broken, setBroken] = useState(false)
  return (
    <span className={`${size} shrink-0 rounded-full overflow-hidden bg-white/10 text-white font-semibold flex items-center justify-center`}>
      {account.picture && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={account.picture} alt="" className="w-full h-full object-cover" onError={() => setBroken(true)} />
      ) : (
        account.name.charAt(0).toUpperCase()
      )}
    </span>
  )
}

const goAdd = (email?: string | null) => {
  try {
    if (email) sessionStorage.setItem(ADD_EMAIL_KEY, email)
    else sessionStorage.removeItem(ADD_EMAIL_KEY)
  } catch {
    // They type it instead.
  }
  window.location.assign(ADD_ACCOUNT_PATH)
}

/** The other accounts on this device and Add account. Tap one to switch. */
export function AccountList({ accounts: { others, full } }: { accounts: Accounts }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const pick = async (account: Account) => {
    if (busy) return
    setBusy(account.id)
    setError(null)
    acquireLoader(300)
    const result = await switchAccount(account.id)
    if (result === 'ok') return // the page is on its way out
    releaseLoader()
    setBusy(null)
    if (result === 'gone') goAdd(account.email)
    else setError('Could not switch. Check your connection and try again.')
  }

  return (
    <>
      {others.map((account) => (
        <button
          key={account.id}
          type="button"
          onClick={() => pick(account)}
          disabled={!!busy}
          className={`w-full min-h-[60px] px-4 py-2 flex items-center gap-3 text-left active:bg-white/[0.06] lg:hover:bg-white/[0.06] lg:cursor-pointer transition-colors ${busy && busy !== account.id ? 'opacity-50' : ''}`}
        >
          <Face account={account} size="w-10 h-10 text-[15px]" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium text-white truncate">{account.name}</span>
            {account.email && <span className="block text-[13px] text-zinc-500 truncate">{account.email}</span>}
          </span>
          <span className={`shrink-0 text-[13px] ${busy === account.id ? 'text-yellow-400' : 'text-zinc-400'}`}>
            {busy === account.id ? 'Opening' : roleLabel(account.role)}
          </span>
        </button>
      ))}
      {!full && (
        <button
          type="button"
          onClick={() => goAdd()}
          disabled={!!busy}
          className="w-full min-h-[56px] px-4 py-2 flex items-center gap-3 text-left text-[15px] font-medium text-white active:bg-white/[0.06] lg:hover:bg-white/[0.06] lg:cursor-pointer transition-colors"
        >
          <span className="w-10 h-10 shrink-0 rounded-full bg-white/10 text-yellow-400 flex items-center justify-center">
            <Plus className="w-5 h-5" />
          </span>
          Add account
        </button>
      )}
      {error && <p role="alert" className="px-4 py-2 text-[13px] text-red-400">{error}</p>}
    </>
  )
}

/**
 * Who's signed in, at the top of the menu. Tap it for the other accounts on
 * this device: tap one to switch, or add another.
 */
export default function AccountSwitcher({ accounts }: { accounts: Accounts | undefined }) {
  const [open, setOpen] = useState(false)

  // Holds its place while it loads, so the tiles under it never move.
  if (!accounts) return <div className="h-[68px] mb-2.5 rounded-[22px] bg-white/[0.08]" aria-hidden="true" />
  const { current } = accounts

  return (
    <div className="mb-2.5 rounded-[22px] bg-white/[0.08] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`${current.name}, ${roleLabel(current.role)}. Switch account`}
        className="w-full h-[68px] px-4 flex items-center gap-3 text-left active:bg-white/[0.04] transition-colors"
      >
        <Face account={current} size="w-10 h-10 text-[16px]" />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-white truncate">{current.name}</span>
          <span className="block text-[13px] text-zinc-400 truncate">{roleLabel(current.role)}</span>
        </span>
        <ChevronDown className={`w-5 h-5 shrink-0 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="pb-2 border-t border-white/[0.06]">
          <AccountList accounts={accounts} />
        </div>
      )}
    </div>
  )
}
