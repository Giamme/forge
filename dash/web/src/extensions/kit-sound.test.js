// The kit's sound.js: the elements that a page's sounds play in, one after the other, each loaded at a press.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Players } from '../../../internal/extensions/kit/sound.js'

const element = () => ({ load: vi.fn(), pause: vi.fn(), removeAttribute: vi.fn(), onended: () => {} })
const setUp = (most) => {
  const page = new EventTarget()
  const made = []
  const audio = () => {
    made.push(element())
    return made.at(-1)
  }
  return { made, page, players: new Players({ most, audio, page }), press: (name = 'click') => page.dispatchEvent(new Event(name)) }
}
const loads = (made) => made.map(({ load }) => load.mock.calls.length)

afterEach(() => vi.unstubAllGlobals())

describe('the elements that play', () => {
  it('are there before the first press, and are loaded at it, once', () => {
    const { made, press } = setUp(3)
    expect(loads(made)).toEqual([0, 0, 0])
    press()
    press('keydown')
    expect(loads(made)).toEqual([1, 1, 1])
  })

  it('wait for a press that counts', () => {
    const { made, press } = setUp(1)
    vi.stubGlobal('navigator', { userActivation: { isActive: false } })
    press('keydown') // Escape
    expect(loads(made)).toEqual([0])
    vi.stubGlobal('navigator', { userActivation: { isActive: true } })
    press('keydown')
    expect(loads(made)).toEqual([1])
  })

  it('play one sound after the other', () => {
    const { made, players, press } = setUp(2)
    const [one, two] = [players.take(), players.take()]
    expect(one).not.toBe(two)
    press()
    expect(loads(made)).toEqual([0, 0]) // what plays is let alone
    players.give(one)
    expect(one.onended).toBeNull()
    expect([one.pause, one.removeAttribute].map((did) => did.mock.calls)).toEqual([[[]], [['src']]])
    press()
    expect(loads(made)).toEqual([0, 1])
    expect(players.take()).toBe(one)
    // More at once than was thought of: another is made.
    expect([players.take(), made.length]).toEqual([made[2], 3])
  })
})
