// Themes: a palette for the dark mode and one for the light, over Forge's tokens, plus the things both
// modes share (the faces, the corners, the gutter, the shadows). Four come with the app (themes.json:
// Forge, Slate, Ember, Quiet); the user makes their own from any of them in Settings, Themes, and every token can
// change there. Which theme shows is a setting (theme.palette), the user's themes are another
// (themes.custom); light or dark stays the `theme` setting (theme.ts).
//
// The page shows a theme through a <style> of its own, read after tokens.css: its rules carry the theme's
// values for <html data-palette>, so tokens.css's light-or-dark rules keep working under it. boot.js
// applies the last one before the first paint from the copy kept in localStorage.
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { usePref } from '@/lib/prefs'
import themes from './themes.json'
import tokens from './tokens.json'

export type Mode = 'dark' | 'light'

export interface ThemeDef {
  id: string
  name: string
  about?: string
  // the built-in theme a user's theme starts from: its values show where the user's give none
  base?: string
  dark: Record<string, string>
  light: Record<string, string>
  // the values both modes share, by token name: font-display, radius-key, gutter, shadow-pop and so on
  shared?: Record<string, string>
  // the file in the themes folder it came from, so adding the file again updates it
  source?: string
}

export const PALETTE_KEY = 'theme.palette'
export const CUSTOM_KEY = 'themes.custom'
export const PALETTE_STORAGE_KEY = 'forge-dash-palette'
export const DEFAULT_PALETTE = 'forge'

export const BUILT_IN = themes.themes as ThemeDef[]

export const COLOUR_TOKENS: string[] = tokens.color.tokens.map((t) => t.name)
const DEFAULTS = Object.fromEntries(tokens.color.tokens.map((t) => [t.name, t.value])) as Record<string, { dark: string; light: string }>

// The values both modes share, with what kind of value each takes: the faces, every type style (its
// size, weight, line height, tracking, and for labels and mono text its face and case), the sizes of the
// workbench's parts, the corners, the spacing, the shadows, and the emphasis choices (how strongly the
// primary key, the shown tab, the panels and the lamps stand out). Each has a group (the editor's
// sections), bounds, and its default from tokens.json.
export type SharedKind = 'font' | 'length' | 'shadow' | 'weight' | 'number' | 'tracking' | 'case' | 'face' | 'choice'
export type SharedGroup = 'Faces' | 'Type' | 'Sizes' | 'Shapes' | 'Spacing' | 'Shadows' | 'Emphasis'

export interface SharedToken {
  name: string
  label: string
  group: SharedGroup
  kind: SharedKind
  value: string // the default
  usage?: string
  min?: number
  max?: number
  options?: { value: string; label: string }[]
  of?: string // Type: the style it belongs to
}

const STYLE_WORDS: Record<string, string> = {
  'text-screen': 'Screen title',
  'text-panel': 'Panel title',
  'text-item': 'Item title',
  'text-row': 'Row text',
  'text-body': 'Body text',
  'label-brand': 'Brand plate',
  'label-key': 'Key captions',
  'label-plate': 'Tabs and model names',
  'label-small': 'Small labels',
  'label-caps': 'Capital labels',
  'mono-readout': 'Clocks and values',
  'mono-value': 'Code values',
  'mono-meta': 'Details',
  'mono-code': 'Paths, commands, ids',
}

const FACES = [
  { value: 'display', label: 'Display' },
  { value: 'sans', label: 'Body' },
  { value: 'mono', label: 'Mono' },
]
const CASES = [
  { value: 'none', label: 'As written' },
  { value: 'uppercase', label: 'Capitals' },
]

interface Style {
  name: string
  fontSize: string
  lineHeight: number
  fontWeight: number
  usage?: string
  letterSpacing?: string
  family?: string
  caps?: boolean
}

