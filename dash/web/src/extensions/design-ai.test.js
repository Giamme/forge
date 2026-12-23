// The tools an AI has in Design: what they write into a board's files and what they tell. jsdom lays nothing
// out, so what they measure and photograph is tried in a browser (e2e/extensions.mjs).
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/design/ai/desk.js'
import { leftOut, partsOf, valuesOf } from '../../../internal/extensions/builtin/design/ai/change.js'
import { toolsOf } from '../../../internal/extensions/builtin/design/ai/tools.js'
import manifest from '../../../internal/extensions/builtin/design/forge-extension.json'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

const HOME = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Home</title>
    <link rel="stylesheet" href="../tokens.css" />
    <style>
      .card { padding: 16px; color: #222 }
      .title { font-size: 20px }
    </style>
  </head>
  <body>
    <header class="bar"><a href="cart.html">Bag</a></header>
    <main>
      <div class="card"><b class="title">One</b></div>
      <div class="card"><b class="title">Two</b></div>
      <button class="go" type="button"><svg viewBox="0 0 1 1"></svg> Go</button>
    </main>
  </body>
</html>
`
const CART = HOME.replace('Home', 'Cart').replace('cart.html', 'home.html').replace(/<main>[\s\S]*<\/main>/, '<main><p class="total">12 €</p></main>')

let project
let sent
let call
let tools
const text = (path) => project.text(`shop/${path}`)
const steps = async () => (await project.bridge.store.get({ key: 'steps:shop', scope: 'project' })).value.list.map((step) => `${step.by}: ${step.title}`)

beforeAll(() => {
  // What a frame is drawn with, and jsdom lacks.
  vi.stubGlobal('CSSStyleSheet', class { replaceSync() {} })
  vi.stubGlobal('CSS', { supports: (name, value) => value !== 'blurple' })
  Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', { get() { return this.adopted ?? [] }, set(list) { this.adopted = list }, configurable: true })
  document.adoptedStyleSheets = []
})

beforeEach(() => {
  project = fakeBridge({
    'shop/board.json': `${JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', start: 'home', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 1280, height: 800 }, { id: 'cart', title: 'Bag', file: 'frames/cart.html', x: 1400, y: 0, width: 1280, height: 800 }] }, null, 2)}\n`,
    'shop/tokens.css': ':root {\n  --ink: #222;\n}\n',
    'shop/frames/home.html': HOME,
    'shop/frames/cart.html': CART,
  })
  sent = []
  call = { ...project.bridge, by: 'Claude Code', project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, bus: { send: async (message) => void sent.push(message) }, ui: { open: vi.fn(async () => {}) } }
  tools = toolsOf(new Desk(document.body), { picture: async (blob) => ({ type: 'image', data: blob }) })
})
const use = (name, input = {}) => tools[name](input, call)

describe('the manifest', () => {
  it('has a tool for each handler, and a board to say in each that works on one', () => {
    expect(Object.keys(manifest.tools).sort()).toEqual(Object.keys(tools).sort())
    const without = Object.keys(manifest.tools).filter((name) => !manifest.tools[name].input?.properties.board)
    expect(without.sort()).toEqual(['boards', 'icons', 'new_board', 'selection'])
  })
})

