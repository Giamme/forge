// Pages as people and AIs write them, on a phone: a page that says itself how wide it is, halves, columns in percent, type that
// goes by the window, words that do not break, and things that only stand somewhere.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkFrame } from '../../../internal/extensions/builtin/design/view/check.js'
import { saysSizes, wideAndPhone as both } from './drawn-frame.js'

let lengths // what a thing says of its width and its height, its least width and what it takes in a row, by its id, in px
beforeEach(() => {
  lengths = {}
  saysSizes(() => lengths)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 0] }) })
})
afterEach(() => {
  delete HTMLElement.prototype.computedStyleMap
  delete Range.prototype.getClientRects
  document.body.replaceChildren()
})

const FLEX = { display: 'flex', columnGap: '16px', rowGap: '16px' }
const WRAPS = { ...FLEX, flexWrap: 'wrap' }
const page = (width, boxes, styles = {}) => ({ styles, boxes: { body: [0, 0, width, 800], ...boxes } })
const six = [1, 2, 3, 4, 5, 6]

describe('a page that says itself how wide it is', () => {
  const drawn = (width) => page(width, { top: [0, 0, 1280, 60], a: [40, 0, 100, 24] })

  it('takes the window first, before anything on it gives way', async () => {
    lengths = { page: [1280] }
    const it = await both('<div id="top"><b id="a">Leaf</b></div>', drawn(1280), { ...drawn(1280), window: 390 }, '      body { width: 1280px; }\n')
    it.small.page.body && it.small.el(it.small.page.body.key).setAttribute('id', 'page')
    expect(it.says()).toEqual(['#page fill'])
    expect(await it.fit()).toBe('body {\n  width: auto;\n}')
  })

  it('and so where it says how wide it is at least, as a box in it may', async () => {
    lengths = { page: [null, null, 1200] }
    const it = await both('<div id="top"><b id="a">Leaf</b></div>', drawn(1280), drawn(1200), '      body { min-width: 1200px; }\n')
    it.small.el(it.small.page.body.key).setAttribute('id', 'page')
    expect(await it.fit()).toBe('body {\n  min-width: 0;\n}')
    lengths = { top: [null, null, 1100] }
    const box = await both('<div id="top"><b id="a">Leaf</b></div>', page(1280, { top: [0, 0, 1280, 60] }), page(390, { top: [0, 0, 1100, 60] }), '      #top { min-width: 1100px; }\n')
    expect(await box.fit()).toBe('#top {\n  min-width: 0;\n}')
  })
})

