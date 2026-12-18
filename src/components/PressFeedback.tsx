'use client'

import { useEffect } from 'react'
import { hapticImpact, isNative } from '@/lib/native'

/**
 * Press feedback for every button, link and card in the app, from one place.
 *
 * WHY ONE HANDLER. Buttons used to rely on CSS `:active` with no easing, so a
 * normal tap (about 50ms on glass) either showed nothing or snapped down and
 * back in one frame. Here a touch dips the element and lets it spring back,
 * and a quick tap still plays the whole dip, so every press is visible. It
 * runs on the Web Animations API, which sits above the element's own CSS,
 * so it works the same whatever transition classes a button already has.
 *
 * How far it dips depends on size: small buttons move more, full-width cards
 * barely, the way native controls do. Touch only (a mouse click on the
 * trainer desktop needs no dip). Anything can opt out with data-no-press.
 *
 * HAPTICS. Inside the app a light tap is felt on the tab bar and on the
 * yellow buttons, since yellow is the one main action on each screen. Add
 * data-haptic to any other element to give it one, or data-haptic="off" where
 * the action already makes its own (logging a set buzzes on save).
 */

const PRESSABLE = 'button, a[href], [role="button"], [role="tab"], summary'
const PRESS_DELAY = 50 // ms: a touch that turns into a scroll never dips
const PRESS_IN = 90 // ms
const RELEASE = 260 // ms
const MOVE_CANCEL = 10 // px

function pressTarget(node: EventTarget | null): HTMLElement | null {
  const el = (node as Element | null)?.closest?.(PRESSABLE) as HTMLElement | null
  if (!el) return null
  if (el.closest('[data-no-press]')) return null
  if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return null
  return el
}

function depth(el: HTMLElement): { scale: number; opacity: number; spring: boolean } {
  const r = el.getBoundingClientRect()
  const area = r.width * r.height
  if (area > 40000) return { scale: 0.985, opacity: 0.85, spring: false } // cards
  if (area > 12000) return { scale: 0.97, opacity: 0.8, spring: false } // full-width buttons
  return { scale: 0.92, opacity: 0.7, spring: true } // icons, chips, tabs
}

function wantsHaptic(el: HTMLElement): boolean {
  const h = el.getAttribute('data-haptic')
  if (h === 'off') return false
  if (h !== null) return true
  return el.classList.contains('bg-yellow-400')
}

const IN_EASE = 'cubic-bezier(0.2, 0, 0.2, 1)'

export default function PressFeedback() {
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let el: HTMLElement | null = null
    let pressed: Animation | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let x = 0
    let y = 0
    let d = { scale: 1, opacity: 1, spring: false }
    let base = 1 // the element's own opacity, so a dimmed one dips from where it is

    const down = () => (reduced ? { opacity: base * d.opacity } : { scale: `${d.scale}`, opacity: base * d.opacity })
    const rest = () => (reduced ? { opacity: base } : { scale: '1', opacity: base })
    const outEase = () => (d.spring ? 'cubic-bezier(0.3, 1.45, 0.55, 1)' : 'cubic-bezier(0.2, 0.9, 0.3, 1)')

    const pressIn = () => {
      timer = null
      if (!el) return
      pressed = el.animate([rest(), down()], { duration: PRESS_IN, easing: IN_EASE, fill: 'forwards' })
    }

    // played: the touch ended as a tap (not a scroll), so finish the dip.
    const release = (played: boolean) => {
      const target = el
      const from = pressed
      el = null
      pressed = null
      const waiting = timer !== null
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (!target) return

      if (waiting) {
        // Lifted before the dip began: a quick tap. Play the whole dip.
        if (!played) return
        const split = PRESS_IN / (PRESS_IN + RELEASE)
        target.animate(
          [
            { ...rest(), offset: 0, easing: IN_EASE },
            { ...down(), offset: split, easing: outEase() },
            { ...rest(), offset: 1 },
          ],
          { duration: PRESS_IN + RELEASE },
        )
        return
      }
      if (!from) return
      // Spring back from the bottom of the dip, once it's reached it.
      from.finished
        .then(() => {
          const back = target.animate([down(), rest()], { duration: RELEASE, easing: outEase(), fill: 'forwards' })
          back.onfinish = () => {
            back.cancel()
            from.cancel()
          }
        })
        .catch(() => {})
    }

    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || !e.isPrimary) return
      const t = pressTarget(e.target)
      if (!t) return
      if (el) release(false)
      el = t
      x = e.clientX
      y = e.clientY
      d = depth(t)
      base = parseFloat(getComputedStyle(t).opacity) || 1
      timer = setTimeout(pressIn, PRESS_DELAY)
    }
    const onMove = (e: PointerEvent) => {
      if (!el || !e.isPrimary) return
      // Moved: it's a scroll or a drag, not a press, so let go.
      if (Math.abs(e.clientX - x) > MOVE_CANCEL || Math.abs(e.clientY - y) > MOVE_CANCEL) release(false)
    }
    const onUp = (e: PointerEvent) => {
      if (el && e.isPrimary) release(true)
    }
    const onCancel = (e: PointerEvent) => {
      if (el && e.isPrimary) release(false)
    }
    const onClick = (e: MouseEvent) => {
      const t = pressTarget(e.target)
      if (t && wantsHaptic(t)) hapticImpact('light')
    }

    const opts = { passive: true, capture: true }
    document.addEventListener('pointerdown', onDown, opts)
    document.addEventListener('pointermove', onMove, opts)
    document.addEventListener('pointerup', onUp, opts)
    document.addEventListener('pointercancel', onCancel, opts)
    document.addEventListener('click', onClick, { capture: true })

    // Load the haptics plugin now, so the first tap isn't late.
    if (isNative()) import('@capacitor/haptics').catch(() => {})

    return () => {
      document.removeEventListener('pointerdown', onDown, opts)
      document.removeEventListener('pointermove', onMove, opts)
      document.removeEventListener('pointerup', onUp, opts)
      document.removeEventListener('pointercancel', onCancel, opts)
      document.removeEventListener('click', onClick, { capture: true })
    }
  }, [])

  return null
}
