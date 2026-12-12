// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminNotifications from './AdminNotifications.jsx'
import { api } from '../lib/api.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../lib/api.js', () => ({ api: vi.fn() }))
vi.mock('../components/QrCanvas.jsx', () => ({ default: () => null }))

const plan = { id: 'monthly', name: 'Monthly', durationDays: 0, durationMonths: 1, currency: 'INR', priceMinor: 29900, enabled: true }
const notifications = {
  providers: {
    sms: { enabled: false, hasApiKey: false, status: 'disconnected' },
    whatsapp: { enabled: false, hasApiKey: false, status: 'disconnected' },
    email: { enabled: false, hasApiKey: false, status: 'unavailable' },
  },
  events: {}, templates: {}, deliveries: {},
}
const subscriptionConfig = { trialEnabled: true, trialDays: 7, paymentGateway: null }
const subscriptionData = {
  config: subscriptionConfig,
  plans: [plan],
  subscriptions: [],
  payments: [],
  paymentGateway: { enabled: false, reason: 'No gateway configured.' },
}

const mounted = []
function render() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(<AdminNotifications />))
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
  vi.mocked(api).mockImplementation((path, options = {}) => {
    if (path === '/api/admin/notifications') return Promise.resolve(notifications)
    if (path === '/api/admin/subscriptions') return Promise.resolve(subscriptionData)
    if (path === '/api/admin/users') return Promise.resolve({ users: [] })
    if (path === '/api/admin/subscriptions/config' && options.method === 'PUT') {
      const body = JSON.parse(options.body)
      return Promise.resolve({ config: subscriptionConfig, plans: body.plans })
    }
    return Promise.reject(new Error(`Unexpected request: ${path}`))
  })
})
afterEach(() => { act(() => mounted.splice(0).forEach(root => root.unmount())) })

describe('Admin plan editor', () => {
  it('retains an existing price and currency when saving other plan changes', async () => {
    const page = render()
    await settle()
    const tab = [...page.querySelectorAll('button')].find(button => button.textContent.includes('Subscriptions & Trial'))
    act(() => tab.click())

    expect(page.textContent).toContain('checkout disabled')
    const name = page.querySelector('.adm-notify-table tbody tr input.field')
    expect(name.value).toBe('Monthly')
    act(() => setValue(name, 'Monthly access'))
    const save = [...page.querySelectorAll('button')].find(button => button.textContent.includes('Save trial & plan configuration'))
    act(() => save.click())
    await settle()

    const request = vi.mocked(api).mock.calls.find(([path, options]) => path === '/api/admin/subscriptions/config' && options?.method === 'PUT')
    expect(request).toBeTruthy()
    const body = JSON.parse(request[1].body)
    expect(body.plans[0]).toMatchObject({ name: 'Monthly access', currency: 'INR', priceMinor: 29900 })
    expect(page.textContent).toContain('Existing price metadata is preserved')
  })
})
