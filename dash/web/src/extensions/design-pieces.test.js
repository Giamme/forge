// Design in the app's own pages: the frames that a run builds, and a project's boards.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeBridge } from './fake-bridge.js'

const PAGE = '<!doctype html><html><head><title>A page</title></head><body><h1>Tea</h1></body></html>'
// boardOf is the files of a board with that many frames.
const boardOf = (name, n) => ({
  [`design/boards/${name}/board.json`]: JSON.stringify({ title: name, frames: Array.from({ length: n }, (_, i) => ({ id: `f${i}`, title: `Page ${i}`, file: `frames/f${i}.html`, x: i * 1000, y: 0, width: 800, height: 600 })) }),
  ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`design/boards/${name}/frames/f${i}.html`, PAGE])),
})

let bridge
let resized
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({
  get forge() {
    return bridge
  },
}))
vi.mock('../../../internal/extensions/builtin/design/view/preview.js', () => ({})) // this page draws no frames

const $$ = (selector) => [...document.querySelectorAll(selector)]
const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim()
const until = (does) => vi.waitFor(does, { timeout: 3000, interval: 5 })
const begin = async (slot, { files, width, context = {} }) => {
  const fake = fakeBridge(files, { rooted: true })
  bridge = {
    ...fake.bridge,
    hello: Promise.resolve({ piece: { slot, kind: 'section' }, context, read_only: false, settings: {} }),
    on: () => {},
    panel: { actions: vi.fn() },
    files: { ...fake.bridge.files, watch: async () => {} },
    ui: { open: vi.fn(async () => {}), toast: vi.fn(async () => {}) },
  }
  document.body.innerHTML = '<div id="app"></div>'
  let wide = width
  Object.defineProperty(document.getElementById('app'), 'clientWidth', { get: () => wide })
  vi.stubGlobal('ResizeObserver', class {
    constructor(does) {
      resized = (to) => ((wide = to), does())
    }
    observe() {}
  })
  vi.resetModules()
  await import('../../../internal/extensions/builtin/design/view/pieces.js')
}
afterEach(() => vi.unstubAllGlobals())

it('shows a run the frames of the board that its goal names: whole rows of them, and a key for all', async () => {
  await begin('run.sections', { files: boardOf('shop', 7), width: 258, context: { goal: 'Build what is drawn in design/boards/shop' } })
  await until(() => expect($$('.fd-card .fd-caption').map(words)).toEqual(['Page 0', 'Page 1', 'Page 2', 'Page 3']))
  expect($$('.fd-key').map(words)).toEqual(['All 7 frames'])
  $$('.fd-key')[0].click()
  expect(bridge.ui.open).toHaveBeenCalledWith({ panel: 'design', document: 'shop', tab: false, context: { board: 'shop' } })
  resized(600)
  expect($$('.fd-card')).toHaveLength(7)
  expect($$('.fd-key')).toEqual([])
})

it('shows a run only the frames that its goal names, where it names some', async () => {
  await begin('run.sections', { files: boardOf('shop', 7), width: 258, context: { goal: 'Build design/boards/shop/frames/f2.html and design/boards/shop/frames/f5.html' } })
  await until(() => expect($$('.fd-card .fd-caption').map(words)).toEqual(['Page 2', 'Page 5']))
  $$('.face')[1].click()
  expect(bridge.ui.open).toHaveBeenCalledWith({ panel: 'design', document: 'shop', tab: false, context: { board: 'shop', frame: 'f5' } })
})

describe('on a project', () => {
  it('is its boards, in whole rows', async () => {
    const files = Object.assign({}, ...Array.from({ length: 5 }, (_, i) => boardOf(`board-${i}`, i + 1)))
    await begin('project.sections', { files, width: 258 })
    await until(() => expect($$('.fd-card')).toHaveLength(4))
    expect($$('.fd-key').map(words)).toEqual(['All 5 boards'])
    resized(130)
    expect($$('.fd-card')).toHaveLength(2)
  })
})
