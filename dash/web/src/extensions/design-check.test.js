// The design check: what it says of a page as it is drawn, and of a board.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkBoard, checkFrame, checkOther, contrast } from '../../../internal/extensions/builtin/design/view/check.js'
import { Pane } from '../../../internal/extensions/builtin/design/view/pane.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { boardOf, drawnFrame, studioOf } from './drawn-frame.js'

const check = async (body, { css = '', files = {}, ...said } = {}) => {
  const { board } = await boardOf({ home: [body, css], cart: ['<p>Bag</p>'] }, files)
  const { view } = drawnFrame(board, 'home', said)
  return checkFrame(board, board.frame('home'), view)
}
const titles = (found) => found.map((one) => one.title)
// jsdom draws nothing: a colour is read from its numbers.
beforeEach(() => {
  let color = ''
  const pixel = () => {
    const [r = 0, g = 0, b = 0, a = 1] = color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]
    return { data: [r, g, b, a * 255] }
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: pixel, set fillStyle(value) { color = value } })
})
afterEach(() => document.body.replaceChildren())

it('contrast is counted as WCAG has it', () => {
  expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21)
  expect(contrast([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.48, 2)
  expect(contrast([255, 255, 255], [119, 119, 119])).toBeCloseTo(4.48, 2)
})

describe('words', () => {
  const grey = { color: 'rgb(150, 150, 150)' }
  it('are hard to read on a ground too near to them, and the same thing is told once', async () => {
    const found = await check('<section style="background-color: rgb(255, 255, 255)"><p id="a">One</p><p id="b">Two</p><p id="c">Three</p></section>', { styles: { a: grey, b: grey } })
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ frame: 'home', title: 'Hard to read', grave: true, kind: 'words' })
    expect(found[0].keys).toHaveLength(2)
    expect(found[0].text).toBe('The contrast with its ground is 3 to 1; 4.5 to 1 is the least. --ink has 15.9.')
  })
  it('may be nearer to it where they are large', async () => {
    const said = { styles: { a: { color: 'rgb(130, 130, 130)', fontSize: '24px' }, b: { color: 'rgb(130, 130, 130)' } } }
    const found = await check('<section style="background-color: rgb(255, 255, 255)"><p id="a">One</p><p id="b">Two</p></section>', said)
    expect(found.map((one) => one.name)).toEqual(['Two'])
  })
  it('are not judged on a picture, or where a control is off', async () => {
    expect(await check('<section style="background-image: url(a.png)"><p id="a">One</p></section><button disabled id="b" style="background-color: rgb(255, 255, 255)">Two</button>', { styles: { a: grey, b: grey } })).toEqual([])
  })
  it('are fainter where they, or what holds them, are not solid, and not judged where they do not show', async () => {
    const dark = { color: 'rgb(60, 60, 60)' }
    const body = (style) => `<section style="background-color: rgb(255, 255, 255)"><ul style="background-color: rgb(255, 255, 255)"><li style="${style}"><p id="a">One</p></li></ul></section>`
    expect(await check(body(''), { styles: { a: dark } })).toEqual([])
    expect(await check(body('opacity: 0.5'), { styles: { a: dark } })).toMatchObject([{ title: 'Hard to read', text: 'The contrast with its ground is 2.7 to 1; 4.5 to 1 is the least. It lets 50 % of its ground through.' }])
    expect(await check(body('opacity: 0'), { styles: { a: dark } })).toEqual([])
  })
  it('of a hint are judged while the field is empty', async () => {
    const said = { styles: { mail: { hint: { color: 'rgb(170, 170, 170)' } } } }
    const field = (more) => `<section style="background-color: rgb(255, 255, 255)"><input id="mail" aria-label="Mail" placeholder="you@example.com"${more} /></section>`
    expect(await check(field(''), said)).toMatchObject([{ title: 'Hard to read', text: 'The hint in it: the contrast with its ground is 2.3 to 1; 4.5 to 1 is the least. --ink has 15.9.' }])
    expect(await check(field(' value="ada@example.com"'), said)).toEqual([])
  })
  it('are too small under 11 px, and cut off where they do not fit', async () => {
    expect(titles(await check('<p id="a">One</p>', { styles: { a: { fontSize: '10px' } } }))).toEqual(['Type of 10 px'])
  })
  it('are told where a box cuts them off, but not a dot of them that is only read aloud', async () => {
    const wide = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(180)
    const cut = { overflowX: 'hidden' }
    const found = await check('<p id="a">One</p><p id="b">Two</p>', { boxes: { b: [0, 90, 1, 1] }, styles: { a: cut, b: cut } })
    wide.mockRestore()
    expect(found).toMatchObject([{ title: 'Words are cut off', name: 'One', text: '180 px of them do not show.' }])
  })
  it('are judged in the other scheme for their colours alone', async () => {
    const { board } = await boardOf({ home: ['<section style="background-color: rgb(20, 20, 20)"><p id="a">One</p></section>', ''] })
    const { view } = drawnFrame(board, 'home', { styles: { a: { color: 'rgb(40, 40, 40)', fontSize: '9px' } } })
    view.scheme = 'dark'
    expect(checkOther(board, board.frame('home'), view)).toMatchObject([{ title: 'Hard to read in the dark', scheme: 'dark' }])
  })
})

