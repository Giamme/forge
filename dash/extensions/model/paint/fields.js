// fields.js: what a layer of a texture can say, that of a material as well as the paint on one object, and reading it. What
// the patterns are is in patterns.js, and where a layer is in masks.js.
import { fieldsFor, filled, read, readStrictly } from '../doc/fields.js'
import { MASK, MASKS, PATTERN, PATTERNS, PLACED, SMART, patterned } from './masks.js'
import { SQUARE } from './codes.js'
import { EMBLEMS, FRAMES } from './emblems.js'
import { WHATS } from './label.js'
import { LAYERS } from './patterns.js'
import { STROKES } from './strokes.js'
import { FONTS } from './type.js'
import { RETOUCH, WIDE, isWide } from './wide.js'

export { MASK }

const some = (kind, about, more = {}) => ({ kind, of: null, about, ...more })
export const SIZES = [256, 512, 1024, 2048, 4096]
export const MOST = { layers: 40, all: 200, deep: 4 } // side by side, in all, and groups within one another

// CHANNELS are what a texture says of each place, by the fields of a layer that work on them.
export const CHANNELS = ['color', 'roughness', 'metalness', 'height', 'glow', 'alpha']

const mask = (table) => ({ kind: 'kinds', by: 'by', table, common: MASK, of: null, most: 16, about: 'where it is: one { by, … } or a list of them, by one of the masks; everywhere when left out' })

// What stands before all else on a layer.
export const NAMED = {
  name: some('text', 'what it is called: parameters, and masks that somebody paints on it, find it by that', { most: 60 }),
  hidden: { kind: 'flag', of: false, about: 'it is left out for now' },
}

// What every layer can say.
export const LAYER = {
  color: some('colour', 'its colour; of a pattern with two, that of what stands out'),
  color2: some('colour', 'the other colour of the pattern. Where neither the layer nor its kind has one, what lies beneath shows there'),
  opacity: { kind: 'part', of: 1, about: 'how much it covers' },
  blend: { kind: 'choice', of: 'normal', from: ['normal', 'multiply', 'screen', 'overlay', 'soft', 'add', 'darken', 'lighten', 'subtract', 'difference', 'dodge', 'burn'], about: 'how its colour goes with what lies beneath' },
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
  only: { kind: 'names', of: null, from: CHANNELS, most: 6, about: 'works on nothing but these, whatever else it says or its kind brings: ["roughness"] has rust make rough and leave the colour' },
  mask: mask(MASKS),
}

const place = { kind: 'point', place: true, of: null, needed: true, about: 'the place on the body that its middle is at' }
const facing = some('way', 'where it is seen from; when left out from where the body looks there')
const mirror = PLACED.stroke.fields.mirror
const depth = some('length', 'how deep it goes into the body: more lets it lie on what is strongly bent', { some: true })

const worn = { kind: 'part', of: 0, about: 'how much of it is rubbed and torn off, its corners first. On chipped paint a mask by layer does better: it goes where the paint went' }
const font = { kind: 'choice', of: 'block', from: Object.keys(FONTS), about: 'its letters' }
const PRINTED = Object.keys(FONTS).filter((one) => one !== 'round') // our own letters are for engraving
const spacing = { kind: 'factor', of: 0, min: -0.2, max: 3, about: 'how much further apart its letters stand, in capitals: .1 to .3 for a word in small capitals' }
const weight = { kind: 'part', of: 0.4, about: 'how bold it is; .4 is as the face was drawn' }
const align = { kind: 'choice', of: 'center', from: ['left', 'center', 'right'], about: 'how its lines stand to one another' }
const signed = { kind: 'choice', from: Object.keys(EMBLEMS) }
const frame = some('choice', 'what its signs stand in, in place of what each has by itself', { from: Object.keys(FRAMES) })

