// A whole page on a phone as somebody would have drawn it: a calendar keeps its columns, tabs and tables scroll, the rows of a
// list stay rows, a header takes few lines, and only what needs the room gives way.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkFrame } from '../../../internal/extensions/builtin/design/view/check.js'
import { saysSizes, studioOf, wideAndPhone as both } from './drawn-frame.js'

let lengths // what a thing says of its width and its height, by its id: [px, px]
beforeEach(() => {
  lengths = {}
  saysSizes(() => lengths)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 0] }) })
})
afterEach(() => {
  delete HTMLElement.prototype.computedStyleMap
  document.body.replaceChildren()
})

const FLEX = { display: 'flex', columnGap: '16px', rowGap: '16px' }
const gridOf = (...columns) => ({ display: 'grid', columnGap: '16px', rowGap: '16px', gridTemplateColumns: columns.map((n) => `${n}px`).join(' ') })
const numbers = (n) => Array.from({ length: n }, (_, i) => i + 1)
// side has things stand side by side from x on, each as wide as it says: {id: box}.
const side = (x, gap, sizes, y = 0) => {
  const boxes = {}
  for (const [id, [width, height = 24]] of Object.entries(sizes)) {
    boxes[id] = [x, y, width, height]
    x += width + gap
  }
  return boxes
}

// inWords has the words of some things be in one line of so many px, by their id, whatever box they stand in.
function inWords(widths) {
  const given = Range.prototype.getClientRects
  Range.prototype.getClientRects = function () {
    const width = widths[this.startContainer.id]
    return width ? [{ left: 0, right: width, top: 0, bottom: 24, width, height: 24 }] : given.call(this)
  }
}
afterEach(() => delete Range.prototype.getClientRects)

describe('what says that it is wider than a phone', () => {
  it('takes the room there is first: a calendar keeps its seven columns', async () => {
    const body = `<div id="month">${numbers(7).map((n) => `<p id="d${n}">${n}</p>`).join('')}</div>`
    const drawn = (at) => ({ styles: { month: { ...gridOf(...Array(7).fill(89)) } }, boxes: { body: at, month: [24, 0, 720, 40], ...side(24, 16, Object.fromEntries(numbers(7).map((n) => [`d${n}`, [89]]))) } })
    lengths = { month: [720] }
    const it = await both(body, drawn([0, 0, 1280, 800]), drawn([0, 0, 390, 800]), '      #month { display: grid; width: 720px; grid-template-columns: repeat(7, 1fr); }\n')
    expect(it.says()).toEqual(['#month fill'])
    expect(await it.fit()).toBe('#month {\n  width: auto;\n}')
  })
})

