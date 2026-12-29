// Themes: the built-in ones over Forge's tokens, a user's theme over its base, the stylesheet that shows
// one, and the values a theme may hold (a value goes into a stylesheet, so nothing may close a rule).
import { afterEach, describe, expect, it } from 'vitest'
import { applyPalette, BUILT_IN, colours, cssFor, isThemeDef, leftOut, newId, newName, readThemes, resolved, sharedValue, toStore, validValue, type ThemeDef } from './palettes'
import tokens from './tokens.json'

const HEX = '#'

afterEach(() => {
  document.getElementById('fd-palette')?.remove()
  delete document.documentElement.dataset.palette
  window.localStorage.clear()
})

describe('themes', () => {
  it('come as Forge, Slate, Ember and Quiet, Forge being the tokens as they are', () => {
    expect(BUILT_IN.map((t) => t.name)).toEqual(['Forge', 'Slate', 'Ember', 'Quiet'])
    expect(cssFor(BUILT_IN[0])).toBe('')
    const desk = tokens.color.tokens.find((t) => t.name === 'desk')!.value
    expect(colours(BUILT_IN[0], 'dark').desk).toBe(desk.dark)
    expect(colours(BUILT_IN[1], 'dark').desk).not.toBe(desk.dark)
  })

  it('shows a theme for its own data-palette, dark by default and light where the page is light', () => {
    const css = cssFor(BUILT_IN[1])
    expect(css).toContain(':root[data-palette="slate"] {')
    expect(css).toContain(':root[data-palette="slate"]:not([data-theme="dark"])')
    expect(css).toContain(':root[data-palette="slate"][data-theme="light"]')
    expect(css).toContain(`--fd-desk: ${BUILT_IN[1].dark.desk};`)
  })

  it("puts a user's theme over its base", () => {
    const mine: ThemeDef = { id: 'my-slate', name: 'My Slate', base: 'slate', dark: { route: `${HEX}ff0000` }, light: {}, shared: { 'radius-key': '2px' } }
    const full = resolved(mine)
    expect(full.dark.route).toBe(`${HEX}ff0000`)
    expect(full.dark.desk).toBe(BUILT_IN[1].dark.desk)
    expect(sharedValue(mine, 'radius-key')).toBe('2px')
    expect(sharedValue(mine, 'radius-panel')).toBe('12px') // Slate's
    expect(cssFor(mine)).toContain('--fd-radius-key: 2px;')
  })

  it('leaves the light page as it was when a colour is changed in the dark alone', () => {
    const mine: ThemeDef = { id: 'my-forge', name: 'My Forge', base: 'forge', dark: { field: `${HEX}102030` }, light: {} }
    const light = colours(mine, 'light').field
    const [dark, ...rest] = cssFor(mine).split(/\n(?=@media|:root)/)
    expect(dark).toContain(`--fd-field: ${HEX}102030;`)
    expect(rest).toHaveLength(2) // where the computer is light, and where light was chosen
    for (const rule of rest) expect(rule).toContain(`--fd-field: ${light};`)
    expect(cssFor({ ...mine, light: { field: `${HEX}405060` } })).not.toContain(light)
  })

  it('applies a theme to the page and keeps a copy for the next load', () => {
    applyPalette(BUILT_IN[2])
    expect(document.documentElement.dataset.palette).toBe('ember')
    expect(document.getElementById('fd-palette')?.textContent).toBe(cssFor(BUILT_IN[2]))
    expect(JSON.parse(window.localStorage.getItem('forge-dash-palette')!)).toEqual({ id: 'ember', css: cssFor(BUILT_IN[2]) })
  })

  it('takes only values that cannot break out of a rule', () => {
    expect(validValue('desk', `${HEX}112233`)).toBe(true)
    expect(validValue('scrim', `${'rgba'}(0, 0, 0, 0.5)`)).toBe(true)
    expect(validValue('desk', 'red; } body { display: none')).toBe(false)
    expect(validValue('desk', 'url(x)')).toBe(false)
    expect(validValue('font-sans', '"Inter", system-ui, sans-serif')).toBe(true)
    expect(validValue('font-sans', 'x</style><script>')).toBe(false)
    // Neither may anything stay open: it would take the rules after it along.
    expect(validValue('font-sans', '"Inter, serif')).toBe(false)
    expect(validValue('font-sans', `"Bob's Font", serif`)).toBe(true)
    expect(validValue('shadow-pop', `0 6px 18px ${'rgba'}(0, 0, 0, 0.3`)).toBe(false)
    expect(validValue('shadow-pop', `0 6px 18px ${'rgba'}(0, 0, 0, 0.3)`)).toBe(true)
    // A colour of five or seven digits is none.
    for (const [digits, good] of [['123', true], ['1234', true], ['12345', false], ['123456', true], ['1234567', false], ['12345678', true]] as const) expect(validValue('desk', HEX + digits), digits).toBe(good)
    expect(validValue('desk', `${'rgb'}(1, 2)`)).toBe(false)
    expect(validValue('radius-key', '6px')).toBe(true)
    expect(validValue('radius-key', '6em')).toBe(false)
    expect(validValue('radius-key', '400px')).toBe(false)
    expect(validValue('not-a-token', `${HEX}112233`)).toBe(false)
    expect(validValue('text-body-size', '15px')).toBe(true)
    expect(validValue('text-body-size', '90px')).toBe(false) // over its bound
    expect(validValue('label-small-weight', '650')).toBe(false)
    expect(validValue('label-small-tracking', '0.05em')).toBe(true)
    expect(validValue('label-small-case', 'uppercase')).toBe(true)
    expect(validValue('label-small-case', 'blink')).toBe(false)
    expect(validValue('emphasis-panels', 'flat')).toBe(true)
    expect(validValue('emphasis-panels', 'neon')).toBe(false)
  })

  it('reaches past colour: type, sizes, shapes, density and emphasis', () => {
    const mine: ThemeDef = {
      id: 'my-x',
      name: 'X',
      dark: {},
      light: {},
      shared: { 'mono-meta-face': 'sans', 'emphasis-primary-key': 'outlined', 'size-row': '44px', 'space-1': '5px', 'text-screen-weight': '800' },
    }
    const css = cssFor(mine)
    expect(css).toContain('--fd-mono-meta-face: var(--fd-font-sans);')
    expect(css).toContain('--fd-primary-fill: var(--fd-key);') // the option's variables
    expect(css).toContain('--fd-primary-line: var(--fd-route);')
    expect(css).toContain('--fd-size-row: 44px;')
    expect(css).toContain('--fd-space-1: 5px;')
    expect(css).toContain('--fd-text-screen-weight: 800;')
    expect(cssFor(BUILT_IN[2])).toContain('--fd-label-small-case: uppercase;')
  })

  it('checks a theme, and names a new one so that no two are alike', () => {
    const good = { id: 'my-a', name: 'A', dark: { desk: `${HEX}000000` }, light: {} }
    expect(isThemeDef(good)).toBe(true)
    expect(isThemeDef({ ...good, dark: { desk: 'expression(alert(1))' } })).toBe(false)
    expect(isThemeDef({ ...good, name: ' ' })).toBe(false)
    expect(newId('Slate', ['my-slate'])).toBe('my-slate-2')
    expect(newId('!!', [])).toBe('my-theme')
    expect(newName('My Forge', [])).toBe('My Forge')
    expect(newName('My Forge', ['my forge', 'My Forge 2'])).toBe('My Forge 3')
    expect(newName('x'.repeat(80), ['x'.repeat(60)]).length).toBeLessThanOrEqual(60)
  })
})

