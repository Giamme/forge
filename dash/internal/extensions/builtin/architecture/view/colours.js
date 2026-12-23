// colours.js: the theme's colours as a canvas takes them, and those the map mixes of them. They are read from the
// page once, and again when the theme changes.
import { hex, rgba } from '../~kit/controls.js'

const NAMES = {
  desk: '--fd-desk',
  module: '--fd-module',
  module2: '--fd-module-2',
  key: '--fd-key',
  field: '--fd-field',
  rule: '--fd-rule',
  rule2: '--fd-rule-2',
  strong: '--fd-ink-strong',
  ink: '--fd-ink',
  ink2: '--fd-ink-2',
  muted: '--fd-muted',
  green: '--fd-lamp-green',
  amber: '--fd-lamp-amber',
  red: '--fd-lamp-red',
  add: '--fd-add',
  addInk: '--fd-add-ink',
  del: '--fd-del',
  delInk: '--fd-del-ink',
  warnInk: '--fd-warn-ink',
  chart1: '--fd-chart-1',
  chart2: '--fd-chart-2',
  chart3: '--fd-chart-3',
  chart4: '--fd-chart-4',
  chart5: '--fd-chart-5',
  chart6: '--fd-chart-6',
  stageLine: '--fd-stage-line',
}

// numbers are a colour's parts. The browser is asked once for each: a theme has few, and what is mixed is in hex.
const read = new Map()
function numbers(colour) {
  if (!read.has(colour)) {
    if (read.size > 4000) read.clear()
    read.set(colour, /^#[\da-f]{6}$/i.test(colour) ? [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)).concat(1) : rgba(colour))
  }
  return read.get(colour)
}

// mix takes so much of one colour and the rest of another.
export function mix(one, two, share) {
  const [a, b] = [numbers(one), numbers(two)]
  if (!a || !b) return one
  return hex(a.map((value, i) => value * share + b[i] * (1 - share)))
}

export function readColours(root = document.documentElement) {
  const style = getComputedStyle(root)
  const said = (name) => style.getPropertyValue(name).trim()
  const c = Object.fromEntries(Object.entries(NAMES).map(([key, name]) => [key, said(name)]))
  return {
    ...c,
    dark: root.dataset.theme !== 'light',
    sans: said('--fd-font-sans') || 'sans-serif',
    mono: said('--fd-font-mono') || 'monospace',
    // An open folder is a little darker than the parts that stand in it, whatever the level.
    ground: mix(c.desk, c.module, 0.55),
    road: mix(c.muted, c.desk, 0.62),
    street: mix(c.muted, c.desk, 0.34),
    uses: c.chart1,
    used: c.chart2,
    felt: mix(c.amber, c.desk, 0.8),
    // The same two under or as words.
    usesInk: mix(c.chart1, c.strong, 0.6),
    usedInk: mix(c.chart2, c.strong, 0.6),
    newLine: mix(c.addInk, c.desk, 0.85),
    goneLine: mix(c.delInk, c.desk, 0.85),
  }
}