describe('tabs and tables', () => {
  const TABS = `<div id="tabs">${['Overview', 'How it tastes', 'Where it grows', 'Reviews'].map((name, i) => `<a id="t${i}" href="#">${name}</a>`).join('')}</div>`
  const drawn = (width, more = {}, tab = {}) => ({
    styles: { tabs: { ...FLEX, borderBottomWidth: '1px', ...more }, ...Object.fromEntries(numbers(4).map((n) => [`t${n - 1}`, { whiteSpace: 'nowrap', ...tab }])) },
    boxes: { tabs: [24, 0, width, 40], ...side(24, 16, Object.fromEntries(numbers(4).map((n) => [`t${n - 1}`, [120]]))) },
  })

  it('tabs over a line scroll, as they do in an app', async () => {
    const it = await both(TABS, drawn(1232), drawn(342))
    expect(it.says()).toEqual(['#tabs scroll'])
    expect(await it.fit()).toBe('.tabs {\n  overflow-x: auto;\n  scrollbar-width: none;\n}')
  })

  it('other links go on in the next line, and what scrolls already is left alone', async () => {
    for (const [more, tab] of [[{ borderBottomWidth: '0px' }], [{ borderTopWidth: '1px' }], [{}, { whiteSpace: 'normal' }]]) expect((await both(TABS, drawn(1232, more, tab), drawn(342, more, tab))).says()).toEqual(['#tabs wrap'])
    // Something that says that it holds tabs does, whatever it looks like. Its words are to stay in one line then.
    const plain = [{ borderBottomWidth: '0px' }, { whiteSpace: 'normal' }]
    const said = await both(TABS.replace('id="tabs"', 'id="tabs" role="tablist"'), drawn(1232, ...plain), drawn(342, ...plain))
    expect(await said.fit()).toBe('.tabs {\n  overflow-x: auto;\n  scrollbar-width: none;\n  white-space: nowrap;\n}')
    expect((await both(TABS, drawn(1232), drawn(342, { overflowX: 'auto' }))).says()).toEqual([])
  })

  const table = (words) => `<table id="table"><tr id="row"><td id="a">Earl Grey</td><td id="b">${words}</td></tr></table>`
  const page = (width, cell, styles = {}) => ({ styles, boxes: { body: [0, 0, width, 800], section: [24, 0, width - 48, 80], table: [24, 0, Math.max(width - 48, 409), 40], row: [24, 0, Math.max(width - 48, 409), 40], ...side(24, 0, { a: [120], b: [cell] }) } })

  it('a table scrolls in the box that holds nothing else, with short words in one line', async () => {
    const body = `<section id="section">${table('80 °C')}</section>`
    const it = await both(body, page(1280, 180), page(390, 180))
    expect(it.says()).toEqual(['#table scroll'])
    const said = await it.fit()
    expect(said).toContain('.section {\n  overflow-x: auto;\n}')
    expect(said).toContain('.table {\n  white-space: nowrap;\n}')
    for (const one of ['section', 'table']) expect((await both(body, page(1280, 180), page(390, 180, { [one]: { overflowX: 'auto' } }))).says()).toEqual([])
  })

  it('and by itself where more stands beside it, with long words in as many lines as they take', async () => {
    const it = await both(`<section id="section"><h2 id="title">Teas</h2>${table('Slow tea from small gardens above the river')}</section>`, page(1280, 600), page(390, 200))
    expect(await it.fit()).toBe('.table {\n  overflow-x: auto;\n  display: block;\n}')
  })
})

describe('the rows of a list', () => {
  const names = ['Milk oolong', 'Smoky lapsang souchong', 'Sencha']
  const rows = (second = () => 'width: 120px') => `<ul>${names.map((name, i) => `<li id="r${i}" class="row"><div id="w${i}" class="what">${name}, slow tea from small gardens</div><span id="n${i}" style="${second(i)}">2 × 50 g</span><b id="p${i}">€ 14.00</b></li>`).join('')}</ul>`
  // The words have what the others leave: how wide those are on the wide page and on the phone, and how wide the words in them.
  const drawn = (width, words, high, style = FLEX, each = [120, 58]) => {
    const styles = Object.fromEntries(names.flatMap((_, i) => [[`r${i}`, style], ...(style.display === 'flex' ? [[`w${i}`, { flexGrow: '1' }]] : [])]))
    const boxes = Object.fromEntries(names.flatMap((_, i) => Object.entries({ [`r${i}`]: [24, i * 80, width, high], ...side(24, 16, { [`w${i}`]: [words, high], [`n${i}`]: [each[0]], [`p${i}`]: [each[1]] }, i * 80) })))
    return { styles, boxes }
  }
  const words = (it) => (inWords(Object.fromEntries(names.flatMap((_, i) => [[`n${i}`, 62], [`p${i}`, 50]]))), it)

  it('stay rows: what says a width gives up what it does not need, in one rule for all of them', async () => {
    lengths = Object.fromEntries(names.map((_, i) => [`n${i}`, [120]]))
    const it = words(await both(rows(), drawn(1232, 1022, 48), drawn(342, 90, 144)))
    expect(it.says()).toEqual(['#r0 hug', '#r1 hug', '#r2 hug'])
    expect(await it.fit()).toBe('.row > :nth-child(2) {\n  width: auto;\n}')
    // What stood on their tags holds at every size, and says so once.
    expect(await it.text()).toContain('      .row > :nth-child(2) {\n        width: 120px;\n      }\n      @media')
    expect(await it.text()).toContain('<span id="n0">2 × 50 g</span>')
  })

  it('which says of each by itself what was not the same', async () => {
    lengths = Object.fromEntries(names.map((_, i) => [`n${i}`, [120 + i]]))
    const it = words(await both(rows((i) => `width: ${120 + i}px`), drawn(1232, 1022, 48), drawn(342, 90, 144)))
    await it.fit()
    for (const i of [0, 1, 2]) expect(await it.text()).toMatch(new RegExp(`\\{\\n {8}width: ${120 + i}px;`))
  })

  it('and so do columns of a grid, as wide as the widest in them', async () => {
    const css = '      .row { display: grid; grid-template-columns: 1fr 120px 100px; gap: 16px; }\n'
    const it = words(await both(rows(() => ''), drawn(1232, 980, 48, gridOf(980, 120, 100), [120, 100]), drawn(342, 90, 144, gridOf(90, 120, 100), [120, 100]), css))
    expect(it.says()).toEqual(['#r0 hug', '#r1 hug', '#r2 hug'])
    expect(await it.fit()).toBe('.row {\n  grid-template-columns: 1fr 62px 50px;\n}')
  })

  it('but go one under another where the words have less than 100 px even so', async () => {
    lengths = Object.fromEntries(names.map((_, i) => [`n${i}`, [120]]))
    const it = words(await both(rows(), drawn(1232, 1022, 48), drawn(230, 20, 240)))
    expect(it.says()).toEqual(['#r0 stack', '#r1 stack', '#r2 stack'])
  })
})

