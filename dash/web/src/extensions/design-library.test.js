// The project's own pictures and typefaces: found where the project keeps them, and copied to the board that shows them,
// by a hand, by an AI, or sent from another extension.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/design/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/design/ai/tools.js'
import { libraryOf, meant, pathIn } from '../../../internal/extensions/builtin/design/doc/library.js'
import { takeIn } from '../../../internal/extensions/builtin/design/view/files.js'
import { takeFonts } from '../../../internal/extensions/builtin/design/view/fonts.js'
import { placeTheirs } from '../../../internal/extensions/builtin/design/view/pictures.js'
import { drawnFrame, studioOf } from './drawn-frame.js'
import { fakeBridge } from './fake-bridge.js'

const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 30"><rect width="90" height="30" fill="#175"/></svg>'
const TRUCK = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 6h12v10H3z"/></svg>\n'
const OWN = {
  'public/logo.svg': LOGO,
  'public/hero.jpg': 'a photo',
  'src/icons/truck.svg': TRUCK,
  'src/icons/sun.svg': TRUCK.replace('M3', 'M4'),
  'old/icons/sun.svg': LOGO,
  'src/fonts/Fraunces-Bold.woff2': 'a font',
  'src/app.ts': 'export {}',
}

// What the pages of the extension load from the project comes from the project in memory.
const serve = (project, { board = '' } = {}) =>
  vi.stubGlobal('fetch', async (url) => {
    const path = decodeURIComponent(String(url).replace(/\?.*$/, '')).replace('~project/design/boards/', board)
    const said = project.text(path) ?? project.data?.(path)
    return said === undefined || said === null ? new Response('', { status: 404 }) : new Response(said)
  })

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('what the project has', () => {
  it('is told by its kinds, without what the boards keep', async () => {
    const { bridge } = fakeBridge({ ...OWN, 'design/boards/shop/assets/cup.png': 'x' })
    const { pictures, fonts } = await libraryOf(bridge)
    expect(pictures.map(({ path }) => path)).toEqual(['old/icons/sun.svg', 'public/hero.jpg', 'public/logo.svg', 'src/icons/sun.svg', 'src/icons/truck.svg'])
    expect(fonts.map(({ path }) => path)).toEqual(['src/fonts/Fraunces-Bold.woff2'])
  })

  it('is nothing where the app gives no leave', async () => {
    const refused = (kind) => ({ files: { list: async () => Promise.reject(Object.assign(new Error('no'), { kind })) } })
    expect(await libraryOf(refused('permission'))).toEqual({ pictures: [], fonts: [], truncated: false })
    await expect(libraryOf(refused('timeout'))).rejects.toThrow('no')
  })

  it('is meant by an address as a page of the project says it', async () => {
    const library = await libraryOf(fakeBridge(OWN).bridge)
    const find = (address) => meant(library, pathIn(address, '/home/me/shop') ?? '?').map(({ path }) => path)
    expect(find('public/logo.svg')).toEqual(['public/logo.svg'])
    expect(find('/logo.svg?v=2')).toEqual(['public/logo.svg'])
    expect(find('../../PUBLIC/Logo.svg')).toEqual(['public/logo.svg'])
    expect(find('/home/me/shop/src/icons/truck.svg')).toEqual(['src/icons/truck.svg'])
    expect(find('icons/sun.svg')).toEqual(['old/icons/sun.svg', 'src/icons/sun.svg'])
    expect(['https://shop.example/logo.svg', '//cdn.example/logo.svg', 'data:image/svg+xml,x.svg', '#logo', 'cart.html'].map((address) => pathIn(address))).toEqual([null, null, null, null, null])
  })
})

