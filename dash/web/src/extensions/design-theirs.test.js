// What an AI does on the open board is told, marked and gone along with, but never under the person's own hand.
import { render } from '../../../internal/extensions/kit/html.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Theirs } from '../../../internal/extensions/builtin/design/view/theirs.js'
import { studioOf } from './drawn-frame.js'

let studio
let theirs
let key
const line = () => {
  const at = document.createElement('div')
  render(theirs.line(), at)
  return at
}
const done = (more) => theirs.take({ project: 'p1', board: 'shop', by: 'Designer', title: 'Change Bag', marks: [{ frame: 'home', refs: ['#bag'] }], ...more })

beforeEach(async () => {
  vi.useFakeTimers()
  const made = await studioOf({ home: ['<p id="bag">Bag</p>', ''], cart: ['<p>Cart</p>', ''] })
  ;({ studio, key } = made)
  studio.project = { id: 'p1' }
  Object.assign(studio.canvas, { boxOf: ({ frame, key: at }) => ({ ...studio.board.frame(frame), ...(at && { width: 10, height: 10 }) }), fit: vi.fn(), stage: { at: { zoom: 0.5 }, show: vi.fn() } })
  theirs = new Theirs(studio)
})
afterEach(() => vi.useRealTimers())

describe('a change that an AI made', () => {
  it('is told and marked for a while, on what it changed', async () => {
    await done()
    expect(line().textContent).toContain('Designer Change Bag')
    expect(studio.marks).toEqual([{ id: '1 0', frame: 'home', key: key('bag'), by: 'Designer' }])
    vi.advanceTimersByTime(9000)
    expect(studio.marks).toEqual([])
    expect(line().textContent.trim()).toBe('')
  })
  it('is marked anew when it is on the same thing again', async () => {
    await done()
    await done()
    expect(studio.marks.map(({ id }) => id)).toEqual(['2 0'])
  })
  it('is of no concern on another board, or in another project', async () => {
    await done({ board: 'other' })
    await done({ project: 'p2' })
    expect(theirs.told).toBeNull()
  })
  it('marks the frame itself when what it changed there is gone', async () => {
    await done({ marks: [{ frame: 'cart', refs: ['.gone'] }, { frame: 'nowhere', refs: [] }] })
    expect(studio.marks).toMatchObject([{ frame: 'cart', key: null }])
  })
  it('can be shown, which picks it', async () => {
    await done()
    line().querySelector('.fd-key').click()
    expect(studio.picked).toEqual([{ frame: 'home', key: key('bag') }])
  })
})

describe('the view', () => {
  const show = () => studio.canvas.stage.show
  it('goes along, no further than it must, and to the whole board when all of it changed', async () => {
    await done()
    expect(show()).toHaveBeenCalledWith(expect.objectContaining({ x: 0, y: 0, width: 10, height: 10 }), { near: true })
    await done({ title: 'Arrange the frames', marks: [], all: true })
    expect(studio.canvas.fit).toHaveBeenCalledTimes(1)
  })
  it('goes as far as a frame’s name needs, and who changed it', async () => {
    Object.assign(studio.board.frame('cart'), { width: 100, height: 300 })
    await done({ marks: [{ frame: 'cart', refs: [] }] })
    expect(show()).toHaveBeenCalledWith({ x: 500, y: -44, width: 248, height: 344 }, { near: true })
  })
  it('stays where the person just put it, and goes along again a while later', async () => {
    studio.canvas.el.dispatchEvent(new Event('wheel'))
    await done()
    vi.advanceTimersByTime(3000)
    await done()
    expect(show()).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1100)
    await done()
    expect(show()).toHaveBeenCalledTimes(1)
  })
  it('stays while something is dragged or words are written', async () => {
    studio.gesture = {}
    await done()
    Object.assign(studio, { gesture: null, editing: {} })
    await done()
    const field = document.body.appendChild(document.createElement('input'))
    studio.editing = null
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await done()
    expect(show()).not.toHaveBeenCalled()
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await done()
    expect(show()).toHaveBeenCalledTimes(1)
    field.remove()
  })
  it('stays once the person said so', async () => {
    await done()
    const follow = () => line().querySelector('[aria-label="Follow what an AI does"]')
    expect(follow().getAttribute('aria-pressed')).toBe('true')
    follow().click()
    expect(follow().getAttribute('aria-pressed')).toBe('false')
    await done()
    expect(show()).toHaveBeenCalledTimes(1)
  })
})

describe('what an AI wants the person to see', () => {
  const see = (what) => theirs.show({ board: 'shop', by: 'Designer', title: 'shows Bag', ...what })
  beforeEach(() => (studio.canvas.look = vi.fn()))
  it('is before them at once, picked, also where they just were', async () => {
    studio.canvas.el.dispatchEvent(new Event('wheel'))
    await done()
    await see({ frame: 'home', element: '#bag' })
    expect(studio.picked).toEqual([{ frame: 'home', key: key('bag') }])
    expect(studio.canvas.look).toHaveBeenCalledWith({ frame: 'home', key: key('bag') })
    expect([line().querySelector('span').textContent, line().querySelector('.fd-key'), studio.marks]).toEqual(['Designer shows Bag', null, []])
    await see({ frame: 'cart' })
    expect(studio.picked).toEqual([{ frame: 'cart', key: null }])
    await see({})
    expect(studio.canvas.fit).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(9000)
    expect(theirs.told).toBeNull()
  })
  it('is on another board, which is opened, unless that does not open', async () => {
    const other = { name: 'cafe', frame: () => null }
    theirs = new Theirs(studio, { open: vi.fn(async (name) => name === 'cafe' && (studio.board = other)) })
    await see({ board: 'nowhere' })
    expect([studio.board.name, theirs.told]).toEqual(['shop', null])
    studio.draw = vi.fn()
    await see({ board: 'cafe', frame: 'gone' })
    expect([studio.board.name, studio.canvas.fit.mock.calls.length, theirs.told.by]).toEqual(['cafe', 1, 'Designer'])
  })
  it('has to wait while they are in the middle of something', () => {
    expect(theirs.busy).toBe(false)
    const dialog = document.body.appendChild(document.createElement('dialog'))
    dialog.setAttribute('open', '')
    expect(theirs.busy).toBe(true)
    dialog.remove()
    studio.gesture = {}
    expect(theirs.busy).toBe(true)
    Object.assign(studio, { gesture: null, editing: {} })
    expect(theirs.busy).toBe(true)
  })
})
