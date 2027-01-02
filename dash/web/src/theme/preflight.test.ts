import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The rules of a style sheet, each on a line of its own, without its comments.
const rules = (path: string) =>
  readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/(?<=})\s*/)
    .map((rule) => rule.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

describe('the base styles', () => {
  const [first, ...rest] = rules('src/theme/preflight.css')
  const [theirs, ...others] = rules('node_modules/tailwindcss/preflight.css')

  it('are those that Tailwind ships, but for the parts that the first rule names', () => {
    expect(rest).toEqual(others)
    expect(first.slice(first.indexOf('{'))).toBe(theirs.slice(theirs.indexOf('{')))
    expect(theirs.split(' {')[0]).toBe('*, ::after, ::before, ::backdrop, ::file-selector-button')
  })

  it('name ::before and ::after for no element that has none', () => {
    const everywhere = (path: string) => rules(path).filter((rule) => !/prefers-reduced-motion/.test(rule) && /(^|[,{}] ?)(\* ?)?::?(before|after)\b/.test(rule.split('{').slice(0, -1).join('{')))
    expect(everywhere('src/theme/preflight.css')).toEqual([])
    expect(everywhere('src/index.css')).toEqual([])
  })
})
