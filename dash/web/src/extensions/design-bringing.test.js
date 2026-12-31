// Tokens brought into a board of Design from elsewhere and given away: CSS, Tailwind, Sass, design tokens; what is new, changed or
// clashes; and all of it taken in one step.
import { beforeEach, describe, expect, it } from 'vitest'
import { compare, formOf, give, GIVES, readTokens, takeIn } from '../../../internal/extensions/builtin/design/doc/bringing.js'
import { readConfig, toConfig, toTheme } from '../../../internal/extensions/builtin/design/doc/tailwind.js'
import { readCss, tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { boardOf } from './drawn-frame.js'

const TOKENS = `:root {
  --accent: #2f5fd0; /* What can be pressed */
  --gap: 8px;
  --bare: 222 84% 5%;
}

.dark {
  --accent: #88aaff;
}
`
let board
let project
const now = () => tokensOf(board)
const change = (work) => board.change('Bring in tokens', 'person', work)
const sheet = () => project.text('shop/tokens.css')
const values = ({ tokens }) => Object.fromEntries(tokens.map(({ name, value }) => [name, value]))
const said = ({ problems }) => problems.map(({ where, text }) => `${where} ${text}`)

beforeEach(async () => {
  ;({ board, project } = await boardOf({ home: ['<p>Tea</p>', '      p { color: hsl(var(--bare)); }\n'] }, { 'shop/tokens.css': TOKENS }))
})

describe('a config of Tailwind 3', () => {
  const CONFIG = `const defaultTheme = require('tailwindcss/defaultTheme')
const brand = { 500: '#2f5fd0', "600": "#2448a0" } // ours
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx}'],
  theme: {
    screens: { sm: '640px' },
    extend: {
      colors: { brand, border: 'hsl(var(--border) / <alpha-value>)', card: { DEFAULT: "rgb(1 2 3)", foreground: 'white' }, sum: withOpacity('--x'), ...defaultTheme.colors, text: ({ theme }) => theme('colors.x') },
      spacing: { 18: '4.5rem', 1.5: '6px' },
      borderRadius: { lg: \`var(--radius)\`, md: 'calc(var(--radius) - 2px)' },
      fontFamily: { sans: ['Inter', 'Open Sans', ...defaultTheme.fontFamily.sans], mono: 'monospace' },
      fontSize: { sm: ['14px', '20px'], title: ['28px', { lineHeight: '1.2', letterSpacing: '-0.01em', fontWeight: 650 }], xs: '12px' },
      boxShadow: { card: ['0 1px 2px rgb(0 0 0 / 0.1)', '0 0 1px red'] },
      keyframes: { spin: { to: { transform: 'rotate(1turn)' } } },
      container: { center: true },
    },
  },
  plugins: [require('x')({ a: 1 }), function ({ addBase }) { addBase({ a: 1 }) }],
}
`
  it('is read as it stands, and what only running it would tell is told', () => {
    const made = readTokens([{ name: 'tailwind.config.js', text: CONFIG }])
    expect(made.form).toBe('tailwind')
    expect(values(made)).toEqual({
      '--color-brand-500': '#2f5fd0', '--color-brand-600': '#2448a0', '--color-border': 'hsl(var(--border))', '--color-card': 'rgb(1 2 3)', '--color-card-foreground': 'white',
      '--spacing-18': '4.5rem', '--spacing-1-5': '6px', '--radius-lg': 'var(--radius)', '--radius-md': 'calc(var(--radius) - 2px)', '--font-sans': 'Inter, "Open Sans"', '--font-mono': 'monospace',
      '--text-sm': '14px', '--text-sm--line-height': '20px', '--text-title': '28px', '--text-title--line-height': '1.2', '--text-title--letter-spacing': '-0.01em', '--text-title--font-weight': '650', '--text-xs': '12px', '--shadow-card': '0 1px 2px rgb(0 0 0 / 0.1), 0 0 1px red',
    })
    expect(said(made)).toEqual(["colors.sum is withOpacity('--x'), which only running the config would tell", 'colors is defaultTheme.colors, which only running the config would tell', "colors.text is ({ theme }) => theme('colors.x'), which only running the config would tell", 'keyframes has no tokens of a board in it'])
  })
  it.each([
    ["export default { theme: { extend: { colors: { a: '#fff' } } } } satisfies Config", '--color-a'], ["import type { Config } from 'tailwindcss'\nconst config: Config = { theme: { colors: { a: '#fff' } } }\nexport default config", '--color-a'],
    ["module.exports = withMT({ theme: { colors: { a: '#fff' } } })", '--color-a'], ["colors: { a: '#fff' },", '--color-a'], ["{ extend: { spacing: { a: '1px' } } }", '--spacing-a'],
  ])('is read from %s', (text, name) => {
    expect(Object.keys(values(readTokens([{ text }])))).toEqual([name])
  })
  it('that is broken says where', () => {
    expect(() => readConfig("module.exports = {\n  a: 'b,\n}")).toThrow('line 3')
    expect(() => readConfig('module.exports = {\n  a: 1\n  b: 2\n}')).toThrow('line 3')
  })
})

it('the variables of Sass are read, and what only Sass counts is told', () => {
  const made = readTokens([{ text: '// $no: 1px;\n$accent: #2f5fd0 !default;\n$space: (\n  "small": 8px,\n  large: $gap_big,\n);\n$gap_big: 16px;\n$dark: map-get($all, dark);\n$sum: percentage(0.2);\n$soft: rgba(0, 0, 0, 0.1);\n.a { $in: 2px; color: $accent; }\n' }])
  expect(made.form).toBe('scss')
  expect(values(made)).toEqual({ '--accent': '#2f5fd0', '--space-small': '8px', '--space-large': 'var(--gap-big)', '--gap-big': '16px', '--soft': 'rgba(0, 0, 0, 0.1)' }) // one within a rule is that one's own
  expect(said(made)).toEqual(['$dark is map-get($all, dark), which only Sass can count', '$sum is percentage(0.2), which only Sass can count'])
})

it('a sum of Sass, and a colour that it changes, are said as CSS says them', () => {
  const of = (value) => {
    const { tokens, problems } = readTokens([{ name: 'a.scss', text: `$a: ${value};` }])
    return problems.length ? null : tokens[0].value
  }
  const sums = { '$spacer * .5': 'calc(var(--spacer) * .5)', '($gutter/2)': 'calc(var(--gutter) / 2)', '$a+$b * 2': 'calc(var(--a) + var(--b) * 2)', 'math.div($gap, 3)': 'calc(var(--gap) / 3)', '-$gap': 'calc(-1 * var(--gap))', '4px * 3': 'calc(4px * 3)' }
  expect(Object.keys(sums).map(of)).toEqual(Object.values(sums))
  // A size with its line height is no sum, nor are two lengths, nor a name with a line in it.
  expect(['12px/1.5', '4px 8px', '$gap-small', '0 -4px 2px #000'].map(of)).toEqual(['12px/1.5', '4px 8px', 'var(--gap-small)', '0 -4px 2px #000'])
  expect(['darken($c, 8%)', 'lighten(#b4532a, 30%)', 'rgba($c, .5)', 'mix($a, $b)', 'tint-color($c, 80%)', 'shade-color($c, 20%)', 'darken(mix($a, $b, 20%), 5%)'].map(of)).toEqual([
    'hsl(from var(--c) h s calc(l - 8))', 'hsl(from #b4532a h s calc(l + 30))', 'rgb(from var(--c) r g b / .5)', 'color-mix(in srgb, var(--a) 50%, var(--b))', 'color-mix(in srgb, white 80%, var(--c))', 'color-mix(in srgb, black 20%, var(--c))', 'hsl(from color-mix(in srgb, var(--a) 20%, var(--b)) h s calc(l - 5))',
  ])
  expect(['darken($c, $n)', 'darken(map-get($m, a), 5%)', '$a + "x"'].map(of)).toEqual([null, null, null])
})

it('Less has them with another sign, and either may say custom properties for the root as well', () => {
  const less = readTokens([{ name: 'theme.less', text: '@import "x";\n@primary: #1890ff;\n@link: @primary; // it\n@soft: fade(@primary, 20%);\n@odd: spin(@primary, 20);\n@font: ~"Inter, sans-serif";\n@media (min-width: 3px) { a { color: red } }\n:root { --p: @primary }\n' }])
  expect(values(less)).toEqual({ '--primary': '#1890ff', '--link': 'var(--primary)', '--soft': 'rgb(from var(--primary) r g b / 20%)', '--font': 'Inter, sans-serif', '--p': 'var(--primary)' })
  expect(said(less)).toEqual(['@odd is spin(@primary, 20), which only Less can count'])
  expect(values(readTokens([{ name: 'a.scss', text: '$blue: #2f5fd0;\n@mixin card(\n  $pad: 4px\n) { a: b }\n:root {\n  --accent: #{$blue}; // it\n  --gap: 8px;\n}\n.dark { --gap: 4px }' }]))).toEqual({ '--blue': '#2f5fd0', '--accent': 'var(--blue)', '--gap': '8px' })
})

it('a text is known by its words where it has no name', () => {
  const of = (text, name) => formOf({ text, name })
  expect([of('--a: 1px;'), of(':root { --a: 1px }'), of('$a: 1px;'), of('{"a": {"$value": 1}}'), of('{ colors: {} }'), of('---\nname: A\n---\n'), of('Hello')]).toEqual(['css', 'css', 'scss', 'dtcg', 'tailwind', 'design', null])
  expect([of('', 'a.tokens'), of('', 'a.resolver.json'), of('', 'tokens.scss'), of('', 'tailwind.config.ts'), of('', 'DESIGN.md')]).toEqual(['dtcg', 'dtcg', 'scss', 'tailwind', 'design'])
  expect([of('{"colors": {"ink": "#111"}}', 'theme.json'), of('{"colors": {"ink": {"$value": "#111"}}}', 'theme.json')]).toEqual(['tailwind', 'dtcg'])
  expect(() => readTokens([{ name: 'a.txt', text: 'Hello' }])).toThrow('a.txt holds no tokens')
  expect(() => readTokens([{ name: 'a.css', text: '.a { color: red }' }])).toThrow('There are no tokens in it')
})

describe('what comes', () => {
  const COMING = '--accent: #2F5FD0;\n--gap: 12px; /* Between cards */\n--bare: hsl(222 84% 5%);\n--fresh: var(--accent);\n--lost: var(--nowhere);\n--round: var(--round-2);\n--round-2: var(--round);'
  it('is held against what is there', () => {
    const rows = compare(now(), readTokens([{ text: COMING }]).tokens)
    expect(rows.map(({ token, state, why }) => [token.name, state, why])).toEqual([
      ['--accent', 'same', null], ['--gap', 'changed', null], ['--bare', 'same', null], ['--fresh', 'new', null], ['--lost', 'clash', 'it is made of --nowhere, which is not there'],
      ['--round', 'clash', 'it would be made of itself'], ['--round-2', 'clash', 'it would be made of itself'],
    ])
  })
  it('for another kind of thing under a name that is there clashes', () => {
    expect(compare(now(), readTokens([{ text: '--accent: 16px; --gap: 1rem' }]).tokens).map(({ state }) => state)).toEqual(['clash', 'changed'])
  })
  it('is taken in one step, with its modes and its words, in the form that is there', async () => {
    const coming = readTokens([{ text: ':root { --accent: #111111; --gap: 12px; /* Between cards */ --bare: #ffffff; --new-1: red; /* One */ --new-2: var(--new-1); /* @deprecated use --new-1 */ }\n@media (prefers-color-scheme: dark) { :root { --accent: #222222; --new-1: blue; --new-2: 0; --gap: 12px } }\n:root[data-density="compact"] { --gap: 4px; --new-1: green }' }])
    await change((draft) => takeIn(draft, compare(tokensOf(board), coming.tokens)))
    expect(sheet()).toBe(`:root {
  --accent: #111111; /* What can be pressed */
  --gap: 12px; /* Between cards */
  --bare: 222 0% 100%;
  --new-1: red; /* One */
  --new-2: var(--new-1); /* @deprecated use --new-1 */
}

.dark {
  --accent: #222222;
  --new-1: blue;
  --new-2: 0;
}

:root[data-density="compact"] {
  --new-1: green;
  --gap: 4px;
}
`)
    expect(compare(now(), coming.tokens).every(({ state }) => state === 'same')).toBe(true)
    await board.undo()
    expect(sheet()).toBe(TOKENS)
  })
  it('may be a part of it, onto a board that has no tokens yet', async () => {
    ;({ board, project } = await boardOf({ home: ['<p>Tea</p>', ''] }, { 'shop/tokens.css': '' }))
    const rows = compare(now(), readTokens([{ text: '--a: 1px; --b: 2px' }]).tokens)
    await change((draft) => takeIn(draft, rows.filter(({ token }) => token.name === '--b')))
    expect(now().list.map(({ name }) => name)).toEqual(['--b'])
  })
})

describe('given away', () => {
  const SHEET = `:root { --accent: #2f5fd0; --color-ink: #111; --bare: 0 0% 100%; --radius: 8px; --radius-lg: 12px; --space-4: 16px; --font-sans: Inter, sans-serif; --type-title: 650 28px/1.2 var(--font-sans); --type-title-tracking: -0.01em; --quick: 200ms; --z: 3 }
.dark { --accent: #88aaff; }`
  it('to Tailwind 4 a theme has the classes use the variables', () => {
    const theme = toTheme(readCss(SHEET))
    expect(theme).toContain('@theme inline {\n  --color-accent: var(--accent);\n')
    expect(theme).toContain('  --spacing-4: var(--space-4);\n')
    expect(theme).toContain('  --text-title: 28px;\n  --text-title--line-height: 1.2;\n  --text-title--letter-spacing: var(--type-title-tracking);\n  --text-title--font-weight: 650;\n')
    expect(theme).toContain('@theme {\n  --color-ink: #111;\n  --radius: 8px;\n  --radius-lg: 12px;\n  --font-sans: Inter, sans-serif;\n}')
    // Both read together say the same as the board.
    const both = readCss(`${theme}\n${SHEET}`)
    expect(both.list.find(({ name }) => name === '--color-accent').shows).toBe('#2f5fd0')
    expect(both.dark).toBe('.dark')
  })
  it('to Tailwind 3 a config does, and it reads back', () => {
    const config = toConfig(readCss(`${SHEET} .a { color: hsl(var(--bare)) }`))
    expect(readConfig(config).theme.extend).toEqual({
      colors: { accent: 'var(--accent)', ink: 'var(--color-ink)', bare: 'hsl(var(--bare) / <alpha-value>)' }, borderRadius: { DEFAULT: 'var(--radius)', lg: 'var(--radius-lg)' }, spacing: { 4: 'var(--space-4)' }, fontFamily: { sans: 'var(--font-sans)' },
      transitionDuration: { quick: 'var(--quick)' }, fontSize: { title: ['28px', { lineHeight: '1.2', letterSpacing: 'var(--type-title-tracking)', fontWeight: '650' }] },
    })
  })
  it('in each of the forms, and all but Figma’s say the same of a token when they are read again', () => {
    for (const { id } of GIVES) {
      const { files } = give(id, { tokens: now(), board, name: 'Shop' })
      expect(files.length).toBeGreaterThan(0)
      if (/^(css|dtcg|files|design)$/.test(id)) expect(compare(now(), readTokens(files, now()).tokens).map(({ state }) => state)).toEqual(now().list.map(() => 'same'))
      else expect(files.every(({ text }) => text.trim())).toBe(true)
    }
  })
})
