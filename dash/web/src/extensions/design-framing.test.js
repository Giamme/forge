import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { aloneIn, fitted, follows, ownSize, sidesOf } from '../../../internal/extensions/builtin/design/doc/framing.js'
import { rootOf } from '../../../internal/extensions/builtin/design/doc/home.js'
import { elements, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { Canvas } from '../../../internal/extensions/builtin/design/view/canvas.js'
import { Kept } from '../../../internal/extensions/builtin/design/view/kept.js'
import { fitHeight, grow, remove } from '../../../internal/extensions/builtin/design/view/commands.js'
import { callFrame, edit } from '../../../internal/extensions/builtin/design/view/copies.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'
import { sizer } from '../../../internal/extensions/builtin/design/view/framing.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { Studio } from '../../../internal/extensions/builtin/design/view/studio.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { fakeBridge } from './fake-bridge.js'

const PART = `<!doctype html>\n<html>\n  <head><link rel="stylesheet" href="../components.css" /></head>\n  <body>\n    <div class="card">twenty letters, about</div>\n  </body>\n</html>\n`
const filesOf = (css, frame = { width: 384, height: 40 }, part = PART) => ({
  'shop/board.json': JSON.stringify({
    forge_design_board: 1,
    name: 'Shop',
    frames: [
      { id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 400, height: 800 },
      { id: 'card', title: 'Card', file: 'components/card.html', x: 500, y: 0, ...frame },
    ],
  }),
  'shop/components.css': css,
  'shop/components/card.html': part,
  'shop/frames/home.html': '<!doctype html>\n<html>\n  <head><link rel="stylesheet" href="../components.css" /></head>\n  <body>\n    <p>Hello</p>\n    <div class="card" data-component="card">twenty letters, about</div>\n  </body>\n</html>\n',
})

// jsdom lays nothing out. Here every letter is 8 px wide and a line 20 px high, and a component is as wide as its rule says,
// as its words, or as what it stands in, and higher by its padding.
function lays() {
  vi.spyOn(FrameView.prototype, 'box').mockImplementation(function (key) {
    const el = this.el(key)
    if (!el) return null
    const { body } = this.page
    const [, apart = 0] = /body \{ margin: (\d+)px/.exec(this.sheets.map((sheet) => sheet.text).join()) ?? []
    const [x, y] = [Number(apart), Number(apart)]
    if (key === body.key) return { x, y, width: this.width - 2 * x, height: 800 }
    if (el.style.display === 'none') return null
    const says = /\.card \{([^}]*)\}/.exec(this.sheets.at(-1).text)[1] + (value(this.page.node(key), 'style') ?? '')
    const is = (name) => new RegExp(`(?:^|[\\s;])${name}: ([^;]+)`).exec(says)?.[1].trim()
    const letters = el.textContent.trim().length * 8
    const room = parseFloat(this.el(body.key).style.width) || this.width - 2 * x
    const width = /px$/.test(is('width')) ? parseFloat(is('width')) : is('display') === 'inline-flex' ? Math.min(letters, room) : is('max-width') ? Math.min(parseFloat(is('max-width')), room) : room
    return { x, y, width, height: Math.ceil(letters / width) * 20 + 2 * (parseFloat(is('padding')) || 0) }
  })
}

beforeEach(() => {
  drawsInJsdom()
  lays()
})
afterEach(() => vi.restoreAllMocks())

describe('how a frame holds its component', () => {
  // sizes answers how a frame holds a component, and its size once the component says something else.
  async function sizes(css, frame, next, part = PART) {
    const board = await Board.open(fakeBridge(filesOf(css, frame, part)).bridge, 'shop')
    const view = new FrameView(document.body.appendChild(document.createElement('div')))
    const draw = () => (view.draw(board, 'components/card.html', { ...frame }), view)
    const sides = sidesOf(frame, draw())
    if (!next) return sides
    const draft = board.draft()
    if (next.css) draft.write('components.css', next.css)
    if (next.part) draft.write('components/card.html', next.part)
    board.show(draft)
    return [sides, fitted(frame, sides, draw()), view]
  }

  it('is as large as the component, and stays so', async () => {
    const [sides, size] = await sizes('.card { width: 384px; padding: 10px }', { width: 384, height: 40 }, { css: '.card { width: 420px; padding: 24px }' })
    expect(sides).toEqual({ width: 'as', height: 'as' })
    expect(size).toEqual({ width: 420, height: 68 })
  })

  it('is no larger than the component becomes', async () => {
    const [, size] = await sizes('.card { width: 384px; padding: 10px }', { width: 384, height: 40 }, { css: '.card { width: 200px }' })
    expect(size).toEqual({ width: 200, height: 20 })
  })

  it('breaks no words of a component that is as wide as they are', async () => {
    const css = '.card { display: inline-flex }'
    const [sides, size, view] = await sizes(css, { width: 168, height: 20 }, { part: PART.replace('about', 'about, and some more') })
    expect(sides).toEqual({ width: 'as', height: 'as' })
    expect(size).toEqual({ width: 288, height: 20 })
    // The page is left as its file has it.
    expect(view.el(view.page.body.key).hasAttribute('style')).toBe(false)
  })

  it('keeps its width for a component that takes any', async () => {
    const [sides, size] = await sizes('.card { padding: 10px }', { width: 120, height: 60 }, { part: PART.replace('about', 'about, and some more') })
    expect(sides).toEqual({ width: 'as', height: 'as' })
    expect(size).toEqual({ width: 120, height: 80 })
  })

  it('leaves the room that somebody gave it, and grows when there is none left', async () => {
    const frame = { width: 480, height: 320 }
    const [sides, size] = await sizes('.card { width: 384px }', frame, { css: '.card { width: 400px; padding: 40px }' })
    expect(sides).toEqual({ width: 'in', height: 'in' })
    expect(size).toBe(null)
    const [, more] = await sizes('.card { width: 384px }', frame, { css: '.card { width: 400px; padding: 160px }' })
    expect(more).toEqual({ width: 480, height: 340 })
  })

  it('stays where the component went past it before, and where it shows one narrower than it may be', async () => {
    const [past, size] = await sizes('.card { width: 384px }', { width: 300, height: 10 }, { css: '.card { width: 420px }' })
    expect(past).toEqual({ width: null, height: null })
    expect(size).toBe(null)
    const [narrow, higher] = await sizes('.card { max-width: 480px }', { width: 120, height: 40 }, { css: '.card { max-width: 480px; padding: 10px }' })
    expect(narrow).toEqual({ width: null, height: 'as' })
    expect(higher).toEqual({ width: 120, height: 60 })
  })

  it('counts what its page leaves around it', async () => {
    const css = 'body { margin: 8px }\n.card { width: 200px }'
    const [sides, size] = await sizes(css, { width: 216, height: 36 }, { css: css.replace('200', '240') })
    expect(sides).toEqual({ width: 'as', height: 'as' })
    expect(size).toEqual({ width: 256, height: 36 })
  })

  it('is left alone for a component that does not show', async () => {
    expect(await sizes('.card { width: 200px }', { width: 200, height: 20 }, null, PART.replace('class="card"', 'class="card" style="display: none"'))).toEqual({ width: null, height: null })
  })
})

// onBoard is a board with one component and its frame, open in the studio.
async function onBoard(css, frame) {
  const project = fakeBridge(filesOf(css, frame))
  const board = await Board.open(project.bridge, 'shop')
  const studio = new Studio({ ...project.bridge, ui: { ...project.bridge.ui, toast: async () => {} } })
  studio.board = board
  const kept = new Kept(studio, document.body.appendChild(document.createElement('div')))
  studio.canvas = Object.assign(Object.create(Canvas.prototype), { studio, kept, show() {}, look() {} })
  return { project, board, studio }
}

describe('on the board', () => {
  let project, board, studio
  const size = () => {
    const { width, height } = board.frame('card')
    return [width, height]
  }
  const open = async (css, frame) => ({ project, board, studio } = await onBoard(css, frame))
  const says = (css) => (draft) => draft.write('components.css', css)
  afterEach(() => studio.close())

  it('goes with its component in one step, and back with it', async () => {
    await open('.card { width: 384px; padding: 10px }')
    studio.act('Give it room', says('.card { width: 384px; padding: 24px }'))
    expect(size()).toEqual([384, 68])
    await board.busy
    expect(JSON.parse(project.text('shop/board.json')).frames[1]).toMatchObject({ width: 384, height: 68 })
    expect(board.steps.list.map((step) => step.title)).toEqual(['Give it room'])
    await studio.undo()
    expect([size(), board.text('components.css')]).toEqual([[384, 40], '.card { width: 384px; padding: 10px }'])
  })

  it('shows so while the change is on its way, where the component is picked', async () => {
    await open('.card { width: 384px; padding: 10px }')
    const root = () => rootOf(board.page('components/card.html')).key
    studio.pick([{ frame: 'card', key: root() }])
    studio.preview(says('.card { width: 384px; padding: 30px }'))
    expect(size()).toEqual([384, 80])
    studio.preview(says('.card { width: 384px; padding: 14px }'))
    expect(size()).toEqual([384, 48])
    studio.preview(null)
    expect(size()).toEqual([384, 40])
    // From a copy on a page it follows once the change is made.
    studio.pick([{ frame: 'home', key: null }])
    studio.preview(says('.card { width: 384px; padding: 30px }'))
    expect(size()).toEqual([384, 40])
    studio.act('More', says('.card { width: 384px; padding: 30px }'))
    expect(size()).toEqual([384, 80])
  })

  it('goes by the component itself while a variant of it is looked at', async () => {
    await open('.card { width: 384px; padding: 10px }\n.card[data-size="large"] { padding: 90px }')
    studio.pick([{ frame: 'card', key: null }])
    studio.guise = { name: 'card', attributes: { 'data-size': 'large' }, words: [] }
    const { viewOf } = Canvas.prototype
    const drawn = []
    studio.canvas.viewOf = function (id, guise) {
      if (id === 'card') drawn.push(guise)
      return viewOf.call(this, id, guise)
    }
    studio.act('Give it room', says('.card { width: 384px; padding: 24px }\n.card[data-size="large"] { padding: 90px }'))
    expect(size()).toEqual([384, 68])
    expect(new Set(drawn)).toEqual(new Set([null]))
  })

  it('is left as it is by what does not touch its component, and by its own new size', async () => {
    await open('.card { width: 384px; padding: 10px }')
    const list = (draft) => follows(draft, board.frames, () => ['components/card.html', 'components.css']).map(({ now, free }) => [now.id, ...Object.keys(free).filter((side) => free[side])])
    const draft = board.draft()
    draft.set('home', { x: 40 })
    expect(list(draft)).toEqual([])
    draft.write('frames/home.html', board.text('frames/home.html').replace('Hello', 'Hi'))
    expect(list(draft)).toEqual([])
    draft.write('components.css', board.text('components.css'))
    expect(list(draft)).toEqual([])
    draft.write('components.css', '.card { width: 100px }')
    expect(list(draft)).toEqual([['card', 'width', 'height']])
    draft.set('card', { width: 700 })
    expect(list(draft)).toEqual([['card', 'height']])
    draft.set('card', { height: 500 })
    expect(list(draft)).toEqual([])
    studio.act('Make room', (own) => (own.set('card', { width: 700, height: 500 }), says('.card { width: 100px }')(own)))
    expect(size()).toEqual([700, 500])
  })

  it('is as large as the component again with a key', async () => {
    await open('.card { width: 384px; padding: 10px }', { width: 700, height: 500 })
    studio.pick([{ frame: 'card', key: null }])
    fitHeight(studio)
    expect(size()).toEqual([384, 40])
    expect(ownSize(board.frame('card'), studio.canvas.viewOf('card'))).toEqual({ width: 384, height: 40 })
  })

  // The copy on the page is wider than the component by itself, as a button often is that somebody made as wide as another.
  it('is as large as the component by itself from the start, and as wide as a copy where it takes any width', async () => {
    const shown = async (css) => {
      await open(css)
      studio.pick([{ frame: 'card', key: null }])
      remove(studio)
      expect(board.frames.map(({ id }) => id)).toEqual(['home'])
      edit(studio, 'card')
      const { title, width, height } = board.frame('component-card')
      return [title, width, height]
    }
    expect(await shown('.card { width: 120px; padding: 10px }')).toEqual(['Component: card', 120, 60])
    studio.close()
    expect(await shown('.card { padding: 10px }')).toEqual(['Component: card', 400, 40])
  })

  it('is as wide as the pages of the board where it is a part of one and has no copy, and else as a phone', () => {
    const frames = [{ id: 'card', file: 'components/card.html', width: 90 }, { id: 'home', file: 'frames/home.html', width: 1440, height: 900 }]
    expect(['header', 'footer', 'button', 'div'].map((tag) => aloneIn({ frames }, { tag }))).toEqual([1440, 1440, 390, 390])
    expect(aloneIn({ frames: [] }, { tag: 'nav' })).toBe(1280)
  })

  it('goes by the name of its component on the canvas, and another one there renames the component', async () => {
    await open('.card { width: 384px }')
    const label = () => {
      const el = document.createElement('div')
      studio.canvas.stage = { at: { zoom: 1 }, view: (x, y) => ({ x, y }) }
      studio.canvas.el = document.createElement('div')
      render(studio.canvas.label(board.frames[1]), el)
      return [el.querySelector('button > span').textContent, el.querySelector('fd-icon')?.getAttribute('name')]
    }
    expect(label()).toEqual(['Card', 'component']) // the name that somebody gave this frame
    callFrame(studio, board.frame('card'), 'Component: card')
    expect(label()).toEqual(['card', 'component'])
    expect(callFrame(studio, board.frame('card'), ' card ')).toBe(undefined)
    callFrame(studio, board.frame('card'), 'Tea card')
    expect(label()).toEqual(['tea-card', 'component'])
    expect(board.frame('card')).toMatchObject({ title: 'Component: tea-card', file: 'components/tea-card.html' })
    expect(board.text('frames/home.html')).toContain('data-component="tea-card"')
    callFrame(studio, board.frame('home'), 'Start')
    expect(board.frame('home').title).toBe('Start')
    // Put away, the component is still there for its copies; a page goes with its frame.
    studio.pick([{ frame: 'card', key: null }])
    remove(studio)
    expect(board.text('components/tea-card.html')).toContain('class="card"')
    studio.pick([{ frame: 'home', key: null }])
    remove(studio)
    expect(board.text('frames/home.html')).toBe(null)
    await board.busy
    expect(board.steps.list.map(({ title }) => title)).toEqual(['Rename Card', 'Rename card to tea-card', 'Rename Home', 'Put the frame of tea-card away', 'Delete Start'])
  })

  it('stands for its component: a look said of it is the component’s', async () => {
    await open('.card { width: 384px; padding: 10px }')
    studio.pick([{ frame: 'card', key: null }])
    expect(studio.styled.map(({ node }) => value(node, 'class'))).toEqual(['card'])
    studio.pick([{ frame: 'home', key: null }])
    expect(studio.styled.map(({ node }) => node.tag)).toEqual(['body'])
  })
})

describe('its edges', () => {
  let studio, board, project
  const size = () => [board.frame('card').x, board.frame('card').width, board.frame('card').height]
  const css = () => board.text('components.css')
  async function open(css, frame) {
    ;({ studio, board, project } = await onBoard(css, frame))
    studio.pick([{ frame: 'card', key: null }])
  }
  const sized = (box) => studio.act('Resize it', (draft) => sizer(studio, board.frame('card'))(draft, box))
  afterEach(() => studio.close())

  it('are the component’s: it gets the size, and the frame goes with it', async () => {
    await open('.card { width: 384px; padding: 10px }')
    sized({ x: 480, y: 0, width: 420, height: 40 })
    expect(css()).toContain('width: 420px')
    expect(size()).toEqual([480, 420, 40])
    await board.busy
    expect(JSON.parse(project.text('shop/board.json')).frames[1]).toMatchObject({ x: 480, width: 420, height: 40 })
  })

  it('are the frame’s alone for a component that takes any width, which gets higher as it narrows', async () => {
    await open('.card { padding: 10px }', { width: 200, height: 40 })
    sized({ width: 100, height: 40 })
    expect(css()).toBe('.card { padding: 10px }')
    expect(size()).toEqual([500, 100, 60])
    await studio.undo()
    expect(size()).toEqual([500, 200, 40])
  })

  it('are the frame’s alone where it has more room than the component', async () => {
    await open('.card { width: 384px }', { width: 700, height: 500 })
    sized({ width: 600, height: 500 })
    expect(css()).toBe('.card { width: 384px }')
    expect(size()).toEqual([500, 600, 500])
  })

  it('go by the keys, too', async () => {
    await open('.card { width: 384px; padding: 10px }')
    grow(studio, 10, 0)
    expect(css()).toContain('width: 394px')
    expect(size()).toEqual([500, 394, 40])
  })

  it('shows and takes the size of the component in the pane', async () => {
    await open('.card { width: 384px; padding: 10px }')
    const el = document.body.appendChild(document.createElement('div'))
    const inspector = new Inspector(studio, el, { components: () => '', board: () => '' })
    inspector.draw()
    const field = (name) => el.querySelector(`fd-number[label="${name}"]`)
    expect([...el.querySelectorAll('h3')].map((one) => one.textContent.trim())).toContain('Place and size')
    expect(['X', 'Y', 'W', 'H'].map((name) => field(name).value)).toEqual([500, 0, 384, 40])
    expect(el.querySelector('fd-select[label="Size"]')).toBe(null)
    expect(el.textContent).not.toContain('another size')
    // It is as large as the component, so there is nothing to press for that.
    expect(el.querySelector('[aria-label="As large as the component"]')).toBe(null)
    field('W').dispatchEvent(new CustomEvent('change', { detail: { value: 300 } }))
    expect(css()).toContain('width: 300px')
    expect(size()).toEqual([500, 300, 40])
    field('X').dispatchEvent(new CustomEvent('change', { detail: { value: 520 } }))
    expect(size()).toEqual([520, 300, 40])
  })

  it('leaves the component itself, picked in it, to say its size alone: where it stands is each copy’s to say', async () => {
    await open('.card { width: 384px; padding: 10px }')
    const el = document.body.appendChild(document.createElement('div'))
    const inspector = new Inspector(studio, el, { components: () => '', board: () => '' })
    const { board } = studio
    const root = elements(board.page('components/card.html').body)[0]
    studio.pick([{ frame: 'card', key: root.key }])
    inspector.draw()
    const heads = [...el.querySelectorAll('h3')].map((one) => one.textContent.trim())
    expect(heads).toContain('Size')
    expect(heads).not.toContain('Place and size')
    expect(['X', 'Y', 'W', 'H'].map((name) => el.querySelector(`fd-number[label="${name}"]`)?.value)).toEqual([undefined, undefined, 384, 40])
  })

  it('shows and takes the width of the frame in the pane, for a component that takes any', async () => {
    await open('.card { padding: 10px }', { width: 200, height: 40 })
    const el = document.body.appendChild(document.createElement('div'))
    const inspector = new Inspector(studio, el, { components: () => '', board: () => '' })
    inspector.draw()
    const [wide] = el.querySelectorAll('fd-number[label="W"]')
    expect([wide.value, el.querySelector('fd-select[label="How it gets its width"]').value]).toEqual([200, 'fill'])
    wide.dispatchEvent(new CustomEvent('change', { detail: { value: 100 } }))
    expect([css(), size()]).toEqual(['.card { padding: 10px }', [500, 100, 60]])
  })
})

describe('what is still to be drawn', () => {
  it('is let go when the board closes in the middle of it', async () => {
    const { studio } = await onBoard('.card { width: 384px }')
    const { kept } = studio.canvas
    const failed = vi.fn()
    const later = []
    vi.stubGlobal('requestIdleCallback', (work) => later.push(work))
    vi.stubGlobal('cancelIdleCallback', () => {})
    const [frame] = studio.board.frames
    kept.meet(frame)
    kept.pictured = []
    kept.order = [frame.id]
    kept.goOn()
    expect([kept.waiting, later.length]).toEqual([true, 1])
    studio.board = null
    await later.shift()().catch(failed)
    expect([failed.mock.calls, kept.waiting]).toEqual([[], false])
    vi.unstubAllGlobals()
  })
})

describe('from an AI', () => {
  // The check asks for the colours that show.
  beforeEach(() => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) }))

  it('goes with its component, too', async () => {
    const { use, text, steps } = deskOf(filesOf('.card { width: 384px; padding: 10px }'))
    await use('change', { board: 'shop', frame: 'component:card', changes: [{ element: '.card', style: { padding: '24px' } }] })
    expect(text('components.css')).toContain('padding: 24px')
    expect(JSON.parse(text('board.json')).frames[1]).toMatchObject({ width: 384, height: 68 })
    expect(await steps()).toHaveLength(1)
  })

  it('is not asked to make the frame of a small component as high as a page', async () => {
    const { use, text } = deskOf(filesOf('.card { width: 384px }', { width: 384, height: 20 }))
    const said = await use('change', { board: 'shop', frame: 'card', changes: [{ element: '.card', text: 'Hi' }] })
    expect(said).toContain('Hi')
    expect(said).not.toContain('px high')
    expect(JSON.parse(text('board.json')).frames[1]).toMatchObject({ width: 384, height: 20 })
    // One that shows less than all of it is told of, and fitted when asked.
    await use('set_frame', { board: 'shop', frame: 'card', height: 16 })
    const more = await use('change', { board: 'shop', frame: 'card', changes: [{ element: '.card', text: 'Hello' }] })
    expect(more).toContain('The page is 20 px high and the frame shows 16 of it')
    await use('set_frame', { board: 'shop', frame: 'card', height: 'fit' })
    expect(JSON.parse(text('board.json')).frames[1]).toMatchObject({ width: 384, height: 20 })
  })
})
