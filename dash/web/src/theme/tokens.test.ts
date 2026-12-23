// @vitest-environment node
// The theme's rules, checked on the sources: the CSS variables are what tokens.json gives, every colour
// comes from a token, no part uses a stock Tailwind or shadcn colour, and text meets WCAG AA in both
// themes.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { cn } from '@/lib/utils'
import { render, renderKit } from '../../scripts/tokens.mjs'
import { lowPairs } from './contrast'
import { BUILT_IN, colours } from './palettes'
import tokens from './tokens.json'

const WEB = fileURLToPath(new URL('../..', import.meta.url))

function walk(dir: string): string[] {
  return readdirSync(join(WEB, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

// The page's own sources: code, styles and the static files next to them. tokens.css is generated from
// tokens.json, which is where colours live. src/extensions tests the built-in extensions, such as Design, whose
// boards have colours of their own.
const SOURCES = [...walk('src'), ...walk('public'), 'index.html']
  .filter((path) => /\.(tsx?|css|html|js)$/.test(path))
  .filter((path) => !path.endsWith('tokens.css') && !path.startsWith('src/extensions'))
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

  it("the extensions' kit has the same tokens (npm run tokens writes them)", () => {
    expect(readFileSync(join(WEB, '../internal/extensions/kit/forge-kit-tokens.css'), 'utf8')).toBe(renderKit(tokens))
  })

  it('has every colour in both themes', () => {
    for (const token of tokens.color.tokens) {
      expect(token.value.dark, token.name).toBeTruthy()
      expect(token.value.light, token.name).toBeTruthy()
    }
  })
})

describe('the names of the tokens', () => {
  // A name that cn (lib/utils.ts) does not know stays beside the one that should replace it, and the order of the
  // stylesheet says which of the two is seen.
  it('are all known where classes are merged', () => {
    const css = render(tokens)
    const names = (pattern: RegExp) => [...new Set([...css.matchAll(pattern)].map((found) => found[1]!))]
    const both = (first: string, second: string) => (cn(first, second) === second ? [] : [`${first} beside ${second}`])
    expect([
      ...names(/--radius-([\w-]+):/g).flatMap((name) => both(`rounded-${name}`, 'rounded-full')),
      ...names(/--shadow-([\w-]+):/g).flatMap((name) => both(`shadow-${name}`, 'shadow-none')),
      ...names(/--spacing-([\w-]+):/g).flatMap((name) => both(`h-${name}`, 'h-auto')),
      ...names(/--text-(\w+):/g).flatMap((name) => both(`text-${name}`, 'text-[14px]')),
      ...names(/@utility ([\w-]+)/g).flatMap((name) => both(name, name === 'mono-meta' ? 'mono-value' : 'mono-meta')),
    ]).toEqual([])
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

describe('one look for one thing', () => {
  const tested = (path: string) => /\.test\.tsx?$/.test(path)

  // Amber beats, and says that something is at work now. A notice says what happened: a remark is hollow amber.
  it('no notice has the lamp of what is at work', () => {
    expect(offenders(/data: \{ lamp: [^}]*(?<!hollow-)amber'/g, tested)).toEqual([])
  })

  it('no field that filters is made by hand: SearchField is it, but for the small ones in the heads of a table', () => {
    expect(offenders(/type="search"/g, (path) => tested(path) || /\/(?:search-field|data-grid)\.tsx$/.test(path))).toEqual([])
  })

  // On a fine screen a box of one pixel is one dot thick at one place and two at the next. A border is one everywhere.
  it('a line between two things is a border and no box', () => {
    expect(offenders(/(?<![\w-])[hw]-px(?![\w-])/g, tested)).toEqual([])
  })
})

describe('contrast', () => {
  for (const theme of BUILT_IN) {
    for (const mode of ['dark', 'light'] as const) {
      it(`body text and labels meet WCAG AA (4.5:1) in ${theme.name}, ${mode}`, () => {
        const low = lowPairs(colours(theme, mode)).map(({ text, ground, ratio }) => `${text} on ${ground}: ${ratio.toFixed(2)}`)
        expect(low).toEqual([])
      })
    }
  }
})
