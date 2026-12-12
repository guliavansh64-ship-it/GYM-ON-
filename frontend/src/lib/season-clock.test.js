// @vitest-environment happy-dom
// The seasonal QA date hook (lib/season-clock.js) as it works on the dev server: a fake local
// day from ?season-date=, remembered until ?season-date=off. Tests run as DEV.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getSeasonDaySnapshot, seasonNow, subscribeSeasonClock } from './season-clock.js'

const at = q => window.history.replaceState(null, '', q || '/')
afterEach(() => { at(''); try { localStorage.clear() } catch (e) { /* none */ } })

describe('seasonNow', () => {
  it('is the real clock without the hook', () => {
    expect(Math.abs(seasonNow().getTime() - Date.now())).toBeLessThan(1000)
  })

  it('takes a fake day from the query, keeps it, and lets it go with off', () => {
    at('/?season-date=2026-12-14T09:30')
    const d = seasonNow()
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 11, 14, 9, 30])
    at('/')
    expect(seasonNow().getDate()).toBe(14)
    at('/?season-date=off')
    expect(Math.abs(seasonNow().getTime() - Date.now())).toBeLessThan(1000)
  })

  it('ignores anything that is not a date', () => {
    at('/?season-date=soon')
    expect(Math.abs(seasonNow().getTime() - Date.now())).toBeLessThan(1000)
  })

  it('notifies subscribers automatically at local midnight rollover', () => {
    const today = new Date()
    const before = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 23, 59, 55)
    const after = new Date(before.getTime() + 7000)
    const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    vi.useFakeTimers()
    try {
      vi.setSystemTime(before)
      let changes = 0
      const unsub = subscribeSeasonClock(() => { changes++ })
      expect(getSeasonDaySnapshot()).toContain(dayKey(before))
      vi.advanceTimersByTime(7000)
      expect(getSeasonDaySnapshot()).toContain(dayKey(after))
      expect(changes).toBe(1)
      unsub()
    } finally {
      vi.useRealTimers()
    }
  })
})
