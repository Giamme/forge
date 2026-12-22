// @vitest-environment node
// dash/internal/extensions/api.json is the method table the Go broker embeds: it must be the page's.
// Run with UPDATE_BRIDGE_API=1 to write it.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ICON_NAMES } from '@/components/icon-paths'
import { apiText, ERRORS, EVENTS, kitApiText, kitTypesText, METHODS } from './bridge-api'

const file = fileURLToPath(new URL('../../../internal/extensions/api.json', import.meta.url))
const kit = (name: string) => fileURLToPath(new URL(`../../../internal/extensions/kit/${name}`, import.meta.url))

describe('the bridge method table', () => {
  it('is the one the broker embeds', () => {
    if (process.env.UPDATE_BRIDGE_API) writeFileSync(file, apiText())
    expect(readFileSync(file, 'utf8')).toBe(apiText())
  })

  it("is the kit's, with its types", () => {
    for (const [name, text] of [
      ['api.js', kitApiText()],
      ['forge-kit.d.ts', kitTypesText()],
    ]) {
      if (process.env.UPDATE_BRIDGE_API) writeFileSync(kit(name), text)
      expect(readFileSync(kit(name), 'utf8')).toBe(text)
    }
  })

  // The manifest's check says which icons there are: these, and the kit's.
  it("is given with the names of the app's own icons", () => {
    const icons = fileURLToPath(new URL('../../../internal/extensions/icons.json', import.meta.url))
    const text = `${JSON.stringify([...ICON_NAMES].sort())}\n`
    if (process.env.UPDATE_BRIDGE_API) writeFileSync(icons, text)
    expect(readFileSync(icons, 'utf8')).toBe(text)
  })

  it('names each method and event once, and each event a method sends', () => {
    const names = METHODS.map((m) => m.name)
    expect(new Set(names).size).toBe(names.length)
    const events = new Set(EVENTS.map((e) => e.name))
    expect(events.size).toBe(EVENTS.length)
    for (const m of METHODS) for (const e of m.events ?? []) expect(events.has(e)).toBe(true)
    for (const m of METHODS) expect(m.name).toMatch(/^[a-z]+(\.[a-z_]+)?$/)
    expect(new Set(Object.values(ERRORS)).size).toBe(Object.keys(ERRORS).length)
  })
})
