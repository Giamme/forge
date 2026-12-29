import { describe, expect, it } from 'vitest'
import type { PieceState } from '@/lib/piece-states'
import { faceOf, roomFor } from './mark-room'
import type { Shown } from './use-pieces'

const mark = (state: PieceState, icon?: string): Shown => ({ piece: { id: 'x', icon } as unknown as Shown['piece'], state })

describe('the marks of a row', () => {
  const pull = mark({ lamp: 'green', text: '#30' }, 'git-pull-request')
  const checks = mark({ lamp: 'red', text: 'checks failed' }, 'workflow')
  const seen = mark({ text: 'seen' }, 'puzzle')

  it('have their words where the row has room for them beside its title, the shortest first', () => {
    // Bare they take 21 + 21 + 25 px and two gaps, beside the title's 185.
    const [checksAt, pullAt, seenAt] = roomFor([checks, pull, seen], 185)
    expect(pullAt).toBe(Math.ceil(260 + 4 + 3 * 6.6))
    expect(seenAt).toBe(Math.ceil(260 + 4 + 3 * 6.6 + 4 + 4 * 6.6))
    expect(checksAt).toBe(Math.ceil(260 + 4 + 3 * 6.6 + 4 + 4 * 6.6 + 4 + 13 * 6.6))
  })

  it('need no room for words they do not have, and one alone needs only its own', () => {
    expect(roomFor([mark({ lamp: 'green' })], 185)).toEqual([0])
    expect(roomFor([pull], 185)).toEqual([Math.ceil(185 + 21 + 4 + 3 * 6.6)])
  })

  it('keep words that have no lamp and no icon to stand for them, whatever the room', () => {
    const words = mark({ text: 'draft' })
    expect(faceOf(words)).toBe(0)
    const [wordsAt, pullAt] = roomFor([words, pull], 100)
    expect(wordsAt).toBe(0)
    expect(pullAt).toBe(Math.ceil(100 + 4 + 14 + 5 * 6.6 + 21 + 4 + 3 * 6.6))
  })

  it('are 200 px wide at most, however long their words', () => {
    expect(roomFor([mark({ lamp: 'green', text: 'x'.repeat(200) })], 100)).toEqual([300])
  })
})
