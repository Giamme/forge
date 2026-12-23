// What stands side by side on a wide page and has no room for that on a phone: the check says so, and one press puts it one
// under another there, while the wide page stays as it is. A phone's frame that is made anew has all of that done.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeRoom, narrowed, roomFor } from '../../../internal/extensions/builtin/design/doc/fitting.js'
import { checkFrame } from '../../../internal/extensions/builtin/design/view/check.js'
import { giveWay } from '../../../internal/extensions/builtin/design/view/framing.js'
import { studioOf } from './drawn-frame.js'

const HERO = '<section id="hero"><div id="text"><h1 id="title">Tea</h1></div><div id="photo"></div></section>'
const CSS = `      #hero { display: flex; gap: 80px; align-items: center; }
      #text { width: 480px; }
      #photo { width: 560px; height: 300px; }
`
const ROW = { display: 'flex', columnGap: '80px', alignItems: 'center' }
const FRAMES = [['home', 1280], ['home-phone', 390]].map(([id, width], i) => ({ id, title: id, file: 'frames/home.html', x: i * 2000, y: 0, width, height: 800 }))
const BOARD = { 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: FRAMES }) }

// phone is the page as a phone shows it: said is what a browser says of its things there, as in drawn-frame.js.
async function phone(said, { body = HERO, css = CSS, on = 'home-phone' } = {}) {
  const it = await studioOf({ home: [body, css] }, { [on]: said }, BOARD)
  const { board, studio } = it
  const find = () => checkFrame(board, board.frame(on), studio.canvas.viewOf(on))
  const mend = async (one) => {
    await board.change(one.mend.title, 'You', (draft) => one.mend.work(draft, one.keys))
    return (await it.text()).match(/<style>\n([\s\S]*?) *<\/style>/)[1].replace(/^ {6}/gm, '')
  }
  return { ...it, find, mend }
}

let lengths // what a thing says of its width and its height, by its id: [px, px]
beforeEach(() => {
  // A browser gives the width that a rule says here, however much of it there is; jsdom draws no colours either.
  lengths = { text: [480], photo: [560] }
  HTMLElement.prototype.computedStyleMap = function () {
    const [width, height] = (lengths[this.id] ?? []).map((n) => n && { value: n, unit: 'px' })
    return new Map([
      ['width', width ?? { value: 'auto' }],
      ['height', height ?? { value: 'auto' }],
      ['margin-left', { value: /far|amid/.test(this.className) ? 'auto' : 0 }],
      ['margin-right', { value: this.className === 'amid' ? 'auto' : 0 }],
    ])
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 0] }) })
})
afterEach(() => {
  delete HTMLElement.prototype.computedStyleMap
  document.body.replaceChildren()
})

