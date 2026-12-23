// @vitest-environment node
// dash/internal/themes/schema.json is what the forge-dash binary checks theme files against: it must be
// the schema the page has. Run with UPDATE_THEME_SCHEMA=1 to write it.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BUILT_IN, isThemeDef, PATTERNS, validValue } from './palettes'
import { schemaText, themeFromFile, themeSchema, themeText } from './schema'

const file = fileURLToPath(new URL('../../../internal/themes/schema.json', import.meta.url))

describe('the theme schema', () => {
  it('is the one the binary embeds', () => {
    if (process.env.UPDATE_THEME_SCHEMA) writeFileSync(file, schemaText())
    expect(readFileSync(file, 'utf8')).toBe(schemaText())
  })

  it('names every value a theme may set, and each built-in theme keeps to it', () => {
    const schema = themeSchema()
    const shared = new Set(schema.shared.map((s) => s.name))
    for (const theme of BUILT_IN) {
      expect(isThemeDef(theme)).toBe(true)
      for (const name of Object.keys(theme.shared ?? {})) expect(shared.has(name)).toBe(true)
    }
    for (const s of schema.shared) expect(validValue(s.name, s.default)).toBe(true)
    // Go's regexp (RE2) reads the same patterns: no lookaround or backreference.
    for (const pattern of Object.values(PATTERNS)) expect(pattern).not.toMatch(/\(\?[=!<]|\\[1-9]/)
  })
})

describe('a theme file', () => {
  const HASH = '#'

  it('comes in under a name and an id of its own', () => {
    const file = { forge_dash_theme: 2, name: 'Forge', dark: { desk: `${HASH}101010` } }
    const first = themeFromFile(file, [])
    expect(first).toMatchObject({ theme: { name: 'Forge 2', id: 'my-forge-2', light: {} }, left: [] })
    expect(themeFromFile(file, [first.theme!]).theme).toMatchObject({ name: 'Forge 3', id: 'my-forge-3' })
    expect(themeFromFile({ dark: { desk: `${HASH}101010` } }, [], undefined, 'nord').theme?.name).toBe('nord')
  })

  it('loses only the values the app does not take, and says which', () => {
    const read = themeFromFile({ name: 'Nord', dark: { desk: `${HASH}12345`, module: `${HASH}223344`, aurora: `${HASH}fff` }, shared: { 'radius-key': '900px', 'radius-small': 3 } }, [])
    expect(read.theme?.dark).toEqual({ module: `${HASH}223344` })
    expect('left' in read && read.left).toEqual(['dark.desk', 'dark.aurora', 'shared.radius-key', 'shared.radius-small'])
  })

  it('is refused in plain words when there is no theme in it', () => {
    for (const data of [null, 3, [], 'x']) expect(themeFromFile(data, []).problem).toBe('It holds no theme.')
    expect(themeFromFile({ version: '1.0' }, []).problem).toMatch(/not a Forge theme/)
    expect(themeFromFile({ dark: { background: `${HASH}000` } }, []).problem).toMatch(/None of its values/)
  })

  it('is read out of an answer, fenced or not, and with a comma too many', () => {
    expect(themeText('Here you are:\n```json\n{"name": "X", "dark": {"desk": "a",},}\n```\nEnjoy!')).toEqual({ name: 'X', dark: { desk: 'a' } })
    expect(() => themeText('  ')).toThrow('It is empty.')
    expect(() => themeText('sorry, no')).toThrow(/no theme in it/)
    expect(() => themeText('{"name": "X"')).toThrow(/stops halfway/)
    expect(() => themeText('Look:\n{\n"name": "X"\n"dark": {}\n}')).toThrow('It is not good JSON: look at line 4.')
  })
})
