'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronsUpDown, Lock, LogOut, Menu } from 'lucide-react'
import LinkPendingLoader from '@/components/LinkPendingLoader'
import { createClient } from '../../lib/supabase/client'
import { signOutAndClear } from '../../lib/auth-helpers'
import { roleLabel, useAccounts } from '../../lib/accounts'
import { AccountList, Face } from './AccountSwitcher'
import { MENU_LINKS } from './MenuSheet'
import type { TabItem } from './GlassTabBar'

export type SideGroup = { label?: string; items: TabItem[] }

// Open or closed is remembered on this computer. It lives on <html> as
// data-side, set before the first paint by the script in app/layout.tsx, so
// the menu never jumps while a page loads. The widths are in globals.css.
export const SIDE_KEY = 'cmpd:side'
const SIDE_EVENT = 'cmpd:side-changed'
const subscribe = (cb: () => void) => {
  window.addEventListener(SIDE_EVENT, cb)
  return () => window.removeEventListener(SIDE_EVENT, cb)
}
const isOpen = () => document.documentElement.dataset.side !== 'closed'

function toggleSide() {
  const el = document.documentElement
  const close = isOpen()
  el.dataset.sideMoving = ''
  if (close) el.dataset.side = 'closed'
  else delete el.dataset.side
  try {
    localStorage.setItem(SIDE_KEY, close ? 'closed' : 'open')
  } catch {
    // Not remembered next time, still works now.
  }
  window.dispatchEvent(new Event(SIDE_EVENT))
  window.setTimeout(() => delete el.dataset.sideMoving, 320)
}

const ROW = 'side-row relative flex shrink-0 items-center rounded-2xl px-[15px] text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-yellow-400'

/**
 * The left menu on a laptop or a wide monitor (Louis, 25 Dec 2026: the web
 * should not look like the phone app). Laid out like his Brave Trading site: a
 * rounded panel with a round button on its edge that shrinks it to icons.
 * Phones and the iPhone app keep the tab bar and the menu sheet; each hides at
 * the width where the other shows (1024px).
 */
export default function SideNav({ groups, note }: { groups: SideGroup[]; note?: ReactNode }) {
  const pathname = usePathname()
  const open = useSyncExternalStore(subscribe, isOpen, () => true)
  // A click lights its row at once. Once the page has changed, the address
  // decides again.
  const [tap, setTap] = useState<{ href: string; from: string } | null>(null)
  const tapped = tap?.from === pathname ? tap.href : null

  return (
    <aside className="side-nav hidden lg:flex fixed left-[22px] top-[22px] bottom-[22px] z-40 flex-col rounded-[37px] bg-[rgba(38,38,36,0.62)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08]">
      <Link href="/dashboard" aria-label="CMPD, home" className="shrink-0 h-[92px] flex flex-col items-center justify-center outline-none">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/cmpd-wordmark.png" alt="" draggable={false} className="side-logo h-auto" />
        {note && <span className="side-text max-w-[170px] truncate text-[12px] text-zinc-400 mt-1.5">{note}</span>}
      </Link>

      <button
        type="button"
        onClick={toggleSide}
        aria-expanded={open}
        aria-label={open ? 'Close the menu' : 'Open the menu'}
        className="absolute -right-[17px] top-[84px] z-10 w-[34px] h-[34px] rounded-full bg-[#2b2b29] text-zinc-200 ring-1 ring-inset ring-white/15 flex items-center justify-center cursor-pointer hover:text-yellow-400 transition-colors focus-visible:ring-2 focus-visible:ring-yellow-400 outline-none"
      >
        <Menu className="w-[17px] h-[17px]" />
      </button>

      <nav aria-label="Main" className="side-scroll flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-[13px] pt-9 pb-4">
        {groups.map((group, i) => (
          <div key={group.label ?? i} className="flex flex-col gap-1">
            {i > 0 && (
              <div className="side-gap px-[15px] flex items-center gap-2.5 text-[12px] text-zinc-500">
                <span className="side-text whitespace-nowrap">{group.label}</span>
                <span className="h-px flex-1 bg-white/10" />
              </div>
            )}
            {group.items.map(({ href, label, icon: Icon, match, onLocked }) => {
              const active = tapped ? tapped === href : match(pathname)
              if (onLocked) {
                return (
                  <button key={href} type="button" onClick={onLocked} title={open ? undefined : `${label}, locked`} aria-label={`${label}, locked`} className={`${ROW} text-zinc-500 hover:bg-white/[0.06] cursor-pointer`}>
                    <Icon className="w-[21px] h-[21px] shrink-0" />
                    <span className="side-text ml-3.5 flex-1 text-left whitespace-nowrap">{label}</span>
                    <Lock className="side-text w-[15px] h-[15px] shrink-0" />
                  </button>
                )
              }
              return (
                <Link
                  key={href}
                  href={href}
                  prefetch
                  onClick={() => setTap({ href, from: pathname })}
                  aria-current={active ? 'page' : undefined}
                  title={open ? undefined : label}
                  className={`${ROW} transition-colors ${active ? 'bg-white/[0.09] text-white font-medium' : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'}`}
                >
                  {active && <span className="absolute -left-[13px] top-1/2 -translate-y-1/2 w-[5px] h-[26px] rounded-r-full bg-yellow-400" />}
                  <Icon className={`w-[21px] h-[21px] shrink-0 ${active ? 'text-yellow-400' : ''}`} />
                  <span className="side-text ml-3.5 whitespace-nowrap">{label}</span>
                  <LinkPendingLoader />
                </Link>
              )
            })}
          </div>
        ))}
      </nav>

      <SideAccount open={open} />
    </aside>
  )
}

