// The tokens of the project's design system, on the boards that use it: read before the board's own, changed where they stand,
// and called otherwise on every board; and what is said of a board's own as they go there.
import { beforeEach, describe, expect, it } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/design/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/design/ai/tools.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { compare, readTokens, takeIn } from '../../../internal/extensions/builtin/design/doc/bringing.js'
import { setMode, shownIn, wearing } from '../../../internal/extensions/builtin/design/doc/modes.js'
import { followed, replaceOnOthers } from '../../../internal/extensions/builtin/design/doc/spread.js'
import { dropMode, newMode, renameMode } from '../../../internal/extensions/builtin/design/doc/switching.js'
import { makeSystem, toSystem, useSystem } from '../../../internal/extensions/builtin/design/doc/system.js'
import { dropOwn, dropToken, rawColors, renameToken, setToken, tokensOf, usesOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { placesOf } from '../../../internal/extensions/builtin/design/doc/uses.js'
import { drawsInJsdom } from './design-desk.js'
import { fakeBridge } from './fake-bridge.js'

const SHARED = '../../system/tokens.css'
const SYSTEM = `:root {
  --accent: #2f5fd0; /* What can be pressed */
  --gap: 8px;
  --type-title: 650 28px/1.2 serif;
}

.dark {
  --accent: #88aaff;
}

:root[data-density="compact"] {
  --gap: 4px;
}
`
const page = (isShared, css, body) => `<!doctype html>\n<html>\n  <head>\n${[...(isShared ? ['../../../system/tokens.css', '../../../system/components.css'] : []), '../tokens.css', '../components.css'].map((href) => `    <link rel="stylesheet" href="${href}" />\n`).join('')}    <style>${css}</style>\n  </head>\n  <body>${body}</body>\n</html>\n`
const json = (more = {}) => JSON.stringify({ forge_design_board: 1, name: 'A', tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 400, height: 800, ...more.frame }], ...more.board }, null, 2)
const boardFiles = (name, { css = '', body = '<p>Tea</p>', tokens = ':root {\n}\n', isShared = true, frame, more = {} } = {}) => ({
  [`design/boards/${name}/board.json`]: json({ frame, board: isShared ? { system: true } : {} }),
  [`design/boards/${name}/tokens.css`]: tokens,
  [`design/boards/${name}/components.css`]: '',
  [`design/boards/${name}/frames/home.html`]: page(isShared, css, body),
  ...Object.fromEntries(Object.entries(more).map(([path, text]) => [`design/boards/${name}/${path}`, text])),
})
const systemFiles = (tokens = SYSTEM) => ({
  'design/system/board.json': JSON.stringify({ forge_design_board: 1, kind: 'system', name: 'Harbour', tokens: 'tokens.css', frames: [] }),
  'design/system/tokens.css': tokens,
  'design/system/components.css': '.chip { color: #ff0000 }\n',
})
let project
const files = (all) => (project = fakeBridge(all, { rooted: true }))
const open = (name) => Board.open(project.bridge, name)
const say = (path) => project.text(`design/${path}`)
const change = async (board, work) => {
  await board.change('A change', 'person', work)
  await board.spread
}
const token = (board, name) => tokensOf(board).list.find((one) => one.name === name)

