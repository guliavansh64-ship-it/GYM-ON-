import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { Button } from '../components/ui.jsx'
import QrCanvas from '../components/QrCanvas.jsx'
import '../admin.css'

const CHANNELS = ['sms', 'whatsapp', 'email']
const CHANNEL_LABELS = { sms: 'SMS', whatsapp: 'WhatsApp', email: 'Email' }
const EVENTS = [
  ['user.registered', 'User registered'],
  ['trial.activated', 'Free trial activated'],
  ['trial.ending_3_days', 'Trial ending in 3 days'],
  ['trial.ending_1_day', 'Trial ending tomorrow'],
  ['trial.expired', 'Trial expired'],
  ['subscription.purchased', 'Subscription purchased'],
  ['payment.succeeded', 'Payment successful'],
  ['subscription.ending_3_days', 'Subscription ending in 3 days'],
  ['subscription.ending_1_day', 'Subscription ending tomorrow'],
  ['subscription.expired', 'Subscription expired'],
  ['subscription.renewed', 'Subscription renewed'],
  ['payment.failed', 'Payment failed'],
  ['contact.email_verification', 'Email verification'],
  ['contact.phone_verification', 'Mobile OTP verification'],
]
const VARIABLES = ['{{user_name}}', '{{user_email}}', '{{user_phone}}', '{{plan_name}}', '{{plan_price}}', '{{expiry_date}}', '{{remaining_days}}', '{{renewal_link}}', '{{transaction_id}}']
const SAMPLE = {
  user_name: 'GymOn Admin', user_email: 'admin@example.test', user_phone: '+919876543210',
  plan_name: 'Monthly', plan_price: '₹299', expiry_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  remaining_days: '3', renewal_link: 'https://gymon.toolsnetwork.online', transaction_id: 'TEST-ONLY',
}
const dateTime = value => value ? new Date(value).toLocaleString() : '—'
const dateForInput = date => date ? new Date(date).toISOString().slice(0, 10) : ''
const planPriceLabel = plan => {
  if (plan.priceMinor == null || !plan.currency) return 'Not configured — gateway and currency unselected'
  try {
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency: plan.currency })
    const digits = format.resolvedOptions().maximumFractionDigits
    return `${format.format(plan.priceMinor / (10 ** digits))} · checkout disabled`
  } catch { return `${plan.priceMinor} minor units ${plan.currency} · checkout disabled` }
}
const emptyForm = {
  sms: { enabled: false, apiKey: '', simSlot: 0, priority: 'NORMAL', testPhone: '' },
  whatsapp: { enabled: false, apiKey: '', sessionId: 'default', testPhone: '' },
}

function Toggle({ checked, onChange, label, disabled = false }) {
  return <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, minHeight: 38 }}>
    <input type="checkbox" checked={!!checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
    {label}
  </label>
}

function Field({ label, value, onChange, type = 'text', placeholder = '', disabled = false, autoComplete = 'off' }) {
  return <label className="adm-field">
    <span>{label}</span>
    <input className="field" type={type} value={value ?? ''} placeholder={placeholder} disabled={disabled} autoComplete={autoComplete} onChange={e => onChange(e.target.value)} />
  </label>
}

function Status({ value }) {
  const state = String(value || 'disconnected').toLowerCase()
  const tone = ['connected', 'delivered', 'accepted', 'working'].includes(state) ? 'ok' : ['unavailable', 'pending', 'scan_qr_code', 'starting'].includes(state) ? 'warn' : 'bad'
  return <span className={'adm-pill ' + tone}>{value || 'disconnected'}</span>
}

function ProviderFacts({ provider }) {
  return <div className="adm-status" style={{ marginBottom: 8 }}>
    <Status value={provider?.status} />
    <span>Last test: {dateTime(provider?.lastTestAt)}</span>
    <span>Last successful request: {dateTime(provider?.lastSuccessAt)}</span>
  </div>
}

