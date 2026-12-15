// JFit Cloud only: what the account's plan allows, in a sheet and as a row in Settings. Buying a
// plan happens on the billing site; the store apps do not link to it (their payment rules).
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { usePlan } from '../store/usePlan.js'
import { t } from '../lib/i18n.js'
import { dateLocale } from '../lib/i18n-core.js'
import { MOBILE } from '../lib/mobile.js'
import { Row, Button } from './ui.jsx'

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
    {!MOBILE && plan.billingUrl && <Button variant="primary" onClick={() => window.open(plan.billingUrl, '_blank', 'noopener')}>{t('See plans')}</Button>}
  </>
}

export const openPlan = () => useUI.getState().openSheet(() => <PlanSheet />)

export function PlanRow() {
  const cloud = useStore(s => !!s.config?.cloud)
  const plan = usePlan(s => s.plan)
  if (!cloud || !plan) return null
  return <Row icon="personCircle" iconTint="var(--grey)" title={t('Your plan')} subtitle={planLine(plan)} onClick={openPlan} />
}
