// What the check says of a thing that lies over the words of another: only when it is really painted over them, and hides them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkFrame, checking } from '../../../internal/extensions/builtin/design/view/check.js'
import { boardOf, drawnFrame } from './drawn-frame.js'

const WHITE = 'rgb(255, 255, 255)'
const free = { position: 'absolute', backgroundColor: WHITE }
// check draws a page with a text, 200 × 20 px at the upper left, and says what covers it.
async function check(body, { boxes = {}, styles = {} } = {}) {
  const { board } = await boardOf({ home: [body, ''] })
  const { view, key } = drawnFrame(board, 'home', { boxes: { words: [20, 20, 200, 20], ...boxes }, styles })
  const found = checkFrame(board, board.frame('home'), view, ['covers'])
  return found.map((one) => ({ ...one, name: [...view.page.keys.keys()].includes(one.key) ? ['cover', 'other', 'part', 'words'].find((name) => { try { return key(name) === one.key } catch { return false } }) : null }))
}
const titles = (found) => found.map(({ title }) => title)

beforeEach(() => {
  let color = ''
  const pixel = () => {
    const [r = 0, g = 0, b = 0, a = 1] = color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]
    return { data: [r, g, b, a * 255] }
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: pixel, set fillStyle(value) { color = value } })
})
afterEach(() => document.body.replaceChildren())

describe('a thing over words', () => {
  const body = '<p id="words">Gift boxes for every day</p><div id="cover"></div>'
  it('is told with how much of them it hides', async () => {
    const found = await check(body, { boxes: { cover: [120, 0, 140, 60] }, styles: { cover: free } })
    expect(found).toMatchObject([{ name: 'cover', title: 'Covers words', grave: true, kind: 'covers', text: 'It hides 100 × 12 px of “Gift boxes for every day”.' }])
  })
  it('says when it hides all of them, and of how many texts', async () => {
    const more = '<p id="words">Gift boxes</p><p id="other">For every day</p><p id="part">From 18 euros</p><div id="cover"></div>'
    const boxes = { other: [20, 40, 200, 20], part: [20, 60, 200, 20], cover: [0, 0, 240, 70] }
    expect(await check(more, { boxes, styles: { cover: free } })).toMatchObject([{ text: 'It hides all of “Gift boxes”, and some of 2 other texts.' }])
  })
  it('is nothing where it only touches their line, or where they stand under it only in part of a letter', async () => {
    expect(await check(body, { boxes: { cover: [0, 36, 240, 60] }, styles: { cover: free } })).toEqual([])
    expect(await check(body, { boxes: { cover: [218, 0, 60, 60] }, styles: { cover: free } })).toEqual([])
  })
  it('hides them only where it is: its corners may be round, and it may be turned', async () => {
    const boxes = { cover: [190, 34, 100, 100] }
    expect(titles(await check(body, { boxes, styles: { cover: free } }))).toEqual([])
    const near = { cover: [170, 14, 300, 300] }
    expect(titles(await check(body, { boxes: near, styles: { cover: free } }))).toEqual(['Covers words'])
    expect(titles(await check(body, { boxes: near, styles: { cover: { ...free, borderTopLeftRadius: '50%' } } }))).toEqual([])
    // A square that stands on its corner: only the box around it is over the words.
    expect(titles(await check(body, { boxes: near, styles: { cover: { ...free, rotate: '45deg', width: '212px', height: '212px' } } }))).toEqual([])
  })
  it('hides nothing where it lets them through, or shows nothing itself', async () => {
    const boxes = { cover: [0, 0, 240, 60] }
    for (const more of [{ backgroundColor: 'rgba(0, 0, 0, 0)' }, { backgroundColor: 'rgba(0, 0, 0, 0.3)' }, { opacity: '0' }, { visibility: 'hidden' }, { backgroundImage: 'linear-gradient(rgba(0, 0, 0, 0), rgb(0, 0, 0))', backgroundColor: 'rgba(0, 0, 0, 0)' }]) expect(await check(body, { boxes, styles: { cover: { ...free, ...more } } })).toEqual([])
    expect(titles(await check(body, { boxes, styles: { cover: { ...free, backgroundImage: 'url(a.png)', backgroundColor: 'rgba(0, 0, 0, 0)' } } }))).toEqual(['Covers words'])
  })
  it('is an icon as a whole, over them or under them, but for a number that stands in it', async () => {
    const boxes = { cover: [10, 16, 24, 24] }
    const icon = '<svg id="cover" viewBox="0 0 24 24"><path d="M4 12h16" /></svg>'
    const styles = { cover: { position: 'absolute' }, words: { position: 'relative' } }
    expect(await check(`<p id="words">Gift boxes</p>${icon}`, { boxes, styles })).toMatchObject([{ name: 'cover', title: 'Covers words' }])
    expect(await check(`${icon}<p id="words">Gift boxes</p>`, { boxes, styles })).toMatchObject([{ name: 'cover', title: 'Words over an icon', text: '“Gift boxes” is written over it, for 12 × 12 px.' }])
    expect(await check(`${icon}<p id="words">12</p>`, { boxes, styles })).toEqual([])
    // On a ground of their own the words hide the icon, and can be read.
    expect(await check(`${icon}<p id="words">Gift boxes</p>`, { boxes, styles: { ...styles, words: { position: 'relative', backgroundColor: WHITE } } })).toEqual([])
  })
  it('is told with the words that it is in the way of, so that whoever changes them hears of it', async () => {
    const [{ keys, under }] = await check(body, { boxes: { cover: [120, 0, 140, 60] }, styles: { cover: free } })
    expect([keys.length, under.length]).toEqual([1, 1])
    expect(under).not.toEqual(keys)
  })
  it('is what stands on it too: what somebody would move is told of', async () => {
    const found = await check('<p id="words">Gift boxes</p><div id="cover"><b id="part">New</b></div>', { boxes: { cover: [100, 0, 100, 60], part: [110, 10, 60, 30] }, styles: { cover: { position: 'absolute' }, part: { backgroundColor: WHITE } } })
    expect(found).toMatchObject([{ name: 'cover', title: 'Covers words' }])
    expect(found[0].text).toBe('It hides 60 × 12 px of “Gift boxes”.')
  })
})

