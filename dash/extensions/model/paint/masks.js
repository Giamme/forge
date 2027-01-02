// masks.js: where a layer of a texture is: at the edges of a body, in its hollows, on what looks up. A mask is an entry of
// MASKS: { label, about, fields, usual, needs?, make }. usual are its from, to and ragged where it says none; needs names
// what of the ground (ground.js) has to be reckoned for it; make(mask, room) gives at(i, bit), a number from 0 to 1 for
// the i-th place of a bit of the ground. PLACED are those that have a place on one body, for its paint.
import { cells, CELL, clouds, ridges, step } from './noise.js'
import { RAD, distance, sub, unit } from '../geo/vec.js'
import { Paths } from './wide.js'
import { FORMULA, spotted } from './formula.js'
import { LAYERS } from './patterns.js'
import { STROKES, laid, mirrored } from './strokes.js'

const scale = (of, about) => ({ kind: 'length', of, some: true, about })
const part = (of, about) => ({ kind: 'part', of, about })
const width = (about) => ({ kind: 'length', of: null, some: true, about })

const SIDES = { right: [1, 0, 0], left: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], front: [0, 0, 1], back: [0, 0, -1], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] }
const wayOf = (way) => (typeof way === 'string' ? SIDES[way] : unit(way))

export const MASKS = {
  edges: {
    label: 'Edges',
    about: 'where the body turns outwards: worn paint, bright metal, light on corners',
    fields: { width: width('how far it reaches from an edge; when left out a fiftieth of the body') },
    usual: { from: 0.25, to: 0.6, ragged: 0.5 },
    needs: 'bends',
    make: (_, { bend }) => (i, { n }) => Math.max(0, bend[n[i]]),
  },
  wear: {
    label: 'Worn off',
    about: 'where paint, varnish or a skin has come off: in flakes with hard, torn borders, along edges in some stretches and not in others, seldom on open faces. With invert it is where the paint still is',
    fields: {
      amount: part(0.4, 'how much has come off: 0 nothing, 1 nearly all'),
      width: width('how far it reaches from an edge that sticks out, and a quarter of that from one that lies lower; when left out a thirtieth of the body, and less on what is narrow, as a strap'),
      size: scale(0.012, 'how large a flake is'),
      patchy: part(0.6, '0 wears all edges alike, 1 some stretches of them badly and others not at all'),
      open: part(0.3, 'how much of it is on open faces, away from the edges'),
      seed: { kind: 'count', of: 1, min: 0, max: 99999, about: 'another number wears other places' },
    },
    usual: { from: 0, to: 1, ragged: 0 },
    needs: 'turns',
    make: wornOff,
  },
  layer: {
    label: 'Another layer',
    about: 'where a layer further down is, by its name, or along its border: the lip of chipped paint, rust in a chip, a stain around it, what runs down from it. grow goes beyond its border, band takes only a strip along that, down lets it run',
    fields: {
      name: { kind: 'text', of: null, most: 60, needed: true, layer: true, about: 'the layer, by its name' },
      grow: { kind: 'offset', of: 0, about: 'so many metres beyond its border, below 0 within it' },
      band: width('only a strip of that width along the border, from where grow is outwards'),
      fade: { kind: 'length', of: 0, about: 'over how many metres it fades out' },
      torn: { kind: 'length', of: 0, about: 'how far its border is moved about by chance' },
      down: width('only what runs down from it, so far at the most'),
      thin: { kind: 'length', of: 0.004, some: true, about: 'of what runs down: how wide one run is' },
      amount: part(0.5, 'of what runs down: how many runs there are'),
      seed: { kind: 'count', of: 1, min: 0, max: 99999, about: 'another number gives other runs and another torn border' },
    },
    usual: { from: 0, to: 1, ragged: 0 },
    needs: 'anchor',
    make: besides,
  },
  hollows: {
    label: 'Hollows',
    about: 'where little light comes to, and where it turns inwards: dirt, moss, rust, dust',
    fields: { width: width('how far away the walls of a hollow may be; when left out a third of the body') },
    usual: { from: 0.15, to: 0.6, ragged: 0.35 },
    needs: 'both',
    make: (_, { bend, shade }) => (i, { n }) => Math.min(1, Math.max(0, -bend[n[i]]) * 0.6 + (1 - shade[n[i]]) * 1.15),
  },
  height: {
    label: 'Height',
    about: 'from 0 at the foot of the body to 1 at its top, or along another axis: splashes from the ground, a fade',
    fields: { along: { kind: 'choice', of: 'y', from: ['x', 'y', 'z'], about: 'the axis' } },
    usual: { from: 0, to: 1, ragged: 0 },
    make({ along }, { box }) {
      const k = 'xyz'.indexOf(along)
      const [low, long] = [box.min[k], box.max[k] - box.min[k] || 1]
      return (i, bit) => (bit.at[i * 3 + k] - low) / long
    },
  },
  facing: {
    label: 'Facing',
    about: 'what looks a way: snow and dust on top, moss to the north',
    fields: { way: { kind: 'way', of: 'up', about: 'the way' }, within: { kind: 'angle', of: 70, min: 1, max: 180, about: 'how far past it faces may look until nothing is left' } },
    usual: { from: 0.15, to: 0.6, ragged: 0.3 },
    make({ way, within }) {
      const [x, y, z] = wayOf(way)
      const least = Math.cos(within * RAD)
      return (i, { looks }) => Math.max(0, (looks[i * 3] * x + looks[i * 3 + 1] * y + looks[i * 3 + 2] * z - least) / (1 - least))
    },
  },
  noise: {
    label: 'Clouds',
    about: 'by chance, in patches: from and to near one another have a sharp border',
    fields: {
      scale: scale(0.1, 'how wide a patch is'),
      style: { kind: 'choice', of: 'soft', from: ['soft', 'ridged', 'cells', 'cracks'], about: 'as the layer noise has them' },
      detail: { kind: 'count', of: 4, min: 1, max: 8, about: 'how many times finer ones lie over it' },
      stretch: { kind: 'point', of: [1, 1, 1], about: 'how much longer it is along x, y and z' },
      seed: { kind: 'count', of: 1, min: 0, max: 99999, about: 'another number gives other patches' },
    },
    usual: { from: 0.42, to: 0.58, ragged: 0 },
    make({ scale: s, style, detail, stretch, seed }, { px, tile }) {
      const size = tile ? tile / Math.max(1, Math.round(tile / s)) : s
      const w = tile ? Math.max(1, Math.round(tile / s)) : 0
      const [sx, sy, sz] = stretch.map((n) => size * (tile ? 1 : n || 1))
      const octaves = Math.max(1, Math.min(detail, Math.floor(Math.log2(Math.max(1, s / (px * 1.6)))) + 1))
      return (i, { at }) => {
        const [x, y, z] = [at[i * 3] / sx, at[i * 3 + 1] / sy, at[i * 3 + 2] / sz]
        if (style === 'soft') return 0.5 + 0.55 * clouds(x, y, z, octaves, seed, w, w)
        if (style === 'ridged') return ridges(x, y, z, octaves, seed, w, w)
        cells(x, y, z, seed, w, w)
        return style === 'cells' ? CELL[2] : 1 - step(0.03, 0.14, CELL[1] - CELL[0])
      }
    },
  },
  relief: {
    label: 'Relief',
    about: 'how high what lies beneath stands: 1 on top of it, 0 in its joints and cracks. invert has moss in the joints of a wall',
    fields: {},
    usual: { from: 0.3, to: 0.7, ragged: 0 },
    make: () => (i, { relief, low, high }) => (high > low ? (relief[i] - low) / (high - low) : 1),
  },
  mark: {
    label: 'Mask of the body',
    about: 'as strongly as a mark of the body says (guide mesh: mark)',
    fields: { name: { kind: 'text', of: null, most: 60, needed: true, about: 'its name' } },
    usual: { from: 0, to: 1, ragged: 0 },
    needs: 'body',
    make: ({ name }, { ground }) => ground.marked(name),
  },
  tag: {
    label: 'Named faces',
    about: 'on faces that were given a name (guide mesh: tag)',
    fields: { name: { kind: 'text', of: null, most: 60, needed: true, about: 'the name' } },
    usual: { from: 0, to: 1, ragged: 0 },
    needs: 'body',
    make: ({ name, lent }, { ground }) => (lent && !ground.hasTag(name) ? () => 0 : ground.chosen({ tag: name })),
  },
}

