// @vitest-environment node
// dash/internal/extensions/api.json is the method table the Go broker embeds: it must be the page's.
// Run with UPDATE_BRIDGE_API=1 to write it.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { apiText, ERRORS, EVENTS, METHODS } from './bridge-api'

const file = fileURLToPath(new URL('../../../internal/extensions/api.json', import.meta.url))

describe('the bridge method table', () => {
  it('is the one the broker embeds', () => {
    if (process.env.UPDATE_BRIDGE_API) writeFileSync(file, apiText())
    expect(readFileSync(file, 'utf8')).toBe(apiText())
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
