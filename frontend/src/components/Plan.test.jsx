// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* JFit Cloud's plan on screen: the top line says when the account is view-only or the trial is
   about to end, the sheet says the rest, and a self-hosted server never asks or says anything. */
const mocks = vi.hoisted(() => ({ store: {}, sheets: [], api: null }))
vi.mock('../store/useStore.js', () => {
  const snap = () => mocks.store
  const useStore = selector => selector ? selector(snap()) : snap()
  useStore.getState = snap
  return { useStore }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ openSheet: render => { mocks.sheets.push(render) } })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('../lib/api.js', () => ({ api: (...a) => mocks.api(...a) }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false }))
vi.mock('./ServerSync.jsx', () => ({
  connectionView: sync => sync.status === 'error' ? { tone: 'bad', icon: 'warning', action: 'retry', banner: 'Server error' } : { tone: 'ok', icon: 'cloud', banner: null },
  actionLabel: () => null, syncNowWithToast: vi.fn(), pairAgain: vi.fn(), connectServer: vi.fn(), signInAgain: vi.fn(), useOnline: () => true,
}))

const { default: SyncBanner } = await import('./SyncBanner.jsx')
const { PlanSheet, PlanRow } = await import('./Plan.jsx')
const { usePlan, PLAN_EVENT } = await import('../store/usePlan.js')

const soon = () => new Date(Date.now() + 2.5 * 86400000).toISOString()
const mounted = []
async function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  await act(async () => root.render(<MemoryRouter>{el}</MemoryRouter>))
  return host
}

beforeEach(() => {
  mocks.sheets.length = 0
  usePlan.setState({ plan: null, dismissed: false })
  mocks.store = { config: { cloud: true }, user: { id: 'u1' }, sync: { status: 'ok' }, S: {}, isGuest: () => false, needsMobileOnboarding: false, update: vi.fn(), pushState: vi.fn() }
  mocks.api = vi.fn(async () => ({ canWrite: true, reason: 'active', plan: 'plus', billingUrl: 'https://example.com/plans' }))
})
afterEach(() => { act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) }) })

describe('plan on screen', () => {
  it('says nothing on a self-hosted server, and asks nothing', async () => {
    mocks.store.config = {}
    const page = await mount(<SyncBanner />)
    expect(page.textContent).toBe('')
    expect(mocks.api).not.toHaveBeenCalled()
  })

  it('says view-only, even with the connection line switched off, and opens the plan', async () => {
    mocks.store.S = { connStatus: false }
    mocks.store.sync = { status: 'error', lastError: { status: 402 } }
    mocks.api = vi.fn(async () => ({ canWrite: false, reason: 'view-only', billingUrl: 'https://example.com/plans' }))
    const page = await mount(<SyncBanner />)
    expect(page.textContent).toContain('View only: your plan has ended.')
    expect(page.textContent).not.toContain('Server error')
    await act(async () => page.querySelector('button.conn').click())
    const sheet = await mount(mocks.sheets[0](() => {}))
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    await act(async () => [...sheet.querySelectorAll('button')].find(b => b.textContent === 'See plans').click())
    expect(open).toHaveBeenCalledWith('https://example.com/plans', '_blank', 'noopener')
    open.mockRestore()
  })

  it('mentions a trial about to end, once', async () => {
    mocks.api = vi.fn(async () => ({ canWrite: true, reason: 'trialing', plan: 'plus', trialEndsAt: soon() }))
    const page = await mount(<SyncBanner />)
    expect(page.textContent).toContain('Days left in your trial: 3')
    await act(async () => page.querySelector('.conn-x').click())
    expect(page.textContent).toBe('')
  })

  it('asks again after a refusal and sends what waited once it is paid', async () => {
    let answer = { canWrite: false, reason: 'view-only' }
    mocks.api = vi.fn(async () => answer)
    const page = await mount(<SyncBanner />)
    answer = { canWrite: true, reason: 'active', plan: 'plus' }
    await act(async () => { window.dispatchEvent(new Event(PLAN_EVENT)) })
    expect(page.textContent).toBe('')
    expect(mocks.store.pushState).toHaveBeenCalled()
  })

  it('offers the plans on sale and sends the choice to Stripe', async () => {
    const prices = { plus: { month: { amount: 900, currency: 'usd' } }, pro: { month: { amount: 3900, currency: 'usd' } } }
    usePlan.setState({ plan: { canWrite: true, reason: 'trialing', plan: 'plus', trialEndsAt: soon(), checkout: true, subscribed: false, proTrial: true, prices } })
    mocks.api = vi.fn(async () => ({ url: 'https://checkout.example/s' }))
    const assign = vi.fn()
    vi.spyOn(window.location, 'assign').mockImplementation(assign)
    const sheet = await mount(<PlanSheet />)
    expect(sheet.textContent).toContain('Subscribe to jFit Plus')
    expect(sheet.textContent).toContain('Try jFit Pro free for 30 days')
    await act(async () => [...sheet.querySelectorAll('button')].find(b => b.textContent.includes('jFit Pro free')).click())
    expect(mocks.api).toHaveBeenCalledWith('/api/billing/checkout', { method: 'POST', body: JSON.stringify({ plan: 'pro', interval: 'month' }) })
    expect(assign).toHaveBeenCalledWith('https://checkout.example/s')
  })

  it('offers the portal to someone who already subscribes', async () => {
    usePlan.setState({ plan: { canWrite: true, reason: 'active', plan: 'plus', checkout: true, subscribed: true } })
    const sheet = await mount(<PlanSheet />)
    expect(sheet.textContent).toContain('Manage subscription')
    expect(sheet.textContent).not.toContain('Subscribe to')
  })

  it('shows the plan and a trainer’s clients', async () => {
    usePlan.setState({ plan: { canWrite: true, reason: 'active', plan: 'pro', clients: { active: 3, limit: 30 } } })
    const sheet = await mount(<><PlanSheet /><PlanRow /></>)
    expect(sheet.textContent).toContain('jFit Pro')
    expect(sheet.textContent).toContain('Clients: 3 of 30')
    expect(sheet.textContent).toContain('Your plan')
  })
})
