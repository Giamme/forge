// The first page of Model, where what moves plays its movements under the pointer or the keyboard: when it begins and
// ends, that it is as the model is now, and that it leaves a machine time for the page.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Pictures } from '../../../extensions/model/view/pictures.js'
import { Plays } from '../../../extensions/model/view/plays.js'
import { sceneOf } from './model-kit.js'

// A buoy leans to one side in a second, and then hops, which is done once.
const lean = { length: 1, tracks: { Buoy: { rotation: [[0, [0, 0, 0], 'linear'], [1, [0, 0, 40]]] } } }
const hop = { length: 0.5, play: 'once', tracks: { Buoy: { position: [[0, [0, 0, 0], 'linear'], [0.5, [0, 1, 0]]] } } }
const buoy = (clips = { lean, hop }) => sceneOf([{ name: 'Buoy', shape: 'box' }], { clips })

let page = null
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ putImageData() {} }))
})
afterEach(() => {
  page?.plays.look({ pointed: null, focused: null })
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// opened is a page with cards, of which `scenes` says what each shows. Each picture takes the painter so many ms, and
// drew says how far the buoy leaned in it and how high it was.
function opened(scenes, { soft = false, takes = 1, tools = true } = {}) {
  document.body.innerHTML = `<div id="wall">${Object.keys(scenes).map((name) => `<button data-name="${name}"><i></i><b>${name}</b></button>`).join('')}<p></p></div>`
  const drew = []
  const worlds = new Set()
  const painter = {
    soft,
    patch() {},
    prepared: async () => {},
    many: 0,
    shoot(world, _eye, size) {
      worlds.add(world)
      vi.setSystemTime(Date.now() + takes)
      const [x, y, , , , , , , , , , , , up] = world.matrixOf('Buoy')
      drew.push({ at: Date.now(), lean: Math.round((Math.atan2(y, x) * 180) / Math.PI) + 0, up: Math.round(up * 10) / 10, ...size })
      painter.many = Math.min(size.samples, 10)
      return {}
    },
  }
  const keys = Object.fromEntries(Object.keys(scenes).map((name) => [name, `${name} 1`]))
  const read = vi.fn(async (name) => scenes[name])
  const plays = new Plays(document.getElementById('wall'), {
    find(el) {
      const card = el?.closest('button')
      return card && { at: card.querySelector('i'), key: keys[card.dataset.name], read: () => read(card.dataset.name) }
    },
    tools: () => (tools ? { painter, bytes: null, join: null, load: null } : null),
  })
  const card = (name) => document.querySelector(`[data-name="${name}"]`)
  const hand = (type, el, more = {}) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: type !== 'pointerleave' }), { pointerType: 'mouse', ...more }))
  return { plays, painter, drew, worlds, keys, read, card, over: (name, more) => hand('pointerover', name ? card(name).querySelector('b') : document.querySelector('p'), more), leave: () => hand('pointerleave', document.getElementById('wall')), shows: () => [...document.querySelectorAll('.plays:not([data-gone])')].map((one) => one.closest('button').dataset.name), after: (ms) => vi.advanceTimersByTimeAsync(ms) }
}

it('plays where the pointer rests, one movement after the other, and is gone when the pointer is', async () => {
  page = opened({ buoy: buoy() })
  page.over('buoy')
  await page.after(140)
  expect(page.read).not.toHaveBeenCalled()
  await page.after(500)
  expect(page.shows()).toEqual(['buoy'])
  expect(page.drew[0]).toMatchObject({ lean: 0, up: 0, width: 480, height: 330 })
  const [first] = page.drew
  await page.after(3000)
  const moments = page.drew.map(({ at, lean, up }) => [Math.round((at - first.at) / 100) / 10, lean, up])
  const when = (time) => moments.find(([at]) => at >= time).slice(1)
  expect([when(0.5)[0], when(0.9)[0]]).toEqual([expect.closeTo(20, -1), expect.closeTo(36, -1)])
  expect([when(1.3), when(1.8), when(2.2)]).toEqual([[0, expect.closeTo(0.6, 0)], [0, 1], [0, 1]]) // it hops, and is seen up there
  expect(when(2.9)[0]).toBeGreaterThan(5) // and leans again
  const clear = vi.spyOn(Pictures.prototype, 'clear')
  page.leave()
  const count = page.drew.length
  expect([page.shows(), clear.mock.calls.length]).toEqual([[], 1]) // and so are the pictures on its materials
  await page.after(400)
  expect([page.drew.length, document.querySelectorAll('.plays').length]).toEqual([count, 0])
})

