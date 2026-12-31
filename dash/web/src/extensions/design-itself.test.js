// Components of an app that was brought in, on their way to the design system: the sheets that the app's screens say their look in
// do not go there, so each says it itself, and looks the same wherever it stands. What a page looks like is what a browser makes
// of its files, as they are written.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Board, SYSTEM } from '../../../internal/extensions/builtin/design/doc/board.js'
import { pack, unpack } from '../../../internal/extensions/builtin/design/doc/carry.js'
import { componentOf, componentsOf, copiesOf, detach, refreshAll } from '../../../internal/extensions/builtin/design/doc/components.js'
import { differencesOf, matchTo } from '../../../internal/extensions/builtin/design/doc/differs.js'
import { within } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { bringNew } from '../../../internal/extensions/builtin/design/doc/landing.js'
import { makeOfAll } from '../../../internal/extensions/builtin/design/doc/making.js'
import { Page, setAttr, value, walk } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { bringAgain, compareAgain } from '../../../internal/extensions/builtin/design/doc/resync.js'
import { setStyle } from '../../../internal/extensions/builtin/design/doc/style.js'
import { makeSystem, needsOf, share, toBoard, toSystem } from '../../../internal/extensions/builtin/design/doc/system.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'
import { captureOf } from './captured.js'
import { drawnFrame } from './drawn-frame.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

// An app of utilities, as a compiler writes them: what they say to each other by names, what is set back on every page, and rules
// for a state, a mode and a width.
const APP = `*, ::before, ::after { --tw-shadow: 0 0 #0000; --tw-ring-shadow: 0 0 #0000; --tw-ring-color: initial; --tw-border-style: solid; }
:root { --brand: #0f6b5c; --ink: #16211f; --card: white; --space: 4px; --default-family: Inter, sans-serif; }
.dark { --ink: #e6efed; --card: #101716; }
* { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid; }
html { line-height: 1.5; font-family: var(--default-family); }
h2 { font-size: inherit; font-weight: inherit; }
a { color: inherit; text-decoration: inherit; }
button { font: inherit; color: inherit; background-color: transparent; border-radius: 0; }
.flex { display: flex; }
.w-full { width: 100%; }
.gap-3 { gap: calc(var(--space) * 3); }
:where(.space-y-3 > :not(:last-child)) { margin-block-end: calc(var(--space) * 3); }
.rounded { border-radius: 8px; }
.border-b { border-bottom-style: var(--tw-border-style); border-bottom-width: 1px; }
.bg-brand { background-color: var(--brand); }
.bg-card { background-color: var(--card); }
.bg-dots { background-image: url("../assets/dots.png"); }
.p-6 { padding: calc(var(--space) * 6); }
.px-4 { padding-inline: calc(var(--space) * 4); }
.py-2 { padding-block: calc(var(--space) * 2); }
.text-sm { font-size: 14px; line-height: var(--tw-leading, 20px); }
.font-bold { font-weight: 700; }
.text-white { color: white; }
.text-brand { color: var(--brand); }
.shadow { --tw-shadow: 0 1px 2px var(--tw-shadow-color, rgb(0 0 0 / 0.1)); box-shadow: var(--tw-ring-shadow), var(--tw-shadow); }
.pulse { animation: pulse 2s infinite; }
.before\\:dot::before { content: "."; color: var(--brand); }
.hover\\:bg-dark:hover { background-color: black; }
.hover\\:shadow-lg:hover { --tw-shadow: 0 9px 9px black; box-shadow: var(--tw-ring-shadow), var(--tw-shadow); }
.focus\\:ring:focus { --tw-ring-shadow: 0 0 0 2px var(--tw-ring-color, currentcolor); box-shadow: var(--tw-ring-shadow), var(--tw-shadow); }
.dark\\:bg-ink:where(.dark, .dark *) { background-color: var(--ink); }
.group:hover .group-hover\\:text-brand { color: var(--brand); }
@media (width < 48rem) { .max-md\\:hidden { display: none; } }
body { background-color: var(--card); color: var(--ink); }
@keyframes pulse { 50% { opacity: 0.5; } }`

