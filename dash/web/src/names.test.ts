// @vitest-environment node
// macOS and Windows disks ignore letter case: two files in one folder whose names differ only in case
// are one file there, and the page does not build (Palette.tsx and palette.ts once did, and only CI on
// those systems saw it). Imports name a module without its extension, so names are compared without it.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const stem = (name: string) => name.replace(/(\.test)?\.(tsx?|mjs|js|css|json)$/, (_, test) => test ?? '')

function clashes(dir: string): string[][] {
  const found: string[][] = []
  const byName = new Map<string, Set<string>>()
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) found.push(...clashes(join(dir, entry.name)))
    const name = stem(entry.name)
    const same = byName.get(name.toLowerCase()) ?? new Set<string>()
    same.add(name)
    byName.set(name.toLowerCase(), same)
  }
  for (const names of byName.values()) {
    if (names.size > 1) found.push([...names].map((name) => join(dir, name)))
  }
  return found
}

describe('file names', () => {
  it('differ by more than letter case in every folder of the page', () => {
    expect(clashes(new URL('.', import.meta.url).pathname)).toEqual([])
  })
})