describe('what says which part of its row it takes', () => {
  const HALVES = '<section id="hero"><div id="words" class="half"><h1 id="title">The quiet harbour</h1></div><div id="pic" class="half"></div></section>'
  const ROW = '      #hero { display: flex; }\n      #pic { background: #090909; }\n'
  const halves = (width, high) => page(width, { hero: [0, 0, width, 400], words: [0, 0, width / 2, 400], title: [64, 64, width / 2 - 128, high], pic: [width / 2, 0, width / 2, 400] }, { hero: { display: 'flex' }, words: { paddingLeft: '64px', paddingRight: '64px' }, pic: { backgroundColor: 'rgb(9, 9, 9)' } })

  it('has all of it once it stands alone: two halves of a page do not stay half as wide', async () => {
    for (const half of ['width: 50%', 'width: 50vw', 'max-width: 50%', 'width: calc(50% - 8px)']) {
      const it = await both(HALVES, halves(1280, 48), halves(390, 240), `${ROW}      .half { ${half}; }\n`)
      expect(it.says()).toEqual(['#hero stack'])
      const css = await it.fit()
      expect(css).toContain('#hero {\n  flex-direction: column;\n  align-items: stretch;\n}')
      for (const one of ['.half-2', '#pic']) expect(css).toContain(`${one} {\n  ${half.startsWith('max') ? 'max-width: none' : 'width: auto'};`)
    }
    // All of a row, but for some px, is no part of it.
    const it = await both(HALVES, halves(1280, 48), halves(390, 240), `${ROW}      .half { width: calc(100% - 48px); }\n`)
    expect(await it.fit()).not.toContain('width: auto')
  })

  it('and what the row took for its width is no height of it', async () => {
    const css = '      #words { flex: 0 0 280px; }\n      #pic { flex: 1; min-height: 80px; }\n'
    lengths = { words: [null, null, null, 280] }
    const at = await both(HALVES.replaceAll(' class="half"', ''), halves(1280, 48), halves(390, 240), css)
    expect(await at.fit()).toContain('#words {\n  flex-basis: auto;\n}')
  })

  it('a ground where a picture is to be keeps the shape it had beside the words', async () => {
    const it = await both(HALVES, halves(1280, 48), halves(390, 240), `${ROW}      .half { width: 50%; }\n`)
    expect(await it.fit()).toContain('#pic {\n  width: auto;\n  aspect-ratio: 640 / 400;')
    lengths = { pic: [null, 400] }
    const high = await both(HALVES, halves(1280, 48), halves(390, 240), `${ROW}      .half { width: 50%; }\n`)
    expect(await high.fit()).not.toContain('aspect-ratio')
  })

  const cells = (inner) => `<div id="grid">${six.map((n) => `<div id="c${n}" class="cell">${inner(n)}</div>`).join('')}</div>`
  const placed = (width, each, high, gap = 0, inside = 48) => {
    const [grid, all] = [{ grid: [24, 0, width, 600] }, six.map((n) => [n, 24 + ((n - 1) % 3) * (each + gap), Math.floor((n - 1) / 3) * 300])]
    return Object.assign(grid, ...all.map(([n, x, y]) => ({ [`c${n}`]: [x, y, each, 280], [`p${n}`]: [x + 24, y + 24, each - inside, high] })))
  }

  it('takes another part where lines go on: cards of a third have a line each, pictures half of one', async () => {
    const text = cells((n) => `<p id="p${n}">Boats leave before the light</p>`)
    const drawn = (width, each, high, gap) => page(width + 48, placed(width, each, high, gap), { grid: gap ? WRAPS : { ...WRAPS, columnGap: '0px' } })
    const it = await both(text, drawn(1200, 400, 24), drawn(342, 114, 240), '      .cell { width: 33.333%; }\n')
    expect(it.says()).toEqual(['#grid stack'])
    expect(await it.fit()).toBe('.cell {\n  width: 100%;\n}')
    const boot = await both(text, drawn(1200, 400, 24), drawn(342, 114, 240), '      .cell { flex: 0 0 33.333%; max-width: 33.333%; }\n')
    expect(await boot.fit()).toBe('.cell {\n  flex-basis: 100%;\n  max-width: 100%;\n}')
    const wide = await both(text, drawn(1200, 389, 24, 16), drawn(342, 103, 24, 16), '      .cell { width: calc((100% - 32px) / 3); }\n')
    expect(wide.says()).toEqual([]) // words that go on over no more lines have room
    const pictures = cells((n) => `<img id="p${n}" src="a.png" alt="" />`)
    const two = await both(pictures, drawn(1200, 389, 200, 16), drawn(342, 103, 60, 16), '      .cell { width: calc((100% - 32px) / 3); }\n')
    expect(two.says()).toEqual(['#grid columns 2'])
    expect(await two.fit()).toBe('.cell {\n  width: calc(50% - 8px);\n}')
  })

  it('cards of so many px that have a line each now have all of it, in the middle or not', async () => {
    const text = cells((n) => `<p id="p${n}">Boats leave before the light</p>`)
    const alone = { grid: [24, 0, 342, 1800], ...Object.assign({}, ...six.map((n) => ({ [`c${n}`]: [24, n * 300, 280, 280], [`p${n}`]: [48, n * 300 + 24, 232, 24] }))) }
    lengths = Object.fromEntries(six.map((n) => [`c${n}`, [280]]))
    const it = await both(text, page(1248, placed(1200, 280, 24, 16), { grid: WRAPS }), page(390, alone, { grid: WRAPS }), '      .cell { width: 280px; }\n')
    expect(await it.fit()).toBe('.cell {\n  width: 100%;\n}')
    // Small ones, such as a round picture of somebody, stay as they are.
    lengths = Object.fromEntries(six.map((n) => [`c${n}`, [120]]))
    expect((await both(text, page(1248, placed(1200, 280, 24, 16), { grid: WRAPS }), page(390, alone, { grid: WRAPS }))).says()).toEqual([])
  })

  it('a card with a line of its own that takes a part of it has all of it once its words are cramped', async () => {
    const drawn = (width, each, high) => page(width, { time: [24, 0, width - 48, 200], ev: [24, 0, each, 200], p1: [40, 0, each - 32, high] })
    const it = await both('<div id="time"><div id="ev"><p id="p1">Boats leave before the light</p></div></div>', drawn(1280, 517, 24), drawn(390, 144, 120), '      #ev { width: 42%; margin-left: 10%; }\n')
    expect(it.says()).toEqual(['#ev fill'])
    expect(await it.fit()).toBe('#ev {\n  width: auto;\n  margin-left: 0;\n}')
  })
})