describe('things', () => {
  it('stick out of the page, once for what holds others, and not where a box cuts them', async () => {
    const boxes = { a: [300, 0, 180, 40], b: [310, 0, 160, 20], c: [500, 0, 100, 20], d: [380, 60, 60, 20] }
    const found = await check('<div id="a"><p id="b">Out</p></div><p id="c">Beside</p><div id="e"><p id="d">Scrolls</p></div>', { boxes, styles: { c: { position: 'absolute' }, e: { overflowX: 'auto' } } })
    expect(found).toMatchObject([{ title: 'Sticks out', text: 'It goes 80 px past the right edge of a page 400 px wide.', grave: true }])
  })
  it('go past the lower edge of a slide, and not of a screen, which scrolls', async () => {
    const { board } = await boardOf({ home: ['<div id="a"><p id="b">Fits</p><p id="c">Low</p><img id="d" src="a.png" alt="Tea" /><img id="e" src="b.png" alt="" /><p id="f" hidden>Gone</p></div>', ''] })
    const boxes = { a: [0, 0, 1280, 900], b: [0, 0, 400, 720], c: [0, 700, 400, 60], d: [0, 760, 100, 100], e: [0, 760, 100, 140], f: [0, 800, 400, 100] }
    const { view } = drawnFrame(board, 'home', { boxes, styles: { f: { display: 'none' } } })
    const low = (height) => checkFrame(board, { ...board.frame('home'), width: 1280, height }, view, ['low'])
    expect(low(800)).toEqual([])
    expect(low(720)).toMatchObject([{ title: 'Does not fit', text: 'What is on it goes 140 px past its lower edge, 720 px down.', grave: true }])
    expect(low(720)[0].keys).toHaveLength(2)
  })
  it('are too small to press under 24 px, but not a link among words or a field with its label', async () => {
    const boxes = { small: [0, 0, 20, 18], p: [0, 100, 300, 16], link: [40, 100, 40, 16], field: [0, 200, 13, 13], label: [0, 200, 120, 30] }
    const found = await check('<button id="small">x</button><p>Read <a id="link" href="cart.html">more</a> of it</p><label id="label"><input id="field" type="checkbox" /> Yes</label>', { boxes, styles: { link: { display: 'inline' } } })
    expect(found).toMatchObject([{ title: 'Small to press', text: 'It is 20 × 18 px; 24 px each way is the least.' }])
  })
  it('are as large as a field or the label beside it, whichever is the larger', async () => {
    const boxes = { mail: [0, 20, 300, 36], 'of-mail': [0, 0, 60, 14], tea: [0, 80, 13, 13], 'of-tea': [20, 76, 120, 28], milk: [0, 120, 13, 13], 'of-milk': [20, 120, 60, 14] }
    const found = await check('<label id="of-mail" for="mail">Mail</label><input id="mail" /><input id="tea" type="checkbox" /><label id="of-tea" for="tea">Tea</label><input id="milk" type="checkbox" /><label id="of-milk" for="milk">Milk</label>', { boxes })
    expect(found).toMatchObject([{ title: 'Small to press', name: 'Milk', text: 'It is 60 × 14 px; 24 px each way is the least.' }])
  })
  it('want words: a picture its alt, a field its label', async () => {
    expect(titles(await check('<img src="data:," width="40" height="40" /><input placeholder="Mail" /><img src="data:," alt="" /><input aria-label="Name" /><input type="hidden" />', { boxes: { input: [0, 0, 200, 40] } }))).toEqual(['A picture without words', 'A field without a label'])
    expect(titles(await check('<label><svg></svg><input /></label><label>Mail <input /></label>', { boxes: { input: [0, 0, 200, 40] } }))).toEqual(['A field without a label'])
  })
})