it('does not begin for a pointer that only passes, nor for a finger, and goes along to another card', async () => {
  page = opened({ buoy: buoy(), boat: buoy() })
  page.over('buoy')
  await page.after(100)
  page.over('boat')
  await page.after(400)
  expect([page.read.mock.calls.flat(), page.shows()]).toEqual([['boat'], ['boat']])
  page.over('buoy')
  await page.after(400)
  expect(page.shows()).toEqual(['buoy'])
  page.over(null)
  page.over('boat', { pointerType: 'touch' })
  await page.after(400)
  expect(page.shows()).toEqual([])
})

it('plays where the keyboard is, and not where a hand pressed', async () => {
  page = opened({ buoy: buoy(), boat: buoy() })
  const seen = vi.spyOn(Element.prototype, 'matches').mockReturnValue(true)
  page.card('buoy').focus()
  await page.after(400)
  expect(page.shows()).toEqual(['buoy'])
  page.over('boat') // the pointer goes first
  await page.after(400)
  expect(page.shows()).toEqual(['boat'])
  page.leave()
  await page.after(400)
  expect(page.shows()).toEqual(['buoy'])
  seen.mockReturnValue(false)
  page.card('boat').focus()
  await page.after(400)
  expect(page.shows()).toEqual([])
})

it('begins anew when the model was changed, and ends when its card is gone or the pointer has rested long', async () => {
  const scenes = { buoy: buoy() }
  page = opened(scenes)
  page.over('buoy')
  await page.after(400)
  scenes.buoy = buoy({ hop })
  page.keys.buoy = 'buoy 2'
  await page.after(700)
  expect([page.read.mock.calls.length, page.worlds.size, page.shows()]).toEqual([2, 2, ['buoy']])
  expect(page.drew.at(-1)).toMatchObject({ lean: 0 })
  await page.after(20_000)
  expect(page.shows()).toEqual([])
  page.over('buoy') // still on it
  await page.after(400)
  expect(page.shows()).toEqual([])
  page.leave()
  page.over('buoy')
  await page.after(400)
  expect(page.shows()).toEqual(['buoy'])
  page.card('buoy').remove()
  const count = page.drew.length
  await page.after(400)
  expect(page.drew.length).toBe(count)
})

it('settles how soft the light is, and a slow machine keeps most of its time for the page', async () => {
  page = opened({ buoy: buoy() })
  page.over('buoy')
  await page.after(1200)
  expect(page.drew.slice(0, 6).every((one) => one.samples === 24 && one.within === 9)).toBe(true)
  expect(page.drew.slice(6).every((one) => one.samples === 7 && one.within === Infinity)).toBe(true)
  page.leave()
  page = opened({ buoy: buoy() }, { soft: true, takes: 60 })
  page.over('buoy')
  await page.after(3000)
  expect(page.drew.every((one) => one.samples === 1)).toBe(true)
  expect(page.drew.length).toBeGreaterThan(5)
  expect(page.drew.length).toBeLessThan(3000 / 170)
})

it('stays still for who wants no movement, where nothing can be drawn, and where nothing moves', async () => {
  page = opened({ buoy: buoy() }, { tools: false })
  page.over('buoy')
  await page.after(400)
  expect(page.read).not.toHaveBeenCalled()
  page = opened({ buoy: buoy({}) })
  page.over('buoy')
  await page.after(400)
  expect(page.drew).toEqual([])
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  page = opened({ buoy: buoy() })
  page.over('buoy')
  await page.after(400)
  expect(page.read).not.toHaveBeenCalled()
})
