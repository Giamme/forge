// The classes of what is picked, in Design's right pane, on a page that is dressed by utility classes as Tailwind writes them:
// taken away, done without for a look, swapped for one of the same kind; and a style that the pane changes, said by a class.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeComponent } from '../../../internal/extensions/builtin/design/doc/making.js'
import { alikes, catalogue } from '../../../internal/extensions/builtin/design/doc/utility.js'
import { makeVariant } from '../../../internal/extensions/builtin/design/doc/variants.js'
import { checkFrame } from '../../../internal/extensions/builtin/design/view/check.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { nothing } from '../../../internal/extensions/kit/html.js'
import { studioOf } from './drawn-frame.js'

const SHEET = `/* what a compiler wrote */
@layer theme, base, utilities;
@layer theme { :root { --spacing: 4px } }
@layer base { * { margin: 0; padding: 0 } }
@layer utilities {
  .flex { display: flex }
  .grid { display: grid }
  .p-0 { padding: calc(var(--spacing) * 0) }
  .p-2 { padding: 8px }
  .p-4 { padding: 16px }
  .p-6 { padding: 24px }
  .p-1\\.5 { padding: 6px }
  .px-4 { padding-inline: 16px }
  .py-4 { padding-block: 16px }
  .text-base { font-size: 16px; line-height: 24px }
  .text-xl { font-size: 20px; line-height: 28px }
  .text-tiny { font-size: 9px }
  .bg-red-600 { background-color: red }
  .bg-blue-600 { background-color: blue }
  .hover\\:bg-red-600 { &:hover { @media (hover: hover) { background-color: red } } }
  .hover\\:bg-blue-600 { &:hover { @media (hover: hover) { background-color: blue } } }
  .md\\:p-2 { @media (width >= 48rem) { padding: 8px } }
  .md\\:p-6 { @media (width >= 48rem) { padding: 24px } }
  .w-1\\/2 { width: 50% }
  .group-hover\\:flex { &:is(:where(.group):hover *) { display: flex } }
  @media (hover: hover) { :is(:where(.peer):hover ~ .peer-hover\\:grid) { display: grid } }
}
`
const BOARD = {
  'shop/app.css': SHEET,
  'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [['home', 1280], ['home-phone', 390]].map(([id, width], i) => ({ id, title: id, file: 'frames/home.html', x: i * 2000, y: 0, width, height: 800 })) }),
}
const PAGE = '<div id="a" class="card flex p-6 bg-red-600 hover:bg-red-600">A</div>\n    <div id="b" class="flex p-2 text-base">B</div>\n    <p id="c" class="card">C</p>'

