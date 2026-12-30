// Which rule of a page wins in Design, and that a change of style lands where it does: with layers, containers, scopes, rules
// within rules, imports and what is important, as a browser has them. A stand-in for a drawn frame answers for the containers.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { makeComponent } from '../../../internal/extensions/builtin/design/doc/making.js'
import { value, walk } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { reachOf } from '../../../internal/extensions/builtin/design/doc/reach.js'
import { ofPart, ownRule, rulesOf, said, setState, setStyle } from '../../../internal/extensions/builtin/design/doc/style.js'
import { alikes, catalogue } from '../../../internal/extensions/builtin/design/doc/utility.js'
import { sweep } from '../../../internal/extensions/builtin/design/doc/within.js'
import { sheetsOf } from '../../../internal/extensions/builtin/design/view/frame.js'
import { boardOf, drawnFrame } from './drawn-frame.js'
import { fakeBridge } from './fake-bridge.js'

const FILE = 'frames/home.html'
let project
let board
let folder // of the board, in the project

// open makes a board of one page, seen at some widths: head stands in it before its <style>, sheets are files beside it.
// system are files of the project's design system, which the board uses then.
async function open(body, css = '', { sheets = {}, head = '', widths = [1280], system = null } = {}) {
  folder = system ? 'design/boards/shop' : 'shop'
  project = fakeBridge({
    [`${folder}/board.json`]: JSON.stringify({ forge_design_board: 1, name: 'Shop', ...(system && { system: true }), frames: widths.map((width, i) => ({ id: `w${width}`, title: `${width}`, file: FILE, x: i * 2000, y: 0, width, height: 800 })) }),
    [`${folder}/${FILE}`]: `<!doctype html>\n<html>\n  <head>\n${head}    <style>\n${css}    </style>\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`,
    ...Object.fromEntries(Object.entries(sheets).map(([path, text]) => [`${folder}/${path}`, text])),
    ...(system && { 'design/system/board.json': JSON.stringify({ forge_design_board: 1, kind: 'system', name: 'Harbour', tokens: 'tokens.css', frames: [] }), 'design/system/tokens.css': ':root {\n}\n' }),
    ...Object.fromEntries(Object.entries(system ?? {}).map(([path, text]) => [`design/system/${path}`, text])),
  }, { rooted: !!system })
  board = await Board.open(project.bridge, 'shop')
}
// at is the page as a frame has it: held are the conditions of containers that hold, over the elements under the pointer.
function at(width = 1280, { held = [], over = [] } = {}) {
  const page = board.page(FILE)
  const root = document.createElement('div')
  const els = new Map()
  const build = (node, into) => {
    for (const child of node.children) {
      if (child.type !== 'element') continue
      const el = document.createElement(child.tag)
      for (const a of child.attrs) el.setAttribute(a.name, a.value)
      if (over.includes(value(child, 'id'))) el.setAttribute('data-design', 'hover')
      els.set(child.key, el)
      into.append(el)
      build(child, el)
    }
  }
  build(page.root, root)
  const reach = reachOf(board, board.frame(`w${width}`))
  return { width, height: 800, scheme: 'light', board, page, file: FILE, root, sheets: sheetsOf(board, page, FILE), el: (key) => els.get(key) ?? null, meets: (key, query) => held.includes(query), reach: reach && { ...reach } }
}
const key = (id) => [...walk(board.page(FILE).root)].find((node) => node.type === 'element' && value(node, 'id') === id).key
const says = (id, name, view = at()) => said(rulesOf(view, key(id)), name)
const shows = (...asked) => says(...asked)?.value ?? null
async function change(id, values, { width = 1280, more = {}, work = (draft, view) => setStyle(draft, view, key(id), values) } = {}) {
  await board.change('Style', 'You', (draft) => {
    work(draft, at(width, more))
    sweep(draft)
  })
}
const text = () => project.text(`${folder}/${FILE}`)
const css = () => /<style>\n([\s\S]*?) *<\/style>/.exec(text())[1].replace(/^ {6}/gm, '')
const tag = (id) => new RegExp(`<[^>]*id="${id}"[^>]*>`).exec(text())[0]