describe('grids', () => {
  it('one column that is to be so wide at least gets narrower', async () => {
    const drawn = (width, track, columns) => page(width, { grid: [48, 0, width - 96, 44], a: [48, 0, track, 24], b: [48, 20, track, 24] }, { grid: { display: 'grid', gridTemplateColumns: columns } })
    const css = '      #grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); }\n'
    const it = await both('<div id="grid"><p id="a">Boats leave before the light</p><p id="b">They come back at noon</p></div>', drawn(1280, 584, '584px 584px'), drawn(390, 480, '480px'), css)
    expect(it.says()).toEqual(['#grid stack'])
    expect(await it.fit()).toBe('#grid {\n  grid-template-columns: 1fr;\n}')
  })

  it('numbers with a word above them stand two by two, however much room there is around them', async () => {
    const four = [1, 2, 3, 4]
    const NUMBERS = (words) => `<div id="nums">${four.map((n) => `<div id="c${n}" class="num"><small id="s${n}">Orders</small><h2 id="h${n}">${words}</h2></div>`).join('')}</div>`
    const drawn = (width, each, wide, high) => {
      const at = (n) => 32 + (n - 1) * (each + 16)
      const cells = four.map((n) => ({ [`c${n}`]: [at(n), 0, each, 160], [`s${n}`]: [at(n) + 20, 20, 50, 24], [`h${n}`]: [at(n) + 20, 70, wide, high] }))
      const grid = { display: 'grid', columnGap: '16px', gridTemplateColumns: Array(4).fill(`${each}px`).join(' ') }
      return page(width, { nums: [32, 0, width - 64, 160], ...Object.assign({}, ...cells) }, { nums: grid, ...Object.fromEntries(four.map((n) => [`c${n}`, { paddingLeft: '20px', paddingRight: '20px' }])) })
    }
    const css = '      #nums { display: grid; grid-template-columns: repeat(4, 1fr); }\n'
    const it = await both(NUMBERS('€ 41,200'), drawn(1280, 292, 104, 24), drawn(390, 69, 29, 48), css)
    expect(it.says()).toEqual(['#nums columns 2'])
    // Words that would go on in the next line there have a line of their own.
    const words = await both(NUMBERS('Boats leave before the light'), drawn(1280, 292, 240, 24), drawn(390, 69, 29, 120), css)
    expect(words.says()).toEqual(['#nums stack'])
  })

  it('a bar over two columns stays as high as it is in one, and the rows below are as high as what is in them', async () => {
    const BODY = '<div id="app"><b id="bar">Leaf</b><p id="side">Orders and teas</p><p id="main">Boats leave before the light</p></div>'
    const css = (rows) => `      #app { display: grid; grid-template-columns: 300px 1fr; grid-template-rows: ${rows}; }\n      #bar { grid-column: 1 / -1; }\n`
    const drawn = (width, main, high) => page(width, { app: [0, 0, width, 800], bar: [0, 0, width, 64], side: [0, 64, 300, 736], main: [300, 64, main, high] }, { app: { display: 'grid', gridTemplateColumns: `300px ${main}px` }, bar: { gridColumnStart: '1', gridColumnEnd: '-1' } })
    const it = await both(BODY, drawn(1280, 980, 24), drawn(390, 90, 240), css('64px 1fr'))
    expect(await it.fit()).toContain('#app {\n  grid-template-columns: 1fr;\n  grid-template-rows: 64px;')
    const even = await both(BODY, drawn(1280, 980, 24), drawn(390, 90, 240), css('1fr 1fr'))
    expect(await even.fit()).toContain('grid-template-rows: none;')
  })

  it('rows that take turns all begin with the same thing in one column', async () => {
    const row = (n) => `<section class="zig" id="z${n}"><p id="t${n}">Boats leave before the light</p><div id="i${n}" class="pic"></div></section>`
    const drawn = (width, each, high) => page(width, Object.assign({}, ...[1, 2].map((n) => ({ [`z${n}`]: [0, n * 400, width, 300], [`t${n}`]: [n > 1 ? each : 0, n * 400, each, high], [`i${n}`]: [n > 1 ? 0 : each, n * 400, each, 300] }))), { ...Object.fromEntries([1, 2].map((n) => [`z${n}`, { display: 'grid', gridTemplateColumns: `${each}px ${each}px` }])), i2: { order: '-1', backgroundColor: 'rgb(9, 9, 9)' }, i1: { order: '0', backgroundColor: 'rgb(9, 9, 9)' } })
    const it = await both(row(1) + row(2), drawn(1280, 640, 24), drawn(390, 195, 120), '      .zig { display: grid; grid-template-columns: 1fr 1fr; }\n      .zig:nth-child(even) .pic { order: -1; }\n')
    expect(await it.fit()).toContain('order: 0;')
  })
})

