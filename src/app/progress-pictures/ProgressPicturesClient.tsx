'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useState, useRef, useEffect, useCallback } from 'react'
import { createClient } from '../lib/supabase/client'
import { compressImage } from '../lib/imageUtils'
import { photoProblem, pickImage, preparePhotoPicker, hapticNotify, hapticImpact, shareImage } from '@/lib/native'
import BackButton from '../components/BackButton'
import SignedPhoto from '../components/SignedPhoto'
import { useSignedUrls } from '../lib/useSignedUrls'
import { storagePathFrom } from '../lib/storage-urls'
import { Camera, Image as ImageIcon, Loader2, Minus, Pause, Plus, Share2, Trash2, X } from 'lucide-react'

interface ProgressImage {
  id: string
  image_url: string
  notes: string | null
  created_at: string
}

interface Props {
  initialImages: ProgressImage[]
}

const STORY_DURATION = 15000 // 15 seconds

export default function ProgressPicturesClient({ initialImages }: Props) {
  const [images, setImages] = useState<ProgressImage[]>(initialImages)
  const [uploading, setUploading] = useState(false)
  const [storyIndex, setStoryIndex] = useState<number | null>(null)
  const [progress, setProgress] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const timerRef = useRef<NodeJS.Timeout | null>(null)
  const startTimeRef = useRef<number>(0)
  const pausedAtRef = useRef<number>(0)
  const supabase = createClient()

  // The bucket is private, so photos show through signed URLs, signed in
  // one batch for the grid and reused by the viewer.
  const signedPhoto = useSignedUrls('progress-images', images.map((img) => img.image_url))

  // Story navigation
  const openStory = (index: number) => {
    setStoryIndex(index)
    setProgress(0)
    startTimeRef.current = Date.now()
  }

  const closeStory = useCallback(() => {
    setStoryIndex(null)
    setProgress(0)
    setIsPaused(false)
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const nextStory = useCallback(() => {
    if (storyIndex !== null && storyIndex < images.length - 1) {
      setStoryIndex(storyIndex + 1)
      setProgress(0)
      startTimeRef.current = Date.now()
    } else {
      closeStory()
    }
  }, [storyIndex, images.length, closeStory])

  const prevStory = useCallback(() => {
    if (storyIndex !== null && storyIndex > 0) {
      setStoryIndex(storyIndex - 1)
      setProgress(0)
      startTimeRef.current = Date.now()
    } else if (storyIndex === 0) {
      // Restart current story
      setProgress(0)
      startTimeRef.current = Date.now()
    }
  }, [storyIndex])

  // Handle pause/resume on hold
  const handleTouchStart = () => {
    setIsPaused(true)
    pausedAtRef.current = progress
  }

  const handleTouchEnd = () => {
    setIsPaused(false)
    startTimeRef.current = Date.now() - (pausedAtRef.current * STORY_DURATION / 100)
  }

  // Timer effect
  useEffect(() => { void preparePhotoPicker() }, [])

  useEffect(() => {
    if (storyIndex === null) return

    const animate = () => {
      if (!isPaused) {
        const elapsed = Date.now() - startTimeRef.current
        const newProgress = Math.min((elapsed / STORY_DURATION) * 100, 100)
        setProgress(newProgress)
        
        if (newProgress >= 100) {
          nextStory()
        }
      }
    }

    timerRef.current = setInterval(animate, 50)
    startTimeRef.current = Date.now()

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current)
      }
    }
  }, [storyIndex, isPaused, nextStory])

  // Handle keyboard navigation
  useEffect(() => {
    if (storyIndex === null) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') nextStory()
      else if (e.key === 'ArrowLeft') prevStory()
      else if (e.key === 'Escape') closeStory()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [storyIndex, nextStory, prevStory, closeStory])

  // Legacy selectedImage for delete (we'll use storyIndex for viewing)
  const selectedImage = storyIndex !== null ? images[storyIndex] : null
  const selectedSrc = selectedImage ? signedPhoto(selectedImage.image_url) : null

  // Share hands over the photo itself, never a link to it. Fetch the open
  // photo ahead of time so the share can start straight from the tap
  // (Safari refuses one that waits on a download). Usually served from the
  // copy the viewer already loaded.
  const shareFileRef = useRef<{ src: string; blob: Blob } | null>(null)
  useEffect(() => {
    if (!selectedSrc || shareFileRef.current?.src === selectedSrc) return
    const controller = new AbortController()
    fetch(selectedSrc, { signal: controller.signal })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (blob) shareFileRef.current = { src: selectedSrc, blob }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [selectedSrc])

  const sharePhoto = async () => {
    if (!selectedImage) return
    hapticImpact('light')
    const src = signedPhoto(selectedImage.image_url)
    let blob = src && shareFileRef.current?.src === src ? shareFileRef.current.blob : null
    if (!blob && src) {
      try {
        const res = await fetch(src)
        blob = res.ok ? await res.blob() : null
        // Kept, so a retry after Safari refuses this slower share is instant.
        if (blob) shareFileRef.current = { src, blob }
      } catch {
        blob = null
      }
    }
    if (!blob) {
      alert('This photo could not be loaded to share. Try again in a moment.')
      return
    }
    const day = selectedImage.created_at.slice(0, 10)
    const result = await shareImage({ blob, fileName: `progress-${day}.jpg`, title: 'My progress' })
    if (result === 'failed') alert('Could not share this photo. Try again.')
    else if (result === 'unsupported') alert('Sharing photos is not available on this device yet.')
  }

  // Takes a Blob rather than a change event, so the native camera and the
  // web file input feed the same upload path. pickImage() decides which one
  // the user actually sees.
  const handleUpload = async (file: Blob) => {
    if (!file) return

    setUploading(true)
    try {
      const user = await getVerifiedUser(supabase)
      if (!user) throw new Error('Not authenticated')

      // Compress image for faster upload
      const compressedBlob = await compressImage(file, 1200, 0.8)
      const fileName = `${user.id}/${Date.now()}.jpg`

      const { error: uploadError } = await supabase.storage
        .from('progress-images')
        .upload(fileName, compressedBlob, {
          contentType: 'image/jpeg'
        })

      if (uploadError) throw uploadError

      const { data: { publicUrl } } = supabase.storage
        .from('progress-images')
        .getPublicUrl(fileName)

      const { data: newImage, error: insertError } = await supabase
        .from('progress_images')
        .insert({
          client_id: user.id,
          image_url: publicUrl
        })
        .select()
        .single()

      if (insertError) throw insertError

      setImages(prev => [newImage, ...prev])
      hapticNotify('success')
    } catch (err) {
      console.error('Upload failed:', err)
      hapticNotify('error')
      alert('Failed to upload image. Please try again.')
    } finally {
      setUploading(false)
    }
  }

  // Opens the native camera / library sheet on iOS, a file picker on the web.
  const startUpload = async () => {
    let blob: Blob | null
    try {
      blob = await pickImage('ask')
    } catch (e) {
      hapticNotify('error')
      alert(photoProblem(e))
      return
    }
    if (blob) await handleUpload(blob)
  }

  const deleteImage = async (imageId: string, imageUrl: string) => {
    if (!confirm('Delete this progress photo?')) return

    try {
      const path = storagePathFrom(imageUrl, 'progress-images')
      if (path) {
        await supabase.storage
          .from('progress-images')
          .remove([path])
      }

      await supabase
        .from('progress_images')
        .delete()
        .eq('id', imageId)

      setImages(prev => prev.filter(img => img.id !== imageId))
    } catch (err) {
      console.error('Delete failed:', err)
    }
  }

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr)
    return date.toLocaleDateString(undefined, { 
      day: 'numeric', 
      month: 'short',
      year: 'numeric'
    })
  }

  const daysSinceLastPhoto = () => {
    if (images.length === 0) return null
    const lastDate = new Date(images[0].created_at)
    const today = new Date()
    const diffTime = today.getTime() - lastDate.getTime()
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24))
    return diffDays
  }

  const days = daysSinceLastPhoto()
  const shouldRemind = days === null || days >= 7

  return (
    <>
      {/* Header: round back button, then the title. No bar behind it. */}
      <header className="px-4 pt-2">
        <div className="h-10 flex items-center">
          <BackButton />
        </div>
        <div className="px-1 pt-2">
          <h1 className="text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight">Progress pictures</h1>
          <p className="text-zinc-400 text-[15px] mt-0.5">Track your transformation</p>
        </div>
      </header>

      <main className="px-4 pt-5 pb-4 space-y-6">
        {/* Reminder banner */}
        {shouldRemind && (
          <div className="rounded-3xl bg-white/[0.075] p-4 flex items-center gap-3">
            <span className="w-12 h-12 shrink-0 rounded-full bg-white/10 flex items-center justify-center text-yellow-400">
              <Camera className="w-[22px] h-[22px]" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-white text-[15px] font-semibold">
                {days === null ? 'Start tracking your progress!' : `${days} days since last photo`}
              </p>
              <p className="text-zinc-400 text-[13px] mt-0.5">Weekly photos help you see your transformation</p>
            </div>
          </div>
        )}

        {/* Upload button */}
        <button
          onClick={startUpload}
          disabled={uploading}
          className="w-full lg:w-fit lg:px-10 h-14 rounded-full bg-yellow-400 text-black font-semibold text-[17px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
        >
          {uploading ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              Uploading...
            </>
          ) : (
            <>
              <Plus className="w-5 h-5" strokeWidth={2.4} />
              Add progress photo
            </>
          )}
        </button>

        {/* Stats */}
        {images.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="h-10 px-4 rounded-full bg-white/[0.075] inline-flex items-center">
              <span className="text-[17px] font-bold text-white tabular-nums">{images.length}</span>
              <span className="text-zinc-400 text-sm ml-1.5">photos</span>
            </div>
            {images.length >= 2 && (
              <div className="h-10 px-4 rounded-full bg-white/[0.075] inline-flex items-center">
                <span className="text-zinc-400 text-sm">
                  Tracking since {formatDate(images[images.length - 1].created_at)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Image grid */}
        {images.length > 0 ? (
          <div className="grid grid-cols-3 gap-2">
            {images.map((img, index) => (
              <div key={img.id} className="aspect-[3/4] relative rounded-2xl overflow-hidden bg-white/[0.075] group">
                <button
                  onClick={() => openStory(index)}
                  className="absolute inset-0 hover:ring-2 hover:ring-inset hover:ring-yellow-400 rounded-2xl transition-all"
                >
                  <SignedPhoto src={signedPhoto(img.image_url)} alt="Progress" />
                  <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent px-2 pb-1.5 pt-4">
                    <p className="text-[12.5px] text-zinc-200">{formatDate(img.created_at)}</p>
                  </div>
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); deleteImage(img.id, img.image_url); }}
                  aria-label="Delete photo"
                  // Audit fix (2026-08-23): was opacity-0 group-hover:opacity-100
                  // and invisible on touch devices, so grid delete was unreachable
                  // on mobile (the primary platform). Now always shown at a
                  // subtle opacity, full on tap/hover.
                  className="absolute top-1.5 right-1.5 w-7 h-7 bg-red-500 rounded-full flex items-center justify-center opacity-70 active:opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity z-10"
                >
                  <Minus className="w-4 h-4 text-white" strokeWidth={2.4} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-3xl bg-white/[0.075] p-7 text-center">
            <div className="w-14 h-14 bg-white/10 rounded-full flex items-center justify-center mx-auto mb-4">
              <ImageIcon className="w-7 h-7 text-yellow-400" />
            </div>
            <h3 className="text-[17px] font-semibold text-white mb-1">No progress photos yet</h3>
            <p className="text-zinc-400 text-[15px]">Take your first photo to start tracking your transformation!</p>
          </div>
        )}
      </main>

      {/* Story viewer modal */}
      {storyIndex !== null && selectedImage && (
        <div className="fixed inset-0 bg-black z-50 flex flex-col">
          {/* Progress bars */}
          <div className="absolute top-0 left-0 right-0 z-20 px-2 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-2 bg-gradient-to-b from-black/60 to-transparent">
            <div className="flex gap-1">
              {images.map((_, index) => (
                <div 
                  key={index}
                  className="flex-1 h-[3px] bg-white/30 rounded-full overflow-hidden"
                >
                  <div 
                    className="h-full bg-white rounded-full transition-none"
                    style={{ 
                      width: index < storyIndex ? '100%' : 
                             index === storyIndex ? `${progress}%` : '0%'
                    }}
                  />
                </div>
              ))}
            </div>
            
            {/* Header with date and close */}
            <div className="flex items-center justify-between mt-3 px-2">
              <div className="flex items-center gap-2">
                <span className="h-7 px-2.5 rounded-full bg-white/10 inline-flex items-center text-white text-[12.5px] font-semibold tabular-nums">
                  {storyIndex + 1}/{images.length}
                </span>
                <p className="text-white text-sm font-medium">{formatDate(selectedImage.created_at)}</p>
              </div>
              <button
                onClick={closeStory}
                aria-label="Close"
                className="w-[38px] h-[38px] rounded-full bg-white/10 text-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Story image */}
          <div 
            className="flex-1 relative"
            onMouseDown={handleTouchStart}
            onMouseUp={handleTouchEnd}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <SignedPhoto src={selectedSrc} alt="Progress" fit="contain" eager />

            {/* Tap zones for prev/next */}
            <button
              onClick={prevStory}
              className="absolute left-0 top-0 bottom-0 w-1/3 z-10"
              aria-label="Previous"
            />
            <button
              onClick={nextStory}
              className="absolute right-0 top-0 bottom-0 w-1/3 z-10"
              aria-label="Next"
            />
          </div>

          {/* Bottom actions */}
          <div className="absolute bottom-0 left-0 right-0 z-20 px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-4 bg-gradient-to-t from-black/60 to-transparent">
            <div className="flex items-center justify-center gap-2">
              <button
                onClick={() => void sharePhoto()}
                aria-label="Share photo"
                className="h-10 px-4 inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white rounded-full text-sm font-medium transition-colors"
              >
                <Share2 className="w-4 h-4" />
                Share
              </button>
              <button
                onClick={() => {
                  if (selectedImage) {
                    deleteImage(selectedImage.id, selectedImage.image_url)
                    if (images.length <= 1) {
                      closeStory()
                    } else if (storyIndex >= images.length - 1) {
                      setStoryIndex(Math.max(0, storyIndex - 1))
                    }
                  }
                }}
                className="h-10 px-4 inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-red-400 rounded-full text-sm font-medium transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
            </div>
          </div>

          {/* Paused indicator */}
          {isPaused && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-16 h-16 bg-black/30 rounded-full flex items-center justify-center">
                <Pause className="w-8 h-8 text-white" fill="currentColor" />
              </div>
            </div>
          )}
        </div>
      )}
    </>
  )
}
