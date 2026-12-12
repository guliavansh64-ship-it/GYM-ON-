import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { Button, Section } from '../components/ui.jsx'
import { t } from '../lib/i18n.js'

const dateTime = value => value ? new Date(value).toLocaleString() : ''

export default function ContactsSettings() {
  const [data, setData] = useState(null)
  const [phone, setPhone] = useState('')
  const [phoneCode, setPhoneCode] = useState('')
  const [prefs, setPrefs] = useState({ transactional: { sms: false, whatsapp: false, email: false }, marketing: false })
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    const answer = await api('/api/account/contacts')
    setData(answer)
    setPhone(answer.contacts?.phone?.pendingNumber || answer.contacts?.phone?.number || '')
    setPrefs(answer.preferences || { transactional: { sms: false, whatsapp: false, email: false }, marketing: false })
  }, [])
  useEffect(() => { load().catch(e => setError(e.message || 'Could not load contact settings.')) }, [load])

  const act = async (name, fn) => {
    setBusy(name); setError(''); setNotice('')
    try { await fn() }
    catch (e) { setError(e?.message || 'Request failed.') }
    finally { setBusy('') }
  }
  const startPhone = () => act('phone-start', async () => {
    setPhoneCode('')
    const result = await api('/api/account/contacts/phone/start', { method: 'POST', body: JSON.stringify({ phone }) })
    setNotice(`Verification SMS accepted (${result.status || 'accepted'}). It may be pending delivery.`)
    await load()
  })
  const verifyPhone = () => act('phone-verify', async () => {
    const result = await api('/api/account/contacts/phone/verify', { method: 'POST', body: JSON.stringify({ code: phoneCode }) })
    setData(result); setPhone(result.contacts?.phone?.number || '')
    setPhoneCode('')
    setNotice('Mobile verified.')
  })
  const savePreferences = () => act('prefs', async () => {
    const result = await api('/api/account/notification-preferences', { method: 'PUT', body: JSON.stringify(prefs) })
    setPrefs(result.preferences)
    setData(current => ({ ...current, ...result }))
    setNotice('Notification preferences saved.')
  })
  const setTransactional = (channel, value) => setPrefs(current => ({ ...current, transactional: { ...current.transactional, [channel]: value } }))

  if (!data) return <Section><div className="dim small">{t('Loading…')}</div></Section>
  const emailContact = data.contacts?.email || {}
  const phoneContact = data.contacts?.phone || {}
  const available = data.deliveryAvailability || {}
  return <>
    {error && <div className="card" role="alert" style={{ borderColor: 'var(--red)', color: 'var(--red)', marginBottom: 12 }}>{error}</div>}
    {notice && <div className="card" role="status" style={{ borderColor: 'var(--green)', marginBottom: 12 }}>{notice}</div>}
    <Section title={t('Verified contacts')} footer={t('The email and mobile you use for subscription-related actions are stored separately from sign-in aliases. A sign-in email is never treated as proof of ownership.') }>
      <div style={{ padding: '12px 4px', borderBottom: '1px solid var(--sep)' }}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>{t('Email address')}</div>
        <div className="dim small" style={{ marginBottom: 8 }}>{emailContact.verifiedAt ? t('Verified {0}', dateTime(emailContact.verifiedAt)) : t('Not verified')}</div>
        {emailContact.verifiedAt
          ? <div className="field" aria-label={t('Verified email address')}>{emailContact.address}</div>
          : <div className="sect-f" style={{ marginTop: 6 }}>
            {t('Email verification is not available yet. IndiaMail’s official API documentation could not be verified, so GymOn will not send email through an undocumented endpoint or SMTP fallback.')}
          </div>}
        <div style={{ marginTop: 8 }}><Button disabled>{t('Email verification unavailable')}</Button></div>
      </div>
      <div style={{ padding: '12px 4px' }}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>{t('Mobile number')}</div>
        {phoneContact.verifiedAt && phone.trim() === phoneContact.number
          ? <div className="dim small" style={{ marginBottom: 8 }}>{t('Verified {0}', dateTime(phoneContact.verifiedAt))}</div>
          : <div className="dim small" style={{ marginBottom: 8 }}>{phoneContact.verifiedAt ? t('The replacement number must be verified before it takes effect.') : t('Not verified')}</div>}
        <input className="field" type="tel" inputMode="tel" maxLength={32} autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+919876543210" />
        {(!phoneContact.verifiedAt || phone.trim() !== phoneContact.number) && <div style={{ marginTop: 8 }}><Button variant="primary" disabled={!available.sms || !!busy || !phone.trim()} onClick={startPhone}>{busy === 'phone-start' ? t('Sending…') : phoneContact.pending ? t('Resend mobile code') : t('Send mobile verification code')}</Button></div>}
        {phoneContact.pending && <div style={{ display: 'flex', gap: 8, alignItems: 'end', marginTop: 10, flexWrap: 'wrap' }}>
          <label className="lrow-m" style={{ flex: '1 1 150px' }}><span className="lrow-t">{t('6-digit code')}</span><input className="field" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={phoneCode} onChange={e => setPhoneCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /></label>
          <Button disabled={!!busy || phoneCode.length !== 6} onClick={verifyPhone}>{busy === 'phone-verify' ? t('Checking…') : t('Verify mobile')}</Button>
        </div>}
        {!available.sms && (!phoneContact.verifiedAt || phone.trim() !== phoneContact.number) && <div className="sect-f" style={{ marginTop: 6 }}>{t('Mobile verification requires the administrator to configure SMS Gateway Official, enable the mobile verification event, and turn on its SMS template.')}</div>}
        {phoneContact.verifiedAt && <div className="dim small" style={{ marginTop: 6 }}>{t('Current verified number')}: {phoneContact.number}</div>}
      </div>
    </Section>

    <Section title={t('Transactional notification preferences')} footer={t('Only administrator-enabled events and channels are sent. SMS/WhatsApp/email preferences are separate from marketing consent. Essential verification messages are not disabled by marketing opt-out.') }>
      {['sms', 'whatsapp', 'email'].map(channel => <label key={channel} className="lrow" style={{ cursor: 'pointer' }}>
        <span className="lrow-i"><span aria-hidden="true">{channel === 'sms' ? '✉' : channel === 'whatsapp' ? '◉' : '＠'}</span></span>
        <span className="lrow-m"><span className="lrow-t">{t(channel === 'sms' ? 'SMS notices' : channel === 'whatsapp' ? 'WhatsApp notices' : 'Email notices')}</span><span className="lrow-s">{t('Optional transactional service updates; verified contact required.')}</span></span>
        <input type="checkbox" checked={prefs.transactional?.[channel] === true} onChange={e => setTransactional(channel, e.target.checked)} aria-label={t('Allow {0} notices', channel)} />
      </label>)}
      <label className="lrow" style={{ cursor: 'pointer' }}>
        <span className="lrow-i"><span aria-hidden="true">◎</span></span>
        <span className="lrow-m"><span className="lrow-t">{t('Promotional messages')}</span><span className="lrow-s">{t('GymOn does not send promotional campaigns through this system yet. Opting out does not affect account or security messages.')}</span></span>
        <input type="checkbox" checked={prefs.marketing === true} onChange={e => setPrefs(current => ({ ...current, marketing: e.target.checked }))} aria-label={t('Allow promotional messages')} />
      </label>
      <div style={{ padding: '10px 4px' }}><Button variant="primary" disabled={!!busy} onClick={savePreferences}>{busy === 'prefs' ? t('Saving…') : t('Save notification preferences')}</Button></div>
    </Section>
  </>
}