// What a row of a label can say: what it is, by one of the first six, and how it looks.
const ROW = {
  text: some('text', 'words; \\n begins a new line, and " | " a new column: "SERIAL NO. | 0471\\nWEIGHT | 42 kg". What is too long gets smaller', { most: 600 }),
  code: some('text', 'a barcode of this text, which a scanner reads (Code 128), with the text below', { most: 40 }),
  square: some('text', 'a QR code of this text or address', { most: SQUARE }),
  signs: some('names', 'signs side by side', { from: Object.keys(EMBLEMS), most: 12 }),
  line: some('part', 'a line across, so thick as a part of the width: .005'),
  stripes: some('flag', 'a band of slanting stripes, black on the colour that band says, else on yellow'),
  high: some('part', 'how tall a capital, the bars, the square, the signs or the stripes are, as a part of the label\'s width: .03 is small print, .055 what is usual, .1 and more a heading'),
  font: some('choice', 'its letters, where they are not those of the label', { from: PRINTED }),
  weight: some('part', weight.about),
  spacing: some('factor', spacing.about, { min: -0.2, max: 3 }),
  align: some('choice', 'where it stands in its row, left when left out', { from: align.from }),
  ink: some('colour', 'its colour, where it is not that of the label'),
  band: some('colour', 'it lies on a band of this colour from side to side: a heading'),
  frame,
  gap: some('part', 'the room above it, as a part of the width'),
}
const oneThing = (row) => {
  const all = WHATS.filter((what) => row[what] !== undefined && row[what] !== false)
  if (all.length !== 1) throw new Error(all.length ? `a row is one thing, and this has ${all.join(' and ')}: give each a row of its own` : `a row says what it is by one of ${WHATS.join(', ')}`)
}

Object.assign(LAYERS, WIDE)
const STENCIL = patterned('a pattern that the paint goes through, fixed on the body: { "kind": "picture", "file": …, "scale": 0.3 }, where what is light lets it through, or any other: { "kind": "dots" }')

// What paint on one object has besides: layers with a place.
export const PAINTS = {
  stroke: {
    label: 'Brush stroke',
    about: 'a line of paint over the body, as a brush goes. Every other kind can go along a line as well, with a mask by stroke',
    fields: PLACED.stroke.fields,
    base: { color: '#c7382c' },
  },
  strokes: {
    label: 'Brush strokes',
    about: 'many strokes of one look, painted by hand one over the other: { "strokes": [{ "points", "radius", "erase" }, …] }',
    fields: { strokes: STROKES, stencil: STENCIL },
    base: { color: '#c7382c' },
  },
  decal: {
    label: 'Decal',
    about: 'a picture of the project pressed on in one place: a label, a sign, a face. Where it is clear, the body shows',
    fields: {
      file: { kind: 'text', of: null, most: 300, needed: true, about: 'the picture, a .png, .jpg, .webp or .svg, by its path in the project. Words in an .svg come in a font of the computer: turn them into outlines, or press them on by text' },
      at: place,
      size: { kind: 'length', of: 0.1, some: true, about: 'how wide it is' },
      worn,
      facing,
      depth,
      mirror,
    },
    base: { color: null },
  },
  text: {
    label: 'Text',
    about: 'words or a number pressed on in one place, in one of ten typefaces',
    fields: {
      text: { kind: 'text', of: null, most: 200, needed: true, about: 'the words; \\n begins a new line' },
      at: place,
      size: { kind: 'length', of: 0.05, some: true, about: 'how tall a capital is' },
      font,
      weight,
      spacing,
      align,
      worn,
      facing,
      depth,
      mirror,
    },
    base: { color: '#1c1d1f' },
  },
  label: {
    label: 'Label',
    about: 'a label, data plate or sign pressed on in one place, set from rows: headings, small print, barcodes, signs, lines, stripes. They find their places by themselves',
    fields: {
      rows: { kind: 'list', of: null, item: ROW, each: oneThing, most: 30, needed: true, about: 'what is on it from above down, each row one thing: [{ "text": "WARNING", "band": "#c8321f", "high": 0.09 }, { "text": "High voltage.\\nDisconnect first." }, { "code": "KX7-0098" }]' },
      at: place,
      size: { kind: 'length', of: 0.1, some: true, about: 'how wide it is' },
      tall: some('length', 'how tall it is; left out as tall as its rows need', { some: true }),
      paper: { kind: 'colour', of: '#e6e1d3', about: 'the colour of what it is printed on: paper, yellow, metal' },
      ink: { kind: 'colour', of: '#1b1b1a', about: 'the colour of what is printed' },
      clear: { kind: 'flag', of: false, about: 'it has no paper: only the ink is on the body, as sprayed through a stencil' },
      border: { kind: 'part', of: 0, about: 'a line round it, so thick as a part of its width: .01' },
      round: { kind: 'part', of: 0.015, about: 'how round its corners are, as a part of its width' },
      font: { kind: 'choice', of: 'block', from: PRINTED, about: 'its letters' },
      sign: some('choice', 'a sign at its left, beside all rows that lie on no band', signed),
      frame,
      worn,
      facing,
      depth,
      mirror,
    },
    base: { color: null, roughness: 0.6, metalness: 0 },
  },
  ...LAYERS,
  ...RETOUCH,
}

