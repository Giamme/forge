// The pages of a board and the sections on them, as board.json has them.
import { beforeEach, describe, expect, it } from 'vitest'
import { addFrame, copyFrame, setHeight, spotFor } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { addPage, addSection, dropPage, dropSection, framesIn, moveSection, on, orderPages, pageOf, pagesOf, renamePage, roomAround, sectionOf, sectionsOf, setSection, toPage } from '../../../internal/extensions/builtin/design/doc/leaves.js'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { boardOf } from './drawn-frame.js'

let board
let project
const said = () => JSON.parse(project.text('shop/board.json'))
const does = (work, title = 'x') => board.change(title, 'You', work)
const ids = (page) => on(board, board.frames, page).map(({ id }) => id)

// Three frames of 400 × 800 side by side, 100 apart.
beforeEach(async () => {
  const page = ['<p>Tea</p>', '']
  ;({ board, project } = await boardOf({ home: page, cart: page, pay: page }))
})

describe('the pages of a board', () => {
  it('are one that nobody names, until there is a second: what is there stays on the first', async () => {
    expect(pagesOf(board)).toEqual([])
    expect(pageOf(board, board.frame('home'))).toBeNull()
    expect(ids(null)).toEqual(['home', 'cart', 'pay'])
    await does((draft) => addPage(draft, 'Ideas'))
    expect(said().pages).toEqual([{ id: 'page-1', title: 'Page 1' }, { id: 'ideas', title: 'Ideas' }])
    expect(said().frames.some((frame) => 'page' in frame)).toBe(false)
    expect(ids('page-1')).toEqual(['home', 'cart', 'pay'])
    expect(ids('ideas')).toEqual([])
  })
  it('each have room of their own: what is new comes where somebody is, at a place that is free there', async () => {
    await does((draft) => addPage(draft, 'Ideas'))
    board.onto = 'ideas'
    await does((draft) => {
      expect(spotFor(draft, { width: 100, height: 100 })).toEqual({ x: 0, y: 0 })
      addFrame(draft, { title: 'Take', width: 400, height: 800 })
      copyFrame(draft, 'home')
      copyFrame(draft, 'take')
    })
    expect(ids('ideas')).toEqual(['take', 'take-copy'])
    expect(ids('page-1')).toEqual(['home', 'home-copy', 'cart', 'pay'])
    expect(board.frame('take-copy')).toMatchObject({ x: 520, y: 0 })
  })
  it('do not make room for each other', async () => {
    await does((draft) => toPage(draft, addPage(draft, 'Ideas'), { frames: ['pay'] }))
    await does((draft) => {
      draft.set('cart', { x: 0, y: 1000 })
      draft.set('pay', { x: 0, y: 1000 })
      setHeight(draft, 'home', 1200)
    })
    expect(board.frame('cart').y).toBe(1400)
    expect(board.frame('pay').y).toBe(1000)
  })
  it('take what is moved there beside what they have', async () => {
    await does((draft) => {
      const ideas = addPage(draft, 'Ideas')
      toPage(draft, ideas, { frames: ['home'] })
      toPage(draft, ideas, { frames: ['cart', 'pay'] })
    })
    expect(ids('ideas')).toEqual(['home', 'cart', 'pay'])
    expect(board.frames.map(({ x }) => x)).toEqual([0, 500, 1000]) // nothing was in their way
    await does((draft) => {
      draft.set('cart', { x: 0 })
      toPage(draft, 'page-1', { frames: ['cart'] })
      draft.set('home', { x: 0 })
      toPage(draft, 'page-1', { frames: ['home'] })
    })
    expect(said().frames.map(({ page }) => page)).toEqual([undefined, undefined, 'ideas'])
    expect(board.frame('home').x).toBeGreaterThanOrEqual(400)
  })
  it('are named, put in another order and taken away with what is on them, and no frame changes its page by it', async () => {
    await does((draft) => {
      toPage(draft, addPage(draft, 'Ideas'), { frames: ['pay'] })
      renamePage(draft, 'page-1', ' Shop ')
      orderPages(draft, ['ideas', 'page-1'])
    })
    expect(pagesOf(board)).toEqual([{ id: 'ideas', title: 'Ideas' }, { id: 'page-1', title: 'Shop' }])
    expect([ids('ideas'), ids('page-1')]).toEqual([['pay'], ['home', 'cart']])
    await does((draft) => dropPage(draft, 'page-1'))
    expect(board.frames.map(({ id }) => id)).toEqual(['pay'])
    expect(project.has('shop/frames/home.html')).toBe(false)
    await expect(does((draft) => dropPage(draft, 'ideas'))).rejects.toThrow('one page at least')
    await board.undo()
    expect(ids('page-1')).toEqual(['home', 'cart'])
  })
})