// PATTERNS are the layers whose pattern can say where something is: in a mask, or as a stencil that strokes go through. PATTERN
// is what each of them can say there besides its own.
export const PATTERNS = Object.fromEntries(Object.entries(LAYERS).filter(([kind, { filter }]) => kind !== 'fill' && !filter))
export const PATTERN = {
  turn: { kind: 'angle', of: 0, min: -360, max: 360, about: 'turns it on its side of the body' },
  warp: { kind: 'factor', of: 0, max: 5, about: 'how much it is pushed about, so that nothing in it is straight' },
  seed: { kind: 'count', of: 1, min: 0, max: 99999, about: 'another number gives another one of the same kind' },
}
export const patterned = (about, more = {}) => ({ kind: 'kinds', by: 'kind', table: PATTERNS, common: PATTERN, single: true, of: null, about, ...more })
MASKS.pattern = {
  label: 'Pattern',
  about: 'by any of the patterns that a layer can have: bricks, dots, wood, or what is light in a picture',
  fields: { pattern: patterned('{ "kind": "dots", "scale": 0.02 }: a kind of layer with its own fields; where its first colour would be, there is the layer', { needed: true }) },
  usual: { from: 0, to: 1, ragged: 0 },
}

MASKS.formula = {
  label: 'Formula',
  about: 'where a formula of yours says: 1 is there, 0 is not (guide textures)',
  fields: { ...FORMULA, seed: PATTERN.seed },
  usual: { from: 0, to: 1, ragged: 0 },
  make(mask, room) {
    const at = spotted(mask, room)
    return (i, bit) => at(i, bit, bit.at[i * 3], bit.at[i * 3 + 1], bit.at[i * 3 + 2])
  },
}

