import type { SupabaseClient } from '@supabase/supabase-js'

// Both photo buckets are private: progress photos are body photos and
// profile pictures are faces. Rows still hold the public-style object URL
// the uploader got from getPublicUrl() (".../object/public/<bucket>/<path>"),
// and for a private bucket that URL answers 404 "Bucket not found". So every
// place that SHOWS one of these photos swaps the stored URL for a short-lived
// signed URL. Uploads are unchanged: the bucket path is derived from what was
// saved.
//
// No React in this file, so route handlers and server components can use it.
// Client components use the useSignedUrls hook, which wraps it.

export type PrivateBucket = 'progress-images' | 'profile-pictures'

/** One hour: long enough to look through the photos, short enough that a copied link dies. */
export const SIGNED_URL_TTL_SECONDS = 60 * 60

// Only the storage part of a client is needed, so the browser, server and
// service-role clients all fit whatever their database generics are.
type StorageCapable = Pick<SupabaseClient, 'storage'>

/**
 * The object path inside `bucket` for a stored value, or null if it isn't
 * an object in that bucket. Takes a public, signed or authenticated object
 * URL (query string ignored) or a bare path, e.g.
 * ".../object/public/progress-images/<uid>/123.jpg?t=1" -> "<uid>/123.jpg".
 */
export function storagePathFrom(
  stored: string | null | undefined,
  bucket: PrivateBucket,
): string | null {
  const value = stored?.trim()
  if (!value) return null

  let path: string
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    // A full URL. Look in the pathname only, so a query string can't fake it.
    let pathname: string
    try {
      pathname = new URL(value).pathname
    } catch {
      return null
    }
    const marker = `/${bucket}/`
    const at = pathname.indexOf(marker)
    if (at === -1) return null
    path = pathname.slice(at + marker.length)
  } else {
    // A bare path, with or without a leading "<bucket>/".
    path = value.split(/[?#]/)[0].replace(/^\/+/, '')
    if (path.startsWith(`${bucket}/`)) path = path.slice(bucket.length + 1)
  }

  if (!path) return null
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/** True if `path` sits inside the `<ownerId>/` folder, with no "." or ".." tricks. */
function isInOwnerFolder(path: string, ownerId: string): boolean {
  const parts = path.split('/')
  return parts.length >= 2 && parts[0] === ownerId && !parts.some((p) => p === '.' || p === '..')
}

/**
 * Signed URLs for a list of stored photo URLs, in the same order. One
 * request for the whole list. Never throws.
 *
 * Each result is a signed URL, or null when the photo can't be signed (the
 * caller shows a placeholder). A value that isn't an object in this bucket
 * at all (an external http link) is passed through unchanged, as before.
 *
 * `ownerId` is for the service-role client, which bypasses storage policies:
 * it only signs objects inside that user's folder, so a row whose URL was
 * edited to point at someone else's photo can't be used to read it. It also
 * drops external links, so a client can't make their coach's browser load
 * an address of their choosing.
 */
export async function signStorageUrls(
  client: StorageCapable,
  bucket: PrivateBucket,
  stored: readonly (string | null | undefined)[],
  options: { expiresIn?: number; ownerId?: string } = {},
): Promise<(string | null)[]> {
  const expiresIn = options.expiresIn ?? SIGNED_URL_TTL_SECONDS

  type Entry = { kind: 'path'; path: string } | { kind: 'external'; url: string } | { kind: 'none' }
  const entries: Entry[] = stored.map((value) => {
    const path = storagePathFrom(value, bucket)
    if (path) {
      if (options.ownerId && !isInOwnerFolder(path, options.ownerId)) return { kind: 'none' }
      return { kind: 'path', path }
    }
    const url = value?.trim()
    if (url && !options.ownerId && /^https?:\/\//i.test(url)) return { kind: 'external', url }
    return { kind: 'none' }
  })

  const paths = Array.from(
    new Set(entries.flatMap((e) => (e.kind === 'path' ? [e.path] : []))),
  )
  const signed = new Map<string, string>()
  if (paths.length > 0) {
    try {
      const { data, error } = await client.storage
        .from(bucket)
        .createSignedUrls(paths, expiresIn)
      if (!error && data) {
        data.forEach((item, i) => {
          const path = item.path ?? paths[i]
          if (!item.error && item.signedUrl && path) signed.set(path, item.signedUrl)
        })
      }
    } catch {
      // Network or storage failure: every photo falls back to the placeholder.
    }
  }

  return entries.map((e) => {
    if (e.kind === 'path') return signed.get(e.path) ?? null
    if (e.kind === 'external') return e.url
    return null
  })
}
