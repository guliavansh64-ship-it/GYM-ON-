import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { adminT } from '../lib/admin-i18n.js'
import Icon from '../components/Icon.jsx'
import { Button } from '../components/ui.jsx'

const RANGES = [7, 30, 90]
const dateLabel = value => {
  if (!value) return '—'
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
}
const count = value => Number.isFinite(value) ? new Intl.NumberFormat().format(value) : '—'
const timeLabel = value => value ? new Date(value).toLocaleString() : '—'

function Metric({ label, value, detail }) {
  return <div className="adm-analytics-metric">
    <span>{label}</span>
    <strong>{value}</strong>
    {detail && <small>{detail}</small>}
  </div>
}

function BarChart({ title, series, valueKey, description }) {
  const values = series.map(row => Number(row[valueKey]) || 0)
  const max = Math.max(1, ...values)
  const total = values.reduce((sum, value) => sum + value, 0)
  const midpoint = series[Math.floor((series.length - 1) / 2)]
  const last = series[series.length - 1]
  return <div className="adm-analytics-chart">
    <div className="row between" style={{ gap: 8, alignItems: 'flex-start' }}>
      <div><h3>{title}</h3><div className="adm-analytics-chart-sub">{description}</div></div>
      <span className="adm-pill acc">{adminT('{0} total', count(total))}</span>
    </div>
    {total === 0
      ? <div className="adm-empty">{adminT('No records in this date range.')}</div>
      : <>
        <div className="adm-analytics-bars" role="img" aria-label={`${title}: ${count(total)} total from ${dateLabel(series[0]?.from)} to ${dateLabel(last?.to)}.`}>
          {series.map(row => {
            const value = Number(row[valueKey]) || 0
            const height = value ? Math.max(3, value / max * 100) : 0
            return <div className="adm-analytics-bar-wrap" key={row.from} title={`${dateLabel(row.from)}${row.to !== row.from ? `–${dateLabel(row.to)}` : ''}: ${count(value)}`} aria-hidden="true">
              <span style={{ height: `${height}%` }} />
            </div>
          })}
        </div>
        <div className="adm-analytics-axis"><span>{dateLabel(series[0]?.from)}</span><span>{dateLabel(midpoint?.from)}</span><span>{dateLabel(last?.to)}</span></div>
      </>}
  </div>
}