beforeEach(() => vi.stubGlobal('CSS', { supports: (condition) => !/nonsense/.test(condition) }))

describe('layers', () => {
  it('win in the order in which the page first names them, whatever their weight, and what is in none wins over all', async () => {
    await open('<p id="a" class="x y">A</p>', '      @layer low, high;\n      @layer high { .x { color: red; top: 1px } }\n      @layer low { #a.x.y { color: blue; left: 1px; top: 2px } }\n      p { top: 3px }\n')
    expect(shows('a', 'color')).toBe('red')
    expect(shows('a', 'left')).toBe('1px')
    expect(shows('a', 'top')).toBe('3px')
    expect(rulesOf(at(), key('a')).map(({ selector, layer }) => [selector, layer])).toEqual([['#a.x.y', 'low'], ['.x', 'high'], ['p', null]])
  })

  it('stand the other way round for what is important', async () => {
    await open('<p id="a" class="x">A</p>', '      @layer low, high;\n      @layer high { .x { color: red !important } }\n      @layer low { .x { color: blue !important } }\n      .x { color: green !important; }\n')
    expect(shows('a', 'color')).toBe('blue')
    await open('<p id="a" class="x" style="color: teal !important">A</p>', '      @layer low { .x { color: blue !important } }\n')
    expect(shows('a', 'color')).toBe('teal')
  })

  it('may lie in one another, have no name, and stand in another sheet', async () => {
    await open('<p id="a" class="x">A</p>', '      @layer one { @layer in { .x { color: red } } .x { left: 1px } }\n      @layer one.in { .x { left: 2px; top: 2px } }\n      @layer { .x { top: 3px } }\n', { head: '    <link rel="stylesheet" href="../base.css" />\n', sheets: { 'base.css': '@layer zero, one;\n@layer zero { #a { color: gray; left: 9px } }\n' } })
    expect([shows('a', 'color'), shows('a', 'left'), shows('a', 'top')]).toEqual(['red', '1px', '3px'])
    expect(says('a', 'color').entry.layer).toBe('one.in')
  })

  it('are those of an @import, too, whose sheet is read where it stands', async () => {
    await open('<p id="a" class="x">A</p>', '      .x { left: 5px }\n', {
      head: '    <link rel="stylesheet" href="../app.css" />\n',
      sheets: {
        'app.css': '@layer base, top;\n@import "sub/late.css" layer(top) screen and (min-width: 900px);\n@import url(sub/base.css) layer(base);\n@import "sub/late.css" supports(display: nonsense);\n',
        'sub/base.css': '#a.x { color: gray; background: url(a.png) }\n',
        'sub/late.css': '.x { color: red }\n',
      },
    })
    expect(shows('a', 'color')).toBe('red')
    expect(says('a', 'color').entry).toMatchObject({ layer: 'top', sheet: { path: 'sub/late.css' } })
    // It counts its addresses from where it is, and a frame that is too narrow for one has the other.
    expect(shows('a', 'background-image')).toBe('url("../sub/a.png")')
    expect(shows('a', 'color', at(1280))).toBe('red')
    expect(said(rulesOf({ ...at(), width: 600 }, key('a')), 'color').value).toBe('gray')
  })
})

