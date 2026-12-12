// @vitest-environment happy-dom
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  GYMON_LOGOS,
  applyGymonBrandAssets,
  gymonLogoById,
  logoColorsMode,
  resolveGymonAccent,
  resolveGymonLogo,
  shownGymonLogos,
} from './gymon-logos.js'

const d = iso => {
  const [y, m, day] = iso.split('-').map(Number)
  return new Date(y, m - 1, day, 12, 0, 0)
}

describe('gymon-logos', () => {
  it('ships all 18 PNG assets referenced by GYMON_LOGOS', () => {
    expect(GYMON_LOGOS).toHaveLength(18)
    const publicDir = resolve(process.cwd(), 'public') + '/'
    for (const item of GYMON_LOGOS) {
      expect(existsSync(publicDir + item.src)).toBe(true)
    }
    expect(gymonLogoById('unknown').id).toBe('default')
    expect(gymonLogoById('default').hex).toBe('#ff7a1a')
  })

  it('resolves broad seasons and default fallbacks', () => {
    expect(resolveGymonLogo(null, d('2026-12-06')).id).toBe('winter')
    expect(resolveGymonLogo(null, d('2026-04-15')).id).toBe('summer')
    expect(resolveGymonLogo(null, d('2026-07-15')).id).toBe('monsoon')
    expect(resolveGymonLogo(null, d('2026-03-25')).id).toBe('default')
  })

  it('prioritizes festivals ahead of broad seasons', () => {
    expect(resolveGymonLogo(null, d('2026-12-20')).id).toBe('christmas')
    expect(resolveGymonLogo(null, d('2026-12-28')).id).toBe('new-year')
    expect(resolveGymonLogo(null, d('2027-01-03')).id).toBe('new-year')
    expect(resolveGymonLogo(null, d('2026-02-14')).id).toBe('valentines-day')
    expect(resolveGymonLogo(null, d('2026-02-15')).id).toBe('mahashivratri')
    expect(resolveGymonLogo(null, d('2026-03-04')).id).toBe('holi')
    expect(resolveGymonLogo(null, d('2026-03-20')).id).toBe('eid')
    expect(resolveGymonLogo(null, d('2026-05-27')).id).toBe('eid')
    expect(resolveGymonLogo(null, d('2026-08-15')).id).toBe('independence-day')
    expect(resolveGymonLogo(null, d('2026-08-28')).id).toBe('raksha-bandhan')
    expect(resolveGymonLogo(null, d('2026-09-16')).id).toBe('ganesh-chaturthi')
    expect(resolveGymonLogo(null, d('2026-10-12')).id).toBe('navratri')
    expect(resolveGymonLogo(null, d('2026-10-31')).id).toBe('halloween')
    expect(resolveGymonLogo(null, d('2026-11-08')).id).toBe('diwali')
  })

  it('hides christmas logo outside December and reveals all 18 in December', () => {
    expect(shownGymonLogos(d('2026-06-15')).some(x => x.id === 'christmas')).toBe(false)
    expect(shownGymonLogos(d('2026-12-06')).some(x => x.id === 'christmas')).toBe(true)
    expect(shownGymonLogos(d('2026-12-06'))).toHaveLength(18)
  })

  it('tracks seasonal theme preferences and manual logo overrides', () => {
    expect(resolveGymonLogo({ seasonal: { halloween: 'on' } }, d('2026-05-10')).id).toBe('halloween')
    expect(resolveGymonLogo({ seasonal: { halloween: 'off' } }, d('2026-10-31')).id).toBe('default')
    expect(resolveGymonLogo({ seasonal: { logoTheme: 'pro' } }, d('2026-12-06')).id).toBe('pro')
    expect(resolveGymonLogo({ modules: { seasonal: false } }, d('2026-12-06')).id).toBe('default')
    // Manual override outside December ignores hidden christmas
    expect(resolveGymonLogo({ seasonal: { logoTheme: 'christmas' } }, d('2026-06-15')).id).toBe('summer')
  })

  it('applies favicon, touch icon, and root dataset attributes', () => {
    document.head.innerHTML = '<link rel="icon" href="icon-180.png"><link rel="apple-touch-icon" href="icon-180.png">'
    const logo = gymonLogoById('diwali')
    applyGymonBrandAssets(logo)
    expect(document.documentElement.dataset.gymonTheme).toBe('diwali')
    expect(document.querySelector('link[rel="icon"]').getAttribute('href')).toBe('gymon-logos/diwali.png')
    expect(document.querySelector('link[rel="apple-touch-icon"]').getAttribute('href')).toBe('gymon-logos/diwali.png')
  })

  it('automatically resolves seasonal/festival accent colors and falls back out of season or when turned off', () => {
    expect(logoColorsMode(null)).toBe('auto')
    expect(resolveGymonAccent(null, 'brand', d('2026-12-07'))).toBe('#38bdf8') // Winter
    expect(resolveGymonAccent({}, 'brand', d('2026-12-20'))).toBe('#e63946') // Christmas festival
    expect(resolveGymonAccent({}, 'brand', d('2026-12-31'))).toBe('#f59e0b') // New Year
    expect(resolveGymonAccent({}, 'brand', d('2026-05-10'))).toBe('#f97316') // Summer
    expect(resolveGymonAccent({}, 'brand', d('2026-08-01'))).toBe('#14b8a6') // Monsoon
    // Out of season & no festival -> preserves user's own accent automatically
    expect(resolveGymonAccent({}, 'brand', d('2026-03-25'))).toBe('brand')
    // Explicit off or disabled seasonal module keeps user's accent even during Winter
    expect(resolveGymonAccent({ seasonal: { logoColors: false } }, 'sky', d('2026-12-07'))).toBe('sky')
    expect(resolveGymonAccent({ modules: { seasonal: false } }, 'sky', d('2026-12-07'))).toBe('sky')
    // Explicit halloween/christmas overlay colors override when turned on
    expect(resolveGymonAccent({ seasonal: { christmasColors: true } }, 'brand', d('2026-12-07'))).toBe('red')
    // True forces active logo hex even for Pro/Default outside seasons
    expect(resolveGymonAccent({ seasonal: { logoTheme: 'pro', logoColors: true } }, 'brand', d('2026-03-25'))).toBe('#f59e0b')
    // Date-specific festivals still show even if another built-in theme was left 'on'
    expect(resolveGymonLogo({ seasonal: { halloween: 'on' } }, d('2026-12-20')).id).toBe('christmas')
  })
})
