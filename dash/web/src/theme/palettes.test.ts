// Themes: the built-in ones over Forge's tokens, a user's theme over its base, the stylesheet that shows
// one, and the values a theme may hold (a value goes into a stylesheet, so nothing may close a rule).
import { afterEach, describe, expect, it } from 'vitest'
import { applyPalette, BUILT_IN, colours, cssFor, isThemeDef, isThemeList, newId, resolved, sharedValue, validValue, type ThemeDef } from './palettes'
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

  it('checks a list of themes, and names a new one so no id repeats', () => {
    const good = { id: 'my-a', name: 'A', dark: { desk: `${HEX}000000` }, light: {} }
    expect(isThemeDef(good)).toBe(true)
    expect(isThemeDef({ ...good, dark: { desk: 'expression(alert(1))' } })).toBe(false)
    expect(isThemeDef({ ...good, name: ' ' })).toBe(false)
    expect(isThemeList([good, good])).toBe(false)
    expect(newId('Slate', ['my-slate'])).toBe('my-slate-2')
    expect(newId('!!', [])).toBe('my-theme')
  })
})