// Of a larger drawing the browser is asked what is filled, which jsdom does not know: here every shape is a circle. left is where
// the canvas stands on the screen.
describe('a larger drawing over words', () => {
  let left
  beforeEach(() => {
    left = 0
    const said = (el, name) => Number(el.getAttribute(name))
    SVGElement.prototype.isPointInFill = function ({ x, y }) { return Math.hypot(x - said(this, 'cx'), y - said(this, 'cy')) <= said(this, 'r') }
    SVGElement.prototype.getScreenCTM = function () {
      const size = this.hasAttribute('transform') ? 0 : 1 // as for scale(0): a browser finds no way back from there
      return Object.assign(new DOMMatrix([size, 0, 0, size, left, 0]), !size && { inverse() { throw new Error('The matrix is not invertible.') } })
    }
  })
  afterEach(() => {
    for (const name of ['isPointInFill', 'getScreenCTM']) delete SVGElement.prototype[name]
  })

  // drawn is a page with three texts at its left and a drawing of its size over them, on a canvas that has been moved.
  const drawn = async (shapes) => {
    const { board } = await boardOf({ home: [`<p id="words">Gift boxes</p><p id="other">For every day</p><p id="part">From 18 euros</p><svg id="cover">${shapes}</svg>`, ''] })
    const boxes = { words: [20, 20, 200, 20], other: [20, 60, 200, 20], part: [20, 100, 200, 20], cover: [0, 0, 390, 844] }
    const { view } = drawnFrame(board, 'home', { boxes, styles: { cover: { position: 'absolute' } } })
    view.onScreen = ({ x, y }) => [left + x, y]
    return { board, view }
  }
  const circle = (cx, cy, more = '') => `<circle cx="${cx}" cy="${cy}" r="30" style="fill: rgb(200, 40, 40); fill-opacity: 1" ${more}></circle>`
  const told = async (shapes) => {
    const { board, view } = await drawn(shapes)
    return checkFrame(board, board.frame('home'), view, ['covers']).map(({ text }) => text)
  }

  it('hides them only where it is filled', async () => {
    expect(await told(circle(330, 500))).toEqual([])
    expect(await told(circle(120, 70) + circle(330, 500))).toEqual(['It hides 60 × 12 px of “For every day”.'])
  })
  it('hides nothing with what is scaled to nothing, as before an animation', async () => {
    expect(await told(circle(120, 70, 'transform="scale(0)"'))).toEqual([])
    expect(await told(circle(120, 70, 'transform="scale(0)"') + circle(120, 30))).toEqual(['It hides 60 × 12 px of “Gift boxes”.'])
  })
  // The pane has the check done in bits, and somebody may move the canvas between two of them.
  it('is where it is on its page, wherever the canvas goes while it is looked at', async () => {
    const { board, view } = await drawn(circle(330, 70))
    const steps = checking(board, board.frame('home'), view, ['covers'])
    let step = steps.next()
    for (; !step.done; step = steps.next()) left += 210
    expect(step.value).toEqual([])
  })
})

