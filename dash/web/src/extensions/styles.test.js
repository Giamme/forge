// @vitest-environment node
// styles.test.js: what no stylesheet of forge's extensions may ask of the browser.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { declOf, parse, split, walk } from '../../../internal/extensions/kit/css.js'

const FOLDERS = ['../extensions', '../internal/extensions/builtin', '../internal/extensions/templates']

const rulesIn = (folder) =>
  readdirSync(folder, { recursive: true })
    .filter((path) => path.endsWith('.css'))
    .flatMap((path) => [...walk(parse(readFileSync(join(folder, path), 'utf8')).items)])
    .filter(({ kind }) => kind === 'rule')
const extensions = FOLDERS.flatMap((folder) => readdirSync(folder, { withFileTypes: true }))
  .filter((one) => one.isDirectory())
  .map(({ name, parentPath }) => ({ name, rules: rulesIn(join(parentPath, name)) }))

const kit = { name: 'kit', rules: rulesIn('../internal/extensions/kit') }

// parts cuts a selector into its elements, and names says what one is called by, but for what its :has() asks about.
const parts = (selector) => ['>', '+', '~', ' '].reduce((all, at) => all.flatMap((one) => split(one, at)), [selector]).filter((one) => one.trim())
const names = (part) => part.replace(/:has\(.*/s, '').match(/[.#][\w-]+/g) ?? [/[\w-]+/.exec(part)?.[0] ?? '*']

it('reads the sheets of every extension, and tells the elements of a selector apart', () => {
  const read = extensions.filter(({ rules }) => rules.length).map(({ name }) => name)
  expect(read).toEqual(expect.arrayContaining(['app', 'architecture', 'ci', 'design', 'github', 'imagine', 'openspec', 'speak', 'svg']))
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

// A text stands on a sheet, in a note, in a quote. In the colour of one of them its code cannot be told from the words
// around it there, and the room at its sides looks like a space before the comma.
it('draws code in a sentence as the app does: on a tint, which is seen on any ground', () => {
  const rule = kit.rules.find(({ selector }) => selector === 'fd-markdown :not(pre) > code')
  const [, share] = /^color-mix\(in srgb, var\(--fd-ink\) (\d+)%, transparent\)$/.exec(declOf(rule, 'background').value)
  for (const file of ['said.tsx', 'forge/markdown.tsx']) {
    const [, classes] = /<code key=\{\w+\} className="([^"]+)"/.exec(readFileSync(join('src/components', file), 'utf8'))
    expect(classes.split(' '), file).toEqual(expect.arrayContaining([`bg-ink/[${share / 100}]`, 'box-decoration-clone']))
  }
  for (const name of ['box-decoration-break', '-webkit-box-decoration-break']) expect(declOf(rule, name)?.value).toBe('clone')
})

// WebKit, which draws the app's own window on a Mac and on Linux, knows this rule under its own name alone. Without it a
// drag over a canvas or a wall of cards marks the words around it there.
it('says in the words of WebKit too what a drag may mark', () => {
  const says = (rule, name) => declOf(rule, name)?.value
  const one = ({ name, rules }) => rules.filter((rule) => says(rule, 'user-select') !== says(rule, '-webkit-user-select')).map(({ selector }) => `${name}: ${selector}`)
  expect([kit, ...extensions].flatMap(one)).toEqual([])
})

// The WebKit of macOS 15 draws no line at all for an underline that is said in one go with its kind or its colour: a letter
// that only looks like another had nothing to tell it by. Said each for itself, it knows them all.
it('says an underline, its kind and its colour each for itself', () => {
  const inOne = ({ name, rules }) => rules.filter((rule) => /\s/.test(declOf(rule, 'text-decoration')?.value.trim() ?? '')).map(({ selector }) => `${name}: ${selector}`)
  expect([kit, ...extensions].flatMap(inOne)).toEqual([])
})

// Beside a mouse it draws a grip even for a bar that has no width. The kit's class takes that away too.
it('scrolls without a bar by the class of the kit alone', () => {
  const bare = ({ name, rules }) => rules.filter((rule) => declOf(rule, 'scrollbar-width')?.value === 'none').map(({ selector }) => `${name}: ${selector}`)
  expect([kit, ...extensions].flatMap(bare)).toEqual(['kit: .fd-no-scrollbar'])
})

// A box for words stayed as high as its rows there, however much was written in it. One of the kit's class is measured.
it('has a box grow with its words by the class of the kit alone', () => {
  const alone = ({ name, rules }) => rules.filter((rule) => declOf(rule, 'field-sizing')).map(({ selector }) => `${name}: ${selector}`)
  expect([kit, ...extensions].flatMap(alone)).toEqual([])
})

// In a light theme a key is as white as a sheet, and the row that is picked in a list would be white on white. It has
// --fd-module-2 and an edge in --fd-tile-line. The white of a key is for what is on where the ground is darker: in a
// groove, in a popover or over a canvas. Those are named here.
const ON_DARKER = {
  kit: ['.fd-tool', 'fd-segmented > button', '.fd-swatches[data-named] > button'],
  architecture: ['.reel .bars > i'],
  design: ['.leading .row', '.choice', '.swap .icons > button'],
  github: ['.names > div'],
  imagine: ['.look', '.shape', '.choice'],
  speak: ['.person', '.choice'],
}
it('fills the row that is picked, so that it shows on a white sheet', () => {
  const on = /(:is\()?\[(aria-(selected|current|pressed|checked)|data-on)\b.*/s
  const white = (rule) => ['background', 'background-color'].some((name) => ['var(--fd-key)', 'var(--fd-module)'].includes(declOf(rule, name)?.value))
  const picked = ({ name, rules }) =>
    rules
      .filter(white)
      .flatMap(({ selector }) => split(selector).map((one) => one.trim()))
      .filter((one) => on.test(one) && !ON_DARKER[name]?.includes(one.replace(on, '')))
      .map((one) => `${name}: ${one}`)
  expect([kit, ...extensions].flatMap(picked)).toEqual([])
})