export const PAINTED = {
  ...LAYER,
  on: some('text', 'the layer of the material that it lies right on, by its name: it is only where that is, and what the material has over that goes over it too. Words on "Paint" chip off along with the paint, and scratches, rust and dirt run over them', { most: 60, layer: true }),
  mask: mask(PLACED),
  select: some('select', 'only on the faces that a choice means'),
}

// layered is a field that holds layers, and grouped the kind of layer that holds layers itself.
export const layered = (table, common, about) => ({ kind: 'kinds', by: 'kind', table, common, first: NAMED, of: null, most: MOST.layers, about, check: inBounds })
const grouped = (table, common) => ({
  label: 'Group',
  about: 'layers that go on as one: opacity, blend and mask are of all of them together. They work on what lies beneath the group as well',
  fields: { scale: { kind: 'factor', of: 1, min: 0.0001, max: 10_000, about: 'how much larger all patterns in it are than they say' }, ...SMART, layers: { ...layered(table, common, 'the layers in it, from below up'), least: 0, needed: true, check: undefined } },
  without: Object.keys(LAYER).filter((key) => !['opacity', 'blend', 'only', 'mask'].includes(key)),
  base: {},
  high: () => 0,
})
LAYERS.group = grouped(LAYERS, LAYER)
PAINTS.group = grouped(PAINTS, PAINTED)
for (const table of [LAYERS, PAINTS]) for (const [kind, one] of Object.entries(table)) one.kind = kind

// inBounds fails where a list of layers has too many of them, or groups too deep in one another.
export function inBounds(layers) {
  let all = 0
  const go = (list, deep) => {
    if (deep > MOST.deep) throw new Error(`groups ${MOST.deep} deep at most`)
    for (const layer of list) {
      all++
      if (layer.kind === 'group') go(layer.layers ?? [], deep + 1)
    }
  }
  go(layers, 0)
  if (all > MOST.all) throw new Error(`${MOST.all} layers at most, with those in groups`)
}

export const PAINT = {
  layers: layered(PAINTS, PAINTED, 'what is painted on it, from below up'),
  masks: { kind: 'list', of: null, most: 100, about: 'masks painted by hand on layers of its material, on this body alone: they go over the masks that those have', item: {
    layer: { kind: 'text', of: null, most: 60, needed: true, about: 'the layer of the material, by its name' },
    strokes: STROKES,
    full: { ...PLACED.strokes.fields.full, of: null, about: 'of a layer without any mask: whether they begin with all of it or with nothing. Left out it goes by the first stroke: with all where that rubs out' },
    how: PLACED.strokes.fields.how,
  } }, // prettier-ignore
  size: { kind: 'count', of: null, min: SIZES[0], max: SIZES.at(-1), about: 'how many pixels wide its picture is' },
}

