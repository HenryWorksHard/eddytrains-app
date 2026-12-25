import Link from 'next/link'

/** Any address that doesn't exist, or that this account can't open. */
export default function NotFound() {
  return (
    <main className="min-h-dvh bg-black flex flex-col items-center justify-center px-6 text-center">
      <h1 className="text-[26px] font-bold tracking-tight text-white">Page not found</h1>
      <p className="text-[15px] text-zinc-400 mt-2 max-w-sm">It may have moved, or this account can&apos;t open it.</p>
      <Link href="/" className="mt-6 h-12 px-6 rounded-full bg-yellow-400 text-black text-[15px] font-semibold flex items-center active:scale-95 transition-transform">
        Go to Home
      </Link>
    </main>
  )
}
