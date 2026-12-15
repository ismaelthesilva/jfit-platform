import { describe, expect, it } from 'vitest'
import { planNotice, daysLeft } from './plan.js'

const NOW = Date.parse('2027-03-01T12:00:00Z')
const at = days => new Date(NOW + days * 86400000).toISOString()

describe('planNotice', () => {
  it('says nothing without a plan, or while there is time', () => {
    expect(planNotice(null, NOW)).toBeNull()
    expect(planNotice({ canWrite: true, reason: 'active' }, NOW)).toBeNull()
    expect(planNotice({ canWrite: true, reason: 'trialing', trialEndsAt: at(8) }, NOW)).toBeNull()
  })

  it('speaks up in the last week of a trial and once the account is view-only', () => {
    expect(planNotice({ canWrite: true, reason: 'trialing', trialEndsAt: at(6.5) }, NOW)).toEqual({ kind: 'ending', days: 7 })
    expect(planNotice({ canWrite: false, reason: 'view-only' }, NOW)).toEqual({ kind: 'ended' })
    expect(planNotice({ canWrite: true, reason: 'covered', trialEndsAt: at(1) }, NOW)).toBeNull()
  })

  it('never counts below zero', () => expect(daysLeft(at(-3), NOW)).toBe(0))
})