export const PLACED = {
  ...MASKS,
  select: {
    label: 'Choice',
    about: 'on the faces that a choice means (guide mesh); with soft or a mark in it, as strongly as it says',
    fields: { select: { kind: 'select', of: null, needed: true, about: 'the choice' } },
    usual: { from: 0, to: 1, ragged: 0 },
    needs: 'body',
    make: ({ select }, { ground }) => ground.chosen(select),
  },
  near: {
    label: 'Near a place',
    about: 'in a ball about a place, or all round a line through several: a horn, a leg, a finger, on all its sides',
    fields: {
      at: { kind: 'point', place: true, of: null, about: 'the place' },
      points: { kind: 'points', of: null, least: 1, about: 'or the places of the line, best within the body' },
      radius: scale(0.1, 'how far it reaches'),
      soft: part(0.5, 'how much of that it fades out over'),
      mirror: { kind: 'names', from: ['x', 'y', 'z'], of: null, most: 3, about: 'x, y or z, or a list of them: the same on the other side of the body’s own middle' },
    },
    usual: { from: 0, to: 1, ragged: 0 },
    make({ at, points, radius, soft, mirror }) {
      const line = points ?? (at ? [at] : null)
      if (!line) throw new Error('near: at, a place, or points, those of a line')
      const parts = mirrored([line], mirror).flatMap((one) => (one.length > 1 ? one.slice(1).map((b, i) => [one[i], b]) : [[one[0], one[0]]])).map(([a, b]) => [a, sub(b, a), distance(a, b) ** 2])
      return (i, bit) => {
        const [x, y, z] = [bit.at[i * 3], bit.at[i * 3 + 1], bit.at[i * 3 + 2]]
        let least = Infinity
        for (const [a, d, long] of parts) {
          const [u, v, w] = [x - a[0], y - a[1], z - a[2]]
          const t = long > 0 ? Math.min(1, Math.max(0, (u * d[0] + v * d[1] + w * d[2]) / long)) : 0
          least = Math.min(least, Math.hypot(u - d[0] * t, v - d[1] * t, w - d[2] * t))
        }
        return 1 - step(radius * (1 - soft), radius, least)
      }
    },
  },
  stroke: {
    label: 'Brush',
    about: 'along a line over the body, as a brush goes: between its places it stays on the surface',
    fields: {
      points: { kind: 'points', of: null, least: 1, needed: true, about: 'places on the body that it goes through' },
      radius: scale(0.03, 'how wide the brush is, from its middle'),
      soft: part(0.4, 'how much of that it fades out over'),
      dash: { kind: 'length', of: null, some: true, about: 'a seam: stitches as long as this, with gaps half as long between them' },
      mirror: { kind: 'names', from: ['x', 'y', 'z'], of: null, most: 3, about: 'x, y or z, or a list of them: the same on the other side of the body’s own middle' },
    },
    usual: { from: 0, to: 1, ragged: 0 },
    needs: 'tree',
    make: brushed,
  },
  strokes: {
    label: 'Painted',
    about: 'painted by hand: strokes that show the layer and strokes that rub it out, in their order. After other masks it goes over what those leave',
    fields: {
      strokes: STROKES,
      full: { kind: 'flag', of: false, about: 'begins with all of it, for strokes that rub out, in place of nothing' },
      how: { kind: 'choice', of: 'over', from: ['over', 'times', 'plus', 'less'], about: 'with those before it in the list: over goes on from what they leave' },
    },
    usual: { from: 0, to: 1, ragged: 0 },
    needs: 'tree',
    make({ strokes, full, live }, { spots, pad, pictures }) {
      const own = live ? pad.take(spots, strokes, full, pictures) : { ...laid(spots, strokes, pictures), full }
      const { keep, add } = own
      return Object.assign((i, { n }) => (own.full ? keep[n[i]] : 0) + add[n[i]], { over: (v, i, { n }) => keep[n[i]] * v + add[n[i]] })
    },
  },
}

