// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ContactsSettings from './ContactsSettings.jsx'
import { api } from '../lib/api.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../lib/api.js', () => ({ api: vi.fn() }))
vi.mock('../lib/i18n.js', () => ({
  t: (message, ...args) => message.replace(/\{(\d+)\}/g, (_match, index) => args[Number(index)] ?? ''),
  useLang: () => 'en',
}))

const oldPhone = '+919876543210'
const replacement = '+919876543211'
const preferences = { transactional: { sms: true, whatsapp: false, email: false }, marketing: false }
const contactView = (phone, email = { address: '', verifiedAt: null, pending: false }) => ({
  contacts: { email, phone },
  preferences,
  deliveryAvailability: { sms: true, email: false, emailReason: 'unavailable' },
})
const initial = contactView({ number: oldPhone, verifiedAt: 100, pending: true, pendingNumber: replacement })
const verified = {
  verified: true,
  verifiedAt: 200,
  ...contactView({ number: replacement, verifiedAt: 200, pending: false, pendingNumber: null }),
}

const mounted = []
function render() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(<ContactsSettings />))
  return host
}
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))
const setValue = (input, value) => {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor.set.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  document.body.innerHTML = ''
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(path => {
    if (path === '/api/account/contacts') return Promise.resolve(initial)
    if (path === '/api/account/contacts/phone/verify') return Promise.resolve(verified)
    return Promise.reject(new Error(`Unexpected request: ${path}`))
  })
})
afterEach(() => { act(() => mounted.splice(0).forEach(root => root.unmount())) })

describe('ContactsSettings phone replacement', () => {
  it('shows the pending replacement while retaining the old number until OTP verification', async () => {
    const page = render()
    await settle()

    const phoneInput = page.querySelector('input[type="tel"]')
    expect(phoneInput.value).toBe(replacement)
    expect(page.textContent).toContain(`Current verified number: ${oldPhone}`)
    expect(page.querySelector('input[autocomplete="one-time-code"]')).toBeTruthy()

    const code = page.querySelector('input[autocomplete="one-time-code"]')
    act(() => setValue(code, '123456'))
    const verify = [...page.querySelectorAll('button')].find(button => button.textContent.includes('Verify mobile'))
    act(() => verify.click())
    await settle()

    expect(vi.mocked(api)).toHaveBeenCalledWith('/api/account/contacts/phone/verify', expect.any(Object))
    expect(page.querySelector('input[type="tel"]').value).toBe(replacement)
    expect(page.querySelector('input[autocomplete="one-time-code"]')).toBeNull()
    expect(page.textContent).toContain('Mobile verified.')
  })
})
