// The tools an AI has in Design: what they write into a board's files and what they tell. jsdom lays nothing
// out, so what they measure and photograph is tried in a browser (e2e/extensions.mjs).
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { leftOut, partsOf, valuesOf } from '../../../internal/extensions/builtin/design/ai/change.js'
import manifest from '../../../internal/extensions/builtin/design/forge-extension.json'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { serveFiles } from './fake-bridge.js'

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

const BOARD = { forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', start: 'home', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 1280, height: 800 }, { id: 'cart', title: 'Bag', file: 'frames/cart.html', x: 1400, y: 0, width: 1280, height: 800 }] }

let project
let sent
let page
let call
let tools
let use
let text
let steps

beforeAll(drawsInJsdom)
beforeEach(() => {
  ;({ project, sent, page, call, tools, use, text, steps } = deskOf({
    'shop/board.json': `${JSON.stringify(BOARD, null, 2)}\n`,
    'shop/tokens.css': ':root {\n  --ink: #222;\n}\n',
    'shop/frames/home.html': HOME,
    'shop/frames/cart.html': CART,
  }))
})

describe('the manifest', () => {
  it('has a tool for each handler, and a board to say in each that works on one', () => {
    expect(Object.keys(manifest.tools).filter((name) => manifest.tools[name].handler === 'page').sort()).toEqual(Object.keys(tools).sort())
    // Those that run an action are the app's to answer.
    const live = Object.keys(manifest.tools).filter((name) => manifest.tools[name].handler === 'page')
    expect(live.filter((name) => !manifest.tools[name].input?.properties.board)).toEqual([])
  })
})

describe('a board', () => {
  it('is the one that is named, the one the person has open, or the only one', async () => {
    expect(await use('read', { of: 'boards' })).toBe('- shop "Shop": 2 frames')
    expect(await use('read')).toContain('- home "Home": 1280×800 at 0,0, frames/home.html, where the prototype starts, leads to cart')
    project.put('other/board.json', '{ "frames": [] }')
    await expect(use('read')).rejects.toThrow('Say which board: other, shop.')
    await project.bridge.store.set({ key: 'picked', scope: 'project', value: { board: 'shop', items: [] } })
    expect(await use('read')).toContain('Shop (design/boards/shop), which the user has open in the app')
    expect(await use('read', { of: 'boards' })).toContain('- shop "Shop": 2 frames, the one the user has open')
    await expect(use('read', { board: 'nope' })).rejects.toThrow('There is no board nope. The boards are other, shop.')
  })
  it('is made with tokens, those of another when that is said, and has no frame yet', async () => {
    serveFiles()
    expect(await use('board', { do: 'new', title: 'Check out', about: 'Paying' })).toContain('The board check-out is made')
    expect(sent).toEqual([{ topic: 'done', data: { project: 'p1', board: 'check-out', by: 'Claude Code', title: 'New board: Check out', marks: [], fresh: true } }])
    expect(JSON.parse(project.text('check-out/board.json'))).toMatchObject({ name: 'Check out', about: 'Paying', frames: [] })
    expect(project.text('check-out/tokens.css')).toMatch(/--accent: #\w+;/)
    await use('board', { do: 'new', title: 'Like it', tokens_from: 'shop' })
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
    expect(await use('read', { of: 'picked' })).toBe('The user has no board open.')
    await project.bridge.store.set({ key: 'picked', scope: 'project', value: { board: 'shop', items: [{ frame: 'home', element: '.go', name: 'Go' }, { frame: 'gone' }] } })
    expect(await use('read', { of: 'picked' })).toBe('Picked on the board shop:\nin home: .go button "Go" · not shown\n<button class="go" type="button"><svg viewBox="0 0 1 1"></svg> Go</button>')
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
    // The browser draws a button that no rule dresses: as a link it would be another thing.
    expect(text('frames/home.html')).toMatch(/<a href="cart\.html" style="display: contents; color: inherit; text-decoration: none">\s*<button class="go"/)
    expect(await steps()).toHaveLength(2)
  })
  it('takes all of an element’s own style away, and is told where to say one', async () => {
    await use('write', { frame: 'home', element: '.go', where: 'replace', html: '<button class="go" style="color: red">Go</button>' })
    expect(text('frames/home.html')).toMatch(/class="go"[^>]*style=/)
    await change({ element: '.go', attributes: { style: null } })
    expect(text('frames/home.html')).not.toMatch(/class="go"[^>]*style=/)
    await expect(change({ element: '.go', attributes: { style: 'color: red' } })).rejects.toThrow('Say style in style')
  })
  it('changes words that stand beside an icon in several faces, and says when it cannot tell which', async () => {
    const put = (html) => use('write', { frame: 'cart', where: 'replace', html })
    const says = (said) => use('change', { frame: 'cart', changes: [{ element: '.go', text: said }] })
    const icon = '<svg viewBox="0 0 1 1"></svg>'
    await put(`<button class="go">${icon} Pay <b>now</b></button>`)
    await says('Pay later')
    expect(text('frames/cart.html')).toMatch(/<button class="go"><svg viewBox="0 0 1 1"><\/svg> Pay later<\/button>/)
    await put(`<button class="go">${icon} <span>Pay <b>now</b></span></button>`)
    await says('Pay later')
    expect(text('frames/cart.html')).toMatch(/<\/svg> <span>Pay later<\/span><\/button>/)
    await put(`<div class="go">Pay ${icon} now</div>`)
    await expect(says('Later')).rejects.toThrow('div holds other elements: give the words to the one that says them')
  })
  it('tells every element that it changed, also one that stands in another', async () => {
    const told = await change({ element: 'main', style: { gap: '8px' } }, { element: '.title', style: { color: 'red' } })
    expect(told.split('\n').map((line) => line.split(' · ')[0])).toEqual(['main', '.card:nth-of-type(1) > .title b "One"', '.card:nth-of-type(2) > .title b "Two"'])
  })
  it('takes a bare number for px where a length is meant', () => {
    const supports = vi.spyOn(CSS, 'supports').mockImplementation((name, value) => (name === 'padding' ? /^(0|\d+px)$/.test(value) : /^\d+$/.test(value)))
    expect(valuesOf({ padding: 12, zIndex: 3, '--own': 4 })).toEqual({ padding: '12px', 'z-index': '3', '--own': '4' })
    supports.mockRestore()
  })
  it('says which rules nothing on the page fits, and refuses CSS that is no rule', async () => {
    const said = await use('change', { frame: 'home', css: '.card:hover, .crad > b { color: red }\n@media (width < 700px) { .bar::before { content: "" } .titel { margin: 0 } }\n@keyframes in { from { opacity: 0 } }' })
    expect(said).toBe('Nothing on the page fits .crad > b, .titel: a slip, or for later?')
    await expect(use('change', { frame: 'home', css: 'color: red' })).rejects.toThrow('color: red is said of nothing. css takes rules, such as .total { color: red }.')
    await expect(use('write', { frame: 'home', html: '<p>x</p>', css: 'nothing at all' })).rejects.toThrow('There is no rule in css')
  })
  it('refuses what is no CSS or would run, and then changes nothing', async () => {
    await expect(change({ element: '.go', text: 'No' }, { element: '.go', style: { color: 'blurple' } })).rejects.toThrow('Not CSS: color: blurple. Nothing was changed.')
    await expect(change({ element: '.go', attributes: { onclick: 'x()' } })).rejects.toThrow('takes no onclick')
    await expect(change({ element: '.go', leads_to: 'nowhere' })).rejects.toThrow('There is no frame nowhere')
    expect(text('frames/home.html')).toBe(HOME)
    expect(await change({ element: '.go', attributes: { type: 'button' } })).toBe('Nothing changed: it was so already.')
  })
  it('leaves the page itself alone, when asked to take it out', async () => {
    await expect(use('remove', { frame: 'home', elements: ['.go', 'body'] })).rejects.toThrow('That is the page itself')
    expect(text('frames/home.html')).toBe(HOME)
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

describe('icons', () => {
  beforeEach(() => serveFiles())
  it('are drawn where a page only names them, and are short for an AI to read', async () => {
    const said = await use('write', { frame: 'home', element: 'main', html: '<p class="ship"><svg data-icon="truck" class="big" width="20"></svg> Sent <i data-lucide="nope-nope"></i></p>' })
    const [, icon] = text('frames/home.html').match(/(<svg data-icon="truck"[^>]*>.*?<\/svg>) Sent/)
    expect(icon).toMatch(/ viewBox="0 0 24 24" width="20" .*stroke="currentColor".* aria-hidden="true" class="big"><path/)
    expect(said).toContain('No icon is called nope-nope, so its place is empty.')
    expect(await use('read', { frame: 'home', element: '.ship', as: 'html' })).toContain('<svg data-icon="truck" width="20" class="big"></svg> Sent')
    expect(await use('read', { frame: 'home', element: '.ship' })).toContain('svg the icon truck')
  })
  it('make way for another by its name', async () => {
    await use('write', { frame: 'home', element: 'main', html: '<svg data-icon="truck" aria-label="Sent"></svg>' })
    const swap = (to) => use('change', { frame: 'home', changes: [{ element: '[data-icon]', attributes: { 'data-icon': to } }] })
    await swap('package')
    expect(text('frames/home.html')).toMatch(/<svg data-icon="package" [^>]*aria-label="Sent"><path/)
    expect(text('frames/home.html')).not.toContain('aria-hidden')
    await expect(swap('nope')).rejects.toThrow('No icon is called nope: find, with icons, looks for one.')
    await expect(use('change', { frame: 'home', changes: [{ element: '.go', attributes: { 'data-icon': 'truck' } }] })).rejects.toThrow('<button> shows no icon')
  })
})

describe('tokens, components, notes and frames', () => {
  it('sets, renames, names and removes tokens', async () => {
    await use('set_tokens', { set: { accent: { value: '#00f', dark: '#8af' }, '--gap': '8px' }, rename: { '--ink': '--text' }, name_colors: { '#222': '--text' } })
    expect(text('tokens.css')).toMatch(/--text: #222;\s*--accent: #00f;\s*--gap: 8px;/)
    expect(text('tokens.css').match(/--text:/g)).toHaveLength(1)
    expect(text('tokens.css')).toMatch(/prefers-color-scheme: dark\) \{\s*:root \{\s*--accent: #8af/)
    expect(text('frames/home.html')).toContain('color: var(--text)')
    await use('set_tokens', { remove: ['--gap'] })
    expect(text('tokens.css')).not.toContain('--gap')
    await expect(use('set_tokens', { remove: ['--none'] })).rejects.toThrow('There is no token --none.')
  })
  it('renames a token and gives it a value in one call, and leaves no second line of it', async () => {
    const lines = (name) => text('tokens.css').match(new RegExp(`${name}:[^;]*`, 'g')) ?? []
    await use('set_tokens', { set: { '--lamp': { value: '#fc0', dark: '#fd4' } }, rename: { '--ink': '--lamp' } })
    expect([lines('--lamp'), lines('--ink')]).toEqual([['--lamp: #fc0', '--lamp: #fd4'], []])
    expect(await use('set_tokens', { set: { '--lamp': '#fb0' }, rename: { '--lamp': '--beam' } })).toContain('- --beam: #fb0 / #fd4')
    expect(lines('--lamp')).toEqual([])
    // What stood under the new name makes room for it.
    await use('set_tokens', { set: { '--sea': '#036' } })
    await use('set_tokens', { rename: { '--beam': '--sea' }, remove: ['--sea'] })
    expect([lines('--sea'), lines('--beam')]).toEqual([['--sea: #fb0', '--sea: #fd4'], []])
    await use('set_tokens', { set: { '--sky': '#9cf' } })
    const refused = (input) => expect(use('set_tokens', input)).rejects
    await refused({ rename: { '--sea': '--sky' } }).toThrow('There is a token --sky already')
    await refused({ rename: { '--sea': '--deep', '--sky': '--deep' } }).toThrow('There is a token --deep already')
    await refused({ rename: { '--sea': '--deep' }, set: { '--sea': '#000', '--deep': '#111' } }).toThrow('set says --deep twice, once by its old name')
    await refused({ set: { '--sea': '#000' }, remove: ['--sea'] }).toThrow('--sea is in remove and in set')
    await refused({ rename: { '--sea': '--deep' }, remove: ['--sea'] }).toThrow('--sea is in remove and in rename')
    expect(lines('--sea')).toEqual(['--sea: #fb0', '--sea: #fd4'])
  })
  it('makes a component whose copies follow it', async () => {
    expect(await use('component', { do: 'make', frame: 'home', element: '.card:nth-of-type(1)', name: 'Tea card' })).toContain('tea-card is a component')
    await use('write', { frame: 'cart', element: 'main', component: 'tea-card' })
    expect(text('frames/cart.html')).toContain('data-component="tea-card"')
    await use('change', { frame: 'component:tea-card', changes: [{ element: 'b', attributes: { class: 'title big' } }] })
    expect(text('frames/cart.html')).toContain('<b class="title big">One</b>')
    await expect(use('write', { frame: 'cart', component: 'nope' })).rejects.toThrow('There is no component nope. The components are tea-card.')
    expect(await use('set_frame', { frame: 'component:tea-card', title: 'Offer' })).toBe('The component tea-card is called offer now, in its 2 copies too.')
    expect(text('frames/cart.html')).toContain('data-component="offer"')
    // It has no frame on the canvas yet, and gets one for that.
    expect(await use('set_frame', { frame: 'component:offer', width: 360 })).toMatch(/^component-offer "[^"]*": 360×/)
    await use('history', { do: 'undo' })
    expect(await use('remove', { frame: 'component:offer' })).toBe('The component offer is gone. Its 2 copies stay on the frames as they look, and follow nothing any more. history with do "undo" brings it back.')
    expect(text('components/offer.html')).toBeNull()
    expect(text('frames/cart.html')).not.toContain('data-component')
  })
  it('says what else is built like a new component, and makes that copies too when asked', async () => {
    expect(await use('component', { do: 'make', frame: 'home', element: '.card:nth-of-type(1)', name: 'Offer' })).toContain('1 more on the page is built like it. To have it follow too: undo, and make it again with alike true.')
    await use('history', { do: 'undo' })
    expect(await use('component', { do: 'make', frame: 'home', element: '.card:nth-of-type(1)', name: 'Offer', alike: true })).toContain('with the 1 built like it its first copies.')
    expect(text('frames/home.html').match(/data-component="offer"/g)).toHaveLength(2)
    expect(text('frames/home.html')).toMatch(/data-component="offer"><b class="offer-title">Two<\/b>/)
    expect(text('frames/home.html')).not.toContain('.card {')
    expect(text('components.css')).toMatch(/\.offer \{\s*padding: 16px;\s*color: #222;?\s*\}/)
  })
  it('names the board and says what it is for', async () => {
    expect(await use('board', { do: 'set', title: 'Tea shop', about: 'Find a tea, buy it' })).toBe('The board shop is called "Tea shop". Find a tea, buy it')
    expect(JSON.parse(text('board.json'))).toMatchObject({ name: 'Tea shop', about: 'Find a tea, buy it' })
    await expect(use('set_frame', { width: 300 })).rejects.toThrow('Say which frame')
  })
  it('tells the tokens that it set, and refuses a value that would break the sheet', async () => {
    expect(await use('set_tokens', { set: { '--gap': '8px' } })).toMatch(/^2 tokens in tokens\.css\n- --gap: 8px, not used\n\nColours written out/)
    await expect(use('set_tokens', { set: { '--ink': 'red; } body { display: none' } })).rejects.toThrow('that is no value of CSS')
    await expect(use('set_tokens', { set: { '--ink': '  ' } })).rejects.toThrow('--ink needs a value')
    expect(text('tokens.css')).toContain('--ink: #222;')
  })
  it('reads, pins and answers notes', async () => {
    project.put('shop/comments.json', JSON.stringify({ forge_design_comments: 1, comments: [{ id: 'n1', frame: 'home', x: 5, y: 6, text: 'Bigger', by: 'person' }] }))
    expect(await use('read', { of: 'notes' })).toBe('- n1, on home at 5,6: Bigger')
    expect(await use('note', { note: 'n1', text: 'It is 24 px now.' })).toBe('Answered, and marked done.')
    expect(JSON.parse(text('comments.json')).comments[0]).toMatchObject({ answer: 'It is 24 px now.', done: true })
    await use('note', { note: 'n1', text: 'Or 28?', done: false })
    expect(JSON.parse(text('comments.json')).comments[0]).toMatchObject({ done: false, replies: [{ by: 'ai', text: 'Or 28?' }] })
    await use('note', { frame: 'cart', text: 'Which currency?' })
    expect(await use('read', { of: 'notes' })).toContain('on cart at 24,24: Which currency?')
  })
  it('arranges and sets frames', async () => {
    const places = () => JSON.parse(text('board.json')).frames.map(({ id, x, y }) => [id, x, y])
    // What is not named stays where it is, and in its turn.
    expect(await use('arrange', { rows: [['cart']] })).toBe('Nothing changed: they stand so already.')
    expect(await use('arrange', { rows: [['cart'], ['home']] })).toBe('cart at 0,0\nhome at 0,960')
    expect(places()).toEqual([['cart', 0, 0], ['home', 0, 960]])
    await use('add_frame', { title: 'Pay', html: '<p>Pay</p>', beside: 'home' })
    expect(await use('arrange', { rows: [['cart', 'pay']] })).toBe('cart at 0,0\npay at 1400,0\n1 other stands where it did.')
    // One that would lie in the rows gives way.
    await use('set_frame', { frame: 'home', x: 1400, y: 40 })
    expect(await use('arrange', { rows: [['cart', 'pay']] })).toBe('cart at 0,0\nhome at 1400,960, out of the way of the rows\npay at 1400,0')
    expect(await use('arrange', { rows: [['cart']], rest: true })).toBe('cart at 0,0\nhome at 0,960\npay at 1400,960')
    await use('remove', { frame: 'pay' })
    expect(await use('set_frame', { frame: 'Bag', title: 'Your bag', note: 'Two teas', start: true })).toBe('cart "Your bag": 1280×800 at 0,0, where the prototype starts.')
    expect(JSON.parse(text('board.json'))).toMatchObject({ start: 'cart', frames: [{ title: 'Your bag', note: 'Two teas' }, {}] })
  })
  it('brings something before the person: in a page that they look at, or by a key of the app', async () => {
    expect(await use('show', { frame: 'home', element: '.go' })).toBe('The user has a key in the app that brings it before them.')
    expect(call.ui.open).toHaveBeenCalledWith({ panel: 'design', document: 'shop', tab: false, context: { board: 'shop', frame: 'home', element: '.go' } })
    page.open = true
    expect(await use('show', { frame: 'home', element: '.card' })).toBe('The user has 2 elements in Home before them now.')
    expect(await use('show')).toBe('The user has Shop before them now.')
    expect(sent.slice(-2).map(({ data }) => data)).toEqual([
      { project: 'p1', by: 'Claude Code', title: 'shows 2 elements in Home', board: 'shop', frame: 'home', element: '.card' },
      { project: 'p1', by: 'Claude Code', title: 'shows Shop', board: 'shop' },
    ])
    expect(call.ui.open).toHaveBeenCalledTimes(1)
    await expect(use('show', { element: '.go' })).rejects.toThrow('Say which frame the element is in.')
    await expect(use('show', { frame: 'home', element: '.nope' })).rejects.toThrow('Nothing in home fits .nope')
  })
  it('takes back its own steps, and no others', async () => {
    const board = await Board.open(project.bridge, 'shop')
    await board.change('By hand', 'You', (draft) => draft.set('home', { title: 'Start' }))
    await use('set_frame', { frame: 'cart', x: 2000 })
    await use('remove', { frame: 'cart' })
    expect(await use('history', { do: 'undo', steps: 5 })).toBe('Undone: "Delete Bag", "Set Bag".')
    expect(text('frames/cart.html')).toBe(CART)
    await expect(use('history', { do: 'undo' })).rejects.toThrow('The last step, "By hand", is the user\'s, not yours')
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
      ['component', { do: 'make', element: '.bar', name: 'bar' }],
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

it('says some words another way everywhere, but for what the user locked', async () => {
  expect(await use('change', { words: { bag: 'basket' } })).toBe('2 places say "basket" now: cart 1, home 1. Longer words may stick out: check tells.')
  expect(text('frames/home.html')).toContain('<a href="cart.html">Basket</a>')
  expect((await steps()).at(-1)).toBe('Claude Code: Say “basket” instead of “bag”')
  expect(await use('change', { words: { nowhere: 'x' } })).toBe('Nothing on shop says "nowhere".')
  project.put('shop/frames/home.html', text('frames/home.html').replace('<header class="bar">', '<header class="bar" data-locked>'))
  expect(await use('change', { words: { basket: 'bag' }, frames: ['home'] })).toBe('Nothing there says "basket". One place is locked by the user and stays.')
  await expect(use('change', { words: { basket: 'x' }, frames: ['gone'] })).rejects.toThrow('There is no frame gone')
})

describe('fonts and guides', () => {
  it('sets a font file up for every page, and says which there are', async () => {
    project.put('shop/assets/Fraunces-Bold.woff2', new Uint8Array(4))
    expect(await use('read')).toContain('Font files that no page can use yet: assets/Fraunces-Bold.woff2.')
    await expect(use('set_tokens', { fonts: ['assets/Inter.woff2'] })).rejects.toThrow('There is no font file assets/Inter.woff2, neither in design/boards/shop nor elsewhere in the project')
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
