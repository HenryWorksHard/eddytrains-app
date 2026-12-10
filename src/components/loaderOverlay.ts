/**
 * The one CMPD loader for the whole app: the wordmark, with its yellow line
 * growing under it until the load is done, then finishing so the logo is
 * whole, then fading.
 *
 * WHY ONE SHARED LOADER. Every loading state used to draw its own copy, and
 * each copy started its line at zero and faded in from black. A cold start or
 * a slow tab switch goes through two or three loading states in a row (the
 * route, then the screen's data), so the logo blinked out and the line
 * started again each time. Now every loading state just holds this one open:
 * while any of them is mounted the line keeps growing from where it is, and
 * it only finishes when the last one lets go.
 *
 * HOW THE LINE MOVES. A route can't report real progress, so the line follows
 * time: quick at first, then slower, approaching 90% and never stopping dead.
 * The moment the load is done the screen starts fading in; the line runs the
 * rest of the way at the same time, so nothing waits on the animation.
 *
 * It's plain DOM on <body>, not React, so it outlives any one component and
 * nothing with a blur or transform can trap it.
 */

type State = 'idle' | 'pending' | 'showing' | 'finishing'

const SHOW_DELAY = 150 // ms: quick loads never flash the loader
const CAP = 0.9 // the line approaches this while loading
const TAU = 800 // ms: how fast it approaches (about 65% after 1s, 85% after 2s)
const GRACE = 50 // ms: lets one loading state hand over to the next without finishing in between
const FINISH_MS = 160 // the run to a full logo, while the screen fades in
const FADE_MS = 180 // matches .cmpd-loader's opacity transition

let state: State = 'idle'
let holders = 0
let everShown = false
let root: HTMLDivElement | null = null
let fill: HTMLDivElement | null = null
let showTimer: ReturnType<typeof setTimeout> | null = null
let showAt = 0
let graceTimer: ReturnType<typeof setTimeout> | null = null
let finishTimer: ReturnType<typeof setTimeout> | null = null
let raf = 0
let startedAt = 0 // performance.now() when the current curve began
let floor = 0 // the line never goes backwards below this

function ensureDom() {
  if (root) return
  root = document.createElement('div')
  root.className = 'cmpd-loader'
  root.setAttribute('role', 'status')
  root.setAttribute('aria-label', 'Loading')
  root.innerHTML =
    '<div class="cmpd-loader-logo">' +
    '<img src="/cmpd-wordmark.png" alt="" draggable="false">' +
    '<div class="cmpd-loader-line"><div class="cmpd-loader-fill"></div></div>' +
    '</div>'
  fill = root.querySelector('.cmpd-loader-fill')
  document.body.appendChild(root)
}

function setFill(p: number) {
  if (fill) fill.style.transform = `scaleX(${p})`
}

function curve(now: number) {
  return Math.max(floor, CAP * (1 - Math.exp(-(now - startedAt) / TAU)))
}

function tick() {
  setFill(curve(performance.now()))
  raf = requestAnimationFrame(tick)
}

function currentFill(): number {
  if (!fill) return 0
  const m = getComputedStyle(fill).transform
  if (!m || m === 'none') return 0
  const a = parseFloat(m.slice(m.indexOf('(') + 1))
  return Number.isFinite(a) ? a : 0
}

// Carry on growing from wherever the line is now, never jumping back.
function continueFrom(p: number) {
  floor = p
  startedAt = p < CAP * 0.995 ? performance.now() + TAU * Math.log(1 - p / CAP) : performance.now()
}

function show(instant: boolean) {
  showTimer = null
  ensureDom()
  if (!root || !fill) return
  everShown = true
  state = 'showing'
  fill.style.transition = 'none'
  floor = 0
  startedAt = performance.now()
  setFill(0)
  root.classList.toggle('is-instant', instant)
  // Force the start state to paint before the fade-in runs.
  void root.offsetWidth
  root.classList.add('is-visible')
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(tick)
}

function finish() {
  graceTimer = null
  if (holders > 0 || !root || !fill) return
  state = 'finishing'
  cancelAnimationFrame(raf)
  // The screen is ready: start showing it now. The line finishes while the
  // loader fades, so the page never waits on the animation.
  fill.style.transition = `transform ${FINISH_MS}ms cubic-bezier(0.25, 0.8, 0.3, 1)`
  setFill(1)
  root.classList.remove('is-instant')
  root.classList.remove('is-visible')
  finishTimer = setTimeout(() => {
    finishTimer = null
    if (fill) {
      fill.style.transition = 'none'
      setFill(0)
    }
    state = 'idle'
  }, FADE_MS + 20)
}

/** Hold the loader open. `delay` is how long a load must take before it shows. */
export function acquireLoader(delay = SHOW_DELAY) {
  if (typeof window === 'undefined') return
  holders++
  if (graceTimer) {
    clearTimeout(graceTimer)
    graceTimer = null
  }

  if (state === 'finishing') {
    // A new load started while the last one was finishing: pick the line up
    // where it is and keep going, rather than starting again.
    if (finishTimer) clearTimeout(finishTimer)
    finishTimer = null
    const p = currentFill()
    if (fill) fill.style.transition = 'none'
    setFill(p)
    continueFrom(p)
    root?.classList.add('is-visible')
    state = 'showing'
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(tick)
    return
  }

  if (state === 'idle') {
    // The very first load (a cold start) shows straight away and without a
    // fade, so it sits under the native splash as that fades out and the
    // logo doesn't blink between the two.
    // Only for a page's own loading state: a tab tap in the first seconds
    // keeps its usual delay so a quick switch doesn't flash the overlay.
    if (!everShown && delay <= SHOW_DELAY && performance.now() < 8000) {
      show(true)
      return
    }
    state = 'pending'
    showAt = performance.now() + delay
    showTimer = setTimeout(() => show(false), delay)
    return
  }

  if (state === 'pending') {
    // A holder that wants it sooner brings the show time forward.
    const at = performance.now() + delay
    if (at < showAt && showTimer) {
      clearTimeout(showTimer)
      showAt = at
      showTimer = setTimeout(() => show(false), delay)
    }
  }
}

/** Let go. When nothing holds the loader, the line finishes and it fades. */
export function releaseLoader() {
  if (typeof window === 'undefined') return
  holders = Math.max(0, holders - 1)
  if (holders > 0) return
  if (state === 'pending') {
    if (showTimer) clearTimeout(showTimer)
    showTimer = null
    state = 'idle'
    return
  }
  if (state === 'showing' && !graceTimer) {
    graceTimer = setTimeout(finish, GRACE)
  }
}