describe('by a hand', () => {
  let on
  let library
  const text = async (frame) => (await on.board.busy, on.text(frame))
  const here = () => on.board.assets.map(({ path }) => path)
  const one = (path) => [...library.pictures, ...library.fonts].find((entry) => entry.path === path)

  beforeEach(async () => {
    on = await studioOf({ home: ['<p id="p">Tea</p>', ''], tea: ['', ''] }, {}, OWN)
    serve(on.project)
    library = await libraryOf(on.studio.bridge)
    vi.stubGlobal('Image', class {
      async decode() {
        ;[this.naturalWidth, this.naturalHeight] = /logo/.test(this.src) ? [90, 30] : [24, 24]
      }
    })
    on.studio.canvas = { el: document.createElement('div'), viewOf: (id) => drawnFrame(on.board, id).view, usesOf: () => null, show: vi.fn(), stage: { seen: () => ({ x: 0, y: 2000, width: 800, height: 600 }) } }
  })

  it('a picture is copied to the board, once, and goes with its step', async () => {
    on.pick(['p'])
    await placeTheirs(on.studio, [one('public/logo.svg')])
    expect(await text()).toMatch(/<p id="p">Tea<\/p>\s*<img src="..\/assets\/logo.svg" alt="" width="90" height="30"/)
    on.pick(['p'])
    await placeTheirs(on.studio, [one('public/logo.svg')])
    expect(here()).toEqual(['assets/logo.svg'])
    // The second step brought no file: taken back, it leaves the first one its picture.
    await on.board.undo()
    expect(here()).toEqual(['assets/logo.svg'])
    await on.board.undo()
    expect(here()).toEqual([])
  })

  it('an icon in the colour of the words stands on the page itself, under its name', async () => {
    on.pick(['p'])
    await placeTheirs(on.studio, [one('src/icons/truck.svg')])
    expect(await text()).toContain('<svg data-name="truck" width="24" height="24" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 6h12v10H3z"/></svg>')
    expect(here()).toEqual([])
  })

  it('gets a frame of its own where no page is picked', async () => {
    on.studio.pick([])
    await placeTheirs(on.studio, [one('public/logo.svg'), one('src/icons/truck.svg')])
    // An icon is drawn large enough to be seen beside the pages.
    expect(on.board.frames.slice(2).map(({ title, width, height }) => [title, width, height])).toEqual([['logo', 180, 60], ['truck', 96, 96]])
    expect(await text('logo')).toContain('../assets/logo.svg')
    expect(await text('truck')).toContain('<svg style="position: absolute; inset: 0; width: 100%; height: 100%" data-name="truck"')
  })

  it('says of a file that went, and of one that is too large', async () => {
    on.pick(['p'])
    await expect(placeTheirs(on.studio, [{ ...one('public/logo.svg'), path: 'public/gone.png', href: 'public/gone.png' }])).rejects.toThrow('public/gone.png is not there any more')
    expect(() => takeIn(on.studio, [{ ...one('public/hero.jpg'), size: 30 << 20 }])).toThrow('public/hero.jpg is 30 MB: a board keeps files of up to 20 MB')
  })

  it('a typeface is one of the board then', async () => {
    expect(await takeFonts(on.studio, [one('src/fonts/Fraunces-Bold.woff2')])).toEqual(['Fraunces'])
    await on.board.busy
    expect(here()).toEqual(['assets/Fraunces-Bold.woff2'])
    expect(on.project.text('shop/tokens.css')).toContain('src: url("assets/Fraunces-Bold.woff2") format("woff2")')
  })
})