describe('the header of a page', () => {
  const HEAD = '<header id="top"><b id="name">Leaf &amp; pot</b><nav id="nav"><a id="one" href="#">Shop</a><a id="two" href="#">Growers</a></nav><input id="find" type="text" /><div id="keys"><button id="s">S</button><button id="b">B</button></div></header>'
  const css = '      #top { display: flex; align-items: center; gap: 16px; }\n      #nav { display: flex; gap: 16px; }\n      #find { width: 240px; }\n'
  // The two buttons stand at the end that is given, or after the field.
  const drawn = (width, nav, { high = 40, y = 2, end = null } = {}) => ({
    styles: { top: FLEX, nav: FLEX, keys: FLEX },
    boxes: { top: [24, 0, width, high], ...side(24, 16, { name: [90], nav: [nav], find: [240], keys: [88, 36] }, y), ...(end && { keys: [end - 88, y, 88, 36] }), ...side(130, 16, { one: [60], two: [70] }, y), ...side(500, 16, { s: [36, 36], b: [36, 36] }, y) },
  })

  it('has the name and its buttons in one line, the links below, and the field in a line of its own', async () => {
    lengths = { find: [240] }
    const it = await both(HEAD, drawn(1232, 280, { end: 1256 }), drawn(342, 280), css)
    expect(it.says()).toContain('#top wrap')
    const said = await it.fit()
    expect(said).toContain('#top {\n  flex-wrap: wrap;\n}')
    expect(said).toContain('#nav {\n  order: 1;\n}')
    expect(said).toContain('#find {\n  order: 1;\n  flex-basis: 100%;\n}')
    // The buttons were at its far end, and stay there.
    expect(said).toContain('.keys {\n  margin-left: auto;\n}')
  })

  it('leaves the links where they are when nothing but the field lacks room, as on a tablet', async () => {
    lengths = { find: [240] }
    const said = await (await both(HEAD, drawn(1232, 146), drawn(420, 146), css, 468)).fit()
    expect(said).toContain('#find {\n  order: 1;\n  flex-basis: 100%;\n}')
    expect(said).not.toContain('#nav')
    // They were not at the far end of the wide page either.
    expect(said).not.toContain('margin-left')
  })

  it('goes on in the next line where it is a grid, too', async () => {
    const body = '<header id="top"><b id="name">Leaf &amp; pot</b><nav id="nav"><a id="one" href="#">Shop</a><a id="two" href="#">Growers</a></nav><button id="bag">Bag</button></header>'
    const grid = (width, ...columns) => ({ styles: { top: gridOf(...columns), nav: FLEX }, boxes: { top: [24, 0, width, 40], ...side(24, 16, { name: [columns[0]], nav: [columns[1]], bag: [columns[2]] }), ...side(130, 16, { one: [130], two: [130] }) } })
    const it = await both(body, grid(1232, 462, 276, 462), grid(342, 90, 276, 60), '      #top { display: grid; grid-template-columns: 1fr auto 1fr; gap: 16px; }\n')
    inWords({ name: 90, bag: 40 })
    expect(await it.fit()).toContain('#top {\n  grid-template-columns: 1fr auto;\n}\n.nav {\n  order: 1;\n  grid-column: 1 / -1;\n}')
  })

  it('grows with its lines, and keeps the room above and below that its height gave them', async () => {
    lengths = { find: [240], top: [null, 72] }
    const it = await both(HEAD, drawn(1232, 280, { high: 72, y: 18 }), drawn(342, 280, { high: 72, y: 18 }), css.replace('gap: 16px;', 'gap: 16px; height: 72px;'))
    expect(await it.fit()).toContain('#top {\n  flex-wrap: wrap;\n  height: auto;\n  padding-top: 18px;\n  padding-bottom: 18px;\n}')
  })
})

