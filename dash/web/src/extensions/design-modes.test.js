// The modes of a board's tokens in Design, such as a compact density or a theme: made, copied, renamed and taken away, and which of
// them a frame shows, on the canvas and in Play.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { media } from '../../../internal/extensions/builtin/design/doc/css.js'
import { keyOf, setMode, shownIn, wearing, whenOf } from '../../../internal/extensions/builtin/design/doc/modes.js'
import { changedBy, dropMode, newMode, renameMode } from '../../../internal/extensions/builtin/design/doc/switching.js'
import { setToken, tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'
import { boardOf } from './drawn-frame.js'

const TOKENS = `:root {
  --gap: 16px;
  --accent: #2f5fd0;
}

:root[data-density="compact"] {
  --gap: 8px; /* Close */
}

.theme-ocean, [data-theme="ocean"] {
  --accent: teal;
}

@media (prefers-color-scheme: dark) {
  .theme-ocean {
    --accent: aqua;
  }
}
`
let board
let project
const change = (work) => board.change('A change', 'person', work)
const sheet = () => project.text('shop/tokens.css')
const groups = () => Object.fromEntries(tokensOf(board).groups.map(({ id, names }) => [id, names.map(({ name, changes }) => `${name} ${changes}`)]))

beforeEach(async () => {
  ;({ board, project } = await boardOf({ home: ['<p>Tea</p>', '      [data-theme="ocean"] p { color: red; }\n'], cart: ['<p>Bag</p>', ''] }, { 'shop/tokens.css': TOKENS }))
})
afterEach(() => document.body.replaceChildren())

it('a mode has one word', () => {
  for (const word of ['base', 'dark', 'light', 'density=compact', 'theme=ocean&dark']) expect(keyOf(whenOf(word))).toBe(word)
  expect(keyOf({ scheme: 'dark', theme: 'ocean', density: 'airy' })).toBe('density=airy&theme=ocean&dark')
})

describe('the modes of a group', () => {
  it('get another one, that changes nothing yet, or what one that is there changes', async () => {
    await change((draft) => newMode(draft, 'density', 'airy'))
    await change((draft) => newMode(draft, 'density', 'close', { from: 'compact' }))
    await change((draft) => newMode(draft, 'theme', 'forest', { from: 'ocean' }))
    await change((draft) => newMode(draft, 'brand', 'north'))
    expect(groups()).toEqual({ density: ['compact 1', 'close 1', 'airy 0'], theme: ['ocean 1', 'forest 1'], brand: ['north 0'] })
    expect(sheet()).toContain(':root[data-density="close"] {\n  --gap: 8px; /* Close */\n}')
    expect(sheet()).toContain('.theme-forest, [data-theme="forest"] {\n  --accent: teal;\n}')
    expect(sheet()).toContain('    --accent: aqua;\n  }\n\n  .theme-forest {\n    --accent: aqua;\n  }\n}')
    await change((draft) => setToken(draft, null, '--gap', '2px', 'brand=north'))
    expect(changedBy(tokensOf(board), 'brand', 'north').map(({ name }) => name)).toEqual(['--gap'])
  })
  it('are not made twice, nor by what is no name', async () => {
    await expect(change((draft) => newMode(draft, 'density', 'compact'))).rejects.toThrow('Density has compact already')
    await expect(change((draft) => newMode(draft, 'density', '2x'))).rejects.toThrow('2x is not a name')
    await expect(change((draft) => newMode(draft, 'component', 'a'))).rejects.toThrow('means something else')
  })
  it('get another name in the sheets, the pages and the frames that show them', async () => {
    await change((draft) => setMode(draft, ['cart'], 'theme', 'ocean'))
    await change((draft) => renameMode(draft, 'theme', 'ocean', 'sea'))
    expect(sheet()).toBe(TOKENS.replaceAll('ocean', 'sea'))
    expect(project.text('shop/frames/home.html')).toContain('[data-theme="sea"] p { color: red; }')
    expect(board.frame('cart').modes).toEqual({ theme: 'sea' })
  })
  it('go with their rules, and the frames show what they are without them', async () => {
    await change((draft) => setMode(draft, ['cart'], 'theme', 'ocean'))
    await change((draft) => dropMode(draft, 'theme', 'ocean'))
    expect(sheet()).toBe(`${TOKENS.slice(0, TOKENS.indexOf('.theme-ocean')).trimEnd()}\n`)
    expect(board.frame('cart')).not.toHaveProperty('modes')
    expect(groups()).toEqual({ density: ['compact 1'] })
  })
})

describe('what a frame shows', () => {
  it('is what board.json says of it, and over that what the canvas is switched to; a frame that says its scheme keeps it', () => {
    const frame = { modes: { density: 'compact', scheme: 'dark' } }
    expect(shownIn(frame, { scheme: 'light', modes: { theme: 'ocean' } })).toEqual({ scheme: 'dark', modes: { density: 'compact', theme: 'ocean' } })
    expect(shownIn(frame, { modes: { density: 'airy' } }).modes).toEqual({ density: 'airy' })
    expect(shownIn({}, { scheme: 'dark' })).toEqual({ scheme: 'dark', modes: {} })
    expect(shownIn({ modes: 'x' })).toEqual({ scheme: 'light', modes: {} })
  })
  it('is worn by the root of its page as it is drawn, and goes again', () => {
    const view = new FrameView(document.body.appendChild(document.createElement('div')))
    const draw = (modes, scheme = 'light') => (view.draw(board, 'frames/home.html', { width: 400, height: 800, scheme, modes }), [view.html.getAttribute('data-density'), view.html.className])
    expect(draw({ density: 'compact', theme: 'ocean' })).toEqual(['compact', 'theme-ocean design-root'])
    expect(view.modes).toEqual({ density: 'compact', theme: 'ocean' })
    expect(draw({})).toEqual([null, 'design-root'])
    expect(draw({ density: 'nowhere' })[0]).toBe('nowhere')
  })
  it('is told to what a stylesheet asks the browser for', () => {
    const holds = (query, contrast) => media(query, { width: 400, height: 800, modes: { contrast } })
    expect([holds('(prefers-contrast: more)', 'more'), holds('(prefers-contrast)', 'more'), holds('(prefers-contrast: less)', 'more'), holds('(prefers-contrast)', 'no-preference')]).toEqual([true, true, false, false])
  })
  it('is nothing to wear where the browser says it', () => {
    expect(wearing(tokensOf(board), { scheme: 'dark', modes: { theme: 'ocean' } })).toEqual([{ name: 'class', value: 'theme-ocean' }])
    expect(wearing({ dark: '.dark', groups: [{ id: 'contrast', names: [{ name: 'more', worn: ['media'] }] }] }, { scheme: 'dark', modes: { contrast: 'more' } })).toEqual([{ name: 'class', value: 'dark' }])
  })
})