// several is a mask that is made of others: they work together as one, so that it can be turned round, narrowed down, or
// taken along as a whole. What a mask came from on the shelf, and what one turns of it, stands on such a one.
const several = (table, common) => ({
  label: 'Several',
  about: 'several masks that go on as one, such as one from the shelf: invert and how are of all of it',
  fields: {
    name: { kind: 'text', of: null, most: 60, about: 'what it is called' },
    ...SMART,
    masks: { kind: 'kinds', by: 'by', table, common, of: null, least: 0, most: 16, needed: true, about: 'the masks in it, one after the other, as in a list of them' },
  },
  without: ['to', 'ragged'],
  usual: { from: 0, to: 1, ragged: 0 },
})

// What something says that came from the shelf, or that somebody can turn by a few names (smart.js).
export const SMART = {
  from: { kind: 'text', of: null, most: 80, about: 'what on the shelf it was made from' },
  parameters: { kind: 'named', of: null, about: 'what one turns of it, by names of your own: { "Wear": { "sets": "Paint/opacity" } }', item: {
    about: { kind: 'text', of: null, most: 200, about: 'what it does' },
    sets: { kind: 'targets', of: null, needed: true, about: 'the fields that it turns: "Rust/opacity", "Rust/mask/1/from", "color"; or { "at", "low", "high" } for one that goes from low to high while it goes from 0 to 1; or a list' },
  } }, // prettier-ignore
}

// What every mask can say besides its own fields. What is null is as it is usual for its kind.
const some = (kind, about) => ({ kind, of: null, about })
export const MASK = {
  from: some('part', 'what is less than this is nothing'),
  to: some('part', 'what is more than this is all'),
  ragged: some('part', 'how uneven its border is'),
  invert: { kind: 'flag', of: false, about: 'all but that' },
  how: { kind: 'choice', of: 'times', from: ['times', 'plus', 'less'], about: 'with those before it in the list: only where both are, also there, or not there' },
}
MASKS.group = several(MASKS, MASK)
PLACED.group = several(PLACED, MASK)
for (const table of [MASKS, PLACED]) for (const [kind, one] of Object.entries(table)) one.kind = kind