// readPaint reads what an object says of the paint on it: { layers, size }, or only the layers.
export function readPaint(value) {
  const all = Array.isArray(value) || typeof value === 'string' || value?.kind ? { layers: value } : value
  const some = (list) => (Array.isArray(list) && !list.length ? undefined : list)
  if (all && typeof all === 'object' && some(all.layers) === undefined && some(all.masks) === undefined && (all.layers || all.masks)) return undefined
  const out = readStrictly(PAINT, all && typeof all === 'object' ? { ...all, layers: some(all.layers), masks: some(all.masks) } : all)
  if (!out.layers && !out.masks) throw new Error(`layers, which has to be said: ${PAINT.layers.about}`)
  if (out.size) out.size = sizeFor(out.size)
  return out
}

// sizeFor is the size of a picture that is nearest to what somebody said.
export const sizeFor = (n) => SIZES.reduce((best, one) => (Math.abs(Math.log2(one / n)) < Math.abs(Math.log2(best / n)) ? one : best))

export const readLayer = (value, table = LAYERS, common = LAYER) => read({ kind: 'kinds', by: 'kind', table, common, first: NAMED }, [value])[0]

// ---- filled in -----------------------------------------------------------------------------------------------

const rgb = (colour) => (colour ? [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255) : null)
// Of these the second colour goes along when only the first is said: the rings of a white board are not brown.
const KIN = new Set(['wood', 'planks', 'leather', 'knit', 'scales', 'rust', 'weave', 'marble'])

const longer = (fields, value, times) => (times === 1 ? value : Object.fromEntries(Object.entries(value).map(([key, one]) => [key, typeof one === 'number' && ['length', 'offset'].includes(fields[key]?.kind) ? one * times : one])))

// coatedWith is a layer with all that it says, and what it does not: its colours as three numbers from 0 to 1 and its
// relief in metres. times is how much larger its patterns are than they say.
export function coatedWith({ times = 1, ...raw }) {
  const own = PAINTS[raw.kind]
  const fields = fieldsFor({ table: PAINTS, common: PAINTED }, raw.kind)
  const layer = { kind: raw.kind, ...filled(fields, raw) }
  for (const [key, value] of Object.entries(own.base ?? {})) layer[key] ??= value
  let [color, color2] = [rgb(layer.color), rgb(layer.color2)]
  if (KIN.has(raw.kind) && raw.color && !raw.color2 && own.base.color2) {
    const [a, b] = [rgb(own.base.color), rgb(own.base.color2)]
    color2 = color.map((n, k) => Math.min(1, n * (b[k] / (a[k] || 1))))
  }
  const large = longer(fields, { ...layer, color, color2, glow: rgb(layer.glow) }, times)
  // Relief that suits the pattern goes by how large that is.
  large.height = layer.height === null || layer.height === undefined ? (own.high?.(large) ?? 0) : layer.height * times
  const masks = [...(layer.mask ?? []), ...(layer.stencil ? [{ by: 'pattern', pattern: layer.stencil, how: 'times' }] : []), ...(layer.select ? [{ by: 'select', select: layer.select }] : []), ...(raw.kind === 'stroke' ? [{ by: 'stroke', points: layer.points, radius: layer.radius, soft: layer.soft, dash: layer.dash, mirror: layer.mirror }] : []), ...(raw.kind === 'strokes' || (isWide(raw.kind) && raw.kind !== 'smudge' && layer.strokes) ? [{ by: 'strokes', strokes: layer.strokes, how: 'times', live: raw.live }] : [])]
  large.mask = masks.map((one) => maskedWith(one, times))
  if (raw.live) large.live = true
  return layer.only ? onlyOn(large) : large
}

