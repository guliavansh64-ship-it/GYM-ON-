// @vitest-environment happy-dom
// GymOn's brand accent is now orange. New profiles wear it; a legacy profile with no saved
// selection keeps the existing Classic green default, whichever way its copy reaches the app.
// Explicit preset keys and custom colours still travel unchanged between local storage, the phone,
// the server, backups, merges and older apps.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api.js', () => ({ api: vi.fn(), setRemoteAuth: vi.fn() }))
vi.mock('../store/useUI.js', () => ({ useUI: { getState: () => ({ toast: vi.fn() }) } }))

import { DEF, freshState, restartedState, restoredStateFor, useStore } from '../store/useStore.js'
import { ACCENTS, ACCENT_INK, ACCENT_NAMES } from './format.js'
import { NEW_ACCENT, DEFAULT_ACCENT, accentKey, accentValue, accentPair, sanitizeAccent, contrast } from './accent.js'
import { mergeStates } from './sync-merge.js'
import { watchAccent } from './watch-sync.js'
import { garminLook } from './garmin-snapshot.js'

const clone = v => JSON.parse(JSON.stringify(v))
const blank = () => ({ workouts: [], routines: [], bodyweight: [], customEx: [] })
const KEY = 'gym_state_v1'

describe('the two defaults', () => {
  it('a new profile gets GymOn orange, while a missing choice keeps the legacy green', () => {
    expect(NEW_ACCENT).toBe('brand')
    expect(DEFAULT_ACCENT).toBe('lime')
    expect(ACCENTS.brand).toBe('#ff7a1a')
    expect(ACCENTS.lime).toBe('#30d158')
    expect(DEF.accent).toBe('lime')
  })
  it('GymOn orange comes first in the picker, and Classic green stays personal', () => {
    expect(Object.keys(ACCENTS)[0]).toBe('brand')
    expect(Object.keys(ACCENTS)[1]).toBe('lime')
    expect(ACCENT_NAMES.brand).toBe('GymOn orange')
    expect(ACCENT_NAMES.lime).toBe('Classic green')
    expect(Object.keys(ACCENT_NAMES)).toEqual(Object.keys(ACCENTS))
    expect(Object.keys(ACCENT_INK)).toEqual(Object.keys(ACCENTS))
  })
})

describe('a fresh install (no data at all)', () => {
  it('freshState and a start over wear GymOn orange', () => {
    expect(freshState().accent).toBe('brand')
    expect(accentValue(freshState())).toBe('brand')
    expect(restartedState({ lang: 'de', accent: 'sky' }).accent).toBe('brand')
  })
})

describe('a copy saved on this device before 1.4.5', () => {
  beforeEach(() => { localStorage.clear(); vi.resetModules() })
  afterEach(() => localStorage.clear())
  const boot = async () => (await import('../store/useStore.js')).useStore.getState().S

  it('nothing saved: a new profile starts in GymOn orange', async () => {
    expect((await boot()).accent).toBe('brand')
  })
  it('saved without an accent (from before accents existed): the legacy green', async () => {
    localStorage.setItem(KEY, JSON.stringify({ unit: 'kg', workouts: [{ id: 'w1' }], routines: [] }))
    const S = await boot()
    expect(S.accent).toBe('lime')
    expect(accentKey(S)).toBe('lime')
  })
  it('saved on the old default ("lime", never picked): remains Classic green', async () => {
    localStorage.setItem(KEY, JSON.stringify({ ...clone(DEF), accent: 'lime' }))
    expect((await boot()).accent).toBe('lime')
  })
  it('a picked preset or an own colour stays as it was', async () => {
    localStorage.setItem(KEY, JSON.stringify({ ...clone(DEF), accent: 'sky' }))
    expect((await boot()).accent).toBe('sky')
    vi.resetModules()
    localStorage.setItem(KEY, JSON.stringify({ ...clone(DEF), accent: 'custom', accentCustom: '#FF00AA' }))
    const S = await boot()
    expect(accentValue(S)).toBe('#ff00aa')
  })
  it('an empty saved object (storage that held only {}) is a profile, not a fresh install', async () => {
    localStorage.setItem(KEY, '{}')
    expect((await boot()).accent).toBe('lime')
  })
  it('junk in the accent field safely resolves to Classic green', async () => {
    localStorage.setItem(KEY, JSON.stringify({ accent: '"><x>' }))
    expect((await boot()).accent).toBe('lime')
  })
})

