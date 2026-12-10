'use client'

import { useEffect } from 'react'
import { useLinkStatus } from 'next/link'
import { acquireLoader, releaseLoader } from './loaderOverlay'

/**
 * Put inside a <Link>. Page switches keep the current screen up until the
 * next one is ready (there are no route loading screens), so most feel
 * instant. If this link's navigation is still pending after `delay` ms, the
 * CMPD loader shows, and if the next screen then loads its own data, the same
 * line carries on rather than starting again.
 */
export default function LinkPendingLoader({ delay = 500 }: { delay?: number }) {
  const { pending } = useLinkStatus()

  useEffect(() => {
    if (!pending) return
    acquireLoader(delay)
    return () => releaseLoader()
  }, [pending, delay])

  return null
}
