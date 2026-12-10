'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Utensils, Dumbbell, type LucideIcon } from 'lucide-react'

// Three plain tabs (Dec 2026 redesign). The floating yellow workout button
// became a normal Workout tab, so the bar is calm and the yellow is saved for
// the one thing to do on each screen.
//
// The bar sizes to its content (no fixed height) and trims the safe-area
// padding by 1rem, so the icons hug the screen edge while the home-indicator
// gesture area still clears.
export default function BottomNav() {
  const pathname = usePathname()

  const tabs: { href: string; label: string; icon: LucideIcon; active: boolean }[] = [
    { href: '/dashboard', label: 'Home', icon: Home, active: pathname === '/dashboard' || pathname === '/' },
    { href: '/workout/today', label: 'Workout', icon: Dumbbell, active: pathname.startsWith('/workout') },
    { href: '/nutrition', label: 'Nutrition', icon: Utensils, active: pathname === '/nutrition' || pathname.startsWith('/nutrition/') },
  ]

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-gradient-to-t from-black/75 via-black/45 to-transparent">
      <div
        className="flex justify-around items-center max-w-lg mx-auto px-8 pt-6"
        style={{ paddingBottom: 'max(calc(env(safe-area-inset-bottom) - 1rem), 0.5rem)' }}
      >
        {tabs.map(({ href, label, icon: Icon, active }) => (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 px-4 rounded-lg transition-colors tap-target active:scale-95 ${
              active ? 'text-yellow-400' : 'text-zinc-500 hover:text-white'
            }`}
          >
            <Icon className="w-[22px] h-[22px]" />
            <span className="text-[11px] font-medium">{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  )
}