function typeTokens(): SharedToken[] {
  const out: SharedToken[] = []
  for (const group of tokens.type.groups as { family: string; styles: Style[] }[]) {
    for (const s of group.styles) {
      const label = STYLE_WORDS[s.name] ?? s.name
      const at = { group: 'Type' as const, of: s.name, usage: s.usage }
      out.push({ ...at, name: `${s.name}-size`, label: `${label}: size`, kind: 'length', value: s.fontSize, min: 8, max: 40 })
      out.push({ ...at, name: `${s.name}-weight`, label: `${label}: weight`, kind: 'weight', value: String(s.fontWeight), min: 100, max: 900 })
      out.push({ ...at, name: `${s.name}-line`, label: `${label}: line height`, kind: 'number', value: String(s.lineHeight), min: 0.9, max: 2 })
      out.push({ ...at, name: `${s.name}-tracking`, label: `${label}: tracking`, kind: 'tracking', value: s.letterSpacing ?? 'normal', min: -0.1, max: 0.3 })
      if (group.family === 'sans') continue
      const family = s.family ?? group.family
      out.push({ ...at, name: `${s.name}-face`, label: `${label}: face`, kind: 'face', value: family, options: FACES })
      out.push({ ...at, name: `${s.name}-case`, label: `${label}: case`, kind: 'case', value: (s.caps ?? family === 'display') ? 'uppercase' : 'none', options: CASES })
    }
  }
  return out
}

const SIZE_BOUNDS: Record<string, [number, number]> = { 'size-lamp': [4, 20] }

interface Emphasis {
  name: string
  label: string
  usage?: string
  default: string
  options: Record<string, { label: string; vars: Record<string, string> }>
}
export const EMPHASIS = tokens.emphasis.tokens as unknown as Emphasis[]

export const SHARED_TOKENS: SharedToken[] = [
  ...Object.entries(tokens.type.families).map(([name, value]) => ({
    name: `font-${name}`,
    label: { display: 'Display face (brand, capitals)', sans: 'Body face', mono: 'Mono face' }[name] ?? name,
    group: 'Faces' as const,
    kind: 'font' as const,
    value,
  })),
  ...typeTokens(),
  ...tokens.size.tokens.map((t) => {
    const [min, max] = SIZE_BOUNDS[t.name] ?? [16, 80]
    return { name: t.name, label: t.name.replace('size-', '').replace('-', ' '), group: 'Sizes' as const, kind: 'length' as const, value: t.value, usage: t.usage, min, max }
  }),
  ...tokens.radius.tokens.map((t) => ({
    name: t.name,
    label: `Corners: ${t.name.replace('radius-', '')}`,
    group: 'Shapes' as const,
    kind: 'length' as const,
    value: t.value,
    usage: t.usage,
    min: 0,
    max: 24,
  })),
  ...tokens.spacing.tokens
    .filter((t) => t.name === 'gutter' || t.name === 'space-1')
    .map((t) =>
      t.name === 'gutter'
        ? { name: t.name, label: 'Gap between panels', group: 'Spacing' as const, kind: 'length' as const, value: t.value, usage: t.usage, min: 0, max: 24 }
        : {
            name: t.name,
            label: 'Spacing unit (density)',
            group: 'Spacing' as const,
            kind: 'length' as const,
            value: t.value,
            usage: 'Every padding and gap is a multiple of it: 3px is compact, 5px roomy.',
            min: 3,
            max: 6,
          },
    ),
  ...tokens.shadow.tokens.map((t) => ({
    name: t.name,
    label: `Shadow: ${t.name.replace('shadow-', '')}`,
    group: 'Shadows' as const,
    kind: 'shadow' as const,
    value: t.value,
    usage: t.usage,
  })),
  ...EMPHASIS.map((e) => ({
    name: `emphasis-${e.name}`,
    label: e.label,
    group: 'Emphasis' as const,
    kind: 'choice' as const,
    value: e.default,
    usage: e.usage,
    options: Object.entries(e.options).map(([value, o]) => ({ value, label: o.label })),
  })),
]
export const SHARED_BY_NAME = new Map(SHARED_TOKENS.map((t) => [t.name, t]))

// A value goes into a stylesheet, so each kind takes only what it needs: colours as hex, rgb() or hsl()
// (the 3D stage and the terminals read them too), faces as a list of names, lengths in px within the
// token's bounds, shadows from lengths and colours, the rest from a short list. Nothing that could close
// a rule. The same patterns go into theme-schema.json, which `forge dash theme check` applies.
export const PATTERNS: Record<SharedKind | 'colour', string> = {
  colour: '^(#[0-9a-fA-F]{3,8}|(rgb|hsl)a?\\([0-9\\s.,%/+-]+\\))$',
  font: '^[\\w\\s"\',.-]{1,200}$',
  length: '^[0-9]{1,3}(\\.[0-9]{1,2})?px$',
  shadow: '^(none|[\\w\\s#.,()%/+-]{1,200})$',
  weight: '^[1-9]00$',
  number: '^[0-9](\\.[0-9]{1,3})?$',
  tracking: '^(normal|-?[0-9]?\\.[0-9]{1,3}em|0)$',
  case: '^(none|uppercase)$',
  face: '^(display|sans|mono)$',
  choice: '^[a-z-]{1,30}$',
}
const REGEX = Object.fromEntries(Object.entries(PATTERNS).map(([k, v]) => [k, new RegExp(v)])) as Record<SharedKind | 'colour', RegExp>

