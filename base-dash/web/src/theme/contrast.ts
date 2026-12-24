// WCAG 2 contrast for the app's tokens: which text sits on which ground, and the pairs of a palette that
// read below AA (4.5:1). The token tests hold every built-in theme to it; the theme editor warns with it, and
// makes the text readable again.
import { hexOf, parts, seen } from './colour'

// The relative luminance of a colour written in hex (its alpha is left out), or null for any other spelling.
export function luminance(colour: string): number | null {
  const rgb = parts(colour)
  if (!rgb) return null
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: string, b: string): number | null {
  const la = luminance(a)
  const lb = luminance(b)
  if (la === null || lb === null) return null
  const [hi, lo] = [la, lb].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// Where each kind of text sits.
const GROUNDS = ['desk', 'module', 'module-2', 'panel-head', 'key', 'key-hover', 'field']
export const PAIRS: [string, string][] = [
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

export interface LowPair {
  text: string
  ground: string
  ratio: number
}

// lowPairs are the text-on-ground pairs of a palette under 4.5:1, worst first. A pair whose colours are
// not hex (rgb() and the like) is not judged.
export function lowPairs(colours: Record<string, string>): LowPair[] {
  return PAIRS.flatMap(([text, ground]) => {
    const ratio = contrast(colours[text] ?? '', colours[ground] ?? '')
    return ratio !== null && ratio < 4.5 ? [{ text, ground, ratio }] : []
  }).sort((a, b) => a.ratio - b.ratio)
}

const STEPS = Array.from({ length: 100 }, (_, i) => (i + 1) / 100) // of lightness

// readable is the text colours of a palette that have to change for every pair to read, each a little lighter or
// darker than it is and in its own hue. Text no lightness can save (its grounds are too far apart) is left as it is.
export function readable(colours: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const text of new Set(lowPairs(colours).map((pair) => pair.text))) {
    const grounds = PAIRS.filter(([t]) => t === text).map(([, ground]) => colours[ground] ?? '')
    const reads = (colour: string) => grounds.every((ground) => (contrast(colour, ground) ?? 21) >= 4.5)
    const from = seen(colours[text])
    if (!from) continue
    const found = STEPS.flatMap((step) => [from.l + step, from.l - step])
      .filter((l) => l >= 0 && l <= 1)
      .map((l) => hexOf({ ...from, l }))
      .find(reads)
    if (found) out[text] = found
  }
  return out
}
