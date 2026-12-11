// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const m = vi.hoisted(() => ({
  api: vi.fn(),
  toast: vi.fn(),
  refreshConfig: vi.fn(),
  webauthn: false,
  createPasskey: vi.fn(),
  assertPasskey: vi.fn(),
}))

vi.mock('../lib/api.js', () => ({
  api: (...a) => m.api(...a),
  webauthnOK: () => m.webauthn,
  createPasskey: (...a) => m.createPasskey(...a),
  assertPasskey: (...a) => m.assertPasskey(...a),
  passkeyError: (e, fb) => e?.message || fb,
}))
vi.mock('../store/useStore.js', () => ({
  useStore: Object.assign(() => null, {
    getState: () => ({ refreshConfig: m.refreshConfig }),
  }),
}))
vi.mock('./Admin.jsx', () => ({
  default: ({ admin, onLogout }) => (
    <div data-testid="admin-dash">
      <span data-testid="admin-user">{admin?.username}</span>
      <button type="button" onClick={onLogout}>Sign out</button>
    </div>
  ),
}))

const { useUI } = await import('../store/useUI.js')
const { default: AdminApp } = await import('./AdminApp.jsx')

let host, root
beforeEach(() => {
  m.api.mockReset()
  m.toast.mockReset()
  m.refreshConfig.mockReset()
  m.createPasskey.mockReset()
  m.assertPasskey.mockReset()
  m.webauthn = false
  vi.spyOn(useUI.getState(), 'toast').mockImplementation(m.toast)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  vi.restoreAllMocks()
  act(() => root.unmount())
  host.remove()
})