describe('a section', () => {
  const round = async (...names) => {
    let id
    await does((draft) => (id = addSection(draft, { title: 'The way to pay', ...roomAround(names.map((name) => board.frame(name))) })))
    return id
  }
  it('has the frames in it whose middle is, and goes with them', async () => {
    const id = await round('home', 'cart')
    expect(id).toBe('the-way-to-pay')
    const [section] = sectionsOf(board)
    expect(framesIn(board, section).map((one) => one.id)).toEqual(['home', 'cart'])
    expect(sectionOf(board, board.frame('pay'))).toBeNull()
    await does((draft) => moveSection(draft, id, { x: 0, y: 2000 }))
    expect(board.frames.map(({ y }) => y)).toEqual([2000, 2000, 0])
    expect(sectionsOf(board)[0].y).toBe(section.y + 2000)
    await does((draft) => setSection(draft, id, { width: 500.4 }))
    expect(framesIn(board, sectionsOf(board)[0]).map((one) => one.id)).toEqual(['home'])
    expect(sectionsOf(board)[0].width).toBe(500)
  })
  it('of several is the smallest one round a frame, and the outer one takes the inner along', async () => {
    const inner = await round('cart')
    const outer = await round('home', 'cart', 'pay')
    expect(sectionOf(board, board.frame('cart')).id).toBe(inner)
    expect(sectionOf(board, board.frame('home')).id).toBe(outer)
    await does((draft) => moveSection(draft, outer, { x: 10, y: 0 }))
    expect(sectionsOf(board).map(({ x }) => x)).toEqual([430, -70])
    await does((draft) => toPage(draft, addPage(draft, 'Later'), { sections: [outer] }))
    expect(sectionsOf(board).every(({ page }) => page === 'later')).toBe(true)
    expect(ids('later')).toEqual(['home', 'cart', 'pay'])
  })
  it('goes by itself, or with what is in it', async () => {
    const id = await round('home', 'cart')
    await does((draft) => dropSection(draft, id))
    expect(sectionsOf(board)).toEqual([])
    expect(board.frames).toHaveLength(3)
    await board.undo()
    await does((draft) => dropSection(draft, id, { inside: true }))
    expect(board.frames.map((one) => one.id)).toEqual(['pay'])
    expect('sections' in said()).toBe(false)
  })
})

describe('an AI', () => {
  it('puts frames on pages, in rows with a section round each, and hears where they are', async () => {
    drawsInJsdom()
    const { use, text } = deskOf({ 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [] }), 'shop/tokens.css': '' })
    const add = (title, more = {}) => use('add_frame', { title, html: '<p>Tea</p>', size: 'phone', height: 844, ...more })
    await add('Home')
    await add('Bag')
    await add('Pay')
    await add('Take', { page: 'Ideas' })
    await add('Other take', { beside: 'take' })
    const at = () => Object.fromEntries(JSON.parse(text('board.json')).frames.map((one) => [one.id, [one.page ?? null, one.x, one.y]]))
    expect(at()).toMatchObject({ home: [null, 0, 0], take: ['ideas', 0, 0], 'other-take': ['ideas', 510, 0] })
    await use('arrange', { rows: [['home'], ['pay', 'bag']], sections: ['The shop', 'Paying'] })
    expect(await use('read')).toMatch(/"Paying" on "Page 1".*: bag, pay|"Paying" on "Page 1".*: pay, bag/)
    expect(at()['other-take']).toEqual(['ideas', 510, 0])
    await use('arrange', { rows: [['bag', 'pay', 'home']] })
    const [shop, paying] = JSON.parse(text('board.json')).sections
    expect([shop.x, paying.x, paying.width]).toEqual([940, -80, 1060]) // each went with its frames
    await use('set_frame', { frame: 'bag', page: 'ideas' })
    expect(at().bag[0]).toBe('ideas')
    await expect(use('arrange', { rows: [['home', 'bag']] })).rejects.toThrow('on another page')
    await expect(use('look', { page: 'Nowhere' })).rejects.toThrow('"Page 1", "Ideas"')
  })
})