export function validValue(token: string, value: string): boolean {
  if (/[;{}<>\\]/.test(value)) return false
  const v = value.trim()
  if (COLOUR_TOKENS.includes(token)) return REGEX.colour.test(v)
  const shared = SHARED_BY_NAME.get(token)
  if (!shared || !REGEX[shared.kind].test(shared.kind === 'font' ? value : v)) return false
  if (shared.options) return shared.options.some((o) => o.value === v)
  if (shared.min !== undefined && shared.max !== undefined) {
    const n = v === 'normal' ? 0 : parseFloat(v)
    return Number.isFinite(n) && n >= shared.min && n <= shared.max
  }
  return true
}

function validMap(value: unknown, check: (token: string, value: string) => boolean): value is Record<string, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.entries(value).every(([k, v]) => typeof v === 'string' && check(k, v))
  )
}

export function isThemeDef(value: unknown): value is ThemeDef {
  if (typeof value !== 'object' || value === null) return false
  const t = value as Partial<ThemeDef>
  return (
    typeof t.id === 'string' &&
    /^[\w-]{1,60}$/.test(t.id) &&
    typeof t.name === 'string' &&
    t.name.trim().length > 0 &&
    t.name.length <= 60 &&
    (t.about === undefined || typeof t.about === 'string') &&
    (t.base === undefined || typeof t.base === 'string') &&
    (t.source === undefined || (typeof t.source === 'string' && t.source.length <= 200)) &&
    validMap(t.dark, (k, v) => COLOUR_TOKENS.includes(k) && validValue(k, v)) &&
    validMap(t.light, (k, v) => COLOUR_TOKENS.includes(k) && validValue(k, v)) &&
    (t.shared === undefined || validMap(t.shared, (k, v) => SHARED_BY_NAME.has(k) && validValue(k, v)))
  )
}

export function isThemeList(value: unknown): value is ThemeDef[] {
  return Array.isArray(value) && value.every(isThemeDef) && new Set(value.map((t) => t.id)).size === value.length
}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

// themeById finds a theme among the built-in ones and the user's; an unknown id is Forge.
export function themeById(id: string, custom: ThemeDef[]): ThemeDef {
  return BUILT_IN.find((t) => t.id === id) ?? custom.find((t) => t.id === id) ?? BUILT_IN[0]
}

// resolved is a theme over its base: what it sets, else what its base sets, else Forge's tokens.
export function resolved(theme: ThemeDef): ThemeDef {
  const base = theme.base ? BUILT_IN.find((t) => t.id === theme.base) : undefined
  if (!base || base.id === theme.id) return theme
  return {
    ...theme,
    dark: { ...base.dark, ...theme.dark },
    light: { ...base.light, ...theme.light },
    shared: { ...base.shared, ...theme.shared },
  }
}

// colours is every colour token of a theme in one mode.
export function colours(theme: ThemeDef, mode: Mode): Record<string, string> {
  const full = resolved(theme)
  return Object.fromEntries(COLOUR_TOKENS.map((name) => [name, full[mode][name] ?? DEFAULTS[name][mode]]))
}

// sharedValue is a shared token's value in a theme.
export function sharedValue(theme: ThemeDef, name: string): string {
  return resolved(theme).shared?.[name] ?? SHARED_BY_NAME.get(name)?.value ?? ''
}

// cssValues turns a theme's values into the variables they set: a face becomes the face's variable, an
// emphasis choice the variables of its option.
export function cssValues(values: Record<string, string>): [string, string][] {
  const out: [string, string][] = []
  for (const [name, raw] of Object.entries(values)) {
    if (!validValue(name, raw)) continue
    const value = raw.trim()
    const shared = SHARED_BY_NAME.get(name)
    if (shared?.kind === 'face') out.push([name, `var(--fd-font-${value})`])
    else if (shared?.kind === 'choice') {
      const e = EMPHASIS.find((x) => `emphasis-${x.name}` === name)
      for (const [v, val] of Object.entries(e?.options[value]?.vars ?? {})) out.push([v, val])
    } else out.push([name, shared?.kind === 'font' ? raw : value])
  }
  return out
}

