// @vitest-environment node
// styles.test.js: what no stylesheet of forge's extensions may ask of the browser.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { declOf, parse, split, walk } from '../../../internal/extensions/kit/css.js'

const FOLDERS = ['../extensions', '../internal/extensions/builtin', '../internal/extensions/templates']

const extensions = FOLDERS.flatMap((folder) => readdirSync(folder, { withFileTypes: true }))
  .filter((one) => one.isDirectory())
  .map(({ name, parentPath }) => {
    const sheets = readdirSync(join(parentPath, name), { recursive: true }).filter((path) => path.endsWith('.css'))
    const items = sheets.flatMap((path) => [...walk(parse(readFileSync(join(parentPath, name, path), 'utf8')).items)])
    return { name, rules: items.filter(({ kind }) => kind === 'rule') }
  })

// parts cuts a selector into its elements, and names says what one is called by, but for what its :has() asks about.
const parts = (selector) => ['>', '+', '~', ' '].reduce((all, at) => all.flatMap((one) => split(one, at)), [selector]).filter((one) => one.trim())
const names = (part) => part.replace(/:has\(.*/s, '').match(/[.#][\w-]+/g) ?? [/[\w-]+/.exec(part)?.[0] ?? '*']

it('reads the sheets of every extension, and tells the elements of a selector apart', () => {
  const read = extensions.filter(({ rules }) => rules.length).map(({ name }) => name)
  expect(read).toEqual(expect.arrayContaining(['app', 'architecture', 'ci', 'design', 'github', 'imagine', 'speak', 'svg']))
  const selector = '#middle:has(> .ruler) > .rows:not(:has([aria-selected="true"]))::after'
  expect(parts(selector).map((part) => part.trim())).toEqual(['#middle:has(> .ruler)', '.rows:not(:has([aria-selected="true"]))::after'])
  expect(parts(selector).map(names)).toEqual([['#middle'], ['.rows']])
})

// Chrome 159 loses such an element for good, its box and all, when it is moved in the page before it was first drawn:
// a line of a script that was written fast and moved with Alt and an arrow key was gone from the page. :focus-within, or
// a state that the page sets, says the same.
it('asks nothing about what is in, or after, an element that is only drawn where it shows', () => {
  for (const { name, rules } of extensions) {
    const drawnLate = rules
      .filter((rule) => declOf(rule, 'content-visibility')?.value === 'auto')
      .flatMap(({ selector }) => split(selector).flatMap((one) => names(parts(one).at(-1))))
    const asks = rules
      .flatMap(({ selector }) => split(selector))
      .filter((one) => parts(one).some((part) => part.includes(':has(') && names(part).some((called) => drawnLate.includes(called))))
    expect(asks, `:has() in ${name} on what has content-visibility: auto`).toEqual([])
  }
})
