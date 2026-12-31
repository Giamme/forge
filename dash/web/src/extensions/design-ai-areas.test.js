// What an AI does with the pages and sections of a board, with versions that are kept under a name, with starting points, and with how
// a link goes to the next frame.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import manifest from '../../../internal/extensions/builtin/design/forge-extension.json'
import points from '../../../internal/extensions/builtin/design/starter/points/points.json'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { serveFiles } from './fake-bridge.js'

const page = (body) => `<!doctype html>\n<html>\n  <head>\n    <title>Page</title>\n    <link rel="stylesheet" href="../tokens.css" />\n    <link rel="stylesheet" href="../components.css" />\n  </head>\n  <body>\n${body}\n  </body>\n</html>\n`
const HOME = page('    <main><h1>Teas</h1><a class="go" href="cart.html">Bag</a></main>')
const CART = page('    <main><h1>Bag</h1></main>')
const at390 = (id, title, x) => ({ id, title, file: `frames/${id}.html`, x, y: 0, width: 390, height: 844 })
let at
let use
let text
const data = () => JSON.parse(text('board.json'))
const spot = (id) => data().frames.find((frame) => frame.id === id)
const isIn = (section, frame) => frame.x > section.x && frame.y > section.y && frame.x + frame.width < section.x + section.width && frame.y + frame.height < section.y + section.height
beforeAll(drawsInJsdom)
beforeEach(() => {
  at = deskOf({
    'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [at390('home', 'Home', 0), at390('cart', 'Bag', 510)] }),
    'shop/tokens.css': ':root {\n  --ink: #222;\n}\n', 'shop/components.css': '.key {\n  color: red;\n}\n',
    'shop/components/key.html': page('    <button class="key">Pay</button>'), 'shop/frames/home.html': HOME, 'shop/frames/cart.html': CART,
  })
  ;({ use, text } = at)
})
// byHand has the person do something with a tool, so that a step is theirs.
const byHand = async (work) => {
  const { by } = at.call
  at.call.by = 'You'
  await work()
  at.call.by = by
}

describe('sections and pages', () => {
  it('has ideas stand side by side in a section of their own, with what came before untouched', async () => {
    await use('add_frame', { section: 'Ideas for home', frames: ['Shelf', 'Questions', 'Again'].map((title) => ({ title, size: 'phone', html: `<h1>${title}</h1>` })) })
    const [section] = data().sections
    const ideas = ['shelf', 'questions', 'again'].map(spot)
    expect([section.title, new Set(ideas.map(({ y }) => y)).size]).toEqual(['Ideas for home', 1])
    expect(ideas.every((frame) => isIn(section, frame))).toBe(true)
    expect(['home', 'cart'].map(spot).some((frame) => frame.y + frame.height > section.y)).toBe(false)
    expect(ideas[0].x).toBe(spot('home').x)
    expect(await at.steps()).toHaveLength(1)
    // One more goes in with the others.
    await use('add_frame', { title: 'Search', size: 'phone', html: '<h1>Search</h1>', section: 'ideas for home' })
    expect(data().sections).toHaveLength(1)
    expect(isIn(data().sections[0], spot('search'))).toBe(true)
  })

  it('puts what was not taken into a last row that says so', async () => {
    await use('add_frame', { section: 'Ideas', frames: ['A', 'B'].map((title) => ({ title, size: 'phone', html: '<p>x</p>' })) })
    await use('arrange', { rows: [['home', 'a'], ['b']], sections: ['', 'Not taken'] })
    expect(data().sections.map(({ title }) => title)).toEqual(['Not taken'])
    expect(isIn(data().sections[0], spot('b'))).toBe(true)
  })

  it('makes, names and takes away pages, and a section goes without its frames', async () => {
    await use('add_frame', { title: 'Old', size: 'phone', html: '<p>old</p>', page: 'Archive', section: 'Last year' })
    expect(data().pages.map(({ title }) => title)).toEqual(['Page 1', 'Archive'])
    const said = await use('board', { do: 'set', pages: { 'Page 1': 'Shop', Archive: 'Before' }, sections: { 'Last year': null } })
    expect(said).toContain('Before')
    expect([data().pages.map(({ title }) => title), data().sections ?? [], !!spot('old')]).toEqual([['Shop', 'Before'], [], true])
    await use('board', { do: 'set', pages: { before: null } })
    expect([data().pages.length, !!spot('old'), !!spot('home')]).toEqual([1, false, true])
    await expect(use('board', { do: 'set', sections: { Nowhere: null } })).rejects.toThrow('Nowhere')
  })

  it('gathers the sheets of all states in one section', async () => {
    await use('matrix', { frame: 'component:key', put: true })
    const [section] = data().sections
    const sheet = data().frames.find(({ title }) => title === 'key, states')
    expect([data().sections.length, isIn(section, sheet)]).toEqual([1, true])
  })
})

