// Themes: a palette for the dark mode and one for the light, over Forge's tokens, plus the things both
// modes share (the faces, the corners, the gutter, the shadows). Three come with the app (themes.json:
// Forge, Slate, Ember); the user makes their own from any of them in Settings, Themes, and every token can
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
}

export const PALETTE_KEY = 'theme.palette'
export const CUSTOM_KEY = 'themes.custom'
export const PALETTE_STORAGE_KEY = 'forge-dash-palette'
export const DEFAULT_PALETTE = 'forge'

export const BUILT_IN = themes.themes as ThemeDef[]

export const COLOUR_TOKENS: string[] = tokens.color.tokens.map((t) => t.name)
const DEFAULTS = Object.fromEntries(tokens.color.tokens.map((t) => [t.name, t.value])) as Record<string, { dark: string; light: string }>

// The shared tokens a theme may set, with what kind of value each takes.
export type SharedKind = 'font' | 'length' | 'shadow'
export const SHARED_TOKENS: { name: string; label: string; kind: SharedKind; value: string }[] = [
  ...Object.entries(tokens.type.families).map(([name, value]) => ({
    name: `font-${name}`,
    label: { display: 'Display face (brand, model plates)', sans: 'Body face', mono: 'Mono face' }[name] ?? name,
    kind: 'font' as const,
    value,
  })),
  ...tokens.radius.tokens.map((t) => ({ name: t.name, label: `Corners: ${t.name.replace('radius-', '')}`, kind: 'length' as const, value: t.value })),
  ...tokens.spacing.tokens
    .filter((t) => t.name === 'gutter')
    .map((t) => ({ name: t.name, label: 'Gap between panels', kind: 'length' as const, value: t.value })),
  ...tokens.shadow.tokens.map((t) => ({ name: t.name, label: `Shadow: ${t.name.replace('shadow-', '')}`, kind: 'shadow' as const, value: t.value })),
]
const SHARED_BY_NAME = new Map(SHARED_TOKENS.map((t) => [t.name, t]))

// A value goes into a stylesheet, so each kind takes only what it needs: colours as hex, rgb() or hsl()
// (the 3D stage and the terminals read them too), faces as a list of names, lengths in px, shadows from
// lengths and colours. Nothing that could close a rule.
const COLOUR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/+-]+\))$/i
const FONT = /^[\w\s"',.-]{1,200}$/
const LENGTH = /^\d{1,2}(\.\d+)?px$/
const SHADOW = /^(none|[\w\s#.,()%/+-]{1,200})$/i

export function validValue(token: string, value: string): boolean {
  if (/[;{}<>\\]/.test(value)) return false
  if (COLOUR_TOKENS.includes(token)) return COLOUR.test(value.trim())
  const shared = SHARED_BY_NAME.get(token)
  if (!shared) return false
  if (shared.kind === 'font') return FONT.test(value)
  if (shared.kind === 'length') return LENGTH.test(value.trim()) && parseFloat(value) <= 40
  return SHADOW.test(value.trim())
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

function declarations(values: Record<string, string>): string {
  return Object.entries(values)
    .filter(([name, value]) => validValue(name, value))
    .map(([name, value]) => `  --fd-${name}: ${value};`)
    .join('\n')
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
