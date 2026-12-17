// The signed-in account's plan on JFit Cloud. Empty everywhere else. Not persisted: the server
// is asked again.
import { useEffect } from 'react'
import { create } from 'zustand'
import { useStore } from './useStore.js'
import { api } from '../lib/api.js'

export const usePlan = create(() => ({ plan: null, dismissed: false }))

/** A 402 anywhere (lib/api.js) says the plan may have changed. */
export const PLAN_EVENT = 'jfit:plan'

export async function refreshPlan() {
  const { config, user } = useStore.getState()
  if (!config?.cloud || !user) { usePlan.setState({ plan: null }); return }
  let plan
  try { plan = await api('/api/billing') } catch { return }   // offline: keep what was last said
  if (useStore.getState().user?.id !== user.id) return
  const was = usePlan.getState().plan
  usePlan.setState({ plan })
  // Paid up again: what waited on this device goes to the server now.
  if (was && !was.canWrite && plan.canWrite) useStore.getState().pushState?.()
}

/** Keeps the plan current: at sign-in, when the app comes back, and after a refusal. */
export function usePlanWatch() {
  const cloud = useStore(s => !!s.config?.cloud)
  const uid = useStore(s => s.user?.id || null)
  const plan = usePlan(s => s.plan)
  useEffect(() => {
    refreshPlan()
    if (!cloud || !uid) return
    // Back from Stripe's checkout: its word can reach the server a few seconds after the person.
    const later = /[?&]billing=success/.test(window.location.search) ? [3000, 10000].map(ms => setTimeout(refreshPlan, ms)) : []
    const again = () => { if (document.visibilityState !== 'hidden') refreshPlan() }
    window.addEventListener(PLAN_EVENT, again)
    document.addEventListener('visibilitychange', again)
    return () => { later.forEach(clearTimeout); window.removeEventListener(PLAN_EVENT, again); document.removeEventListener('visibilitychange', again) }
  }, [cloud, uid])
  return cloud && uid ? plan : null
}
