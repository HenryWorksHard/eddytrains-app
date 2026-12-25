'use client'

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { ChevronRight, Search, X } from 'lucide-react'
import LinkPendingLoader from '@/components/LinkPendingLoader'

// The coach and admin side's building blocks. Every size, colour and corner
// here is copied from the client app's Home, menu sheet and lists, so a new
// admin screen built from these matches the client app without trying.

const noopSubscribe = () => () => {}
/** False on the server and the first client pass, for anything that depends on the device's clock. */
const useMounted = () => useSyncExternalStore(noopSubscribe, () => true, () => false)

/** The date and "Good morning, Eddy", as on the client's Home. */
export function HomeGreeting({ name }: { name: string | null }) {
  const mounted = useMounted()
  const [now] = useState(() => new Date())
  const h = now.getHours()
  const hello = h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : h >= 17 && h < 21 ? 'Good evening' : 'Good night'
  return (
    <header className="px-1">
      <p className="text-[15px] text-zinc-400 min-h-[22px]">
        {mounted && now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
      </p>
      <h1 className="text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight mt-0.5 min-h-[33px]">
        {mounted && (name ? `${hello}, ${name}` : hello)}
      </h1>
    </header>
  )
}

/** The yellow card that leads a Home screen: the one thing to do next. On a laptop its button sits beside the words. */
export function HeroCard({ label, title, detail, children }: { label: string; title: string; detail: string; children?: ReactNode }) {
  return (
    <div className="rounded-[28px] bg-yellow-400 text-black px-[22px] pt-6 pb-[22px] lg:px-8 lg:py-6 lg:flex lg:items-center lg:justify-between lg:gap-8">
      <div className="min-w-0">
        <p className="text-sm font-semibold opacity-70">{label}</p>
        <h2 className="text-[27px] font-extrabold tracking-tight leading-[1.15] mt-2 lg:mt-1 break-words">{title}</h2>
        <p className="text-[15px] opacity-75 mt-2.5 lg:mt-1.5">{detail}</p>
      </div>
      {children}
    </div>
  )
}

export function HeroButton({ href, icon, children }: { href: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="mt-[22px] lg:mt-0 h-14 lg:h-[52px] lg:px-8 lg:shrink-0 rounded-full bg-black text-yellow-400 flex items-center justify-center gap-2.5 font-semibold text-[17px] active:scale-[0.98] transition-transform"
    >
      {icon}
      {children}
      <LinkPendingLoader />
    </Link>
  )
}

/** The quiet version of the hero, for when nothing is waiting (the client's Rest day card). */
export function CalmCard({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return (
    <div className="flex items-center gap-4 rounded-[28px] bg-white/[0.075] p-5">
      <span className="w-12 h-12 shrink-0 rounded-full bg-white/10 text-yellow-400 flex items-center justify-center">{icon}</span>
      <div>
        <p className="text-[17px] font-semibold text-white">{title}</p>
        <p className="text-sm text-zinc-400">{detail}</p>
      </div>
    </div>
  )
}

export function Section({ title, right, children, className = 'mt-7' }: { title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className="flex items-center justify-between gap-3 px-1 mb-3 min-h-8">
        <h2 className="text-[17px] font-semibold text-white">{title}</h2>
        {right && <div className="text-sm text-zinc-400 shrink-0">{right}</div>}
      </div>
      {children}
    </section>
  )
}

export function IconBubble({ children }: { children: ReactNode }) {
  return <span className="w-12 h-12 shrink-0 rounded-full bg-white/10 flex items-center justify-center text-yellow-400">{children}</span>
}

const TILE = 'flex items-center gap-3 p-4 rounded-3xl bg-white/[0.075] min-w-0'

/** A Home tile. A title that starts with a number is set as a figure, like the client's calories tile. */
export function Tile({ href, title, subtitle, icon }: { href?: string; title: string; subtitle: string; icon: ReactNode }) {
  const body = (
    <>
      <IconBubble>{icon}</IconBubble>
      <div className="min-w-0">
        <p className={`text-white leading-tight line-clamp-2 break-words ${/^[$\d]/.test(title) ? 'text-[17px] font-bold tabular-nums' : 'text-[15px] font-semibold'}`}>{title}</p>
        <p className="text-[13px] text-zinc-400 mt-0.5 leading-snug">{subtitle}</p>
      </div>
    </>
  )
  if (!href) return <div className={TILE}>{body}</div>
  return (
    <Link href={href} className={`${TILE} active:scale-[0.98] transition-transform`}>
      {body}
      <LinkPendingLoader />
    </Link>
  )
}

/** A rounded list, in one or more columns on a wide screen. */
export function List({ children }: { children: ReactNode }) {
  return <div className="rounded-3xl bg-white/[0.075] overflow-hidden divide-y divide-white/[0.06]">{children}</div>
}

export function Avatar({ name, highlight }: { name: string; highlight?: boolean }) {
  return (
    <span className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-[15px] font-semibold ${highlight ? 'bg-yellow-400 text-black' : 'bg-white/10 text-white'}`}>
      {(name.trim()[0] || '?').toUpperCase()}
    </span>
  )
}

export function Row({
  leading,
  title,
  subtitle,
  right,
  href,
  onClick,
}: {
  leading?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  right?: ReactNode
  href?: string
  onClick?: () => void
}) {
  const body = (
    <>
      {leading}
      <div className="min-w-0 flex-1 text-left">
        <p className="text-[15px] font-medium text-white truncate">{title}</p>
        {subtitle && <p className="text-[13px] text-zinc-400 truncate mt-0.5">{subtitle}</p>}
      </div>
      {right && <div className="shrink-0 text-sm text-zinc-400">{right}</div>}
      {(href || onClick) && <ChevronRight className="w-4 h-4 text-zinc-600 shrink-0" />}
    </>
  )
  const cls = 'w-full flex items-center gap-3 px-4 py-3.5'
  if (href) {
    return (
      <Link href={href} className={`${cls} active:bg-white/[0.05] transition-colors`}>
        {body}
        <LinkPendingLoader />
      </Link>
    )
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${cls} active:bg-white/[0.05] transition-colors`}>
        {body}
      </button>
    )
  }
  return <div className={cls}>{body}</div>
}

