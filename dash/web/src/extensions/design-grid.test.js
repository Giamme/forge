// The columns that a frame of Design is laid out on: what they come to, how they are set by hand, by the keys and by an AI,
// and that things line up with them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../../../internal/extensions/kit/html.js'
import { Desk } from '../../../internal/extensions/builtin/design/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/design/ai/tools.js'
import { guidesSay } from '../../../internal/extensions/builtin/design/ai/words.js'
import { copyFrame } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { columnsOf, gridFor, gridOf } from '../../../internal/extensions/builtin/design/doc/grid.js'
import { columns } from '../../../internal/extensions/builtin/design/view/columns.js'
import { press } from '../../../internal/extensions/builtin/design/view/commands.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { rulesOf } from '../../../internal/extensions/builtin/design/view/rulers.js'
import { handsOn, studioOf } from './drawn-frame.js'

describe('the columns of a frame', () => {
  it('share what the margins and the gaps leave', () => {
    const all = columnsOf({ width: 1280, grid: { columns: 12, gap: 24, margin: 40 } })
    expect(all).toHaveLength(12)
    expect(all[0]).toEqual({ x: 40, width: 78 })
    expect(all[11].x + all[11].width).toBe(1240)
  })

  it('stand in the middle when they are no wider than so much', () => {
    expect(columnsOf({ width: 1440, grid: { columns: 2, gap: 20, margin: 40, width: 1000 } })).toEqual([{ x: 220, width: 490 }, { x: 730, width: 490 }])
    // The margins win on a narrow frame.
    expect(columnsOf({ width: 400, grid: { columns: 1, gap: 20, margin: 40, width: 1000 } })).toEqual([{ x: 40, width: 320 }])
  })

  it('are none without a grid, or without room for one', () => {
    expect(columnsOf({ width: 400 })).toEqual([])
    expect(columnsOf({ width: 60, grid: { columns: 12, gap: 24, margin: 0 } })).toEqual([])
    expect(gridOf({ grid: { gap: 8 } })).toBe(null)
  })

  it('are read from whatever somebody wrote', () => {
    expect(gridOf({ grid: { columns: 99.4, gap: 'wide', margin: -4, width: null } })).toEqual({ columns: 24, gap: 0, margin: 0 })
  })
})