describe('a row that is wider than a phone', () => {
  const squeezed = { styles: { hero: ROW }, boxes: { hero: [40, 100, 310, 300], text: [40, 100, 222, 300], title: [40, 100, 100, 48], photo: [342, 100, 8, 300] } }

  it('is told of once, by what it squeezes, and goes one under another up to the phone’s width alone', async () => {
    const { board, find, mend } = await phone(squeezed)
    const [one, ...others] = find()
    expect(others).toEqual([])
    expect(one).toMatchObject({ title: 'Squeezed', text: 'It says that it is 480 px wide, and its row has 222 left for it. One under another there is room.', grave: false, frame: 'home-phone', mend: { title: 'Put them one under another' } })
    expect(one.keys).toHaveLength(2)
    expect(await mend(one)).toBe(`${CSS.replace(/^ {6}/gm, '')}@media (max-width: 768px) {
  #hero {
    flex-direction: column;
    align-items: stretch;
    gap: 32px;
  }
  #text {
    width: auto;
    align-self: stretch;
  }
  #photo {
    width: auto;
    align-self: stretch;
  }
}
`)
    expect(board.steps.list.map(({ title }) => title)).toEqual(['Put them one under another'])
  })

  it('is one that something goes past the page in, too', async () => {
    const out = { styles: { hero: ROW }, boxes: { hero: [40, 100, 310, 300], text: [40, 100, 480, 300], title: [40, 100, 100, 48], photo: [600, 100, 560, 300] } }
    const [one, ...others] = (await phone(out)).find()
    expect(others).toEqual([])
    expect(one).toMatchObject({ title: 'Sticks out', grave: true, mend: { title: 'Put them one under another' } })
  })

  it('takes away what kept them apart, or pushed them to the far end', async () => {
    const pushed = { ...squeezed, styles: { hero: ROW, photo: { marginLeft: '40px' } } }
    const it = await phone(pushed, { css: CSS.replace('#photo {', '#photo { margin-left: 40px;') })
    expect(await it.mend(it.find()[0])).toMatch(/#photo \{\n    margin-left: 0;\n    margin-right: 0;\n    width: auto;\n    align-self: stretch;\n  \}/)
  })

  it('keeps them apart where only the room that a wide page has to spare did so', async () => {
    const between = { ...squeezed, styles: { hero: { ...ROW, columnGap: '0px', justifyContent: 'space-between' } } }
    const one = await phone(between, { css: CSS.replace('gap: 80px', 'justify-content: space-between') })
    expect(await one.mend(one.find()[0])).toMatch(/@media[^{]*\{\n  #hero \{\n    flex-direction: column;\n    align-items: stretch;\n    gap: 24px;\n  \}/)
    // A margin that takes all of that room takes none on a phone.
    const far = { ...squeezed, styles: { hero: { ...ROW, columnGap: '16px' } } }
    const other = await phone(far, { body: HERO.replace('id="photo"', 'id="photo" class="far"'), css: CSS.replace('80px', '16px').replace('#photo {', '#photo { margin-left: auto;') })
    const text = await other.mend(other.find()[0])
    expect(text).toMatch(/#hero \{\n    flex-direction: column;\n    align-items: stretch;\n    gap: 24px;\n  \}/)
    expect(text).toMatch(/@media[\s\S]*#photo \{\n    margin-left: 0;/)
  })

  it('is fine where it leaves nearly all the width, goes on in the next line, or stands free', async () => {
    const nearly = { ...squeezed, boxes: { ...squeezed.boxes, text: [40, 100, 400, 300], photo: [40, 100, 540, 300] } }
    const titles = async (said) => (await phone(said, { on: 'home' })).find().map(({ title }) => title)
    expect(await titles(squeezed)).toEqual(['Squeezed'])
    expect(await titles(nearly)).toEqual([])
    expect(await titles({ ...squeezed, styles: { hero: { ...ROW, flexDirection: 'column' } } })).toEqual([])
    expect(await titles({ ...squeezed, styles: { hero: ROW, text: { position: 'absolute' }, photo: { position: 'absolute' } } })).toEqual([])
  })
})

it('a grid that goes past a phone gets one column', async () => {
  const body = '<section id="cards"><div id="one"><p id="a">A</p></div><div id="two"><p id="b">B</p></div></section>'
  const said = { styles: { cards: { display: 'grid', gridTemplateColumns: '300px 300px', columnGap: '16px' } }, boxes: { cards: [16, 0, 358, 100], one: [16, 0, 300, 100], a: [16, 0, 300, 24], two: [332, 0, 300, 100], b: [332, 0, 300, 24] } }
  const it = await phone(said, { body, css: '      #cards { display: grid; grid-template-columns: 300px 300px; gap: 16px; }\n' })
  const [one] = it.find()
  expect(one).toMatchObject({ title: 'Sticks out', mend: { title: 'Put them one under another' } })
  expect(await it.mend(one)).toContain('@media (max-width: 768px) {\n  #cards {\n    grid-template-columns: 1fr;\n  }\n}\n')
})

describe('what else has too little room on a phone', () => {
  const line = (y, ...boxes) => Object.fromEntries(boxes.map(([id, x, width, height = 24]) => [id, [x, y, width, height]]))
  const LINKS = '<header id="top"><b id="name">Harbour Tea</b><a id="a" href="#">Boxes</a><a id="b" href="#">Growers</a><a id="c" href="#">Bag</a></header>'
  const top = { styles: { top: { display: 'flex', columnGap: '24px', rowGap: '24px' } }, boxes: { top: [24, 0, 342, 40], ...line(8, ['name', 24, 140], ['a', 188, 90], ['b', 302, 90], ['c', 416, 90]) } }

  it('links and buttons go on in the next line', async () => {
    const it = await phone(top, { body: LINKS, css: '      #top { display: flex; gap: 24px; }\n' })
    const [one, ...others] = it.find()
    expect(others.filter(({ kind }) => kind === 'size')).toEqual([])
    expect(one).toMatchObject({ title: 'Sticks out', mend: { title: 'Let them go on in the next line' } })
    expect(await it.mend(one)).toBe('#top { display: flex; gap: 24px; }\n@media (max-width: 768px) {\n  #top {\n    flex-wrap: wrap;\n  }\n}\n')
  })

  it('and the name that they were pushed away from keeps a line of its own', async () => {
    const it = await phone(top, { body: LINKS.replace('id="a"', 'id="a" class="far"'), css: '      #top { display: flex; gap: 24px; }\n      .far { margin-left: auto; }\n' })
    expect(await it.mend(it.find()[0])).toContain('  #top {\n    flex-wrap: wrap;\n  }\n  .harbour-tea {\n    width: 100%;\n  }\n  .far {\n    margin-left: 0;\n  }\n')
  })

  it('and a button stays beside the name of the page, with the links below both, where that takes a line less', async () => {
    const body = '<header id="top"><b id="name">Harbour Tea</b><nav id="nav"><a href="#">Boxes</a><a href="#">Growers</a></nav><button id="order">Order a box</button></header>'
    const css = '      #top { display: flex; justify-content: space-between; gap: 24px; }\n'
    const drawn = (nav, order = 120, style = {}) => ({ styles: { top: { display: 'flex', columnGap: '24px', rowGap: '24px' }, ...style }, boxes: { top: [24, 0, 342, 40], ...line(8, ['name', 24, 100], ['nav', 148, nav], ['order', 172 + nav, order]) } })
    const said = async (drawing, page = body, rules = css) => {
      const it = await phone(drawing, { body: page, css: rules })
      return it.mend(it.find()[0])
    }
    expect(await said(drawn(300))).toContain('  #top {\n    flex-wrap: wrap;\n  }\n  .nav {\n    order: 1;\n  }\n}\n')
    // What pushed the button to the far end does so no more: it goes there by itself.
    const far = await said(drawn(300), body.replace('id="nav"', 'id="nav" class="far"'), '      #top { display: flex; gap: 24px; }\n      .far { margin-left: auto; }\n')
    expect(far).toMatch(/\.far \{\n {4}order: 1;\n {4}margin-left: 0;\n {2}\}\n {2}\.order-a-box \{\n {4}margin-left: auto;\n {2}\}/)
    const grows = await said(drawn(300, 120, { nav: { flexGrow: '1' }, top: { display: 'flex', columnGap: '24px', rowGap: '0px' } }))
    expect(grows).toMatch(/#top \{\n {4}flex-wrap: wrap;\n {4}row-gap: 12px;\n {2}\}\n {2}\.nav \{\n {4}order: 1;\n {4}flex-basis: 100%;\n {2}\}\n {2}\.order-a-box \{\n {4}margin-left: auto;/)
    // Without a nav it is a button that tells the ends from the links. A row of links, or of buttons, stays in its order.
    const few = '<header id="top"><b id="name">Harbour Tea</b><a id="a" href="#">Boxes</a><a id="b" href="#">Growers</a><button id="order">Order</button></header>'
    const four = { styles: { top: { display: 'flex', columnGap: '24px', rowGap: '24px' } }, boxes: { top: [24, 0, 342, 40], ...line(8, ['name', 24, 100], ['a', 148, 90], ['b', 262, 90], ['order', 376, 120]) } }
    expect(await said(four, few)).toMatch(/\.boxes, \.growers \{|\.boxes \{\n {4}order: 1;\n {2}\}\n {2}\.growers \{\n {4}order: 1;/)
    for (const other of [few.replace(/button/g, 'a'), few.replace('<b ', '<a ').replace('</b>', '</a>'), few.replace(/header/g, 'nav')]) expect(await said(four, other)).not.toContain('order: 1')
    expect(await said(four, few.replace(/<(b|a) id/g, '<button id').replace(/<\/(b|a)>/g, '</button>'))).not.toContain('order: 1')
    // A wide button has no room beside the name, and words are no links.
    expect(await said(drawn(300, 240))).not.toContain('order: 1')
    expect(await said(drawn(300), body.replace(/<nav.*nav>/, '<p id="nav">Three small tins</p>'))).not.toContain('order: 1')
  })

  it('cards that are all as wide stand in as many columns as there is room for, in full lines', async () => {
    const CARDS = `<section id="cards">${[...'abcd'].map((id) => `<div id="${id}"><p>Tea</p></div>`).join('')}</section>`
    lengths = Object.fromEntries([...'abcd'].map((id) => [id, [240]]))
    const boxes = { cards: [24, 0, 342, 200], ...line(0, ...[...'abcd'].map((id, i) => [id, 24 + i * 256, 240, 200])) }
    const css = `      #cards { display: flex; gap: 16px; }\n${[...'abcd'].map((id) => `      #${id} { width: 240px; }\n`).join('')}`
    const narrow = await phone({ styles: { cards: { display: 'flex', columnGap: '16px' } }, boxes }, { body: CARDS, css })
    expect(narrow.find()[0].mend.title).toBe('Put them one under another')
    // 700 px have room for three of 180 px: four go two by two.
    const tablet = { ...boxes, cards: [24, 0, 700, 200] }
    const it = await studioOf({ home: [CARDS, css] }, { 'home-phone': { styles: { cards: { display: 'flex', columnGap: '16px' } }, boxes: tablet } }, { 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: FRAMES.map((frame) => (frame.id === 'home' ? frame : { ...frame, width: 748 })) }) })
    const view = it.studio.canvas.viewOf('home-phone')
    const [one] = checkFrame(it.board, it.board.frame('home-phone'), view)
    expect(one.mend.title).toBe('Put them in 2 columns')
    await it.board.change('x', 'You', (draft) => one.mend.work(draft, one.keys))
    expect(await it.text()).toMatch(/#cards \{\n +display: grid;\n +grid-template-columns: repeat\(2, 1fr\);\n +\}/)
  })

  it('three stay side by side with a little less room for each, rather than two and one', async () => {
    const CARDS = `<section id="cards">${[...'abc'].map((id) => `<div id="${id}"><p>Tea</p></div>`).join('')}</section>`
    lengths = Object.fromEntries([...'abc'].map((id) => [id, [384]]))
    const said = async (room, style, css = '') => {
      const boxes = { cards: [40, 0, room, 224], ...line(0, ...[...'abc'].map((id, i) => [id, 40 + i * 408, 384, 224])) }
      const frames = FRAMES.map((frame) => (frame.id === 'home' ? frame : { ...frame, width: room + 80 }))
      const { studio } = await studioOf({ home: [CARDS, css] }, { 'home-phone': { styles: { cards: { columnGap: '24px', ...style } }, boxes } }, { 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames }) })
      const view = studio.canvas.viewOf('home-phone')
      return roomFor(view, [...view.page.keys.keys()].filter((key) => view.el(key)?.id === 'c')).map(({ how, n }) => [how, n].filter(Boolean).join(' '))
    }
    const row = { display: 'flex' }
    const grid = { display: 'grid', gridTemplateColumns: '384px 384px 384px' }
    expect(await said(754, row)).toEqual(['columns 3']) // 235 px each, where 240 would be enough
    expect(await said(600, row)).toEqual(['columns 2'])
    expect(await said(754, grid, '      #cards { grid-template-columns: repeat(3, 384px); }\n')).toEqual(['columns 3'])
    // Columns that take what room there is, and have too little still, are to be fewer.
    expect(await said(754, grid, '      #cards { grid-template-columns: repeat(3, 1fr); }\n')).toEqual(['columns 2'])
  })

  it('what stands in a column gets narrower with it, but for a picture that is as wide as its box', async () => {
    const CARDS = `<section id="cards">${[...'abc'].map((id) => `<div id="${id}"><img id="i${id}" src="tea.png" /><p id="p${id}">Tea</p></div>`).join('')}</section>`
    const given = HTMLElement.prototype.computedStyleMap
    HTMLElement.prototype.computedStyleMap = function () {
      return this.tagName === 'IMG' ? given.call(this).set('width', { value: 100, unit: 'percent' }) : given.call(this)
    }
    lengths = { ...Object.fromEntries([...'abc'].map((id) => [id, [384]])), pa: [300], pb: [200] }
    const kids = [...'abc'].flatMap((id, i) => [[id, [40 + i * 408, 0, 384, 224]], [`i${id}`, [40 + i * 408, 0, 384, 100]], [`p${id}`, [40 + i * 408, 120, 300, 24]]])
    const css = `      #cards { display: flex; gap: 24px; }\n${[...'abc'].map((id) => `      #${id} { width: 384px; }\n`).join('')}      #pa { width: 300px; }\n      #pb { width: 200px; }\n`
    const frames = FRAMES.map((frame) => (frame.id === 'home' ? frame : { ...frame, width: 834 }))
    const it = await studioOf({ home: [CARDS, css] }, { 'home-phone': { styles: { cards: { display: 'flex', columnGap: '24px' } }, boxes: { cards: [40, 0, 754, 224], ...Object.fromEntries(kids) } } }, { 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames }) })
    const view = it.studio.canvas.viewOf('home-phone')
    await it.board.change('x', 'You', (draft) => makeRoom(draft, view, roomFor(view, [it.key('c')])[0]))
    const said = (await it.text()).split('@media')[1]
    expect(said).toMatch(/#cards \{\n +display: grid;\n +grid-template-columns: repeat\(3, 1fr\);/)
    expect(said).toMatch(/#pa \{\n +width: auto;/) // 300 px, where there are 235
    expect(said).not.toMatch(/#pb|#ia/)
  })

  it('what says that it is wider than the room there is takes that room, a picture in its shape', async () => {
    lengths = { wide: [1200], cup: [600, 400], amid: [1040] }
    const alone = async (body, css, boxes, styles = {}) => {
      const it = await phone({ styles, boxes }, { body, css })
      const [one, ...others] = it.find().filter(({ kind }) => kind === 'size')
      expect([one.mend.title, others]).toEqual(['Let it take the room there is', []])
      return (await it.mend(one)).split('768px) {\n')[1]
    }
    expect(await alone('<section id="wide"><p>Tea</p></section>', '      #wide { width: 1200px; }\n', { body: [0, 0, 390, 800], wide: [0, 0, 1200, 100], p: [0, 0, 1200, 24] })).toBe('  #wide {\n    width: auto;\n  }\n}\n')
    expect(await alone('<img id="cup" src="cup.png" alt="A cup" />', '      #cup { width: 600px; height: 400px; }\n', { body: [0, 0, 390, 800], cup: [0, 0, 600, 400] })).toBe('  #cup {\n    max-width: 100%;\n    height: auto;\n    aspect-ratio: 600 / 400;\n  }\n}\n')
    expect(await alone('<main id="amid" class="amid"><p>Tea</p></main>', '      #amid { width: 1040px; margin: 0 auto; }\n', { body: [0, 0, 390, 800], amid: [0, 0, 1040, 100], p: [0, 0, 1040, 24] })).toBe('  #amid {\n    width: calc(100% - 48px);\n  }\n}\n')
  })

  it('a row is not to blame where the rest of it is small, or where it leaves room enough', async () => {
    const SHELL = '<div id="app"><nav id="side"><p id="s">Orders</p></nav><main id="main"><div id="two"><div id="chart"></div><div id="list"><p id="l">Tea</p></div></div></main></div>'
    lengths = { side: [240], chart: [620] }
    const flex = { display: 'flex', columnGap: '16px' }
    const drawn = async (width, side, two) => {
      const it = await studioOf({ home: [SHELL, ''] }, { 'home-phone': { styles: { app: { ...flex, columnGap: '0px' }, two: flex }, boxes: { app: [0, 0, width, 800], side: [0, 0, side, 800], s: [0, 0, side, 24], main: [side, 0, 900, 800], two: [side, 0, two, 280], chart: [side, 0, 620, 280], list: [side + 636, 0, 264, 280], l: [side + 636, 0, 264, 24] } } }, BOARD)
      const view = Object.assign(it.studio.canvas.viewOf('home-phone'), { width })
      const name = (key) => view.el(key).id
      return roomFor(view, [it.key('main')]).map(({ key, how }) => `${name(key)} ${how}`)
    }
    expect(await drawn(834, 240, 900)).toEqual(['two stack']) // a bar at the side stays on a tablet
    expect(await drawn(390, 56, 900)).toEqual(['two stack']) // and one of icons on a phone
    expect(await drawn(390, 240, 900)).toEqual(['app stack'])
  })
})

describe('a phone next to the wide page', () => {
  // both are the page as the two frames show it, and what lacks room on the phone by that: "#hero stack".
  const both = async (body, wide, narrow, css = '') => {
    const it = await studioOf({ home: [body, css] }, { home: wide, 'home-phone': narrow }, BOARD)
    const [large, small] = ['home', 'home-phone'].map((id) => it.studio.canvas.viewOf(id))
    return { ...it, large, small, says: () => narrowed(small, large).map(({ key, how, n }) => `#${small.el(key).id} ${[how, n].filter(Boolean).join(' ')}`) }
  }
  const FLEX = { display: 'flex', columnGap: '16px' }

  it('lacks room where words go on over more lines in half the width, though nothing sticks out', async () => {
    const body = '<section id="hero"><div id="words"><p id="p">Small lots from nine growers</p></div><div id="art"></div></section>'
    const wide = { styles: { hero: FLEX }, boxes: { hero: [80, 0, 1120, 300], words: [80, 0, 552, 300], p: [80, 0, 552, 48], art: [648, 0, 552, 300] } }
    const narrow = { styles: { hero: FLEX }, boxes: { hero: [24, 0, 342, 300], words: [24, 0, 163, 300], p: [24, 0, 163, 144], art: [203, 0, 163, 300] } }
    expect((await both(body, wide, narrow)).says()).toEqual(['#hero stack'])
    // In as many lines as before there is no harm in it: the days of a month stay seven to a week.
    const days = '<div id="week">' + [1, 2, 3, 4, 5, 6, 7].map((n) => `<p id="d${n}">${n}</p>`).join('') + '</div>'
    const week = (left, width, each) => ({ styles: { week: { display: 'grid', gridTemplateColumns: Array(7).fill(`${each}px`).join(' ') } }, boxes: { week: [left, 0, width, 40], ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [`d${n}`, [left + (n - 1) * each, 0, each, 24]])) } })
    expect((await both(days, week(80, 1120, 160), week(24, 342, 48))).says()).toEqual([])
  })

  it('has small things, as numbers with a word below, two by two', async () => {
    const body = `<div id="tiles">${[1, 2, 3, 4].map((n) => `<div id="t${n}"><p id="p${n}">Boxes to pack</p></div>`).join('')}</div>`
    const tiles = (width, each, high) => ({ styles: { tiles: { display: 'grid', columnGap: '16px', gridTemplateColumns: Array(4).fill(`${each}px`).join(' ') } }, boxes: { tiles: [24, 0, width, 96], ...Object.fromEntries([1, 2, 3, 4].flatMap((n) => [[`t${n}`, [24 + (n - 1) * (each + 16), 0, each, 96]], [`p${n}`, [24 + (n - 1) * (each + 16), 0, each, high]]])) } })
    expect((await both(body, tiles(960, 228, 24), tiles(342, 73, 48))).says()).toEqual(['#tiles columns 2'])
  })

  it('has the edges of a wide page made narrow before anything else, and a box that is too low grow', async () => {
    const body = '<section id="s"><p id="p">Nine tins in one wooden box</p></section>'
    const drawn = (padding, box) => ({ styles: { s: { paddingLeft: padding, paddingRight: padding } }, boxes: { s: box, p: box } })
    const it = await both(body, drawn('120px', [0, 0, 1280, 100]), drawn('120px', [0, 0, 390, 100]), '      #s { padding: 0 120px; }\n')
    expect(it.says()).toEqual(['#s edges'])
    await it.board.change('x', 'You', (draft) => giveWay(draft, it.board, it.board.frame('home-phone'), it.small, it.large))
    expect(await it.text()).toMatch(/@media \(max-width: 768px\) \{\n +#s \{\n +padding-left: 24px;\n +padding-right: 24px;\n +\}/)
    lengths = { s: [null, 100] }
    const low = await both(body, drawn('16px', [0, 0, 1280, 100]), drawn('16px', [0, 0, 390, 100]))
    Object.defineProperty(low.small.el(low.key('s')), 'scrollHeight', { value: 148 })
    expect(low.says()).toEqual(['#s grow'])
  })

  // lines says over how many lines the words of some things go: [on the wide page, on the phone], by their ids.
  const lines = ({ large, small }, all) => {
    const found = new Map(Object.entries(all).flatMap(([id, two]) => [large, small].map((view, i) => [view.el([...view.page.keys.keys()].find((key) => view.el(key)?.id === id)), two[i]])))
    Range.prototype.getClientRects = function () {
      const n = found.get(this.startContainer) ?? 1
      // The words of a line, and a smaller piece in it.
      return Array.from({ length: n }, (_, i) => [{ top: i * 60, bottom: i * 60 + 66, height: 66, width: 200 }, { top: i * 60 + 4, bottom: i * 60 + 24, height: 20, width: 20 }]).flat()
    }
  }
  afterEach(() => {
    delete Range.prototype.getClientRects
  })

  it('has edges of more than 32 px made narrow on a phone, and leaves them on a tablet', async () => {
    const body = '<section id="s"><p id="p">Nine tins</p></section>'
    const drawn = (padding, width) => ({ styles: { s: { paddingLeft: padding, paddingRight: padding } }, boxes: { s: [0, 0, width, 100], p: [0, 0, width, 100] } })
    expect((await both(body, drawn('40px', 1280), drawn('40px', 390))).says()).toEqual(['#s edges'])
    expect((await both(body, drawn('32px', 1280), drawn('32px', 390))).says()).toEqual([])
    FRAMES[1].width = 768
    const tablet = await studioOf({ home: [body, ''] }, { home: drawn('40px', 1280), 'home-phone': drawn('40px', 768) }, { 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: FRAMES }) })
    FRAMES[1].width = 390
    expect(narrowed(tablet.studio.canvas.viewOf('home-phone'), tablet.studio.canvas.viewOf('home'))).toEqual([])
  })

  it('keeps an edge at the end of a row on a ground, where only the room to spare on the wide page did so', async () => {
    const styles = { hero: { display: 'flex', backgroundColor: 'rgb(200, 0, 0)' } }
    const wide = { styles, boxes: { hero: [40, 0, 1200, 400], text: [104, 40, 480, 300], photo: [640, 40, 500, 300] } }
    lengths = {}
    const at = (end) => ({ styles, boxes: { hero: [40, 0, 754, 400], text: [104, 40, 380, 300], photo: [500, 40, end - 500, 300] } })
    expect((await both(HERO, wide, at(794))).says()).toEqual(['#hero inset 40'])
    expect((await both(HERO, wide, at(780))).says()).toEqual([])
    const it = await both(HERO, wide, at(794), CSS)
    await it.board.change('x', 'You', (draft) => giveWay(draft, it.board, it.board.frame('home-phone'), it.small, it.large))
    expect(await it.text()).toMatch(/#hero \{\n +padding-right: 40px;\n +\}/)
    // Without a ground nothing shows where it ends, and what went as far as there on the wide page does so here.
    expect((await both(HERO, { boxes: wide.boxes, styles: { hero: ROW } }, { boxes: at(794).boxes, styles: { hero: ROW } })).says()).toEqual([])
    expect((await both(HERO, { styles, boxes: { ...wide.boxes, photo: [640, 40, 600, 300] } }, at(794))).says()).toEqual([])
  })

  it('keeps the words of a button in one line, whatever width it says', async () => {
    const body = '<nav id="nav"><a id="a">Growers</a><button id="bag">Bag (2)</button></nav>'
    const drawn = (width, bag) => ({ styles: { nav: FLEX, bag: { backgroundColor: 'rgb(0, 0, 0)' } }, boxes: { nav: [24, 0, width, 44], a: [24, 10, 120, 24], bag: [160, 0, bag, 44] } })
    lengths = { bag: [112, 44] }
    const it = await both(body, drawn(1232, 112), drawn(342, 82))
    lines(it, { bag: [1, 1] })
    expect(it.says()).toEqual([])
    lines(it, { bag: [1, 2] })
    expect(it.says()).toEqual(['#nav wrap'])
  })

  it('has links stand closer where that keeps them in one line, and goes on in the next where it does not', async () => {
    const body = '<header id="top"><nav id="nav"><a id="a">Boxes</a><a id="b">Growers</a><a id="bag">Bag (2)</a></nav></header>'
    // The nav is wider than the room beside the edges of the header, and does not go past the page.
    const drawn = (width, each) => ({ styles: { top: { paddingLeft: '24px', paddingRight: '24px' }, nav: { display: 'flex', columnGap: '32px' } }, boxes: { top: [0, 0, width, 60], nav: [24, 10, 360, 44], a: [24, 10, each, 24], b: [146, 10, each, 24], bag: [268, 10, 116, 44] } })
    const it = await both(body, drawn(1280, 90), drawn(390, 90), '      #nav { display: flex; gap: 32px; }\n')
    expect(it.says()).toEqual(['#nav closer 23'])
    await it.board.change('x', 'You', (draft) => giveWay(draft, it.board, it.board.frame('home-phone'), it.small, it.large))
    expect(await it.text()).toMatch(/@media \(max-width: 768px\) \{\n +#nav \{\n +gap: 23px;\n +\}/)
    // Less than 12 px would be too close.
    expect((await both(body, drawn(1280, 104), drawn(390, 104))).says()).toEqual(['#nav wrap'])
  })

  it('sets large type smaller once a headline goes on over three lines, all of it, in its order', async () => {
    const body = '<h1 id="big">A box of tea for someone far away</h1><h2 id="next">Our boxes</h2><p id="lead">Three small tins</p><h2 id="own">For the phone</h2><h1 id="copy" data-component="title">Tea</h1>'
    const css = '      #big { font-size: 60px; line-height: 66px; }\n      #next { font-size: 40px; }\n'
    const ids = ['big', 'next', 'lead', 'own', 'copy']
    const drawn = (own) => ({ styles: Object.fromEntries([60, 40, 32, own, 60].map((n, i) => [ids[i], { fontSize: `${n}px` }])), boxes: Object.fromEntries(ids.map((id, i) => [id, [24, i * 100, 342, 60]])) })
    const it = await both(body, drawn(48), drawn(36), css)
    lines(it, { big: [1, 2] })
    expect(it.says()).toEqual([]) // two lines are fine
    lines(it, { big: [3, 3] })
    expect(it.says()).toEqual([])
    lines(it, { big: [2, 4], copy: [1, 5] })
    expect(it.says()).toEqual(['#big type', '#next type'])
    const given = HTMLElement.prototype.computedStyleMap
    HTMLElement.prototype.computedStyleMap = function () {
      return given.call(this).set('line-height', this.id === 'big' ? { value: 66, unit: 'px' } : { value: 1.2, unit: 'number' })
    }
    await it.board.change('x', 'You', (draft) => giveWay(draft, it.board, it.board.frame('home-phone'), it.small, it.large))
    expect(await it.text()).toMatch(/@media \(max-width: 768px\) \{\n +#big \{\n +font-size: 42px;\n +line-height: 46px;\n +\}\n+ +#next \{\n +font-size: 34px;\n +\}/)
  })

  it('takes a size of the board’s own where one is about as large', async () => {
    const it = await studioOf({ home: ['<h1 id="big">A box of tea</h1>', '      #big { font-size: var(--text-3xl); }\n'] }, Object.fromEntries(['home', 'home-phone'].map((id) => [id, { styles: { big: { fontSize: '64px' } }, boxes: { big: [24, 0, 342, 60] } }])), {
      ...BOARD,
      'shop/tokens.css': ':root {\n  --text-xl: 32px;\n  --text-2xl: 2.5rem;\n  --text-3xl: 64px;\n}\n',
    })
    const [large, small] = ['home', 'home-phone'].map((id) => it.studio.canvas.viewOf(id))
    lines({ large, small }, { big: [1, 3] })
    await it.board.change('x', 'You', (draft) => giveWay(draft, it.board, it.board.frame('home-phone'), small, large))
    expect(await it.text()).toMatch(/@media \(max-width: 768px\) \{\n +#big \{\n +font-size: var\(--text-2xl\);\n +\}/)
  })

  it('leaves the copies of components as they are', async () => {
    const body = '<section id="s" data-component="band"><p id="p">Nine tins</p></section>'
    const drawn = (width) => ({ styles: { s: { paddingLeft: '120px', paddingRight: '120px' } }, boxes: { s: [0, 0, width, 100], p: [120, 0, width - 240, 24] } })
    const it = await both(body, drawn(1280), drawn(390))
    expect(it.says()).toEqual(['#s edges'])
    expect(giveWay(it.board.draft(), it.board, it.board.frame('home-phone'), it.small, it.large)).toEqual([])
  })
})