let on
let el
async function open(body = PAGE, css = '      @import "../app.css";\n      .card { color: gray; }\n', drawn = {}) {
  vi.stubGlobal('CSS', { supports: (name) => name !== 'color' }) // jsdom paints no colour to read it from
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  on = await studioOf({ home: [body, css] }, { home: drawn }, BOARD)
  el = document.body.appendChild(document.createElement('div'))
  const inspector = new Inspector(on.studio, el, { components: () => nothing, board: () => '' })
  on.studio.paint = () => inspector.draw()
}
beforeEach(() => open())
afterEach(() => {
  on.studio.close()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const pick = (ids, frame) => {
  on.pick([ids].flat(), frame)
  on.studio.now()
}
const settle = async () => {
  await on.board.busy
  on.studio.now()
}
const classes = async (id) => new RegExp(`id="${id}"(?: class="([^"]*)")?`).exec(await on.text())[1] ?? ''
const tag = async (id) => new RegExp(`<[^>]*id="${id}"[^>]*>`).exec(await on.text())[0]
const $ = (selector) => el.querySelector(selector)
const chips = () => [...el.querySelectorAll('.class-chip .word')].map((one) => one.textContent)
const chip = (name) => [...el.querySelectorAll('.class-chip')].find((one) => one.querySelector('.word').textContent === name)
const list = () => [...el.querySelectorAll('[role=option]')].map((one) => [one.querySelector('span').textContent, one.querySelector('small').textContent])
const field = () => $('.classes input')
const type = (words) => {
  field().value = words
  field().dispatchEvent(new Event('input'))
  on.studio.now()
}
const press = async (key) => {
  field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await settle()
}
const look = (id) => on.studio.canvas.viewOf('home').el(on.key(id)).className

describe('the classes of a thing', () => {
  it('are listed, each to be taken away', async () => {
    pick('a')
    expect(chips()).toEqual(['card', 'flex', 'p-6', 'bg-red-600', 'hover:bg-red-600'])
    chip('hover:bg-red-600').querySelector('.gone').click()
    await settle()
    expect(await classes('a')).toBe('card flex p-6 bg-red-600')
    expect(on.board.steps.list).toHaveLength(1)
  })

  it('of several are all of theirs, and one goes from each that has it', async () => {
    pick(['a', 'b'])
    expect(chips()).toEqual(['card', 'flex', 'p-6', 'bg-red-600', 'hover:bg-red-600', 'p-2', 'text-base'])
    expect([chip('flex'), chip('p-6')].map((one) => one.hasAttribute('data-some'))).toEqual([false, true])
    chip('flex').querySelector('.gone').click()
    await settle()
    expect([await classes('a'), await classes('b')]).toEqual(['card p-6 bg-red-600 hover:bg-red-600', 'p-2 text-base'])
  })

  it('may be done without for a look, which writes nothing and ends when something else is picked', async () => {
    const view = on.studio.canvas.viewOf('home')
    on.studio.canvas.viewOf = () => view
    pick('a')
    chip('p-6').querySelector('.look').click()
    on.studio.now()
    expect(chip('p-6').hasAttribute('data-off')).toBe(true)
    expect(view.el(on.key('a')).className).toBe('card flex bg-red-600 hover:bg-red-600')
    expect(await classes('a')).toContain('p-6')
    expect(on.board.steps.list).toEqual([])
    pick('b')
    expect(view.el(on.key('a')).className).toBe('card flex p-6 bg-red-600 hover:bg-red-600')
  })

  it('offer another one of the same kind: the arrows show it, Escape goes back and Enter takes it', async () => {
    pick('a')
    chip('p-6').querySelector('.word').click()
    expect(list().map(([name]) => name)).toEqual(['p-0', 'p-1.5', 'p-2', 'p-4', 'p-6'])
    expect(list()[2]).toEqual(['p-2', 'padding: 8px'])
    await press('ArrowUp')
    expect(look('a')).toBe('card flex p-4 bg-red-600 hover:bg-red-600')
    expect(await classes('a')).toContain('p-6')
    await press('Escape')
    expect([look('a'), list()]).toEqual(['card flex p-6 bg-red-600 hover:bg-red-600', []])
    chip('p-6').querySelector('.word').click()
    await press('ArrowUp')
    await press('ArrowUp')
    await press('Enter')
    expect(await classes('a')).toBe('card flex p-2 bg-red-600 hover:bg-red-600')
    expect(on.board.steps.list).toHaveLength(1)
  })

  it('come from a field that finds them by their name and by what they say', async () => {
    pick('c')
    type('w-')
    expect(list()).toEqual([['w-1/2', 'width: 50%']])
    type('display')
    expect(list().map(([name]) => name)).toEqual(['flex', 'grid', 'group-hover:flex', 'peer-hover:grid'])
    await press('ArrowDown')
    await press('Enter')
    type('nothing-has-it')
    expect(list()).toEqual([])
    await press('Enter')
    expect(await classes('c')).toBe('card flex nothing-has-it')
  })
})

describe('the kinds of classes', () => {
  it('go by what they say and when, those of one name first', () => {
    const view = on.studio.canvas.viewOf('home')
    expect(alikes(view, 'md:p-6')).toEqual(['md:p-2', 'md:p-6'])
    expect(alikes(view, 'hover:bg-red-600')).toEqual(['hover:bg-red-600', 'hover:bg-blue-600'])
    expect(alikes(view, 'px-4')).toEqual(['px-4'])
    expect(catalogue(view).get('card').isUtility).toBe(false)
    expect(catalogue(view).get('w-1/2').isUtility).toBe(true)
  })
})

describe('a style that the pane changes', () => {
  const style = async (id, values, frame = 'home') => {
    pick(id, frame)
    on.studio.style('Style', values)
    await settle()
  }
  const all = (to) => Object.fromEntries(['top', 'right', 'bottom', 'left'].map((side) => [`padding-${side}`, to]))

  it('is said by the class that says just that, in the place of the one that did', async () => {
    await style('a', all('16px'))
    expect(await tag('a')).toBe('<div id="a" class="card flex p-4 bg-red-600 hover:bg-red-600">')
    await style('a', { 'background-color': 'blue' })
    expect(await tag('a')).toBe('<div id="a" class="card flex p-4 bg-blue-600 hover:bg-red-600">')
    await style('b', { 'font-size': '20px' })
    expect(await tag('b')).toBe('<div id="b" class="flex p-2 text-xl">')
  })

  it('stands on the thing where no class says it, and a word there gives way to one that does', async () => {
    await style('a', all('17px'))
    expect(await tag('a')).toBe('<div id="a" class="card flex p-6 bg-red-600 hover:bg-red-600" style="padding: 17px">')
    await style('a', all('16px'))
    expect(await tag('a')).toBe('<div id="a" class="card flex p-4 bg-red-600 hover:bg-red-600">')
  })

  it('of two sides leaves the others, until nothing is left of what was there', async () => {
    await style('a', { 'padding-left': '16px', 'padding-right': '16px' })
    expect(await classes('a')).toBe('card flex p-6 bg-red-600 hover:bg-red-600 px-4')
    await style('a', { 'padding-top': '16px', 'padding-bottom': '16px' })
    expect(await classes('a')).toBe('card flex bg-red-600 hover:bg-red-600 px-4 py-4')
  })

  it('is as it always was on a thing without such classes, and never a change of the class for all', async () => {
    await style('c', all('16px'))
    expect(await tag('c')).toBe('<p id="c" class="card" style="padding: 16px">')
    expect(on.project.text('shop/app.css')).toBe(SHEET)
  })

  it('on the phone changes no class that the wide page goes by', async () => {
    await style('a', all('16px'), 'home-phone')
    expect(await classes('a')).toMatch(/^card flex p-6 /)
    expect(await on.text()).toMatch(/@media \(width < 48rem\) \{\s+\.a-?\S* \{\s+padding: 16px;/)
    await open('<div id="a" class="flex p-6 md:p-6">A</div>')
    await style('a', all('16px'), 'home-phone')
    expect(await tag('a')).toBe('<div id="a" class="flex p-4 md:p-6">')
    await style('a', all('8px'))
    expect(await tag('a')).toBe('<div id="a" class="flex p-4 md:p-2">')
  })

  it('in a state is said by the class for that state', async () => {
    const view = on.studio.canvas.viewOf('home')
    on.studio.canvas.viewOf = () => view
    pick('a')
    on.studio.setState('hover')
    on.studio.style('Style', { 'background-color': 'blue' })
    await settle()
    expect(await classes('a')).toBe('card flex p-6 bg-red-600 hover:bg-blue-600')
  })
})

it('a mend of the check changes no class that others may wear', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) })
  await open('<p id="a" class="text-tiny">A</p>', undefined, { styles: { a: { fontSize: '9px' } } })
  const { board, studio } = on
  const view = studio.canvas.viewOf('home')
  const [small] = checkFrame(board, board.frame('home'), view, ['words'])
  studio.act('Mend', (draft) => small.mend.work(draft, small.keys))
  await settle()
  expect(on.project.text('shop/app.css')).toBe(SHEET)
  expect(await tag('a')).toMatch(/style="font-size: /)
  vi.restoreAllMocks()
})

describe('a component dressed by such classes', () => {
  it('goes by a class of its own, and by none that others wear as well', async () => {
    await open('<div id="a" class="group peer flex p-6"><b class="group-hover:flex">A</b></div>\n    <div id="b" class="group peer p-2">B</div>')
    const view = on.studio.canvas.viewOf('home')
    on.studio.act('Make', (draft) => makeComponent(draft, view, on.key('a'), 'Tile'))
    on.studio.act('Add a variant', (draft) => makeVariant(draft, 'tile', { attributes: { 'data-kind': 'quiet' }, words: [] }))
    await settle()
    expect(on.project.text('shop/components/tile.html')).toContain('class="group peer flex p-6 tile"')
    expect(await tag('a')).toContain('class="group peer flex p-6 tile"')
    expect(on.project.text('shop/components.css')).toContain('.tile[data-kind="quiet"]')
    expect(on.project.text('shop/app.css')).toBe(SHEET)
  })
})

describe('a part that CSS draws with a thing', () => {
  const where = () => $('fd-select[label="In which state, or which part of it"]')
  const choose = (value) => {
    where().dispatchEvent(new CustomEvent('change', { detail: { value } }))
    on.studio.now()
  }
  const says = async (words) => {
    const input = $('input[aria-label="What it shows"]')
    input.value = words
    input.dispatchEvent(new Event('change'))
    await settle()
  }

  it('is picked beside the states, says something, is dressed, and goes', async () => {
    await open('<p id="a" class="note">A</p>\n    <p class="note">B</p>', '')
    pick('a')
    choose('::before|')
    await says('New')
    expect(await on.text()).toMatch(/\.note-2::before \{\s+content: "New";\s+\}/)
    on.studio.style('Style', { color: 'red' })
    await settle()
    choose('::before|hover')
    on.studio.style('Style', { color: 'blue' })
    await settle()
    expect((await on.text()).replace(/\s+/g, ' ')).toContain('.note-2::before { content: "New"; color: red; } .note-2:hover::before { color: blue; }')
    // The element itself is as it was.
    choose('|')
    expect(await tag('a')).toBe('<p id="a" class="note note-2">')
    expect($('input[aria-label="What it shows"]')).toBeNull()
  })
})

it('a change of a rule that a stronger one hides on what is picked is not made in silence', async () => {
  await open('<p id="a" class="card x">A</p>', '      .card { font-size: 12px; }\n      p.x { font-size: 14px; }\n')
  const toast = vi.fn(async () => {})
  on.studio.bridge.ui.toast = toast
  pick('a')
  on.studio.target = { selector: '.card', path: null }
  on.studio.now()
  on.studio.style('Style', { 'font-size': '20px' })
  await settle()
  expect(await on.text()).toContain('.card { font-size: 20px; }')
  expect(toast).toHaveBeenCalledTimes(1)
  expect(toast.mock.calls[0][0].title).toContain('p.x')
  on.studio.target = { selector: 'p.x', path: null }
  on.studio.style('Style', { 'font-size': '21px' })
  await settle()
  expect(toast).toHaveBeenCalledTimes(1)
})

describe('a page without such classes', () => {
  it('goes on having rules that are one thing’s own, however few words they have', async () => {
    const small = Array.from({ length: 14 }, (_, i) => `      .box-${i + 2} { padding: ${i}px }\n`).join('')
    await open('<div id="a" class="box-3">A</div>', small)
    pick('a')
    on.studio.style('Style', { 'padding-top': '4px', 'padding-right': '4px', 'padding-bottom': '4px', 'padding-left': '4px' })
    await settle()
    expect(await tag('a')).toBe('<div id="a" class="box-3">')
    expect(await on.text()).toContain('.box-3 { padding: 4px }')
  })
})