export function Empty({ icon, title, detail, children }: { icon: ReactNode; title: string; detail?: string; children?: ReactNode }) {
  return (
    <div className="rounded-3xl bg-white/[0.075] p-7 text-center">
      <div className="w-14 h-14 bg-white/10 rounded-full flex items-center justify-center mx-auto mb-4 text-yellow-400">{icon}</div>
      <h2 className="text-xl font-semibold text-white">{title}</h2>
      {detail && <p className="text-zinc-400 mt-2">{detail}</p>}
      {children && <div className="mt-5 flex justify-center">{children}</div>}
    </div>
  )
}

export function Tag({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'yellow' | 'red' }) {
  const c = tone === 'yellow' ? 'bg-yellow-400/15 text-yellow-400' : tone === 'red' ? 'bg-red-500/15 text-red-300' : 'bg-white/10 text-zinc-300'
  return <span className={`h-6 px-2.5 inline-flex items-center rounded-full text-[12px] font-medium whitespace-nowrap ${c}`}>{children}</span>
}

/** Small pill buttons, for the top of a page and inside sheets. */
export const PILL = 'h-10 px-4 rounded-full bg-yellow-400 text-black text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-95 transition-transform disabled:opacity-50'
export const PILL_QUIET = 'h-10 px-4 rounded-full bg-white/10 text-white text-[14px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-95 transition-transform disabled:opacity-50'
export const PILL_DANGER = 'h-10 px-4 rounded-full bg-red-500/15 text-red-300 text-[14px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-95 transition-transform disabled:opacity-50'
/** The big buttons at the end of a sheet or a form. */
export const BUTTON = 'w-full h-14 rounded-full bg-yellow-400 text-black font-semibold text-[17px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50'
export const BUTTON_QUIET = 'w-full h-14 rounded-full bg-white/10 text-white font-semibold text-[17px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50'

export const INPUT = 'w-full rounded-2xl bg-white/[0.08] px-4 py-3.5 text-[16px] text-white placeholder-zinc-500 outline-none focus:ring-1 focus:ring-yellow-400/60'