describe('what scrolls sideways already', () => {
  const SHELF = `<div id="shelf">${six.map((n) => `<div id="c${n}"><p id="p${n}">Boats leave</p></div>`).join('')}</div>`
  const drawn = (width, more) => page(width, { shelf: [24, 0, width - 48, 200], ...Object.assign({}, ...six.map((n) => ({ [`c${n}`]: [24 + (n - 1) * 376, 0, 360, 200], [`p${n}`]: [48 + (n - 1) * 376, 24, 312, 24] }))) }, { shelf: { ...FLEX, overflowX: 'auto', ...more } })

  it('goes on doing so', async () => {
    expect((await both(SHELF, drawn(1280), drawn(390))).says()).toEqual([])
    // One that scrolls down does too, as far as a browser says: a page is no shelf for that.
    const few = `<div id="shelf"><div id="c1"><p id="p1">Boats leave</p></div></div>`
    expect((await both(few, drawn(1280), drawn(390), '      #shelf { overflow-x: auto; }\n')).says()).toEqual([])
  })
})

describe('words that go past the room there is', () => {
  const LINE = (words, tag = 'p') => `<${tag} id="line">${words}</${tag}>`
  const drawn = (width, words, styles = {}) => {
    const given = page(width, { line: [24, 0, width - 48, 24] }, { line: styles })
    return { given, words }
  }
  // The words of a text are in one line of so many px, and its longest word takes long.
  async function fits(html, wide, small, long) {
    const it = await both(html, wide.given, small.given, '      #line { margin: 0; }\n')
    Range.prototype.getClientRects = function () {
      const isOne = this.startContainer.nodeType === Node.TEXT_NODE
      const most = it.large.el(it.large.page.body.key).contains(this.startContainer) ? wide.words : small.words
      const width = isOne ? long : most
      return [{ left: 0, right: width, top: 0, bottom: 24, width, height: 24 }]
    }
    return it
  }

  it('break: a line that may not, and a word that is longer than that', async () => {
    const line = await fits(LINE('NEW THIS SPRING FROM THE HARBOUR'), drawn(1280, 600, { whiteSpace: 'nowrap' }), drawn(390, 600, { whiteSpace: 'nowrap' }), 90)
    expect(line.says()).toEqual(['#line break'])
    expect(await line.fit()).toBe('#line {\n  white-space: normal;\n}')
    const address = await fits(LINE('https://example.com/a/very/long/address'), drawn(1280, 600), drawn(390, 600), 600)
    expect(await address.fit()).toBe('#line {\n  overflow-wrap: anywhere;\n}')
    // Words that break by themselves have room, whatever box they stand in for now.
    expect((await fits(LINE('Boats leave before the light'), drawn(1280, 600), drawn(390, 600), 90)).says()).toEqual([])
    // What is cut on purpose, with three dots, stays so.
    const cut = { whiteSpace: 'nowrap', overflowX: 'hidden' }
    expect((await fits(LINE('Boats leave before the light'), drawn(1280, 600, cut), drawn(390, 600, cut), 90)).says()).toEqual([])
  })

  it('lines of code scroll, and a headline gets smaller before a word of it breaks', async () => {
    const code = await fits(LINE('const harbour = await open()', 'pre'), drawn(1280, 600, { whiteSpace: 'pre' }), drawn(390, 600, { whiteSpace: 'pre' }), 90)
    expect(await code.fit()).toBe('#line {\n  overflow-x: auto;\n}')
    const big = await fits(LINE('Zusammenarbeit', 'h1'), drawn(1280, 480, { fontSize: '64px' }), drawn(390, 480, { fontSize: '64px' }), 480)
    expect(big.says()).toEqual(['#line type'])
    expect(await big.fit()).toBe('#line {\n  font-size: 44px;\n}')
  })

  it('are named by the check too, which mends it', async () => {
    const it = await fits(LINE('NEW THIS SPRING FROM THE HARBOUR'), drawn(1280, 1500, { whiteSpace: 'nowrap' }), drawn(390, 600, { whiteSpace: 'nowrap' }), 90)
    const [one] = checkFrame(it.board, it.board.frame('home-phone'), it.small, ['size'])
    expect([one.title, one.text, one.mend.title]).toEqual(['Sticks out', 'What it says goes 234 px past the right edge of a page 390 px wide.', 'Let its words go on in the next line'])
    await it.board.change('x', 'You', (draft) => one.mend.work(draft, one.keys))
    expect(await it.text()).toContain('white-space: normal;')
  })
})

