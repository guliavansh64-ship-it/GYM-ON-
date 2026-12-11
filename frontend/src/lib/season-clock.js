// The clock the seasonal themes and the advent calendar read (lib/seasonal.js, lib/advent.js,
// seasonal/). In every real build it is simply `new Date()`, the device's own local time.
//
// QA hook, for testing December in November and for the screenshot builds. It exists only:
//   - on the dev server (`npm run dev`, import.meta.env.DEV), and
//   - in a build made with VITE_SEASON_CLOCK=1 (`VITE_SEASON_CLOCK=1 VITE_DEMO=1 npx vite build`),
//     which no release, CI, Docker or store build sets.
// Both are replaced by `false` at build time (vite.config.js defines __SEASON_CLOCK__), so in a
// production bundle the branch below and the function it calls are dropped: there is no query
// parameter or storage key that can move the clock. season-clock.build.test.js builds this file
// for production and checks the hook is gone; CI also scans the real dist (scripts/check-season-clock.mjs).
//
// How to use it where it exists: open the app with ?season-date=2026-12-14 (a local date, an
// optional THH:MM after it), which is remembered in localStorage (og_season_clock) until
// ?season-date=off. The fake day keeps the real time of day ticking.

import { useSyncExternalStore } from 'react'

/* global __SEASON_CLOCK__ */
const HOOK = (import.meta.env && import.meta.env.DEV) || (typeof __SEASON_CLOCK__ !== 'undefined' && __SEASON_CLOCK__ === true)

/** Now, as the seasonal code sees it. */
export function seasonNow() {
  if (HOOK) {
    const fake = fakeSeasonDate()
    if (fake) return fake
  }
  return new Date()
}

function rawOverride() {
  if (!HOOK) return ''
  try {
    const q = new URLSearchParams(globalThis.location?.search || '').get('season-date')
    if (q) return q
    return localStorage.getItem('og_season_clock') || ''
  } catch { return '' }
}

const pad2 = n => String(n).padStart(2, '0')
export function getSeasonDaySnapshot() {
  const d = seasonNow()
  const ovr = HOOK ? rawOverride() : ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}|${ovr}`
}

let snapshot = getSeasonDaySnapshot()
const subs = new Set()
let stopWatch = null

function checkClock() {
  const next = getSeasonDaySnapshot()
  if (next === snapshot) return
  snapshot = next
  subs.forEach(fn => fn())
}

function startWatch() {
  if (stopWatch || typeof window === 'undefined') return
  let tm = 0
  const armMidnight = () => {
    clearTimeout(tm)
    const now = new Date()
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
    tm = setTimeout(() => {
      checkClock()
      armMidnight()
    }, Math.max(1000, next.getTime() - now.getTime()))
  }
  const onVis = () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') checkClock()
  }
  armMidnight()
  window.addEventListener('focus', onVis)
  window.addEventListener('popstate', checkClock)
  window.addEventListener('hashchange', checkClock)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis)
  stopWatch = () => {
    clearTimeout(tm)
    window.removeEventListener('focus', onVis)
    window.removeEventListener('popstate', checkClock)
    window.removeEventListener('hashchange', checkClock)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis)
    stopWatch = null
  }
}

export function subscribeSeasonClock(fn) {
  subs.add(fn)
  startWatch()
  return () => {
    subs.delete(fn)
    if (subs.size === 0 && stopWatch) stopWatch()
  }
}

/** Reactive day key that triggers re-render on midnight rollover, focus onto a new day, or clock change. */
export function useSeasonDay() {
  return useSyncExternalStore(subscribeSeasonClock, getSeasonDaySnapshot, getSeasonDaySnapshot)
}

function fakeSeasonDate() {
  try {
    const KEY = 'og_season_clock'
    const q = new URLSearchParams(globalThis.location?.search || '').get('season-date')
    if (q === 'off') localStorage.removeItem(KEY)
    else if (q) localStorage.setItem(KEY, q)
    const v = localStorage.getItem(KEY)
    const m = v && /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(v)
    if (!m) return null
    const real = new Date()
    const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : real.getHours(), m[5] ? +m[5] : real.getMinutes(), real.getSeconds())
    return Number.isNaN(d.getTime()) ? null : d
  } catch (e) { return null }
}
