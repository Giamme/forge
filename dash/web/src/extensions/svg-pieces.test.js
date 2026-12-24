// SVG Studio in the app's own pages: the drawings that a run changed, and a project's.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeBridge } from './fake-bridge.js'

const svg = (inside, view = '0 0 24 24') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}">${inside}</svg>`
const line = (color) => svg(`<path fill="none" stroke="${color}" stroke-width="2" d="M4 12h16M12 4v16"/>`)
const logo = (color) => svg(`<path fill="${color}" d="M16 40h52v38H16z"/><path fill="none" stroke="#111" stroke-width="8" d="M116 26v44M142 40l-25 17M126 52l17 18"/>`, '0 0 160 48')

let bridge
let heard
let hello
let resized
let changes
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({
  get forge() {
    return bridge
  },
}))
vi.mock('../../../internal/extensions/builtin/svg/view/look.js', () => ({})) // this page draws no pictures
vi.mock('../../../internal/extensions/builtin/svg/doc/run.js', async (original) => ({ ...(await original()), changesOf: async () => ({ list: changes }), textsOf: async () => {} }))

const $$ = (selector) => [...document.querySelectorAll(selector)]
const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim()
const begin = async (slot, { files = {}, width = 258, context = {} } = {}) => {
  const fake = fakeBridge(files)
  heard = {}
  hello = { piece: { slot, kind: 'section' }, context, read_only: false, settings: {} }
  bridge = {
    ...fake.bridge,
    hello: Promise.resolve(hello),
    on: (event, does) => (heard[event] = does),
    panel: { actions: vi.fn() },
    runs: { follow: vi.fn(async () => {}) },
    files: { ...fake.bridge.files, watch: async () => {} },
    ui: { open: vi.fn(async () => {}), toast: vi.fn(async () => {}) },
  }
  document.body.innerHTML = '<div id="app"></div>'
  const app = document.getElementById('app')
  let wide = width
  Object.defineProperty(app, 'clientWidth', { get: () => wide })
  vi.stubGlobal('ResizeObserver', class {
    constructor(does) {
      resized = (to) => ((wide = to), does())
    }
    observe() {}
  })
  vi.resetModules()
  await import('../../../internal/extensions/builtin/svg/view/pieces.js')
}
afterEach(() => {
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.theme
})

const changed = (n) => Array.from({ length: n }, (_, i) => ({ how: 'changed', from: 'a', to: 'b', path: `icons/icon-${i}.svg`, was: `icons/icon-${i}.svg`, before: line('#c33'), after: line('#36c'), read: true }))

describe('on a run', () => {
  it('shows each drawing before and after, on the ground that shows all of it', async () => {
    document.documentElement.dataset.theme = 'dark'
    changes = [
      { how: 'changed', from: 'a', to: 'b', path: 'brand/logo.svg', was: 'brand/logo.svg', before: logo('#1f7a5c'), after: logo('#0f6b8f'), read: true },
      { how: 'new', from: 'a', to: 'b', path: 'icons/boat.svg', was: null, before: null, after: line('currentColor'), read: true },
    ]
    await begin('run.sections', { context: { run: 'r1' } })
    expect($$('.shot').map(words)).toEqual(['logo', 'boat New'])
    // The logo has dark words: both its looks lie on light, and one above the other, for it is wide.
    const [wide, square] = $$('.looks')
    expect([...wide.children].map((el) => el.dataset.ground)).toEqual(['light', 'light'])
    expect(wide.hasAttribute('data-wide')).toBe(true)
    expect([...square.children].map((el) => el.dataset.ground)).toEqual(['dark'])
    expect(square.hasAttribute('data-wide')).toBe(false)
    $$('.shot')[1].click()
    expect(bridge.ui.open).toHaveBeenCalledWith({ panel: 'studio', context: { run: 'r1', file: 'icons/boat.svg' } })
  })

  it('shows whole rows, as many as a section has room for, and a key for all of them', async () => {
    changes = changed(7)
    await begin('run.sections', { context: { run: 'r1' }, width: 290 })
    // Three rows of two would leave no room for the key.
    expect($$('.shot')).toHaveLength(4)
    expect($$('.fd-key').map(words)).toEqual(['All 7 drawings'])
    resized(600)
    expect($$('.shot')).toHaveLength(7)
    expect($$('.fd-key')).toEqual([])
    changes = changed(6)
    await begin('run.sections', { context: { run: 'r1' }, width: 290 })
    expect($$('.shot')).toHaveLength(6)
  })
})

describe('on a project', () => {
  it('says where each is, and to who cannot see them the folder where two have one name', async () => {
    await begin('project.sections', { files: { 'brand/leaf.svg': line('#c33'), 'design/boards/tea/assets/leaf.svg': line('#3c3'), 'icons/cup.svg': line('#33c') }, width: 900 })
    expect($$('.shot').map((one) => [words(one), one.title, one.getAttribute('aria-label')]).sort()).toEqual([
      ['cup', 'icons/cup.svg', 'Open cup in SVG Studio'],
      ['leaf', 'brand/leaf.svg', 'Open leaf of brand in SVG Studio'],
      ['leaf', 'design/boards/tea/assets/leaf.svg', 'Open leaf of design/boards/tea/assets in SVG Studio'],
    ])
  })

  it('shows those that changed last, in whole rows', async () => {
    const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`icons/${String(i).padStart(2, '0')}.svg`, line('#c33')]))
    await begin('project.sections', { files, width: 270 })
    expect($$('.shot').map(words)).toEqual(['19', '18', '17', '16', '15', '14'])
    $$('.shot')[0].click()
    expect(bridge.ui.open).toHaveBeenLastCalledWith({ panel: 'studio', document: 'icons/19.svg', tab: false, context: { file: 'icons/19.svg' } })
    $$('.fd-key')[0].click()
    expect(bridge.ui.open).toHaveBeenCalledWith({ panel: 'studio', context: { folder: '' } })
    resized(900)
    expect($$('.shot')).toHaveLength(10)
  })
})
