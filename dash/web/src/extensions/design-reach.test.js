// How far a change of a page's looks goes in Design: at every size on the first frame of a page, and only there on another
// one, in a condition of the page's rules. A stand-in for a drawn frame says which rules hold.
import { beforeEach, describe, expect, it } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { value, walk } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { media } from '../../../internal/extensions/builtin/design/doc/css.js'
import { limitOf, reachOf, reachTo, saysReach, windowOf } from '../../../internal/extensions/builtin/design/doc/reach.js'
import { addCss, ownRule, rulesOf, said, setStyle, unsaid } from '../../../internal/extensions/builtin/design/doc/style.js'
import { ofAll, sweep } from '../../../internal/extensions/builtin/design/doc/within.js'
import { sheetsOf } from '../../../internal/extensions/builtin/design/view/frame.js'
import { fakeBridge } from './fake-bridge.js'

const FILE = 'frames/home.html'
let project
let board

// open makes a board whose frames show one page at some widths, the first of them for every size.
async function open(body, css = '', widths = [1280, 390], sheets = {}) {
  const links = Object.keys(sheets).map((path) => `    <link rel="stylesheet" href="../${path}" />\n`).join('')
  project = fakeBridge({
    'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: widths.map((width, i) => ({ id: `w${width}`, title: `${width}`, file: FILE, x: i * 2000, y: 0, width, height: 800 })) }),
    [`shop/${FILE}`]: `<!doctype html>\n<html>\n  <head>\n${links}    <style>\n${css}    </style>\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`,
    ...Object.fromEntries(Object.entries(sheets).map(([path, text]) => [`shop/${path}`, text])),
  })
  board = await Board.open(project.bridge, 'shop')
}
// at is the page as a frame has it, as style.js knows one: the page as jsdom has it, with the keys of the board's page.
function at(width, more = {}) {
  const page = board.page(FILE)
  const root = document.createElement('div')
  const els = new Map()
  const build = (node, into) => {
    for (const child of node.children) {
      if (child.type !== 'element') continue
      const el = document.createElement(child.tag)
      for (const a of child.attrs) el.setAttribute(a.name, a.value)
      els.set(child.key, el)
      into.append(el)
      build(child, el)
    }
  }
  build(page.root, root)
  const reach = reachOf(board, board.frame(`w${width}`))
  return { width, height: 800, scheme: 'light', board, page, file: FILE, root, sheets: sheetsOf(board, page, FILE), el: (key) => els.get(key) ?? null, reach: reach && { ...reach, ...more } }
}
const key = (id) => {
  const all = [...walk(board.page(FILE).root)].filter((n) => n.type === 'element')
  return (all.find((n) => value(n, 'id') === id) ?? all.find((n) => n.tag === id)).key
}
// change styles an element on the frame of a width; to names the rule that is meant.
async function change(width, id, values, { to = null, ...more } = {}) {
  await board.change('Style', 'You', (draft) => {
    const view = at(width, more)
    const rules = rulesOf(view, key(id))
    setStyle(draft, view, key(id), values, to && (rules.find((entry) => entry.selector === to) ?? to), rules)
    sweep(draft)
  })
}
const text = () => project.text(`shop/${FILE}`)
const css = () => /<style>\n([\s\S]*?) *<\/style>/.exec(text())[1].replace(/^ {6}/gm, '')
const tag = (id) => new RegExp(`<[^>]*id="${id}"[^>]*>`).exec(text())[0]
// shows is what a property comes to on the frame of a width.
const shows = (width, id, name) => said(rulesOf(at(width), key(id)), name)?.value ?? null

