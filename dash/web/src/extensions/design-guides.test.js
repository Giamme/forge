// The rulers along the canvas, and the guides that are pulled out of them.
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyFrame } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { guidesOf, setGuides } from '../../../internal/extensions/builtin/design/doc/guides.js'
import { guides, marksOf, rulesOf, stepOf } from '../../../internal/extensions/builtin/design/view/rulers.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { snap, spread } from '../../../internal/extensions/kit/snap.js'
import { handsOn, studioOf } from './drawn-frame.js'

const box = (x, y, width = 100, height = 50) => ({ x, y, width, height })
let on
const frame = (id = 'home') => on.board.frame(id)
const set = (guides) => on.studio.act('Set a guide', (draft) => setGuides(draft, 'home', guides))

beforeEach(async () => (on = await studioOf({ cart: ['<p>Bag</p>', ''], home: ['<p>Tea</p>', ''] })))
afterEach(() => document.body.replaceChildren())

describe('a ruler', () => {
  it('has its numbers as far apart as they need, on 1, 2 or 5', () => {
    expect([0.02, 0.1, 0.35, 0.5, 1, 2, 8, 64, 200].map(stepOf)).toEqual([5000, 1000, 200, 200, 100, 50, 10, 1, 1])
  })
  it('counts from the corner of the frame', () => {
    const marks = marksOf({ from: 480, length: 120, zero: 500, zoom: 1 })
    expect(marks.filter(({ n }) => n !== null)).toEqual([{ at: 20, n: 0 }, { at: 120, n: 100 }])
    expect(marks.map(({ at }) => at)).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120])
  })
  it('marks no half pixels, however near one is', () => {
    expect(marksOf({ from: 0, length: 3, zero: 0, zoom: 80 })).toEqual([{ at: 0, n: 0 }, { at: 80, n: 1 }, { at: 160, n: 2 }, { at: 240, n: 3 }])
  })
})

describe('guides', () => {
  it('are kept with the frame, in order and once each, and leave no trace when they are gone', async () => {
    const before = on.project.text('shop/board.json')
    await set({ x: [24.4, 366, 24], y: [] }).saved
    expect(JSON.parse(on.project.text('shop/board.json')).frames[1].guides).toEqual({ x: [24, 366] })
    expect(guidesOf(frame())).toEqual({ x: [24, 366], y: [] })
    await set({ x: [], y: [] }).saved
    expect(on.project.text('shop/board.json')).toBe(before)
  })
  it('that somebody wrote by hand as they please are read as far as they make sense', () => {
    expect(guidesOf({ guides: { x: [3, 'a', null, 1], y: 7 } })).toEqual({ x: [1, 3], y: [] })
    expect(guidesOf({ guides: { x: Array.from({ length: 80 }, (_, i) => i) } }).x).toHaveLength(50)
    expect(guidesOf(null)).toEqual({ x: [], y: [] })
  })
  it('go with a copy of the frame, but not to another size of it', () => {
    set({ x: [24], y: [96] })
    let ids
    on.studio.act('Copy', (draft) => (ids = [copyFrame(draft, 'home'), copyFrame(draft, 'home', { width: 900 })]))
    expect(ids.map((id) => guidesOf(frame(id)))).toEqual([{ x: [24], y: [96] }, { x: [], y: [] }])
  })
  it('are drawn where they are, however many there are', () => {
    set({ x: [24, 80], y: [96, 200, 300] })
    const sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent = readFileSync('../internal/extensions/builtin/design/design.css', 'utf8')
    const layer = document.body.appendChild(document.createElement('div'))
    render(guides(handsOn(on).canvas, [frame()]), layer)
    const lines = [...layer.children].map((line) => [line.dataset.axis, getComputedStyle(line).marginTop])
    sheet.remove()
    expect(lines).toEqual(['x', 'x', 'y', 'y', 'y'].map((axis) => [axis, expect.toBeOneOf(['', '0px'])]))
  })
  it('hold what is moved near them while they show, and are no neighbours to stand between', () => {
    set({ x: [24], y: [] })
    expect(rulesOf(on.studio, frame())).toEqual([])
    on.studio.rulers = true
    const rules = rulesOf(on.studio, frame())
    expect(rules).toEqual([{ x: 524, y: 0, width: 0, height: 800 }])
    expect(snap(box(520, 100), rules, 6)).toMatchObject({ x: 4, lines: [{ axis: 'x', at: 524 }] })
    expect(spread(box(601, 100), [...rules, box(700, 100, 24)], 6)).toEqual({ x: 0, y: 0, gaps: [] })
  })
})
