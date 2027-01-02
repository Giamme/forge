// A box of an extension's page that is as high as its words (kit/grows.js). jsdom lays nothing out: here a letter is 10 px
// wide and a line 18 px high, and a box has a padding of 5 px and a border of 1 px around its lines.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { growBoxes } from '../../../internal/extensions/kit/grows.js'

const { prototype } = HTMLTextAreaElement
const { set } = Object.getOwnPropertyDescriptor(prototype, 'value')

const widths = new WeakMap() // of the boxes that are not 200 px wide
const widthOf = (box) => widths.get(box) ?? 200
const lines = (box) => box.value.split('\n').reduce((all, line) => all + Math.max(1, Math.ceil((line.length * 10) / widthOf(box))), 0)
const high = (box) => Math.min(parseFloat(box.style.maxHeight) || Infinity, box.style.height.endsWith('px') ? parseFloat(box.style.height) : box.rows * 18 + 12)
const short = new WeakSet() // the boxes that lack a part of a pixel, which a browser says as a whole one
const says = (name, what) => Object.defineProperty(prototype, name, { get() { return what(this) } })
says('clientWidth', widthOf)
says('offsetHeight', high)
says('clientHeight', (box) => high(box) - (short.has(box) ? 3 : 2))
says('scrollHeight', (box) => Math.max(high(box) - 2, lines(box) * 18 + 10))

let tell
class Sizes {
  observe = () => {}
  constructor(heard) {
    tell = heard
  }
}
beforeEach(() => vi.stubGlobal('requestAnimationFrame', (then) => then()))
const shows = (box, width) => {
  widths.set(box, width)
  tell([{ target: box }])
}

// The page that the kit comes to has a box already.
vi.stubGlobal('ResizeObserver', Sizes)
document.body.innerHTML = '<p><textarea class="fd-words" rows="1">one\ntwo</textarea></p>'
growBoxes()

// put is a box on the page, with the kit's class on it.
const put = async (box = document.createElement('textarea')) => {
  Object.assign(box, { className: 'fd-words', rows: 1 })
  document.body.append('words', box)
  await Promise.resolve() // whoever watches the page hears of it now
  return box
}
const write = (box, words) => {
  set.call(box, words)
  box.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('a box of an extension that is as high as its words', () => {
  it('grows with what somebody writes in it, and is one line again once it is empty', async () => {
    const box = await put()
    expect(box.style.height).toBe('30px')
    write(box, 'A desk lamp that nods,\nand a base')
    expect(box.style.height).toBe('66px') // three lines
    write(box, '')
    expect(box.style.height).toBe('30px')
  })

  it('grows with the words that the page puts in it', async () => {
    const box = await put()
    box.value = 'one\ntwo'
    expect(box.value).toBe('one\ntwo')
    expect(box.style.height).toBe('48px')
    box.value = 'one\ntwo\nthree'
    expect(box.style.height).toBe('66px')
  })

  it('is found on a page that is there already, and deep in what comes', async () => {
    expect(document.querySelector('p > textarea').style.height).toBe('48px')
    document.body.innerHTML = '<div><p><textarea class="fd-words" rows="1">one\ntwo\nthree</textarea></p></div>'
    await Promise.resolve()
    expect(document.querySelector('p > textarea').style.height).toBe('66px')
  })

  it('is measured anew when it gets another width', async () => {
    const box = await put()
    write(box, 'A desk lamp that nod')
    expect(box.style.height).toBe('30px')
    shows(box, 100)
    expect(box.style.height).toBe('48px')
  })

  it('is measured before a page is drawn that got another width, and not a frame later', async () => {
    const [box, other] = [await put(), await put()]
    write(box, 'A desk lamp that nod')
    write(other, 'A desk lamp that nod')
    other.style.height = '90px' // somebody pulled it
    for (const one of [box, other]) widths.set(one, 100)
    dispatchEvent(new Event('resize'))
    expect([box.style.height, other.style.height]).toEqual(['48px', '90px'])
  })

  it('waits with a box that nobody sees until it is shown', async () => {
    const box = document.createElement('textarea')
    widths.set(box, 0)
    await put(box)
    box.value = 'one\ntwo\nthree'
    expect(box.style.height).toBe('auto')
    shows(box, 200)
    expect(box.style.height).toBe('66px')
  })

  it('scrolls once it has its greatest height, and not a line before', async () => {
    const box = document.createElement('textarea')
    box.style.maxHeight = '66px' // three lines
    await put(box)
    write(box, 'one\ntwo\nthree')
    expect(box.style.overflowY).toBe('hidden')
    write(box, 'one\ntwo\nthree\nfour')
    expect(box.style.overflowY).toBe('')
    write(box, 'one')
    expect(box.style.overflowY).toBe('hidden')
  })

  it('has no scroll bar for the part of a pixel that its height was rounded by', async () => {
    const box = document.createElement('textarea')
    short.add(box)
    await put(box)
    write(box, 'one\ntwo')
    expect(box.scrollHeight).toBeGreaterThan(box.clientHeight)
    expect(box.style.overflowY).toBe('hidden')
  })

  it('keeps the height that somebody pulled it to, and scrolls when that is lower than its words', async () => {
    const box = await put()
    write(box, 'one')
    box.style.height = '140px'
    write(box, 'one\ntwo')
    box.value = 'one\ntwo\nthree'
    expect(box.style.height).toBe('140px')

    const other = await put()
    write(other, 'one\ntwo\nthree')
    expect(other.style.overflowY).toBe('hidden')
    other.style.height = '40px'
    tell([{ target: other }])
    expect(other.style.height).toBe('40px')
    expect(other.style.overflowY).toBe('')
  })

  it('lets a box without the class be', async () => {
    document.body.innerHTML = '<textarea rows="2"></textarea>'
    await Promise.resolve()
    const other = document.querySelector('textarea')
    write(other, 'one\ntwo\nthree')
    other.value = 'four'
    expect(other.style.height).toBe('')
  })
})
