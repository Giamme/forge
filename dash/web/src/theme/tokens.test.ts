// @vitest-environment node
// The theme's rules, checked on the sources: the CSS variables are what tokens.json gives, every colour
// comes from a token, no part uses a stock Tailwind or shadcn colour, and text meets WCAG AA in both
// themes.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { render } from '../../scripts/tokens.mjs'
import tokens from './tokens.json'

const WEB = fileURLToPath(new URL('../..', import.meta.url))

function walk(dir: string): string[] {
  return readdirSync(join(WEB, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

// The page's own sources: code, styles and the static files next to them. tokens.css is generated from
// tokens.json, which is where colours live.
const SOURCES = [...walk('src'), ...walk('public'), 'index.html']
  .filter((path) => /\.(tsx?|css|html|js)$/.test(path))
  .filter((path) => !path.endsWith('tokens.css'))
  .map((path) => ({ path: relative(WEB, join(WEB, path)), text: readFileSync(join(WEB, path), 'utf8') }))

// Comments may name issues (#309) and colours; only code counts.
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '')
}

function offenders(pattern: RegExp, skip: (path: string) => boolean = () => false): string[] {
  return SOURCES.filter(({ path }) => !skip(path)).flatMap(({ path, text }) =>
    [...code(text).matchAll(pattern)].map((m) => `${path}: ${m[0]}`),
  )
}

describe('tokens', () => {
  it('tokens.css is what tokens.json gives (npm run tokens writes it)', () => {
    expect(readFileSync(join(WEB, 'src/theme/tokens.css'), 'utf8')).toBe(render(tokens))
  })

  it('has every colour in both themes', () => {
    for (const token of tokens.color.tokens) {
      expect(token.value.dark, token.name).toBeTruthy()
      expect(token.value.light, token.name).toBeTruthy()
    }
  })
})

describe('colours come from the tokens', () => {
  it('no hex colour outside the token file', () => {
    expect(offenders(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi, (path) => path.endsWith('.svg'))).toEqual([])
  })

  it('no colour function outside the token file', () => {
    expect(offenders(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi)).toEqual([])
  })

  it('no stock Tailwind or shadcn palette colour in a class', () => {
    const palette =
      'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black'
    const prefixes = 'bg|text|border|ring|outline|fill|stroke|from|via|to|accent|caret|decoration|divide|placeholder|shadow'
    const pattern = new RegExp(`(?<![\\w-])(?:[a-z-]+:)*(?:${prefixes})-(?:${palette})(?:-\\d{2,3})?(?![\\w-])`, 'g')
    expect(offenders(pattern, (path) => !/\.(tsx?|html)$/.test(path))).toEqual([])
  })
})

// WCAG 2 contrast: (L1 + 0.05) / (L2 + 0.05) over relative luminance.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const COLOURS = Object.fromEntries(tokens.color.tokens.map((t) => [t.name, t.value])) as Record<string, { dark: string; light: string }>

// Where each kind of text sits.
const GROUNDS = ['desk', 'module', 'module-2', 'panel-head', 'key', 'key-hover', 'field']
const PAIRS: [string, string][] = [
  ...['ink-strong', 'ink', 'ink-2', 'muted'].flatMap((text) => GROUNDS.map((ground): [string, string] => [text, ground])),
  ...['alert-ink', 'warn-ink'].flatMap((text) =>
    ['desk', 'module', 'module-2', 'panel-head', 'key', 'field'].map((ground): [string, string] => [text, ground]),
  ),
  ...['sev-p0', 'sev-p1', 'sev-p2', 'sev-p3'].flatMap((text) => ['module', 'module-2', 'key'].map((ground): [string, string] => [text, ground])),
  ['plate-ink', 'plate'],
  ['route-ink', 'route'],
  ['glass-ink', 'glass'],
  ['glass-dim', 'glass'],
  // A terminal's colours on its glass; ANSI black is mostly a background there.
  ...['red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']
    .flatMap((hue) => [`term-${hue}`, `term-bright-${hue}`])
    .concat('term-bright-black')
    .map((text): [string, string] => [text, 'glass']),
  ['add-ink', 'add'],
  ['del-ink', 'del'],
  // A warning banner (components/banner.tsx): its title, text and detail on the amber wash.
  ...['warn-ink', 'ink-strong', 'ink', 'ink-2'].map((text): [string, string] => [text, 'warn-wash']),
]

describe('contrast', () => {
  for (const theme of ['dark', 'light'] as const) {
    it(`body text and labels meet WCAG AA (4.5:1) in the ${theme} theme`, () => {
      const low = PAIRS.map(([text, ground]) => ({ text, ground, ratio: contrast(COLOURS[text][theme], COLOURS[ground][theme]) }))
        .filter(({ ratio }) => ratio < 4.5)
        .map(({ text, ground, ratio }) => `${text} on ${ground}: ${ratio.toFixed(2)}`)
      expect(low).toEqual([])
    })
  }
})