export default function AdminAnalytics() {
  const [days, setDays] = useState(30)
  const [refresh, setRefresh] = useState(0)
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)

  useEffect(() => {
    let alive = true
    setBusy(true)
    setError('')
    api(`/api/admin/analytics?days=${days}`)
      .then(value => { if (alive) setReport(value) })
      .catch(err => { if (alive) setError(err?.message || adminT('Could not load analytics.')) })
      .finally(() => { if (alive) setBusy(false) })
    return () => { alive = false }
  }, [days, refresh])

  const activeSummary = useMemo(() => {
    if (!report) return []
    return [
      [adminT('Profiles'), count(report.users.totalProfiles), adminT('{0} enabled', count(report.users.enabledProfiles))],
      [adminT('Synced in range'), count(report.users.syncedInRange), adminT('Last known sync, not an online-user count')],
      [adminT('Logged workouts'), count(report.training.loggedWorkouts), adminT('Saved workout history only')],
      [adminT('Profiles training'), count(report.training.trainingProfiles), adminT('Unique profiles with a logged workout')],
      [adminT('Training now'), count(report.operations.liveTrainingSessions), adminT('Live workout heartbeat')],
    ]
  }, [report])

  const series = report?.training?.series || []
  return <div className="adm-analytics">
    <div className="card">
      <div className="row between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div><h2 style={{ margin: '0 0 4px' }}>{adminT('Usage analytics')}</h2>
          <div className="adm-lead" style={{ marginBottom: 0 }}>{adminT('Aggregate counts from saved server records. No names, contact values or individual workout details are included.')}</div></div>
        <Button size="sm" icon="reset" disabled={busy} onClick={() => setRefresh(value => value + 1)}>{busy ? adminT('Loading…') : adminT('Refresh')}</Button>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 14 }} aria-label={adminT('Analytics date range')}>
        {RANGES.map(value => <button key={value} type="button" className={'chip' + (days === value ? ' on' : '')} aria-pressed={days === value} onClick={() => setDays(value)}>{adminT('Last {0} days', value)}</button>)}
      </div>
      {report && <div className="adm-analytics-meta">{adminT('Range {0} to {1}', dateLabel(report.range.from), dateLabel(report.range.to))} · {adminT('Updated {0}', timeLabel(report.generatedAt))}</div>}
      {error && <div className="adm-result bad" role="alert"><b>{report ? adminT('The last refresh failed') : adminT('Could not load analytics')}</b>{error}</div>}
      {!report && busy && <div className="adm-empty" role="status">{adminT('Loading aggregate analytics…')}</div>}
    </div>

    {report && <>
      <div className="adm-analytics-metrics">
        {activeSummary.map(([label, value, detail]) => <Metric key={label} label={label} value={value} detail={detail} />)}
      </div>

      <div className="adm-analytics-charts">
        <BarChart title={adminT('New profiles')} series={report.users.series || []} valueKey="signups" description={report.range.bucket === 'week' ? adminT('Grouped by week') : adminT('Grouped by day')} />
        <BarChart title={adminT('Logged workouts')} series={series} valueKey="loggedWorkouts" description={adminT('Recorded date; not abandoned live sessions')} />
      </div>

      <div className="adm-analytics-grid">
        <div className="card">
          <h2>{adminT('Verified contacts')}</h2>
          <div className="adm-lead">{adminT('Counts only. The admin report never returns an address or phone number.')}</div>
          <div className="adm-analytics-metrics compact">
            <Metric label={adminT('Verified email')} value={count(report.contacts.emailVerified)} />
            <Metric label={adminT('Verified mobile')} value={count(report.contacts.phoneVerified)} />
            <Metric label={adminT('Both verified')} value={count(report.contacts.bothContactsVerified)} />
          </div>
        </div>

        <div className="card">
          <h2>{adminT('Subscriptions')}</h2>
          <div className="adm-lead">{adminT('Current subscription records; manual access is not a purchase.')}</div>
          <div className="adm-analytics-metrics compact">
            <Metric label={adminT('Active')} value={count(report.subscriptions.active)} />
            <Metric label={adminT('Active trials')} value={count(report.subscriptions.activeTrials)} />
            <Metric label={adminT('Manual grants')} value={count(report.subscriptions.activeManualGrants)} />
            <Metric label={adminT('Expiring within 7 days')} value={count(report.subscriptions.expiringWithin7Days)} />
            <Metric label={adminT('Expired records')} value={count(report.subscriptions.expiredRecords)} />
          </div>
        </div>

        <div className="card">
          <h2>{adminT('Payments & revenue')}</h2>
          <div className="adm-result bad"><b>{adminT('Checkout unavailable')}</b>{report.payments.reason}</div>
          {report.payments.recordedPayments > 0 && <div className="adm-hint">{adminT('{0} payment records exist, but revenue remains unavailable without a verified gateway.', count(report.payments.recordedPayments))}</div>}
          <div className="adm-hint">{adminT('Revenue and payment failure analytics are intentionally unavailable until a gateway and server-side verification flow are configured.')}</div>
        </div>

        <div className="card">
          <h2>{adminT('Notification delivery')}</h2>
          <div className="adm-lead">{adminT('Delivery outcomes from the retained notification log for this date range. Queued is the current queue.')}</div>
          <div className="adm-analytics-metrics compact">
            {['delivered', 'accepted', 'pending', 'failed', 'unknown', 'queued'].map(key => <Metric key={key} label={adminT(key)} value={count(report.notifications?.[key] || 0)} />)}
          </div>
          <div className="adm-hint">{adminT('{0} delivery rows in range; retention is capped at {1}.', count(report.notifications?.retainedRows || 0), count(report.notifications?.historyLimit || 0))}</div>
        </div>

        <div className="card">
          <h2>{adminT('Operational status')}</h2>
          <div className="adm-analytics-status">
            <div><span>{adminT('Data directory writable')}</span><b className={'adm-pill ' + (report.operations.storageWritable ? 'ok' : report.operations.storageWritable === false ? 'bad' : 'warn')}>{report.operations.storageWritable === true ? adminT('Yes') : report.operations.storageWritable === false ? adminT('No') : adminT('Unknown')}</b></div>
            <div><span>{adminT('Audit logging')}</span><b className={'adm-pill ' + (report.operations.auditLoggingEnabled ? 'ok' : 'warn')}>{report.operations.auditLoggingEnabled ? adminT('Enabled') : adminT('Disabled')}</b></div>
            <div><span>{adminT('Workout detail view')}</span><b className="adm-pill">{report.operations.adminDataViewEnabled ? adminT('Enabled') : adminT('Counts only')}</b></div>
            <div><span>{adminT('Server backups managed by GymOn')}</span><b className="adm-pill warn">{report.operations.serverBackupManaged ? adminT('Enabled') : adminT('Not available')}</b></div>
          </div>
          <div className="adm-hint">{adminT('This application does not create or restore server backups. Back up the deployment DATA_DIR using your host’s documented backup process before destructive maintenance.')}</div>
        </div>
      </div>

      <div className="card adm-analytics-boundaries">
        <h2><Icon name="shield" /> {adminT('Admin capability status')}</h2>
        <div className="adm-lead">{adminT('Unavailable controls are stated plainly; this view does not simulate actions or fill missing integrations with sample data.')}</div>
        <ul>
          <li><b>{adminT('Announcements & campaigns')}:</b> {adminT('Not implemented. Current notification support is transactional templates and delivery history.')}</li>
          <li><b>{adminT('Exercise catalogue editing')}:</b> {adminT('No server-side catalogue editor exists. The built-in catalogue is static and its exercise IDs must remain stable.')}</li>
          <li><b>{adminT('Granular admin roles')}:</b> {adminT('The portal uses one standalone admin credential; per-staff role and permission management is not available.')}</li>
          <li><b>{adminT('Email verification')}:</b> {adminT('Unavailable until the IndiaMail API contract is verified.')}</li>
          <li><b>{adminT('WhatsApp outbound sending')}:</b> {adminT('Disabled pending SendDesk approval and official WhatsApp Business Platform compliance verification.')}</li>
        </ul>
      </div>

      <div className="adm-analytics-footnote">
        <Icon name="info" />
        <span>{adminT('This is an aggregate report, not a user-level export. Workout dates come from saved records; missing dates are excluded. No revenue is inferred from manual subscriptions or provider wallet balances.')}</span>
      </div>
    </>}
  </div>
}
