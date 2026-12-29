// Writes src/theme/tokens.css from src/theme/tokens.json, the component library's tokens: the one place
// a colour is written down. `node scripts/tokens.mjs` writes the file; `--check` fails if it is stale.
//
// Forge's tokens become --fd-<name> variables, dark by default, light under [data-theme=light] or
// under prefers-color-scheme: light when no theme is chosen ("system"). shadcn's theme variables and
// Tailwind's theme map onto them, so shadcn parts and Tailwind utilities take the Forge look.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const json = fileURLToPath(new URL('../src/theme/tokens.json', import.meta.url))
const css = fileURLToPath(new URL('../src/theme/tokens.css', import.meta.url))
// The extensions' kit (#363) gets its own: the same variables, as a frame starts with them before its
// hello brings the theme the app shows, and the type styles as classes.
const kitCss = fileURLToPath(new URL('../../internal/extensions/kit/forge-kit-tokens.css', import.meta.url))

// Where the app finds a font file the tokens name: one of its own (src/theme/fonts, made by scripts/fonts.py), or
// forge-ui's, by its alias in vite.config.ts.
const fontFile = (file) => (file.startsWith('@') ? file : `@/theme/${file}`)

// shadcn's theme variables, from the component library's README.
export const SHADCN = {
  background: 'desk',
  foreground: 'ink-2',
  card: 'module',
  'card-foreground': 'ink',
  popover: 'module-2',
  'popover-foreground': 'ink-strong',
  primary: 'route',
  'primary-foreground': 'route-ink',
  secondary: 'key',
  'secondary-foreground': 'ink',
  muted: 'module-2',
  'muted-foreground': 'muted',
  accent: 'key-hover',
  'accent-foreground': 'ink-strong',
  destructive: 'lamp-red',
  border: 'rule',
  input: 'rule-2',
  ring: 'route',
  sidebar: 'desk',
  'sidebar-foreground': 'ink-2',
  'sidebar-primary': 'route',
  'sidebar-primary-foreground': 'route-ink',
  'sidebar-accent': 'key',
  'sidebar-accent-foreground': 'ink-strong',
  'sidebar-border': 'rule',
  'sidebar-ring': 'route',
}

// Forge's `muted` is a text colour, shadcn's `muted` a surface. Tailwind keeps shadcn's meaning
// (bg-muted is module-2); Forge's muted text is text-muted-foreground.
const SHADOWED = new Set(['muted'])

// shadcn parts use these radius names; they take the nearest Forge radius.
const RADIUS_ALIASES = { sm: 'radius-small', md: 'radius-key', lg: 'radius-panel', xl: 'radius-panel' }

// The styles of one line stand beside an icon, a lamp or a count, or in a key, by the middle of their line. A browser takes
// what a face needs above and below its baseline in whole dots of the screen, and halves the room that is left over
// downwards: under the interface size's zoom the words stood up to 1.3 dots too high. So their line is what the face needs
// and an even number of dots more, the nearest to the token's. What a face needs, of its size, is in its file (Inter,
// JetBrains Mono); another face that a theme brings stands as well as it did.
const NEEDS = { sans: [0.96875, 0.2412], mono: [1.02, 0.3] }
const ONE_LINE = new Set(['text-panel', 'text-item', 'text-row', 'label-key', 'label-plate', 'label-small', 'mono-readout', 'mono-value', 'mono-meta', 'mono-code'])
function lineOf(style, group) {
  const line = `var(--fd-${style.name}-line)`
  // A text's line is told to what stands in it, whose sizes are others: a share of the size, no sum of dots.
  if (style.name === 'text-body') return `calc(${line} - var(--fd-line-less))`
  if (!ONE_LINE.has(style.name)) return line
  const [above, below] = NEEDS[style.family ?? group.family]
  const dots = (size) => `round(${size}, var(--fd-dot))`
  // The last bit is for the browser's own sum of these, which can come out a hair below the whole dots.
  return `calc(${dots(`${above}em`)} + ${dots(`${below}em`)} + 2 * ${dots(`max(0em, (${line} - ${+(above + below).toFixed(4)}) * 0.5em)`)} + 0.05px)`
}

