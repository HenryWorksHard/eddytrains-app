'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { mutate as swrMutate } from 'swr'
import { createClient } from '../lib/supabase/client'
import { signOutAndClear } from '../lib/auth-helpers'
import { compressImage } from '../lib/imageUtils'
import { pickImage, hapticNotify } from '@/lib/native'
import WorkoutReminders from '@/components/WorkoutReminders'
import { useTheme } from '../lib/ThemeContext'
import BottomNav from '../components/BottomNav'
import { SlideOutMenu, HamburgerButton } from '../components/SlideOutMenu'
import { Sun, Moon, Sparkles, Camera, ChevronRight, Loader2 } from 'lucide-react'
import AppLoading from '@/components/AppLoading'
import { useSignedUrls } from '../lib/useSignedUrls'

// NB: Progress pictures live on the dedicated /progress-pictures page.
// The profile page used to duplicate that section; removed to avoid drift.

interface Profile {
  id: string
  full_name: string | null
  email: string
  role: string | null
  profile_picture_url: string | null
  goals: string | null
  presenting_condition: string | null
  medical_history: string | null
}

interface Client1RM {
  id?: string
  exercise_name: string
  weight_kg: number
}

// Common compound lifts for 1RM tracking
const COMMON_LIFTS = [
  'Squat',
  'Bench Press',
  'Deadlift',
  'Overhead Press',
  'Barbell Row',
  'Front Squat',
  'Romanian Deadlift',
  'Incline Bench Press'
]

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [client1RMs, setClient1RMs] = useState<Client1RM[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [editing1RM, setEditing1RM] = useState(false)
  const [saving1RM, setSaving1RM] = useState(false)
  const [uploadingPfp, setUploadingPfp] = useState(false)
  
  // Client info
  const [editingInfo, setEditingInfo] = useState(false)
  const [savingInfo, setSavingInfo] = useState(false)
  const [goals, setGoals] = useState('')
  const [presentingCondition, setPresentingCondition] = useState('')
  const [medicalHistory, setMedicalHistory] = useState('')
  // Account deletion state — Apple Guideline 5.1.1(v) requires in-app deletion.
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const router = useRouter()
  const supabase = createClient()
  const { theme, toggleTheme } = useTheme()

  // The profile-pictures bucket is private, so the public URL saved on the
  // profile answers 404 ("Bucket not found") and drew a broken image. Show
  // the photo through a short-lived signed URL instead (the owner read
  // policy allows it). undefined while it's being worked out, null for no
  // photo. Any failure falls back to the initial.
  const savedPictureUrl = profile?.profile_picture_url ?? null
  const signedAvatar = useSignedUrls('profile-pictures', [savedPictureUrl])
  const avatarSrc = savedPictureUrl ? signedAvatar(savedPictureUrl) : null
  const [failedAvatarSrc, setFailedAvatarSrc] = useState<string | null>(null)
  const avatarFailed = !!avatarSrc && failedAvatarSrc === avatarSrc

  useEffect(() => {
    async function loadProfile() {
      const user = await getVerifiedUser(supabase)
      
      if (!user) {
        router.push('/login')
        return
      }

      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single()

      setProfile({
        id: user.id,
        full_name: data?.full_name || null,
        email: user.email || '',
        role: data?.role || null,
        profile_picture_url: data?.profile_picture_url || null,
        goals: data?.goals || null,
        presenting_condition: data?.presenting_condition || null,
        medical_history: data?.medical_history || null,
      })
      
      // Set client info state
      setGoals(data?.goals || '')
      setPresentingCondition(data?.presenting_condition || '')
      setMedicalHistory(data?.medical_history || '')
      
      // Load 1RMs
      await load1RMs(user.id)

      setLoading(false)
    }

    loadProfile()
  }, [supabase, router])

  // Blob, so the native camera sheet and the web file input share the path.
  const handlePfpUpload = async (file: Blob) => {
    if (!file || !profile) return

    setUploadingPfp(true)
    try {
      const compressedBlob = await compressImage(file, 400, 0.85)
      const fileName = `${profile.id}/avatar.jpg`

      // Delete old one first if exists
      await supabase.storage.from('profile-pictures').remove([fileName])

      const { error: uploadError } = await supabase.storage
        .from('profile-pictures')
        .upload(fileName, compressedBlob, { contentType: 'image/jpeg', upsert: true })

      if (uploadError) throw uploadError

      const { data: { publicUrl } } = supabase.storage
        .from('profile-pictures')
        .getPublicUrl(fileName)

      // Add cache buster
      const urlWithCacheBuster = `${publicUrl}?t=${Date.now()}`

      // Update profile
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ profile_picture_url: urlWithCacheBuster })
        .eq('id', profile.id)

      if (updateError) throw updateError

      setProfile(prev => prev ? { ...prev, profile_picture_url: urlWithCacheBuster } : null)
      hapticNotify('success')
    } catch (err) {
      console.error('PFP upload failed:', err)
      hapticNotify('error')
      alert('Failed to upload. Please try again.')
    } finally {
      setUploadingPfp(false)
    }
  }

  const startPfpUpload = async () => {
    const blob = await pickImage('ask')
    if (blob) await handlePfpUpload(blob)
  }

  const load1RMs = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('client_1rms')
        .select('id, exercise_name, weight_kg')
        .eq('client_id', userId)
      
      if (error) {
        console.error('Failed to fetch 1RMs:', error)
        setClient1RMs(COMMON_LIFTS.map(name => ({ exercise_name: name, weight_kg: 0 })))
        return
      }
      
      // Merge with common lifts
      const existingMap = new Map((data || []).map(rm => [rm.exercise_name, rm]))
      const merged = COMMON_LIFTS.map(name => 
        existingMap.get(name) || { exercise_name: name, weight_kg: 0 }
      )
      setClient1RMs(merged)
    } catch (err) {
      console.error('Failed to fetch 1RMs:', err)
      setClient1RMs(COMMON_LIFTS.map(name => ({ exercise_name: name, weight_kg: 0 })))
    }
  }

  const save1RMs = async () => {
    if (!profile) return
    setSaving1RM(true)
    
    try {
      // Get the authenticated user's ID directly
      const user = await getVerifiedUser(supabase)
      if (!user) {
        alert('Please log in again')
        return
      }
      
      const toSave = client1RMs.filter(rm => rm.weight_kg > 0)
      
      // Use upsert for clean insert-or-update in one query
      // Requires unique constraint on (client_id, exercise_name)
      for (const rm of toSave) {
        const { error } = await supabase
          .from('client_1rms')
          .upsert({
            client_id: user.id,
            exercise_name: rm.exercise_name,
            weight_kg: rm.weight_kg,
            updated_at: new Date().toISOString()
          }, { 
            onConflict: 'client_id,exercise_name' 
          })
        
        if (error) {
          console.error('Upsert error:', error)
          throw error
        }
      }
      
      setEditing1RM(false)
      await load1RMs(user.id)
    } catch (err) {
      console.error('Failed to save 1RMs:', err)
      alert('Failed to save. Please try again.')
    } finally {
      setSaving1RM(false)
    }
  }

  const update1RM = (exerciseName: string, weightKg: number) => {
    setClient1RMs(prev => prev.map(rm => 
      rm.exercise_name === exerciseName ? { ...rm, weight_kg: weightKg } : rm
    ))
  }

  const saveClientInfo = async () => {
    if (!profile) return
    setSavingInfo(true)

    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          goals: goals || null,
          presenting_condition: presentingCondition || null,
          medical_history: medicalHistory || null
        })
        .eq('id', profile.id)

      if (error) throw error

      // Update local profile state
      setProfile(prev => prev ? {
        ...prev,
        goals: goals || null,
        presenting_condition: presentingCondition || null,
        medical_history: medicalHistory || null
      } : null)
      
      setEditingInfo(false)
    } catch (err) {
      console.error('Failed to save info:', err)
      alert('Failed to save. Please try again.')
    } finally {
      setSavingInfo(false)
    }
  }


  const handleLogout = async () => {
    await signOutAndClear(supabase)
    router.push('/login')
    router.refresh()
  }

  const handleDeleteAccount = async () => {
    setDeleting(true)
    setDeleteError(null)
    try {
      const res = await fetch('/api/auth/delete-account', { method: 'DELETE' })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error || 'Failed to delete account')
      }
      // Sign the client out and bounce to the login screen.
      await signOutAndClear(supabase)
      router.replace('/login?deleted=1')
      router.refresh()
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Failed to delete account')
      setDeleting(false)
    }
  }

  if (loading) {
    return <AppLoading />
  }

  const initial = (profile?.full_name || profile?.email || '?').trim().charAt(0).toUpperCase() || '?'
  const row = 'px-5 py-4'
  const rowLabel = 'text-[13.5px] text-zinc-500'
  const pillButton = 'h-9 px-4 rounded-full bg-white/10 text-white text-[14px] font-medium active:scale-95 transition-transform disabled:opacity-50'
  const saveButton = 'h-9 px-4 rounded-full bg-yellow-400 text-black text-[14px] font-semibold active:scale-95 transition-transform disabled:opacity-50'
  const textArea = 'w-full mt-2 px-4 py-3 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400 resize-none'
  const linkRow = 'flex items-center justify-between px-5 py-4 active:bg-white/5 transition-colors'

  return (
    <div className="min-h-screen pb-nav">
      {/* Slide Out Menu */}
      <SlideOutMenu isOpen={menuOpen} onClose={() => setMenuOpen(false)} />

      {/* The menu button floats over the page with no bar behind it, as on Home */}
      <div className="fixed left-4 z-30 float-top">
        <HamburgerButton onClick={() => setMenuOpen(true)} />
      </div>

      <header className="px-6 pt-12 pb-2 text-center">
        <button
          onClick={startPfpUpload}
          disabled={uploadingPfp}
          aria-label="Change profile photo"
          className="relative block w-[88px] h-[88px] mx-auto mb-4 active:scale-95 transition-transform"
        >
          {avatarSrc === undefined ? (
            // Working out the photo's link; a plain circle until it's ready.
            <span className="block w-full h-full rounded-full bg-white/10" />
          ) : avatarSrc && !avatarFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatarSrc}
              alt=""
              onError={() => setFailedAvatarSrc(avatarSrc)}
              className="w-full h-full rounded-full object-cover"
            />
          ) : (
            <span className="w-full h-full rounded-full bg-yellow-400 text-black text-[36px] font-bold flex items-center justify-center">
              {initial}
            </span>
          )}
          {uploadingPfp && (
            <span className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-white" />
            </span>
          )}
          <span className="absolute -bottom-0.5 -right-0.5 w-8 h-8 rounded-full bg-white/10 backdrop-blur-md ring-2 ring-black text-white flex items-center justify-center">
            <Camera className="w-4 h-4" />
          </span>
        </button>
        <h1 className="text-[22px] font-bold tracking-tight text-white leading-tight">
          {profile?.full_name || 'User'}
        </h1>
        <p className="text-zinc-400 text-[15px] mt-1 break-all">{profile?.email}</p>
      </header>

      <main className="px-4 pt-6 pb-4 space-y-8">
        {/* Account section */}
        <section>
          <h2 className="text-[17px] font-semibold text-white px-1 mb-3">Account</h2>
          <div className="rounded-3xl bg-white/[0.075] divide-y divide-white/10 overflow-hidden">
            <div className={row}>
              <p className={rowLabel}>Email</p>
              <p className="text-white text-base mt-0.5 break-all">{profile?.email}</p>
            </div>
            <div className={row}>
              <p className={rowLabel}>Member since</p>
              <p className="text-white text-base mt-0.5">2025</p>
            </div>
          </div>
        </section>

        {/* My info section */}
        <section>
          <div className="flex items-center justify-between px-1 mb-3">
            <h2 className="text-[17px] font-semibold text-white">My info</h2>
            {editingInfo ? (
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setEditingInfo(false)
                    setGoals(profile?.goals || '')
                    setPresentingCondition(profile?.presenting_condition || '')
                    setMedicalHistory(profile?.medical_history || '')
                  }}
                  className={pillButton}
                >
                  Cancel
                </button>
                <button
                  onClick={saveClientInfo}
                  disabled={savingInfo}
                  className={saveButton}
                >
                  {savingInfo ? 'Saving' : 'Save'}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setEditingInfo(true)}
                className={pillButton}
              >
                Edit
              </button>
            )}
          </div>
          <div className="rounded-3xl bg-white/[0.075] divide-y divide-white/10 overflow-hidden">
            {/* Goals */}
            <div className={row}>
              <p className={rowLabel}>Goals</p>
              {editingInfo ? (
                <textarea
                  value={goals}
                  onChange={(e) => setGoals(e.target.value)}
                  placeholder="What are your fitness goals?"
                  rows={2}
                  className={textArea}
                />
              ) : (
                <p className="text-white text-base mt-0.5 whitespace-pre-wrap break-words">
                  {profile?.goals || <span className="text-zinc-500">Not set</span>}
                </p>
              )}
            </div>
            {/* Presenting condition */}
            <div className={row}>
              <p className={rowLabel}>Presenting condition</p>
              {editingInfo ? (
                <textarea
                  value={presentingCondition}
                  onChange={(e) => setPresentingCondition(e.target.value)}
                  placeholder="Current physical condition, injuries, limitations..."
                  rows={2}
                  className={textArea}
                />
              ) : (
                <p className="text-white text-base mt-0.5 whitespace-pre-wrap break-words">
                  {profile?.presenting_condition || <span className="text-zinc-500">Not set</span>}
                </p>
              )}
            </div>
            {/* Medical history */}
            <div className={row}>
              <p className={rowLabel}>Medical history</p>
              {editingInfo ? (
                <textarea
                  value={medicalHistory}
                  onChange={(e) => setMedicalHistory(e.target.value)}
                  placeholder="Relevant medical history, surgeries, conditions..."
                  rows={2}
                  className={textArea}
                />
              ) : (
                <p className="text-white text-base mt-0.5 whitespace-pre-wrap break-words">
                  {profile?.medical_history || <span className="text-zinc-500">Not set</span>}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* 1RM board section */}
        <section>
          <div className="flex items-center justify-between px-1 mb-1">
            <h2 className="text-[17px] font-semibold text-white">1RM board</h2>
            {editing1RM ? (
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setEditing1RM(false)
                    if (profile) load1RMs(profile.id)
                  }}
                  className={pillButton}
                >
                  Cancel
                </button>
                <button
                  onClick={save1RMs}
                  disabled={saving1RM}
                  className={saveButton}
                >
                  {saving1RM ? 'Saving' : 'Save'}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setEditing1RM(true)}
                className={pillButton}
              >
                Edit
              </button>
            )}
          </div>
          <p className="text-[13px] text-zinc-500 px-1 mb-3">
            Enter your one-rep maxes for percentage-based weight calculations
          </p>
          <div className="grid grid-cols-2 gap-3">
            {client1RMs.map((rm) => (
              <div
                key={rm.exercise_name}
                className="p-4 rounded-3xl bg-white/[0.075] min-w-0"
              >
                <p className="text-[13px] text-zinc-400 mb-1.5 truncate">{rm.exercise_name}</p>
                {editing1RM ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={rm.weight_kg || ''}
                      onChange={(e) => update1RM(rm.exercise_name, parseFloat(e.target.value) || 0)}
                      placeholder="0"
                      aria-label={`${rm.exercise_name} 1RM in kg`}
                      className="w-full min-w-0 h-11 px-3 bg-white/10 rounded-2xl text-white text-lg font-bold tabular-nums placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400"
                    />
                    <span className="text-zinc-400 text-[15px] shrink-0">kg</span>
                  </div>
                ) : rm.weight_kg > 0 ? (
                  <p className="text-xl font-bold text-white tabular-nums">{rm.weight_kg}kg</p>
                ) : (
                  <p className="text-[15px] font-medium text-zinc-500 leading-7">Not set</p>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Admin section (only for admins) */}
        {profile?.role === 'admin' && (
          <section>
            <h2 className="text-[17px] font-semibold text-white px-1 mb-3">Admin</h2>
            <div className="rounded-3xl bg-white/[0.075] overflow-hidden">
              <a href="/admin" className={linkRow}>
                <span className="text-white text-base">Admin dashboard</span>
                <ChevronRight className="w-5 h-5 text-zinc-500" />
              </a>
            </div>
          </section>
        )}

        {/* Settings section */}
        <section>
          <h2 className="text-[17px] font-semibold text-white px-1 mb-3">Settings</h2>
          <div className="rounded-3xl bg-white/[0.075] divide-y divide-white/10 overflow-hidden">
            {/* Native-only: renders nothing in a browser */}
            <WorkoutReminders />
            {/* Theme toggle */}
            <div className="flex items-center justify-between px-5 py-4">
              <div className="flex items-center gap-3">
                {theme === 'dark' ? (
                  <Moon className="w-5 h-5 text-zinc-400" />
                ) : (
                  <Sun className="w-5 h-5 text-yellow-400" />
                )}
                <span className="text-white text-base">Theme</span>
              </div>
              <button
                onClick={toggleTheme}
                role="switch"
                aria-checked={theme === 'light'}
                aria-label="Light theme"
                className={`relative w-12 h-7 rounded-full transition-colors ${
                  theme === 'light' ? 'bg-yellow-400' : 'bg-white/15'
                }`}
              >
                <div
                  className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    theme === 'light' ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
            <a href="/reset-password" className={linkRow}>
              <span className="text-white text-base">Change password</span>
              <ChevronRight className="w-5 h-5 text-zinc-500" />
            </a>
          </div>
        </section>

        {/* Support section */}
        <section>
          <h2 className="text-[17px] font-semibold text-white px-1 mb-3">Support</h2>
          <div className="rounded-3xl bg-white/[0.075] divide-y divide-white/10 overflow-hidden">
            <a href="mailto:contact@cmpdcollective.com" className={linkRow}>
              <span className="text-white text-base">Contact support</span>
              <ChevronRight className="w-5 h-5 text-zinc-500" />
            </a>
            <a
              href="https://www.instagram.com/eddytrains/"
              target="_blank"
              rel="noopener noreferrer"
              className={linkRow}
            >
              <span className="text-white text-base">Follow on Instagram</span>
              <ChevronRight className="w-5 h-5 text-zinc-500" />
            </a>
          </div>
        </section>

        {/* Logout */}
        <button
          onClick={handleLogout}
          className="w-full h-14 rounded-full bg-white/[0.075] text-white font-semibold text-[17px] active:scale-[0.98] transition-transform"
        >
          Sign out
        </button>

        {/* Danger zone: self-service account deletion (Apple 5.1.1(v)) */}
        <section className="pt-2">
          <h2 className="text-[17px] font-semibold text-white px-1 mb-2">Danger zone</h2>
          <p className="text-sm text-zinc-500 px-1 mb-4">
            Permanently delete your account and all associated data: workouts, progress photos, goals, history. This cannot be undone.
          </p>
          <button
            onClick={() => {
              setDeleteConfirmText('')
              setDeleteError(null)
              setShowDeleteModal(true)
            }}
            className="w-full h-12 rounded-full bg-white/10 text-red-400 font-semibold active:scale-[0.98] transition-transform"
          >
            Delete my account
          </button>
        </section>

        <p className="text-center text-zinc-600 text-[13px] pt-2">
          CMPD v1.0.0
        </p>
      </main>

      {/* Delete-account confirmation modal */}
      {showDeleteModal && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center"
          onClick={() => !deleting && setShowDeleteModal(false)}
        >
          <div
            className="bg-white/[0.075] rounded-t-3xl sm:rounded-3xl w-full sm:max-w-md max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)] overflow-hidden pb-[env(safe-area-inset-bottom)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-1 shrink-0 sm:hidden">
              <div className="w-10 h-1 bg-white/20 rounded-full" />
            </div>
            <div className="px-5 pt-3 pb-4">
              <h3 className="text-[17px] font-semibold text-white">Delete your account?</h3>
              <p className="text-[15px] text-zinc-400 mt-1.5">
                This is permanent. We&apos;ll erase your workouts, progress photos, goals, history, and your sign-in. There&apos;s no recovery.
              </p>
            </div>
            <div className="px-5 pb-2 space-y-3">
              <label className="block text-[13.5px] font-medium text-zinc-400">
                Type DELETE to confirm
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                autoCapitalize="characters"
                className="w-full h-12 px-4 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400"
              />
              {deleteError && (
                <p className="text-sm text-red-400">
                  {deleteError}
                </p>
              )}
            </div>
            <div className="px-5 pt-3 pb-5 flex gap-2.5">
              <button
                onClick={() => setShowDeleteModal(false)}
                disabled={deleting}
                className="flex-1 h-14 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white font-semibold text-[17px] transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteAccount}
                disabled={deleting || deleteConfirmText.trim() !== 'DELETE'}
                className="flex-1 h-14 rounded-full bg-red-500 hover:bg-red-600 disabled:opacity-40 text-white font-semibold text-[17px] transition-colors"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      <BottomNav />
    </div>
  )
}