describe('what needs the room gives way, and nothing else', () => {
  it('not a row that is as wide only because of another in its column', async () => {
    const body = '<main id="main"><div id="sizes"><button id="a">50 g</button><button id="b">100 g</button><button id="c">250 g</button></div><div id="buy"><button id="add">Add to bag</button><button id="like">♥</button></div></main>'
    const drawn = (width) => ({ styles: { sizes: FLEX, buy: FLEX, add: { flexGrow: '1' } }, boxes: { body: [0, 0, width, 800], main: [24, 0, Math.max(422, width - 48), 200], sizes: [24, 0, 422, 40], ...side(24, 16, { a: [130], b: [120], c: [140] }), buy: [24, 60, 422, 40], ...side(24, 16, { add: [366], like: [40] }, 60) } })
    lengths = { a: [130], b: [120], c: [140] }
    expect((await both(body, drawn(1280), drawn(390))).says()).toEqual(['#sizes wrap'])
  })

  it('a row that goes past its own end, though not past that of the page', async () => {
    const body = '<section id="card"><form id="form"><input id="mail" type="email" /><button id="send">Write to me</button></form></section>'
    const drawn = (width, form) => ({ styles: { form: FLEX }, boxes: { card: [24, 0, width, 80], form: [40, 16, form, 40], ...side(40, 16, { mail: [240, 40], send: [96, 40] }, 16) } })
    lengths = { mail: [240] }
    expect((await both(body, drawn(1232, 600), drawn(342, 310))).says()).toEqual(['#form stack'])
    expect((await both(body, drawn(1232, 600), drawn(400, 352))).says()).toEqual([])
  })

  it('and words that have room for two lines beside a label stay there', async () => {
    const body = '<dl id="facts"><dt id="from">Where from</dt><dd id="river">Old trees above the river</dd></dl>'
    const drawn = (width, dd, high) => ({ styles: { facts: gridOf(140, dd) }, boxes: { facts: [24, 0, width, high], ...side(24, 16, { from: [140], river: [dd, high] }) } })
    expect((await both(body, drawn(1232, 1076, 24), drawn(342, 186, 48))).says()).toEqual([])
    expect((await both(body, drawn(1232, 1076, 24), drawn(290, 134, 48))).says()).toEqual(['#facts stack'])
  })
})

