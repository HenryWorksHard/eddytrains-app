'use client'

import { useState } from 'react'
import { ImageOff } from 'lucide-react'

interface SignedPhotoProps {
  /** A signed URL, null if the photo can't be shown, undefined while it's being signed. */
  src: string | null | undefined
  alt: string
  /** object-cover for tiles, object-contain for full-screen views. */
  fit?: 'cover' | 'contain'
  /** Load straight away (the photo in a viewer) rather than when scrolled near. */
  eager?: boolean
}

/**
 * A private photo that fills its (relative) parent. While its link is being
 * signed it draws nothing, so the parent tile shows. If it can't be signed
 * or fails to load it shows a neutral placeholder, never a broken image.
 *
 * A plain <img>, not next/image: signed URLs change with every token, and
 * body photos shouldn't sit in the image optimiser's shared cache.
 */
export default function SignedPhoto({ src, alt, fit = 'cover', eager = false }: SignedPhotoProps) {
  // The src that failed, so a fresh link for the same photo gets a new try.
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  if (src === undefined) return null

  if (src === null || failedSrc === src) {
    return (
      <span className="absolute inset-0 flex items-center justify-center text-zinc-600" aria-label="Photo unavailable" role="img">
        <ImageOff className="w-6 h-6" />
      </span>
    )
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onError={() => setFailedSrc(src)}
      className={`absolute inset-0 w-full h-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`}
    />
  )
}