describe('files', () => {
  it('that are not there, or are elsewhere', async () => {
    const found = await check('<img alt="Tea" src="../assets/tea.png" /><img alt="Far" src="https://example.invalid/a.png" /><a href="nowhere.html">Go</a><a href="cart.html">Bag</a><a href="https://example.invalid">Out</a>', { css: '@import url(https://example.invalid/a.css);\n' })
    expect(found.filter((one) => one.kind === 'files').map((one) => `${one.title}: ${one.text}`)).toEqual([
      'Its picture is not there: assets/tea.png is not in the board’s folder.',
      'A picture from elsewhere: The board shows only what is in its folder: keep the picture there.',
      'Leads nowhere: frames/nowhere.html is not on the board.',
      'A font from elsewhere: Fonts load only from the board’s folder.',
    ])
  })
  it('make a page, with something on it and its language', async () => {
    expect(titles(await check(''))).toEqual(['Nothing on it yet'])
    expect(titles(await check('<script>draw()</script>'))).toEqual(['Drawn by a script'])
    expect(titles(await check('<div id="app"></div><script src="app.js"></script>'))).toEqual(['Drawn by a script'])
    expect(await check('<div id="app">Tea</div><script src="app.js"></script>')).toEqual([])
    const { board } = await boardOf({ home: ['<p>One</p>', ''] }, { 'shop/frames/home.html': '<html><body><p>One</p></body></html>' })
    expect(titles(checkFrame(board, board.frame('home'), drawnFrame(board, 'home').view))).toEqual(['No language'])
    expect(titles(checkFrame(board, board.frame('home'), { page: null }))).toEqual(['Its page is not there'])
  })
})

