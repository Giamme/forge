// The keys of a text that is picked in Design, as they are in Figma, and those that go from frame to frame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COMMANDS, press } from '../../../internal/extensions/builtin/design/view/commands.js'
import { studioOf } from './drawn-frame.js'

const HOME = [
  `<main id="main"><h1 id="name">Tea</h1><p id="lead">Slow <b id="word">tea</b>.</p><p id="loud" style="font-weight: 700">Now</p><p id="step" class="big">Big</p><a id="more" href="#">All of it</a><div id="box"><p id="deep">In it</p></div></main>`,
  '      .big { font-size: var(--text-lg); }\n',
]
const TOKENS = ':root { --text-sm: 14px; --text-md: 16px; --text-lg: 20px; --text-xl: 1.75rem; --text-far: clamp(2rem, 5vw, 4rem); }\n'
const SAID = {
  home: {
    styles: {
      name: { fontWeight: '700', fontSize: '30px' }, word: { fontWeight: '700' }, loud: { fontWeight: '700' }, step: { fontSize: '20px' }, more: { fontSize: '15px', textDecorationLine: 'underline' },
      box: { fontWeight: '600' }, deep: { fontWeight: '600' },
    },
  },
}

let on
const key = (name, keys = {}) => press(on.studio, Object.assign(new KeyboardEvent('keydown', { key: name, ctrlKey: true, ...keys })))
const tag = async (id) => (await new Promise((done) => setTimeout(done)), (await on.text()).match(new RegExp(`<\\w+ id="${id}"[^>]*>`))?.[0])
const big = async () => (await tag('step'), /\.big \{ (.*) \}/.exec(await on.text())?.[1]) // a class that only one element wears is its own
const steps = () => on.studio.board.steps.list.map((step) => step.title)

beforeEach(async () => {
  on = await studioOf({ home: HOME, bag: ['<p id="p">Bag</p>', ''], pay: ['<p id="q">Pay</p>', ''] }, structuredClone(SAID), { 'shop/tokens.css': TOKENS })
})
afterEach(() => document.body.replaceChildren())

describe('the keys of a text', () => {
  it('make it bold, and no more once all that are picked are', async () => {
    on.pick(['lead', 'loud'])
    expect(key('b')).toBe(true)
    expect([await tag('lead'), await tag('loud')]).toEqual(['<p id="lead" style="font-weight: 700">', '<p id="loud" style="font-weight: 700">'])
    on.pick(['loud'])
    key('b')
    expect(await tag('loud')).toBe('<p id="loud">')
    expect(steps()).toEqual(['Bold', 'Bold, no more'])
  })

  it('say that it is not, where its element or the box around it has it so', async () => {
    on.pick(['name', 'deep'])
    key('b')
    expect([await tag('name'), await tag('deep')]).toEqual(['<h1 id="name" style="font-weight: 400">', '<p id="deep" style="font-weight: 400">'])
    on.pick(['more'])
    key('u')
    expect(await tag('more')).toBe('<a id="more" href="#" style="text-decoration: none">')
  })

  it('have it in italics, underlined, struck out, and its lines on a side', async () => {
    on.pick(['lead'])
    key('i')
    key('X', { shiftKey: true })
    key('t', { altKey: true })
    expect(await tag('lead')).toBe('<p id="lead" style="font-style: italic; text-decoration: line-through; text-align: center">')
    on.pick(['name'])
    key('r', { altKey: true })
    expect(await tag('name')).toBe('<h1 id="name" style="text-align: right">')
  })

  it('have it larger and smaller by the sizes of the board, or by a pixel, which may come to one of them', async () => {
    on.pick(['step', 'lead', 'more', 'name'])
    key('>', { shiftKey: true })
    expect([await big(), await tag('lead'), await tag('more'), await tag('name')]).toEqual(['font-size: var(--text-xl);', '<p id="lead" style="font-size: var(--text-lg)">', '<a id="more" href="#" style="font-size: var(--text-md)">', '<h1 id="name" style="font-size: 31px">'])
    await on.studio.undo()
    on.pick(['step', 'more'])
    key('<', { shiftKey: true })
    expect([await big(), await tag('more')]).toEqual(['font-size: var(--text-md);', '<a id="more" href="#" style="font-size: var(--text-sm)">'])
  })

  it('leave a box alone that is picked with it', async () => {
    on.pick(['box', 'lead'])
    key('i')
    expect([await tag('box'), await tag('lead')]).toEqual(['<div id="box">', '<p id="lead" style="font-style: italic">'])
  })

  it('are the app’s where no text is picked and the app has them, and nobody’s else', async () => {
    on.pick(['box'])
    expect([key('b'), key('i'), key('u')]).toEqual([false, true, true])
    on.pick([null])
    expect([key('b'), key('>', { shiftKey: true })]).toEqual([false, true])
    expect(steps()).toEqual([])
  })
})

it('N goes to the next frame and Shift N to the one before, as large as it goes', () => {
  const fit = (on.studio.canvas.fit = vi.fn())
  const at = (name, keys) => (key(name, { ctrlKey: false, ...keys }), on.studio.frames.map(({ id }) => id).join())
  expect(at('n')).toBe('home')
  expect(at('n')).toBe('bag')
  expect(at('N', { shiftKey: true })).toBe('home')
  expect(at('N', { shiftKey: true })).toBe('pay')
  expect(at('n')).toBe('home')
  on.pick(['p'], 'bag')
  expect(at('n')).toBe('pay')
  expect(fit.mock.lastCall[0].map(({ id }) => id)).toEqual(['pay'])
})

it('no two commands have one key', () => {
  const keys = COMMANDS.flatMap((one) => [one.keys, one.also].filter(Boolean))
  expect(keys.filter((one, i) => keys.indexOf(one) !== i)).toEqual([])
})
