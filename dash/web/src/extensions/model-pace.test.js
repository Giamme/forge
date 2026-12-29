// How many pictures Model's view asks a graphics card for at once: as many as it draws in about a frame, so that a hand never
// waits for a heap of them. The card is a stand-in that is done with each of them after so many milliseconds.
import { expect, it } from 'vitest'
import { Pace } from '../../../extensions/model/view/pace.js'

const FRAME = 1000 / 60

// card draws each picture for so many ms, and says of each heap whether it is done. kept is how many heaps it still knows.
function card(each) {
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    SYNC_STATUS: 2,
    SIGNALED: 3,
    now: 0,
    kept: 0,
    asked: 0,
    each,
    fenceSync: () => (gl.kept++, { done: gl.now + gl.asked * gl.each }),
    flush() {},
    getSyncParameter: ({ done }) => (gl.now >= done ? gl.SIGNALED : 0),
    deleteSync: () => gl.kept--,
  }
  return gl
}

// heaps are how many it is asked for each time, while the page comes round once a frame.
function heaps(gl, pace, frames) {
  const all = []
  for (let i = 0; i < frames; i++, gl.now += FRAME) {
    if (!pace.ready(gl.now)) continue
    gl.asked = pace.many
    all.push(pace.many)
    pace.ask(pace.many, gl.now)
  }
  return all
}

it('asks a quick card for ever more, and a slow one for no more than it draws while a hand does not notice', () => {
  const quick = card(0.2)
  expect(heaps(quick, new Pace(quick), 8)).toEqual([4, 8, 16, 32, 64, 64, 64, 64])
  const middling = card(3)
  const often = heaps(middling, new Pace(middling), 60)
  expect(Math.max(...often) * 3).toBeLessThanOrEqual(2 * FRAME)
  expect(Math.min(...often.slice(2)) * 3).toBeGreaterThan(FRAME / 2)
  const slow = card(45)
  const pace = new Pace(slow)
  expect(heaps(slow, pace, 60).slice(0, 4)).toEqual([4, 2, 1, 1])
  expect(pace.each).toBeGreaterThan(25)
  expect(pace.each).toBeLessThanOrEqual(45)
  pace.begin()
  expect(pace.each).toBe(0) // another model may be a light one
  // It is quicker again once whatever else the card had to do is over.
  slow.each = 0.2
  expect(heaps(slow, pace, 12).at(-1)).toBe(64)
})

it('learns nothing from a time in which nobody asked whether it is done, and leaves nothing behind', () => {
  const gl = card(2)
  const pace = new Pace(gl)
  pace.ask(4, gl.now)
  gl.now += 900 // the pointer went over the picture meanwhile
  expect([pace.ready(gl.now), pace.many, pace.each]).toEqual([true, 4, 0])
  pace.ask(4, gl.now)
  pace.begin() // the model was turned, and another picture gets finer
  expect([pace.ready(gl.now), pace.many, gl.kept]).toEqual([true, 4, 0])
})

it('goes on when a card gives no answer, and when it was taken away', () => {
  const gl = card(Infinity)
  const pace = new Pace(gl)
  gl.asked = 4
  pace.ask(4, gl.now)
  const waited = []
  for (; !pace.ready(gl.now); gl.now += FRAME) waited.push(gl.now)
  expect([Math.round(waited.at(-1) / 100), pace.many]).toEqual([20, 2])
  gl.fenceSync = () => null
  pace.ask(2, gl.now)
  expect(pace.ready(gl.now)).toBe(true)
})