// wornOff is where paint has come off. How near to an edge a place is counts, and clouds of three sizes: long ones, for the
// stretches, those as large as a few flakes, and fine ones, with small cells among them that come off as a whole, as flakes
// do. What is far from the border by the large ones alone is not asked for the fine ones.
function wornOff({ amount, size, patchy, open, seed }, { turns, px }) {
  if (!amount) return () => 0
  // From how much on it has come off: between what hardly any place has, and what nearly all have.
  const least = 1.32 - 1.5 * amount ** 0.8
  const hard = Math.min(0.05, Math.max(0.008, (0.1 * px) / size))
  const octaves = Math.max(1, Math.min(4, Math.floor(Math.log2(Math.max(1, (size * 0.7) / (px * 1.6)))) + 1))
  const flakes = size * 0.34 > px * 1.5
  const by = px * 0.25
  const fine = (x, y, z) => {
    const s = size * 0.7
    const a = clouds(x / s, y / s, z / s, octaves, seed + 2)
    if (!flakes) return a * 0.17
    const c = size * 0.34
    cells(x / c + a * 0.5, y / c, z / c - a * 0.5, seed + 3)
    return a * 0.13 + (CELL[2] - 0.5) * 0.2
  }
  return (i, { n, at, looks }) => {
    const [x, y, z] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]
    // What sticks out of the whole body wears broadly, also where it is rounded off. An edge that has a fold beside it, as that
    // of a recess or of a rib, hardly turns when it is seen from so far: it wears in a narrow line, and not everywhere.
    const e = Math.min(1, Math.max(0, turns[0][n[i]] * 0.92, turns[1][n[i]] * 0.64))
    const long = size * 12
    const some = size * 3
    const a = clouds(x / long, y / long, z / long, 2, seed)
    const b = clouds(x / some, y / some, z / some, 3, seed + 1)
    // On an edge the stretches count, on open faces only what both clouds have a lot of.
    // An edge wears before all else, so that without more it would be bare from end to end: where the long clouds are thin, it is whole.
    const whole = e * Math.max(0, patchy * 2 - 1) * (1 - 0.9 * amount) * 1.2 * step(0.1, -0.15, a)
    const c = e * 1.15 + a * (0.25 + 0.6 * patchy) + b * 0.42 - (1 - e) * (0.42 - 0.6 * open) - whole
    if (c < least - 0.24) return 0
    if (c > least + 0.24) return 1
    // Four places within the spot, so that its border is no stair.
    const [lx, ly, lz] = [looks[i * 3], looks[i * 3 + 1], looks[i * 3 + 2]]
    const [ux, uy, uz] = Math.abs(ly) < 0.9 ? [lz, 0, -lx] : [0, -lz, ly]
    const k = by / (Math.hypot(ux, uy, uz) || 1)
    const [px1, py1, pz1] = [ux * k, uy * k, uz * k]
    const [px2, py2, pz2] = [ly * pz1 - lz * py1, lz * px1 - lx * pz1, lx * py1 - ly * px1]
    let sum = 0
    for (let q = 0; q < 4; q++) {
      const [s, t] = [q & 1 ? 1 : -1, q & 2 ? 1 : -1]
      sum += step(least - hard, least + hard, c + fine(x + px1 * s + px2 * t, y + py1 * s + py2 * t, z + pz1 * s + pz2 * t))
    }
    return sum / 4
  }
}