const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
const setInput = async (el, val) => {
  await act(async () => {
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    desc.set.call(el, val)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('AdminApp standalone portal', () => {
  it('shows standalone first-time setup when not yet configured, then opens dashboard', async () => {
    m.api.mockImplementation(async (url, opts) => {
      if (url === '/api/admin/auth/status') return { configured: false, signedIn: false, admin: null }
      if (url === '/api/admin/auth/setup') {
        const body = JSON.parse(opts.body)
        expect(body).toEqual({ username: 'owneradmin', password: 'strongpassword123' })
        return { ok: true, admin: { id: 'adm_1', username: 'owneradmin', admin: true, owner: true, standalone: true } }
      }
      throw new Error('Unexpected call ' + url)
    })

    await act(async () => { root.render(<AdminApp />) })
    await flush()

    expect(host.textContent).toContain('Set up admin login')
    expect(host.textContent).toContain('User-app profiles stay separate')

    await setInput(host.querySelector('#adm-user'), 'owneradmin')
    await setInput(host.querySelector('#adm-pw'), 'strongpassword123')
    await setInput(host.querySelector('#adm-pw2'), 'mismatch')
    await act(async () => {
      host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(host.querySelector('[role="alert"]').textContent).toContain('Passwords do not match')

    await setInput(host.querySelector('#adm-pw2'), 'strongpassword123')
    await act(async () => {
      host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(host.querySelector('[data-testid="admin-user"]').textContent).toBe('owneradmin')
    expect(m.refreshConfig).toHaveBeenCalledTimes(1)
  })

  it('signs into configured admin account separately and signs out cleanly', async () => {
    m.api.mockImplementation(async url => {
      if (url === '/api/admin/auth/status') return { configured: true, signedIn: false, admin: null }
      if (url === '/api/admin/auth/login') {
        return { ok: true, admin: { id: 'adm_1', username: 'gymadmin', admin: true, owner: true, standalone: true } }
      }
      if (url === '/api/admin/auth/logout') return { ok: true }
      throw new Error('Unexpected call ' + url)
    })

    await act(async () => { root.render(<AdminApp />) })
    await flush()

    expect(host.textContent).toContain('Admin sign in')
    expect(host.textContent).toContain('User-app accounts cannot access or sign in')

    await setInput(host.querySelector('#adm-user'), 'gymadmin')
    await setInput(host.querySelector('#adm-pw'), 'strongpassword123')
    await act(async () => {
      host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(host.querySelector('[data-testid="admin-user"]').textContent).toBe('gymadmin')

    await act(async () => {
      host.querySelector('[data-testid="admin-dash"] button').click()
    })
    await flush()

    expect(host.textContent).toContain('Admin sign in')
    expect(m.toast).toHaveBeenCalledWith('Signed out of Admin')
  })

  it('creates the single admin account with a passkey and signs in with passkey when WebAuthn is available', async () => {
    m.webauthn = true
    m.createPasskey.mockResolvedValue({ id: 'adm-cred-1', type: 'public-key' })
    m.assertPasskey.mockResolvedValue({ id: 'adm-cred-1', type: 'public-key' })
    const admin = {
      id: 'adm_pk',
      username: 'ownerpasskey',
      admin: true,
      owner: true,
      standalone: true,
      hasPassword: false,
      passkeyCount: 1,
    }
    m.api.mockImplementation(async (url, opts) => {
      if (url === '/api/admin/auth/status') {
        return { configured: false, signedIn: false, admin: null, methods: { passkey: true, password: true } }
      }
      if (url === '/api/admin/auth/passkey/setup/options') {
        expect(JSON.parse(opts.body)).toEqual({ username: 'ownerpasskey' })
        return { cid: 'cid-setup', options: { challenge: 'abc' } }
      }
      if (url === '/api/admin/auth/passkey/setup/verify') {
        expect(JSON.parse(opts.body)).toEqual({ cid: 'cid-setup', credential: { id: 'adm-cred-1', type: 'public-key' } })
        return { admin }
      }
      if (url === '/api/admin/auth/passkey/login/options') return { cid: 'cid-login', options: { challenge: 'xyz' } }
      if (url === '/api/admin/auth/passkey/login/verify') {
        expect(JSON.parse(opts.body)).toEqual({ cid: 'cid-login', credential: { id: 'adm-cred-1', type: 'public-key' } })
        return { admin }
      }
      if (url === '/api/admin/auth/logout') return { ok: true }
      throw new Error('Unexpected call ' + url)
    })

    await act(async () => { root.render(<AdminApp />) })
    await flush()

    expect(host.textContent).toContain('Only one admin account can be created')
    expect(host.textContent).toContain('Create Admin with Passkey')

    await setInput(host.querySelector('#adm-user'), 'ownerpasskey')
    await act(async () => {
      host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(host.querySelector('[data-testid="admin-user"]').textContent).toBe('ownerpasskey')

    await act(async () => {
      host.querySelector('[data-testid="admin-dash"] button').click()
    })
    await flush()

    const pkBtn = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Sign in with passkey'))
    expect(pkBtn).toBeTruthy()
    expect(host.querySelector('#adm-pw')).toBeNull()

    await act(async () => { pkBtn.click() })
    await flush()

    expect(host.querySelector('[data-testid="admin-user"]').textContent).toBe('ownerpasskey')
  })

  it('displays clear server validation error message on setup failure', async () => {
    m.webauthn = false
    m.api.mockImplementation(async url => {
      if (url === '/api/admin/auth/status') {
        return { configured: false, signedIn: false, admin: null, methods: { passkey: true, password: true } }
      }
      if (url === '/api/admin/auth/setup') {
        throw Object.assign(new Error('this password is too easy to guess'), { status: 400, data: { code: 'too-common' } })
      }
      throw new Error('Unexpected call ' + url)
    })

    await act(async () => { root.render(<AdminApp />) })
    await flush()

    await setInput(host.querySelector('#adm-user'), 'admin')
    await setInput(host.querySelector('#adm-pw'), 'admin12345')
    await setInput(host.querySelector('#adm-pw2'), 'admin12345')
    await act(async () => {
      host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(host.querySelector('[role="alert"]').textContent).toContain('this password is too easy to guess')
  })
})
