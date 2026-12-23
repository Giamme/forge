import { vi } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { elements, value, walk } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { Canvas } from '../../../internal/extensions/builtin/design/view/canvas.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'
import { Studio } from '../../../internal/extensions/builtin/design/view/studio.js'
import { fakeBridge } from './fake-bridge.js'

// What a browser says of the style of an element that nobody gave any.
const FIRST = {
  display: 'block', position: 'static', float: 'none', direction: 'ltr', visibility: 'visible', boxSizing: 'border-box',
  width: '0px', height: '0px', minWidth: '0px', minHeight: '0px', maxWidth: 'none', maxHeight: 'none', left: 'auto', top: 'auto', right: 'auto', bottom: 'auto',
  flexDirection: 'row', flexWrap: 'nowrap', flexGrow: '0', flexShrink: '1', flexBasis: 'auto', alignSelf: 'auto', justifySelf: 'auto', alignItems: 'normal', justifyItems: 'legacy',
  gridTemplateColumns: 'none', gridAutoFlow: 'row', marginLeft: '0px', marginTop: '0px',
  paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px', borderLeftWidth: '0px', borderRightWidth: '0px', borderTopWidth: '0px', borderBottomWidth: '0px',
  color: 'rgb(0, 0, 0)', fontSize: '16px', fontWeight: '400', overflowX: 'visible', overflowY: 'visible', textOverflow: 'clip', webkitLineClamp: 'none',
}

const page = (body, css = '') => `<!doctype html>\n<html lang="en">\n  <head>\n    <link rel="stylesheet" href="../tokens.css" />\n    <style>\n${css}    </style>\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`

// boardOf is a board of pages in memory: pages {name: [what is in its body, its own rules]}.
export async function boardOf(pages, files = {}) {
  const names = Object.keys(pages)
  const project = fakeBridge({
    'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: names.map((id, i) => ({ id, title: id, file: `frames/${id}.html`, x: i * 500, y: 0, width: 400, height: 800 })) }),
    'shop/tokens.css': ':root { --ink: #222; }\n',
    ...Object.fromEntries(names.map((id) => [`shop/frames/${id}.html`, page(...pages[id])])),
    ...files,
  })
  return { project, board: await Board.open(project.bridge, 'shop') }
}

// drawnFrame is a frame drawn in jsdom, which lays nothing out: styles {id: {...}} and boxes {id: [x, y, width,
// height]} say what a browser would of an element, by its id or its tag. The others lie one below the other, and
// what is hidden has no box.
export function drawnFrame(board, name, { styles = {}, boxes = {} } = {}) {
  const { file, width, height } = board.frame(name)
  const view = new FrameView(document.body.appendChild(document.createElement('div')))
  view.draw(board, file, { width, height, scheme: 'light' })
  const of = (from, key) => {
    const node = view.page.node(key)
    return from[value(node, 'id')] ?? from[node.tag]
  }
  view.style = (key) => (view.el(key) ? { ...FIRST, ...of(styles, key) } : null)
  view.hint = (key) => ({ ...view.style(key), ...of(styles, key)?.hint })
  view.shows = (key, name) => view.style(key)?.[name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase())] ?? ''
  const order = [...view.page.keys.keys()]
  view.box = (key) => {
    if (view.style(key)?.display === 'none') return null
    const [x, y, wide, high] = of(boxes, key) ?? [0, order.indexOf(key) * 30, 100, 24]
    return { x, y, width: wide, height: high }
  }
  view.laid = (key) => elements(view.page.node(key)).map((node) => view.box(node.key)).filter(Boolean)
  view.lines = (key) => [view.box(key)].filter(Boolean) // the words fill the box of what holds them
  const key = (name) => [...walk(view.page.root)].find((n) => n.type === 'element' && (value(n, 'id') === name || n.tag === name)).key
  return { view, key }
}

// studioOf is a board open in the studio, with a canvas that draws a frame as said has it: {frame: {styles, boxes}}.
// key names an element by its id or its tag, pick picks some.
export async function studioOf(pages, said = {}, files = {}) {
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} }) // jsdom has none: a component's picture is not drawn
  const { project, board } = await boardOf(pages, files)
  const studio = new Studio({ ...project.bridge, ui: { ...project.bridge.ui, toast: async () => {}, copy: async () => {} } })
  studio.board = board
  const viewOf = (id) => Object.assign(drawnFrame(board, id, said[id]).view, { reaches: () => studio.reachOf(id) })
  studio.canvas = { el: document.createElement('div'), viewOf, usesOf: () => null, stage: { place: null }, show() {}, look() {}, back() {} }
  const key = (name, frame = 'home') => [...walk(board.page(board.frame(frame).file).root)].find((n) => n.type === 'element' && (value(n, 'id') === name || n.tag === name)).key
  const pick = (names, frame = 'home') => studio.pick(names.map((name) => ({ frame, key: name && key(name, frame) })))
  const text = async (frame = 'home') => (await board.busy, project.text(`shop/${board.frame(frame).file}`))
  return { studio, board, project, key, pick, text, said }
}

// handsOn puts the canvas itself under the studio of studioOf, at its real size, where nothing is drawn but what a test
// asks for: pull(handle, x, y, keys) is a pull from a handle by so many pixels.
export function handsOn(it) {
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const { studio } = it
  const el = Object.assign(document.createElement('div'), { setPointerCapture() {} })
  Object.defineProperties(el, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
  const { viewOf, usesOf } = studio.canvas
  const canvas = Object.assign(Object.create(Canvas.prototype), {
    el, studio, viewOf, usesOf, layer: document.createElement('div'), reach: () => false, within: true, asked: null,
    stage: { at: { zoom: 1 }, view: (x, y) => ({ x, y }), world: ({ clientX: x, clientY: y }) => ({ x, y }) },
  })
  const event = (type, x, y, keys = {}) => Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, ...keys }), { pointerId: 1 })
  async function pull(handle, x, y, keys = {}) {
    handle.dispatchEvent(event('pointerdown', 100, 100))
    el.dispatchEvent(event('pointermove', 100 + x, 100 + y, keys))
    el.dispatchEvent(event('pointerup', 100 + x, 100 + y, keys))
    await studio.board.busy
  }
  studio.canvas = canvas
  return Object.assign(it, { canvas, event, pull })
}