describe('a version that is kept', () => {
  beforeEach(async () => {
    expect(await use('history', { do: 'keep', title: 'Before the brand' })).toContain('version:before-the-brand')
    await use('change', { frame: 'home', changes: [{ element: 'h1', text: 'Tea' }] })
    await use('change', { frame: 'cart', changes: [{ element: 'h1', text: 'Your bag' }] })
  })
  const VERSION = 'version:before-the-brand'

  it('is told, is held against the board, and gives one frame back and no other', async () => {
    expect(await use('history')).toContain(VERSION)
    const since = await use('history', { since: VERSION })
    expect(since).toContain('Tea')
    expect(since).toContain('Your bag')
    expect(await use('history', { since: VERSION, frame: 'cart' })).not.toContain('"Tea"')
    await use('history', { do: 'restore', step: VERSION, frames: ['home'] })
    expect([text('frames/home.html'), text('frames/cart.html').includes('Your bag')]).toEqual([HOME, true])
    await expect(use('history', { do: 'restore', step: 'version:nowhere', frames: ['home'] })).rejects.toThrow(VERSION)
  })

  it('comes back whole in a step of its own, and asks where that takes something of the person', async () => {
    await use('history', { do: 'to', step: VERSION })
    expect([text('frames/home.html'), text('frames/cart.html')]).toEqual([HOME, CART])
    expect((await at.steps()).at(-1)).toBe('Claude Code: Back to Before the brand')
    await byHand(() => use('change', { frame: 'home', changes: [{ element: 'h1', text: 'My teas' }] }))
    at.page.says = false
    expect(await use('history', { do: 'to', step: VERSION })).toContain('said no')
    expect(text('frames/home.html')).toContain('My teas')
    at.page.says = true
    await use('history', { do: 'to', step: VERSION })
    expect(text('frames/home.html')).toBe(HOME)
  })
})

describe('frames that are drawn already', () => {
  beforeEach(() => serveFiles())
  it('come to a board in its section, and to a new board, by the names that the tool lists', async () => {
    expect(manifest.tools.add_frame.input.properties.starts_with.enum).toEqual(points.map(({ id }) => id))
    const said = await use('add_frame', { starts_with: 'checkout', section: 'Pay' })
    const n = points.find(({ id }) => id === 'checkout').frames.length
    expect(data().frames).toHaveLength(2 + n)
    expect(data().frames.slice(2).every((frame) => isIn(data().sections[0], frame) && said.includes(frame.id))).toBe(true)
    expect(await at.steps()).toHaveLength(1)
    await expect(use('add_frame', { starts_with: 'checkout', html: '<p>x</p>', title: 'x' })).rejects.toThrow('html')
    await use('board', { do: 'new', title: 'Other', starts_with: 'settings' })
    expect(JSON.parse(at.project.text('other/board.json')).frames.length).toBeGreaterThan(0)
    await expect(use('board', { do: 'new', title: 'Third', starts_with: 'nothing' })).rejects.toThrow('nothing')
    expect(at.project.has('third/board.json')).toBe(false)
  })
})

it('says how a link goes to the next frame, and takes that away again', async () => {
  await use('change', { frame: 'home', changes: [{ element: '.go', goes: { way: 'slide-left', opens: 'sheet' } }] })
  expect(text('frames/home.html')).toContain('data-motion="slide-left"')
  expect(await use('read', { frame: 'home' })).toMatch(/leads to cart, .*sheet/)
  await use('change', { frame: 'home', changes: [{ element: '.go', goes: null }] })
  expect(text('frames/home.html')).toBe(HOME)
})
