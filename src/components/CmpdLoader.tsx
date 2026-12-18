'use client'

import { useEffect } from 'react'
import { acquireLoader, releaseLoader } from './loaderOverlay'

/**
 * A loading state. Renders nothing itself: while it is mounted it holds the
 * app's one CMPD loader open (see loaderOverlay.ts), so loading states that
 * follow each other share one unbroken line instead of each starting again.
 *
 * It only shows for slow loads: a screen's data still loading after 0.6s, or
 * a navigation still pending after 0.8s (LinkPendingLoader). Anything faster
 * just appears.
 *
 * `inline` and `cover` are kept so existing callers compile; every loader is
 * now the same full-screen one.
 */
export default function CmpdLoader(_props: { inline?: boolean; cover?: boolean; delay?: number }) {
  const delay = _props.delay
  useEffect(() => {
    acquireLoader(delay)
    return () => releaseLoader()
  }, [delay])
  return null
}
