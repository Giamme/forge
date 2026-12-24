// Speak's player: lines one after the other, as their sounds come.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Speaker } from '../../../extensions/speak/view/speaker.js'

// A sound of so many pieces of one second each, each with two words.
const piece = (n) => ({ samples: new Int16Array(24), from: n, seconds: 1, marks: [{ at: n * 10, end: n * 10 + 4, from: 0.1, to: 0.4 }, { at: n * 10 + 5, end: n * 10 + 9, from: 0.5, to: 0.9 }] })
const sound = (n, done = true) => ({ pieces: Array.from({ length: n }, (_, i) => piece(i)), done, wrong: null })

function start(sounds) {
  const played = []
  const all = { ...sounds }
  const speaker = new Speaker(
    { of: ({ text }) => all[text] ?? null },
    {
      tell: vi.fn(),
      fail: vi.fn(),
      players: {
        take: () => {
          const element = { currentTime: 0, playbackRate: 1, play: vi.fn(async () => void (element.runs = true)), pause: vi.fn(() => void (element.runs = false)) }
          played.push(element)
          return element
        },
        give: vi.fn((element) => element.pause()),
      },
    },
  )
  // over ends the piece that plays.
  const over = async () => {
    speaker.playing.element.onended()
    await vi.advanceTimersByTimeAsync(0)
  }
  return { speaker, all, played, over }
}
const line = (id, pause = 0.5) => ({ id, voice: 'm3', text: id, pause })
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:1'), revokeObjectURL: vi.fn() })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the player', () => {
  it('plays each piece of a line, then the next line after the pause', async () => {
    const { speaker, played, over } = start({ a: sound(2), b: sound(1) })
    speaker.play([line('a', 2), line('b')])
    await tick()
    expect(speaker).toMatchObject({ state: 'plays', place: { id: 'a', at: 0 } })
    speaker.playing.element.currentTime = 0.6
    expect([speaker.word, speaker.place]).toEqual([expect.objectContaining({ at: 5 }), { id: 'a', at: 0.6 }])
    await over()
    expect(speaker.place).toEqual({ id: 'a', at: 1 })
    await over()
    expect(speaker).toMatchObject({ state: 'plays', place: { id: 'a', at: 2 }, word: null })
    await tick(1900)
    expect(speaker.place.id).toBe('a')
    await tick(200)
    expect(speaker.place).toEqual({ id: 'b', at: 0 })
    await over()
    expect(speaker).toMatchObject({ state: 'still', now: null, place: null })
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(3)
    expect(speaker.players.give.mock.calls).toEqual(played.map((element) => [element])) // for the next sound
  })

  it('waits for what is not there yet, and says which lines it wants', async () => {
    const { speaker, all, over } = start({})
    speaker.play([line('a'), line('b'), line('c'), line('d'), line('e')], { id: 'b' })
    await tick()
    expect(speaker.state).toBe('waits')
    expect(speaker.ahead().map(({ id }) => id)).toEqual(['b', 'c', 'd', 'e'])
    all.b = sound(1, false)
    speaker.came()
    await tick()
    expect(speaker.state).toBe('plays')
    await over()
    expect(speaker.state).toBe('waits')
    all.b.pieces.push(piece(1))
    speaker.came()
    await tick()
    expect(speaker).toMatchObject({ state: 'plays', place: { id: 'b', at: 1 } })
    all.b.done = true
    await over()
    expect(speaker.now.over).toBe(true)
  })

  it('begins anywhere in a line, and only plays as far as it was asked to', async () => {
    const { speaker, over } = start({ a: sound(3), b: sound(1) })
    speaker.play([line('a'), line('b')], { id: 'a', at: 1.25, until: 'a' })
    await tick()
    expect(speaker.place).toEqual({ id: 'a', at: 1.25 })
    await over()
    await over()
    expect(speaker.state).toBe('still')
  })

  it('tells a sound where to begin once the browser knows it', async () => {
    const { speaker, played } = start({ a: sound(2) })
    const { take } = speaker.players
    speaker.players.take = () => Object.assign(take(), { readyState: 0 })
    speaker.play([line('a')], { at: 1.4 })
    await tick()
    const [element] = played
    expect(element).toMatchObject({ currentTime: 0, runs: true })
    expect([speaker.place.at, speaker.word.at]).toEqual([expect.closeTo(1.4), 10]) // it shows there from the start
    Object.assign(element, { readyState: 1 }).onloadedmetadata()
    expect([element.currentTime, speaker.place.at]).toEqual([expect.closeTo(0.4), expect.closeTo(1.4)])
    // The next sound that plays in the same element begins where that one does.
    speaker.players.take = () => Object.assign(element, { readyState: 0, currentTime: 0 })
    speaker.play([line('a')])
    await tick()
    expect(element.onloadedmetadata).toBeNull()
    expect(speaker.place).toEqual({ id: 'a', at: 0 })
  })

  it('goes on with what comes next when it was paused in the last moment of a sound', async () => {
    const { speaker, played } = start({ a: sound(2) })
    speaker.play([line('a')])
    await tick()
    Object.assign(played[0], { currentTime: 0.97, duration: 1 })
    speaker.pause()
    speaker.resume()
    await tick()
    expect(played[0].play).toHaveBeenCalledTimes(1)
    expect(speaker).toMatchObject({ state: 'plays', place: { id: 'a', at: 1 }, playing: { element: played[1] } })
    Object.assign(played[1], { currentTime: 0.5, duration: 1 })
    speaker.pause()
    speaker.resume()
    expect(played[1].play).toHaveBeenCalledTimes(2)
  })

  it('is paused and goes on, in a line and between two', async () => {
    const { speaker, over } = start({ a: sound(1), b: sound(1) })
    speaker.play([line('a'), line('b')])
    await tick()
    speaker.pause()
    expect([speaker.state, speaker.playing.element.runs]).toEqual(['paused', false])
    speaker.resume()
    expect([speaker.state, speaker.playing.element.play]).toEqual(['plays', expect.any(Function)])
    await over()
    speaker.pause()
    await tick(5000)
    expect(speaker).toMatchObject({ state: 'paused', place: { id: 'a' } })
    speaker.resume()
    await tick()
    expect(speaker).toMatchObject({ state: 'plays', place: { id: 'b' } })
  })

  it('goes on with the lines as they are by then', async () => {
    const { speaker, over } = start({ a: sound(1), b: sound(1), c: sound(1) })
    let lines = [line('a'), line('b')]
    speaker.play(() => lines)
    await tick()
    lines = [line('a'), line('c')]
    await over()
    await tick(500)
    expect(speaker.place.id).toBe('c')
    lines = []
    await over()
    expect(speaker.state).toBe('still')
  })

  it('plays faster for the listener without another pitch', async () => {
    const { speaker, over } = start({ a: sound(2) })
    speaker.speed(1.5)
    speaker.play([line('a')])
    await tick()
    expect(speaker.playing.element).toMatchObject({ playbackRate: 1.5, preservesPitch: true })
    speaker.speed(2)
    expect(speaker.playing.element.playbackRate).toBe(2)
    await over()
    expect(speaker.playing.element.playbackRate).toBe(2)
  })

  it('says why nothing is heard', async () => {
    const { speaker, all } = start({ a: { ...sound(0), wrong: 'no room' }, b: sound(1) })
    speaker.play([line('a')])
    await tick()
    expect(speaker.state).toBe('still')
    expect(speaker.fail.mock.calls[0][0].message).toBe('no room')
    all.a = sound(1)
    speaker.players.take = () => ({ currentTime: 0, pause() {}, play: async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }) } })
    speaker.play([line('a')])
    await tick()
    expect(speaker.state).toBe('paused')
    expect(speaker.fail.mock.calls[1][0].message).toContain('clicked in this page')
  })
})