// onlyOn is a layer that leaves all channels as they are but those that it names. bare says that its colours stay out, while
// a picture still says where it is.
function onlyOn(layer) {
  const works = new Set(layer.only)
  const out = { ...layer, bare: !works.has('color') }
  if (!works.has('roughness')) out.roughness = out.roughness2 = null
  if (!works.has('metalness')) out.metalness = null
  if (!works.has('height')) out.height = out.levels = 0
  if (!works.has('glow')) out.glow = null
  if (!works.has('alpha')) out.alpha = null
  return out
}

// patternWith is a pattern that says where something is, with all its fields.
export function patternWith(raw, times = 1) {
  const fields = fieldsFor({ table: PATTERNS, common: PATTERN }, raw.kind)
  return longer(fields, { ...PATTERNS[raw.kind].base, color2: null, ...filled(fields, raw), kind: raw.kind, ...(raw.kind === 'picture' ? { as: 'height' } : {}) }, times)
}

export function maskedWith(raw, times = 1) {
  const { fields, usual } = PLACED[raw.by]
  const out = { by: raw.by, ...filled(fieldsFor({ table: PLACED, common: MASK }, raw.by), raw) }
  // live is said by a pad (pad.js) of the strokes that somebody is just painting, and of is the mark of the layer that a mask goes by (linked).
  if (raw.live) out.live = true
  if (raw.of !== undefined) out.of = raw.of
  if (raw.by === 'group') return { ...out, from: 0, to: 1, ragged: 0, masks: out.masks.map((one) => maskedWith(one, times)) }
  for (const key of ['from', 'to', 'ragged']) out[key] ??= usual[key]
  if (raw.by === 'pattern') out.pattern = patternWith(raw.pattern, times)
  // Another end alone goes along with the one that is said, where they would lie the wrong way round.
  if (out.to < out.from) out.to = raw.to === undefined ? Math.min(1, out.from + 0.1) : out.to
  if (out.from > out.to && raw.from === undefined) out.from = Math.max(0, out.to - 0.1)
  return longer(fields, out, times)
}

// linked are layers without what only somebody who works on them needs to know, so that another name makes no texture anew. A
// mask by layer has in place of a name the mark of that layer, a number that the layer has too: it is the nearest of that name
// that lies further down. lost hears of each name that none has, with the layer whose mask says it.
export function linked(layers, lost = () => {}) {
  const marks = new Map() // a layer -> its mark
  const below = [] // those that lie further down than what is looked at
  const asks = (masks) => [masks ?? []].flat().some((one) => one.by === 'layer' || (one.by === 'group' && asks(one.masks)))
  const of = (masks, layer) => [masks].flat().map((mask) => {
    if (mask.by === 'group') return asks(mask) ? { ...mask, masks: of(mask.masks, layer) } : mask
    if (mask.by !== 'layer') return mask
    const { name, ...rest } = mask
    const wanted = String(name).trim().toLowerCase()
    const found = below.findLast((one) => one.name?.toLowerCase() === wanted)
    if (!found) return lost(name, layer), rest
    if (!marks.has(found)) marks.set(found, marks.size + 1)
    return { ...rest, of: marks.get(found) }
  })
  const go = (list) => list.map((layer) => {
    const { name: _, ...own } = layer
    if (asks(layer.mask)) own.mask = of(layer.mask, layer)
    if (layer.kind !== 'group') return below.push(layer), [layer, own]
    const { from: __, parameters: ___, ...rest } = own
    rest.layers = go(layer.layers)
    below.push(layer)
    return [layer, rest]
  })
  // A layer has its mark only once all that lie over it were asked.
  const marked = (pairs) => pairs.map(([layer, own]) => ({ ...own, ...(own.layers ? { layers: marked(own.layers) } : {}), ...(marks.has(layer) ? { mark: marks.get(layer) } : {}) }))
  return marked(go(layers))
}