// dotVars say how large a dot of the screen is at the interface size of now, usual where the page has not said it, and what
// a text's line gives up there to come out even at 12, 13 and 14 px. At 90%, the usual size, and at 110% it needs that; at
// the others 1.45 is right as it is.
const dotVars = (usual) => {
  const zoom = `var(--fd-zoom, ${usual})`
  const less = [[0.055, 0.9], [0.08, 1.1]].map(([part, at]) => `${part} * max(0, 1 - 50 * max(${zoom} - ${at}, ${at} - ${zoom}))`)
  return [`--fd-dot: calc(1px / ${zoom});`, `--fd-line-less: calc(${less.join(' + ')});`]
}

export function render(tokens) {
  const colors = tokens.color.tokens
  const out = []
  const line = (s = '') => out.push(s)
  const block = (selector, body) => {
    line(`${selector} {`)
    for (const b of body) line(`  ${b}`)
    line('}')
  }
  const palette = (theme) => [`color-scheme: ${theme};`, ...colors.map((c) => `--fd-${c.name}: ${c.value[theme]};`)]

  line('/* Generated from tokens.json by scripts/tokens.mjs. Do not edit: change tokens.json and run `npm run tokens`.')
  line('   This is the only stylesheet with colour values. Forge tokens are --fd-<name>; shadcn\'s variables and')
  line('   Tailwind\'s theme below point at them. */')
  line()
  for (const font of tokens.type.fonts) {
    block('@font-face', [
      `font-family: "${font.family}";`,
      `src: url("${fontFile(font.file)}") format("woff2");`,
      `font-weight: ${font.weight};`,
      'font-style: normal;',
      'font-display: swap;',
    ])
  }
  line()
  line('/* Dark is the default; light when chosen, or when the system is light and no theme is chosen. An')
  line('   element with its own data-theme (the gallery shows both themes side by side) takes that theme. */')
  block(':root,\n[data-theme="dark"]', palette('dark'))
  line('@media (prefers-color-scheme: light) {')
  line('  :root:not([data-theme="dark"]) {')
  for (const b of palette('light')) line(`    ${b}`)
  line('  }')
  line('}')
  block('[data-theme="light"]', palette('light'))
  line()
  const families = tokens.type.families
  const rest = [
    ...Object.entries(families).map(([name, value]) => `--fd-font-${name}: ${value};`),
    ...tokens.spacing.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    ...tokens.radius.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    ...tokens.shadow.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    ...tokens.size.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    ...tokens.motion.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    // Each type style is a set of variables a theme may change: --fd-<style>-size, -line, -weight,
    // -tracking, and for the label and mono styles -face and -case too.
    ...typeVars(tokens).map(([name, value]) => `--fd-${name}: ${value};`),
    ...dotVars('0.9'),
    // Emphasis: each choice's default option, as the variables the components read.
    ...(tokens.emphasis?.tokens ?? []).flatMap((e) => Object.entries(e.options[e.default].vars).map(([name, value]) => `--fd-${name}: ${value};`)),
  ]
  block(':root', rest)
  line()
  line('/* shadcn\'s theme variables, as the component library\'s README maps them. */')
  block(':root', [
    ...Object.entries(SHADCN).map(([name, token]) => `--${name}: var(--fd-${token});`),
    '--radius: var(--fd-radius-key);',
  ])
  line()
  line('/* Tailwind: only these colours exist (no default palette), so a utility cannot reach a colour that')
  line('   is not a token. */')
  block('@theme', ['--color-*: initial;'])
  const theme = [
    ...colors.filter((c) => !SHADOWED.has(c.name)).map((c) => `--color-${c.name}: var(--fd-${c.name});`),
    ...Object.keys(SHADCN).map((name) => `--color-${name}: var(--${name});`),
    ...Object.keys(families).map((name) => `--font-${name}: var(--fd-font-${name});`),
    ...tokens.radius.tokens.map((t) => `--${t.name}: var(--fd-${t.name});`),
    ...Object.entries(RADIUS_ALIASES).map(([name, token]) => `--radius-${name}: var(--fd-${token});`),
    ...tokens.shadow.tokens.map((t) => `--${t.name}: var(--fd-${t.name});`),
    // Tailwind's spacing scale steps by space-1 (4px), so p-3 is space-3; the named ones get their own name.
    '--spacing: var(--fd-space-1);',
    ...tokens.spacing.tokens.filter((t) => !t.name.startsWith('space-')).map((t) => `--spacing-${t.name}: var(--fd-${t.name});`),
    ...tokens.size.tokens.map((t) => `--spacing-${t.name.replace(/^size-/, '')}: var(--fd-${t.name});`),
    // `transition` alone answers the hand; ease-out and ease-in-out are the app's own curves.
    '--default-transition-duration: var(--fd-motion-fast);',
    '--default-transition-timing-function: var(--fd-ease-out);',
    ...tokens.motion.tokens.filter((t) => t.name.startsWith('ease-')).map((t) => `--${t.name}: var(--fd-${t.name});`),
  ]
  for (const group of tokens.type.groups) {
    if (group.family !== 'sans') continue
    for (const s of group.styles) {
      const name = s.name.replace(/^text-/, '')
      theme.push(
        `--text-${name}: var(--fd-${s.name}-size);`,
        `--text-${name}--line-height: ${lineOf(s, group)};`,
        `--text-${name}--font-weight: var(--fd-${s.name}-weight);`,
        `--text-${name}--letter-spacing: var(--fd-${s.name}-tracking);`,
      )
    }
  }
  block('@theme inline', theme)
  line()
  line('/* The label and mono styles set their face too: label-small, mono-meta and so on. */')
  for (const group of tokens.type.groups) {
    if (group.family === 'sans') continue
    for (const s of group.styles) {
      // Every value is a variable (typeVars), so a theme can change the face, size, weight, line,
      // tracking and case of each style.
      const body = [
        `font-family: var(--fd-${s.name}-face);`,
        `font-size: var(--fd-${s.name}-size);`,
        `line-height: ${lineOf(s, group)};`,
        `font-weight: var(--fd-${s.name}-weight);`,
        `letter-spacing: var(--fd-${s.name}-tracking);`,
        `text-transform: var(--fd-${s.name}-case);`,
      ]
      if (group.family === 'mono') body.push('font-variant-numeric: tabular-nums;')
      block(`@utility ${s.name}`, body)
    }
  }
  return out.join('\n') + '\n'
}

