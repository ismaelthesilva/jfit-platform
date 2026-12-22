import { describe, it, expect } from 'vitest'
import { jackieContent, VIDEO_SRC } from './jackie-content.js'

describe('the Meet Jackie copy', () => {
  it('speaks Portuguese to both Portuguese languages and English to the rest', () => {
    expect(jackieContent('pt')).toBe(jackieContent('pt-BR'))
    expect(jackieContent('de')).toBe(jackieContent('en'))
    expect(jackieContent('pt')).not.toBe(jackieContent('en'))
  })
  it('has the same parts in both, without em dashes', () => {
    const en = jackieContent('en'), pt = jackieContent('pt')
    expect(Object.keys(pt)).toEqual(Object.keys(en))
    for (const k of ['story', 'reviews', 'facts', 'credentials']) expect(pt[k]).toHaveLength(en[k].length)
    expect(JSON.stringify([en, pt])).not.toContain('\u2014')
  })
  it('asks the video host not to track', () => expect(VIDEO_SRC).toContain('doNotTrack=true'))
})
