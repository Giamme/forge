// @vitest-environment node
// dash/internal/themes/schema.json is what the forge-dash binary checks theme files against: it must be
// the schema the page has. Run with UPDATE_THEME_SCHEMA=1 to write it.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BUILT_IN, isThemeDef, PATTERNS, validValue } from './palettes'
import { schemaText, themeSchema } from './schema'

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
