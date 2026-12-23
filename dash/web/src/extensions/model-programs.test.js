// The programs that a graphics card has for Model's pictures: they stay for the next picture, and not for ever. The card is
// a stand-in that takes and lets go of them as three.js does.
import { afterEach, expect, it, vi } from 'vitest'
import { Programs } from '../../../extensions/model/view/programs.js'

afterEach(() => vi.useRealTimers())

// card has take(key), as a material does before its first picture, and free(key), as it does when it goes. made is what was
// made on it, one word for each.
function card() {
  const info = { programs: [] }
  const made = []
  const gone = []
  const free = (one) => {
    if (--one.usedTimes) return
    info.programs.splice(info.programs.indexOf(one), 1)
    one.destroy()
  }
  const take = (key) => {
    const there = info.programs.find((one) => one.key === key)
    if (there) there.usedTimes++
    else {
      made.push(key)
      info.programs.push({ key, usedTimes: 1, destroy: () => gone.push(key) })
    }
    return () => free(info.programs.find((one) => one.key === key))
  }
  // picture draws a model of materials that need these, and lets go of it.
  const picture = (programs, keys, most) => {
    const held = keys.map(take)
    programs.keep(most)
    for (const one of held) one()
  }
  return { info, made, gone, take, picture }
}

it('has a small picture use what was made for the one before it', () => {
  const { info, made, gone, picture } = card()
  const programs = new Programs(info)
  picture(programs, ['ground', 'solid'])
  picture(programs, ['ground', 'solid', 'glass'])
  picture(programs, ['ground', 'solid'])
  expect(made).toEqual(['ground', 'solid', 'glass'])
  expect([programs.made, gone]).toEqual([3, []])
  expect(info.programs.map((one) => one.usedTimes)).toEqual([1, 1, 1])
})

it('lets go of what was not needed for longest once there are many, and never of what a model still needs', () => {
  const { info, made, gone, take, picture } = card()
  const programs = new Programs(info)
  const model = ['ground', 'solid'].map(take) // the open one
  for (let i = 0; i < 6; i++) picture(programs, ['ground', `light ${i}`], 4)
  expect(gone).toEqual(['light 0', 'light 1', 'light 2', 'light 3'])
  expect(info.programs.map(({ key }) => key).sort()).toEqual(['ground', 'light 4', 'light 5', 'solid'])
  // What is needed again meanwhile stays, and another goes.
  picture(programs, ['light 4'], 4)
  picture(programs, ['light 6'], 4)
  expect(gone.at(-1)).toBe('light 5')
  expect(programs.made).toBe(made.length)
  for (const free of model) free()
  picture(programs, ['light 7', 'light 8', 'light 9'], 4)
  expect(info.programs).toHaveLength(4)
})

it('waits for what the browser makes beside the page, and not for ever', async () => {
  vi.useFakeTimers()
  const { info } = card()
  const programs = new Programs(info)
  await programs.ready() // there is nothing to wait for
  let made = false
  info.programs.push({ isReady: () => true }, { isReady: () => made })
  const waited = vi.fn()
  const waiting = programs.ready().then(waited)
  await vi.advanceTimersByTimeAsync(300)
  expect(waited).not.toHaveBeenCalled()
  made = true
  await vi.advanceTimersByTimeAsync(20)
  expect(waited).toHaveBeenCalledOnce()
  made = false
  const lost = programs.ready().then(waited)
  await vi.advanceTimersByTimeAsync(5000)
  expect(waited).toHaveBeenCalledTimes(2)
  await Promise.all([waiting, lost])
})

it('begins anew when the card was taken away and is back', () => {
  const { info, gone, picture } = card()
  const programs = new Programs(info)
  picture(programs, ['ground', 'solid'])
  info.programs = [] // three.js makes another list then
  picture(programs, ['ground', 'solid'])
  expect([programs.made, programs.kept.size, gone]).toEqual([4, 2, []])
})
