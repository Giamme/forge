// fields.js: what a layer of a texture can say, that of a material as well as the paint on one object, and reading it. What
// the patterns are is in patterns.js, and where a layer is in masks.js.
import { filled, read, readStrictly } from '../doc/fields.js'
import { MASKS, PLACED } from './masks.js'
import { LAYERS } from './patterns.js'

const some = (kind, about, more = {}) => ({ kind, of: null, about, ...more })
export const SIZES = [256, 512, 1024, 2048, 4096]
const MOST = 40 // layers

// What every mask can say besides its own fields. What is null is as it is usual for its kind.
export const MASK = {
  from: some('part', 'what is less than this is nothing'),
  to: some('part', 'what is more than this is all'),
  ragged: some('part', 'how uneven its border is'),
  invert: { kind: 'flag', of: false, about: 'all but that' },
  how: { kind: 'choice', of: 'times', from: ['times', 'plus', 'less'], about: 'with those before it in the list: only where both are, also there, or not there' },
}

const mask = (table) => ({ kind: 'kinds', by: 'by', table, common: MASK, of: null, most: 8, about: 'where it is: one { by, … } or a list of them, by one of the masks; everywhere when left out' })

// What every layer can say.
export const LAYER = {
  color: some('colour', 'its colour; of a pattern with two, that of what stands out'),
  color2: some('colour', 'the other colour of the pattern. Where neither the layer nor its kind has one, what lies beneath shows there'),
  opacity: { kind: 'part', of: 1, about: 'how much it covers' },
  blend: { kind: 'choice', of: 'normal', from: ['normal', 'multiply', 'screen', 'overlay', 'soft', 'add', 'darken', 'lighten'], about: 'how its colour goes with what lies beneath' },
  roughness: some('part', 'how rough it is; left out it is what suits the pattern, or as beneath'),
  roughness2: some('part', 'how rough it is where the other colour is'),
  metalness: some('part', '1 has it be bare metal, 0 paint, rust or dirt on metal'),
  height: some('offset', 'how far it stands out in metres, or below 0 goes in; left out it is what suits the pattern, 0 is flat'),
  levels: { kind: 'part', of: 0, about: 'how far it fills up the bumps beneath: snow, plaster, thick paint' },
  glow: some('colour', 'the colour it glows in; the emissiveIntensity of the material says how brightly'),
  alpha: some('part', 'how solid the material is there: 0 makes holes, with cutout on the material'),
  turn: { kind: 'angle', of: 0, min: -360, max: 360, about: 'turns the pattern on its side of the body' },
  warp: { kind: 'factor', of: 0, max: 5, about: 'how much the pattern is pushed about, so that nothing in it is straight' },
  seed: { kind: 'count', of: 1, min: 0, max: 99999, about: 'another number gives another one of the same kind' },
  mask: mask(MASKS),
}

const place = { kind: 'point', place: true, of: null, needed: true, about: 'the place on the body that its middle is at' }
const facing = some('way', 'where it is seen from; when left out from where the body looks there')
const mirror = PLACED.stroke.fields.mirror
const depth = some('length', 'how deep it goes into the body: more lets it lie on what is strongly bent', { some: true })

// What paint on one object has besides: layers with a place.
export const PAINTS = {
  stroke: {
    label: 'Brush stroke',
    about: 'a line of paint over the body, as a brush goes. Every other kind can go along a line as well, with a mask by stroke',
    fields: PLACED.stroke.fields,
    base: { color: '#c7382c' },
  },
  decal: {
    label: 'Decal',
    about: 'a picture of the project pressed on in one place: a label, a sign, a face. Where it is clear, the body shows',
    fields: {
      file: { kind: 'text', of: null, most: 300, needed: true, about: 'the picture, a .png, .jpg or .webp, by its path in the project' },
      at: place,
      size: { kind: 'length', of: 0.1, some: true, about: 'how wide it is' },
      facing,
      depth,
      mirror,
    },
    base: { color: null },
  },
  text: {
    label: 'Text',
    about: 'words or a number pressed on in one place, in plain rounded letters',
    fields: {
      text: { kind: 'text', of: null, most: 200, needed: true, about: 'the words; \\n begins a new line' },
      at: place,
      size: { kind: 'length', of: 0.05, some: true, about: 'how tall a capital is' },
      weight: { kind: 'part', of: 0.4, about: 'how bold it is' },
      align: { kind: 'choice', of: 'center', from: ['left', 'center', 'right'], about: 'how its lines stand to one another' },
      facing,
      depth,
      mirror,
    },
    base: { color: '#1c1d1f' },
  },
  ...LAYERS,
}
for (const [kind, one] of Object.entries(PAINTS)) one.kind = kind

