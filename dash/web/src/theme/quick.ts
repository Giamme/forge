// A theme from a few choices: an accent, a tint for the surfaces, how light the ground is, the corners, the room rows
// have, and the face of the words. The colours are worked out from the ones the theme has, lightness by lightness, so
// whatever is picked the text stays as readable as it was. What the person set by hand is left alone.
import { readable } from './contrast'
import { hexOf, seen, type Seen } from './colour'
import { colours, resolved, sharedValue, type Mode, type ThemeDef } from './palettes'

export interface Hue {
  h: number // 0 to 360
  c: number // how colourful, 0 (grey) to 0.3
}

// Quick is what was picked since the theme was opened. What is not picked is as the theme has it.
export interface Quick {
  accent?: Hue
  tint?: Hue // c from 0 (grey) to TINT_MAX
  ground?: number // from -1 (black in the dark, greyer in the light) to 1 (lighter)
}

export const TINT_MAX = 0.05

// The hues the editor offers, evenly spread as the eye sees them.
export const ACCENTS: { name: string; hue: Hue }[] = [
  { name: 'Coral', hue: { h: 28, c: 0.16 } },
  { name: 'Orange', hue: { h: 58, c: 0.15 } },
  { name: 'Yellow', hue: { h: 92, c: 0.15 } },
  { name: 'Green', hue: { h: 150, c: 0.15 } },
  { name: 'Teal', hue: { h: 190, c: 0.12 } },
  { name: 'Blue', hue: { h: 250, c: 0.15 } },
  { name: 'Violet', hue: { h: 295, c: 0.16 } },
  { name: 'Pink', hue: { h: 350, c: 0.16 } },
]
export const TINTS: { name: string; h: number }[] = [
  { name: 'Rose', h: 15 },
  { name: 'Sand', h: 70 },
  { name: 'Moss', h: 130 },
  { name: 'Sea', h: 200 },
  { name: 'Steel', h: 250 },
  { name: 'Plum', h: 310 },
]

const SURFACES = ['desk', 'module', 'module-2', 'panel-head', 'key', 'key-hover', 'field', 'groove', 'drop-zone', 'glass', 'stage-bg', 'stage-body', 'stage-recess', 'stage-edge']
const LINES = ['rule', 'rule-2', 'tile-line', 'lamp-off', 'stage-major', 'stage-line']
const TEXTS = ['ink-strong', 'ink', 'ink-2', 'muted']

// accentPair is an accent as the app uses it: the thing itself, and what is written on it.
function accentPair(hue: Hue, mode: Mode, ground: string): { route: string; ink: string } {
  const ink = hexOf(mode === 'dark' ? { l: 0.18, c: Math.min(hue.c, 0.03), h: hue.h } : { l: 0.985, c: Math.min(hue.c, 0.008), h: hue.h })
  const route = hexOf({ l: mode === 'dark' ? 0.8 : 0.5, c: hue.c, h: hue.h })
  // The accent has to stand on a panel, and its own text on it.
  const { 'plate-ink': stands } = readable({ 'plate-ink': route, plate: ground })
  const { 'plate-ink': carries } = readable({ 'plate-ink': stands ?? route, plate: ink })
  return { route: carries ?? stands ?? route, ink }
}

function lighter(l: number, ground: number, mode: Mode): number {
  if (mode === 'dark') return ground < 0 ? l * (1 + 0.6 * ground) : l + 0.06 * ground
  return ground < 0 ? l + 0.07 * ground : l + (1 - l) * 0.75 * ground
}

// quickColours is the colours that picking quick changes in a palette.
export function quickColours(from: Record<string, string>, mode: Mode, quick: Quick): Record<string, string> {
  const out: Record<string, string> = {}
  const { tint, ground = 0, accent } = quick
  const change = (tokens: string[], to: (now: Seen) => Seen) => {
    for (const token of tokens) {
      const now = seen(from[token] ?? '')
      if (now) out[token] = hexOf(to(now))
    }
  }
  if (tint || ground) {
    const tinted = (now: Seen, share: number): Seen => (tint ? { ...now, c: tint.c * share, h: tint.h } : now)
    change(SURFACES, (now) => tinted({ ...now, l: lighter(now.l, ground, mode) }, 1))
    change(LINES, (now) => tinted({ ...now, l: lighter(now.l, ground, mode) }, 1.2))
    if (tint) change(TEXTS, (now) => tinted(now, 0.35))
  }
  if (accent) {
    const { route, ink } = accentPair(accent, mode, out.module ?? from.module)
    out.route = route
    out['route-ink'] = ink
  }
  const all = { ...from, ...out }
  for (const [token, colour] of Object.entries(readable(all))) out[token] = colour
  return Object.fromEntries(Object.entries(out).filter(([token, colour]) => colour !== from[token]?.toLowerCase()))
}

// withQuick is a theme with other choices than it had: from is the theme as it was opened, before what was picked until
// now. A colour that is neither from's nor one a choice gave was set by hand, and stays.
export function withQuick(theme: ThemeDef, from: ThemeDef, before: Quick, next: Quick): ThemeDef {
  const out = { ...theme }
  for (const mode of ['dark', 'light'] as const) {
    const start = colours(from, mode)
    const was = quickColours(start, mode, before)
    const now = quickColours(start, mode, next)
    const own = { ...theme[mode] }
    for (const token of new Set([...Object.keys(was), ...Object.keys(now)])) {
      const held = own[token] ?? start[token]
      if (held !== start[token] && held !== was[token]) continue
      if (now[token]) own[token] = now[token]
      else if (from[mode][token] !== undefined) own[token] = from[mode][token]
      else delete own[token]
    }
    out[mode] = own
  }
  return out
}