describe('copies of a component', () => {
  const link = '<link rel="stylesheet" href="../components.css" />'
  const files = {
    'shop/components.css': '.button { color: navy }\n.button[data-kind="quiet"] { color: gray }\n.button[data-kind="danger"] { color: red }\n.button[data-wide] { width: 100% }\n',
    'shop/components/button.html': `${link}<a class="button">Go</a>`,
  }
  const copy = (said) => `<a class="button" data-component="button"${said}>Go on</a>`
  const saysOf = async (body, css = '') => {
    const { board } = await boardOf({ home: [`${link}${body}`, css], cart: ['<p>Bag</p>'] }, files)
    return { board, found: checkFrame(board, board.frame('home'), drawnFrame(board, 'home').view, ['copies']) }
  }

  it('ask for variants that there are', async () => {
    for (const said of ['', ' data-kind="quiet"', ' data-wide="yes"', ' data-name="Go" data-test="x"', ' data-locked']) expect((await saysOf(copy(said))).found, said).toEqual([])
    // A frame may say one of its own.
    expect((await saysOf(copy(' data-kind="ghost"'), '.button[data-kind="ghost"] { color: teal }')).found).toEqual([])
    expect((await saysOf(copy(' data-size="large"'), 'a[data-size^="l"] { color: teal }')).found).toEqual([])
  })
  it('are told of where nothing answers, and become the one that was meant', async () => {
    const { board, found } = await saysOf(`${copy(' data-kind="quite"')}${copy(' data-kind="quite"')}${copy(' data-size="small"')}`)
    expect(found.map((one) => [one.title, one.text, one.keys.length, one.mend?.title])).toEqual([
      ['No such variant', 'Nothing answers to data-kind="quite", so this copy of button looks as it does without. Kind may be quiet or danger.', 2, 'Make it quiet'],
      ['No such variant', 'Nothing answers to data-size="small", so this copy of button looks as it does without.', 1, undefined],
    ])
    await board.change('Mend', 'You', (draft) => found[0].mend.work(draft, found[0].keys))
    expect(board.text('frames/home.html').match(/data-kind="quiet"/g)).toHaveLength(2)
    expect(board.text('frames/home.html')).not.toContain('quite')
  })
  it('are told of where the board has no such component', async () => {
    const { found } = await saysOf('<a class="button" data-component="buton">Go</a>')
    expect(found).toMatchObject([{ title: 'A copy of nothing', text: 'The board has no component buton, so this one follows none.', grave: false }])
  })
})

it('a board is told of colours without a name, frames over each other and a start that is not there', async () => {
  const frames = [0, 100].map((x, i) => ({ id: `f${i}`, title: `F${i}`, file: 'frames/home.html', x, y: 0, width: 400, height: 800 }))
  const { board } = await boardOf({ home: ['<p style="color: #ff0000; background: #ff0000">One</p>', ''] }, { 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', start: 'gone', frames }) })
  expect(checkBoard(board).map((one) => `${one.title}: ${one.text}`)).toEqual([
    'Colours without a name: Written out although the board has tokens: #ff0000 (2 times).',
    'Frames lie over each other: Move F0 apart from the ones it covers.',
    'The prototype starts nowhere: start says gone, which is no frame of the board.',
  ])
})

it('a board is told of a typeface that nobody has, and what shows instead', async () => {
  const tokens = ':root { --font-display: "Fraunces", Recoleta, Georgia, serif; --font-sans: Inter, sans-serif; }'
  const { board } = await boardOf({ home: ['<p>One</p>', ''] }, { 'shop/tokens.css': tokens })
  // This computer knows Inter and Georgia: words in them are wider than in what stands in for a typeface.
  let font = ''
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ set font(value) { font = value }, measureText: () => ({ width: /^72px "(Inter|Georgia)"/.test(font) ? 12 : 10 }) })
  vi.resetModules()
  const { checkBoard: check } = await import('../../../internal/extensions/builtin/design/view/check.js')
  const said = () => check(board).filter((one) => one.tab === 'assets').map((one) => `${one.title}: ${one.text}`)
  expect(said()).toEqual(['Fraunces is not here: Neither the board nor this computer has this typeface: its words show in Georgia instead. The board needs its font file.'])
  const face = `${tokens} @font-face { font-family: "Fraunces"; src: url("assets/f.woff2") }`
  await board.change('Name it', 'You', (draft) => draft.write('tokens.css', face))
  expect(said()).toEqual(['Fraunces is not here: assets/f.woff2 is not in the board’s folder: its words show in Georgia instead. The board needs its font file.'])
  board.assets.push({ path: 'assets/f.woff2', size: 3 })
  expect(said()).toEqual([])
})