describe('a board', () => {
  it('is the one that is named, the one the person has open, or the only one', async () => {
    expect(await use('boards')).toBe('- shop "Shop": 2 frames')
    expect(await use('read')).toContain('- home "Home": 1280×800 at 0,0, frames/home.html, where the prototype starts, leads to cart')
    project.put('other/board.json', '{ "frames": [] }')
    await expect(use('read')).rejects.toThrow('Say which board: other, shop.')
    await project.bridge.store.set({ key: 'picked', scope: 'project', value: { board: 'shop', items: [] } })
    expect(await use('read')).toContain('Shop (design/boards/shop), which the user has open in the app')
    expect(await use('boards')).toContain('- shop "Shop": 2 frames, the one the user has open')
    await expect(use('read', { board: 'nope' })).rejects.toThrow('There is no board nope. The boards are other, shop.')
  })
  it('is made with tokens, those of another when that is said, and has no frame yet', async () => {
    serveFiles()
    expect(await use('new_board', { title: 'Check out', about: 'Paying' })).toContain('The board check-out is made')
    expect(JSON.parse(project.text('check-out/board.json'))).toMatchObject({ name: 'Check out', about: 'Paying', frames: [] })
    expect(project.text('check-out/tokens.css')).toMatch(/--accent: #\w+;/)
    await use('new_board', { title: 'Like it', tokens_from: 'shop' })
    expect(project.text('like-it/tokens.css')).toBe(text('tokens.css'))
  })
  it('works on one thing at a time', async () => {
    await Promise.all([1, 2, 3].map((n) => use('write', { frame: 'cart', element: 'main', html: `<p>${n}</p>` })))
    expect(text('frames/cart.html')).toMatch(/<p>1<\/p>\s*<p>2<\/p>\s*<p>3<\/p>/)
    expect(await steps()).toEqual(['Claude Code: Add to Bag', 'Claude Code: Add to Bag', 'Claude Code: Add to Bag'])
  })
})

describe('reading', () => {
  it('calls each element by a selector that finds it, and folds rows of like things', async () => {
    await use('copy', { frame: 'home', element: '.card:nth-of-type(2)', times: 2 })
    const said = await use('read', { frame: 'home' })
    expect(said).toContain('  .bar header · not shown\n    a "Bag" · not shown, type 16/400, leads to cart')
    expect(said).toContain('    .card:nth-of-type(2) div · not shown\n      > .title b "Two" · not shown')
    expect(said).toContain('    .card:nth-of-type(4) "Two" · not shown, like those before it')
    expect(await use('read', { frame: 'home', element: '.go', as: 'html' })).toBe('<button class="go" type="button"><svg viewBox="0 0 1 1"></svg> Go</button>')
    expect(await use('read', { frame: 'home', element: '.card:nth-of-type(1)', as: 'styles' })).toContain('the page: .card { padding: 16px; color: #222 }, for 4 elements')
  })
  it('finds elements by what they say, and tells what is near a selector that finds nothing', async () => {
    expect(await use('find', { words: '12' })).toBe('cart: .total p "12 €" · not shown, type 16/400')
    expect(await use('find', { selector: '.card' })).toBe('home: .card:nth-of-type(1) div · not shown\nhome: .card:nth-of-type(2) div · not shown')
    expect(await use('find', { words: 'nowhere' })).toBe('Nothing on shop says "nowhere".')
    await expect(use('read', { frame: 'home', element: '.titel' })).rejects.toThrow('Nothing in home fits .titel. Near it are .title.')
    await expect(use('read', { frame: 'hom' })).rejects.toThrow('There is no frame hom on shop. The frames are home, cart.')
  })
  it('gives what the person picked', async () => {
    expect(await use('selection')).toBe('The user has no board open.')
    await project.bridge.store.set({ key: 'picked', scope: 'project', value: { board: 'shop', items: [{ frame: 'home', element: '.go', name: 'Go' }, { frame: 'gone' }] } })
    expect(await use('selection')).toBe('Picked on the board shop:\nin home: .go button "Go" · not shown\n<button class="go" type="button"><svg viewBox="0 0 1 1"></svg> Go</button>')
  })
})

describe('writing', () => {
  it('puts HTML where it is said, its styles into the page, and leaves out what would run', async () => {
    const said = await use('write', { frame: 'cart', element: '.total', where: 'before', html: '<style>.row { color: var(--ink) }</style><p class="row" onclick="x()">Tea</p><script>x()</script>', css: '.row { gap: var(--none) }' })
    expect(text('frames/cart.html')).toContain('<main><p class="row">Tea</p><p class="total">12 €</p></main>')
    expect(text('frames/cart.html')).toMatch(/\.row \{\s*color: var\(--ink\);\s*gap: var\(--none\);?\s*\}/)
    expect(said).toContain('.row p "Tea"')
    expect(said).toContain('No token is called --none: set_tokens makes it.')
    expect(said).toContain('Left out: scripts and event handlers.')
    expect(sent.at(-1)).toMatchObject({ topic: 'done', data: { project: 'p1', board: 'shop', by: 'Claude Code', title: 'Add to Bag', marks: [{ frame: 'cart', refs: ['.row'] }] } })
  })
  it('writes a page anew, or what is in it', async () => {
    await use('write', { frame: 'cart', where: 'replace', html: '<h1>New</h1>\n<p>One</p>' })
    expect(text('frames/cart.html')).toContain('  <body>\n    <h1>New</h1>\n    <p>One</p>\n  </body>')
    await use('write', { frame: 'cart', where: 'replace', html: '<!doctype html>\n<html><body><i>Whole</i></body></html>\n', title: 'Start over' })
    expect(text('frames/cart.html')).toBe('<!doctype html>\n<html><body><i>Whole</i></body></html>\n')
    expect(await steps()).toEqual(['Claude Code: Write Bag', 'Claude Code: Start over'])
    await expect(use('write', { frame: 'cart', element: 'i', html: '<!doctype html><p>' })).rejects.toThrow('A whole page takes the place')
    await expect(use('write', { frame: 'cart' })).rejects.toThrow('Give html, or component')
    await expect(use('write', { frame: 'home', element: '.card', html: '<p>x</p>' })).rejects.toThrow('.card fits 2 elements of home. Say which one: .card:nth-of-type(1), .card:nth-of-type(2).')
  })
  it('adds a frame with a page that uses the tokens, and says what it holds', async () => {
    const said = await use('add_frame', { title: 'Sign in', size: 'phone', html: '<h1>Hello</h1>', css: 'h1 { color: var(--ink) }', note: 'With a mail address', below: 'home' })
    expect(said).toContain('The frame sign-in is on the board, 390×844 at 0,960: frames/sign-in.html')
    expect(JSON.parse(text('board.json')).frames[2]).toEqual({ id: 'sign-in', title: 'Sign in', file: 'frames/sign-in.html', x: 0, y: 960, width: 390, height: 844, note: 'With a mail address' })
    expect(text('frames/sign-in.html')).toContain('<link rel="stylesheet" href="../tokens.css" />')
    expect(text('frames/sign-in.html')).toContain('h1 { color: var(--ink) }')
  })
})

describe('changing', () => {
  const change = (...changes) => use('change', { frame: 'home', changes })
  it('changes the rule that a selector names, one element where its style is said, and several by one rule', async () => {
    await change({ element: '.card', style: { padding: '24px', borderRadius: '8px' } })
    expect(text('frames/home.html')).toMatch(/\.card \{ padding: 24px; color: #222; border-radius: 8px;? \}/)
    await change({ element: '.card:nth-of-type(1)', style: { color: 'red' } })
    expect(text('frames/home.html')).toMatch(/<div class="card[^"]*"[^>]*style="color: red"|\.card:nth-of-type\(1\)/)
    await change({ element: 'main > *', style: { margin: '0' } })
    expect(text('frames/home.html')).toMatch(/main > \* \{\s*margin: 0;?\s*\}/)
  })
  it('changes words beside an icon, attributes, names and where things lead', async () => {
    await change({ element: '.go', text: 'Pay <now>', attributes: { 'aria-label': 'Pay', type: null }, name: 'Pay' }, { element: '.title:nth-of-type(1)', text: 'All\nof it' })
    expect(text('frames/home.html')).toMatch(/<button class="go" aria-label="Pay" data-name="Pay"><svg viewBox="0 0 1 1"><\/svg> Pay &lt;now&gt;<\/button>/)
    expect(text('frames/home.html').match(/All<br \/>of it/g)).toHaveLength(2)
    await change({ element: '.go', leads_to: 'Bag' })
    expect(text('frames/home.html')).toContain('href="cart.html"')
    expect(await steps()).toHaveLength(2)
  })
  it('refuses what is no CSS or would run, and then changes nothing', async () => {
    await expect(change({ element: '.go', text: 'No' }, { element: '.go', style: { color: 'blurple' } })).rejects.toThrow('Not CSS: color: blurple. Nothing was changed.')
    await expect(change({ element: '.go', attributes: { onclick: 'x()' } })).rejects.toThrow('takes no onclick')
    await expect(change({ element: '.go', leads_to: 'nowhere' })).rejects.toThrow('There is no frame nowhere')
    expect(text('frames/home.html')).toBe(HOME)
    expect(await change({ element: '.go', attributes: { type: 'button' } })).toBe('Nothing changed: it was so already.')
  })
  it('moves elements in a frame and to another one, with their styles', async () => {
    await use('move', { frame: 'home', elements: ['.go'], to: 'main', where: 'first' })
    expect(text('frames/home.html')).toMatch(/<main>\s*<button class="go"/)
    await use('move', { frame: 'home', elements: ['.card'], to_frame: 'cart', to: '.total', where: 'before' })
    expect(text('frames/home.html')).not.toContain('<div class="card">')
    expect(text('frames/cart.html')).toMatch(/<div class="card">[\s\S]*Two[\s\S]*class="total"/)
    await expect(use('move', { frame: 'cart', elements: ['main'], to: '.total' })).rejects.toThrow('A thing cannot go into itself.')
  })
})

describe('tokens, components, notes and frames', () => {
  it('sets, renames, names and removes tokens', async () => {
    await use('set_tokens', { set: { accent: { value: '#00f', dark: '#8af' }, '--gap': '8px' }, rename: { '--ink': '--text' }, name_colors: { '#222': '--text' } })
    expect(text('tokens.css')).toMatch(/--text: #222;\s*--accent: #00f;\s*--gap: 8px;/)
    expect(text('tokens.css')).toMatch(/prefers-color-scheme: dark\) \{\s*:root \{\s*--accent: #8af/)
    expect(text('frames/home.html')).toContain('color: var(--text)')
    await use('set_tokens', { remove: ['--gap'] })
    expect(text('tokens.css')).not.toContain('--gap')
    await expect(use('set_tokens', { remove: ['--none'] })).rejects.toThrow('There is no token --none.')
  })
  it('makes a component whose copies follow it', async () => {
    expect(await use('make_component', { frame: 'home', element: '.card:nth-of-type(1)', name: 'Tea card' })).toContain('tea-card is a component')
    await use('write', { frame: 'cart', element: 'main', component: 'tea-card' })
    expect(text('frames/cart.html')).toContain('data-component="tea-card"')
    await use('change', { frame: 'component:tea-card', changes: [{ element: 'b', attributes: { class: 'title big' } }] })
    expect(text('frames/cart.html')).toContain('<b class="title big">One</b>')
    await expect(use('write', { frame: 'cart', component: 'nope' })).rejects.toThrow('There is no component nope. The components are tea-card.')
    await expect(use('remove', { frame: 'component:tea-card' })).rejects.toThrow('has a page, but no frame on the board')
  })
  it('reads, pins and answers notes', async () => {
    project.put('shop/comments.json', JSON.stringify({ forge_design_comments: 1, comments: [{ id: 'n1', frame: 'home', x: 5, y: 6, text: 'Bigger', by: 'person' }] }))
    expect(await use('notes')).toBe('- n1, on home at 5,6: Bigger')
    expect(await use('answer_note', { note: 'n1', text: 'It is 24 px now.' })).toBe('Answered, and marked done.')
    expect(JSON.parse(text('comments.json')).comments[0]).toMatchObject({ answer: 'It is 24 px now.', done: true })
    await use('answer_note', { note: 'n1', text: 'Or 28?', done: false })
    expect(JSON.parse(text('comments.json')).comments[0]).toMatchObject({ done: false, replies: [{ by: 'ai', text: 'Or 28?' }] })
    await use('pin_note', { frame: 'cart', text: 'Which currency?' })
    expect(await use('notes')).toContain('on cart at 24,24: Which currency?')
  })
  it('arranges and sets frames, and opens one for the person', async () => {
    await use('arrange', { rows: [['cart']] })
    expect(JSON.parse(text('board.json')).frames.map(({ id, x, y }) => [id, x, y])).toEqual([['cart', 0, 0], ['home', 0, 960]])
    expect(await use('set_frame', { frame: 'Bag', title: 'Your bag', note: 'Two teas', start: true })).toBe('cart "Your bag": 1280×800 at 0,0, where the prototype starts.')
    expect(JSON.parse(text('board.json'))).toMatchObject({ start: 'cart', frames: [{ title: 'Your bag', note: 'Two teas' }, {}] })
    await use('show', { frame: 'home', element: '.go' })
    expect(call.ui.open).toHaveBeenCalledWith({ panel: 'design', context: { board: 'shop', frame: 'home', element: '.go' } })
  })
  it('takes back its own steps, and no others', async () => {
    const board = await Board.open(project.bridge, 'shop')
    await board.change('By hand', 'You', (draft) => draft.set('home', { title: 'Start' }))
    await use('set_frame', { frame: 'cart', x: 2000 })
    await use('remove', { frame: 'cart' })
    expect(await use('undo', { steps: 5 })).toBe('Undone: "Delete Bag", "Set Bag".')
    expect(text('frames/cart.html')).toBe(CART)
    await expect(use('undo')).rejects.toThrow('The last step, "By hand", is the user\'s, not yours')
  })
})

describe('what the person locked', () => {
  const lock = async (from, to) => {
    project.put('shop/frames/home.html', HOME.replace(from, to))
  }
  const HERS = 'is locked: the user wants it left as it is. Nothing was changed.'

  it('is told to an AI, and kept from its hands', async () => {
    await lock('<header class="bar">', '<header class="bar" data-locked>')
    expect(await use('read', { frame: 'home' })).toMatch(/\.bar header .*, locked\n/)
    const before = text('frames/home.html')
    const tries = [
      ['change', { changes: [{ element: '.bar', style: { color: 'red' } }] }],
      ['change', { changes: [{ element: '.bar a', text: 'Basket' }] }],
      ['write', { element: '.bar', where: 'end', html: '<b>New</b>' }],
      ['write', { where: 'replace', html: '<main>All new</main>' }],
      ['write', { where: 'replace', html: '<!doctype html><html><body>All new</body></html>' }],
      ['remove', { elements: ['.bar a'] }],
      ['remove', { elements: ['.bar'] }],
      ['move', { elements: ['.bar'], to: 'main' }],
      ['move', { elements: ['.go'], to: '.bar' }],
      ['make_component', { element: '.bar', name: 'bar' }],
    ]
    for (const [name, input] of tries) await expect(use(name, { frame: 'home', ...input }), `${name} ${JSON.stringify(input)}`).rejects.toThrow(HERS)
    expect(text('frames/home.html')).toBe(before)
  })
  it('leaves the rest of the page to it, and what it copies is its own', async () => {
    await lock('<div class="card"><b class="title">Two', '<div class="card" data-locked><b class="title">Two')
    await expect(use('change', { frame: 'home', changes: [{ element: '.card', style: { padding: '8px' } }] })).rejects.toThrow('.card')
    await use('change', { frame: 'home', changes: [{ element: '.card:not([data-locked]) .title', text: 'First' }] })
    expect(text('frames/home.html')).toContain('<div class="card"><b class="title">First</b></div>')
    await use('copy', { frame: 'home', element: '.card[data-locked]' })
    expect(text('frames/home.html').match(/<div class="card"( data-locked)?><b class="title">Two/g)).toEqual(['<div class="card" data-locked><b class="title">Two', '<div class="card"><b class="title">Two'])
    await expect(use('change', { frame: 'home', changes: [{ element: '.go', attributes: { 'data-locked': '' } }] })).rejects.toThrow('Only the user locks')
  })
})

describe('fonts and guides', () => {
  it('sets a font file up for every page, and says which there are', async () => {
    project.put('shop/assets/Fraunces-Bold.woff2', new Uint8Array(4))
    expect(await use('read')).toContain('Font files that no page can use yet: assets/Fraunces-Bold.woff2.')
    await expect(use('set_tokens', { fonts: ['assets/Inter.woff2'] })).rejects.toThrow('There is no font file assets/Inter.woff2 in design/boards/shop')
    const said = await use('set_tokens', { fonts: ['assets/Fraunces-Bold.woff2'], set: { '--font-display': '"Fraunces", serif' } })
    expect(said).toContain('Its own typefaces: Fraunces (700)')
    expect(text('tokens.css')).toContain('  --font-display: "Fraunces", serif;\n}\n@font-face {\n  font-family: "Fraunces";\n  src: url("assets/Fraunces-Bold.woff2") format("woff2");\n  font-weight: 700;')
    expect((await steps()).at(-1)).toBe('Claude Code: Set 1 token and add the font Fraunces')
    expect(await use('set_tokens', { fonts: ['assets/Fraunces-Bold.woff2'] })).toBe('Nothing changed: every page can use these already.')
    await expect(use('set_tokens', {})).rejects.toThrow('Say what to do')
  })
  it('sets the guides of a frame, one way at a time, and reads them', async () => {
    expect(await use('set_frame', { frame: 'home', guides: { x: [24, 1256], y: [96] } })).toContain('guides at x 24, 1256 and y 96')
    expect(await use('read', { frame: 'home' })).toMatch(/^home "Home": 1280×800, frames\/home\.html, guides at x 24, 1256 and y 96\n/)
    expect(await use('set_frame', { frame: 'home', guides: { x: [] } })).toContain('guides at y 96')
    expect(JSON.parse(text('board.json')).frames[0].guides).toEqual({ y: [96] })
  })
})

describe('what an AI wrote', () => {
  it('is taken apart into a page and its styles', () => {
    expect(partsOf('<style>a { b: c }</style>\n<p>x</p><style>d { e: f }</style>', 'g { h: i }')).toEqual({ whole: false, html: '<p>x</p>', css: 'a { b: c }\nd { e: f }\ng { h: i }' })
    expect(partsOf('<!DOCTYPE html><p>x').whole).toBe(true)
    expect(leftOut('<a href="#">x</a>')).toEqual([])
    expect(valuesOf({ backgroundColor: 'red;', '--x': 'anything', gap: 0, margin: null })).toEqual({ 'background-color': 'red', '--x': 'anything', gap: '0', margin: null })
  })
})
