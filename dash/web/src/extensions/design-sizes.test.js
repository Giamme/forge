// The sizes a frame has by name in Design: for a person who draws a new one, for the same page at another size, and for an
// AI. A slide or a sheet of paper keeps its height.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../../../internal/extensions/kit/html.js'
import { Desk } from '../../../internal/extensions/builtin/design/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/design/ai/tools.js'
import { named, others, sheetOf, SHEETS, sizeOf, SIZES, wantedSize } from '../../../internal/extensions/builtin/design/doc/sizes.js'
import manifest from '../../../internal/extensions/builtin/design/forge-extension.json'
import { sized } from '../../../internal/extensions/builtin/design/view/commands.js'
import { frameIcon } from '../../../internal/extensions/builtin/design/view/layers.js'
import { newFrame } from '../../../internal/extensions/builtin/design/view/new-frame.js'
import { studioOf } from './drawn-frame.js'

const ids = (sizes) => sizes.map((size) => size.id)

describe('a size with a name', () => {
  it('is found by its pixels, and no two are alike', () => {
    expect(sizeOf({ width: 1280, height: 800 })?.id).toBe('laptop')
    expect(sizeOf({ width: 1280, height: 860 })).toBe(null)
    expect(sheetOf({ width: 1280, height: 720 })?.id).toBe('slide')
    expect(sheetOf({ width: 1280, height: 800 })).toBe(null)
    expect(new Set(SIZES.map(({ width, height }) => `${width} ${height}`)).size).toBe(SIZES.length)
  })

  it('of paper is that of the paper, 96 px an inch', () => {
    const mm = (n) => Math.round((n / 25.4) * 96)
    const paper = Object.fromEntries(SHEETS.filter(({ group }) => group === 'Paper').map(({ id, width, height }) => [id, [width, height]]))
    expect(paper).toEqual({ a4: [mm(210), mm(297)], a5: [mm(148), mm(210)], letter: [8.5 * 96, 11 * 96] })
  })

  it('gives a frame its sign: what shows a page of that size, or a frame where it is a piece of one', () => {
    const sign = (width, height, file = 'frames/a.html') => frameIcon({ file, width, height })
    expect([sign(390, 844), sign(834, 1194), sign(1280, 860), sign(1280, 720)]).toEqual(['smartphone', 'tablet', 'monitor', 'presentation'])
    expect([sign(150, 150), sign(150, 150, 'components/cup.html')]).toEqual(['frame', 'component'])
  })

  it('can be said by an AI, which is told them where it says one that is not there', () => {
    expect(manifest.tools.add_frame.input.properties.size.enum).toEqual(SIZES.map((size) => size.id))
    expect(wantedSize('phone')).toBe(named('phone'))
    expect(() => wantedSize('watch')).toThrow('small-phone, phone')
  })
})

describe('the same page at another size', () => {
  it('is seen on screens that are not much like one that is there', () => {
    expect(ids(others([{ width: 390, height: 844 }]))).toEqual(['tablet', 'laptop', 'desktop', 'large-desktop'])
    expect(ids(others([{ width: 1280, height: 900 }, { width: 400, height: 800 }]))).toEqual(['tablet', 'desktop', 'large-desktop'])
  })

  it('is another post for a post', () => {
    expect(ids(others([{ width: 1080, height: 1080 }, { width: 1080, height: 1920 }]))).toEqual(['slide', 'tall-post', 'link-picture'])
    expect(ids(others([{ width: 794, height: 1123 }]))).toEqual(['a5', 'letter'])
  })
})

describe('a new frame', () => {
  let on
  const frames = () => on.board.frames.map(({ title, x, y, width, height }) => [title, x, y, width, height])
  beforeEach(async () => {
    on = await studioOf({ home: ['<p id="p">Home</p>', ''], cart: ['<p>Bag</p>', ''] })
    on.studio.canvas.show = vi.fn()
  })
  afterEach(() => document.body.replaceChildren())

  it('has a size with a press on it, beside the frame one is at, and is shown', () => {
    const el = document.createElement('div')
    on.studio.tool = 'frame'
    on.pick(['p'])
    render(newFrame(on.studio), el)
    expect([...el.querySelectorAll('h3')].map((one) => one.textContent)).toEqual(['Screens', 'Slides and pictures', 'Paper'])
    const slide = [...el.querySelectorAll('button')].find((one) => one.textContent.includes('Slide'))
    expect(slide.textContent.replace(/\s+/g, ' ').trim()).toBe('Slide 1280 × 720')
    expect(slide.querySelector('b').style.height).toBe('10px')
    slide.click()
    // Right of both, as the second stands where it would go.
    expect(frames().at(-1)).toEqual(['Slide', 1020, 0, 1280, 720])
    expect(on.studio.tool).toBe('move')
    expect(on.studio.frames.map((frame) => frame.title)).toEqual(['Slide'])
    expect(on.studio.canvas.show).toHaveBeenCalledWith({ frame: on.studio.frames[0].id, key: null })
  })

  it('is told apart from those of its size', async () => {
    for (let i = 0; i < 3; i++) sized(on.studio, sizeOf({ width: 794, height: 1123 }))
    await on.board.busy
    expect(frames().slice(2).map(([title]) => title)).toEqual(['A4', 'A4 2', 'A4 3'])
    expect(on.board.steps.list.at(-1).title).toBe('New frame A4 3')
  })
})

describe('a frame of an AI', () => {
  let on
  let call
  let tools
  beforeEach(async () => {
    vi.stubGlobal('CSSStyleSheet', class { replaceSync() {} })
    vi.stubGlobal('CSS', { supports: () => true })
    Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', { get() { return this.adopted ?? [] }, set(list) { this.adopted = list }, configurable: true })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 0] }) })
    // What is on it goes 900 px down.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1280, bottom: 900, width: 1280, height: 900 })
    on = await studioOf({ home: ['<p>Home</p>', ''] })
    call = { ...on.project.bridge, by: 'Claude Code', project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, bus: { send: async () => {} }, ui: { open: async () => {} } }
    tools = toolsOf(new Desk(document.body), { bridge: { on() {} }, picture: async () => null })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  it('is as high as what it holds on a screen', async () => {
    const said = await tools.add_frame({ title: 'Terms', html: '<p>Much</p>' }, call)
    expect(said).toContain('1280×900')
    expect(said).not.toContain('Does not fit')
  })

  it('stays as high as a slide is, and hears what does not fit', async () => {
    const said = await tools.add_frame({ title: 'Why', size: 'slide', html: '<p>Much</p>' }, call)
    expect(said).toContain('1280×720')
    expect(said).toContain('Does not fit')
    expect(said).toContain('What is on it goes 180 px past its lower edge, 720 px down.')
    expect(await tools.change({ frame: 'why', changes: [{ element: 'p', text: 'More' }] }, call)).toContain('Does not fit')
    const board = JSON.parse(on.project.text('shop/board.json'))
    expect(board.frames.at(-1)).toMatchObject({ title: 'Why', width: 1280, height: 720 })
  })

  it('is called after its size when it is a copy', async () => {
    await tools.copy({ frame: 'home', size: 'square-post' }, call)
    const board = JSON.parse(on.project.text('shop/board.json'))
    expect(board.frames.at(-1)).toMatchObject({ title: 'home, square post', width: 1080, height: 1080 })
  })
})