describe('in the studio', () => {
  let on
  const boxes = { body: [0, 0, 400, 800], card: [16, 40, 100, 60] }
  beforeEach(async () => {
    on = handsOn(await studioOf({ home: ['<div id="card" style="position: absolute; left: 16px; top: 40px; width: 100px; height: 60px"></div>', ''], cart: ['<p>Bag</p>', ''] }, { home: { boxes, styles: { card: { position: 'absolute', left: '16px', top: '40px' } } } }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })
  const key = async (name, code, keys = {}) => {
    press(on.studio, new KeyboardEvent('keydown', { key: name, code, ...keys }))
    await on.board.busy
  }
  const gridIn = (id) => on.board.frame(id).grid
  const pane = () => {
    const el = document.createElement('div')
    const inspector = new Inspector(on.studio, el, { components: () => '', board: () => '' })
    inspector.draw()
    return [...el.querySelectorAll('section')].find((one) => one.querySelector('h3')?.textContent.startsWith('Columns'))
  }

  it('come with a key for the frame at hand, and go out of sight with it', async () => {
    on.pick(['card'])
    await key('G', 'KeyG', { shiftKey: true })
    expect(gridIn('home')).toEqual({ columns: 4, gap: 16, margin: 16 })
    expect(gridIn('cart')).toBe(undefined)
    expect(on.studio.grids).toBe(true)
    await key('G', 'KeyG', { shiftKey: true })
    expect(on.studio.grids).toBe(false)
    expect(gridIn('home')).toBeTruthy()
  })

  it('are asked for in words where no frame is at hand', async () => {
    const toast = vi.spyOn(on.studio.bridge.ui, 'toast')
    await key('G', 'KeyG', { shiftKey: true })
    expect(toast).toHaveBeenCalledWith({ title: 'No frame has columns yet', description: 'Pick a frame first, and it gets some.' })
  })

  it('are set in the pane, for several frames at once', async () => {
    on.studio.pick([{ frame: 'home' }, { frame: 'cart' }])
    expect(pane().querySelectorAll('fd-number')).toHaveLength(0)
    pane().querySelector('button').click()
    await on.board.busy
    const [many, gap, , width] = pane().querySelectorAll('fd-number')
    const change = (field, value) => field.dispatchEvent(new CustomEvent('change', { detail: { value } }))
    change(many, 6)
    change(gap, 20)
    change(width, 300)
    await on.board.busy
    expect([gridIn('home'), gridIn('cart')]).toEqual([{ columns: 6, gap: 20, margin: 16, width: 300 }, { columns: 6, gap: 20, margin: 16, width: 300 }])
    change(pane().querySelectorAll('fd-number')[3], null)
    pane().querySelector('[aria-label="Take the columns away"]').click()
    await on.board.busy
    expect(JSON.parse(on.project.text('shop/board.json')).frames[0].grid).toBe(undefined)
    await on.board.undo()
    expect(gridIn('home')).toEqual({ columns: 6, gap: 20, margin: 16 })
  })

  it('are drawn over their frame in one piece, and not where they would be a haze', async () => {
    on.studio.pick([{ frame: 'home' }])
    await key('G', 'KeyG', { shiftKey: true })
    const layer = document.createElement('div')
    const draw = (zoom) => {
      on.canvas.stage.at.zoom = zoom
      render(columns(on.canvas, on.board.frames), layer)
      return [...layer.querySelectorAll('.columns')].map((one) => one.getAttribute('style'))
    }
    expect(draw(1)).toEqual(['transform: translate(16px, 0px); width: 368px; height: 800px; --wide: 80px; --step: 96px'])
    expect(draw(0.01)).toEqual([])
  })

  it('are what a thing lines up with while they show', async () => {
    on.studio.pick([{ frame: 'home' }])
    await key('G', 'KeyG', { shiftKey: true })
    expect(rulesOf(on.studio, on.board.frame('home')).map((edge) => edge.x)).toEqual([16, 96, 112, 192, 208, 288, 304, 384])
    on.pick(['card'])
    const pull = async (x) => {
      const layer = document.createElement('div')
      render(on.canvas.picks(), layer)
      await on.pull(layer.querySelector('.handles i[data-side=e]'), x, 0)
      return /width: (\d+)px/.exec(await on.text())[1]
    }
    // 116 and 74 is 190: the second column ends at 192.
    expect(await pull(74)).toBe('176')
    await on.board.undo()
    on.pick(['card'])
    on.studio.grids = false
    expect(await pull(74)).toBe('174')
  })

  it('go along with a copy, and are those of its width at another size', () => {
    const draft = on.board.draft()
    draft.set('home', { grid: { columns: 6, gap: 10, margin: 10 } })
    const same = copyFrame(draft, 'home')
    const wide = copyFrame(draft, 'home', { width: 1280, height: 800 })
    const gridOfDraft = (id) => draft.data.frames.find((frame) => frame.id === id).grid
    expect(gridOfDraft(same)).toEqual({ columns: 6, gap: 10, margin: 10 })
    expect(gridOfDraft(wide)).toEqual(gridFor({ width: 1280 }))
  })
})

describe('for an AI', () => {
  it('are told in one line, and set and taken away with set_frame', async () => {
    vi.stubGlobal('CSSStyleSheet', class { replaceSync() {} })
    Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', { get() { return this.adopted ?? [] }, set(list) { this.adopted = list }, configurable: true })
    const { project } = await studioOf({ home: ['<p>Home</p>', ''] })
    const call = { ...project.bridge, by: 'Claude Code', project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, bus: { send: async () => {} }, ui: { open: async () => {} } }
    const tools = toolsOf(new Desk(document.body), { bridge: { on() {} }, picture: async () => null })
    expect(await tools.set_frame({ frame: 'home', grid: { columns: 6 } }, call)).toContain('6 columns of 48 px, 16 apart, from x 16 to 384')
    expect(JSON.parse(project.text('shop/board.json')).frames[0].grid).toEqual({ columns: 6, gap: 16, margin: 16 })
    expect(await tools.set_frame({ frame: 'home', grid: { columns: 0 } }, call)).not.toContain('columns')
    expect(JSON.parse(project.text('shop/board.json')).frames[0].grid).toBe(undefined)
    vi.unstubAllGlobals()
  })

  it('are told together with the guides', () => {
    expect(guidesSay({ width: 400, grid: { columns: 1, gap: 0, margin: 20 }, guides: { y: [96] } })).toBe('1 column of 360 px, 0 apart, from x 20 to 380, guides at y 96')
  })
})