describe('how far a change goes', () => {
  beforeEach(() => open('<h1 id="h">Hi</h1>'))

  it('is read from a condition that asks for a width and nothing else', () => {
    expect(['(max-width: 768px)', 'screen and (max-width: 40em)', '(width <= 640px)', '(width<640px)'].map(limitOf)).toEqual([{ most: 768 }, { most: 640 }, { most: 640 }, { most: 639.98 }])
    expect(['(min-width: 64rem)', '(width > 480px)'].map(limitOf)).toEqual([{ least: 1024 }, { least: 480.02 }])
    expect(['', 'print', '(orientation: landscape)', '(min-width: 9px) and (max-width: 1px)', '(prefers-color-scheme: dark)', '(max-height: 9px)', '(max-width: 9px), print', 'not all', '(min-width: 50vw)'].map(limitOf)).toEqual(Array(9).fill(null))
  })

  it.each([
    ['(min-width: 640px) and (max-width: 1023px)', { least: 640, most: 1023 }],
    ['(400px <= width < 900px)', { least: 400, most: 899.98 }],
    ['(width >= 40rem)', { least: 640 }],
    ['(48rem > width)', { most: 767.98 }],
    ['not all and (min-width: 768px)', { most: 767.98 }],
    ['not (max-width: 600px)', { least: 600.02 }],
    ['(min-width: calc(40rem + 1px))', { least: 641 }],
    ['(min-width: 640px)and (min-width: 768px)', { least: 768 }],
  ])('is read from %s, too', (query, limit) => {
    expect(limitOf(query)).toEqual(limit)
    // At its edge a browser would say the same.
    for (const [width, isIn] of [[limit.least, true], [limit.least - 0.05, false], [limit.most, true], [limit.most + 0.05, false]]) if (width) expect(media(query, { width, height: 800 })).toBe(isIn)
  })

  it('is every size on the first frame of a page, and on one that is as wide', async () => {
    await open('<h1>Hi</h1>', '', [1280, 390])
    expect(reachOf(board, board.frame('w1280'))).toBeNull()
    expect(reachOf(board, { ...board.frame('w1280'), id: 'dark' })).toBeNull()
    expect(reachOf(board, { ...board.frame('w1280'), file: 'components/card.html' })).toBeNull()
  })

  it.each([
    [[1280, 390], 390, '(max-width: 768px)', [1280], 'Up to 768 px'],
    [[1280, 768, 390], 390, '(max-width: 640px)', [1280, 768], 'Up to 640 px'],
    [[1280, 768, 390], 768, '(max-width: 1024px)', [1280], 'Up to 1024 px'],
    [[1440, 834], 834, '(max-width: 1024px)', [1440], 'Up to 1024 px'],
    // The first is the one that was begun with: a phone, here.
    [[390, 1280], 1280, '(min-width: 768px)', [390], 'From 768 px'],
    [[1280, 1440, 390], 1440, '(min-width: 1440px)', [1280, 390], 'From 1440 px'],
    [[400, 390], 390, '(max-width: 390px)', [400], 'Up to 390 px'],
  ])('of frames %j, on that of %i is %s', async (widths, width, query, others, words) => {
    await open('<h1>Hi</h1>', '', widths)
    const reach = reachOf(board, board.frame(`w${width}`))
    expect([reach.query, reach.others, saysReach(reach)]).toEqual([query, others, words])
  })

  it('goes by the conditions that the page has already, the tightest that holds', async () => {
    await open('<h1>Hi</h1>', '      @media (max-width: 56.25em) { h1 { margin: 0; } }\n      @media screen and (max-width: 600px) { h1 { margin: 1px; } }\n      @media (max-width: 320px) { h1 { margin: 2px; } }\n')
    expect(reachOf(board, board.frame('w390'))).toEqual({ query: 'screen and (max-width: 600px)', most: 600, others: [1280] })
    expect(reachTo(board, FILE, 'most', 900)).toEqual({ query: '(max-width: 56.25em)', most: 900, others: [1280, 901] })
    expect(reachTo(board, FILE, 'least', 500)).toEqual({ query: '(min-width: 500px)', least: 500, others: [390, 499] })
  })
})