/** Who's signed in, their other accounts, the small links and sign out. */
function SideAccount({ open }: { open: boolean }) {
  const accounts = useAccounts()
  const [showing, setShowing] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!showing) return
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setShowing(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setShowing(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [showing])

  const signOut = async (all: boolean) => {
    setSigningOut(true)
    await signOutAndClear(createClient(), { all })
  }
  const several = (accounts?.others.length ?? 0) > 0
  const LINK = 'h-10 px-4 flex items-center gap-3 w-full text-left text-[14px] text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer'

  return (
    <div ref={box} className="relative shrink-0 px-[13px] pt-2 pb-5">
      {showing && accounts && (
        <div role="dialog" aria-label="Your accounts" className="absolute left-[13px] bottom-full w-[300px] max-h-[70vh] overflow-y-auto rounded-3xl bg-[#1c1c1b] ring-1 ring-inset ring-white/10 py-2 shadow-[0_18px_50px_rgba(0,0,0,0.55)]">
          <AccountList accounts={accounts} />
          <div className="my-2 mx-4 h-px bg-white/10" />
          {MENU_LINKS.map(({ href, label, icon: Icon, external }) => (
            <a key={href} href={href} target={href.startsWith('http') ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined} className={LINK}>
              <Icon className="w-4 h-4 text-zinc-500" />
              {label}
            </a>
          ))}
          {several && (
            <button type="button" onClick={() => signOut(true)} disabled={signingOut} className={LINK}>
              <LogOut className="w-4 h-4 text-zinc-500" />
              Sign out of all
            </button>
          )}
        </div>
      )}

      {accounts ? (
        <button
          type="button"
          onClick={() => setShowing((v) => !v)}
          aria-expanded={showing}
          aria-label={`${accounts.current.name}, ${roleLabel(accounts.current.role)}. Accounts and help`}
          title={open ? undefined : accounts.current.name}
          className={`${ROW} w-full h-[52px]! px-[9px]! text-left hover:bg-white/[0.06] cursor-pointer`}
        >
          <Face account={accounts.current} size="w-[30px] h-[30px] text-[13px]" />
          <span className="side-text ml-3 min-w-0 flex-1">
            <span className="block text-[14px] font-medium text-white truncate">{accounts.current.name}</span>
            <span className="block text-[12px] text-zinc-400 truncate">{roleLabel(accounts.current.role)}</span>
          </span>
          <ChevronsUpDown className="side-text w-4 h-4 shrink-0 text-zinc-500" />
        </button>
      ) : (
        <div className="h-[52px]" aria-hidden="true" />
      )}
      <button type="button" onClick={() => signOut(false)} disabled={signingOut} title={open ? undefined : 'Sign out'} aria-label="Sign out" className={`${ROW} w-full text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer disabled:opacity-50`}>
        <LogOut className="w-[20px] h-[20px] shrink-0" />
        <span className="side-text ml-3.5 whitespace-nowrap">Sign out</span>
      </button>
    </div>
  )
}
