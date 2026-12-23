// A change takes a moment on its way to its file. When another project is picked meanwhile, here or in another window, it
// still goes to the file it was made for, and not to the one of the same name in the other project.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Studio as Imagine } from '../../../extensions/imagine/view/studio.js'
import { Studio as Model } from '../../../extensions/model/view/studio.js'
import { lines } from '../../../extensions/speak/doc/script.js'
import { Studio as Speak } from '../../../extensions/speak/view/studio.js'
import { Studio as Architecture } from '../../../internal/extensions/builtin/architecture/view/studio.js'
import { newBoard } from '../../../internal/extensions/builtin/design/doc/begin.js'
import { stepsKey } from '../../../internal/extensions/builtin/design/doc/board.js'
import { Studio as Design } from '../../../internal/extensions/builtin/design/view/studio.js'
import * as edit from '../../../internal/extensions/builtin/svg/doc/edit.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'
import { drawing, imagineWorld, written } from './imagine-world.js'
import { project as modelWorld, worker } from './model-kit.js'
import { speakWorld } from './speak-world.js'
import { studioOn } from './svg-studio.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const GARDEN = { id: 'garden', name: 'Garden', root: '/home/ada/garden' }

beforeEach(() => serveFiles())
afterEach(() => vi.unstubAllGlobals())

// twoOf is two projects with the same files. The bridge works in the one that is picked, as the app's does, and
// for(project) in that one.
async function twoOf(make) {
  const [shop, garden] = [await make(), await make()]
  const both = { shop, garden }
  let picked = shop
  const part = (name) => new Proxy({}, { get: (_, method) => (...of) => picked.bridge[name][method](...of) })
  return {
    ...both,
    bridge: { ...shop.bridge, files: part('files'), store: part('store'), for: (project) => (project ? both[project.id].bridge : null) },
    pick: ({ id }) => void (picked = both[id]),
  }
}

// Each begins a change in a file of the project, and answers its path. The studio is another's from then on.
const STUDIOS = {
  Speak: {
    make: () => speakWorld({ 'voice/welcome.md': '# Welcome\n\nKenzie: Hello there.\n' }),
    studio: ({ bridge, shop }) => new Speak(bridge, { engine: shop.engine }),
    async begin(studio) {
      await studio.open('welcome.md')
      studio.edit('Edit the line', (script) => void (lines(script)[0].text = 'Good morning.'))
      return 'voice/welcome.md'
    },
  },
  'SVG Studio': {
    make: () => fakeBridge({ 'art/cup.svg': '<svg viewBox="0 0 24 24"><rect id="a" width="4" height="4"/></svg>' }),
    studio: ({ bridge }) => studioOn({ ...bridge, ui: { ...bridge.ui, toast: async () => {} } }),
    async begin(studio) {
      studio.canvas = { pen: { works: false }, fit: () => {}, stage: { at: { zoom: 1 } } }
      await studio.open('art/cup.svg')
      studio.edit('Move it', (draft) => edit.move(draft, [draft.drawing.byId('a').key], 3, 0))
      return 'art/cup.svg'
    },
  },
  Model: {
    make: () => modelWorld({ 'models/cup/scene.json': `${JSON.stringify({ forge_model: 1, objects: [{ name: 'Body', shape: 'box' }] }, null, 2)}\n` }),
    studio: ({ bridge }) => new Model({ ...bridge, worker }),
    async begin(studio) {
      await studio.open('models/cup')
      studio.edit('Name it', (scene) => ({ ...scene, title: 'A cup' }))
      return 'models/cup/scene.json'
    },
  },
  Imagine: {
    make: () => imagineWorld({ 'site/logo.png': written('image/png', { width: 64, height: 64 }) }),
    studio: ({ bridge }) => new Imagine(bridge),
    async begin(studio) {
      studio.files.write([{ path: 'site/kettle.png', file: new Blob(['a kettle']) }], { by: 'You', title: 'Keep a kettle' })
      return 'site/kettle.png'
    },
  },
  Design: {
    steps: stepsKey('tea'),
    async make() {
      const lab = fakeBridge({}, { rooted: true })
      await newBoard(lab.bridge, { title: 'Tea', about: '', frame: { title: 'Home', width: 390, height: 844 } })
      return lab
    },
    studio: ({ bridge }) => Object.assign(new Design(bridge), { start(project) { this.project = project; return this.list() } }), // prettier-ignore
    async begin(studio) {
      const board = await studio.open('tea')
      board.change('Move it', 'You', (draft) => draft.set(board.frames[0].id, { x: 700 }))
      return 'design/boards/tea/board.json'
    },
  },
  Architecture: {
    make: () => fakeBridge({ 'docs/architecture/map.json': '{"forge_architecture":1,"about":"A shop"}\n' }, { rooted: true }),
    studio({ bridge }) {
      const studio = new Architecture({ ...bridge, act: async () => ({ code: 128, stdout: '', stderr: 'fatal: not a git repository' }) }, { paint: () => {} })
      return { start: (project) => studio.open(project), say: (...of) => studio.say(...of) }
    },
    async begin(studio) {
      studio.say('Say what it is', [[['about'], 'A shop for tea']])
      return 'docs/architecture/map.json'
    },
  },
}

it.each(Object.entries(STUDIOS))('%s writes what was changed in the project it was changed in', async (name, { make, studio: open, begin, steps = { key: 'steps', scope: 'project' } }) => {
  if (name === 'Imagine') drawing()
  const world = await twoOf(make)
  const { shop, garden, pick } = world
  const studio = open(world)
  await studio.start(SHOP)
  const before = new Map(garden.paths().map((path) => [path, garden.text(path)]))
  const path = await begin(studio)
  const was = before.get(path) ?? null
  pick(GARDEN)
  await studio.start(GARDEN)
  await vi.waitFor(() => expect(shop.text(path)).not.toBe(was))
  expect(new Map(garden.paths().map((one) => [one, garden.text(one)]))).toEqual(before)
  // Its step is kept there too, to be taken back.
  const kept = async (lab) => (await lab.bridge.store.get(steps)).value?.list?.length ?? 0
  await vi.waitFor(async () => expect([await kept(shop), await kept(garden)]).toEqual([1, 0]))
})
