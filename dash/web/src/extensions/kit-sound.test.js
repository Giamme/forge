// The kit's sound.js: the elements that a page's sounds play in, one after the other, each loaded at a press, and the app's
// own page playing them for a page that nobody can press anything in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppPlayers, Players } from '../../../internal/extensions/kit/sound.js'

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

describe('what the app’s own page plays', () => {
  let bridge, tell, players
  const player = (src = 'blob:1') => Object.assign(players.take(), { src, onended: vi.fn() })

  beforeEach(() => {
    vi.stubGlobal('fetch', async (address) => new Response(address))
    const listeners = []
    tell = (event) => listeners.forEach((listener) => listener(event))
    let count = 0
    bridge = { on: (_name, listener) => listeners.push(listener), sound: { play: vi.fn(async () => ({ id: `s${++count}`, seconds: 1 })), stop: vi.fn(async () => ({})) } }
    players = new AppPlayers(bridge)
  })

  it('begins, and is over', async () => {
    const [one, two] = [player('blob:one'), player('blob:two')]
    await one.play()
    await two.play()
    expect(bridge.sound.play.mock.calls.map(([{ data }]) => new TextDecoder().decode(data))).toEqual(['blob:one', 'blob:two'])
    tell({ id: 's1' })
    tell({ id: 'another page’s' })
    expect([one.onended, two.onended].map((ended) => ended.mock.calls.length)).toEqual([1, 0])
    players.give(one)
    expect(bridge.sound.stop).not.toHaveBeenCalled()
  })

  it('is refused as a browser refuses an element', async () => {
    bridge.sound.play.mockResolvedValue({ refused: true })
    await expect(player().play()).rejects.toMatchObject({ name: 'NotAllowedError' })
  })

  it('is stopped while it plays, and before it began', async () => {
    const one = player()
    await one.play()
    const { onended } = one
    players.give(one)
    expect(bridge.sound.stop.mock.calls).toEqual([[{ id: 's1' }]])
    tell({ id: 's1' })
    expect(onended).not.toHaveBeenCalled()

    const early = player()
    const begins = early.play()
    players.give(early)
    await expect(begins).rejects.toMatchObject({ name: 'AbortError' })
    expect(bridge.sound.play).toHaveBeenCalledTimes(1)

    let answer
    bridge.sound.play.mockReturnValue(new Promise((done) => (answer = done)))
    const late = player()
    const soon = late.play()
    await vi.waitFor(() => expect(bridge.sound.play).toHaveBeenCalledTimes(2))
    players.give(late)
    answer({ id: 's9', seconds: 1 })
    await expect(soon).rejects.toMatchObject({ name: 'AbortError' })
    expect(bridge.sound.stop.mock.calls.at(-1)).toEqual([{ id: 's9' }])
  })
})
