'use client';

// Puts the page back where it belongs after iOS moves it.
//
// WHY THIS EXISTS. The app never scrolls the page itself. globals.css sets
// `html { overflow: hidden }` and scrolls `body` instead, which is what keeps
// the header and the bottom bar pinned. iOS ignores that when the keyboard
// opens: it pushes the whole page up to keep the focused field visible, and
// normally puts it back when the keyboard closes.
//
// On 8 Dec 2026 Louis hit a first sign-in on a real iPhone (TestFlight build
// 1.0 (2)) where it did not come back: the bottom bar sat high over a black
// strip and the greeting was above the top of the screen, across Nutrition
// and back to Home, until the app was relaunched. Sign-in moves on with a
// client-side route change rather than a reload, so the shift travels with
// it, and because the page cannot scroll, nothing the user does undoes it.
//
// It would not reproduce on the iOS 27.2 simulator, even with the focused
// field removed while the keyboard was up, so the trigger is something a real
// device adds on a first sign-in: most likely the "Save password?" sheet or
// the passwords autofill bar. The fix does not depend on which. In this
// layout the page's own scroll position should always be zero, so resetting
// it whenever nobody is typing can only ever correct, never fight.

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

function isEditing(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    // Buttons and checkboxes take focus too, but never raise a keyboard.
    const type = (el as HTMLInputElement).type;
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'file', 'color'].includes(type);
  }
  return el.tagName === 'SELECT';
}

function isShifted(): boolean {
  const vv = window.visualViewport;
  return window.scrollY !== 0 || window.scrollX !== 0 || (!!vv && vv.offsetTop > 0.5);
}

function resetIfIdle() {
  if (isEditing(document.activeElement)) return;
  if (isShifted()) window.scrollTo(0, 0);
}

export default function ViewportReset() {
  const pathname = usePathname();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Debounced: moving from the email field to the password field fires a
    // focusout with nothing focused for a moment. Checking a beat later sees
    // the next field and leaves the keyboard's own positioning alone.
    const settle = () => {
      clearTimeout(timer);
      timer = setTimeout(resetIfIdle, 150);
    };
    const vv = window.visualViewport;
    window.addEventListener('scroll', settle, { passive: true });
    document.addEventListener('focusout', settle);
    vv?.addEventListener('resize', settle);
    vv?.addEventListener('scroll', settle);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', settle);
      document.removeEventListener('focusout', settle);
      vv?.removeEventListener('resize', settle);
      vv?.removeEventListener('scroll', settle);
    };
  }, []);

  // Every route change too, because sign-in arrives on the dashboard without
  // a reload. Cheap, and a no-op whenever the page is already where it belongs.
  useEffect(() => {
    resetIfIdle();
  }, [pathname]);

  return null;
}
