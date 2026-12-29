import { describe, expect, it } from 'vitest'
import type { Finding, FindingsSummary } from '@/lib/forge'
import { finalReview } from '@/test/runs'
import { letThrough, reachOf } from './reach'

const facts = (reach: string | null): Pick<Finding, 'facts'> => ({ facts: { reach, origin: 'new', evidence: 'ran' } })

describe('what a finding takes to happen', () => {
  it('has words where that is not ordinary use', () => {
    expect(reachOf(facts('hostile'))?.word).toBe('somebody outside can cause it')
    expect(reachOf(facts('unusual'))?.word).toBe('hardly ever happens')
    for (const reach of ['main', 'realistic', 'something new', null]) expect(reachOf(facts(reach))).toBeUndefined()
    expect(reachOf({ facts: null })).toBeUndefined()
    expect(reachOf({})).toBeUndefined()
  })
})

describe('why a review passed though it confirmed something bad', () => {
  const found = (over: Partial<FindingsSummary>): FindingsSummary => {
    const { P0 = 0, P1 = 0, P2 = 0, P3 = 0 } = over
    return { P0, P1, P2, P3, unlabelled: 0, plausible: 0, decision: 0, confirmed: P0 + P1 + P2 + P3, worst: null, ...over }
  }
  const why = (over: Partial<FindingsSummary>, threshold: string | null = 'P2') => letThrough(finalReview({ verdict: 'ACCEPTED', threshold, findings: found(over) }))
  const end = 'something that hardly ever happens, so the review passes all the same.'

  it('is that it hardly ever happens, said of those that would hold the run back', () => {
    expect(why({ P1: 1 })).toBe(`The P1 takes ${end}`)
    expect(why({ P2: 3, P3: 1 })).toBe(`The P2s take ${end}`)
    expect(why({ P1: 1, P2: 2, P3: 1 })).toBe(`The P1 and the P2s take ${end}`)
  })

  it('is nothing where what it confirmed is not that bad, or where forge does not say what is', () => {
    expect(why({ P3: 2 })).toBeNull()
    expect(why({ P2: 1 }, 'P1')).toBeNull()
    expect(why({ plausible: 1 })).toBeNull()
    expect(why({ P1: 1 }, null)).toBeNull()
    expect(letThrough(finalReview({ findings: null }))).toBeNull()
    expect(letThrough(null)).toBeNull()
  })
})