function declarations(values: Record<string, string>): string {
  return cssValues(values)
    .map(([name, value]) => `  --fd-${name}: ${value};`)
    .join('\n')
}

// themeStyle is a whole theme as the variables of one element, so that a part of the page is drawn in a theme the
// page is not in (the pictures of the themes in Settings).
export function themeStyle(theme: ThemeDef, mode: Mode): Record<string, string> {
  const shared = Object.fromEntries(SHARED_TOKENS.map((t) => [t.name, sharedValue(theme, t.name)]))
  return Object.fromEntries(cssValues({ ...shared, ...colours(theme, mode) }).map(([name, value]) => [`--fd-${name}`, value]))
}

// cssFor is the stylesheet that shows a theme over tokens.css, or '' for Forge as it comes.
export function cssFor(theme: ThemeDef): string {
  const full = resolved(theme)
  const id = full.id
  const dark = declarations(full.dark)
  const light = declarations(full.light)
  const shared = declarations(full.shared ?? {})
  if (!dark && !light && !shared) return ''
  const at = `:root[data-palette="${id}"]`
  const rules: string[] = []
  if (shared || dark) rules.push(`${at} {\n${[shared, dark].filter(Boolean).join('\n')}\n}`)
  if (light) {
    rules.push(`@media (prefers-color-scheme: light) {\n  ${at}:not([data-theme="dark"]) {\n${light}\n  }\n}`)
    rules.push(`${at}[data-theme="light"] {\n${light}\n}`)
  }
  return rules.join('\n')
}

// A short fingerprint of a stylesheet, so <html data-palette-rev> changes whenever the theme's values
// do (the 3D stage and the terminals re-read their colours on it).
function fingerprint(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

export function applyPalette(theme: ThemeDef, root: HTMLElement = document.documentElement) {
  const css = cssFor(theme)
  const doc = root.ownerDocument
  let style = doc.getElementById('fd-palette') as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = 'fd-palette'
    doc.head.appendChild(style)
  }
  if (style.textContent !== css) style.textContent = css
  root.dataset.palette = theme.id
  root.dataset.paletteRev = fingerprint(css)
  try {
    window.localStorage.setItem(PALETTE_STORAGE_KEY, JSON.stringify({ id: theme.id, css }))
  } catch {
    // no storage: the next load shows Forge until the settings arrive
  }
}

// newId is an id for a user's theme that no theme has yet.
export function newId(name: string, taken: string[]): string {
  const stem = `my-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'theme'}`
  let id = stem
  for (let n = 2; taken.includes(id) || BUILT_IN.some((t) => t.id === id); n++) id = `${stem}-${n}`
  return id
}

// The theme editor's draft shows on the whole page while it is open (setPreview), and the theme chosen
// comes back when it closes (setPreview(null)).
let preview: ThemeDef | null = null
const previewers = new Set<() => void>()

export function setPreview(theme: ThemeDef | null) {
  preview = theme
  previewers.forEach((tell) => tell())
}

function subscribePreview(tell: () => void) {
  previewers.add(tell)
  return () => {
    previewers.delete(tell)
  }
}

// usePalettes is the theme chosen, the user's themes, and the functions that change them. Applying is
// App's (usePalettes({ apply: true })), with the editor's draft over the choice while there is one.
export function usePalettes(options: { apply?: boolean } = {}) {
  const [id, setId] = usePref<string>(PALETTE_KEY, initialPalette(), isText)
  const [custom, setCustom] = usePref<ThemeDef[]>(CUSTOM_KEY, [], isThemeList)
  const current = useMemo(() => themeById(id, custom), [id, custom])
  const draft = useSyncExternalStore(subscribePreview, () => preview, () => null)
  const shown = draft ?? current
  useEffect(() => {
    if (options.apply) applyPalette(shown)
  }, [options.apply, shown])
  return { id: current.id, current, custom, all: [...BUILT_IN, ...custom], setId, setCustom }
}

function initialPalette(): string {
  try {
    const stored = JSON.parse(window.localStorage.getItem(PALETTE_STORAGE_KEY) ?? 'null') as { id?: unknown } | null
    if (typeof stored?.id === 'string') return stored.id
  } catch {
    // fall through
  }
  return DEFAULT_PALETTE
}
