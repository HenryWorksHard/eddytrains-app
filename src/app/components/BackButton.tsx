'use client'

import { useRouter } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'

// Round back button, the same as the workout screen's.
export default function BackButton({ className = '' }: { className?: string }) {
  const router = useRouter()

  return (
    <button
      type="button"
      onClick={() => router.back()}
      aria-label="Back"
      className={`w-[38px] h-[38px] rounded-full bg-white/10 text-zinc-400 flex items-center justify-center shrink-0 active:scale-95 transition-transform ${className}`}
    >
      <ChevronLeft className="w-5 h-5" />
    </button>
  )
}
