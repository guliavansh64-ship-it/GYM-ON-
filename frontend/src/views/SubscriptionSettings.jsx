import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api.js'
import { Button, Section } from '../components/ui.jsx'
import { t } from '../lib/i18n.js'

const day = 86400000
const formatDate = value => value ? new Date(value).toLocaleString() : '—'
const money = (minor, currency) => {
  if (minor == null || !currency) return t('Price and currency not configured')
  try {
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency })
    return format.format(minor / (10 ** format.resolvedOptions().maximumFractionDigits))
  } catch { return t('Price and currency not configured') }
}

export default function SubscriptionSettings() {
  const nav = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now())
  const load = useCallback(async () => setData(await api('/api/subscription')), [])
  useEffect(() => { load().catch(e => setError(e.message || 'Could not load subscription status.')) }, [load])
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer) }, [])

  const activateTrial = async () => {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api('/api/subscription/trial', { method: 'POST', body: '{}' })
      setData(result)
      setNotice(t('Your free trial is active until {0}.', formatDate(result.subscription?.expiresAt)))
    } catch (e) { setError(e.message || t('Could not start the free trial.')) }
    finally { setBusy(false) }
  }

  if (!data) return <Section><div className="dim small">{t('Loading…')}</div></Section>
  const current = data.current
  const remaining = current ? Math.max(0, current.expiresAt - now) : 0
  const remainingDays = Math.ceil(remaining / day)
  const trialAlreadyUsed = (data.history || []).some(row => row.kind === 'trial')
  const contactReady = data.contactVerified?.email && data.contactVerified?.phone
  return <>
    {error && <div className="card" role="alert" style={{ borderColor: 'var(--red)', color: 'var(--red)', marginBottom: 12 }}>{error}</div>}
    {notice && <div className="card" role="status" style={{ borderColor: 'var(--green)', marginBottom: 12 }}>{notice}</div>}
    <Section title={t('GymOn subscription')} footer={t('GymOn workout tracking and login remain free to use. Subscription records do not gate the existing workout app.') }>
      {current ? <div className="card" style={{ margin: '8px 0' }}>
        <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}><h2 style={{ margin: 0 }}>{current.planName}</h2><span className="adm-pill ok">{current.status}</span></div>
        <div className="adm-lead">{current.kind === 'trial' ? t('Free trial') : current.kind === 'manual' ? t('Admin-granted access') : t('Subscription')} · {remainingDays} {t('days remaining')}</div>
        <div>{t('Started')}: {formatDate(current.startedAt)}</div><div>{t('Expires')}: {formatDate(current.expiresAt)}</div>
      </div> : <div className="adm-empty">{t('No active trial or subscription.')}</div>}

      <div className="card" style={{ margin: '10px 0' }}>
        <h3 style={{ margin: '0 0 4px' }}>{t('{0}-day eligible free trial', data.config?.trialDays || 7)}</h3>
        <div className="adm-lead">{data.config?.trialEnabled ? t('The administrator currently allows a {0}-day trial.', data.config.trialDays) : t('Free trials are currently disabled by the administrator.')}</div>
        {data.trialEligible
          ? <Button variant="primary" disabled={busy} onClick={activateTrial}>{busy ? t('Starting…') : t('Start free trial')}</Button>
          : trialAlreadyUsed
            ? <div className="dim small">{t('This account has already used its free trial.')}</div>
            : !data.config?.trialEnabled
              ? <div className="dim small">{t('Ask the GymOn administrator about trial availability.')}</div>
              : !contactReady
                ? <div><div className="dim small" style={{ marginBottom: 8 }}>{t('Verify both your email and mobile before starting a trial.')}</div><Button onClick={() => nav('/settings/contacts')}>{t('Verify contacts')}</Button></div>
                : current ? <div className="dim small">{t('An active subscription already exists.')}</div>
                  : <div className="dim small">{t('The trial is not currently available for this account.')}</div>}
      </div>

      <div className="card" style={{ margin: '10px 0' }}>
        <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}><h3 style={{ margin: 0 }}>{t('Plans')}</h3><span className="adm-pill warn">{t('Online checkout unavailable')}</span></div>
        <div className="adm-lead">{t('Plan prices are configured by the administrator. GymOn has no selected payment gateway, so checkout and paid activation are disabled. A payment-page success message cannot activate a plan.')}</div>
        {(data.plans || []).map(plan => <div key={plan.id} className="row between" style={{ gap: 10, padding: '9px 2px', borderBottom: '1px solid var(--sep)' }}>
          <div><div style={{ fontWeight: 600 }}>{plan.name}</div><div className="dim small">{plan.durationDays ? `${plan.durationDays} ${t('days')}` : `${plan.durationMonths} ${t('months')}`}</div></div>
          <div style={{ textAlign: 'right' }}><div>{money(plan.priceMinor, plan.currency)}</div><Button size="sm" disabled title={t('Checkout is disabled until a payment gateway is configured.')}>{t('Buy')}</Button></div>
        </div>)}
        {!(data.plans || []).length && <div className="adm-empty">{t('No plans are currently enabled.')}</div>}
      </div>
    </Section>

    <Section title={t('Subscription history')}>
      {(data.history || []).length ? (data.history || []).map(row => <div key={row.id} className="row between" style={{ gap: 8, padding: '10px 2px', borderBottom: '1px solid var(--sep)' }}>
        <div><div style={{ fontWeight: 600 }}>{row.planName}</div><div className="dim small">{row.kind} · {row.status} · {formatDate(row.startedAt)}</div></div>
        <div className="small" style={{ textAlign: 'right' }}>{t('Expires')} {formatDate(row.expiresAt)}</div>
      </div>) : <div className="adm-empty">{t('There is no subscription history yet.')}</div>}
    </Section>
  </>
}
