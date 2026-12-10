'use client'

import { useEffect } from 'react'
import { acquireLoader, releaseLoader } from './loaderOverlay'

/**
 * A loading state. Renders nothing itself: while it is mounted it holds the
 * app's one CMPD loader open (see loaderOverlay.ts), so loading states that
 * follow each other share one unbroken line instead of each starting again.
 *
 * Only longer loads use it: the first load of a screen's data, and a
 * navigation still pending after half a second (LinkPendingLoader).
 * Ordinary page switches have no loading screen at all.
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