it('a board is told of what a merge left to settle', async () => {
  const torn = (mine, theirs) => `<<<<<<< HEAD\n${mine}\n=======\n${theirs}\n>>>>>>> prices\n`
  const { board } = await boardOf({ home: ['<p>One</p>', ''] }, { 'shop/tokens.css': `:root {\n${torn('  --ink: #111;', '  --ink: #222;')}}\n` })
  expect(checkBoard(board).filter((one) => one.grave).map((one) => `${one.title}: ${one.text}`)).toEqual(['A merge conflict: Git left both versions of a place in tokens.css, between <<<<<<< and >>>>>>>. Keep one of them.'])
  await board.change('Merge', 'You', (draft) => draft.write('board.json', `{\n${torn('"name": "Shop"', '"name": "Store"')}}`))
  expect(board.problem).toBe('board.json has a merge conflict in it: once it is settled, the board shows again')
})

describe('words in a row', () => {
  const flex = { styles: { go: { display: 'flex' } } }
  // The pieces of a text stand side by side, so many px apart.
  const apart = (gap) => {
    let at = 0
    Range.prototype.getClientRects = function () {
      const left = at
      at += 40 + gap
      return [{ left, right: left + 40, top: 0, bottom: 20 }]
    }
  }
  afterEach(() => delete Range.prototype.getClientRects)

  it('run together where the space between them is in the page and does not show, and one press puts them together', async () => {
    apart(0)
    const { board } = await boardOf({ home: ['<button id="go"><svg viewBox="0 0 9 9"></svg> Add it <b>now</b></button>'] })
    const { view } = drawnFrame(board, 'home', flex)
    const [found] = checkFrame(board, board.frame('home'), view, ['joined'])
    expect(found).toMatchObject({ title: 'Words run together', grave: true, mend: { title: 'Put them together' } })
    expect(found.text).toMatch(/^No space shows between “it” and “now”\. What is in this <button> stands in a row/)
    const draft = board.draft()
    found.mend.work(draft, found.keys)
    expect(draft.text('frames/home.html')).toContain('<button id="go"><svg viewBox="0 0 9 9"></svg> <span>Add it <b>now</b></span></button>')
  })
  it('are told apart by a gap, by no space in the page, and where nothing is a row', async () => {
    const told = async (body, gap, said = flex) => (apart(gap), titles((await check(body, said)).filter(({ kind }) => kind === 'joined')))
    expect(await told('<p id="go">Total <b>12</b></p>', 8)).toEqual([])
    expect(await told('<p id="go">12<small>px</small></p>', 0)).toEqual([])
    expect(await told('<p id="go">Total <b>12</b></p>', 0, {})).toEqual([])
    expect(await told('<p id="go"><b>Total</b> <i>12</i></p>', 0)).toEqual(['Words run together'])
    expect(await told('<p id="go"><span>Total <b>12</b></span></p>', 0)).toEqual([])
  })
})

// A page that is busy with every frame never has a quiet moment, and each drawing of the pane used to ask for one anew.
it('comes on a page that is never quiet, one frame at a time, however often the pane is drawn', async () => {
  const asked = []
  vi.spyOn(performance, 'now').mockReturnValue(0) // a frame is looked at in one go
  vi.stubGlobal('requestIdleCallback', (work, more) => asked.push([work, more]))
  vi.stubGlobal('cancelIdleCallback', (n) => (asked[n - 1] = null))
  const { studio, board } = await studioOf({ home: ['<p id="bag">Bag</p>'], cart: ['<p>Cart</p>'] })
  const pane = new Pane(studio)
  studio.draw = vi.fn(() => studio.board && pane.check())
  for (let i = 0; i < 5; i++) expect(pane.check().left).toBe(2)
  expect(asked).toEqual([[expect.any(Function), { timeout: expect.any(Number) }]])
  asked[0][0]()
  expect(pane.check().left).toBe(1)
  asked[1][0]()
  // Then comes the board's design system.
  expect([pane.check().left, asked.length]).toEqual([0, 3])
  asked[2][0]()
  expect(pane.check().system.score).toMatchObject({ word: expect.any(String) })
  // A page that changed is looked at again, but not while something is pulled over the board.
  await studio.act('Write', (draft) => draft.write('frames/cart.html', draft.text('frames/cart.html').replace('Cart', 'Your bag')))
  expect(asked.length).toBe(4)
  const cart = pane.checked.get('cart')
  board.show(board.draft())
  asked[3][0]()
  pane.check()
  expect([asked.length, pane.checked.get('cart') === cart]).toEqual([4, true])
  board.show(null)
  pane.check()
  asked[4][0]()
  expect(pane.checked.get('cart')).not.toBe(cart)
  studio.close()
  vi.unstubAllGlobals()
})

