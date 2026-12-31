// The tokens pane of Design: what it lists of a board's tokens and in what groups, the mode that a value is set in, where a token
// is used and what is said of it, and tokens brought in. And the text style of a text, in the right pane.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { groupsOf, Tokens } from '../../../internal/extensions/builtin/design/view/tokens.js'
import { bringTokens, giveTokens } from '../../../internal/extensions/builtin/design/view/bring.js'
import '../../../internal/extensions/kit/controls.js'
import { nothing } from '../../../internal/extensions/kit/html.js'
import { studioOf } from './drawn-frame.js'

const TOKENS = `:root {
  --accent: #2f5fd0; /* What can be pressed */
  --ink: #111111;
  --ink-old: #222222; /* @deprecated use --ink */
  --gap: 16px;
  --type-title: 650 28px/1.2 serif;
  --type-title-tracking: -0.01em;
}

:root[data-density="compact"] {
  --gap: 8px;
}
`
let on
let pane
let el
let right
const names = () => [...el.querySelectorAll('.token-row')].map((row) => row.dataset.token)
const row = (name) => el.querySelector(`[data-token="${name}"]`)
const sheet = () => on.project.text('shop/tokens.css')
const settled = async () => {
  await on.board.busy
  on.studio.now()
}
const choose = (control, value) => {
  control.value = value
  control.dispatchEvent(new CustomEvent('change', { detail: { value } }))
}
const press = (inside, words) => [...inside.querySelectorAll('button')].find((key) => (key.getAttribute('aria-label') ?? key.textContent).includes(words)).click()
// menu answers what a menu of the app offers, by its words.
const menu = () => Object.fromEntries(on.studio.bridge.menu.mock.lastCall[1].filter(Boolean).map((entry) => [entry.title, entry]))

