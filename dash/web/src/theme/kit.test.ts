// @vitest-environment node
// The extensions' kit (#363) against the app's theme: the variables its stylesheet defines are the ones
// the app sends a frame (both ways), its parts use no variable that is not one of them, and the text
// it puts on a ground meets WCAG AA in every built-in theme, dark and light, whatever emphasis a theme
// chose.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { KIT_COUNTS, kitTokenNames } from '../../scripts/tokens.mjs'
import { FRAME_TOKENS } from '@/lib/bridge-theme'
import { contrast } from './contrast'
import { BUILT_IN, colours, EMPHASIS, type Mode } from './palettes'
import tokens from './tokens.json'

const kit = (name: string) => readFileSync(fileURLToPath(new URL(`../../../internal/extensions/kit/${name}`, import.meta.url)), 'utf8')
const CSS = kit('forge-kit.css')
const SOURCES = { 'forge-kit.css': CSS, 'elements.js': kit('elements.js'), 'gallery.js': kit('gallery.js') }

interface Rule {
  selector: string
  decls: Record<string, string>
}

function rules(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...text.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].trim(),
    decls: Object.fromEntries(
      m[2]
        .split(';')
        .map((d) => d.split(':').map((s) => s.trim()))
        .filter((d) => d.length >= 2 && d[0])
        .map(([k, ...v]) => [k, v.join(':')]),
    ),
  }))
}

// The token a declaration's value names, when it is one var(--fd-x).
const token = (value: string | undefined) => /^var\(--fd-([a-z0-9-]+)\)$/.exec(value?.trim() ?? '')?.[1]

describe("the kit's tokens", () => {
  it('are the ones the app sends a frame, both ways', () => {
    expect(new Set(kitTokenNames(tokens))).toEqual(new Set(FRAME_TOKENS))
  })

  it('are the only variables its parts use, with what the page counts and the kit sets itself', () => {
    const own = Object.values(SOURCES).flatMap((text) => [...text.matchAll(/^\s*--fd-([a-z0-9-]+):/gm)].map((m) => m[1]))
    const defined = new Set([...kitTokenNames(tokens), ...KIT_COUNTS, ...own])
    for (const [file, text] of Object.entries(SOURCES)) {
      for (const m of text.matchAll(/var\(--fd-([a-z0-9-]+)/g)) {
        expect(defined.has(m[1]), `${file} uses --fd-${m[1]}`).toBe(true)
      }
    }
  })

  it('carry no colour of their own: every colour is a token', () => {
    for (const [file, text] of Object.entries(SOURCES)) {
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
      expect(code.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/gi) ?? [], file).toEqual([])
    }
  })
})

// The grounds a rule's text sits on when the rule sets none: the part's own ground, else the page's. A row under the pointer
// has a little ink over its ground, less than --fd-module-2 has, and a small tile as much as that.
function groundOf(rule: Rule, all: Rule[]): string {
  const own = token(rule.decls.background)
  if (own) return own === 'row-hover' || own === 'chip' ? 'module-2' : own
  const part = rule.selector.split(/[\s>]/)[0].replace(/\[.*$/, '')
  const parent = all.find((r) => r.selector === part && token(r.decls.background))
  return parent ? token(parent.decls.background)! : 'module'
}

// A palette with an emphasis choice made: its variables are the tokens the option names. Each option of
// each emphasis is tried, the others at their default.
function withEmphasis(palette: Record<string, string>): [string, Record<string, string>][] {
  const resolve = (vars: Record<string, string>) =>
    Object.fromEntries(Object.entries(vars).flatMap(([name, value]) => (token(value) && palette[token(value)!] ? [[name, palette[token(value)!]]] : [])))
  const defaults = Object.assign({}, ...EMPHASIS.map((e) => resolve(e.options[e.default].vars))) as Record<string, string>
  return EMPHASIS.flatMap((e) => Object.entries(e.options).map(([id, option]): [string, Record<string, string>] => [`${e.name} ${id}`, { ...palette, ...defaults, ...resolve(option.vars) }]))
}

describe("the kit's text", () => {
  const all = rules(CSS)
  // Text rules: those that set a colour, but the lamps (their colour is the glow's).
  const pairs = all
    .filter((r) => token(r.decls.color) && !r.selector.includes('fd-lamp') && !r.selector.includes('::selection'))
    .map((r) => ({ selector: r.selector, text: token(r.decls.color)!, ground: groundOf(r, all) }))
    // A row picked in a list, and the key's disabled face on the page.
    .concat([
      { selector: 'fd-list current row', text: 'ink-strong', ground: 'module-2' },
      { selector: 'fd-list current row meta', text: 'muted', ground: 'module-2' },
    ])

  it('has text rules to check', () => {
    expect(pairs.length).toBeGreaterThan(20)
  })

  for (const theme of BUILT_IN) {
    for (const mode of ['dark', 'light'] as Mode[]) {
      it(`meets WCAG AA (4.5:1) in ${theme.name}, ${mode}`, () => {
        const low = new Set<string>()
        for (const [choice, palette] of withEmphasis(colours(theme, mode))) {
          for (const p of pairs) {
            const ratio = contrast(palette[p.text] ?? '', palette[p.ground] ?? '')
            if (ratio !== null && ratio < 4.5) low.add(`${p.selector}: ${p.text} on ${p.ground} ${ratio.toFixed(2)} (${choice})`)
          }
        }
        expect([...low]).toEqual([])
      })
    }
  }
})
