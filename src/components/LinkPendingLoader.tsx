'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLinkStatus } from 'next/link'
import CmpdLoader from './CmpdLoader'

/**
 * Put inside a <Link>. Page switches keep the current screen up until the
 * next one is ready (there are no route loading screens), so most feel
 * instant. If this link's navigation is still pending after `delay` ms, the
 * CMPD loader covers the screen so a slow load never looks like a dead tap.
 */
export default function LinkPendingLoader({ delay = 500 }: { delay?: number }) {
  const { pending } = useLinkStatus()
  const [show, setShow] = useState(false)

  useEffect(() => {
    if (!pending) {
      setShow(false)
      return
    }
    const t = setTimeout(() => setShow(true), delay)
    return () => clearTimeout(t)
  }, [pending, delay])

  // Portalled to <body>: a link often sits inside something with a blur or
  // transform (the tab bar's glass), which would trap a fixed overlay inside it.
  return show ? createPortal(<CmpdLoader cover />, document.body) : null
}