describe('on a board that uses the design system', () => {
  beforeEach(() => files({ ...systemFiles(), ...boardFiles('shop', { css: 'p { color: var(--accent); gap: var(--gap); border-color: #2f5fd0 }', tokens: ':root {\n  --gap: 6px;\n}\n' }) }))

  it('its tokens come first, and the board’s own win', async () => {
    const shop = await open('shop')
    expect(tokensOf(shop)).toMatchObject({ path: 'tokens.css', dark: '.dark' })
    expect(token(shop, '--accent')).toMatchObject({ value: '#2f5fd0', dark: '#88aaff', system: true, sheet: SHARED, over: null, about: 'What can be pressed' })
    expect(token(shop, '--gap')).toMatchObject({ value: '6px', system: false, sheet: 'tokens.css', over: { sheet: SHARED, value: '8px' }, modes: { 'density=compact': '4px' } })
    expect(usesOf(shop).get('--accent')).toBe(1)
    expect(placesOf(shop, '--accent').frames.map(({ id }) => id)).toEqual(['home'])
  })
  it('a colour of the system is one with a name, and its sheet is no place where one is written out', async () => {
    const shop = await open('shop')
    expect(rawColors(shop)).toEqual([{ color: '#2f5fd0', n: 1, token: '--accent' }, { color: '#ff0000', n: 1, token: null }])
  })
  it('one is changed where it stands, or said anew for this board alone, and let go of again', async () => {
    const shop = await open('shop')
    await change(shop, (draft) => setToken(draft, null, '--accent', '#111111'))
    expect(say('system/tokens.css')).toBe(SYSTEM.replace('#2f5fd0', '#111111'))
    await change(shop, (draft) => setToken(draft, null, '--accent', '#222222', 'base', { own: true }))
    await change(shop, (draft) => setToken(draft, null, '--accent', '#333333', 'dark', { own: true }))
    expect(say('boards/shop/tokens.css')).toBe(':root {\n  --gap: 6px;\n  --accent: #222222;\n}\n\n:root.dark {\n  --accent: #333333;\n}\n')
    await change(shop, (draft) => dropOwn(draft, '--accent'))
    expect(token(shop, '--accent')).toMatchObject({ value: '#111111', dark: '#88aaff', system: true })
  })
  it('an AI sets it for every board, or with own for this one', async () => {
    drawsInJsdom()
    const tools = toolsOf(new Desk(document.body), { bridge: { on() {} }, picture: async () => null, shown: async () => false })
    const call = { ...project.bridge, by: 'Claude Code', project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, bus: { send: async () => {} }, ui: { open: async () => {} } }
    const use = (input) => tools.set_tokens({ board: 'shop', ...input }, call)
    expect(await use({ set: { accent: '#111111' } })).toContain('of the design system')
    expect(say('system/tokens.css')).toContain('--accent: #111111')
    await use({ set: { accent: { value: '#222222', dark: '#333333' } }, own: true })
    expect(say('system/tokens.css')).toContain('--accent: #111111')
    expect(token(await open('shop'), '--accent')).toMatchObject({ value: '#222222', dark: '#333333', system: false })
  })
  it('to delete the board’s own word for one gives the system’s back', async () => {
    const shop = await open('shop')
    await change(shop, (draft) => dropToken(draft, null, '--gap'))
    expect(token(shop, '--gap')).toMatchObject({ value: '8px', system: true })
    expect(say('system/tokens.css')).toBe(SYSTEM)
    expect(say('boards/shop/frames/home.html')).toContain('gap: var(--gap)')
  })
  it('its modes are the board’s, for a frame and for Play', async () => {
    const shop = await open('shop')
    expect(tokensOf(shop).groups).toEqual([{ id: 'density', names: [{ name: 'compact', worn: ['[data-density="compact"]'], changes: 1 }] }])
    await change(shop, (draft) => setMode(draft, ['home'], 'density', 'compact'))
    expect(wearing(tokensOf(shop), shownIn(shop.frame('home'), { scheme: 'dark' }))).toEqual(expect.arrayContaining([{ name: 'data-density', value: 'compact' }, { name: 'class', value: 'dark' }]))
  })
  it('what somebody brings goes on the board, or into the system', async () => {
    const shop = await open('shop')
    const { tokens } = readTokens([{ text: '--accent: #000000; --fresh: 1px' }])
    await change(shop, (draft) => takeIn(draft, compare(tokensOf(shop), tokens)))
    expect([say('system/tokens.css').includes('--accent: #000000'), say('boards/shop/tokens.css').includes('--fresh: 1px')]).toEqual([true, true])
  })
})

describe('what the system calls otherwise, the other boards do too', () => {
  const css = 'p { color: var(--accent); font: var(--type-title) }'
  beforeEach(() => files({ ...systemFiles(), ...boardFiles('shop', { css }), ...boardFiles('cart', { css }), ...boardFiles('own', { css, tokens: ':root {\n  --accent: red;\n}\n' }), ...boardFiles('else', { css, tokens: ':root {\n  --brand: green;\n}\n' }), ...boardFiles('alone', { css, isShared: false, tokens: ':root {\n  --accent: blue;\n}\n' }) }))

  it('a token, until it is taken back', async () => {
    const shop = await open('shop')
    const alone = say('boards/alone/frames/home.html')
    await change(shop, (draft) => renameToken(draft, null, '--accent', '--brand'))
    expect(say('boards/cart/frames/home.html')).toContain('color: var(--brand)')
    // Its own value for it goes along, and where the name is taken by another one the look stays.
    expect(say('boards/own/tokens.css')).toBe(':root {\n  --brand: red;\n}\n')
    expect(say('boards/else/frames/home.html')).toContain('color: #2f5fd0')
    expect(say('boards/alone/frames/home.html')).toBe(alone)
    await shop.undo()
    await shop.spread
    expect(say('boards/cart/frames/home.html')).toContain('color: var(--accent)')
    expect(say('boards/own/tokens.css')).toBe(':root {\n  --accent: red;\n}\n')
  })
  it('one that goes leaves what it was', async () => {
    const shop = await open('shop')
    await change(shop, (draft) => dropToken(draft, null, '--type-title'))
    for (const name of ['shop', 'cart']) expect(say(`boards/${name}/frames/home.html`)).toContain('font: 650 28px/1.2 serif')
  })
  it('one in the place of another, as a step on each board', async () => {
    const shop = await open('shop')
    await change(shop, (draft) => setToken(draft, SHARED, '--brand', '#000000'))
    await replaceOnOthers(project.bridge, 'shop', '--accent', '--brand', 'brand in the place of accent')
    expect(say('boards/cart/frames/home.html')).toContain('color: var(--brand)')
    const cart = await open('cart')
    await cart.undo()
    expect(say('boards/cart/frames/home.html')).toContain('color: var(--accent)')
  })
  it('a mode, on the frames and the pages that name it', async () => {
    files({ ...systemFiles(), ...boardFiles('shop'), ...boardFiles('cart', { css: '[data-density="compact"] p { margin: 0 }', frame: { modes: { density: 'compact' } } }) })
    const shop = await open('shop')
    await change(shop, (draft) => renameMode(draft, 'density', 'compact', 'close'))
    expect(JSON.parse(say('boards/cart/board.json')).frames[0].modes).toEqual({ density: 'close' })
    expect(say('boards/cart/frames/home.html')).toContain('[data-density="close"] p')
  })
  it('is told by what stands in the same place and says the same', () => {
    const { names, gone, modes } = followed(':root { --a: red; --b: red; --c: var(--a); --d: 1px }\n:root[data-x="y"] { --a: blue }', ':root { --z: red; --b: red; --e: var(--z) }\n:root[data-x="y"] { --z: blue }')
    expect([Object.fromEntries(names), gone.map(({ name }) => name), modes]).toEqual([{ '--a': '--z', '--c': '--e' }, ['--d'], []])
  })
  it('nothing goes to them for a new mode or one that goes', async () => {
    const shop = await open('shop')
    const cart = say('boards/cart/frames/home.html')
    await change(shop, (draft) => newMode(draft, 'density', 'airy', { from: 'compact' }))
    expect(say('system/tokens.css')).toContain(':root[data-density="airy"] {\n  --gap: 4px;\n}')
    await change(shop, (draft) => dropMode(draft, 'density', 'compact'))
    expect(tokensOf(shop).groups).toEqual([{ id: 'density', names: [{ name: 'airy', worn: ['[data-density="airy"]'], changes: 1 }] }])
    expect(say('boards/cart/frames/home.html')).toBe(cart)
  })
})

