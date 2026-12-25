'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { SlideOutMenu, HamburgerButton } from './SlideOutMenu'
import { ChevronLeft } from 'lucide-react'

interface PageHeaderProps {
  title: string
  showBack?: boolean
  backHref?: string
  rightElement?: React.ReactNode
}

// Page header with no bar behind it. The top row holds a round back button,
// or the menu button floating top-left the way Home does it. The title sits
// under it, left-aligned, with any right element on the same line.
export default function PageHeader({ title, showBack, backHref, rightElement }: PageHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const router = useRouter()

  const handleBack = () => {
    if (backHref) {
      router.push(backHref)
    } else {
      router.back()
    }
  }

  return (
    <>
      <SlideOutMenu isOpen={menuOpen} onClose={() => setMenuOpen(false)} />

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
              onClick={handleBack}
              aria-label="Back"
              className="w-[38px] h-[38px] rounded-full bg-white/10 text-zinc-400 flex items-center justify-center shrink-0 active:scale-95 transition-transform"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="px-1 pt-2 flex items-center justify-between gap-3">
          <h1 className="min-w-0 text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight break-words">{title}</h1>
          {rightElement && <div className="shrink-0 flex items-center">{rightElement}</div>}
        </div>
      </header>
    </>
  )
}