// renderKit is the kit's token stylesheet: Forge's own values (dark, light where the frame is light),
// the variables of every other token, and each type style as a class. The kit's script sets the
// app's current values over them at hello and at each theme change.
export function renderKit(tokens) {
  const colors = tokens.color.tokens
  const out = []
  const line = (s = '') => out.push(s)
  const block = (selector, body) => {
    line(`${selector} {`)
    for (const b of body) line(`  ${b}`)
    line('}')
  }
  const palette = (theme) => colors.map((c) => `--fd-${c.name}: ${c.value[theme]};`)
  line('/* Generated from the app\'s tokens.json by dash/web/scripts/tokens.mjs (npm run tokens). Do not edit.')
  line('   The app sets its current theme over these at hello and at each theme change. */')
  for (const font of tokens.type.fonts) {
    block('@font-face', [
      `font-family: "${font.family}";`,
      `src: url("./fonts/${font.file.split('/').pop()}") format("woff2");`,
      `font-weight: ${font.weight};`,
      'font-style: normal;',
      'font-display: swap;',
    ])
  }
  block(':root,\n:root[data-theme="dark"]', ['color-scheme: dark;', ...palette('dark')])
  line('@media (prefers-color-scheme: light) {')
  line('  :root:not([data-theme]) {')
  for (const b of ['color-scheme: light;', ...palette('light')]) line(`    ${b}`)
  line('  }')
  line('}')
  block(':root[data-theme="light"]', ['color-scheme: light;', ...palette('light')])
  block(':root', [
    ...Object.entries(tokens.type.families).map(([name, value]) => `--fd-font-${name}: ${value};`),
    ...tokens.spacing.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    ...tokens.radius.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    ...tokens.shadow.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    ...tokens.size.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    ...tokens.motion.tokens.map((t) => `--fd-${t.name}: ${t.value};`),
    ...typeVars(tokens).map(([name, value]) => `--fd-${name}: ${value};`),
    ...dotVars('1'), // the kit's script says the size of the frame's own dots
    ...(tokens.emphasis?.tokens ?? []).flatMap((e) => Object.entries(e.options[e.default].vars).map(([name, value]) => `--fd-${name}: ${value};`)),
  ])
  for (const group of tokens.type.groups) {
    for (const s of group.styles) {
      const face = group.family === 'sans' ? 'var(--fd-font-sans)' : `var(--fd-${s.name}-face)`
      const body = [
        `font-family: ${face};`,
        `font-size: var(--fd-${s.name}-size);`,
        `line-height: ${lineOf(s, group)};`,
        `font-weight: var(--fd-${s.name}-weight);`,
        `letter-spacing: var(--fd-${s.name}-tracking);`,
      ]
      if (group.family !== 'sans') body.push(`text-transform: var(--fd-${s.name}-case);`)
      if (group.family === 'mono') body.push('font-variant-numeric: tabular-nums;')
      block(`.${s.name}`, body)
    }
  }
  return out.join('\n') + '\n'
}

