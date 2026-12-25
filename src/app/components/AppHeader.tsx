'use client'

import { useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { SlideOutMenu, HamburgerButton } from './SlideOutMenu'

interface AppHeaderProps {
  title?: string
  showBack?: boolean
  onBack?: () => void
  rightElement?: React.ReactNode
}

// Same look as PageHeader: no bar behind it, a round back button or the
// floating menu button, then the title left-aligned under it.
export default function AppHeader({ title, showBack, onBack, rightElement }: AppHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <>
      {!showBack && (
        <div className="fixed left-4 z-30 float-top">
          <HamburgerButton onClick={() => setMenuOpen(true)} />
        </div>
      )}

      <header className="px-4 pt-2">
        <div className={`h-10 flex items-center ${showBack ? 'lg:mt-3' : 'lg:h-5'}`}>
          {showBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="w-[38px] h-[38px] rounded-full bg-white/10 text-zinc-400 flex items-center justify-center shrink-0 active:scale-95 transition-transform"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
        </div>

        {(title || rightElement) && (
          <div className="px-1 pt-2 flex items-center justify-between gap-3">
            {title ? (
              <h1 className="min-w-0 text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight break-words">{title}</h1>
            ) : (
              <span />
            )}
            {rightElement && <div className="shrink-0 flex items-center">{rightElement}</div>}
          </div>
        )}
      </header>

      <SlideOutMenu isOpen={menuOpen} onClose={() => setMenuOpen(false)} />
    </>
  )
}