describe("the user's themes in the settings", () => {
  const good = { id: 'my-a', name: 'A', dark: { desk: `${HEX}101010` }, light: {} }
  const newer = { id: 'my-b', name: 'B', kind: 'later', dark: { desk: `${HEX}202020`, aurora: `${HEX}ffffff`, module: `${HEX}12345` }, light: {}, shared: { 'radius-key': '4px', 'motion-fast': '90ms' } }

  it('stay when one of them cannot be read, and so does that one', () => {
    const held = [good, 'not a theme', newer, { id: 'x', name: 'No colours' }]
    const own = readThemes(held)
    expect(own.themes.map((t) => t.name)).toEqual(['A', 'B'])
    expect(own.unread).toEqual(['not a theme', { id: 'x', name: 'No colours' }])
    expect(toStore([...own.themes, { ...good, id: 'my-c', name: 'C' }], own)).toEqual([good, newer, { ...good, id: 'my-c', name: 'C' }, 'not a theme', { id: 'x', name: 'No colours' }])
  })

  it('show without the values this app does not know, which outlive a change of the theme', () => {
    const own = readThemes([newer])
    const [b] = own.themes
    expect(b.dark).toEqual({ desk: `${HEX}202020` })
    expect(b.shared).toEqual({ 'radius-key': '4px' })
    expect(leftOut(b)).toBe(3)
    expect(leftOut(good)).toBe(0)
    const [saved] = toStore([{ ...b, dark: { desk: `${HEX}303030` } }], own)
    expect(saved).toEqual({ ...newer, dark: { ...newer.dark, desk: `${HEX}303030` } })
  })

  it('get an id of their own when two have the same, and survive settings that are no list', () => {
    expect(readThemes([good, { ...good, name: 'Again' }]).themes.map((t) => t.id)).toEqual(['my-a', 'my-again'])
    expect(readThemes({ broken: true })).toEqual({ themes: [], unread: [{ broken: true }] })
    expect(readThemes(undefined)).toEqual({ themes: [], unread: [] })
  })
})
