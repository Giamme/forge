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
let urls = 0
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({
  get forge() {
    return bridge
  },
}))
vi.mock('../../../internal/extensions/builtin/design/view/preview.js', () => ({})) // this page draws no frames

const $$ = (selector) => [...document.querySelectorAll(selector)]
const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim()
const until = (does) => vi.waitFor(does, { timeout: 3000, interval: 5 })
let heard // what the page listens to: an event -> what it does
const begin = async (slot, { files, width, context = {}, pictures = null }) => {
  const fake = fakeBridge(files, { rooted: true })
  heard = {}
  bridge = {
    ...fake.bridge,
    hello: Promise.resolve({ piece: { slot, kind: 'section' }, context, read_only: false, settings: {} }),
    on: (event, does) => (heard[event] = does),
    menu: vi.fn(async () => {}),
    // An app from before there were pictures of a run has no such method.
    runs: { follow: vi.fn(async () => {}), pictures: vi.fn(async () => (pictures ? { pictures: pictures() } : Promise.reject(new Error('there is no runs.pictures')))), picture: vi.fn(async ({ id }) => ({ type: 'image/png', data: new TextEncoder().encode(id).buffer })) },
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
    unobserve() {}
  })
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => `blob:${++urls}`, revokeObjectURL: () => {} }))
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

describe('on a run that has pictures of what it built', () => {
  const shop = () => {
    const files = boardOf('shop', 3)
    const board = JSON.parse(files['design/boards/shop/board.json'])
    board.frames[0].source = { route: '/' }
    board.frames[1].source = { route: '/orders/:id' }
    files['design/boards/shop/board.json'] = JSON.stringify(board)
    return files
  }
  const shot = (id, route, wide, more = {}) => ({ id, name: id, route, width: `${wide} wide`, wide, state: null, about: 'With it merged.', notes: [], before: false, ...more })
  const SHOTS = [shot('start', '/', 1280), shot('start small', '/', 390), shot('start open', '/', 800, { state: 'menu open' }), shot('start plain', '/', 780), shot('order', '/orders/7', 900)]
  const on = (more = {}) => begin('run.sections', { files: shop(), width: 520, context: { run: 'r1', goal: 'Build design/boards/shop' }, pictures: () => SHOTS, ...more })
  const built = () => $$('.pairs .fd-card').map((one) => [words(one.querySelector('.fd-caption b')), one.querySelector('img') ? 'built' : words(one.querySelector('.against-none'))])

  it('stands each frame beside the screen of its route, in the window nearest to its size', async () => {
    await on()
    await until(() => expect(built()).toEqual([['Page 0', 'built'], ['Page 1', 'built'], ['Page 2', 'No picture']]))
    expect(bridge.runs.picture.mock.calls.map(([{ id }]) => id)).toEqual(['start plain', 'order'])
    expect(bridge.runs.follow).toHaveBeenCalledWith({ run: 'r1' })
  })

  it('holds one of them against its screen in three ways', async () => {
    await on()
    await until(() => expect(built()).toHaveLength(3))
    $$('.face')[0].click()
    expect($$('.against-pair').map((one) => one.dataset.way)).toEqual(['beside'])
    expect($$('.against-pair figcaption').map(words)).toEqual(['Drawn', 'Built'])
    const way = (value) => $$('fd-segmented')[0].dispatchEvent(new CustomEvent('change', { detail: { value } }))
    way('over')
    const edge = $$('.against-pair input')[0]
    edge.value = '20'
    edge.dispatchEvent(new Event('input'))
    expect($$('.against-pair')[0].style.getPropertyValue('--edge')).toBe('20%')
    way('apart')
    expect($$('.against-pair')[0].dataset.way).toBe('apart')
    expect($$('.against-pair input')).toEqual([])
    $$('[aria-label="The next one"]')[0].click()
    expect(words($$('.against h2')[0])).toBe('Page 1')
    $$('[aria-label="See it larger"]')[0].click()
    expect(bridge.ui.open).toHaveBeenCalledWith({ panel: 'design', document: 'shop', tab: false, context: { board: 'shop', frame: 'f1', run: 'r1' } })
    $$('.against')[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(built()).toHaveLength(3)
  })

  it('takes the picture that a person says for a frame, and keeps it for the board', async () => {
    await on()
    await until(() => expect(built()).toHaveLength(3))
    $$('.face')[2].click()
    $$('.against-ways .fd-key')[0].click()
    const entries = bridge.menu.mock.calls[0][1]
    expect(entries.map((one) => one?.title)).toEqual(['start, 1280 wide', 'start small, 390 wide', 'start open, 800 wide, menu open', 'start plain, 780 wide', 'order, 900 wide', undefined, 'None of them'])
    entries[1].run()
    await until(async () => expect((await bridge.store.get({ key: 'built:shop', scope: 'project' })).value).toEqual({ frames: { f2: 'start small' } }))
    expect(words($$('.against > p')[0])).toBe('start small, 390 wide. With it merged.')
    $$('[aria-label="All frames"]')[0].click()
    await until(() => expect(built()[2]).toEqual(['Page 2', 'built']))
  })

  it('looks again once the run goes on', async () => {
    let now = []
    await on({ pictures: () => now })
    await until(() => expect($$('.fd-card')).toHaveLength(3))
    expect($$('.pairs')).toEqual([])
    now = SHOTS
    heard['runs.changed']({ run: 'r1', detail: {} })
    await until(() => expect(built()).toHaveLength(3))
  })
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
