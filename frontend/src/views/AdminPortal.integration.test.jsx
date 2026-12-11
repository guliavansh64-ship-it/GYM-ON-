// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminApp from './AdminApp.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const originalFetch = globalThis.fetch
const originalPK = window.PublicKeyCredential
const originalCreds = navigator.credentials

let host, root

const setInput = async (el, val) => {
  await act(async () => {
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    desc.set.call(el, val)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })
}

const b64u = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

describe('AdminPortal unmocked passkey setup -> dashboard transition', () => {
  beforeEach(() => {
    window.PublicKeyCredential = function PublicKeyCredential() {}
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: {
        create: vi.fn(async () => ({
          id: 'cred-admin-1',
          rawId: new Uint8Array([1, 2, 3, 4]).buffer,
          type: 'public-key',
          getClientExtensionResults: () => ({}),
          authenticatorAttachment: 'platform',
          response: {
            clientDataJSON: new TextEncoder().encode('{}').buffer,
            attestationObject: new TextEncoder().encode('att').buffer,
            getTransports: () => ['internal'],
          },
        })),
      },
    })

    let configured = false
    let signedIn = false
    const adminRec = {
      id: 'adm_f1d5d71d6cfd',
      username: 'admin',
      name: 'admin',
      admin: true,
      owner: true,
      standalone: true,
      hasPassword: false,
      passkeyCount: 1,
    }

    globalThis.fetch = vi.fn(async (url, opts) => {
      const path = String(url).split('?')[0]
      const ok = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (path === '/api/admin/auth/status') {
        return ok({ configured, signedIn, admin: signedIn ? adminRec : null, methods: { passkey: true, password: !configured } })
      }
      if (path === '/api/admin/auth/passkey/setup/options') {
        return ok({
          cid: 'cid-1',
          options: {
            challenge: b64u('challenge-1'),
            rp: { name: 'GymOn', id: 'localhost' },
            user: { id: b64u('adm_1'), name: 'admin', displayName: 'admin' },
            excludeCredentials: [],
          },
        })
      }
      if (path === '/api/admin/auth/passkey/setup/verify') {
        configured = true
        signedIn = true
        return ok({ admin: adminRec })
      }
      if (path === '/api/config') {
        return ok({ invite_only: false, allow_guest: true, signed_in: false, password_login: true, coach: { provider: 'fixture' } })
      }
      if (path === '/api/admin/users') {
        return ok({
          users: [{ id: 'u1', name: 'Test', workouts: 2, lastSync: Date.now() - 10000, disabled: false, admin: false }],
          invite_only: false,
          data_view: false,
          trainers: false,
        })
      }
      if (path === '/api/admin/invites') return ok({ invites: [] })
      if (path === '/api/admin/coach') {
        return ok({
          enabled: true,
          provider: 'fixture',
          auth: { state: 'not-required' },
          runtime: { ok: true },
          providers: [{ id: 'fixture', label: 'Fixture', http: false }],
          models: {},
          caps: { daily: 0, tokens: 0 },
        })
      }
      if (path === '/api/admin/audit') {
        return ok({
          enabled: true,
          total: 1,
          retention: {},
          ip_mode: 'off',
          now: Date.now(),
          events: [{ id: 6, ts: Date.now(), ev: 'admin.auth.setup', ok: true, uid: adminRec.id, name: 'admin', msg: 'passkey' }],
        })
      }
      if (path === '/api/admin/auth/passkeys') {
        return ok({
          passkeys: [{ id: 'cred-admin-1', created: new Date().toISOString(), lastUsed: new Date().toISOString() }],
          hasPassword: false,
          lastWayIn: true,
          maxPasskeys: 20,
        })
      }
      return ok({})
    })

    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    globalThis.fetch = originalFetch
    window.PublicKeyCredential = originalPK
    if (originalCreds) Object.defineProperty(navigator, 'credentials', { configurable: true, value: originalCreds })
    vi.restoreAllMocks()
  })

  it('creates admin passkey and transitions directly into unmocked Admin slider dashboard without ErrorBoundary fallback', async () => {
    await act(async () => { root.render(<AdminApp />) })
    await flush()

    await setInput(host.querySelector('#adm-user'), 'admin')
    await act(async () => {
      host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(host.textContent).not.toContain('Something went wrong')
    expect(host.querySelector('.adm-banner')).toBeTruthy()
    expect(host.querySelector('.adm-slider-track')).toBeTruthy()
    expect(host.textContent).toContain('GymOn Admin')
    expect(host.textContent).toContain('Test')
    expect(host.textContent).toContain('Created standalone admin account')

    // Open Admin Security sheet unmocked cleanly.
    const lockBtn = host.querySelector('[aria-label="Admin security"]')
    expect(lockBtn).toBeTruthy()
    await act(async () => { lockBtn.click() })
    await flush()
    expect(document.body.textContent).toContain('Admin passkeys')
    expect(document.body.textContent).toContain('Set admin password')
  })
})
