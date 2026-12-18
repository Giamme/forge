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

// Where the app finds each font file the tokens name (an alias in vite.config.ts).
const FONT_DIR = '@forge-ui-static'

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
    const file = font.file.split('/').pop()
    block('@font-face', [
      `font-family: "${font.family}";`,
      `src: url("${FONT_DIR}/${file}") format("woff2");`,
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
  ]
  for (const group of tokens.type.groups) {
    if (group.family !== 'sans') continue
    for (const s of group.styles) {
      const name = s.name.replace(/^text-/, '')
      theme.push(`--text-${name}: ${s.fontSize};`, `--text-${name}--line-height: ${s.lineHeight};`, `--text-${name}--font-weight: ${s.fontWeight};`)
    }
  }
  block('@theme inline', theme)
  line()
  line('/* The label and mono styles set their face too: label-small, mono-meta and so on. */')
  for (const group of tokens.type.groups) {
    if (group.family === 'sans') continue
    for (const s of group.styles) {
      // A style may name its own face (s.family) and say whether it is in capitals (s.caps).
      const family = s.family ?? group.family
      const body = [
        `font-family: var(--fd-font-${family});`,
        `font-size: ${s.fontSize};`,
        `line-height: ${s.lineHeight};`,
        `font-weight: ${s.fontWeight};`,
      ]
      if (s.letterSpacing) body.push(`letter-spacing: ${s.letterSpacing};`)
      if (s.caps ?? family === 'display') body.push('text-transform: uppercase;')
      if (family === 'mono') body.push('font-variant-numeric: tabular-nums;')
      block(`@utility ${s.name}`, body)
    }
  }
  return out.join('\n') + '\n'
}

export function load() {
  return JSON.parse(readFileSync(json, 'utf8'))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = render(load())
  if (process.argv.includes('--check')) {
    let have = ''
    try {
      have = readFileSync(css, 'utf8')
    } catch {
      // missing counts as stale
    }
    if (have !== want) {
      console.error('src/theme/tokens.css is not what tokens.json gives: run `npm run tokens`.')
      process.exit(1)
    }
  } else {
    writeFileSync(css, want)
  }
}