// besides is where another layer is that lies further down, or what is along its border (anchor.js). One that is not there
// is nowhere.
function besides({ grow, band, fade, torn, down, thin, amount, seed }, { anchor, spots, px }) {
  if (!anchor) return () => 0
  const paths = () => spots.keep('paths', () => new Paths(spots))
  let [list, made] = [null, -1]
  const asked = (work) => {
    if (made !== anchor.made) [list, made] = [work(), anchor.made]
    return list
  }
  if (down) return (i, { n }) => asked(() => anchor.runs({ down, thin, amount, seed }, paths()))[n[i]]
  if (!grow && !band && !fade && !torn) return (i, { n }) => anchor.cover[n[i]]
  const reach = Math.abs(grow) + (band ?? 0) + fade + torn
  const half = px * 0.6
  const wide = torn * 3 // it swings far out in some places
  const fine = torn * 0.7 // and is ragged everywhere, as what breaks is
  return (i, { n, at }) => {
    let d = asked(() => anchor.far(reach, paths()))[n[i]] - grow
    if (torn && Math.abs(d) < torn * 1.5 + fade + half + (band ?? 0)) d += (clouds(at[i * 3] / wide, at[i * 3 + 1] / wide, at[i * 3 + 2] / wide, 4, seed + 11) + clouds(at[i * 3] / fine, at[i * 3 + 1] / fine, at[i * 3 + 2] / fine, 2, seed + 12) * 0.55) * torn
    return band ? step(-half, half, d) * (1 - step(band - half, band + half + fade, d)) : 1 - step(-half, half + fade, d)
  }
}

// brushed is how strongly a brush was at a place: it does not go through a body to its other side.
function brushed({ points, radius, soft, dash, mirror }, { ground, px }) {
  const lines = mirrored([points], mirror).map((line) => ground.along(line, Math.max(radius, ground.long / 60)).map((p) => ({ p, look: ground.lookAt(p) })))
  const parts = lines.flatMap((line) => (line.length === 1 ? [[line[0], line[0]]] : line.slice(1).map((to, i) => [line[i], to])))
  // How far along its line each bit begins, for the stitches of a seam.
  const begins = dash ? lines.flatMap((line) => line.slice(0, Math.max(1, line.length - 1)).reduce((out, { p }, i) => [...out, i ? out[i - 1] + distance(line[i - 1].p, p) : 0], [])) : null
  const inner = Math.min(radius * (1 - soft), radius - px)
  const boxes = parts.map(([a, b]) => [0, 1, 2].flatMap((k) => [Math.min(a.p[k], b.p[k]) - radius, Math.max(a.p[k], b.p[k]) + radius]))
  const whole = boxes.reduce((all, box) => all.map((n, i) => Math[i % 2 ? 'max' : 'min'](n, box[i])))
  const ways = parts.map(([a, b]) => ({ way: b.p.map((n, k) => n - a.p[k]), square: distance(a.p, b.p) ** 2 }))
  return (i, { at, looks }) => {
    const [x, y, z] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]
    if (x < whole[0] || x > whole[1] || y < whole[2] || y > whole[3] || z < whole[4] || z > whole[5]) return 0
    let best = 0
    for (let n = 0; n < parts.length; n++) {
      const box = boxes[n]
      if (x < box[0] || x > box[1] || y < box[2] || y > box[3] || z < box[4] || z > box[5]) continue
      const [a, b] = parts[n]
      const { way, square } = ways[n]
      const [dx, dy, dz] = [x - a.p[0], y - a.p[1], z - a.p[2]]
      const t = square > 0 ? Math.min(1, Math.max(0, (dx * way[0] + dy * way[1] + dz * way[2]) / square)) : 0
      const d = Math.hypot(dx - way[0] * t, dy - way[1] * t, dz - way[2] * t)
      if (d >= radius) continue
      let away = 0
      for (let k = 0; k < 3; k++) away += (a.look[k] + (b.look[k] - a.look[k]) * t) * looks[i * 3 + k]
      let v = (1 - step(inner, radius, d)) * step(-0.25, 0.2, away)
      if (dash) {
        const from = (begins[n] + Math.sqrt(square) * t) % (dash * 1.5)
        v *= step(0, px, from) * (1 - step(dash - px, dash, from))
      }
      if (v > best) best = v
    }
    return best
  }
}