describe('a change on a narrower frame', () => {
  const HOME = '<main><h1 id="h" style="font-size: 52px; margin: 0">Make time for tea</h1><p id="p" class="lead">Loose leaf</p></main>'

  it('holds only there, and what the tag said goes to a rule for every size', async () => {
    await open(HOME, '      .lead { color: gray; }\n')
    await change(390, 'h', { 'font-size': '32px' })
    expect(tag('h')).toBe('<h1 id="h" style="margin: 0" class="make-time-for-tea">')
    expect(css()).toBe('.lead { color: gray; }\n.make-time-for-tea {\n  font-size: 52px;\n}\n@media (max-width: 768px) {\n  .make-time-for-tea {\n    font-size: 32px;\n  }\n}\n')
    expect([shows(1280, 'h', 'font-size'), shows(390, 'h', 'font-size')]).toEqual(['52px', '32px'])
  })

  it('goes into the rule that the element has there already, and is one class however much is said', async () => {
    await open(HOME)
    await change(390, 'h', { 'font-size': '32px' })
    await change(390, 'h', { 'letter-spacing': '-1px', 'font-size': '30px' })
    expect(css()).toBe('.make-time-for-tea {\n  font-size: 52px;\n}\n@media (max-width: 768px) {\n  .make-time-for-tea {\n    font-size: 30px;\n    letter-spacing: -1px;\n  }\n}\n')
    // A drag says one thing after the other in one draft, each from the rules that it began with.
    await open(HOME)
    await board.change('Size it', 'You', (draft) => {
      const view = at(390)
      const rules = rulesOf(view, key('h'))
      setStyle(draft, view, key('h'), { width: '300px' }, null, rules)
      setStyle(draft, view, key('h'), { left: '20px' }, null, rules)
      setStyle(draft, view, key('h'), { margin: '4px' }, null, rules)
    })
    expect(css()).toBe('.make-time-for-tea {\n  margin: 0;\n}\n@media (max-width: 768px) {\n  .make-time-for-tea {\n    width: 300px;\n    left: 20px;\n    margin: 4px;\n  }\n}\n')
    expect(tag('h')).toBe('<h1 id="h" style="font-size: 52px;" class="make-time-for-tea">')
  })

  it('stays when the first frame changes, whatever was said there before', async () => {
    await open(HOME)
    await change(390, 'h', { 'font-size': '32px', display: 'grid' })
    await change(1280, 'h', { 'font-size': '64px' })
    // Nothing for every size said how it is laid out: on its tag that would win on the phone, too.
    await change(1280, 'h', { display: 'flex', color: 'red' })
    expect([shows(1280, 'h', 'font-size'), shows(390, 'h', 'font-size'), shows(1280, 'h', 'display'), shows(390, 'h', 'display')]).toEqual(['64px', '32px', 'flex', 'grid'])
    expect(tag('h')).toBe('<h1 id="h" style="margin: 0" class="make-time-for-tea">')
  })

  it('gives the first frame a rule before those for a width, where it had none', async () => {
    await open('<p id="p" class="lead">Hi</p>', '      /* For phones */\n      @media (max-width: 640px) {\n        .lead { display: none; }\n      }\n')
    await change(1280, 'p', { display: 'flex' })
    expect(css()).toBe('.lead {\n  display: flex;\n}\n/* For phones */\n@media (max-width: 640px) {\n  .lead { display: none; }\n}\n')
    expect([shows(1280, 'p', 'display'), shows(390, 'p', 'display')]).toEqual(['flex', 'none'])
  })

  it('wins over what others share, by their selector where a class is not enough', async () => {
    await open('<section class="hero"><p id="a" class="title">A</p><p id="b" class="title">B</p></section>', '      .hero .title { color: red; margin: 4px !important; }\n')
    await change(390, 'a', { color: 'blue', margin: '8px' })
    expect(css()).toContain('@media (max-width: 768px) {\n  .hero .title.a {\n    color: blue;\n    margin: 8px !important;\n  }\n}')
    expect([shows(390, 'a', 'color'), shows(390, 'b', 'color'), shows(1280, 'a', 'color')]).toEqual(['blue', 'red', 'red'])
    expect(shows(390, 'a', 'margin-top')).toBe('8px')
  })

  it('keeps the wide frame as it was, where the tag won over a stronger rule', async () => {
    await open('<section class="hero"><p id="a" class="title" style="color: green">A</p><p class="title">B</p></section>', '      .hero .title { color: red; }\n')
    await change(390, 'a', { color: 'blue' })
    expect([shows(1280, 'a', 'color'), shows(390, 'a', 'color')]).toEqual(['green', 'blue'])
    expect(css()).toBe('.hero .title { color: red; }\n.hero .title.a {\n  color: green;\n}\n@media (max-width: 768px) {\n  .hero .title.a {\n    color: blue;\n  }\n}\n')
  })

  it('takes whole words off the tag, and says one side of them only there', async () => {
    await open('<main id="m" style="padding: 24px 32px; gap: 8px">Hi</main>')
    await change(390, 'm', { 'padding-left': '16px', 'padding-right': '16px' })
    expect(tag('m')).toBe('<main id="m" style="gap: 8px" class="hi">')
    expect(css()).toBe('.hi {\n  padding: 24px 32px;\n}\n@media (max-width: 768px) {\n  .hi {\n    padding-left: 16px;\n    padding-right: 16px;\n  }\n}\n')
  })

  it('stands behind that of a wider frame, whichever came first', async () => {
    await open(HOME, '', [1280, 768, 390])
    await change(390, 'h', { 'font-size': '28px' })
    await change(768, 'h', { 'font-size': '40px' })
    expect([1280, 768, 390].map((width) => shows(width, 'h', 'font-size'))).toEqual(['52px', '40px', '28px'])
    expect(css().match(/@media [^{]+/g)).toEqual(['@media (max-width: 1024px) ', '@media (max-width: 640px) '])
    // What a tablet says holds on a phone too, until that says another.
    await change(768, 'h', { 'letter-spacing': '-1px' })
    expect([shows(390, 'h', 'letter-spacing'), shows(1280, 'h', 'letter-spacing')]).toEqual(['-1px', null])
    await change(390, 'h', { 'letter-spacing': '0' })
    expect([shows(768, 'h', 'letter-spacing'), shows(390, 'h', 'letter-spacing')]).toEqual(['-1px', '0'])
  })

  it('is for the page itself in the words of a page', async () => {
    await open(HOME, '      body { padding: 64px; }\n')
    await change(390, 'body', { padding: '16px' })
    expect(css()).toBe('body { padding: 64px; }\n@media (max-width: 768px) {\n  body {\n    padding: 16px;\n  }\n}\n')
  })

  it('goes to what a page says for a phone first, where a wider frame says another', async () => {
    // A page that begins with the phone: the rule for every size is seen only there.
    await open('<p id="p" class="card">Hi</p>', '      .card { width: 100%; color: red; }\n      @media (min-width: 640px) { .card { width: 384px; } }\n')
    await change(390, 'p', { width: '90%', color: 'blue' })
    expect(css()).toBe('.card { width: 90%; color: red; }\n@media (min-width: 640px) { .card { width: 384px; } }\n@media (max-width: 639.98px) {\n  .card {\n    color: blue;\n  }\n}\n')
    // Begun on the phone, a wider frame says what holds from a width on.
    await open('<p id="p" class="card">Hi</p>', '      .card { color: red; }\n', [390, 1280])
    await change(1280, 'p', { color: 'blue' })
    expect(css()).toBe('.card { color: red; }\n@media (min-width: 768px) {\n  .card {\n    color: blue;\n  }\n}\n')
  })

  it('is one for a state, too', async () => {
    await open('<a id="a" class="go">Go</a>', '      .go { color: red; }\n      .go:hover { color: blue; }\n')
    await board.change('Style', 'You', (draft) => ownRule(draft, at(390), key('a'), { color: 'green' }, { state: 'hover' }))
    expect(css()).toBe('.go { color: red; }\n.go:hover { color: blue; }\n@media (max-width: 768px) {\n  .go:hover {\n    color: green;\n  }\n}\n')
  })
})

describe('what a narrower frame need not say', () => {
  it('is what holds at every size as well', async () => {
    await open('<div id="a" class="card">A</div>', '      .card { display: flex; padding: 8px 16px; width: 384px; }\n')
    await change(390, 'a', { display: 'flex', 'flex-direction': 'column', 'padding-left': '16px', width: '384px' })
    expect(css()).toBe('.card { display: flex; padding: 8px 16px; width: 384px; }\n@media (max-width: 768px) {\n  .card {\n    flex-direction: column;\n  }\n}\n')
    // One side is another: the four together are to be said.
    await change(390, 'a', { padding: '8px 16px' })
    expect(css()).not.toContain('    padding')
    await change(390, 'a', { padding: '8px' })
    expect(css()).toContain('    padding: 8px;\n')
  })

  it('goes when a change comes back to that', async () => {
    await open('<div id="a" class="card">A</div>', '      .card { width: 384px; }\n')
    await change(390, 'a', { width: '300px', color: 'red' })
    await change(390, 'a', { width: '384px' })
    expect(css()).toBe('.card { width: 384px; }\n@media (max-width: 768px) {\n  .card {\n    color: red;\n  }\n}\n')
    await change(390, 'a', { width: '300px' }, { to: '.card' })
    await change(390, 'a', { width: '384px', color: null }, { to: '.card' })
    expect(css()).toBe('.card { width: 384px; }\n')
  })

  it('is still said where a frame between the two says another', async () => {
    await open('<div id="a" class="card">A</div>', '      .card { width: 384px; }\n      @media (max-width: 1024px) { .card { width: 320px; } }\n', [1280, 768, 390])
    await change(390, 'a', { width: '384px' })
    expect([1280, 768, 390].map((width) => shows(width, 'a', 'width'))).toEqual(['384px', '320px', '384px'])
  })
})

describe('several things changed alike on a narrower frame', () => {
  const CARDS = '<div id="box"><div id="a" class="card" data-component="card">A</div><div id="b" class="card" data-component="card">B</div></div><p id="p">P</p>'
  // alike changes some of them as the studio does: each knows of the selector that finds them all.
  const alike = (ids, values) => board.change('Style', 'You', (draft) => {
    const all = ofAll(at(390), ids.map(key))
    for (const id of ids) {
      const view = at(390, { all })
      setStyle(draft, view, key(id), values, null, rulesOf(view, key(id)))
    }
    sweep(draft)
  })

  it('share the rule that finds them all', async () => {
    await open(CARDS, '', [1280, 390], { 'components.css': '.card {\n  width: 384px;\n}\n' })
    await alike(['a', 'b'], { width: 'auto', 'align-self': 'stretch' })
    expect(css()).toBe('@media (max-width: 768px) {\n  .card {\n    width: auto;\n    align-self: stretch;\n  }\n}\n')
    await alike(['a', 'b'], { width: '100%' })
    expect(css()).toBe('@media (max-width: 768px) {\n  .card {\n    width: 100%;\n    align-self: stretch;\n  }\n}\n')
    // One of them by itself has its own, which wins.
    await change(390, 'a', { width: '50%' })
    expect([shows(390, 'a', 'width'), shows(390, 'b', 'width'), shows(1280, 'a', 'width')]).toEqual(['50%', '100%', '384px'])
    expect(tag('a')).toBe('<div id="a" class="card card-2" data-component="card">')
    // Both of them again: also that one follows.
    await alike(['a', 'b'], { width: '90%' })
    expect([shows(390, 'a', 'width'), shows(390, 'b', 'width')]).toEqual(['90%', '90%'])
  })

  it('have one each where no selector finds just them, or what one says for itself would win', async () => {
    await open(`${CARDS}<div class="card">C</div>`)
    await alike(['a', 'b'], { width: '100%' })
    expect([tag('a'), tag('b')]).toEqual(['<div id="a" class="card card-2" data-component="card">', '<div id="b" class="card card-3" data-component="card">'])
    await open(CARDS, '      #box .card { color: red; }\n')
    await alike(['a', 'b'], { color: 'blue' })
    expect([shows(390, 'a', 'color'), shows(390, 'b', 'color'), shows(1280, 'b', 'color')]).toEqual(['blue', 'blue', 'red'])
  })

  it('keep what each says on its tag at the other widths', async () => {
    await open('<p id="a" class="t" style="width: 1px">A</p><p id="b" class="t">B</p>')
    await alike(['a', 'b'], { width: '9px' })
    expect([shows(1280, 'a', 'width'), shows(390, 'a', 'width'), shows(1280, 'b', 'width'), shows(390, 'b', 'width')]).toEqual(['1px', '9px', null, '9px'])
  })

  it('are found by their place in things that are alike, where they wear nothing', async () => {
    await open([1, 2, 3].map((n) => `<p class="row"><b id="b${n}">Tea</b><i id="i${n}">2</i></p>`).join('') + '<p id="p"><i id="i4">3</i></p>')
    expect(ofAll(at(390), ['i1', 'i2', 'i3'].map(key))).toBe('.row > :nth-child(2)')
    // Not some of the rows, nor things that stand at two places, nor one that stands elsewhere.
    for (const ids of [['i1', 'i2'], ['b1', 'i2', 'i3'], ['i1', 'i2', 'i3', 'i4'], ['b1', 'i1']]) expect(ofAll(at(390), ids.map(key))).toBe(null)
  })

  it('gives a box of cards a name for a class that says so', async () => {
    await open(CARDS)
    await change(390, 'box', { gap: '8px' })
    expect(tag('box')).toBe('<div id="box" class="cards">')
  })
})

describe('the page of a component', () => {
  it('is seen in the window of the first page of the board, which has no room to say of itself', async () => {
    await open('<p>Hi</p>', '', [1440, 390])
    expect(windowOf(board, 'components/card.html', { width: 200, height: 40 })).toEqual({ width: 1440, height: 800 })
    expect(windowOf(board, FILE, { width: 390, height: 844 })).toEqual({ width: 390, height: 844 })
    expect(windowOf({ frames: [{ file: 'components/card.html', width: 200, height: 40 }] }, 'components/card.html', { width: 200, height: 40 })).toEqual({ width: 1280, height: 800 })
  })
})

describe('a rule that a person chose, on a narrower frame', () => {
  const SHEETS = { 'components.css': '.card {\n  width: 384px;\n}\n' }

  it('gets one with its selector for that width, in its own sheet', async () => {
    await open('<div id="a" class="card">A</div><div id="b" class="card">B</div>', '', [1280, 390], SHEETS)
    await change(390, 'a', { width: '100%' }, { to: '.card' })
    expect(project.text('shop/components.css')).toBe('.card {\n  width: 384px;\n}\n@media (max-width: 768px) {\n  .card {\n    width: 100%;\n  }\n}\n')
    expect([shows(390, 'b', 'width'), shows(1280, 'b', 'width')]).toEqual(['100%', '384px'])
    await change(390, 'b', { width: '90%', gap: '4px' }, { to: '.card' })
    expect(project.text('shop/components.css')).toBe('.card {\n  width: 384px;\n}\n@media (max-width: 768px) {\n  .card {\n    width: 90%;\n    gap: 4px;\n  }\n}\n')
  })

  it('shows on the element itself, also where that says another by itself', async () => {
    await open('<div id="a" class="card" style="width: 200px">A</div><div id="b" class="card">B</div>', '', [1280, 390], SHEETS)
    await change(390, 'a', { width: '100%' }, { to: '.card' })
    expect([shows(390, 'a', 'width'), shows(390, 'b', 'width'), shows(1280, 'a', 'width'), shows(1280, 'b', 'width')]).toEqual(['100%', '100%', '200px', '384px'])
  })
})

describe('what is said only there', () => {
  const CARD = ['<div id="a" class="card">A</div><div class="card">B</div>', '      .card { border: 2px solid red; }\n      .own { border-width: 1px; }\n']

  it('is as if nobody had said it with its first value, where the page says another for every size', async () => {
    await open(...CARD)
    const gone = (width, name, first) => unsaid({ rules: rulesOf(at(width), key('a')), view: at(width) }, name, first)
    expect([gone(390, 'border-top-width', '0'), gone(390, 'color', 'black')]).toEqual(['0', null])
    await change(390, 'a', { 'border-width': '0' })
    expect([shows(390, 'a', 'border-top-width'), shows(1280, 'a', 'border-top-width')]).toEqual(['0', '2px'])
  })

  it('goes, with its rule and the condition around it, once nothing is left of it', async () => {
    await open('<h1 id="h" class="t">Hi</h1>', '      .t { color: red; }\n')
    await change(390, 'h', { color: 'blue', margin: '0' })
    await change(390, 'h', { color: null })
    expect(css()).toBe('.t { color: red; }\n@media (max-width: 768px) {\n  .t {\n    margin: 0;\n  }\n}\n')
    await change(390, 'h', { margin: null })
    expect(css()).toBe('.t { color: red; }\n')
  })

  it('gives way to a change on that frame that is for every size', async () => {
    await open('<h1 id="h" style="color: red">Hi</h1>')
    await change(390, 'h', { color: 'blue', margin: '0' })
    await change(390, 'h', { color: 'green' }, { wide: true })
    expect([shows(1280, 'h', 'color'), shows(390, 'h', 'color'), shows(390, 'h', 'margin-top')]).toEqual(['green', 'green', '0'])
    expect(css()).toBe('.hi {\n  color: green;\n}\n@media (max-width: 768px) {\n  .hi {\n    margin: 0;\n  }\n}\n')
  })
})

describe('the CSS that an AI gives', () => {
  it('has its rules for every size before those for a width, and one for a width in the condition that is there', async () => {
    await open('<h1 id="h" class="t">Hi</h1>', '      h1 { margin: 0; }\n      @media (max-width: 768px) {\n        .t { font-size: 28px; }\n      }\n')
    await board.change('Style', 'Claude', (draft) => addCss(draft, FILE, '.t { font-size: 60px }\n@media (width <= 768px) { h1 { margin: 4px } }'))
    expect(css()).toBe('h1 { margin: 0; }\n.t { font-size: 60px }\n@media (max-width: 768px) {\n  .t { font-size: 28px; }\n  h1 { margin: 4px }\n}\n')
    expect([shows(1280, 'h', 'font-size'), shows(390, 'h', 'font-size')]).toEqual(['60px', '28px'])
  })
})