export const PAINTED = {
  ...LAYER,
  mask: mask(PLACED),
  select: some('select', 'only on the faces that a choice means'),
}

// layered is a field that holds layers.
export const layered = (table, common, about) => ({ kind: 'kinds', by: 'kind', table, common, of: null, most: MOST, about })

export const PAINT = {
  layers: { ...layered(PAINTS, PAINTED, 'what is painted on it, from below up'), needed: true },
  size: { kind: 'count', of: null, min: SIZES[0], max: SIZES.at(-1), about: 'how many pixels wide its picture is' },
}

// readPaint reads what an object says of the paint on it: { layers, size }, or only the layers.
export function readPaint(value) {
  const all = Array.isArray(value) || typeof value === 'string' || value?.kind ? { layers: value } : value
  if (Array.isArray(all?.layers) && !all.layers.length) return undefined
  const out = readStrictly(PAINT, all)
  if (out.size) out.size = sizeFor(out.size)
  return out
}

// sizeFor is the size of a picture that is nearest to what somebody said.
export const sizeFor = (n) => SIZES.reduce((best, one) => (Math.abs(Math.log2(one / n)) < Math.abs(Math.log2(best / n)) ? one : best))

export const readLayer = (value, table = LAYERS, common = LAYER) => read({ kind: 'kinds', by: 'kind', table, common }, [value])[0]

// ---- filled in -----------------------------------------------------------------------------------------------

const rgb = (colour) => (colour ? [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255) : null)
// Of these the second colour goes along when only the first is said: the rings of a white board are not brown.
const KIN = new Set(['wood', 'planks', 'leather', 'knit', 'scales', 'rust', 'weave', 'marble'])

const longer = (fields, value, times) => (times === 1 ? value : Object.fromEntries(Object.entries(value).map(([key, one]) => [key, typeof one === 'number' && ['length', 'offset'].includes(fields[key]?.kind) ? one * times : one])))

// coatedWith is a layer with all that it says, and what it does not: its colours as three numbers from 0 to 1 and its
// relief in metres. times is how much larger its patterns are than they say.
export function coatedWith({ times = 1, ...raw }) {
  const own = PAINTS[raw.kind]
  const fields = { ...own.fields, ...PAINTED }
  const layer = { kind: raw.kind, ...filled(fields, raw) }
  for (const [key, value] of Object.entries(own.base ?? {})) layer[key] ??= value
  let [color, color2] = [rgb(layer.color), rgb(layer.color2)]
  if (KIN.has(raw.kind) && raw.color && !raw.color2 && own.base.color2) {
    const [a, b] = [rgb(own.base.color), rgb(own.base.color2)]
    color2 = color.map((n, k) => Math.min(1, n * (b[k] / (a[k] || 1))))
  }
  const large = longer(fields, { ...layer, color, color2 }, times)
  // Relief that suits the pattern goes by how large that is.
  large.height = layer.height === null ? (own.high?.(large) ?? 0) : layer.height * times
  const masks = [...(layer.mask ?? []), ...(layer.select ? [{ by: 'select', select: layer.select }] : []), ...(raw.kind === 'stroke' ? [{ by: 'stroke', points: layer.points, radius: layer.radius, soft: layer.soft, dash: layer.dash, mirror: layer.mirror }] : [])]
  large.mask = masks.map((one) => maskedWith(one, times))
  return large
}

function maskedWith(raw, times) {
  const { fields, usual } = PLACED[raw.by]
  const out = { by: raw.by, ...filled({ ...fields, ...MASK }, raw) }
  for (const key of ['from', 'to', 'ragged']) out[key] ??= usual[key]
  // Another end alone goes along with the one that is said, where they would lie the wrong way round.
  if (out.to < out.from) out.to = raw.to === undefined ? Math.min(1, out.from + 0.1) : out.to
  if (out.from > out.to && raw.from === undefined) out.from = Math.max(0, out.to - 0.1)
  return longer(fields, out, times)
}

// needsOf says what a list of layers asks for besides the mesh: the pictures that they name, and whether they ask for the
// faces and points of the body.
export function needsOf(layers) {
  const files = new Set()
  let body = false
  for (const layer of layers) {
    if (layer.file) files.add(layer.file)
    if (layer.select) body = true
    for (const { by } of layer.mask ?? []) if (PLACED[by]?.needs === 'body') body = true
  }
  return { files: [...files], body }
}
