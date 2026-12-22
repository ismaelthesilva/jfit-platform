// JFit Cloud only: what the account's plan allows, in a sheet and as a row in Settings. A plan is
// bought and managed on Stripe's pages; the store apps do not link to them (their payment rules).
import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { usePlan } from '../store/usePlan.js'
import { t } from '../lib/i18n.js'
import { dateLocale } from '../lib/i18n-core.js'
import { MOBILE } from '../lib/mobile.js'
import { api } from '../lib/api.js'
import { money, TRIAL_DAYS } from '../lib/plan.js'
import { Row, Button, Segmented } from './ui.jsx'

const day = iso => new Date(iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' })

export function planLine(plan) {
  if (!plan.canWrite) return t('View only')
  switch (plan.reason) {
    case 'trialing': return t('Trial until {0}', day(plan.trialEndsAt))
    case 'covered': return t('Free with your trainer')
    case 'past_due': return t('Payment due')
    case 'canceled': return t('Paid until {0}', day(plan.periodEndsAt))
    case 'admin': return t('Operator account')
  }
  return plan.plan === 'pro' ? 'jFit Pro' : 'jFit Plus'
}

const NAMES = { plus: 'jFit Plus', pro: 'jFit Pro' }

/** Sends the browser to Stripe's checkout or portal. */
async function toStripe(path, body) {
  try {
    const { url } = await api(path, { method: 'POST', body: JSON.stringify(body || {}) })
    window.location.assign(url)
  } catch (e) {
    useUI.getState().toast(e?.code === 'already-subscribed'
      ? t('You already have a subscription. Change it under Manage subscription.')
      : t('Could not open the payment page. Try again.'))
  }
}

function Buy({ plan }) {
  const [interval, setPeriod] = useState('month')
  const [busy, setBusy] = useState(false)
  const go = (path, body) => async () => { setBusy(true); await toStripe(path, body); setBusy(false) }
  if (plan.subscribed) return <Button variant="primary" disabled={busy} onClick={go('/api/billing/portal')}>{t('Manage subscription')}</Button>
  const label = key => key === 'pro' && plan.proTrial ? t('Try {0} free for {1} days', NAMES[key], TRIAL_DAYS) : t('Subscribe to {0}', NAMES[key])
  const price = p => t(interval === 'month' ? '{0} per month' : '{0} per year', money(p, dateLocale()))
  return <>
    <Segmented className="mb" value={interval} onChange={setPeriod} options={[{ value: 'month', label: t('Monthly') }, { value: 'year', label: t('Yearly') }]} />
    {Object.keys(NAMES).filter(key => plan.prices?.[key]?.[interval]).map(key =>
      <Button key={key} variant="primary" disabled={busy} style={{ marginTop: 8 }} onClick={go('/api/billing/checkout', { plan: key, interval })}>
        {label(key)} · {price(plan.prices[key][interval])}
      </Button>)}
    <div className="muted small" style={{ marginTop: 8, lineHeight: 1.5 }}>{t('A card is needed. jFit Pro adds training other people.')}</div>
  </>
}

export function PlanSheet() {
  const plan = usePlan(s => s.plan)
  if (!plan) return null
  return <>
    <h3>{t('Your plan')}</h3>
    <div style={{ fontWeight: 600, marginBottom: 8 }}>{planLine(plan)}</div>
    {!plan.canWrite && <div className="muted small" style={{ marginBottom: 8, lineHeight: 1.5 }}>
      {t('Your trial or plan has ended. You can still see and export everything, and nothing is deleted. Choose a plan to make changes again.')}
    </div>}
    {plan.clients && <div className="muted small" style={{ marginBottom: 8 }}>{t('Clients: {0} of {1}', plan.clients.active, plan.clients.limit)}</div>}
    {!MOBILE && plan.checkout && plan.reason !== 'admin' && <Buy plan={plan} />}
    {!MOBILE && !plan.checkout && plan.billingUrl && <Button variant="primary" onClick={() => window.open(plan.billingUrl, '_blank', 'noopener')}>{t('See plans')}</Button>}
  </>
}

export const openPlan = () => useUI.getState().openSheet(() => <PlanSheet />)

export function PlanRow() {
  const cloud = useStore(s => !!s.config?.cloud)
  const plan = usePlan(s => s.plan)
  if (!cloud || !plan) return null
  return <Row icon="personCircle" iconTint="var(--grey)" title={t('Your plan')} subtitle={planLine(plan)} onClick={openPlan} />
}

/** The Home chip of a phone with no account: says where a plan would come from, sells nothing. */
export const localPlanSheet = () => useUI.getState().openSheet(close => <>
  <h3>{t('Your plan')}</h3>
  <div className="muted" style={{ marginBottom: 12, lineHeight: 1.5 }}>{t('jFit on this phone is free. If your jFit account has Plus or Pro, connect it in Settings and your plan shows here.')}</div>
  <Button variant="primary" onClick={() => { close(); window.location.hash = '#/settings/account' }}>{t('Settings')}</Button>
</>)
