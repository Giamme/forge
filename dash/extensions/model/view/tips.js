// tips.js: what a brush can leave and what it can be painted through, as things to choose from: the forms of tips
// (paint/tips.js), the patterns that make a stencil (paint/masks.js), and the pictures of the project for either.
import { filled } from '../doc/fields.js'
import { PATTERNS } from '../paint/masks.js'
import { TIP, isPlain } from '../paint/tips.js'

const SAID = {
  round: 'a plain line, as wide as the brush',
  square: 'with corners, and turning with the line',
  flat: 'a broad pen, thick and thin by the way that it goes',
  bristle: 'a stiff brush that leaves streaks',
  chalk: 'rough with the grain of the body',
  sponge: 'dabs full of holes',
  spatter: 'drops all around',
}
const cap = (words) => words[0].toUpperCase() + words.slice(1)

// tipOf is a tip as a stroke says it: null for the usual one, and only what is not as usual.
export function tipOf(tip) {
  const own = Object.fromEntries(Object.entries(tip ?? {}).filter(([key, value]) => key in TIP && value !== null && value !== undefined && value !== TIP[key].of))
  return Object.keys(own).filter((key) => key !== 'from').length ? own : null
}

export const plain = (tip) => isPlain(tip)

// nameOf is what a tip or a stencil is called: by what on the shelf it is, by its picture, or by its form.
const base = (path) => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '')
export const nameOfTip = (tip) => (tip ? (tip.from ?? (tip.file ? base(tip.file) : cap(tip.form ?? TIP.form.of))) : 'Round')
export const nameOfStencil = (one) => (one ? (one.from ?? (one.file ? base(one.file) : (PATTERNS[one.kind]?.label ?? one.kind))) : null)

const FORMS = TIP.form.from.map((form) => ({ kind: 'tips', place: 'ready', group: 'Forms', name: cap(form), about: SAID[form], thing: form === TIP.form.of ? null : { form } }))
const THROUGH = Object.entries(PATTERNS).filter(([, { fields }]) => !Object.values(fields).some((field) => field.needed)).map(([kind, { label, about }]) => ({ kind: 'stencils', place: 'ready', group: 'Patterns', name: label, about, thing: { kind } }))

const pictured = (images, kind, thing) => (images ?? []).slice(0, 120).map((file) => ({ kind, place: 'ready', group: 'Pictures of the project', name: base(file), about: file, thing: thing(file) }))

export const tipsFor = (images) => [...FORMS, ...pictured(images, 'tips', (file) => ({ file }))]
export const stencilsFor = (images) => [...THROUGH, ...pictured(images, 'stencils', (file) => ({ kind: 'picture', file }))]

// ---- how one looks: a stroke of it, or paint through it, on a small plate seen from the front

const WAVE = Array.from({ length: 25 }, (_, i) => [-0.34 + (0.68 * i) / 24, Math.sin((i / 24) * Math.PI * 2) * 0.13, 0.02])
const PLATE = { shape: 'box', size: [1, 1, 0.04] }
const DARK = { color: '#23272c', roughness: 0.9 }
const LIGHT = '#f4f1ea'

export const tipShown = (tip) => ({ objects: [{ name: `Tip ${JSON.stringify(tip)}`, ...PLATE, material: 'it', paint: { size: 256, layers: [{ kind: 'strokes', color: LIGHT, strokes: [{ points: WAVE, radius: 0.13, soft: 0.2, ...(tip ? { tip } : {}) }] }] } }], materials: { it: DARK } })
export const stencilShown = (pattern) => ({ objects: [{ name: `Stencil ${JSON.stringify(pattern)}`, ...PLATE, material: 'it' }], materials: { it: { ...DARK, size: 256, layers: [{ kind: 'fill', color: LIGHT, mask: [{ by: 'pattern', pattern: { ...pattern, ...(pattern.scale || !('scale' in filled(PATTERNS[pattern.kind].fields, {})) ? {} : { scale: Math.min(0.4, Math.max(0.15, filled(PATTERNS[pattern.kind].fields, {}).scale)) }) } }] }] } } })