describe('when a rule holds', () => {
  it('is said within a rule as well as around it', async () => {
    await open('<div id="a" class="x"><p id="p" class="y">A</p></div>', '      .x { color: red; @media (min-width: 900px) { color: blue; & > .y { left: 1px } } @media (max-width: 500px) { color: green } @layer low { top: 1px } }\n')
    expect(shows('a', 'color')).toBe('blue')
    expect(shows('p', 'left')).toBe('1px')
    expect(said(rulesOf({ ...at(), width: 400 }, key('a')), 'color').value).toBe('green')
    expect(says('a', 'top').entry.layer).toBe('low')
  })

  it('is for the browser to say of a container', async () => {
    await open('<p id="a" class="x">A</p>', '      .x { color: red }\n      @container side (width > 20rem) { .x { color: blue } }\n      .x { @container (width < 9rem) { left: 1px } }\n')
    expect([shows('a', 'color'), shows('a', 'left')]).toEqual(['red', null])
    expect(shows('a', 'color', at(1280, { held: ['side (width > 20rem)'] }))).toBe('blue')
    expect(shows('a', 'left', at(1280, { held: ['(width < 9rem)'] }))).toBe('1px')
  })

  it('hangs on what the browser knows, and on nothing that only begins a movement', async () => {
    await open('<p id="a" class="x">A</p>', '      @supports (display: grid) { .x { color: red } }\n      @supports (display: nonsense) { .x { color: blue } }\n      @starting-style { .x { color: green } }\n')
    expect(shows('a', 'color')).toBe('red')
  })
})

describe('a scope', () => {
  const PAGE = '<section class="card" id="card"><p id="in">A</p><div class="end" id="end"><p id="past">B</p></div></section><p id="out">C</p>'
  it('ends where it says, and finds what it is itself', async () => {
    await open(PAGE, '      @scope (.card) to (.end) { p { color: red } :scope { left: 1px } > .end { top: 1px } }\n')
    expect(['in', 'past', 'out'].map((id) => shows(id, 'color'))).toEqual(['red', null, null])
    expect(shows('card', 'left')).toBe('1px')
    expect(shows('end', 'top')).toBeNull()
    expect(says('in', 'color').entry).toMatchObject({ count: 1, own: true })
  })
  it('wins over one that is further away, and not over more weight', async () => {
    await open(PAGE, '      @scope (.end) { p { color: red } }\n      @scope (.card) { p { color: blue } }\n      p { color: green }\n')
    expect(['in', 'past', 'out'].map((id) => shows(id, 'color'))).toEqual(['blue', 'red', 'green'])
    await open(PAGE, '      p.x, #past { color: green }\n      @scope (.end) { p { color: red } }\n')
    expect(shows('past', 'color')).toBe('green')
  })
})

