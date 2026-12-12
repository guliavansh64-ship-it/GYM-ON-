// Plan > Scan a QR code: what a scanned text is, and so which handler it goes to.
import { describe, it, expect } from 'vitest'
import { routeScannedText, shownText } from './scan-route.js'

describe('routing a scanned code', () => {
  it('sends a friend’s routine link to its preview', () => {
    expect(routeScannedText('https://gym.example/#/r/1.j.e30')).toEqual({ kind: 'routine-link', payload: '1.j.e30' })
    expect(routeScannedText('https://gymon.toolsnetwork.online/r#1.j.e30')).toEqual({ kind: 'routine-link', payload: '1.j.e30' })
    expect(routeScannedText('gymon://r#1.j.e30')).toEqual({ kind: 'routine-link', payload: '1.j.e30' })
  })

  it('sends a configured library page to the library', () => {
    const indexAddress = 'https://lib.example/routines/index.json'
    expect(routeScannedText('https://lib.example/routines/bar-and-floor/#copy', { indexAddress })).toMatchObject({ kind: 'library', link: { kind: 'routine', slug: 'bar-and-floor' } })
    expect(routeScannedText('https://lib.example/routines/ppl-six-days/', { indexAddress })).toMatchObject({ kind: 'library', link: { slug: 'ppl-six-days' } })
    expect(routeScannedText('https://lib.example/routines/submit/', { indexAddress })).toMatchObject({ kind: 'library', link: { kind: 'page' } })
    expect(routeScannedText('https://lib.example/routines/a/', { indexAddress })).toMatchObject({ kind: 'library', link: { slug: 'a' } })
  })

  it('sends sticker links to the sticker handler', () => {
    expect(routeScannedText('gymon://nfc?do=checkin&card=c1')).toEqual({ kind: 'tag', url: 'gymon://nfc?do=checkin&card=c1' })
    expect(routeScannedText('gymon://nfc?ex=0025')).toEqual({ kind: 'tag', url: 'gymon://nfc?ex=0025' })
    expect(routeScannedText('gymon://start')).toEqual({ kind: 'tag', url: 'gymon://start' })
  })

  it('shows anything else back as it was read', () => {
    expect(routeScannedText('4006381333931')).toEqual({ kind: 'unknown', text: '4006381333931' })
    expect(routeScannedText('https://example.com/routines/a/')).toEqual({ kind: 'unknown', text: 'https://example.com/routines/a/' })
    expect(routeScannedText('https://opengym.ch/r#1.j.e30')).toMatchObject({ kind: 'unknown' })
    expect(routeScannedText('https://opengym.ch/routines/a/')).toMatchObject({ kind: 'unknown' })
    expect(routeScannedText('https://opengym.ch/nfc?do=start')).toMatchObject({ kind: 'unknown' })
    expect(routeScannedText('gymon://r#not-a-payload')).toMatchObject({ kind: 'unknown' })
    expect(routeScannedText('')).toEqual({ kind: 'unknown', text: '' })
    expect(routeScannedText(undefined)).toEqual({ kind: 'unknown', text: '' })
  })

  it('keeps what it shows short', () => {
    expect(shownText('a\n b')).toBe('a b')
    const long = shownText('x'.repeat(200))
    expect(long.length).toBe(80)
    expect(long.endsWith('…')).toBe(true)
  })
})