describe('what is painted over what', () => {
  const boxes = { cover: [0, 0, 240, 60] }
  const over = async (body, styles) => titles(await check(body, { boxes, styles })).length > 0
  it('goes by the order on the page and by what is placed', async () => {
    const before = '<div id="cover"></div><p id="words">Gift boxes</p>'
    const after = '<p id="words">Gift boxes</p><div id="cover"></div>'
    // A plain block is a ground: words are painted over all grounds that are not placed.
    expect(await over(after, { cover: { backgroundColor: WHITE, marginTop: '-40px' } })).toBe(false)
    expect(await over(before, { cover: free })).toBe(true)
    expect(await over(before, { cover: free, words: { position: 'relative' } })).toBe(false)
    expect(await over(after, { cover: free, words: { position: 'relative' } })).toBe(true)
    expect(await over(after, { cover: free, words: { position: 'relative', zIndex: '1' } })).toBe(false)
    expect(await over(after, { cover: { ...free, zIndex: '-1' } })).toBe(false)
  })
  it('heeds that what is higher in one thing is not higher than all of another', async () => {
    const body = '<section id="part"><div id="cover"></div></section><section id="other"><p id="words">Gift boxes</p></section>'
    const high = { ...free, zIndex: '9' }
    expect(await over(body, { cover: high })).toBe(true)
    expect(await over(body, { cover: high, other: { position: 'relative' } })).toBe(true)
    expect(await over(body, { cover: high, part: { position: 'relative', zIndex: '0' }, other: { position: 'relative' } })).toBe(false)
    expect(await over(body, { cover: high, part: { opacity: '0.9' }, other: { position: 'relative' } })).toBe(false)
  })
  it('knows that things of a row are painted one after the other, with their grounds', async () => {
    const body = '<section id="other"><p id="words">Gift boxes</p><div id="cover"></div></section>'
    expect(await over(body, { cover: { backgroundColor: WHITE } })).toBe(false)
    expect(await over(body, { other: { display: 'flex' }, cover: { backgroundColor: WHITE } })).toBe(true)
  })
  it('leaves out what a box cuts off', async () => {
    const body = '<div id="part"><p id="words">Gift boxes</p></div><div id="cover"></div>'
    const said = { boxes: { ...boxes, part: [0, 0, 240, 18] }, styles: { cover: free, part: { overflowX: 'hidden' } } }
    expect(await check(body, said)).toEqual([])
  })
})

describe('what lies over a page for a reason', () => {
  const boxes = { cover: [100, 0, 200, 60] }
  it('is left alone: a dialog, a menu, what stays in its place, a bar along an edge', async () => {
    for (const said of ['role="dialog"', 'class="order-menu"', 'data-name="Tooltip"', 'popover']) expect(await check(`<p id="words">Gift boxes</p><div id="cover" ${said}></div>`, { boxes, styles: { cover: free } })).toEqual([])
    expect(await check('<p id="words">Gift boxes</p><div id="cover"></div>', { boxes, styles: { cover: { ...free, position: 'fixed' } } })).toEqual([])
    expect(await check('<p id="words">Gift boxes</p><nav id="cover"></nav>', { boxes: { cover: [0, 0, 400, 60] }, styles: { cover: free } })).toEqual([])
    // As high as this it is no bar: a picture that was meant to lie under the words.
    expect(titles(await check('<p id="words">Gift boxes</p><div id="cover"></div>', { boxes: { cover: [0, 0, 400, 240] }, styles: { cover: free } }))).toEqual(['Covers words'])
  })
  it('is what lies on a shade over the page as well', async () => {
    const shade = { position: 'absolute', backgroundColor: 'rgba(0, 0, 0, 0.5)' }
    const said = { boxes: { ...boxes, other: [0, 0, 400, 800] }, styles: { cover: free, other: shade } }
    expect(await check('<p id="words">Gift boxes</p><div id="other"></div><div id="cover"></div>', said)).toEqual([])
    expect(await check('<p id="words">Gift boxes</p><div id="other"><div id="cover"></div></div>', said)).toEqual([])
    expect(titles(await check('<p id="words">Gift boxes</p><div id="cover"></div><div id="other"></div>', said))).toEqual(['Covers words'])
  })
})

describe('words over words', () => {
  it('are told where they are written over each other, with what is placed', async () => {
    const boxes = { other: [150, 24, 200, 20] }
    const body = '<p id="words">Gift boxes</p><p id="other">Ships on Tuesday</p>'
    const text = 'Its words and “Gift boxes” are written over each other, for 70 × 8 px.'
    expect(await check(body, { boxes, styles: { other: { position: 'absolute' } } })).toMatchObject([{ name: 'other', title: 'Words over words', text }])
    // The other way round it is the placed one again that somebody would move.
    expect(await check(body, { boxes, styles: { words: { position: 'absolute' } } })).toMatchObject([{ name: 'words', title: 'Words over words' }])
  })
  it('are none in one text, whose lines have boxes around several of them', async () => {
    const said = { boxes: { words: [20, 20, 300, 60], other: [20, 20, 300, 60] }, styles: { other: { display: 'inline', backgroundColor: 'rgb(255, 230, 0)' } } }
    expect(await check('<p id="words">Gift boxes <mark id="other">for every day</mark> of the year</p>', said)).toEqual([])
  })
})