describe('a change', () => {
  const own = (values, more) => change('a', values, more)

  it('goes into the condition that says it, within a rule or around one, and into its layer', async () => {
    await open('<p id="a" class="x">A</p>', '      @layer parts {\n        .x { color: red; @media (min-width: 900px) { color: blue } }\n      }\n      @container (width > 1px) { .x { left: 1px } }\n')
    await own({ color: 'teal', left: '2px' }, { more: { held: ['(width > 1px)'] } })
    expect(css()).toBe('@layer parts {\n  .x { color: red; @media (min-width: 900px) { color: teal } }\n}\n@container (width > 1px) { .x { left: 2px } }\n')
  })

  it('stands on the element where a stronger layer would hide it, though its own rule weighs more', async () => {
    await open('<p id="a" class="x y">A</p><p class="y">B</p>', '      @layer parts, late;\n      @layer parts { #a.x { margin: 0 } }\n      @layer late { .y { color: red } }\n')
    await own({ color: 'blue', margin: '4px' })
    expect(tag('a')).toBe('<p id="a" class="x y" style="color: blue">')
    expect(css()).toContain('#a.x { margin: 4px }')
  })

  it('is important where what it takes the place of is, and stays so', async () => {
    await open('<p id="a" class="x">A</p><p class="x">B</p>', '      .x { color: red !important; }\n')
    await own({ color: 'blue' })
    expect(tag('a')).toContain('style="color: blue !important"')
    expect(shows('a', 'color')).toBe('blue')
    await open('<p id="a" class="x">A</p>', '      .x { color: red !important; padding: 1px 2px !important }\n      #a { color: green }\n')
    await own({ color: 'blue', 'padding-left': '9px' })
    expect(css()).toContain('.x { color: blue !important; padding: 1px 2px 1px 9px !important }')
    // Who writes the rule itself says all of it.
    await change('a', {}, { work: (draft, view) => setStyle(draft, view, key('a'), { color: 'teal' }, rulesOf(view, key('a')).find(({ selector }) => selector === '.x'), undefined, true) })
    expect(css()).toContain('color: teal; padding')
  })

  it('for one width stands in the layer in which something important would win over it', async () => {
    await open('<p id="a" class="x">A</p><p class="x">B</p>', '      @layer utilities { .x { color: red !important } }\n', { widths: [1280, 390] })
    await own({ color: 'blue' }, { width: 390 })
    expect([shows('a', 'color', at(1280)), shows('a', 'color', at(390))]).toEqual(['red', 'blue'])
    expect(css()).toMatch(/@media \(max-width: 768px\) \{\n {2}@layer utilities \{/)
  })

  it('of a state holds past what the tag says, and past a rule that weighs more', async () => {
    await open('<a id="a" class="x" style="color: red; margin: 0">A</a><a class="x">B</a>', '      nav a.x, body a.x { left: 1px }\n')
    await change('a', {}, { more: { over: ['a'] }, work: (draft, view) => setState(draft, view, key('a'), { color: 'blue', left: '2px' }, 'hover', { name: 'go' }) })
    expect(tag('a')).toBe('<a id="a" class="x go" style="margin: 0">')
    const over = at(1280, { over: ['a'] })
    expect([shows('a', 'color'), shows('a', 'color', over), shows('a', 'left', over)]).toEqual(['red', 'blue', '2px'])
    // The next one goes into the same rule.
    await change('a', {}, { more: { over: ['a'] }, work: (draft, view) => setState(draft, view, key('a'), { color: 'teal' }, 'hover') })
    expect(css().match(/:hover/g)).toHaveLength(1)
    expect(shows('a', 'color', at(1280, { over: ['a'] }))).toBe('teal')
  })
})

describe('a part of an element that no tag stands for', () => {
  const part = (view, name = '::before') => ofPart(view, [key('a')], name)
  const on = (values, options = {}) => change('a', values, { ...options, work: (draft, view) => setStyle(draft, part(view), key('a'), values) })

  it('has rules of its own, which are not those of the element', async () => {
    await open('<p id="a" class="x">A</p><p class="x">B</p>', '      .x { color: red }\n      .x::before { content: "–"; color: blue }\n      #a:before { left: 1px }\n      .x::after { color: green }\n')
    expect(rulesOf(part(at()), key('a')).map(({ selector, count, own }) => [selector, count, own])).toEqual([['.x::before', 2, false], ['#a:before', 1, true]])
    expect(shows('a', 'color', part(at()))).toBe('blue')
    expect(shows('a', 'color')).toBe('red')
  })

  it('is written in a rule, and shows from then on', async () => {
    await open('<p id="a" class="x">A</p><p class="x">B</p>')
    await on({ color: 'red' })
    expect(css()).toBe('.x-2::before {\n  content: "";\n  color: red;\n}\n')
    expect(tag('a')).toBe('<p id="a" class="x x-2">')
    await on({ color: 'blue', left: '1px' })
    await change('a', {}, { work: (draft, view) => setStyle(draft, part(view, '::after'), key('a'), { content: '"!"' }) })
    expect(css()).toBe('.x-2::before {\n  content: "";\n  color: blue;\n  left: 1px;\n}\n.x-2::after {\n  content: "!";\n}\n')
    await on({ left: null })
    expect(css()).not.toContain('left')
  })

  it('wins over a stronger rule for others, holds only as far as the frame goes, and takes a state', async () => {
    await open('<p id="a" class="x">A</p><p class="x">B</p>', '      body p.x::before { content: "–"; color: blue }\n', { widths: [1280, 390] })
    await on({ color: 'red' }, { width: 390 })
    expect([shows('a', 'color', part(at(1280))), shows('a', 'color', part(at(390)))]).toEqual(['blue', 'red'])
    await change('a', {}, { work: (draft, view) => ownRule(draft, part(view), key('a'), { color: 'teal' }, { state: 'hover' }) })
    expect(css()).toContain(':hover::before {\n  color: teal;')
    expect(shows('a', 'color', part(at(1280, { over: ['a'] })))).toBe('teal')
  })
})

describe('on a page that is made for the phone first', () => {
  const CSS = '      .t { font-size: 20px; color: red }\n      .t { @media (width >= 48rem) { font-size: 40px } }\n'
  it('a change on the phone goes under the width from which the page says another', async () => {
    await open('<h1 id="a" class="t">A</h1>', CSS, { widths: [1280, 390] })
    expect(reachOf(board, board.frame('w390'))).toEqual({ query: '(width < 48rem)', most: 767.98, others: [1280] })
    await change('a', { 'font-size': '24px', color: 'blue' }, { width: 390 })
    expect([shows('a', 'font-size', at(1280)), shows('a', 'font-size', at(390))]).toEqual(['40px', '24px'])
    expect([shows('a', 'color', at(1280)), shows('a', 'color', at(390))]).toEqual(['red', 'blue'])
    expect(css()).toBe('.t { font-size: 24px; color: red }\n.t { @media (width >= 48rem) { font-size: 40px } }\n@media (width < 48rem) {\n  .t {\n    color: blue;\n  }\n}\n')
  })
  it('a change on the wide one goes where the page says it from a width on', async () => {
    await open('<h1 id="a" class="t">A</h1>', CSS, { widths: [1280, 390] })
    await change('a', { 'font-size': '48px' })
    expect([shows('a', 'font-size', at(1280)), shows('a', 'font-size', at(390))]).toEqual(['48px', '20px'])
  })
  it('a change on a frame between two holds there alone, where the page has a condition for that', async () => {
    await open('<h1 id="a" class="t">A</h1>', '      .t { color: red }\n      @media (640px <= width < 1024px) { .t { left: 1px } }\n', { widths: [1280, 768, 390] })
    expect(reachOf(board, board.frame('w768'))).toMatchObject({ least: 640, others: [1280, 390] })
    await change('a', { color: 'blue' }, { width: 768 })
    expect([1280, 768, 390].map((width) => shows('a', 'color', at(width)))).toEqual(['red', 'blue', 'red'])
  })
})

describe('a component made of a page with layers', () => {
  // made makes the element with an id a component, and tells what holds of others then.
  async function made(body, css, id, files) {
    const { project: at, board: on } = await boardOf({ home: [body, css] }, files)
    const { view, key: keyOf } = drawnFrame(on, 'home')
    const looks = (name, ids) => ids.map((of) => said(rulesOf(view, keyOf(of)), name)?.value ?? null)
    return {
      looks,
      async make() {
        await on.change('Make', 'You', (draft) => makeComponent(draft, view, keyOf(id), 'Tile'))
        view.draw(on, 'frames/home.html', { width: 400, height: 800, scheme: 'light' })
        return at.text('shop/components.css')
      },
    }
  }

  it('looks as it did: the layers keep their turns, and what only its place said of it is over them', async () => {
    const { looks, make } = await made('<nav id="nav"><a id="a" class="x y">A</a></nav>\n    <p id="b" class="y">B</p>', '      @layer base, parts;\n      @layer parts { .y { color: blue } nav .x { left: 1px } }\n      @layer base { #a.x { color: red; top: 1px } }\n      nav a { top: 2px }\n', 'a')
    const was = ['color', 'left', 'top'].map((name) => looks(name, ['a'])[0])
    expect(was).toEqual(['blue', '1px', '2px'])
    const sheet = await make()
    expect(['color', 'left', 'top'].map((name) => looks(name, ['a'])[0])).toEqual(was)
    expect(sheet.trimStart()).toMatch(/^(\/\*.*\*\/\s*)?@layer base, parts;/)
    expect(looks('color', ['b'])).toEqual(['blue'])
  })

  it('has a copy stand where a rule in a layer put it', async () => {
    const { looks, make } = await made('<section id="s"><p id="a">A</p><p>B</p></section>', '      @layer utilities { #s > p { margin-top: 16px } }\n', 'a')
    await make()
    expect(looks('margin-top', ['a'])).toEqual(['16px'])
  })

  it('does not give what one of it has for itself to those that are else alike', async () => {
    const { looks, make } = await made('<main><nav id="nav"><a id="a" class="link on">A</a><a id="b" class="link">B</a><a id="c" class="link">C</a></nav></main><b class="link on">D</b>', '      main a { left: 1px }\n      .link { top: 1px }\n      .on { color: red }\n', 'nav')
    await make()
    expect(looks('color', ['a', 'b', 'c'])).toEqual(['red', null, null])
    expect(looks('left', ['a', 'b', 'c'])).toEqual(['1px', '1px', '1px'])
  })
})

describe('a page that uses the design system', () => {
  const LINKS = ['../../../system/tokens.css', '../../../system/components.css'].map((href) => `    <link rel="stylesheet" href="${href}" />\n`).join('')
  const SHEET = '@layer base, components, utilities;\n@layer components {\n  .card { padding: 24px; color: red }\n  .late { left: 9px !important }\n}\n@layer utilities {\n  .p-4 { padding: 16px }\n  .p-6 { padding: 24px }\n}\n.over { top: 1px }\n'
  const use = (body, css = '') => open(body, css, { head: LINKS, system: { 'components.css': SHEET } })

  it('has its layers in the turns that the design system gives them', async () => {
    await use('<p id="a" class="card p-4 over">A</p>', '      @layer utilities { .over { color: teal; top: 2px } }\n      @layer base { #a { color: gray; padding: 1px } }\n')
    expect(['color', 'padding', 'top'].map((name) => shows('a', name))).toEqual(['teal', '16px', '1px'])
    expect(says('a', 'padding').entry).toMatchObject({ layer: 'utilities', sheet: { path: '../../system/components.css' } })
  })

  it('says a change of one element itself, and the design system stays as it is', async () => {
    await use('<p id="a" class="card late over">A</p><p class="card">B</p>')
    await change('a', { color: 'blue', left: '1px', top: '3px' })
    expect(['color', 'left', 'top'].map((name) => shows('a', name))).toEqual(['blue', '1px', '3px'])
    expect(tag('a')).toMatch(/style="/)
    expect(project.text('design/system/components.css')).toBe(SHEET)
  })

  it('has a state of one element win over what the design system says of all', async () => {
    await use('<p id="a" class="card late">A</p><p class="card late">B</p>')
    await change('a', {}, { more: { over: ['a'] }, work: (draft, view) => setState(draft, view, key('a'), { color: 'blue', left: '1px' }, 'hover') })
    const over = at(1280, { over: ['a'] })
    expect(['color', 'left'].map((name) => shows('a', name, over))).toEqual(['blue', '1px'])
    expect(['color', 'left'].map((name) => shows('a', name))).toEqual(['red', '9px'])
    expect(project.text('design/system/components.css')).toBe(SHEET)
  })

  it('has a rule of the design system that a person chose change there, for every board', async () => {
    await use('<p id="a" class="card">A</p>')
    await change('a', {}, { work: (draft, view) => setStyle(draft, view, key('a'), { color: 'blue' }, rulesOf(view, key('a')).find(({ selector }) => selector === '.card')) })
    await board.spread
    expect(project.text('design/system/components.css')).toBe(SHEET.replace('color: red', 'color: blue'))
    expect(tag('a')).toBe('<p id="a" class="card">')
  })

  it('has its classes on offer', async () => {
    await use('<p id="a" class="p-6">A</p>')
    expect(alikes(at(), 'p-6')).toEqual(['p-4', 'p-6'])
    expect(catalogue(at()).get('p-4').isUtility).toBe(true)
  })
})