/** A select in the same shape, with the arrow inset instead of against the edge. */
export const SELECT = `${INPUT} appearance-none pr-11 bg-no-repeat bg-[length:18px] bg-[position:right_1rem_center] bg-[url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='%23a1a1aa'%20stroke-width='2.2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Cpath%20d='m6%209%206%206%206-6'/%3E%3C/svg%3E")]`

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[13px] text-zinc-400 mb-1.5 px-1">{label}</span>
      {children}
      {hint && <span className="block text-[13px] text-zinc-500 mt-1.5 px-1">{hint}</span>}
    </label>
  )
}

export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-zinc-500" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full h-12 rounded-full bg-white/[0.075] pl-11 pr-4 text-[16px] text-white placeholder-zinc-500 outline-none focus:ring-1 focus:ring-yellow-400/60"
      />
    </div>
  )
}

/** A row of filter pills that scrolls sideways on a phone. */
export function Pills<T extends string>({ options, value, onChange }: { options: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="-mx-4 px-4 flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={on}
            className={`h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-[14px] font-medium whitespace-nowrap shrink-0 active:scale-95 transition-transform ${
              on ? 'bg-yellow-400 text-black' : 'bg-white/[0.08] text-zinc-300'
            }`}
          >
            {o.label}
            {o.count !== undefined && <span className={`tabular-nums ${on ? 'opacity-60' : 'text-zinc-500'}`}>{o.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative w-[50px] h-[30px] shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-yellow-400' : 'bg-white/15'}`}
    >
      <span className={`absolute top-[3px] left-[3px] w-6 h-6 rounded-full bg-white transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  )
}

/** Day / Week / Month and the like: one soft pill, the picked part yellow. */
export function Segments<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-full bg-white/[0.08] p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={o.value === value}
          className={`h-8 flex-1 px-3.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors ${o.value === value ? 'bg-yellow-400 text-black' : 'text-zinc-400'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A few figures side by side on one card. */
export function Stats({ items }: { items: { value: ReactNode; label: string }[] }) {
  return (
    <div className="flex rounded-3xl bg-white/[0.075] py-4 divide-x divide-white/[0.06]">
      {items.map((i) => (
        <div key={i.label} className="flex-1 min-w-0 px-3 text-center">
          <p className="text-[22px] font-bold tracking-tight text-white tabular-nums truncate">{i.value}</p>
          <p className="text-[13px] text-zinc-400 mt-0.5">{i.label}</p>
        </div>
      ))}
    </div>
  )
}

/** A setting with its switch. */
export function SwitchRow({ title, detail, ...toggle }: { title: string; detail: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-4 px-5 py-4">
      <div className="flex-1 min-w-0">
        <p className="text-[15px] font-medium text-white">{title}</p>
        <p className="text-[13px] text-zinc-400 mt-0.5">{detail}</p>
      </div>
      <Toggle label={title} {...toggle} />
    </div>
  )
}

/** Details and forms: the same slide-up sheet as the menu on a phone, a centred pop-up on a laptop. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const mounted = useMounted()
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])
  if (!mounted || !open) return null
  return createPortal(
    <>
      <div className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-md sheet-fade" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="fixed left-0 right-0 bottom-0 lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 z-[71] mx-auto w-full max-w-2xl lg:max-w-xl max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[34px] lg:rounded-[30px] bg-[rgba(24,24,24,0.82)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] px-[18px] lg:px-6 pt-3 lg:pt-6 sheet-rise"
        style={{ paddingBottom: 'max(calc(env(safe-area-inset-bottom) + 0.5rem), 1.5rem)' }}
      >
        <button type="button" onClick={onClose} aria-label="Close" className="block lg:hidden mx-auto mb-[18px] w-10 h-[5px] rounded-full bg-white/25" />
        <button type="button" onClick={onClose} aria-label="Close" className="hidden lg:flex absolute right-5 top-5 w-9 h-9 rounded-full bg-white/10 text-zinc-300 hover:text-white items-center justify-center cursor-pointer">
          <X className="w-4 h-4" />
        </button>
        <h2 className="text-[22px] font-bold tracking-tight text-white px-1 lg:pr-12 mb-4 break-words">{title}</h2>
        {children}
      </div>
    </>,
    document.body,
  )
}