const BUTTON = 'rounded px-4 py-2 text-sm font-bold shadow focus:ring bg-brand text-white hover:bg-dark'
const row = (name, last = '') => `<article class="group flex gap-3 border-b py-2"><b class="before:dot font-bold">${name}</b><span class="text-sm group-hover:text-brand">${name}@example.io</span>${last}</article>`
const HEADER = `<header class="flex gap-3 border-b bg-card p-6 dark:bg-ink"><b class="text-brand">Harbour</b><nav class="flex gap-3 text-sm max-md:hidden"><a href="/">Home</a><a href="/orders">Orders</a></nav><button class="${BUTTON} w-full">New</button></header>`
const HOME = `<div>${HEADER}<main class="p-6 space-y-3"><h2 class="font-bold">Customers</h2>${row('Kai')}${row('Greta')}${row('Clara')}<button class="${BUTTON}">Pay</button><button class="${BUTTON.replace(' shadow', '').replace(' bg-brand text-white hover:bg-dark', ' bg-card')}">Later</button></main></div>`
const ORDERS = `<div>${HEADER}<main class="p-6 text-brand"><h2 class="font-bold">Orders</h2><button class="${BUTTON} hover:shadow-lg">Export</button><i class="pulse bg-dots">1</i></main></div>`

const appOf = ({ home = HOME, orders = ORDERS, css = APP, commit = 'a'.repeat(40) } = {}) =>
  captureOf([['home', '/', home], ['orders', '/orders', orders]].map(([id, route, body]) => ({ id, route, title: id, views: [{ width: 1280, body, css, attrs: 'lang="en"' }] })), { commit, files: { 'assets/dots.png': 'dots' }, assets: ['assets/dots.png'] })

let project
let shop
const say = (path) => project.text(`design/${path}`)
const own = (path) => `boards/shop/${path}`

// ---- what a browser makes of a page

const SEEN = ['display', 'position', 'color', 'font-size', 'font-family', 'font-weight', 'line-height', 'text-decoration', 'background-color', 'background-image', 'box-shadow', 'width', 'gap', 'animation', 'content', ...['top', 'right', 'bottom', 'left'].flatMap((side) => [`padding-${side}`, `margin-${side}`, `border-${side}-width`])]
// A shadow that is none, and names that were filled in, are no matter of how a thing looks.
const plainly = (name, said) => (name === 'box-shadow' ? said.replace(/rgba\(0, 0, 0, 0\) 0px 0px,? ?/g, '').replace(/,\s*$/, '') || 'none' : name === 'animation' ? said.replace(/\b[\w-]*pulse\b/, 'pulse') : said).replace(/\s+/g, ' ').trim()

// sheetIn is a sheet as it holds in a state and at a width: those that jsdom cannot be in are classes, and conditions.
const sheetIn = (text, { state, isPhone }) =>
  text.replace(/:(hover|focus)(-visible)?(?![\w-])/g, (_, one) => (one === state ? ':not(.none)' : ':not(*)')).replace(/@media \(width < 48rem\)/g, `@media ${isPhone ? 'all' : 'not all'}`)

// looksOf is what every element of a page looks like, or of those that pick finds: [[what it says, {property: value}]].
function looksOf(file, { scheme = 'light', state = '', isPhone = false, pick = 'body *' } = {}) {
  const page = Page.of(say(file))
  const edits = [...walk(page.root)].filter((node) => node.type === 'element' && /^(link|style)$/.test(node.tag)).map((node) => {
    if (node.tag === 'style') return { start: node.open, end: node.close, text: sheetIn(page.text.slice(node.open, node.close), { state, isPhone }) }
    const path = within(`design/${file}`, value(node, 'href'))
    expect(project.text(path), `${value(node, 'href')} on ${file}`).toBeTypeOf('string')
    return { start: node.start, end: node.end, text: `<style>${sheetIn(project.text(path), { state, isPhone })}</style>` }
  })
  document.documentElement.innerHTML = page.edit(edits).text.replace(/^[\s\S]*?<html[^>]*>|<\/html>\s*$/g, '')
  document.documentElement.className = scheme === 'dark' ? 'dark' : ''
  const all = [...document.querySelectorAll(pick)].map((el) => {
    const looks = (part) => { const style = getComputedStyle(el, part); return Object.fromEntries(SEEN.map((name) => [name, plainly(name, style.getPropertyValue(name))])) }
    return [`${el.localName} ${el.children.length ? '' : el.textContent}`.trim(), looks(), looks('::before').content === '"."' ? looks('::before') : null]
  })
  document.documentElement.innerHTML = ''
  document.documentElement.className = ''
  return all
}
const TIMES = [{}, { state: 'hover' }, { state: 'focus' }, { scheme: 'dark' }, { isPhone: true }]
const always = (file, how = {}) => TIMES.map((time) => looksOf(file, { ...time, ...how }))