describe('type and text', () => {
  it('that goes by the width of the window stays large enough to read, all of it in its order', async () => {
    const BODY = '<h1 id="title">Boats leave</h1><p id="lead">Before the light has reached the wall</p><p id="note">In May</p>'
    const drawn = (width, title, lead) => page(width, { title: [24, 0, width - 48, 40], lead: [24, 60, width - 48, 24], note: [24, 90, width - 48, 24] }, { title: { fontSize: title }, lead: { fontSize: lead }, note: { fontSize: '14px' } })
    const css = '      #title { font-size: 7vw; }\n      #lead { font-size: 1.4vw; }\n      #note { font-size: 14px; }\n'
    const it = await both(BODY, drawn(1280, '89.6px', '17.9px'), drawn(390, '27.3px', '5.5px'), css)
    expect(it.says()).toEqual(['#title larger 40', '#lead larger 18'])
    expect(await it.fit()).toBe('#title {\n  font-size: 40px;\n}\n#lead {\n  font-size: 18px;\n}')
    // As long as all of it can be read, it stays as it is; and so does what the page says itself for a phone.
    expect((await both(BODY, drawn(1280, '89.6px', '40px'), drawn(390, '27.3px', '12.2px'), css)).says()).toEqual([])
    expect((await both(BODY, drawn(1280, '89.6px', '17.9px'), drawn(390, '27.3px', '10px'), '      #title { font-size: 40px; }\n')).says()).toEqual([])
  })

  it('in columns has as many as there is room for', async () => {
    const drawn = (width) => page(width, { text: [24, 0, width - 48, 600], p1: [24, 0, 200, 600] }, { text: { columnCount: '3', columnGap: '40px' } })
    const css = '      #text { columns: 3; column-gap: 40px; }\n'
    const it = await both('<div id="text"><p id="p1">Boats leave</p></div>', drawn(1280), drawn(390), css)
    expect(it.says()).toEqual(['#text text 1'])
    expect(await it.fit()).toBe('#text {\n  column-count: auto;\n}')
    const tablet = await both('<div id="text"><p id="p1">Boats leave</p></div>', drawn(1280), drawn(834), css, 834)
    expect(await tablet.fit()).toBe('#text {\n  column-count: 2;\n}')
  })

  it('a number in a table stays in one line, and so do those below it, but not the words beside them', async () => {
    const rows = [1, 2].map((n) => `<tr id="r${n}"><td id="a${n}">Boats leave before</td><td id="n${n}">€ 4${n}.20</td></tr>`).join('')
    const TABLE = `<table id="table"><thead><tr><th>What</th><th>Price</th></tr></thead><tbody>${rows}</tbody></table>`
    const drawn = (width, high) => page(width, { table: [24, 0, width - 48, 100], ...Object.assign({}, ...[1, 2].map((n) => ({ [`r${n}`]: [24, n * 50, width - 48, 48], [`a${n}`]: [24, n * 50, 200, high], [`n${n}`]: [300, n * 50, 60, high] }))) })
    const it = await both(TABLE, drawn(1280, 24), drawn(390, 48))
    expect(it.says()).toEqual(['#n1 whole', '#n2 whole'])
    expect(await it.fit()).toBe('tbody > tr > :nth-child(2) {\n  white-space: nowrap;\n}')
  })

  it('the way to a page goes on in the next line, as words do', async () => {
    const WAY = '<div id="way"><a id="a">Home</a><span id="b">/</span><a id="c">Teas from the first harvest</a><span id="d">/</span><b id="e">Sencha</b></div>'
    const at = (x, width) => ({ a: [x, 0, 40, 24], b: [x + 48, 0, 6, 24], c: [x + 62, 0, width, 24], d: [x + 70 + width, 0, 6, 24], e: [x + 84 + width, 0, 60, 24] })
    const gap = { way: { ...FLEX, columnGap: '8px' } }
    const it = await both(WAY, page(1280, { way: [24, 0, 1232, 24], ...at(24, 260) }, gap), page(390, { way: [24, 0, 342, 24], ...at(24, 260) }, gap))
    expect(it.says()).toEqual(['#way wrap'])
  })
})