describe('a copy that arrives from elsewhere', () => {
  it('a server pull with no accent field: the legacy green', () => {
    const S = restoredStateFor(freshState(), { workouts: [{ id: 'w1' }], routines: [] })
    expect(S.accent).toBe('lime')
  })
  it('a server pull of a profile on the old default, a picked one, or the brand green: as it is', () => {
    expect(restoredStateFor(freshState(), { accent: 'lime' }).accent).toBe('lime')
    expect(restoredStateFor(freshState(), { accent: 'violet' }).accent).toBe('violet')
    expect(restoredStateFor(freshState(), { accent: 'brand' }).accent).toBe('brand')
    expect(accentValue(restoredStateFor(freshState(), { accent: 'custom', accentCustom: '#123456' }))).toBe('#123456')
  })
  it('signing in on a new phone keeps the account accent over the fresh default', () => {
    const fresh = freshState()
    const server = { ...clone(DEF), _ts: 10, accent: 'lime', workouts: [{ id: 'w1', d: '2026-10-01', entries: [] }] }
    // a guest copy with a workout of its own merges in under the server's settings
    const local = { ...fresh, _ts: 20, workouts: [{ id: 'w2', d: '2026-11-01', entries: [] }] }
    expect(mergeStates(server, local, { prefer: 'a' }).accent).toBe('lime')
    // the same with a server copy that never had the field
    const old = { ...server }; delete old.accent
    expect(Object.assign(clone(DEF), mergeStates(old, local, { prefer: 'a' })).accent).not.toBe('brand')
  })
  it('a backup or server document laid over DEF without an accent: the legacy green', () => {
    const backup = { unit: 'kg', workouts: [{ id: 'w1' }] }
    expect(sanitizeAccent(Object.assign(clone(DEF), backup)).accent).toBe('lime')
    expect(sanitizeAccent(Object.assign(clone(DEF), { ...backup, accent: 'brand' })).accent).toBe('brand')
  })
  it('two devices of one profile with no saved choice both stay on the legacy green', () => {
    const a = { ...clone(DEF), _ts: 10 }, b = { ...clone(DEF), _ts: 20 }
    expect(mergeStates(a, b).accent).toBe('lime')
  })
  it('an older app on the other end reads "brand" as a key it does not know and draws its own default', () => {
    const OLD = { lime: '#30d158', sky: '#0a84ff' }
    const S = { accent: 'brand' }
    expect(OLD[S.accent] ? S.accent : 'lime').toBe('lime')
    // and its next save carries the key on untouched, so this app shows the new orange brand
    expect(accentKey({ ...S, _ts: 2 })).toBe('brand')
  })
})

describe('a backup imported on this device', () => {
  afterEach(() => { localStorage.clear(); useStore.setState({ S: clone(DEF), user: null, ready: false }) })
  it('an old backup keeps the legacy green, while a fresh profile keeps orange', () => {
    useStore.setState({ S: freshState(), user: null, ready: true })
    useStore.getState().importBackup({ unit: 'kg', workouts: [{ id: 'w1', d: '2026-09-01', entries: [] }], routines: [] })
    expect(useStore.getState().S.accent).toBe('lime')
    useStore.getState().importBackup({ ...freshState(), workouts: [{ id: 'w2', d: '2026-09-02', entries: [] }] })
    expect(useStore.getState().S.accent).toBe('brand')
  })
})

describe('another account on this device', () => {
  afterEach(() => { localStorage.clear(); useStore.setState({ S: clone(DEF), user: null, ready: false }) })
  it('starts a new account in orange, then restores an explicit account preset', () => {
    localStorage.setItem('gym_owner', 'user-1')
    useStore.setState({ S: { ...clone(DEF), accent: 'pink', workouts: [{ id: 'w1', d: '2026-09-01', entries: [] }] }, user: { id: 'user-1' } })
    useStore.getState().setUser({ id: 'user-2', name: 'Two' })
    expect(useStore.getState().S.accent).toBe('brand')
    expect(restoredStateFor(useStore.getState().S, { workouts: [{ id: 'w9' }] }).accent).toBe('lime')
  })
})

describe('the orange GymOn brand accent reaches native surfaces', () => {
  it('carries near-black ink with strong contrast on the orange brand accent', () => {
    expect(accentPair('brand')).toEqual({ accent: '#ff7a1a', ink: '#080b10' })
    expect(contrast('#ff7a1a', '#080b10')).toBeGreaterThan(7)
  })
  it('reaches the watches as it is, with its ink', () => {
    expect(watchAccent({ accent: 'brand' })).toEqual({ accent: '#ff7a1a', onAccent: '#080b10' })
    expect(watchAccent({ accent: 'lime' })).toEqual({ accent: '#30d158', onAccent: '#000000' })
    expect(garminLook(watchAccent({ accent: 'brand' }))).toMatchObject({ accent: '#ff7a1a', onAccent: '#080b10' })
  })
  it('the ink of every preset reads at 3:1 (button text, large) or better on its swatch', () => {
    for (const [k, c] of Object.entries(ACCENTS)) expect(contrast(c, ACCENT_INK[k]), k).toBeGreaterThanOrEqual(3)
  })
})