// ---- as a person does it

const PARTS = ['button', 'header', 'row']
const FRAMES = ['frames/home.html', 'frames/orders.html'].map(own)
const change = async (board, work, title = 'Change it') => {
  const draft = board.draft()
  const got = work(draft)
  refreshAll(draft)
  await board.commit(draft, { title, by: 'You' })?.saved
  await board.spread
  return got
}
// makeAll makes a component of each kind of thing that comes back, as a click on what comes back often does.
async function makeAll(board) {
  for (const [name, tag] of [['button', 'button'], ['row', 'article'], ['header', 'header']]) {
    const views = new Map(board.frames.map(({ id, file }) => [file, drawnFrame(board, id).view]))
    const items = [...views].flatMap(([file, view]) => [...walk(view.page.root)].filter((node) => node.tag === tag).map(({ key }) => ({ file, key })))
    const draft = board.draft()
    makeOfAll(draft, items, name, (file) => views.get(file))
    refreshAll(draft)
    await board.commit(draft, { title: `Make ${name}`, by: 'You' }).saved
    document.body.replaceChildren()
  }
}
const bytes = (path) => project.bridge.files.bytes({ folder: 'design/boards', path: `shop/${path}` })
async function goes(name = null) {
  const added = await share(shop, needsOf(shop, name), bytes)
  await shop.follow()
  return change(shop, (draft) => (name ? toSystem(draft, name, { added }) : makeSystem(draft, { title: 'Harbour', added, sheets: { own: ':root {\n}\n', components: '/* Mine */\n' } })))
}
const inSystem = (name) => `${SYSTEM.replace(/^design\//, '')}/components/${name}.html`
// another is a second board that uses the design system: what stands on it is its own, and so are its rules for tags.
const LINKS = ['../../../system/tokens.css', '../../../system/components.css', '../tokens.css']
const LOUD = 'body { margin: 9px; color: navy; font: 13px/2 Georgia; }\nh2 { font-size: 40px; margin: 30px; }\nbutton { padding: 30px; background-color: gold; border: 4px solid red; }\na { color: red; }\n.flex { gap: 99px; }\n'
const OTHERS = '<section class="flex"><h2>Cart</h2><button>Buy</button><button class="px-4 rounded">Go</button><p>Words</p><a href="#">Link</a></section>'
function another(body, links = LINKS, css = LOUD) {
  const page = `<!doctype html>\n<html lang="en">\n  <head>\n${links.map((href) => `    <link rel="stylesheet" href="${href}" />\n`).join('')}  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
  project.put('design/boards/cart/board.json', JSON.stringify({ forge_design_board: 1, name: 'Cart', system: true, tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 1280, height: 800 }] }))
  project.put('design/boards/cart/tokens.css', css)
  project.put('design/boards/cart/frames/home.html', page)
}
// copyOf is a component as a copy of it stands on another board.
const copyOf = (name) => {
  const { page, node } = componentOf(shop, name)
  return page.edit(setAttr(page.text, node, 'data-component', name)).text.match(/<body>([\s\S]*)<\/body>/)[1].trim()
}

beforeEach(async () => {
  serveFiles()
  project = fakeBridge({}, { rooted: true })
  await bringNew(project.bridge, appOf(), { title: 'Shop' })
  shop = await Board.open(project.bridge, 'shop')
  await makeAll(shop)
})
afterEach(() => vi.unstubAllGlobals())

describe('components of an app that go to the design system', () => {
  it('look there as they did, at any time, and so does the board that they came from', async () => {
    const before = [...PARTS.map((name) => own(`components/${name}.html`)), ...FRAMES].map((file) => always(file))
    expect(before.flat(3).length).toBeGreaterThan(100)
    await goes()
    expect([...PARTS.map(inSystem), ...FRAMES].map((file) => always(file))).toEqual(before)
    // Nothing there is for all that stands on a page.
    expect(say('system/components.css')).not.toMatch(/--tw-|^(\*|button|a|h2|:root|html|body)\b/m)
  })

  it('look so on another board, whose own rules and things stay as they are', async () => {
    another(OTHERS, LINKS.slice(2))
    const theirs = always('boards/cart/frames/home.html')
    const before = PARTS.map((name) => always(own(`components/${name}.html`)))
    await goes()
    another(OTHERS)
    expect(always('boards/cart/frames/home.html')).toEqual(theirs)
    for (const [i, name] of PARTS.entries()) {
      another(copyOf(name))
      expect(always('boards/cart/frames/home.html'), name).toEqual(before[i])
    }
  })

  it('go one by one, each with those that it is made of, and those that stay look as they did', async () => {
    const files = (names) => [...PARTS.map((name) => (names.includes(name) ? inSystem(name) : own(`components/${name}.html`))), ...FRAMES]
    const before = files([]).map((file) => always(file))
    await goes('row')
    expect(files(['row']).map((file) => always(file))).toEqual(before)
    expect(say(own('components/header.html'))).toContain('shared.css')
    await goes('header')
    expect(files(PARTS).map((file) => always(file))).toEqual(before)
    expect(componentsOf(shop).every(({ system }) => system)).toBe(true)
  })

  it('come back with a step, and with all that they were', async () => {
    const paths = () => project.paths().filter((path) => path.startsWith('design/'))
    const all = () => Object.fromEntries(paths().map((path) => [path, project.text(path)]))
    const before = all()
    await goes()
    await shop.undo()
    expect(all()).toEqual(before)
  })
})

describe('a component of such a board', () => {
  it('looks as it did where it is copied to a board without a design system', async () => {
    const page = 'boards/cart/frames/home.html'
    for (const [name, tag] of [['header', 'header'], ['row', 'article']]) {
      const [copy] = copiesOf(shop, name).filter(({ file }) => file === 'frames/home.html')
      const { view } = drawnFrame(shop, 'home')
      const packed = JSON.parse(JSON.stringify(pack(view, [copy.key])))
      document.body.replaceChildren()
      another('<main></main>', LINKS.slice(2), ':root {\n}\n')
      const cart = await Board.open(project.bridge, 'cart')
      await change(cart, (draft) => unpack(draft, 'frames/home.html', [...walk(cart.page('frames/home.html').root)].find((node) => node.tag === 'main').key, 0, packed))
      for (const time of TIMES.filter(({ scheme }) => !scheme)) {
        const looks = looksOf(page, { ...time, pick: `${tag}, ${tag} *` })
        expect(looks, name).toEqual(looksOf(FRAMES[0], { ...time, pick: `${tag}, ${tag} *` }).slice(0, looks.length))
      }
      if (name === 'header') expect(say(page)).toContain('.dark\\:bg-ink:where(.dark, .dark *)')
    }
  })
})

describe('such a component, once it is in the design system', () => {
  beforeEach(() => goes())

  it('changes on every page of the board that it came from', async () => {
    const { file } = componentOf(shop, 'button')
    const view = new FrameView(document.body.appendChild(document.createElement('div')))
    view.draw(shop, file, { width: 400, height: 200, scheme: 'light' })
    await change(shop, (draft) => setStyle(draft, view, componentOf(shop, 'button').node.key, { 'padding-top': '31px' }))
    expect(FRAMES.flatMap((file) => looksOf(file, { pick: '[data-component="button"]' })).map(([, look]) => look['padding-top'])).toEqual(Array(5).fill('31px'))
  })

  it('looks the same as the board’s own, as a copy that follows nothing any more, and on a page of another board', async () => {
    const before = FRAMES.map((file) => always(file))
    const page = always(inSystem('header'))
    const { view } = drawnFrame(shop, 'home')
    const [copy] = copiesOf(shop, 'header').filter(({ file }) => file === 'frames/home.html')
    const packed = JSON.parse(JSON.stringify(pack(view, [copy.key])))
    document.body.replaceChildren()

    another('<main></main>')
    const cart = await Board.open(project.bridge, 'cart')
    await change(cart, (draft) => unpack(draft, 'frames/home.html', [...walk(cart.page('frames/home.html').root)].find(({ tag }) => tag === 'main').key, 0, packed))
    expect(always('boards/cart/frames/home.html', { pick: 'header, header *' })).toEqual(page)

    another(copyOf('header'))
    const again = await Board.open(project.bridge, 'cart')
    await change(again, (draft) => detach(draft, 'frames/home.html', copiesOf(draft, 'header')[0].key))
    expect(say('boards/cart/frames/home.html')).not.toContain('data-component="header"')
    expect(always('boards/cart/frames/home.html')).toEqual(page)

    await change(shop, (draft) => detach(draft, copy.file, copy.key))
    await change(shop, (draft) => PARTS.forEach((name) => toBoard(draft, name)))
    expect(FRAMES.map((file) => always(file))).toEqual(before)
    expect(always(own('components/header.html'))).toEqual(page)
  })

  it('takes what a copy wears of the app’s classes, for every board', async () => {
    const [copy] = copiesOf(shop, 'button').filter(({ file, key }) => file === 'frames/orders.html' && value(shop.page(file).node(key), 'class').includes('shadow-lg'))
    const at = (file, state) => looksOf(file, { state, pick: 'button' }).at(-1)[1]
    const looks = ['', 'hover'].map((state) => at(FRAMES[1], state))
    const { view } = drawnFrame(shop, 'orders')
    const { id } = differencesOf(shop, copy.file, copy.key, view).find(({ sort }) => sort === 'class')
    await change(shop, (draft) => matchTo(draft, copy.file, copy.key, id, view))
    document.body.replaceChildren()
    for (const [i, state] of ['', 'hover'].entries()) {
      expect(at(FRAMES[1], state)).toEqual(looks[i])
      expect(at(inSystem('button'), state)).toMatchObject({ 'background-color': looks[i]['background-color'], 'box-shadow': looks[i]['box-shadow'] })
    }
  })
})

describe('the app, brought in again', () => {
  beforeEach(() => goes())

  it('changes nothing where it is as it was', async () => {
    const files = [...FRAMES, 'system/components.css', ...PARTS.map(inSystem)]
    const before = files.map(say)
    const done = await bringAgain(shop, appOf())
    expect([done.n, done.conflicts, done.lost]).toEqual([0, [], []])
    expect(files.map(say)).toEqual(before)
  })

  it('has the components look as they do in the app by now, on every board, and asks where somebody changed them', async () => {
    const wide = (body) => body.replaceAll('gap-3 border-b py-2"', 'gap-3 border-b p-6"').replaceAll('>New<', '>Add<').replace('<a href="/orders">', '<a class="font-bold" href="/orders">')
    const app = appOf({ home: wide(HOME), orders: wide(ORDERS), css: APP.replace('font-size: 14px', 'font-size: 15px'), commit: 'b'.repeat(40) })
    const { conflicts } = await compareAgain(shop, app)
    expect(conflicts).toEqual([])
    await bringAgain(shop, app)
    const looks = (file, tag) => looksOf(file, { pick: tag }).map(([, look]) => look)
    for (const file of [inSystem('row'), FRAMES[0]]) {
      expect(looks(file, 'article')[0]).toMatchObject({ 'padding-top': '24px', 'padding-left': '24px' })
      expect(looks(file, 'article span')[0]['font-size']).toBe('15px')
    }
    expect(looksOf(FRAMES[0], { pick: 'header button' })[0][0]).toBe('button Add')
    // What the links have in common they go on to say together, and what sets one apart is said of that one.
    for (const file of [inSystem('header'), ...FRAMES]) expect(looks(file, 'nav a').map((look) => look['font-weight']), file).toEqual(['400', '700'])
    expect(say(inSystem('row'))).not.toContain('p-6')
    expect(copiesOf(shop, 'row')).toHaveLength(3)

    await change(shop, (draft) => draft.write('../../system/components.css', draft.text('../../system/components.css').replace(/(\.row \{[^}]*padding: )[^;]+/, '$199px')))
    const back = appOf({ commit: 'c'.repeat(40) })
    const asked = (await compareAgain(shop, back)).conflicts
    expect(asked.map(({ name, mine }) => [name, mine])).toEqual([['padding', '99px']])
    await bringAgain(shop, back)
    expect(looks(inSystem('row'), 'article')[0]['padding-top']).toBe('99px')
  })
})
