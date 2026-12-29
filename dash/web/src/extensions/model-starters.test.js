// The small pictures of Model's wall that are kept: what a new model can begin as is drawn once for all projects, for the
// ground of each theme and each version of Model, and the page is never held up by it. And how a picture is written.
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { poseAt } from '../../../extensions/model/anim/clip.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { STARTERS } from '../../../extensions/model/starter/list.js'
import { asImage } from '../../../extensions/model/view/album.js'
import { Starters } from '../../../extensions/model/view/starters.js'
import { project, serve } from './model-kit.js'

const DARK = '#0b0d0c'
const LIGHT = '#f5f7f4'
const ALL = STARTERS.map((one) => one.id)

let lab
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'requestIdleCallback'] })
  lab = project()
  serve(lab)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// opened is a page of Model on its wall. drew() is how many pictures were drawn since it was asked last, and shown() which
// starters have one.
function opened({ version = '1.0.0', back = DARK, picture } = {}) {
  const studio = { bridge: lab.bridge, place: 'wall', stage: { painter: { colours: { back } } } }
  let made = 0
  const draw = vi.fn()
  const starters = new Starters(studio, {
    version,
    picture: picture ?? (async (scene) => ({ src: `data:${scene.objects[0].name} on ${studio.stage.painter.colours.back} by ${version}, ${++made}`, count: 1 })),
    draw,
  })
  let told = 0
  const drew = () => [made - told, (told = made)][0]
  return { studio, starters, draw, drew, shown: () => starters.list.filter((one) => one.src).map((one) => one.id) }
}
const later = (ms = 5000) => vi.advanceTimersByTimeAsync(ms)

it('draws each once, and shows it at once from then on, in every project', async () => {
  const first = opened()
  const begun = first.starters.begin()
  await vi.advanceTimersByTimeAsync(0)
  expect(first.drew()).toBe(0) // the page comes first
  await later()
  await begun
  expect([first.drew(), first.shown()]).toEqual([ALL.length, ALL])
  const again = opened()
  await again.starters.begin()
  expect([again.drew(), again.shown()]).toEqual([0, ALL])
  expect(again.starters.list.map((one) => one.src)).toEqual(first.starters.list.map((one) => one.src))
  expect((await lab.bridge.store.get({ key: 'starters', scope: 'project' })).value).toBeUndefined()
})

it('keeps one for each theme, and draws them anew with another version', async () => {
  const page = opened()
  page.starters.begin()
  await later()
  page.drew()
  const { colours } = page.studio.stage.painter
  colours.back = LIGHT
  page.starters.begin()
  await later()
  expect([page.drew(), page.shown()]).toEqual([ALL.length, ALL])
  expect(page.starters.list[0].src).toContain(LIGHT)
  colours.back = DARK
  await page.starters.begin()
  expect([page.drew(), page.shown()]).toEqual([0, ALL])
  expect(page.starters.list[0].src).toContain(DARK)
  const newer = opened({ version: '1.1.0' })
  const begun = newer.starters.begin()
  await vi.advanceTimersByTimeAsync(0)
  expect(newer.shown()).toEqual([]) // not one that looks another way than the model it makes
  await later()
  await begun
  expect(newer.drew()).toBe(ALL.length)
})

it('waits while a model is open, and draws the others once the wall is back', async () => {
  const { studio, starters, drew, shown } = opened()
  studio.place = 'edit'
  starters.begin()
  await later()
  expect(drew()).toBe(0)
  studio.place = 'wall'
  await later()
  expect(shown()).toEqual(ALL)
})

it('shows none of a theme that is gone by the time it is drawn', async () => {
  let done = null
  const { studio, starters, shown } = opened({ picture: () => new Promise((go) => (done = go)) })
  starters.begin()
  await later()
  studio.stage.painter.colours.back = LIGHT
  const slow = done
  starters.begin()
  slow({ src: 'data:dark' })
  await later()
  expect(shown()).toEqual([])
  done({ src: 'data:light' })
  await later()
  expect(starters.list[0].src).toBe('data:light')
})

it('goes on with the next where one cannot be drawn, and keeps nothing where a browser draws none', async () => {
  const some = opened({ picture: async (scene) => (scene.clips.nod ? Promise.reject(new Error('The card is gone')) : { src: 'data:it' }) })
  some.starters.begin()
  await later()
  expect(some.shown()).toEqual(ALL.filter((id) => id !== 'lamp'))
  lab = project()
  const none = opened({ picture: async () => ({ none: true, count: 3 }) })
  none.starters.begin()
  await later()
  expect(none.shown()).toEqual([])
  expect((await lab.bridge.store.get({ key: 'starters', scope: 'global' })).value).toBeUndefined()
})

it('leaves nothing of the smoke on the ground when the rocket is gone', () => {
  const { clips } = readScene(readFileSync('../extensions/model/starter/rocket.json', 'utf8')).scene
  const end = poseAt(clips.launch, clips.launch.length)
  for (const name of ['Puff', 'Low puff', 'Middle puff']) expect(Math.max(...end[name].scale), name).toBeLessThan(0.01)
})

it('writes a picture as WebP, and as JPEG where the browser would make a large PNG of it', () => {
  const canvas = (...kinds) => ({ toDataURL: (kind) => `data:${kinds.includes(kind) ? kind : 'image/png'};base64,it` })
  expect(asImage({ canvas: canvas('image/webp', 'image/jpeg'), count: 2, clips: 1, wrong: null })).toEqual({ src: 'data:image/webp;base64,it', count: 2, clips: 1 })
  expect(asImage({ canvas: canvas('image/jpeg'), count: 2, clips: 0, wrong: 'It is empty' })).toEqual({ src: 'data:image/jpeg;base64,it', count: 2, clips: 0, wrong: 'It is empty' })
})