// On a page of 2,000 rows a check takes more than a second: whoever pressed something then waited for all of it.
it('looks at a long page a bit at a time, and from the start once the page is another', async () => {
  const asked = []
  vi.stubGlobal('requestIdleCallback', (work) => asked.push(work))
  vi.stubGlobal('cancelIdleCallback', () => {})
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now++) // every step takes a millisecond
  const rows = Array.from({ length: 40 }, (_, i) => `<p id="row${i}">Row ${i}</p>`).join('')
  const { studio, board } = await studioOf({ home: [`${rows}<img src="a.png" />`] })
  const view = studio.canvas.viewOf('home')
  studio.canvas.viewOf = () => view
  const pane = new Pane(studio)
  studio.draw = () => studio.board && pane.check()
  const bits = (most = Infinity) => {
    let n = 0
    for (; asked.length && n < most; n++) asked.shift()()
    return n
  }
  pane.check()
  expect(bits(3)).toBe(3)
  expect(pane.check().left).toBe(1)

  const text = board.text('frames/home.html')
  await studio.act('Write', (draft) => draft.write('frames/home.html', text.replace('<img src="a.png" />', '<img src="b.png" />')))
  view.draw(board, 'frames/home.html', { width: 400, height: 800, scheme: 'light' })
  expect(bits()).toBeGreaterThan(10)
  const { left, found } = pane.check()
  expect([left, titles(found)]).toEqual([0, ['Its picture is not there', 'A picture without words']])
  expect(found[0].text).toContain('b.png')
  expect(titles(pane.checked.get('home').found)).toEqual(titles(checkFrame(board, board.frame('home'), view)))
  studio.close()
  vi.unstubAllGlobals()
})

it('has the other pages looked at where one makes a check fail, and that one again once it is another', async () => {
  const asked = []
  vi.stubGlobal('requestIdleCallback', (work) => asked.push(work))
  vi.stubGlobal('cancelIdleCallback', () => {})
  const told = vi.spyOn(globalThis, 'reportError').mockImplementation(() => {})
  const { studio, board } = await studioOf({ home: ['<p>Home</p>'], cart: ['<img src="a.png" />'] })
  const views = Object.fromEntries(['home', 'cart'].map((id) => [id, studio.canvas.viewOf(id)]))
  studio.canvas.viewOf = (id) => views[id]
  const { style } = views.home
  const error = new Error('nothing is known of it')
  views.home.style = () => { throw error }
  const pane = new Pane(studio)
  studio.draw = () => studio.board && pane.check()
  const all = () => {
    pane.check()
    while (asked.length) asked.shift()()
    const { left, found } = pane.check()
    return [left, titles(found)]
  }
  expect(all()).toEqual([0, ['Its picture is not there', 'A picture without words']])
  expect(told.mock.calls).toEqual([[error]])

  views.home.style = style
  await studio.act('Write', (draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace('<p>Home</p>', '<img src="b.png" alt="" />')))
  views.home.draw(board, 'frames/home.html', { width: 400, height: 800, scheme: 'light' })
  expect(all()).toEqual([0, ['Its picture is not there', 'Its picture is not there', 'A picture without words']])
  expect(told).toHaveBeenCalledTimes(1)
  studio.close()
  vi.unstubAllGlobals()
})