// KIT_COUNTS are the variables, without --fd-, that a frame's page counts by itself (dotVars, and a row under the pointer in
// forge-kit.css): the app sends none of them.
export const KIT_COUNTS = ['dot', 'line-less', 'row-hover']

// kitTokenNames are the variables of the theme that the kit's stylesheet defines, without --fd-.
export function kitTokenNames(tokens) {
  const names = [...renderKit(tokens).matchAll(/^\s*--fd-([a-z0-9-]+):/gm)].map((m) => m[1])
  return [...new Set(names)].filter((name) => !KIT_COUNTS.includes(name))
}

// typeVars are the type styles' variables with their values from tokens.json: [name, value] pairs.
// A label or mono style may name its own face (s.family) and say whether it is in capitals (s.caps).
export function typeVars(tokens) {
  const out = []
  for (const group of tokens.type.groups) {
    for (const s of group.styles) {
      out.push([`${s.name}-size`, s.fontSize], [`${s.name}-line`, String(s.lineHeight)], [`${s.name}-weight`, String(s.fontWeight)])
      out.push([`${s.name}-tracking`, s.letterSpacing ?? 'normal'])
      if (group.family === 'sans') continue
      const family = s.family ?? group.family
      out.push([`${s.name}-face`, `var(--fd-font-${family})`], [`${s.name}-case`, (s.caps ?? family === 'display') ? 'uppercase' : 'none'])
    }
  }
  return out
}

export function load() {
  return JSON.parse(readFileSync(json, 'utf8'))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tokens = load()
  for (const [file, want] of [
    [css, render(tokens)],
    [kitCss, renderKit(tokens)],
  ]) {
    if (process.argv.includes('--check')) {
      let have = ''
      try {
        have = readFileSync(file, 'utf8')
      } catch {
        // missing counts as stale
      }
      if (have !== want) {
        console.error(`${file} is not what tokens.json gives: run \`npm run tokens\`.`)
        process.exit(1)
      }
    } else {
      writeFileSync(file, want)
    }
  }
}