const px = (value: string) => Number.parseFloat(value) || 0
const inPx = (value: number) => `${Math.round(value * 10) / 10}px`

// The corners go together: a panel's are the roundest, a chip's the least, in the shares the theme has them.
export const CORNERS_MAX = 16
const RADII = ['radius-key', 'radius-plate', 'radius-small', 'radius-panel']

export const cornersOf = (theme: ThemeDef) => px(sharedValue(theme, 'radius-key'))

export function withCorners(theme: ThemeDef, from: ThemeDef, size: number): ThemeDef {
  const key = cornersOf(from) || 6
  const share = (token: string) => (px(sharedValue(from, token)) || key) / key
  return { ...theme, shared: { ...theme.shared, ...Object.fromEntries(RADII.map((token) => [token, inPx(Math.min(24, Math.round(size * share(token))))])) } }
}

// Rows: how much room things have.
export type Room = 'compact' | 'normal' | 'roomy'
export const ROOMS: { id: Room; title: string; unit: number; row: number }[] = [
  { id: 'compact', title: 'Compact', unit: 0.875, row: -4 },
  { id: 'normal', title: 'Normal', unit: 1, row: 0 },
  { id: 'roomy', title: 'Roomy', unit: 1.125, row: 6 },
]

// without is a theme as from has some of its shared values.
function without(theme: ThemeDef, from: ThemeDef, tokens: string[]): ThemeDef {
  const shared = { ...theme.shared }
  for (const token of tokens) {
    if (from.shared?.[token] !== undefined) shared[token] = from.shared[token]
    else delete shared[token]
  }
  return { ...theme, shared }
}

export function roomOf(theme: ThemeDef, from: ThemeDef): Room | null {
  const [unit, row] = ['space-1', 'size-row'].map((token) => [px(sharedValue(theme, token)), px(sharedValue(from, token))])
  return ROOMS.find((room) => Math.abs(unit[0] - unit[1] * room.unit) < 0.06 && row[0] === row[1] + room.row)?.id ?? null
}

export function withRoom(theme: ThemeDef, from: ThemeDef, id: Room): ThemeDef {
  const room = ROOMS.find((r) => r.id === id)!
  if (id === 'normal') return without(theme, from, ['space-1', 'size-row'])
  const unit = Math.min(6, Math.max(3, px(sharedValue(from, 'space-1')) * room.unit))
  return { ...theme, shared: { ...theme.shared, 'space-1': inPx(unit), 'size-row': inPx(px(sharedValue(from, 'size-row')) + room.row) } }
}

// The faces words can be set in. None of them has to be fetched: each is on the computer, or is the theme's own.
export const WORDS: { id: string; title: string; face: string | null }[] = [
  { id: 'own', title: 'As it is', face: null },
  { id: 'system', title: 'This computer’s', face: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  { id: 'round', title: 'Round', face: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Nunito, system-ui, sans-serif' },
  { id: 'serif', title: 'Serif', face: 'ui-serif, "New York", Charter, "Iowan Old Style", Georgia, Cambria, "Times New Roman", serif' },
  { id: 'mono', title: 'Mono', face: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace' },
]

export function wordsOf(theme: ThemeDef, from: ThemeDef): string | null {
  const face = sharedValue(theme, 'font-sans')
  if (face === sharedValue(from, 'font-sans')) return 'own'
  return WORDS.find((w) => w.face === face)?.id ?? null
}

export function withWords(theme: ThemeDef, from: ThemeDef, id: string): ThemeDef {
  const face = WORDS.find((w) => w.id === id)?.face
  return face ? { ...theme, shared: { ...theme.shared, 'font-sans': face } } : without(theme, from, ['font-sans'])
}

// hueOf is a colour's hue, as an accent takes it.
export function hueOf(colour: string): Hue | null {
  const now = seen(colour)
  return now && { h: Math.round(now.h), c: Math.min(0.2, Math.round(now.c * 1000) / 1000) }
}

// surprise is a look nobody picked: a tint, an accent that goes with it, and corners.
export function surprise(random: () => number = Math.random): { quick: Quick; corners: number } {
  const h = Math.floor(random() * 360)
  const apart = [0, 40, 150, 180, 210][Math.floor(random() * 5)]
  return {
    quick: {
      accent: { h: (h + apart) % 360, c: 0.12 + random() * 0.05 },
      tint: { h, c: 0.008 + random() * 0.026 },
      ground: Math.round((random() * 1.4 - 0.7) * 10) / 10,
    },
    corners: [2, 4, 6, 8, 10, 12][Math.floor(random() * 6)],
  }
}

// sameTheme is whether two themes look and are called the same.
export function sameTheme(a: ThemeDef, b: ThemeDef): boolean {
  const flat = (t: ThemeDef) => {
    const full = resolved(t)
    const sorted = (values: Record<string, string> = {}) => Object.entries(values).sort(([x], [y]) => (x < y ? -1 : 1))
    return JSON.stringify([t.name.trim(), t.about ?? '', sorted(full.dark), sorted(full.light), sorted(full.shared)])
  }
  return flat(a) === flat(b)
}