describe('by an AI', () => {
  let project
  let tools
  let call
  const use = (name, input) => tools[name](input, call)
  const text = (path) => project.text(`design/boards/shop/${path}`)
  const files = async () => (await project.bridge.files.list({ folder: 'design/boards', path: 'shop', deep: true })).entries.filter(({ path }) => path.includes('/assets/')).map(({ path }) => path.slice(5))

  beforeAll(() => {
    // What a frame is drawn with, and jsdom lacks.
    Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', { get() { return this.adopted ?? [] }, set(list) { this.adopted = list }, configurable: true })
    document.adoptedStyleSheets = []
    // jsdom loads no picture, and a tool waits for those of its frame.
    Object.defineProperty(HTMLImageElement.prototype, 'complete', { get: () => true, configurable: true })
  })
  beforeEach(() => {
    vi.stubGlobal('CSSStyleSheet', class { replaceSync() {} })
    vi.stubGlobal('CSS', { supports: () => true })
    const page = '<!doctype html>\n<html>\n  <head>\n    <style>\n      .hero { padding: 8px }\n    </style>\n  </head>\n  <body>\n    <main><div class="hero"><p>Tea</p></div></main>\n  </body>\n</html>\n'
    project = fakeBridge({ ...OWN, 'design/boards/shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 800, height: 600 }] }), 'design/boards/shop/frames/home.html': page }, { rooted: true })
    serve(project, { board: 'design/boards/' })
    call = { ...project.bridge, by: 'Claude Code', project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, bus: { send: async () => {} }, ui: { open: vi.fn() } }
    tools = toolsOf(new Desk(document.body), { picture: async (blob) => ({ type: 'image', data: blob }), bridge: { on() {} } })
  })

  it('is told what there is', async () => {
    const said = await use('read', { board: 'shop' })
    expect(said).toContain("The project's own pictures, which are not on the board: old/icons/sun.svg, public/hero.jpg, public/logo.svg, src/icons/sun.svg, src/icons/truck.svg. Say one's path")
    expect(said).toContain("The project's own font files: src/fonts/Fraunces-Bold.woff2.")
  })

  it('names one by its path, in HTML, in CSS and in a change', async () => {
    const said = await use('write', { board: 'shop', frame: 'home', html: '<img class="sign" src="public/logo.svg" alt="Shop">', css: '.sign { background: url(/hero.jpg) }' })
    expect(said).toContain("In the board's folder now: public/logo.svg as assets/logo.svg, public/hero.jpg as assets/hero.jpg.")
    expect(text('frames/home.html')).toContain('<img class="sign" src="../assets/logo.svg" alt="Shop">')
    expect(text('frames/home.html')).toContain('url("../assets/hero.jpg")')
    expect(await use('change', { board: 'shop', frame: 'home', changes: [{ element: '.sign', attributes: { src: 'icons/truck.svg' } }, { element: '.hero', style: { background: 'url("public/logo.svg")' } }] })).toContain('src/icons/truck.svg as assets/truck.svg')
    expect(text('frames/home.html')).toContain('<img class="sign" src="../assets/truck.svg" alt="Shop">')
    expect(await files()).toEqual(['assets/hero.jpg', 'assets/logo.svg', 'assets/truck.svg'])
    await use('history', { do: 'undo', board: 'shop', steps: 2 })
    expect(await files()).toEqual([])
  })

  it('brings them with a new screen, and a typeface', async () => {
    expect(await use('add_frame', { board: 'shop', title: 'Sale', html: '<h1><img src="public/logo.svg" alt="Shop"> Sale</h1>' })).toContain('public/logo.svg as assets/logo.svg')
    expect(text('frames/sale.html')).toContain('src="../assets/logo.svg"')
    expect(await use('set_tokens', { board: 'shop', fonts: ['src/fonts/Fraunces-Bold.woff2'] })).toContain('Its own typefaces: Fraunces (700)')
    expect(await files()).toEqual(['assets/Fraunces-Bold.woff2', 'assets/logo.svg'])
  })

  it('hears which of two to say, and leaves nothing behind when a change fails', async () => {
    expect(await use('write', { board: 'shop', frame: 'home', html: '<img src="icons/sun.svg" alt="Sun">' })).toContain('icons/sun.svg may be old/icons/sun.svg, src/icons/sun.svg. Say which one, by its path.')
    await expect(use('change', { board: 'shop', frame: 'home', changes: [{ element: '.lost', attributes: { src: 'public/logo.svg' } }] })).rejects.toThrow('Nothing in home fits .lost')
    expect(await files()).toEqual([])
  })
})
