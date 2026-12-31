// What a module asks of another has to be there. A browser takes no module that asks for a name that is not, and shows nothing of the
// page; here such a name is undefined, and only what calls it fails.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const HOME = resolve(dirname(fileURLToPath(import.meta.url)), '../../../internal/extensions/builtin/design')
const KIT = resolve(HOME, '../../kit')
const ASKS = /^import\s*\{([^}]*)\}\s*from\s*'(\.[^']+)'/gm

it('asks no module of Design, or of the kit, for a name that it does not give', async () => {
  const lost = []
  for (const file of readdirSync(HOME, { recursive: true }).filter((name) => name.endsWith('.js'))) {
    for (const [, names, from] of readFileSync(join(HOME, file), 'utf8').matchAll(ASKS)) {
      const at = from.includes('~kit/') ? join(KIT, from.split('~kit/')[1]) : resolve(HOME, dirname(file), from)
      const gives = await import(/* @vite-ignore */ at)
      for (const name of names.split(',').map((one) => one.trim().split(/\s+as\s+/)[0]).filter(Boolean)) if (!(name in gives)) lost.push(`${file}: ${name} of ${relative(HOME, at)}`)
    }
  }
  expect(lost).toEqual([])
}, 60_000)