describe('things that are alike', () => {
  const tiles = (width, sizes, high, style = FLEX) => ({ styles: { tiles: style }, boxes: { tiles: [24, 0, width, high], ...side(24, 16, Object.fromEntries(sizes.map((n, i) => [`t${i}`, [n, high]]))), ...side(24, 16, Object.fromEntries(sizes.map((n, i) => [`n${i}`, [n, i === 2 && width < 600 ? 48 : 24]]))) } })
  const NUMBERS = `<section id="tiles">${['1,204', '38 %', '€ 41.20', '4.9'].map((n, i) => `<div id="t${i}"><b id="n${i}">${n}</b><p>Orders</p></div>`).join('')}</section>`

  it('numbers of which one breaks stand two by two, however wide each is', async () => {
    const it = await both(NUMBERS, tiles(1232, [130, 180, 90, 75], 60), tiles(342, [90, 110, 60, 34], 84))
    expect(it.says()).toEqual(['#tiles columns 2'])
    expect(await it.fit()).toBe('.tiles {\n  display: grid;\n  grid-template-columns: repeat(2, 1fr);\n}')
  })

  it('and so do pictures, with one that is twice as wide in a line of its own', async () => {
    const body = `<section id="tiles">${numbers(5).map((n) => `<div id="t${n - 1}"></div>`).join('')}</section>`
    const drawn = (width, each, first, spans) => {
      const it = tiles(width, [first, each, each, each, each], 180, gridOf(first, each))
      for (const n of numbers(5)) it.styles[`t${n - 1}`] = { backgroundColor: 'rgb(1, 2, 3)', ...(n === 1 && { gridColumnStart: spans, gridColumnEnd: 'auto' }) }
      return it
    }
    const css = '      #tiles { display: grid; grid-template-columns: repeat(4, 1fr); }\n'
    const it = await both(body, drawn(1232, 296, 608, 'span 2'), drawn(342, 73, 162, 'span 2'), css)
    expect(it.says()).toEqual(['#tiles columns 2'])
    expect(await it.fit()).toBe('#tiles {\n  grid-template-columns: repeat(2, 1fr);\n}') // and it says still that it spans two
    // One that says in which column it stands has no such place on a phone.
    expect((await both(body, drawn(1232, 296, 608, '1'), drawn(342, 73, 162, '1'), css)).says()).toEqual(['#tiles stack'])
  })

  it('fields that say a width are as wide as the page below their labels, in all lines of a form', async () => {
    const field = (id) => `<label id="l${id}" class="field"><span>Name</span><input id="${id}" class="box" type="text" /></label>`
    const body = `<div id="two">${field('first')}${field('last')}</div>${field('street')}`
    const css = '      .box { width: 240px; }\n      #two { display: flex; gap: 16px; }\n'
    lengths = Object.fromEntries(['first', 'last', 'street'].map((id) => [id, [240]]))
    const drawn = (width) => ({ styles: { two: FLEX, ...Object.fromEntries(['first', 'last', 'street'].map((id) => [`l${id}`, { display: 'flex', flexDirection: 'column' }])) }, boxes: { two: [24, 0, width, 60], ...side(24, 16, { lfirst: [240, 60], llast: [240, 60] }), first: [24, 24, 240, 36], last: [280, 24, 240, 36], lstreet: [24, 80, 342, 60], street: [24, 104, 240, 36] } })
    expect(await (await both(body, drawn(600), drawn(342), css)).fit()).toBe('#two {\n  flex-direction: column;\n  align-items: stretch;\n}\n.box {\n  width: 100%;\n  box-sizing: border-box;\n}')
  })

  it('a button in a grid gets no wider than it was when that has one column', async () => {
    const body = '<section id="tiles"><p id="t0">Slow tea from small gardens above the river</p><button id="t1">Remove</button></section>'
    const drawn = (...at) => {
      const it = tiles(...at)
      return { ...it, styles: { ...it.styles, t1: { backgroundColor: 'rgb(9, 9, 9)' } } }
    }
    const it = await both(body, drawn(1232, [1116, 100], 40, gridOf(1116, 100)), drawn(342, [60, 266], 160, gridOf(60, 266)), '      #tiles { display: grid; grid-template-columns: 1fr 100px; }\n')
    inWords({ t1: 50 })
    expect(await it.fit()).toBe('#tiles {\n  grid-template-columns: 1fr;\n}\n.remove {\n  justify-self: start;\n}')
  })
})

