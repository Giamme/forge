// The design check: what it says of a page as it is drawn, and of a board.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkBoard, checkFrame, checkOther, contrast } from '../../../internal/extensions/builtin/design/view/check.js'
import { boardOf, drawnFrame } from './drawn-frame.js'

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
    expect(found[0].text).toBe('The contrast with its ground is 3 to 1; 4.5 to 1 is the least.')
  })
  it('may be nearer to it where they are large', async () => {
    const said = { styles: { a: { color: 'rgb(130, 130, 130)', fontSize: '24px' }, b: { color: 'rgb(130, 130, 130)' } } }
    const found = await check('<section style="background-color: rgb(255, 255, 255)"><p id="a">One</p><p id="b">Two</p></section>', said)
    expect(found.map((one) => one.name)).toEqual(['Two'])
  })
  it('are not judged on a picture, or where a control is off', async () => {
    expect(await check('<section style="background-image: url(a.png)"><p id="a">One</p></section><button disabled id="b">Two</button>', { styles: { a: grey, b: grey } })).toEqual([])
  })
  it('are fainter where they, or what holds them, are not solid, and not judged where they do not show', async () => {
    const dark = { color: 'rgb(60, 60, 60)' }
    const body = (style) => `<section style="background-color: rgb(255, 255, 255)"><ul style="background-color: rgb(255, 255, 255)"><li style="${style}"><p id="a">One</p></li></ul></section>`
    expect(await check(body(''), { styles: { a: dark } })).toEqual([])
    expect(await check(body('opacity: 0.5'), { styles: { a: dark } })).toMatchObject([{ title: 'Hard to read', text: 'The contrast with its ground is 2.7 to 1; 4.5 to 1 is the least.' }])
    expect(await check(body('opacity: 0'), { styles: { a: dark } })).toEqual([])
  })
  it('of a hint are judged while the field is empty', async () => {
    const said = { styles: { mail: { hint: { color: 'rgb(170, 170, 170)' } } } }
    const field = (more) => `<section style="background-color: rgb(255, 255, 255)"><input id="mail" aria-label="Mail" placeholder="you@example.com"${more} /></section>`
    expect(await check(field(''), said)).toMatchObject([{ title: 'Hard to read', text: 'The hint in it: the contrast with its ground is 2.3 to 1; 4.5 to 1 is the least.' }])
    expect(await check(field(' value="ada@example.com"'), said)).toEqual([])
  })
  it('are too small under 11 px, and cut off where they do not fit', async () => {
    expect(titles(await check('<p id="a">One</p>', { styles: { a: { fontSize: '10px' } } }))).toEqual(['Type of 10 px'])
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
    const boxes = { a: [300, 0, 180, 40], b: [310, 0, 160, 20], c: [500, 0, 100, 20], d: [380, 0, 60, 20] }
    const found = await check('<div id="a"><p id="b">Out</p></div><p id="c">Beside</p><div id="e"><p id="d">Scrolls</p></div>', { boxes, styles: { e: { overflowX: 'auto' } } })
    expect(found).toMatchObject([{ title: 'Sticks out', text: 'It goes 80 px past the right edge of a page 400 px wide.', grave: true }])
  })
  it('are too small to press under 24 px, but not a link among words or a field with its label', async () => {
    const boxes = { small: [0, 0, 20, 18], link: [0, 0, 40, 16], field: [0, 0, 13, 13], label: [0, 0, 120, 30] }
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