describe('a board’s own tokens on their way to the system', () => {
  const OWN = `:root {
  --accent: #2f5fd0; /* Links and keys */
  --gap: 8px; /* Between two things */
  --type-title: 650 28px/1.2 serif; /* The name of a page */
  --old: red /* @deprecated use --accent */
}

.dark {
  --accent: #88aaff;
}

:root[data-density="compact"] {
  --gap: 4px; /* Closer */
}

:root[data-theme="leaf"] {
  --old: green;
}
`
  it('what both say is the system’s then, with what the board said of it where that says nothing', async () => {
    files({ ...systemFiles(), ...boardFiles('shop', { tokens: OWN, isShared: false }) })
    const shop = await open('shop')
    let got
    await shop.meetSystem(() => change(shop, (draft) => (got = useSystem(draft))))
    expect(got).toEqual({ dropped: ['--accent', '--gap', '--type-title'], kept: ['--old'] })
    expect(say('boards/shop/tokens.css')).toBe(':root {\n  --old: red /* @deprecated use --accent */\n}\n\n:root[data-theme="leaf"] {\n  --old: green;\n}\n')
    expect(say('system/tokens.css')).toBe(SYSTEM.replace('--gap: 8px;', '--gap: 8px; /* Between two things */').replace('serif;', 'serif; /* The name of a page */'))
    expect(tokensOf(shop).groups.map(({ id }) => id)).toEqual(['density', 'theme'])
  })
  it('the look of a board as the system takes the sheets along that its tokens stand in', async () => {
    files(boardFiles('shop', { tokens: `@import "./more/colors.css";\n${OWN}`, isShared: false, more: { 'more/colors.css': ':root { --ink: #111; /* Text */ }\n' } }))
    const shop = await open('shop')
    await shop.meetSystem(() => change(shop, (draft) => makeSystem(draft)))
    expect(token(shop, '--ink')).toMatchObject({ value: '#111', about: 'Text', system: true })
    expect(token(shop, '--gap')).toMatchObject({ system: true, about: 'Between two things', modes: { 'density=compact': '4px' } })
    expect(say('boards/shop/more/colors.css') ?? null).toBeNull()
  })
  it('a component brings what is said of its tokens, and all of its text style', async () => {
    const tokens = ':root {\n  --ink: #111; /* Text */\n  --type-label: 600 12px/1 serif; /* Of a key */\n  --type-label-tracking: 0.1em;\n  --type-label-case: uppercase;\n}\n'
    files({
      ...systemFiles(),
      ...boardFiles('shop', { tokens, body: '<a class="key" data-component="key">Go</a>', more: { 'components.css': '.key { color: var(--ink); font: var(--type-label) }\n', 'components/key.html': page(false, '', '<a class="key">Go</a>') } }),
    })
    const shop = await open('shop')
    await change(shop, (draft) => toSystem(draft, 'key'))
    expect(say('system/tokens.css')).toContain('  --ink: #111; /* Text */\n')
    expect(say('system/tokens.css')).toContain('  --type-label: 600 12px/1 serif; /* Of a key */\n')
    for (const [name, value] of [['--type-label-tracking', '0.1em'], ['--type-label-case', 'uppercase']]) expect(token(shop, name)).toMatchObject({ value, system: true })
    expect(say('boards/shop/tokens.css')).toBe(':root {\n}\n')
  })
})
