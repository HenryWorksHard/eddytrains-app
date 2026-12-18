'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from './supabase/client'
import { signStorageUrls, SIGNED_URL_TTL_SECONDS, type PrivateBucket } from './storage-urls'

// Signed URLs are kept for the session, per stored URL, so the grid, the
// full-screen viewer and a return visit all reuse one link (and the
// browser's copy of the image) instead of minting a new token, and a new
// download, on every render. A link is re-signed once it's within five
// minutes of expiring. Failures are remembered briefly, then retried.
const cache = new Map<string, { url: string | null; expiresAt: number }>()
const REFRESH_MARGIN_MS = 5 * 60 * 1000
const FAILURE_RETRY_MS = 30 * 1000

const cacheKey = (bucket: PrivateBucket, url: string) => `${bucket}|${url}`

function needsSigning(bucket: PrivateBucket, url: string): boolean {
  const hit = cache.get(cacheKey(bucket, url))
  return !hit || hit.expiresAt - REFRESH_MARGIN_MS <= Date.now()
}

/**
 * Signs the stored URLs of photos in a private bucket with the signed-in
 * user's session (the storage read policies decide what they may see), in
 * one batch. Returns a lookup: a signed URL, null when the photo can't be
 * shown (render a placeholder), or undefined while it's still being signed.
 */
export function useSignedUrls(
  bucket: PrivateBucket,
  urls: readonly (string | null | undefined)[],
): (url: string | null | undefined) => string | null | undefined {
  const key = Array.from(new Set(urls.filter((u): u is string => !!u))).join('\n')
  const [version, setVersion] = useState(0)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const missing = (key ? key.split('\n') : []).filter((u) => needsSigning(bucket, u))
    if (missing.length === 0) return
    let cancelled = false
    void signStorageUrls(createClient(), bucket, missing).then((signed) => {
      const now = Date.now()
      missing.forEach((u, i) => {
        const url = signed[i]
        cache.set(cacheKey(bucket, u), {
          url,
          expiresAt: now + (url ? SIGNED_URL_TTL_SECONDS * 1000 : FAILURE_RETRY_MS + REFRESH_MARGIN_MS),
        })
      })
      if (!cancelled) setVersion((v) => v + 1)
    })
    return () => {
      cancelled = true
    }
  }, [bucket, key, refresh])

  // Links expire (an hour). A page left open re-signs shortly before they do,
  // so tiles, the viewer and Share keep working.
  useEffect(() => {
    // Only links that signed: one that can't be (a deleted photo) waits for
    // the next real refresh instead of being retried every half minute.
    const times = (key ? key.split('\n') : [])
      .map((u) => cache.get(cacheKey(bucket, u)))
      .filter((h): h is { url: string; expiresAt: number } => !!h?.url)
      .map((h) => h.expiresAt)
    if (times.length === 0) return
    const wait = Math.max(5_000, Math.min(...times) - REFRESH_MARGIN_MS - Date.now() + 1_000)
    const t = setTimeout(() => setRefresh((r) => r + 1), wait)
    return () => clearTimeout(t)
  }, [bucket, key, version, refresh])

  return useCallback(
    (url: string | null | undefined) => {
      if (!url) return null
      const hit = cache.get(cacheKey(bucket, url))
      return hit ? hit.url : undefined
    },
    // version: a new lookup after each batch, so memoised children see it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bucket, version],
  )
}
