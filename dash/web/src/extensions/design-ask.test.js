// What a person marks on the canvas to ask the Designer about, and what goes along with each message.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { contextOf } from '../../../internal/extensions/builtin/design/ai/context.js'
import { movedSay } from '../../../internal/extensions/builtin/design/ai/own.js'
import { MOST } from '../../../internal/extensions/builtin/design/ai/brief.js'
import { Asks } from '../../../internal/extensions/builtin/design/view/ask.js'
import { drawsInJsdom } from './design-desk.js'
import { drawnFrame, studioOf } from './drawn-frame.js'

let on
let asks
let sent
let popover
beforeAll(drawsInJsdom)
beforeEach(async () => {
  on = await studioOf({ home: ['<main><h1 class="title">Teas</h1><p class="lead">Pick one</p></main>', '.title { color: #0f766e; }'] })
  sent = []
  popover = Object.assign(document.createElement('div'), {
    open: vi.fn(),
    close() {
      this.dispatchEvent(new Event('close'))
    },
  })
  on.studio.bridge = { ...on.studio.bridge, chat: { send: async (message) => void sent.push(message) } }
  on.studio.canvas = { el: document.createElement('div'), viewOf: (id) => looks(drawnFrame(on.board, id).view), stage: { view: (x, y) => ({ x, y }) }, show() {}, usesOf: () => null }
  asks = new Asks(on.studio, popover, { sends: async () => void sent.push(contextOf(on.studio, { asked: asks.sent })) })
  asks.about(on.board)
})
// A look that jsdom does not work out: a frame is drawn as drawnFrame says it, by names alone.
const looks = (view) => Object.assign(view, { style: () => ({ getPropertyValue: () => '' }) })
const key = (selector) => on.studio.canvas.viewOf('home').find(selector)[0]

describe('a mark', () => {
  it('without words goes away, and one that is there is gone on with', () => {
    asks.mark({ frame: 'home', key: key('.title') })
    popover.close()
    expect(asks.list).toEqual([])
    asks.mark({ frame: 'home', key: key('.title') })
    asks.at.words = 'Larger'
    popover.close()
    asks.mark({ frame: 'home', key: key('.title') })
    expect(asks.list).toHaveLength(1)
    expect(asks.at.words).toBe('Larger')
  })
  it('is of the board that it was made on', () => {
    asks.mark({ frame: 'home', key: key('.title') })
    asks.about({ name: 'other' })
    expect(asks.list).toEqual([])
  })
})

it('a line says what it goes around, and a rough one what it lies over', () => {
  const at = { title: { x: 20, y: 20, width: 300, height: 40 }, lead: { x: 20, y: 80, width: 300, height: 20 } }
  const view = on.studio.canvas.viewOf('home')
  const page = on.board.page('frames/home.html')
  const boxes = { ...view, box: (one) => (one === key('.title') ? at.title : one === key('.lead') ? at.lead : { x: 0, y: 0, width: 390, height: 844 }) }
  expect(asks.within(boxes, page, { x: 10, y: 10, width: 320, height: 60 })).toMatch(/^In it: \.title [^,]*$/)
  expect(asks.within(boxes, page, { x: 30, y: 82, width: 60, height: 10 })).toMatch(/^It lies over \.lead /)
})

describe('sending', () => {
  const ask = (selector, words) => {
    asks.mark({ frame: 'home', key: key(selector) })
    asks.at.words = words
    popover.close()
  }
  it('says each mark in the words of the message, and gives what it is along with it', async () => {
    ask('.title', 'Larger')
    ask('.lead', 'Say how many there are')
    await asks.send(asks.list)
    const [items, message] = sent
    expect(message.chat).toBe('designer')
    expect(message.text).toMatch(/1\. \.title on home: Larger\n2\. \.lead on home: Say how many/)
    expect(items.map(({ id }) => id)).toEqual(['board', 'asked home'])
    expect(items[1].text).toContain('<h1 class="title">Teas</h1>')
    expect(asks.list).toEqual([])
    // It goes along until the Designer has begun.
    expect(asks.sent).not.toBeNull()
    asks.begun()
    expect(contextOf(on.studio, { asked: asks.sent }).map(({ id }) => id)).toEqual(['board'])
  })
  it('of one leaves the others for later', async () => {
    ask('.title', 'Larger')
    ask('.lead', 'Shorter')
    await asks.send([asks.list[0]])
    expect(asks.list.map(({ words }) => words)).toEqual(['Shorter'])
    expect(sent[1].text).toBe('.title on home: Larger')
  })
  it('keeps within what a message may hold', async () => {
    const long = `<p class="long">${'word '.repeat(4000)}</p>`
    on = await studioOf({ home: [`<main>${long}${long}</main>`, ''] })
    on.studio.canvas = { ...asks.studio.canvas, viewOf: (id) => looks(drawnFrame(on.board, id).view) }
    asks.studio = on.studio
    asks.about(on.board)
    const all = on.studio.canvas.viewOf('home').find('.long')
    const items = await asks.itemsOf(all.map((one, i) => ({ frame: 'home', key: one, path: null, words: 'x', turn: i + 1 })))
    const text = contextOf(on.studio, { asked: items }).reduce((n, one) => n + one.text.length, 0)
    expect(text).toBeLessThan(8000)
  })
})

it('a board is told in brief with each message, within its room, and what is picked behind it', async () => {
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`screen-number-${i}`, [`<p>${i}</p>`, '']]))
  on = await studioOf(many)
  on.studio.picked = [{ frame: 'screen-number-3', key: null }]
  const [board, picked] = contextOf(on.studio, { isHeld: true, moved: movedSay(new Map([['screen-number-3', ['src/Three.tsx']]])) })
  expect(board.text).toMatch(/moved on[^\n]*screen-number-3 \(src\/Three\.tsx\)/)
  expect(board.text.length).toBeLessThan(MOST + 200)
  expect(board.text).toContain('screen-number-0')
  expect(board.text).toMatch(/\d+ more/)
  expect(board.text).toContain('Our system only is on')
  expect(picked.id).toBe('screen-number-3')
})
