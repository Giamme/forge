// Every name that a module of Design takes from another is one that it gives. A browser refuses a whole page for one that is not, and
// here it would only be undefined, for whoever comes to use it.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { expect, it } from 'vitest'

const HOME = join(process.cwd(), '../internal/extensions/builtin/design')
const KIT = join(process.cwd(), '../internal/extensions/kit')
const files = readdirSync(HOME, { recursive: true }).map(String).filter((path) => path.endsWith('.js'))
const places = { kit: (path) => join(KIT, path.slice(path.indexOf('~kit/') + 5)), own: (path) => join(HOME, path) }
const plain = (text) => text.replace(/^\s*\/\/.*$/gm, '')

// givesOf are the names that a module gives, with those that it hands on from others.
const known = new Map()
function givesOf(path) {
  if (known.has(path)) return known.get(path)
  const text = plain(readFileSync(/~kit\//.test(path) ? places.kit(path) : places.own(path), 'utf8'))
  const names = new Set([...text.matchAll(/^export\s+(?:default\s+)?(?:async\s+)?(?:function\s*\*?|const|let|class)\s+([\w$]+)/gm)].map(([, name]) => name))
  known.set(path, names)
  for (const [, list] of text.matchAll(/^export\s+(?:const\s+)?\{([^}]*)\}/gm)) for (const one of list.split(',')) names.add(one.split(/\s+as\s+|:/).at(-1).trim())
  for (const [, from] of text.matchAll(/^export\s+\*\s+from\s+'([^']+)'/gm)) for (const name of givesOf(normalize(join(dirname(path), from)))) names.add(name)
  return names
}

it('takes from each module only what it gives', () => {
  const lost = files.flatMap((path) =>
    [...plain(readFileSync(places.own(path), 'utf8')).matchAll(/^import\s+\{([^}]*)\}\s+from\s+'(\.[^']+)'/gm)].flatMap(([, list, from]) => {
      const to = normalize(join(dirname(path), from))
      if (/~kit\//.test(to)) return []
      const gives = givesOf(to)
      return list.split(',').map((one) => one.split(/\s+as\s+/)[0].trim()).filter((name) => name && !gives.has(name)).map((name) => `${path} takes ${name} from ${from}`)
    }),
  )
  expect(files.length).toBeGreaterThan(50)
  expect(lost).toEqual([])
})
