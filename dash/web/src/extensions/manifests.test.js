// What the manifests of the built-in extensions ask of the app, against what it takes. For a single word that the app does not
// check in the input of a tool it refuses the whole extension: no page of it opens any more, and nothing else here would say so.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const DASH = join(import.meta.dirname, '../../..')
const APP = join(DASH, 'internal/extensions')
const manifests = [join(DASH, 'extensions'), join(APP, 'builtin')]
  .flatMap((home) => readdirSync(home).map((name) => [name, join(home, name, 'forge-extension.json')]))
  .filter(([, path]) => existsSync(path))
  .map(([name, path]) => [name, JSON.parse(readFileSync(path, 'utf8'))])

// The words are read where the app has them, so that this list cannot be another one.
const source = ['validate.go', 'tools.go'].map((name) => readFileSync(join(APP, name), 'utf8')).join('\n')
const wordsIn = (name) => [...source.match(new RegExp(`var ${name} = map\\[string\\]bool\\{([^}]*)\\}`))[1].matchAll(/"([^"]+)": true/g)].map(([, word]) => word)
const KNOWN = new Set([...wordsIn('knownKeywords'), ...wordsIn('annotations')])
const LIMITS = JSON.parse(readFileSync(join(APP, 'schema.json'), 'utf8')).properties.tools

// unknownIn are the words of a schema that the app does not check, each with its place.
function unknownIn(schema, at) {
  if (!schema || typeof schema !== 'object') return []
  const own = Object.keys(schema).filter((word) => !KNOWN.has(word)).map((word) => `${at}/${word}`)
  const named = Object.entries(schema.properties ?? {}).flatMap(([name, one]) => unknownIn(one, `${at}/properties/${name}`))
  return [...own, ...named, ...['items', 'additionalProperties', 'propertyNames'].flatMap((word) => unknownIn(schema[word], `${at}/${word}`))]
}

describe('the manifests', () => {
  it('are found, and so are the words that the app takes', () => {
    expect(manifests.map(([name]) => name)).toEqual(expect.arrayContaining(['model', 'design']))
    expect([...KNOWN]).toEqual(expect.arrayContaining(['type', 'properties', 'items', 'enum', 'maxLength', 'default']))
  })

  it.each(manifests)('of %s has tools that the app takes', (_, { tools = {} }) => {
    expect(Object.entries(tools).flatMap(([name, { input }]) => unknownIn(input, name))).toEqual([])
    expect(Object.entries(tools).filter(([, { input }]) => input && input.type !== 'object').map(([name]) => name)).toEqual([])
    expect(Object.keys(tools).length).toBeLessThanOrEqual(LIMITS.maxProperties)
    const { maxLength } = LIMITS.additionalProperties.properties.description
    expect(Object.entries(tools).filter(([, { description }]) => [...(description ?? '')].length > maxLength).map(([name]) => name)).toEqual([])
  })
})
