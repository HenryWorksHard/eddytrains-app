'use client'

import { useEffect, useState } from 'react'
import { Menu, Dumbbell, Calendar, TrendingUp, User, ClipboardList, Target, Star } from 'lucide-react'
import { preload, useSWRConfig } from 'swr'
import { formatDateToString } from '../lib/dateUtils'
import { nativePlatform } from '@/lib/native'
import { APP_STORE_REVIEW_URL } from '../lib/app-store'
import { noteRatedFromMenu } from '../lib/review-prompt'
import MenuSheet, { MENU_CHIP, type MenuTile } from './nav/MenuSheet'

// The data behind the heavier menu screens, with the same keys and the same
// fetch as those screens use, so starting it here means the screen finds it
// ready (or on its way) when it opens.
const menuDataFetcher = (url: string) =>
  fetch(url).then((res) => {
    if (!res.ok) throw new Error('Failed to fetch')
    return res.json()
  })
function menuDataKeys(): string[] {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  return [
    `/api/log?today=${formatDateToString(new Date())}`,
    `/api/progress?tz=${encodeURIComponent(tz)}`,
    '/api/programs',
  ]
}

interface SlideOutMenuProps {
  isOpen: boolean
  onClose: () => void
}

// The client's places in the menu sheet (nav/MenuSheet). Home isn't here
// because it's a tab in the bottom bar. The name SlideOutMenu is kept so the
// pages that use it don't change.
const tiles: MenuTile[] = [
  { href: '/log', label: 'Workout log', icon: ClipboardList },
  { href: '/programs', label: 'Programs', icon: Dumbbell },
  { href: '/schedule', label: 'Schedule', icon: Calendar },
  { href: '/progress', label: 'Progress', icon: TrendingUp },
  { href: '/goals', label: 'Goals', icon: Target },
  { href: '/profile', label: 'Profile', icon: User },
]

export function SlideOutMenu({ isOpen, onClose }: SlideOutMenuProps) {
  // Rate CMPD only in the iPhone app: Apple's review link fails for anyone
  // who hasn't downloaded it, which is most people using the website.
  const [iosApp, setIosApp] = useState(false)
  useEffect(() => setIosApp(nativePlatform() === 'ios'), [])

  // The sheet loads the screens themselves; this loads their data too, once
  // per session (anything already loaded is skipped).
  const { cache } = useSWRConfig()
  useEffect(() => {
    if (!isOpen) return
    for (const key of menuDataKeys()) {
      if (cache.get(key)?.data === undefined) preload(key, menuDataFetcher)
    }
  }, [isOpen, cache])

  return (
    <MenuSheet
      isOpen={isOpen}
      onClose={onClose}
      tiles={tiles}
      leadingLinks={
        iosApp && (
          // Opens the App Store's write-a-review screen. The app's shell
          // hands any link off the site to iOS, which opens the App Store,
          // so this works on builds without the rating plugin too.
          <a
            href={APP_STORE_REVIEW_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              noteRatedFromMenu()
              onClose()
            }}
            className={MENU_CHIP}
          >
            <Star className="w-[15px] h-[15px] text-yellow-400" />
            Rate CMPD
          </a>
        )
      }
    />
  )
}

// The menu button: a round glass button, same size and look as the back
// buttons, so it stays readable when it floats over content.
export function HamburgerButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="lg:hidden w-[38px] h-[38px] rounded-full bg-white/10 backdrop-blur-md text-zinc-300 flex items-center justify-center active:scale-95 transition-transform"
      aria-label="Open menu"
    >
      <Menu className="w-5 h-5" />
    </button>
  )
}