export default function AdminNotifications() {
  const [tab, setTab] = useState('services')
  const [config, setConfig] = useState(null)
  const [forms, setForms] = useState(emptyForm)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [smsId, setSmsId] = useState('')
  const [smsStatus, setSmsStatus] = useState(null)
  const [waSessions, setWaSessions] = useState([])
  const [waState, setWaState] = useState(null)
  const [qr, setQr] = useState('')
  const [wallet, setWallet] = useState(null)
  const [walletAmount, setWalletAmount] = useState('100')
  const [customerMobile, setCustomerMobile] = useState('')
  const [walletOrder, setWalletOrder] = useState(null)
  const [templates, setTemplates] = useState(null)
  const [events, setEvents] = useState(null)
  const [selectedEvent, setSelectedEvent] = useState('trial.activated')
  const [selectedChannel, setSelectedChannel] = useState('sms')
  const [preview, setPreview] = useState('')
  const [history, setHistory] = useState([])
  const [historySummary, setHistorySummary] = useState(null)
  const [historyFilter, setHistoryFilter] = useState({ channel: '', status: '', user: '', from: '', to: '' })
  const [subscriptionData, setSubscriptionData] = useState(null)
  const [adminUsers, setAdminUsers] = useState([])
  const [grant, setGrant] = useState({ userId: '', planId: 'monthly', days: '', reason: '' })
  const [planDraft, setPlanDraft] = useState(null)
  const [trialDraft, setTrialDraft] = useState({ trialEnabled: true, trialDays: 7 })

  const selectedTemplate = templates?.[selectedEvent]?.[selectedChannel] || { enabled: true, content: '' }
  const setForm = (provider, key, value) => setForms(current => ({ ...current, [provider]: { ...current[provider], [key]: value } }))
  const run = async (key, fn) => {
    setError(''); setNotice(''); setBusy(key)
    try { const result = await fn(); return result }
    catch (e) { setError(e?.message || 'Request failed.'); return null }
    finally { setBusy('') }
  }

  const loadConfig = useCallback(async () => {
    const data = await api('/api/admin/notifications')
    setConfig(data)
    setEvents(data.events)
    setTemplates(data.templates)
    setForms({
      sms: { enabled: !!data.providers?.sms?.enabled, apiKey: '', simSlot: data.providers?.sms?.simSlot ?? 0, priority: data.providers?.sms?.priority || 'NORMAL', testPhone: data.providers?.sms?.testPhone || '' },
      whatsapp: { enabled: !!data.providers?.whatsapp?.enabled, apiKey: '', sessionId: data.providers?.whatsapp?.sessionId || 'default', testPhone: data.providers?.whatsapp?.testPhone || '' },
    })
  }, [])
  const loadSubscriptions = useCallback(async () => {
    const [data, users] = await Promise.all([api('/api/admin/subscriptions'), api('/api/admin/users')])
    setSubscriptionData(data)
    setAdminUsers(users.users || [])
    // Preserve existing price metadata even though the current editor does not let admins change it.
    setPlanDraft((data.plans || []).map(row => ({ ...row })))
    setTrialDraft({ trialEnabled: data.config?.trialEnabled !== false, trialDays: data.config?.trialDays || 7 })
  }, [])
  const loadHistory = useCallback(async (filter = historyFilter) => {
    const q = new URLSearchParams({ limit: '200' })
    if (filter.channel) q.set('channel', filter.channel)
    if (filter.status) q.set('status', filter.status)
    if (filter.user) q.set('user', filter.user)
    if (filter.from) q.set('from', String(Date.parse(filter.from + 'T00:00:00Z')))
    if (filter.to) q.set('to', String(Date.parse(filter.to + 'T23:59:59Z')))
    const data = await api('/api/admin/notifications/deliveries?' + q.toString())
    setHistory(data.deliveries || [])
    setHistorySummary(data.summary || null)
  }, [historyFilter])

  useEffect(() => {
    Promise.all([loadConfig(), loadSubscriptions()]).catch(e => setError(e?.message || 'Could not load notification settings.'))
  }, [loadConfig, loadSubscriptions])
  useEffect(() => { if (tab === 'history') loadHistory().catch(e => setError(e?.message || 'Could not load notification history.')) }, [tab, loadHistory])
  useEffect(() => {
    if (!qr) return undefined
    let alive = true
    const check = async () => {
      try {
        const state = await api('/api/admin/notifications/whatsapp/status')
        if (!alive) return
        setWaState(state)
        if (state.connected) setQr('')
      } catch { /* transient provider loss is displayed on the next explicit refresh */ }
    }
    const timer = setInterval(check, 5000)
    return () => { alive = false; clearInterval(timer) }
  }, [qr])

  const saveProvider = async provider => {
    const input = { ...forms[provider] }
    if (!input.apiKey?.trim()) delete input.apiKey
    const result = await run('save-' + provider, async () => {
      const data = await api('/api/admin/notifications/provider', { method: 'PUT', body: JSON.stringify({ provider, settings: input }) })
      setNotice(`${provider === 'sms' ? 'SMS Gateway' : 'SendDesk'} settings saved.`)
      await loadConfig()
      return data
    })
    return result
  }
  const testConnection = provider => run('connect-' + provider, async () => {
    const data = await api('/api/admin/notifications/test-connection', { method: 'POST', body: JSON.stringify({ provider }) })
    if (provider === 'sms') setNotice(`SMS Gateway connection test succeeded. Device ${data.result?.deviceOnline ? 'online' : data.result?.deviceOnline === false ? 'offline' : 'status unknown'}.`)
    else { setWaSessions(data.result || []); setNotice('SendDesk API connection test succeeded.') }
    await loadConfig()
    return data
  })
  const sendProviderTest = channel => run('test-' + channel, async () => {
    const content = channel === 'sms' ? 'GymOn test SMS. No account change was made.' : 'GymOn test WhatsApp message. No account change was made.'
    const data = await api('/api/admin/notifications/test-message', { method: 'POST', body: JSON.stringify({ channel, content, event: 'user.registered' }) })
    setNotice(`${channel === 'sms' ? 'SMS' : 'WhatsApp'} test accepted with status: ${data.delivery?.status || 'accepted'}.`)
    await Promise.all([loadConfig(), loadHistory()])
    return data
  })
  const fetchSmsStatus = () => run('sms-status', async () => {
    const data = await api('/api/admin/notifications/sms/status?id=' + encodeURIComponent(smsId))
    setSmsStatus(data)
    setNotice(`SMS provider status: ${data.providerStatus || data.status}.`)
    return data
  })
  const refreshWa = () => run('wa-status', async () => {
    const [status, sessions] = await Promise.all([
      api('/api/admin/notifications/whatsapp/status'), api('/api/admin/notifications/whatsapp/sessions'),
    ])
    setWaState(status); setWaSessions(sessions.sessions || [])
    if (status.connected) setQr('')
    setNotice(`SendDesk session: ${status.status}.`)
  })
  const startWa = () => run('wa-start', async () => {
    const started = await api('/api/admin/notifications/whatsapp/start', { method: 'POST', body: '{}' })
    setWaState({ sessionId: started.sessionId, status: started.status, connected: started.status === 'WORKING' })
    if (started.status !== 'WORKING') {
      const code = await api('/api/admin/notifications/whatsapp/qr')
      setQr(code.qr)
    } else setQr('')
    setNotice(started.status === 'WORKING' ? 'WhatsApp session is connected.' : 'Session started. Scan the QR code with WhatsApp → Linked devices.')
  })
  const getQr = () => run('wa-qr', async () => {
    const data = await api('/api/admin/notifications/whatsapp/qr')
    setQr(data.qr)
    setNotice('Pairing code loaded. Keep this page private; the QR code grants access to the WhatsApp session.')
  })
  const stopWa = () => run('wa-stop', async () => {
    const data = await api('/api/admin/notifications/whatsapp/stop', { method: 'POST', body: '{}' })
    setQr(''); setWaState({ sessionId: data.sessionId, status: data.status, connected: false })
    setNotice('SendDesk session stopped.')
  })
  const loadWallet = () => run('wallet', async () => {
    const data = await api('/api/admin/notifications/whatsapp/wallet')
    setWallet(data)
    setNotice('Wallet balance and pricing refreshed from SendDesk.')
  })
  const createWalletOrder = () => run('wallet-order', async () => {
    const data = await api('/api/admin/notifications/whatsapp/wallet/order', { method: 'POST', body: JSON.stringify({ amount: Number(walletAmount), customerMobile }) })
    setWalletOrder(data)
    setNotice(data.paymentUrl ? 'SendDesk wallet recharge order created. Review the payment details before continuing.' : 'Recharge order created; SendDesk did not return a verified payment URL.')
  })
  const verifyWalletOrder = () => run('wallet-verify', async () => {
    if (!walletOrder?.orderId) throw new Error('Create or enter a wallet order first.')
    const result = await api('/api/admin/notifications/whatsapp/wallet/verify-order', { method: 'POST', body: JSON.stringify({ orderId: walletOrder.orderId }) })
    setWallet(prev => ({ ...prev, balance: result.balance ?? prev?.balance }))
    setNotice(`SendDesk wallet order status: ${result.status}.`)
  })

  const currentContent = selectedTemplate.content || ''
  const updateSelectedTemplate = patch => setTemplates(current => ({
    ...current,
    [selectedEvent]: { ...current[selectedEvent], [selectedChannel]: { ...current[selectedEvent]?.[selectedChannel], ...patch } },
  }))
  const saveTemplate = () => run('save-template', async () => {
    const data = await api('/api/admin/notifications/templates', { method: 'PUT', body: JSON.stringify({ templates }) })
    setTemplates(data.templates)
    setNotice('Notification template saved.')
  })
  const restoreTemplates = () => run('restore-templates', async () => {
    const data = await api('/api/admin/notifications/templates/restore', { method: 'POST', body: '{}' })
    setTemplates(data.templates)
    setNotice('Default GymOn templates restored.')
  })
  const previewTemplate = () => run('preview', async () => {
    const data = await api('/api/admin/notifications/preview', { method: 'POST', body: JSON.stringify({ event: selectedEvent, channel: selectedChannel, content: currentContent, variables: SAMPLE }) })
    setPreview(data.preview)
  })
  const testTemplate = () => run('test-template', async () => {
    const data = await api('/api/admin/notifications/test-message', { method: 'POST', body: JSON.stringify({ channel: selectedChannel, event: selectedEvent, content: preview || currentContent }) })
    setNotice(`Test message status: ${data.delivery?.status || 'accepted'}. Sent only to this provider's saved admin test recipient.`)
    await loadHistory()
  })
  const saveEventRules = () => run('save-events', async () => {
    const data = await api('/api/admin/notifications/events', { method: 'PUT', body: JSON.stringify({ events }) })
    setEvents(data.events)
    setNotice('Event channel settings saved.')
  })

  const savePlanSettings = () => run('save-plans', async () => {
    const plans = (planDraft || []).map(row => ({ ...row }))
    const data = await api('/api/admin/subscriptions/config', { method: 'PUT', body: JSON.stringify({ ...trialDraft, plans }) })
    setSubscriptionData(current => ({ ...current, ...data }))
    setPlanDraft(data.plans.map(row => ({ ...row })))
    setNotice('Trial and plan settings saved. Existing price metadata is preserved; online checkout remains disabled.')
  })
  const grantAccess = () => run('grant', async () => {
    if (!grant.userId) throw new Error('Choose a user first.')
    const data = await api('/api/admin/subscriptions/grant', { method: 'POST', body: JSON.stringify({ userId: grant.userId, planId: grant.planId, days: grant.days ? Number(grant.days) : undefined, reason: grant.reason }) })
    setNotice(`Manual ${data.subscription.planName} access granted to ${adminUsers.find(u => u.id === grant.userId)?.name || grant.userId}. No payment was recorded.`)
    setGrant({ ...grant, reason: '' })
    await loadSubscriptions()
  })

  const filteredHistory = useMemo(() => history, [history])
  const serviceCardStyle = { marginBottom: 14 }
  const keyPlaceholder = p => p?.hasApiKey ? `Saved securely ${p.maskedApiKey || '••••••••'} — enter a new key to rotate it` : 'Enter provider API key'

  return <div className="adm-notifications">
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', margin: '4px 0 14px' }}>
      {[
        ['services', 'Notification Services'], ['templates', 'Templates & Channels'], ['history', 'Delivery History'], ['subscriptions', 'Subscriptions & Trial'],
      ].map(([id, label]) => <button key={id} type="button" className={'chip' + (tab === id ? ' on' : '')} onClick={() => setTab(id)}>{label}</button>)}
      <Button size="sm" icon="reset" onClick={() => { loadConfig().catch(e => setError(e.message)); loadSubscriptions().catch(e => setError(e.message)); if (tab === 'history') loadHistory().catch(e => setError(e.message)) }}>Refresh</Button>
    </div>
    {error && <div className="adm-result bad" role="alert"><b>Action failed</b>{error}</div>}
    {notice && <div className="adm-result ok" role="status"><b>Result</b>{notice}</div>}

    {tab === 'services' && <>
      <div className="card" style={serviceCardStyle}>
        <div className="row between" style={{ gap: 8, flexWrap: 'wrap' }}><h2 style={{ margin: 0 }}>SMS Gateway Official</h2><Status value={config?.providers?.sms?.status} /></div>
        <div className="adm-lead">Server-to-server SMS through the documented Android SIM gateway. API keys stay on this server and are never returned after saving.</div>
        <ProviderFacts provider={config?.providers?.sms} />
        <Toggle checked={forms.sms?.enabled} onChange={value => setForm('sms', 'enabled', value)} label="Enable SMS" />
        <Field label="API key" type="password" value={forms.sms?.apiKey} onChange={value => setForm('sms', 'apiKey', value)} placeholder={keyPlaceholder(config?.providers?.sms)} autoComplete="new-password" />
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <label className="adm-field" style={{ flex: '1 1 160px' }}><span>Default SIM slot</span><select className="adm-select" value={forms.sms?.simSlot ?? 0} onChange={e => setForm('sms', 'simSlot', Number(e.target.value))}><option value={0}>0 · SIM 1</option><option value={1}>1 · SIM 2</option></select></label>
          <label className="adm-field" style={{ flex: '1 1 160px' }}><span>Default priority</span><select className="adm-select" value={forms.sms?.priority || 'NORMAL'} onChange={e => setForm('sms', 'priority', e.target.value)}><option>NORMAL</option><option>HIGH</option><option>LOW</option></select></label>
        </div>
        <Field label="Admin test phone" value={forms.sms?.testPhone} onChange={value => setForm('sms', 'testPhone', value)} placeholder="+919876543210" />
        <div className="adm-actions">
          <Button variant="primary" disabled={!!busy} onClick={() => saveProvider('sms')}>{busy === 'save-sms' ? 'Saving…' : 'Save SMS settings'}</Button>
          <Button disabled={!!busy || !config?.providers?.sms?.hasApiKey} onClick={() => testConnection('sms')}>{busy === 'connect-sms' ? 'Testing…' : 'Test connection / usage'}</Button>
          <Button disabled={!!busy || !config?.providers?.sms?.hasApiKey || !config?.providers?.sms?.testPhone} onClick={() => sendProviderTest('sms')}>{busy === 'test-sms' ? 'Sending…' : 'Send test SMS'}</Button>
        </div>
        {config?.providers?.sms?.usage && <div className="adm-result">
          <b>Gateway device & daily usage</b>
          Device: {config.providers.sms.usage.deviceOnline === true ? 'online' : config.providers.sms.usage.deviceOnline === false ? 'offline' : 'unknown'} · SIM slots active: {config.providers.sms.usage.activeSimSlots ?? 'unknown'} · Sent today: {config.providers.sms.usage.sentToday ?? 'unknown'} / {config.providers.sms.usage.dailyLimit ?? 'unknown'} · Battery: {config.providers.sms.usage.batteryPercent == null ? 'unknown' : `${config.providers.sms.usage.batteryPercent}%`}
        </div>}
        <div className="adm-hint">Delivery lookup: enter the request ID returned by Send SMS. The gateway phone must be powered, connected to mobile service and the internet, with the provider's Android app running, SMS permissions/SIM selection configured, and background battery restrictions disabled. An offline phone cannot send.</div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}><input className="field" style={{ flex: '1 1 180px' }} value={smsId} onChange={e => setSmsId(e.target.value)} placeholder="SMS request ID" /><Button disabled={!smsId || !!busy} onClick={fetchSmsStatus}>Check delivery status</Button></div>
        {smsStatus && <div className="adm-result">Request {smsStatus.requestId}: <b style={{ display: 'inline' }}>{smsStatus.providerStatus || smsStatus.status}</b>{smsStatus.deliveredAt ? ` · delivered ${dateTime(smsStatus.deliveredAt)}` : ''}</div>}
        <div className="adm-hint">API documentation: <a href="https://smsgatewayoffical.online/developers" target="_blank" rel="noreferrer">SMS Gateway Official developer guide</a></div>
      </div>

      <div className="card" style={serviceCardStyle}>
        <div className="row between" style={{ gap: 8, flexWrap: 'wrap' }}><h2 style={{ margin: 0 }}>WhatsApp · SendDesk</h2><Status value={waState?.status || config?.providers?.whatsapp?.status} /></div>
        <div className="adm-lead">All API calls are made by GymOn's backend. SendDesk's detailed endpoint schemas are used for chatId/text and url/filename/caption; the conflicting overview names are not used.</div>
        <ProviderFacts provider={config?.providers?.whatsapp} />
        <Toggle checked={false} onChange={() => {}} disabled label="Live WhatsApp sending disabled — provider approval is unverified" />
        <div className="adm-result bad"><b>Approval and session pairing are on hold</b>SendDesk documentation mentions a Baileys engine; GymOn has not verified official WhatsApp Business Platform approval or compliance. GymOn will not enable outbound WhatsApp messages, test sends or QR pairing. API/session status reads, session stop and SendDesk wallet administration remain available.</div>
        <Field label="API key" type="password" value={forms.whatsapp?.apiKey} onChange={value => setForm('whatsapp', 'apiKey', value)} placeholder={keyPlaceholder(config?.providers?.whatsapp)} autoComplete="new-password" />
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <Field label="Session ID" value={forms.whatsapp?.sessionId} onChange={value => setForm('whatsapp', 'sessionId', value)} placeholder="default" />
          <Field label="Admin test phone" value={forms.whatsapp?.testPhone} onChange={value => setForm('whatsapp', 'testPhone', value)} placeholder="+919876543210" />
        </div>
        <div className="adm-actions">
          <Button variant="primary" disabled={!!busy} onClick={() => saveProvider('whatsapp')}>{busy === 'save-whatsapp' ? 'Saving…' : 'Save WhatsApp settings'}</Button>
          <Button disabled={!!busy || !config?.providers?.whatsapp?.hasApiKey} onClick={() => testConnection('whatsapp')}>{busy === 'connect-whatsapp' ? 'Testing…' : 'Test connection / sessions'}</Button>
          <Button disabled title="SendDesk approval and official-provider status have not been verified." onClick={startWa}>Pair WhatsApp · approval pending</Button>
          <Button disabled title="Pairing is disabled until provider approval is verified." onClick={getQr}>Get QR code · disabled</Button>
          <Button disabled={!!busy || !config?.providers?.whatsapp?.hasApiKey} onClick={refreshWa}>Refresh session status</Button>
          <Button disabled={!!busy || !config?.providers?.whatsapp?.hasApiKey} onClick={stopWa}>Stop session</Button>
          <Button disabled title="Live test sends are blocked until SendDesk approval and WhatsApp Business Platform compliance are verified." onClick={() => sendProviderTest('whatsapp')}>Send test WhatsApp · disabled</Button>
        </div>
        {waState && <div className="adm-result"><b>Session {waState.sessionId || 'default'} · {waState.status}</b>{waState.phone ? `Connected phone: ${waState.phone}` : waState.connected ? 'Session is connected.' : 'Session is not connected yet.'}</div>}
        {waSessions.length > 0 && <div className="adm-hint">Sessions: {waSessions.map(session => `${session.sessionId} (${session.status})`).join(' · ')}</div>}
        {qr && <div className="adm-result" style={{ textAlign: 'center' }}><b>WhatsApp pairing QR</b><p>Open WhatsApp on the gateway phone → Linked devices → Link a device. Do not share this QR.</p><QrCanvas value={qr} size={256} className="senddesk-qr" /></div>}
        <div className="row between" style={{ marginTop: 10, flexWrap: 'wrap', gap: 8 }}><h3 style={{ margin: 0 }}>SendDesk wallet</h3><Button size="sm" disabled={!!busy || !config?.providers?.whatsapp?.hasApiKey} onClick={loadWallet}>Refresh balance & pricing</Button></div>
        {(wallet || config?.providers?.whatsapp?.wallet) && <div className="adm-result"><b>Live wallet balance</b>₹{wallet?.balance?.balance ?? config.providers.whatsapp.wallet?.balance ?? '—'} {wallet?.balance?.lowBalance ? '· low balance' : ''} · {wallet?.pricing?.costPerMessage ?? config.providers.whatsapp.pricing?.costPerMessage ?? '—'} INR/message · minimum recharge ₹{wallet?.pricing?.minimumRecharge ?? config.providers.whatsapp.pricing?.minimumRecharge ?? 100} · low-balance threshold ₹{wallet?.pricing?.lowBalanceThreshold ?? config.providers.whatsapp.pricing?.lowBalanceThreshold ?? 10}</div>}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}><input className="field" type="number" min="100" step="1" value={walletAmount} onChange={e => setWalletAmount(e.target.value)} aria-label="Recharge amount in rupees" /><input className="field" value={customerMobile} onChange={e => setCustomerMobile(e.target.value)} placeholder="Customer mobile (optional)" /><Button disabled={!!busy || !config?.providers?.whatsapp?.hasApiKey || Number(walletAmount) < 100} onClick={createWalletOrder}>Create ₹100+ recharge order</Button></div>
        {walletOrder && <div className="adm-result"><b>Wallet order {walletOrder.orderId}</b>₹{walletOrder.amount} · {walletOrder.mode || 'mode unknown'}{walletOrder.paymentUrl && <div><a href={walletOrder.paymentUrl} target="_blank" rel="noreferrer">Open SendDesk recharge checkout</a></div>}<div className="adm-actions"><Button disabled={!!busy} onClick={verifyWalletOrder}>Verify recharge status</Button></div></div>}
        <div className="adm-hint">The SendDesk wallet order/recharge is separate from GymOn customer subscriptions. Verifying it does not activate a GymOn plan.</div>
        <div className="adm-hint">API documentation: <a href="https://senddesk.toolsnetwork.online/docs" target="_blank" rel="noreferrer">SendDesk developer guide</a></div>
      </div>

      <div className="card" style={serviceCardStyle}>
        <div className="row between" style={{ gap: 8, flexWrap: 'wrap' }}><h2 style={{ margin: 0 }}>Email · IndiaMail</h2><Status value="unavailable" /></div>
        <div className="adm-result bad"><b>Not configured — provider contract not verified</b>The official IndiaMail developer documentation returned HTTP 500 during inspection. Base URL, authentication, send endpoint, body, HTML support, error codes and delivery tracking could not be confirmed. GymOn will not guess SMTP, Gmail OAuth or a REST contract, and will not save or use an IndiaMail API key until the documentation is available.</div>
        <Field label="API key" value="" onChange={() => {}} disabled placeholder="Unavailable until IndiaMail API docs are verified" />
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}><Field label="Sender name" value="GymOn" onChange={() => {}} disabled /><Field label="Sender email" value="" onChange={() => {}} disabled placeholder="Not yet documented" /><Field label="Admin test recipient" value="" onChange={() => {}} disabled placeholder="Not yet documented" /></div>
        <div className="adm-actions"><Button disabled>Save Email settings</Button><Button disabled>Test connection</Button><Button disabled>Send test email</Button></div>
        <div className="adm-hint">Documentation: <a href="https://indiamail.toolsnetwork.online/?i=1#developers" target="_blank" rel="noreferrer">IndiaMail developer page</a></div>
      </div>
    </>}

    {tab === 'templates' && <>
      <div className="card">
        <h2 style={{ margin: '0 0 4px' }}>Event channel rules</h2>
        <div className="adm-lead">An event must be enabled here, the provider must be enabled, and the user must have consented to that transactional channel. Contact OTPs are essential and do not depend on marketing opt-out.</div>
        <div style={{ overflowX: 'auto' }}><table className="adm-notify-table"><thead><tr><th>Event</th>{CHANNELS.map(c => <th key={c}>{CHANNEL_LABELS[c]}</th>)}</tr></thead><tbody>
          {(events ? EVENTS : []).map(([id, label]) => <tr key={id}><th scope="row">{label}</th>{CHANNELS.map(channel => <td key={channel}><input type="checkbox" checked={!!events?.[id]?.[channel]} disabled={!events || channel === 'whatsapp'} title={channel === 'whatsapp' ? 'Disabled pending SendDesk approval and official WhatsApp Business Platform verification.' : undefined} aria-label={`${label} via ${CHANNEL_LABELS[channel]}`} onChange={e => setEvents(current => ({ ...current, [id]: { ...current[id], [channel]: e.target.checked } }))} /></td>)}</tr>)}
        </tbody></table></div>
        <div className="adm-actions"><Button variant="primary" disabled={!events || !!busy} onClick={saveEventRules}>{busy === 'save-events' ? 'Saving…' : 'Save channel rules'}</Button></div>
      </div>
      <div className="card">
        <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}><div><h2 style={{ margin: '0 0 4px' }}>Notification templates</h2><div className="adm-lead">GymOn-branded plain text templates with validated variables. No email HTML support is claimed until IndiaMail documents it.</div></div><Button size="sm" disabled={!!busy} onClick={restoreTemplates}>Restore default templates</Button></div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <label className="adm-field" style={{ flex: '1 1 220px' }}><span>Notification event</span><select className="adm-select" value={selectedEvent} onChange={e => { setSelectedEvent(e.target.value); setPreview('') }}>{EVENTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label className="adm-field" style={{ flex: '1 1 150px' }}><span>Channel</span><select className="adm-select" value={selectedChannel} onChange={e => { setSelectedChannel(e.target.value); setPreview('') }}>{CHANNELS.map(channel => <option key={channel} value={channel}>{CHANNEL_LABELS[channel]}</option>)}</select></label>
        </div>
        <Toggle checked={selectedTemplate.enabled !== false} onChange={value => updateSelectedTemplate({ enabled: value })} label="Template enabled" />
        <label className="adm-field" style={{ marginTop: 10 }}><span>Message content</span><textarea className="field" rows={5} maxLength={selectedChannel === 'sms' ? 1200 : 4000} value={currentContent} onChange={e => updateSelectedTemplate({ content: e.target.value })} /></label>
        <div className="adm-hint">Allowed variables: {VARIABLES.map(v => <code key={v} style={{ marginInlineEnd: 5 }}>{v}</code>)}</div>
        <div className="adm-actions"><Button variant="primary" disabled={!templates || !!busy} onClick={saveTemplate}>Save template</Button><Button disabled={!!busy} onClick={previewTemplate}>Preview</Button><Button disabled={!config?.providers?.[selectedChannel]?.enabled || !!busy} onClick={testTemplate}>Send admin test to saved test recipient</Button></div>
        {preview && <div className="adm-result"><b>Preview</b><pre style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{preview}</pre></div>}
      </div>
    </>}

    {tab === 'history' && <div className="card">
      <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}><div><h2 style={{ margin: '0 0 4px' }}>Unified delivery history</h2><div className="adm-lead">Only explicit SMS Gateway delivery receipts are reported as delivered. SendDesk accepted/pending results stay pending or accepted.</div></div><Button size="sm" icon="reset" disabled={!!busy} onClick={() => loadHistory().catch(e => setError(e.message))}>Refresh</Button></div>
      {historySummary && <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>{Object.entries(historySummary).map(([key, value]) => <span key={key} className="adm-pill">{key}: {value}</span>)}</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <select className="adm-select" style={{ flex: '1 1 120px' }} value={historyFilter.channel} onChange={e => setHistoryFilter(f => ({ ...f, channel: e.target.value }))}><option value="">All channels</option>{CHANNELS.map(c => <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>)}</select>
        <select className="adm-select" style={{ flex: '1 1 120px' }} value={historyFilter.status} onChange={e => setHistoryFilter(f => ({ ...f, status: e.target.value }))}><option value="">All statuses</option>{['pending', 'accepted', 'delivered', 'failed', 'unknown'].map(s => <option key={s}>{s}</option>)}</select>
        <input className="field" style={{ flex: '1 1 120px' }} placeholder="User ID or name" value={historyFilter.user} onChange={e => setHistoryFilter(f => ({ ...f, user: e.target.value }))} />
        <input className="field" type="date" aria-label="From date" value={historyFilter.from} onChange={e => setHistoryFilter(f => ({ ...f, from: e.target.value }))} />
        <input className="field" type="date" aria-label="To date" value={historyFilter.to} onChange={e => setHistoryFilter(f => ({ ...f, to: e.target.value }))} />
        <Button disabled={!!busy} onClick={() => loadHistory(historyFilter).catch(e => setError(e.message))}>Apply filters</Button>
      </div>
      {filteredHistory.length === 0 ? <div className="adm-empty">No notification deliveries match these filters.</div> : <div style={{ overflowX: 'auto', marginTop: 12 }}><table className="adm-notify-table"><thead><tr><th>User</th><th>Event</th><th>Channel</th><th>Recipient</th><th>Provider ID</th><th>Requested</th><th>Status</th><th>Error / retry</th></tr></thead><tbody>
        {filteredHistory.map(row => <tr key={row.id}><td>{row.userName || row.userId || 'Admin test'}</td><td>{row.event}</td><td>{row.channel}</td><td>{row.recipient}</td><td>{row.providerMessageId || '—'}</td><td>{dateTime(row.requestedAt)}</td><td><Status value={row.status} /></td><td>{row.error || `retry ${row.retryCount || 0}`}</td></tr>)}
      </tbody></table></div>}
    </div>}

    {tab === 'subscriptions' && <>
      <div className="card">
        <div className="row between" style={{ gap: 8, flexWrap: 'wrap' }}><div><h2 style={{ margin: '0 0 4px' }}>Free trial and plans</h2><div className="adm-lead">Trial and plans are server-managed. A trial is one per account and requires verified email and mobile. Core workout tracking and login remain usable without a plan.</div></div><Button size="sm" disabled={!planDraft || !!busy} onClick={() => setPlanDraft(rows => [...rows, { id: `custom-${Date.now()}`, name: 'New plan', durationDays: 30, durationMonths: 0, currency: null, priceMinor: null, enabled: false }])}>Add plan</Button></div>
        <div className="adm-result bad"><b>Online GymOn checkout disabled</b>No GymOn payment gateway has been selected or configured. Plan prices below are admin configuration only; no payment is accepted and no subscription is activated by a client-side success screen. SendDesk wallet recharge is unrelated to GymOn plan payments.</div>
        <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}><Toggle checked={trialDraft.trialEnabled} onChange={value => setTrialDraft(v => ({ ...v, trialEnabled: value }))} label="Enable new free trials" /><label className="adm-field" style={{ width: 160 }}><span>Trial duration (days)</span><input className="field" type="number" min="1" max="90" value={trialDraft.trialDays} onChange={e => setTrialDraft(v => ({ ...v, trialDays: Number(e.target.value) }))} /></label></div>
        <div style={{ overflowX: 'auto' }}><table className="adm-notify-table"><thead><tr><th>Plan name</th><th>Plan ID</th><th>Duration</th><th>Price / currency</th><th>Enabled</th><th /></tr></thead><tbody>
          {(planDraft || []).map((plan, index) => <tr key={plan.id}><td><input className="field" maxLength={80} value={plan.name} onChange={e => setPlanDraft(rows => rows.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} /></td><td><input className="field" maxLength={40} value={plan.id} onChange={e => setPlanDraft(rows => rows.map((item, i) => i === index ? { ...item, id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') } : item))} /></td><td><div className="row" style={{ gap: 5 }}><input className="field" type="number" min="1" max="3660" value={plan.durationDays || plan.durationMonths || 1} onChange={e => setPlanDraft(rows => rows.map((item, i) => i === index ? (item.durationMonths ? { ...item, durationMonths: Number(e.target.value), durationDays: 0 } : { ...item, durationDays: Number(e.target.value), durationMonths: 0 }) : item))} /><select className="adm-select" value={plan.durationMonths ? 'months' : 'days'} onChange={e => setPlanDraft(rows => rows.map((item, i) => i === index ? (e.target.value === 'months' ? { ...item, durationDays: 0, durationMonths: 1 } : { ...item, durationDays: 30, durationMonths: 0 }) : item))}><option value="days">days</option><option value="months">months</option></select></div></td><td><span className="dim small">{planPriceLabel(plan)}</span></td><td><input type="checkbox" checked={plan.enabled !== false} onChange={e => setPlanDraft(rows => rows.map((item, i) => i === index ? { ...item, enabled: e.target.checked } : item))} /></td><td><button type="button" className="adm-iconbtn" aria-label={`Remove ${plan.name}`} onClick={() => setPlanDraft(rows => rows.filter((_, i) => i !== index))}>×</button></td></tr>)}
        </tbody></table></div>
        <div className="adm-actions"><Button variant="primary" disabled={!planDraft || !!busy} onClick={savePlanSettings}>Save trial & plan configuration</Button></div>
      </div>
      <div className="card">
        <h2 style={{ margin: '0 0 4px' }}>Admin access grant</h2>
        <div className="adm-lead">Manual access is audited and is not a payment record. Only grant access after your own offline process; automated gateway payment verification is not configured.</div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <select className="adm-select" style={{ flex: '1 1 180px' }} value={grant.userId} onChange={e => setGrant(g => ({ ...g, userId: e.target.value }))}><option value="">Choose user</option>{adminUsers.map(user => <option key={user.id} value={user.id}>{user.name} · {user.id}</option>)}</select>
          <select className="adm-select" style={{ flex: '1 1 150px' }} value={grant.planId} onChange={e => setGrant(g => ({ ...g, planId: e.target.value, days: '' }))}><option value="">Custom duration</option>{(subscriptionData?.plans || []).map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select>
          {!grant.planId && <input className="field" type="number" min="1" max="3660" placeholder="Days" value={grant.days} onChange={e => setGrant(g => ({ ...g, days: e.target.value }))} />}
          <input className="field" placeholder="Reason (audit log)" maxLength={240} value={grant.reason} onChange={e => setGrant(g => ({ ...g, reason: e.target.value }))} />
          <Button variant="primary" disabled={!grant.userId || !!busy} onClick={grantAccess}>Grant manual access</Button>
        </div>
      </div>
      <div className="card">
        <h2 style={{ margin: '0 0 4px' }}>Subscription history</h2>
        {(subscriptionData?.subscriptions || []).length ? <div style={{ overflowX: 'auto' }}><table className="adm-notify-table"><thead><tr><th>User</th><th>Plan</th><th>Type</th><th>Status</th><th>Started</th><th>Expires</th><th>Contact verified</th><th>Audit reason</th></tr></thead><tbody>
          {subscriptionData.subscriptions.map(row => <tr key={row.id}><td>{row.userName} · {row.userId}</td><td>{row.planName}</td><td>{row.kind}</td><td>{row.status}</td><td>{dateTime(row.startedAt)}</td><td>{dateTime(row.expiresAt)}</td><td>{row.contactsVerified ? 'Yes' : 'No'}</td><td>{row.adminReason || '—'}</td></tr>)}
        </tbody></table></div> : <div className="adm-empty">No GymOn subscription or trial history yet.</div>}
        <div className="adm-hint">Payment records: {(subscriptionData?.payments || []).length ? subscriptionData.payments.length : 'none recorded'} · gateway: disabled</div>
      </div>
    </>}
  </div>
}