describe('the pane', () => {
  // A studio whose frames are looked at at once, with the pane drawn into an element.
  async function open(pages, files, said = {}) {
    const asked = []
    vi.stubGlobal('requestIdleCallback', (work) => asked.push(work))
    vi.stubGlobal('cancelIdleCallback', () => {})
    const made = await studioOf(pages, said, files)
    const { studio, board } = made
    const views = new Map()
    const { viewOf } = studio.canvas
    // The canvas draws a frame anew once its page is another.
    studio.canvas.viewOf = (id) => {
      const text = board.text(board.frame(id).file)
      if (views.get(id)?.text !== text) views.set(id, { text, view: viewOf(id) })
      return views.get(id).view
    }
    const pane = new Pane(studio)
    const el = document.createElement('div')
    studio.draw = () => studio.board && render(pane.draw(), el)
    const settle = async () => {
      await board.busy
      studio.draw()
      while (asked.length) asked.shift()()
      studio.draw()
    }
    await settle()
    const press = async (words) => {
      ;[...el.querySelectorAll('button')].find((one) => one.textContent.includes(words)).click()
      await settle()
    }
    return { ...made, pane, el, settle, press }
  }
  afterEach(() => vi.unstubAllGlobals())
  const BODY = '<h1>Tea</h1><button><svg data-icon="trash-2"></svg></button><p tabindex="4">Hi</p>'

  it('mends all that it lists with one press, as one step, and a single one with its own', async () => {
    const { board, el, press, text } = await open({ home: [BODY] })
    expect([...el.querySelectorAll('.problem b')].map((one) => one.textContent)).toEqual(['A button without a name', 'Its turn is out of order'])
    await press('Mend all of these')
    expect(await text()).toContain('<button aria-label="Delete"><svg data-icon="trash-2"></svg></button><p tabindex="0">Hi</p>')
    expect(board.steps.list.map(({ title }) => title)).toEqual(['Mend 2 things the check found'])
    expect(el.querySelector('.problem')).toBe(null)
  })

  it('names the change on one frame that made trouble on another of the same page', async () => {
    const both = [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 1280, height: 800 }, { id: 'phone', title: 'Phone', file: 'frames/home.html', x: 1400, y: 0, width: 390, height: 800 }]
    const { studio, el, settle, key } = await open({ home: ['<h1>Tea</h1><p id="a">Hi</p>'] }, { 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: both }) }, { home: { boxes: { wide: [0, 90, 600, 24] } }, phone: { boxes: { wide: [0, 90, 600, 24] } } })
    expect(el.querySelector('.since')).toBe(null)
    studio.pick([{ frame: 'home', key: key('a') }])
    // Both frames have one, and the other sticks out of the phone alone.
    await studio.act('Say more', (draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace('<p id="a">Hi</p>', '<p id="a" tabindex="4">Hi</p><p id="wide">Wide</p>')))
    studio.pick([])
    await settle()
    const said = [...el.querySelectorAll('.problem')].map((one) => [one.querySelector('b').textContent, one.querySelector('small').textContent, one.querySelector('.since')?.textContent])
    expect(said).toEqual([['Sticks out', 'Wide, on Phone', 'New since “Say more” on Home'], ['Its turn is out of order', 'Hi, on Home and Phone', undefined]])
  })

  it('says how the design system is kept, and holds the board to it once somebody says so', async () => {
    const { el, project, settle } = await open({ home: ['<h1>Tea</h1>', 'h1 { color: #222; background: rgb(255, 0, 180) }'] })
    const system = () => [...el.querySelectorAll('.fd-section')].find((one) => one.querySelector('h3')?.textContent.startsWith('Design system'))
    expect(system().textContent).toContain('#222 is --ink')
    expect(system().textContent).not.toContain('Colours that no token says')
    system().querySelector('fd-switch').dispatchEvent(new CustomEvent('change', { detail: { value: true } }))
    await settle()
    expect(system().textContent).toContain('Colours that no token says')
    expect((await project.bridge.store.get({ key: 'only:shop', scope: 'project' })).value).toBe(true)
  })
})
