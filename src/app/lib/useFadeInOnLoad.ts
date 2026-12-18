'use client'

import { useState } from 'react'

/**
 * The class for a screen's content: 'screen-in' (a short fade) when the
 * screen first drew without its data, so the content eases in when it lands
 * instead of popping; nothing when the data was already there (from cache),
 * so a screen you've seen just appears.
 */
export function useFadeInOnLoad(ready: boolean): string | undefined {
  const [startedEmpty] = useState(!ready)
  return startedEmpty ? 'screen-in' : undefined
}