describe('what was only put somewhere', () => {
  const HERO = '<section id="hero"><div id="in"><h1 id="title">The quiet harbour</h1></div><div id="badge" class="badge"><p id="b1">First boats</p></div></section>'
  const drawn = (width, badge, styles = {}) => page(width, { hero: [0, 0, width, 480], in: [40, 80, width - 80, 200], title: [40, 80, 300, 48], badge, b1: [badge[0] + 20, badge[1] + 20, badge[2] - 40, 24] }, { badge: { position: 'absolute', ...styles } })

  it('comes into the page where it would go past the edge, or lie over its words', async () => {
    const past = await both(HERO, drawn(1280, [860, 200, 240, 64]), drawn(390, [860, 200, 240, 64]), '      #badge { position: absolute; left: 860px; top: 200px; }\n')
    expect(past.says()).toEqual(['#badge flow'])
    expect(await past.fit()).toBe('#badge {\n  position: relative;\n  inset: auto;\n  margin-top: 24px;\n}')
    const over = await both(HERO, drawn(1280, [860, 80, 240, 64]), drawn(390, [110, 80, 240, 64]))
    expect(over.says()).toEqual(['#badge flow'])
  })

  it('stays where it is otherwise, and so does what has no words, as a shape behind them', async () => {
    expect((await both(HERO, drawn(1280, [900, 300, 240, 64]), drawn(390, [110, 300, 240, 64]))).says()).toEqual([])
    const shape = HERO.replace('<p id="b1">First boats</p>', '')
    expect((await both(shape, drawn(1280, [860, 200, 480, 480]), drawn(390, [860, 200, 480, 480]))).says()).toEqual([])
  })
})
