'use client'

import { useState } from 'react'
import { SlideOutMenu, HamburgerButton } from './SlideOutMenu'

/**
 * The menu button that floats top-left on every main section (the screens you
 * open from the menu). Screens you drill into from another screen get a back
 * button instead. Same spot and look as Home's.
 */
export default function FloatingMenu() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <SlideOutMenu isOpen={open} onClose={() => setOpen(false)} />
      <div className="fixed left-4 z-30 float-top">
        <HamburgerButton onClick={() => setOpen(true)} />
      </div>
    </>
  )
}