// stacked puts the paint of an object on the layers of its material: on top of them, and what lies right on one of them (on)
// over that one and beneath all that comes after it. order says for each row of the material's own and then of the paint
// (rowsOf with up) which row of the whole it is, or is null where the paint simply comes last.
export function stacked(own, paint) {
  if (!paint.some(({ on }) => on)) return { layers: [...own, ...paint], order: null }
  const calls = (layer, name) => layer.name?.toLowerCase() === name || Boolean(layer.layers?.some((one) => calls(one, name)))
  const over = own.map(() => [])
  const last = []
  for (const layer of paint) {
    const { on, ...rest } = layer
    const at = on ? own.findLastIndex((one) => calls(one, on.trim().toLowerCase())) : -1
    const put = on ? { ...rest, mask: [...[layer.mask ?? []].flat(), { by: 'layer', name: on }] } : layer
    ;(over[at] ?? last).push([layer, put])
  }
  const layers = [...own.flatMap((one, i) => [[one, one], ...over[i]]), ...last]
  const begins = new Map()
  let row = 0
  const many = ({ layers: inner }) => 1 + (inner?.reduce((sum, one) => sum + many(one), 0) ?? 0)
  for (const [from] of layers) {
    begins.set(from, row)
    row += many(from)
  }
  return { layers: layers.map(([, put]) => put), order: [...own, ...paint].flatMap((one) => Array.from({ length: many(one) }, (_, i) => begins.get(one) + i)) }
}

// relinked are layers whose masks by layer follow other names: names says what layers are called now that were called otherwise,
// as { "Paint": "Old paint" }.
export function relinked(layers, names) {
  if (!layers || !Object.keys(names).length) return layers
  const of = (masks) => {
    const out = masks.map((mask) => {
      if (mask?.by === 'group') {
        const own = of(mask.masks)
        return own === mask.masks ? mask : { ...mask, masks: own }
      }
      return mask?.by === 'layer' && Object.hasOwn(names, mask.name) ? { ...mask, name: names[mask.name] } : mask
    })
    return out.some((one, i) => one !== masks[i]) ? out : masks
  }
  const out = layers.map((layer) => {
    const own = layer.layers ? relinked(layer.layers, names) : layer.layers
    const list = [layer.mask ?? []].flat()
    const masks = of(list)
    const on = layer.on && Object.hasOwn(names, layer.on) ? names[layer.on] : layer.on
    if (own === layer.layers && masks === list && on === layer.on) return layer
    return { ...layer, ...(on === layer.on ? {} : { on }), ...(masks === list ? {} : { mask: Array.isArray(layer.mask) ? masks : masks[0] }), ...(own === layer.layers ? {} : { layers: own }) }
  })
  return out.some((one, i) => one !== layers[i]) ? out : layers
}

// unlinked are the names that masks of some layers go by and that no layer further down has: [{ layer, name }]. under are
// layers that lie below them all, as those of a material do below the paint on one object.
export function unlinked(layers, under = []) {
  const lost = []
  const all = (list) => list.flatMap((layer) => [layer, ...(layer.layers ? all(layer.layers) : [])])
  const own = new Set(all(layers))
  linked([...under, ...layers], (name, layer) => own.has(layer) && lost.push({ layer, name }))
  const names = new Set(all(under).map((layer) => layer.name?.toLowerCase()))
  for (const layer of own) if (layer.on && !names.has(layer.on.trim().toLowerCase())) lost.push({ layer, name: layer.on })
  return lost
}

// needsOf says what a list of layers asks for besides the mesh: the pictures that they name, wherever in them, and whether
// they ask for the faces and points of the body.
export function needsOf(layers) {
  const files = new Set()
  let body = false
  const go = (value) => {
    if (value === null || typeof value !== 'object') return
    if (Array.isArray(value)) return typeof value[0] === 'number' ? undefined : value.forEach(go)
    if (typeof value.file === 'string') files.add(value.file)
    if (value.select || PLACED[value.by]?.needs === 'body') body = true
    for (const key in value) if (key !== 'points') go(value[key])
  }
  go(layers)
  return { files: [...files], body }
}