beforeEach(async () => {
  vi.stubGlobal('CSS', { ...globalThis.CSS, supports: (_, value) => /^(#|rgb|hsl|color)/.test(value) })
  HTMLElement.prototype.showPopover = function () { this.dataset.opened = true }
  HTMLElement.prototype.hidePopover = function () { delete this.dataset.opened }
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.dispatchEvent(new Event('close')) }
  on = await studioOf({ home: ['<h1 id="name">Tea</h1><p id="lead" style="color: var(--accent)">Slow</p>', '      h1 { color: var(--accent); }\n'], cart: ['<p style="color: var(--ink-old)">Bag</p>', ''] }, {}, { 'shop/tokens.css': TOKENS })
  const { studio } = on
  studio.bridge.menu = vi.fn()
  document.body.append(Object.assign(document.createElement('fd-popover'), { id: 'token' }))
  el = document.body.appendChild(document.createElement('div'))
  right = document.body.appendChild(document.createElement('div'))
  pane = new Tokens(studio, el)
  const inspector = new Inspector(studio, right, { components: () => nothing, board: () => {} })
  studio.paint = () => (pane.draw(), inspector.draw())
  studio.now()
})
afterEach(() => {
  on.studio.close()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('the list', () => {
  it('has a row for each token, with how often it is used, and the parts of a text style in that one', () => {
    expect(names()).toEqual(['--accent', '--ink', '--ink-old', '--type-title', '--gap'])
    expect(names().map((name) => row(name).querySelector('.uses').textContent)).toEqual(['2', '0', '1', '0', '0'])
    expect(row('--accent').textContent).toContain('What can be pressed')
    expect(row('--ink-old').textContent).toContain('use ink')
  })
  it('finds a token by its name, its value and what it is for', () => {
    const find = (words) => {
      pane.find = words
      on.studio.now()
      return names()
    }
    expect([find('GAP'), find('28px'), find('pressed'), find('outdated'), find('nothing')]).toEqual([['--gap'], ['--type-title'], ['--accent'], ['--ink-old'], []])
  })
  it('stands in groups by the first part that names do not all share', () => {
    const list = (...all) => all.map((name) => ({ name }))
    expect(groupsOf(list('--a', '--b')).length).toBe(1)
    const many = list('--color-blue-1', '--color-blue-2', '--color-red-1', '--color-red-2', '--color-red-3', '--color-ink', '--color-a', '--color-b', '--color-c', '--color-d')
    expect(groupsOf(many).map(({ id, list: some }) => [id, some.length])).toEqual([[null, 5], ['blue', 2], ['red', 3]])
  })
})

describe('a mode', () => {
  it('is switched to for the whole canvas, and what is set then is of it', async () => {
    choose(el.querySelector('.mode-row fd-select'), 'compact')
    on.studio.now()
    expect(on.studio.look).toEqual({ scheme: 'light', modes: { density: 'compact' } })
    expect(row('--gap').querySelector('fd-number').value).toBe(8)
    expect([row('--gap').hasAttribute('data-own'), row('--accent').hasAttribute('data-soft')]).toEqual([true, true])
    choose(row('--gap').querySelector('fd-number'), 6)
    choose(row('--accent').querySelector('fd-color'), '#000000')
    await settled()
    expect(sheet()).toBe(TOKENS.replace('  --gap: 8px;\n', '  --gap: 6px;\n  --accent: #000000;\n'))
  })
  it('a token is let go of in it by its menu', async () => {
    on.studio.setLook('density', 'compact')
    on.studio.now()
    press(row('--gap'), 'More about --gap')
    menu()['As it is without compact'].run()
    await settled()
    expect(sheet()).toBe(TOKENS.replace('  --gap: 8px;\n', ''))
  })
  it('is what a frame shows, once its pane says so', async () => {
    on.studio.pick([{ frame: 'home' }, { frame: 'cart' }])
    on.studio.now()
    choose([...right.querySelectorAll('.mode-row fd-select')].at(-1), 'compact')
    await settled()
    expect(on.board.data.frames.map(({ modes }) => modes)).toEqual([{ density: 'compact' }, { density: 'compact' }])
  })
})

describe('all of a token', () => {
  const token = () => document.getElementById('token')
  it('says where it is used, and a press goes there', () => {
    press(row('--accent'), 'used 2 times')
    press(token(), 'home')
    expect(on.studio.picked).toEqual([{ frame: 'home', key: on.key('lead') }, { frame: 'home', key: on.key('name') }])
  })
  it('takes what it is for, and that it is outdated', async () => {
    press(row('--ink'), 'used 0 times')
    const words = token().querySelector('textarea')
    words.value = 'Text'
    words.dispatchEvent(new Event('change'))
    await settled()
    expect(sheet()).toContain('--ink: #111111; /* Text */')
  })
  it('gives way to another one in one step', async () => {
    press(row('--ink-old'), 'used 1 time')
    press(token(), 'Replace it everywhere') // the one that it says to use instead is chosen already
    await settled()
    expect(await on.text('cart')).toContain('color: var(--ink)')
    expect(token().textContent).toContain('Not used')
  })
  it('is a text style whose parts can be set', async () => {
    press(row('--type-title'), 'used 0 times')
    choose(token().querySelector('fd-number[tip="Size"]'), 32)
    await settled()
    expect(sheet()).toContain('--type-title: 650 32px/1.2 serif;')
  })
})

it('a token is moved by the keyboard among those of its kind', async () => {
  const name = row('--ink').querySelector('.what')
  name.focus()
  name.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }))
  await settled()
  expect(names().slice(0, 3)).toEqual(['--ink', '--accent', '--ink-old'])
  name.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
  expect(document.activeElement.closest('.token-row').dataset.token).toBe('--accent')
})

it('a text takes a text style, and lets go of it as it looks', async () => {
  on.pick(['lead'])
  on.studio.now()
  const select = () => right.querySelector('.text-style fd-select')
  choose(select(), '--type-title')
  await settled()
  expect(await on.text()).toContain('style="color: var(--accent); font: var(--type-title); letter-spacing: var(--type-title-tracking)"')
  expect(select().value).toBe('--type-title')
  press(right.querySelector('.text-style'), 'Let go of the style')
  await settled()
  expect(await on.text()).toContain('style="color: var(--accent); letter-spacing: -0.01em; font-size: 28px; font-weight: 650; line-height: 1.2; font-family: serif"')
})

describe('the forms', () => {
  const dialog = () => document.querySelector('dialog')
  const submit = async (value) => {
    const button = dialog().querySelector(`button[value="${value}"]`)
    dialog().querySelector('form').dispatchEvent(Object.assign(new Event('submit', { cancelable: true }), { submitter: button }))
    await vi.waitFor(() => expect(dialog()).toBeNull())
    await settled()
  }
  it('to bring tokens in take what is chosen, in one step', async () => {
    await bringTokens(on.studio)
    press(dialog(), 'Paste them instead')
    const words = dialog().querySelector('textarea')
    words.value = '--gap: 20px; --fresh: red; --more: 2px; --lost: var(--none)'
    words.dispatchEvent(new Event('input'))
    const rows = Object.fromEntries([...dialog().querySelectorAll('.coming')].map((one) => [one.querySelector('b').textContent, one.querySelector('input')]))
    expect(Object.entries(rows).map(([name, { checked }]) => [name, checked])).toEqual([['lost', false], ['gap', true], ['fresh', true], ['more', true]])
    rows.more.click()
    const steps = on.board.steps.list.length
    await submit('take')
    expect(sheet()).toContain('--gap: 20px;')
    expect(sheet()).toContain('--fresh: red;')
    expect(sheet()).not.toMatch(/--more|--lost/)
    expect(on.board.steps.list.length).toBe(steps + 1)
  })
  it('to give them copy what shows, and save several as one file', async () => {
    on.studio.canvas.oncopy = vi.fn()
    on.studio.bridge.ui.save = vi.fn()
    giveTokens(on.studio)
    await submit('copy').catch(() => {}) // it stays open, for more to be copied
    expect(on.studio.canvas.oncopy).toHaveBeenCalledWith(TOKENS)
    const figma = [...dialog().querySelectorAll('input')].find(({ value }) => value === 'figma')
    figma.checked = true
    figma.dispatchEvent(new Event('change'))
    await submit('save')
    const [[{ name, data }]] = on.studio.bridge.ui.save.mock.calls
    expect(name).toBe('shop-tokens.zip')
    expect([...new Uint8Array(data).slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4])
  })
})
