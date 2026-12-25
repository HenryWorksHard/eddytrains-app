import type { ReactNode } from 'react'

/** A page title on the coach and admin side: the same size and place as the client app's PageHeader. */
export default function AdminHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <header className="px-1 mb-5 lg:mb-7 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight break-words">{title}</h1>
        {subtitle && <p className="text-[15px] text-zinc-400 mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
    </header>
  )
}
