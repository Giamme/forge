// The page of a design system: its list, what is changed on it and taken back there, on other boards too, a component to try, and
// the whole of it as one file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { only } from '../../../internal/extensions/builtin/design/doc/leaflet.js'
import { Book } from '../../../internal/extensions/builtin/design/view/book.js'
import { leaflet } from '../../../internal/extensions/builtin/design/view/leaflet.js'
import { Pane } from '../../../internal/extensions/builtin/design/view/pane.js'
import { Studio } from '../../../internal/extensions/builtin/design/view/studio.js'
import { boardsOf } from '../../../internal/extensions/builtin/design/doc/board.js'
import '../../../internal/extensions/kit/controls.js'
import { drawsInJsdom } from './design-desk.js'
import { fakeBridge } from './fake-bridge.js'

const page = (sheets, body, own = '') => `<!doctype html>\n<html lang="en">\n  <head>\n${sheets.map((sheet) => `    <link rel="stylesheet" href="${sheet}" />\n`).join('')}    <style>${own}</style>\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const OWN = ['../tokens.css', '../components.css']
const THEIRS = ['../../../system/tokens.css', '../../../system/components.css', '../tokens.css']
const board = (name) => JSON.stringify({ forge_design_board: 1, name, system: true, tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 390, height: 800 }] })
const FILES = {
  'design/system/board.json': JSON.stringify({ forge_design_board: 1, kind: 'system', name: 'Harbour', tokens: 'tokens.css', frames: [] }),
  'design/system/tokens.css': `:root {
  --paper: #ffffff;
  --ink: #111111; /* Words */
  --accent: #2f5fd0;
  --gap: 16px;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #111111;
    --ink: #eeeeee;
  }
}
`,
  'design/system/components.css': `.button {
  background: var(--accent);
  color: var(--paper);
}
.button[data-kind="quiet"] {
  background: none;
}
.button:hover {
  opacity: 0.9;
}
.nobody {
  color: red;
}
`,
  'design/system/components/button.html': page(OWN, '<button class="button" onclick="alert(1)">Go <img src="../assets/leaf.svg" alt="" /></button><script>alert(2)</script>'),
  'design/system/components/note.html': page(OWN, '<p class="note">Slow</p>'),
  'design/boards/shop/board.json': board('Shop'),
  'design/boards/shop/tokens.css': '',
  'design/boards/shop/frames/home.html': page(THEIRS, '<main><p class="lead">Tea for a slow morning</p><button class="button" data-component="button">Pay</button></main>', '.lead { color: #2f5fd0; margin: var(--gap); }'),
  'design/boards/till/board.json': board('Till'),
  'design/boards/till/tokens.css': '',
  'design/boards/till/frames/home.html': page(THEIRS, '<main><button class="button" data-component="button" style="padding: 3px">Pay</button></main>', 'main { padding: var(--gap); }'),
}

let project
let studio
let book
let el
const shown = () => el.querySelector('.leaf h2').textContent
const entries = () => Object.fromEntries([...el.querySelectorAll('.entry')].map((one) => [one.dataset.id ?? one.textContent, one]))
const button = (words, inside = el) => [...inside.querySelectorAll('button')].find((key) => key.textContent.includes(words))
const key = (name, at = document.body, more = {}) => at.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more }))
const settled = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve))
  await studio.board.busy
  studio.draw()
  studio.now()
}
const until = (test) => vi.waitFor(() => {
  studio.draw()
  studio.now()
  if (!test()) throw new Error('not yet')
}, { timeout: 4000 })
const shop = () => project.text('design/boards/shop/frames/home.html')

beforeEach(async () => {
  drawsInJsdom()
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} })
  HTMLElement.prototype.scrollIntoView = () => {}
  HTMLElement.prototype.showPopover = function () { this.dataset.opened = true }
  HTMLElement.prototype.hidePopover = function () { delete this.dataset.opened }
  project = fakeBridge(FILES, { rooted: true })
  const toast = vi.fn(async () => {})
  studio = new Studio({ ...project.bridge, ui: { ...project.bridge.ui, toast } })
  studio.project = { id: 'p1', name: 'tea', root: '/tea' }
  studio.canvas = { el: document.createElement('div'), viewOf: () => null, usesOf: () => null, show: vi.fn(), boxOf: () => null, oncopy: vi.fn() }
  studio.covered = true // no frame is measured here
  studio.boards = await boardsOf(studio.own)
  await studio.open('design/system')
  document.body.append(Object.assign(document.createElement('fd-popover'), { id: 'token' }))
  const under = document.body.appendChild(document.createElement('div'))
  el = document.body.appendChild(document.createElement('div'))
  book = new Book(studio, el, under, { pane: new Pane(studio) })
  studio.paint = () => book.draw()
  studio.draw = () => {}
  document.addEventListener('keydown', press)
  book.show('start')
  await until(() => studio.users.isWhole)
})
const press = (event) => book.at && book.press(event)
afterEach(() => {
  document.removeEventListener('keydown', press)
  book.close()
  studio.close()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('its list', () => {
  it('has the kinds of tokens and the components, and is gone through with the arrows', () => {
    expect(Object.keys(entries())).toEqual(['start', 'color', 'type', 'space', 'radius', 'component button', 'component note', 'health'])
    // Copies on both boards that use it.
    expect(entries()['component button'].querySelector('small').textContent).toBe('2')
    key('ArrowDown', entries().start)
    expect([shown(), document.activeElement.dataset.id]).toEqual(['Colours', 'color'])
    key('End', entries().color)
    expect(shown()).toBe('Health')
    key('ArrowUp', document.body, { altKey: true })
    expect(shown()).toBe('note')
  })
  it('finds a token by what is said of it, and Enter opens it', () => {
    book.find = 'words'
    studio.now()
    expect(Object.keys(entries())).toEqual(['ink'])
    book.enter()
    expect([shown(), document.getElementById('token').textContent.includes('ink')]).toEqual(['Colours', true])
  })
})

describe('what is changed on it', () => {
  it('is a step of the design system that is taken back there', async () => {
    book.show('component button')
    const words = el.querySelector('textarea')
    words.value = 'The one thing to do'
    words.dispatchEvent(new Event('change'))
    await settled()
    expect(project.text('design/system/components.json')).toContain('The one thing to do')
    key('z', document.body, { ctrlKey: true })
    await settled()
    expect(project.text('design/system/components.json') ?? '').not.toContain('The one thing to do')
  })
  it('is a step on another board where something is mended there, and that is taken back here as well', async () => {
    book.show('health')
    await until(() => button('Say --accent'))
    button('Say --accent').click()
    await until(() => shop().includes('.lead { color: var(--accent)'))
    expect(studio.board.undoes).toBe(null)
    // In the order in which it was done: the design system's own step is the later one.
    studio.act('Say of the accent', (draft) => draft.set(null, { about: 'Calm' }))
    await settled()
    expect(book.nextTurn(true)).toBe('here')
    await book.turn(true)
    expect(book.nextTurn(true)).toBe('there')
    await book.turn(true)
    expect(shop()).toContain('.lead { color: #2f5fd0')
    expect(book.nextTurn(false)).toBe('there')
    await book.turn(false)
    expect(shop()).toContain('.lead { color: var(--accent)')
    expect(book.nextTurn(false)).toBe('here')
  })
  it('ends what could have been done again, as with one list of steps', async () => {
    studio.act('Say what it is about', (draft) => draft.set(null, { about: 'Calm' }))
    await settled()
    await book.turn(true)
    expect(book.nextTurn(false)).toBe('here')
    await studio.users.change(studio.users.all[0], 'Another title', (draft) => draft.set('home', { title: 'Start' }))
    expect(book.nextTurn(false)).toBe(null)
  })
})

describe('the page of a component', () => {
  it('gives the copy as code', () => {
    book.show('component button')
    button('Copy it as React').click()
    const [text] = studio.canvas.oncopy.mock.calls.at(-1)
    expect(text).toMatch(/export function Button\(\) \{[\s\S]*<button className=\{styles\.button\}>\s*Go\b/)
    expect(text).toContain('.button:hover {')
    button('Copy it as Vue').click()
    expect(studio.canvas.oncopy.mock.calls.at(-1)[0]).toContain('<template>')
  })
  it('has a copy to try, of which nothing is written', async () => {
    book.show('component button')
    const { turns } = studio.board
    const kind = el.querySelector('.try fd-select')
    kind.value = kind.options.find(({ title }) => title === 'Quiet').value
    kind.dispatchEvent(new CustomEvent('change', { detail: { value: kind.value } }))
    studio.now()
    expect(el.querySelector('pre').textContent).toContain('data-kind="quiet"')
    expect([studio.board.turns, project.text('design/system/components/button.html').includes('data-kind')]).toEqual([turns, false])
    // It is begun anew.
    el.querySelector('.try h3 button').click()
    studio.now()
    expect(el.querySelector('pre').textContent).not.toContain('data-kind="quiet"')
  })
  it('says where its copies are on every board, and which of them look otherwise', async () => {
    studio.ongo = vi.fn()
    book.show('component button')
    await until(() => el.textContent.includes('1 copy looks otherwise'))
    expect([...el.querySelectorAll('.places h4 span')].map((one) => one.textContent).sort()).toEqual(['Shop', 'Till'])
    el.querySelector('.places .row.tall').click()
    expect(studio.ongo.mock.lastCall[0]).toBe('till')
    expect(studio.ongo.mock.lastCall[1].file).toBe('frames/home.html')
  })
})

it('says that what it shows is an earlier version, and leads back to how it is now', async () => {
  book.show('color')
  expect(el.querySelector('.was')).toBeNull()
  const tokens = project.text('design/system/tokens.css')
  studio.lookAt({ title: 'Before', at: '', by: '', files: { 'board.json': project.text('design/system/board.json'), 'tokens.css': tokens.replace(/--accent: [^;]*/, '--accent: #b00020') } })
  book.fresh()
  expect(el.querySelector('.was').textContent).toContain('Before')
  expect(el.querySelector('.leaf').textContent).toContain('#b00020')
  button('Back to now').click()
  book.fresh()
  expect(el.querySelector('.was')).toBeNull()
  expect(el.querySelector('.leaf').textContent).not.toContain('#b00020')
})

describe('as one file', () => {
  it('has the tokens and the components as they look, and asks for nothing and runs nothing', async () => {
    const fetched = vi.fn(async () => new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))
    vi.stubGlobal('fetch', fetched)
    const text = await leaflet(studio, studio.board, 'Tea for a slow morning')
    const doc = new DOMParser().parseFromString(text, 'text/html')
    expect([...doc.querySelectorAll('section h3')].map((one) => one.textContent.trim())).toEqual(['Colours', 'Spacing', 'button', 'note'])
    expect(text).toContain('prefers-color-scheme')
    expect(text).not.toMatch(/<script|onclick|alert\(/i)
    // Every picture stands in it.
    expect([...text.matchAll(/<img[^>]*src="([^"]*)"/g)].map(([, src]) => src.slice(0, 26))).toEqual(expect.arrayContaining(['data:image/svg+xml;base64,']))
    expect(text).not.toMatch(/(src|href)="(?!data:|#)/)
    expect(doc.querySelector('meta[http-equiv]').content).toContain("default-src 'none'")
  })
  it('has each drawing keep what it points at: its paint, and the field of its label', async () => {
    const { board } = studio
    const file = 'components/button.html'
    board.texts.set(file, board.text(file).replace(/>([^<>]*)<\/button>/, '><svg><linearGradient id="g"></linearGradient><path fill="url(#g)"></path></svg><label for="who">Who</label><input id="who"><i id="loose"></i></button>'))
    const text = await leaflet(studio, board, 'Tea')
    const doc = new DOMParser().parseFromString(text, 'text/html')
    const roots = [...doc.querySelectorAll('template')].map((one) => one.content).filter((root) => root.querySelector('linearGradient'))
    expect(roots.length).toBeGreaterThan(0)
    for (const root of roots) {
      const drawings = [...root.querySelectorAll('.button')]
      expect(drawings.length).toBeGreaterThan(1)
      for (const one of drawings) {
        expect(one.querySelector('path').getAttribute('fill')).toBe(`url(#${one.querySelector('linearGradient').id})`)
        expect(one.querySelector('label').htmlFor).toBe(one.querySelector('input').id)
      }
      expect(new Set(drawings.map((one) => one.querySelector('linearGradient').id)).size).toBe(drawings.length)
    }
  })
  it('has of the rules only those that find something, with the page’s own elements by other names', () => {
    const css = only('html { color: red } .card { color: blue } .gone { color: green } @media print { .gone { top: 0 } } .card[data-design~="hover"] { animation: turn 1s } @keyframes turn { from { opacity: 0 } } @keyframes other { from { opacity: 1 } }', (selector) => !selector.includes('gone'))
    expect(css).toContain('design-html {')
    expect(css).toContain('.card:hover {')
    expect(css).toContain('@keyframes turn')
    expect(css).not.toMatch(/gone|other|@media/)
  })
})