describe('type that a phone has no room for', () => {
  it('gets smaller where it is as large, and what is said beside a price stays as it is', async () => {
    const plan = (n) => `<div id="plan${n}" class="plan"><div id="row${n}"><span id="price${n}" style="font-size: 44px">€ ${n}9 for all of it</span><span id="per${n}">a month</span></div></div>`
    const drawn = (width, high) => ({
      styles: Object.fromEntries([1, 2].map((n) => [`price${n}`, { fontSize: '44px' }])),
      boxes: Object.fromEntries([1, 2].flatMap((n) => [[`plan${n}`, [24, n * 300, width, 280]], [`row${n}`, [24, n * 300, width, 280]], [`price${n}`, [24, n * 300, width, high]], [`per${n}`, [24, n * 300 + 250, 80, 24]]])),
    })
    const it = await both(`${plan(1)}${plan(2)}`, drawn(1232, 66), drawn(342, 264))
    expect(it.says()).toEqual(['#price1 type', '#price2 type'].map((one) => expect.stringContaining(one)))
    expect(await it.fit()).toMatch(/^\.plan > :nth-child\(1\) > :nth-child\(1\) \{\n {2}font-size: \d+px;\n\}$/)
  })
})

describe('the check of a phone', () => {
  const look = async (body, boxes, styles, kinds, css = '') => {
    const it = await studioOf({ home: [body, css] }, { home: { styles, boxes } })
    return checkFrame(it.board, it.board.frame('home'), it.studio.canvas.viewOf('home'), kinds)
  }
  const find = async (body, boxes, styles = {}) => (await look(body, boxes, styles, ['size'])).map(({ title, keys }) => [title, keys.length])

  it('tells of a link that stands wholly past the edge of the page, but not of what waits there', async () => {
    const body = '<nav id="nav"><a id="a" href="#">Shop</a><a id="b" href="#">Growers</a></nav>'
    const boxes = { nav: [0, 0, 400, 40], a: [16, 0, 200, 24], b: [420, 0, 90, 24] }
    expect(await find(body, boxes, { nav: FLEX })).toEqual([['Sticks out', 1]])
    for (const waits of [{ position: 'absolute' }, { position: 'fixed' }, { transform: 'matrix(1, 0, 0, 1, 400, 0)' }, { translate: '100%' }]) expect(await find(body, boxes, { nav: FLEX, b: waits })).toEqual([])
    // What it waits in may be what was put there.
    expect(await find(`<aside id="drawer">${body}</aside>`, { ...boxes, drawer: [400, 0, 300, 600], a: [416, 0, 200, 24] }, { nav: FLEX, drawer: { position: 'fixed' } })).toEqual([])
  })

  it('says how there would be room for what a row squeezes', async () => {
    const rows = [1, 2].map((n) => `<li id="r${n}" class="row"><p id="w${n}">Slow tea from small gardens</p><span id="n${n}">2 × 50 g</span></li>`).join('')
    lengths = { n1: [120], n2: [120] }
    const boxes = Object.fromEntries([1, 2].flatMap((n) => Object.entries({ [`r${n}`]: [24, n * 60, 342, 48], ...side(24, 16, { [`w${n}`]: [260, 48], [`n${n}`]: [66] }, n * 60) })))
    const styles = Object.fromEntries([1, 2].flatMap((n) => [[`r${n}`, FLEX], [`w${n}`, { flexGrow: '1' }]]))
    const [one] = await look(`<ul>${rows}</ul>`, boxes, styles, ['tight'], '      .row span { width: 120px; }\n')
    expect(one).toMatchObject({ text: 'It says that it is 120 px wide, and its row has 66 left for it. With columns as wide as what is in them there is room.', mend: { title: 'Let them take no more than they need' } })
  })
})
