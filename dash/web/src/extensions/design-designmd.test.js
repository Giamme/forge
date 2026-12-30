// DESIGN.md in Design: read into tokens, written from a board, and brought up to date without a word of its text changed.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compare } from '../../../internal/extensions/builtin/design/doc/bringing.js'
import { componentsOf } from '../../../internal/extensions/builtin/design/doc/components.js'
import { readDesign, updateDesign, writeDesign } from '../../../internal/extensions/builtin/design/doc/designmd.js'
import { readCss, tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { readYaml, textIn } from '../../../internal/extensions/builtin/design/doc/yaml.js'
import { boardOf } from './drawn-frame.js'

const values = ({ tokens }) => Object.fromEntries(tokens.map(({ name, value, modes }) => [name, modes.dark ? [value, modes.dark] : value]))
const said = ({ problems }) => problems.map(({ where, text }) => `${where} ${text}`)

const FILE = `---
version: alpha
name: Daylight Prestige   # ours
description: >
  High-contrast neutrals
  and one accent.
omitted: [motion, components]
colors:
  primary: "#1A1C1E"
  'on-primary': 'white'
  link: "{colors.primary}"
  light:
    surface: "#FAFDF7"
  dark:
    surface: "#10130E"
typography:
  h1:
    fontFamily: Public Sans
    fontSize: 48px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.02em
  label:
    sm: { fontFamily: "'Space Grotesk', serif", fontSize: 12px, fontFeature: "'tnum'" }
rounded:
  DEFAULT: 8px
  full: 9999px
spacing:
  md: 16px
---

# Daylight

## Overview

It feels like morning: "calm" --- and clear.

## Colors

Ink, and a red.

\`\`\`yaml
motion:
  quick:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
\`\`\`

## Something of ours

Keep this.
`

describe('a DESIGN.md', () => {
  it('is read into tokens, from its front matter and the blocks between its words', () => {
    const made = readDesign(FILE)
    expect(made).toMatchObject({ name: 'Daylight Prestige', description: 'High-contrast neutrals and one accent.' })
    expect(values(made)).toEqual({
      '--color-primary': '#1A1C1E', '--color-on-primary': 'white', '--color-link': 'var(--color-primary)', '--color-surface': ['#FAFDF7', '#10130E'], '--type-h1': '600 48px/1.1 "Public Sans"', '--type-h1-tracking': '-0.02em',
      '--type-label-sm': "12px 'Space Grotesk', serif", '--radius': '8px', '--radius-full': '9999px', '--space-md': '16px', '--motion-quick': '100ms ease-out',
    })
    expect(said(made)).toEqual(['typography says fontFeature, which a text style has no word for'])
  })
  it('is told what of it does not hold together', () => {
    const made = readDesign('---\nname: A\ncolors:\n  a: "{colors.gone}"\n  b: 12 apples {\n  c: red\n---\n\n```yaml\ncolors:\n  d: blue\n```\n')
    expect(values(made)).toEqual({ '--color-c': 'red' })
    expect(said(made)).toEqual(expect.arrayContaining(['colors stands in two blocks: the first one holds', 'colors.a names {colors.gone}, which is not there']))
    expect(() => readDesign('---\ncolors:\n  a: red\n  a: blue\n---\n')).toThrow('Line 4 does not read: a stands there twice')
  })
  it('means the names that a board has for its tokens', () => {
    const now = readCss(':root { --primary: #000; --accent: red; --rounded-full: 1px; --s-1: 2px; --text-h1: 400 1px serif }')
    expect(Object.keys(values(readDesign('---\ncolors:\n  primary: red\n  new: blue\nrounded:\n  full: 3px\nspacing:\n  s-1: 4px\ntypography:\n  h1: { fontFamily: serif, fontSize: 2px }\n---\n', now)))).toEqual(['--primary', '--new', '--rounded-full', '--s-1', '--text-h1'])
  })
  it('of this repository is read whole', () => {
    const made = readDesign(readFileSync('../../DESIGN.md', 'utf8'))
    expect(made.name).toBe('forge-ui')
    expect(values(made)).toMatchObject({ '--color-desk': ['#c9d0c7', '#0d110f'], '--color-glass-ink': '#ece8d9', '--radius-plate': '3px', '--space-gap': '12px', '--type-body': '400 14px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', '--type-label-tracking': '0.07em' })
    expect(made.components['button-key'].backgroundColor).toBe('{colors.key}')
    expect(said(made)).toEqual(['typography says fontFeature, which a text style has no word for'])
  })
})

it('the YAML of such a file is read with what stands where', () => {
  const text = 'a: 1 # one\nb:\n  - x\n  - section: y\n    reason: "no \\"z\\""\nc: |\n  two\n  lines\nd: [1, "a, b", {e: f}]\n\'g h\': it\'\'s\n'
  const root = readYaml(text)
  expect(root.entries.map(({ key }) => key)).toEqual(['a', 'b', 'c', 'd', 'g h'])
  expect([textIn(root, 'a'), textIn(root, 'c')]).toEqual(['1', 'two\nlines'])
  const [, b, , d] = root.entries.map(({ value }) => value)
  expect(b.items[1].entries.map(({ key, value }) => [key, value.value])).toEqual([['section', 'y'], ['reason', 'no "z"']])
  expect(d.items[1].value).toBe('a, b')
  expect(text.slice(b.items[1].entries[1].value.start, b.items[1].entries[1].value.end)).toBe('"no \\"z\\""')
  expect(() => readYaml('a: 1\n\tb: 2')).toThrow('a tab')
  expect(() => readYaml('a: 1\nhello')).toThrow('Line 2 does not read')
})

const TOKENS = `:root {
  --accent: #2f5fd0; /* What can be pressed */
  --ink: #111111;
  --quiet: var(--ink);
  --white: #ffffff;
  --gap: calc(4px * 2);
  --space-4: 1rem;
  --radius: 8px;
  --old: red; /* @deprecated use --accent */
  --font-sans: Inter, "Segoe UI", sans-serif;
  --type-title: 650 28px/1.2 var(--font-sans); /* The name of a page */
  --type-title-tracking: -0.01em;
  --motion-quick: 200ms ease-out;
}
@media (prefers-color-scheme: dark) { :root { --ink: #eeeeee; --white: #000000; } }
`
async function open() {
  const made = await boardOf({ home: ['<p>Tea</p>', ''] }, {
    'shop/tokens.css': TOKENS,
    'shop/components.css': '.button { background: var(--accent); color: var(--white); border-radius: var(--radius); padding: 0 12px; font: var(--type-title) }\n',
    'shop/components/button.html': '<!doctype html>\n<html><head><link rel="stylesheet" href="../tokens.css" /><link rel="stylesheet" href="../components.css" /></head><body><button data-component="button" class="button">Buy</button></body></html>\n',
  })
  made.board.texts.set('components.json', JSON.stringify({ forge_design_components: 1, components: { button: { about: 'Does one thing.', use: 'For what changes something', avoid: 'For a link', status: 'ready' } } }))
  return made
}

describe('written from a board', () => {
  it('it has the tokens, the text styles and the components, with their words', async () => {
    const { board } = await open()
    expect(writeDesign({ tokens: tokensOf(board), name: 'Shop', description: 'Slow tea.', board, components: componentsOf(board) })).toBe(`---
version: alpha
name: Shop
description: Slow tea.
colors:
  accent: "#2f5fd0"
  light:
    ink: "#111111"
    quiet: "{colors.light.ink}"
    white: "#ffffff"
  dark:
    ink: "#eeeeee"
    quiet: "{colors.dark.ink}"
    white: "#000000"
typography:
  title:
    fontFamily: Inter, "Segoe UI", sans-serif
    fontSize: 28px
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: -0.01em
rounded:
  DEFAULT: 8px
spacing:
  gap: 8px
  4: 1rem
motion:
  quick:
    duration: 200ms
    timingFunction: ease-out
components:
  button:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.light.white}"
    typography: "{typography.title}"
    rounded: "{rounded.DEFAULT}"
    padding: 0 12px
---

# Design System: Shop

## Overview

Slow tea.

## Colors

- **accent** (#2f5fd0): What can be pressed

## Typography

- **title** (28px, 650): The name of a page

## Components

### Button

Does one thing.

- **Use it** for what changes something
- **Not** for a link
`)
  })
  it('it comes back to the same tokens', async () => {
    const { board } = await open()
    const tokens = tokensOf(board)
    const made = readDesign(writeDesign({ tokens, name: 'Shop', board, components: componentsOf(board) }), tokens)
    expect(made.problems).toEqual([])
    // What a file has no word for is written as what it comes to.
    expect(compare(tokens, made.tokens).flatMap(({ token, state }) => (state === 'same' ? [] : [[token.name, token.value]]))).toEqual([['--type-title', '650 28px/1.2 Inter, "Segoe UI", sans-serif'], ['--gap', '8px']])
  })
})

describe('brought up to date', () => {
  it('nothing changes where all is as it was', async () => {
    const { board } = await open()
    const all = { tokens: tokensOf(board), board, components: componentsOf(board) }
    const text = writeDesign({ ...all, name: 'Shop' })
    expect(updateDesign(text, all)).toEqual({ text, changed: [], added: [], gone: [] })
  })
  it('only the values change that are others, in the way the file has them, and what is new stands behind the others', () => {
    const file = `---
name: X
colors:
  ink: "light-dark(#111111, #eee)" # the text
  accent: '#2F5FD0'
  gone: red
rounded:
  md: 4px
---

# X

Words, with "colors:" in them.

\`\`\`yaml
typography:
  title:
    fontFamily: Inter
    fontSize: 1.5rem
\`\`\`
`
    const tokens = readCss(':root { --ink: #222; --accent: rgb(47 95 208); --fresh: #123456; --radius-md: 6px; --radius-lg: 12px; --space-1: 4px; --type-title: 700 24px/1.1 Inter; --type-body: 16px/1.5 Inter } @media (prefers-color-scheme: dark) { :root { --ink: #eeeeee; --fresh: #654321 } }')
    const made = updateDesign(file, { tokens })
    expect(made.text).toBe(`---
name: X
colors:
  ink: "light-dark(#222, #eee)" # the text
  accent: '#2F5FD0'
  gone: red
  fresh: "light-dark(#123456, #654321)"
rounded:
  md: 6px
  lg: 12px
spacing:
  1: 4px
---

# X

Words, with "colors:" in them.

\`\`\`yaml
typography:
  title:
    fontFamily: Inter
    fontSize: 1.5rem
    fontWeight: 700
    lineHeight: 1.1
  body:
    fontFamily: Inter
    fontSize: 16px
    lineHeight: 1.5
\`\`\`
`)
    expect(made).toMatchObject({ changed: ['--ink', '--radius-md', '--type-title'], added: ['--fresh', '--radius-lg', '--space-1', '--type-body'], gone: ['colors.gone'] })
    expect(updateDesign(made.text, { tokens }).text).toBe(made.text)
  })
  it('light and dark stay in their groups', () => {
    const tokens = readCss(':root { --surface: #ffffff; --new: #010101; --plain: #333333 } .dark { --surface: #000000; --new: #fefefe }')
    expect(updateDesign('---\ncolors:\n  plain: "#333"\n  light:\n    surface: "#FAFDF7"\n  dark:\n    surface: "#000"\n---\nText\n', { tokens }).text).toBe('---\ncolors:\n  plain: "#333"\n  light:\n    surface: "#ffffff"\n    new: "#010101"\n  dark:\n    surface: "#000"\n    new: "#fefefe"\n---\nText\n')
  })
  it('a file without tokens gets them at its top', () => {
    expect(updateDesign('# Shop\n\nWords.\n', { tokens: readCss(':root { --accent: red }') }).text).toBe('---\nversion: alpha\ncolors:\n  accent: "red"\n---\n\n# Shop\n\nWords.\n')
  })
  it('this repository’s own stays as it is with the tokens that it says', () => {
    const text = readFileSync('../../DESIGN.md', 'utf8')
    const css = readDesign(text).tokens.map(({ name, value, modes }) => `${name}: ${modes.dark ? `light-dark(${value}, ${modes.dark})` : value};`).join('\n')
    const made = updateDesign(text, { tokens: readCss(`:root { ${css} }`) })
    expect(made).toEqual({ text, changed: [], added: [], gone: [] })
    const other = updateDesign(text, { tokens: readCss(`:root { ${css.replace('#c9d0c7', '#ffffff')} }`) })
    expect(other.text).toBe(text.replace('light-dark(#c9d0c7, #0d110f)', 'light-dark(#ffffff, #0d110f)'))
  })
})
