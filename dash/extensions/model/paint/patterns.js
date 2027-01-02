// patterns.js: what a layer of a texture may show: wood, brick, rust, cloth. A pattern is an entry of LAYERS:
//   { label, about, fields, base, high, flat?, unit?, make }
//   fields   what it can be told besides what every layer can (fields.js)
//   base     what a layer of it is where it says nothing: its colours, how rough it is
//   high     its relief in metres where the layer says none
//   flat     it lies on a surface, as tiles do, and is told how far along it a place is; all others go through a body, as
//            wood does, and are told a place in it
//   unit     of a flat one: after how far, both ways, it begins again
//   without  what every layer can say and this one has no use for
//   whole    it is asked as (layer, room) => at(i, bit, x, y, z, out): it knows more of a spot than where it is (formula.js)
//   own      it says itself where it lies, also when it has two colours, as rust does: of all others two colours lie everywhere
//   filter   it brings nothing of its own, but changes what lies beneath: adjust.js, wide.js
//   make     (layer, room) => at(x, y, z, out), which says of a place, in metres:
//            out[0] from 1, its first colour, to 0, its second; out[1] how high it is, from 0 to 1; out[2] how much of it
//            is there; out[3] how much lighter or darker it is there, 0 being not at all
// room is { box, px, tile, wraps, picture }: the box of the body, how large the smallest place is that can be told apart,
// how wide a square is that goes on into itself, 0 for a body, how many units of a flat one lie in it, and the picture
// that the layer names. The same layer always makes the same, however large the picture is.
import { ADJUST } from './adjust.js'
import { FORMULA, spotted } from './formula.js'
import { CELL, cells, chance, clouds, ridges, soft, step } from './noise.js'

const scale = (of, about) => ({ kind: 'length', of, some: true, about })
const part = (of, about) => ({ kind: 'part', of, about })
const wrap = (n, w) => (w ? ((n % w) + w) % w : n)
const clamp = (n, low = 0, high = 1) => (n < low ? low : n > high ? high : n)

// fitted is how large a pattern is in a square that goes on into itself: so that it goes in it a whole number of times:
// [its size, that number], or [its size, 0] on a body.
const fitted = (size, { tile }) => (tile ? [tile / Math.max(1, Math.round(tile / size)), Math.max(1, Math.round(tile / size))] : [size, 0])

// fine is how many times a noise may be made finer until nobody could see it.
const fine = (size, octaves, { px }) => Math.max(1, Math.min(octaves, Math.floor(Math.log2(Math.max(1, size / (px * 1.6)))) + 1))
// shown goes from 0 for what is too small to be seen to 1.
const shown = (size, { px }) => step(1, 2.6, size / px)

const LAY = { kind: 'choice', of: 'sides', from: ['sides', 'around', 'front', 'top', 'places'], about: 'how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap' }

export const LAYERS = {
  fill: {
    label: 'All over',
    about: 'the same everywhere: a coat of paint, dust, a stain, most often with a mask; or only another roughness, metalness or glow',
    fields: {},
    base: { color: null },
    high: () => 0,
    make: () => (x, y, z, out) => {
      out[0] = out[2] = 1
      out[1] = 1
      out[3] = 0
    },
  },
  noise: {
    label: 'Clouds',
    about: 'by chance: clouds and stains, sharp crests, pebbles, or a net of cracks. With color2 it covers all, without only where it is strong',
    fields: {
      scale: scale(0.1, 'how wide one cloud is'),
      style: { kind: 'choice', of: 'soft', from: ['soft', 'ridged', 'cells', 'cracks'], about: 'soft clouds, ridged crests, cells as pebbles lie, cracks between them' },
      detail: { kind: 'count', of: 4, min: 1, max: 8, about: 'how many times finer ones lie over it' },
      contrast: part(0.5, 'how hard it goes from one to the other: 1 has a sharp border'),
      amount: part(0.5, 'how much of it there is'),
      stretch: { kind: 'point', of: [1, 1, 1], about: 'how much longer it is along x, y and z: [1, 6, 1] runs down' },
      width: part(0.12, 'of cracks: how wide they are against a cell'),
    },
    base: { color: null, color2: null },
    high: ({ scale: s, style }) => (style === 'cracks' ? -s * 0.06 : style === 'cells' ? s * 0.12 : s * 0.05),
    make: noisy,
  },
  wood: {
    label: 'Wood',
    about: 'cut from a trunk: its rings run through the body, with fibres along it, pores and knots',
    fields: {
      scale: scale(0.008, 'how far apart the rings are'),
      along: { kind: 'choice', of: 'long', from: ['long', 'x', 'y', 'z'], about: 'the axis that it grew along; long is the longest side of the body' },
      grain: part(0.5, 'how much of its fibres and pores shows'),
      rings: part(0.6, 'how much of its rings shows'),
      knots: part(0, 'how many knots it has'),
    },
    base: { color: '#c39a66', color2: '#7d5432', roughness: 0.62, roughness2: 0.74 },
    high: ({ scale: s }) => s * 0.02,
    make: wooden,
  },
  planks: {
    label: 'Planks',
    about: 'boards side by side, each of its own wood. They lie along x: turn 90 stands them up',
    flat: true,
    fields: {
      scale: scale(0.14, 'how wide a board is'),
      length: scale(1.6, 'how long it is'),
      gap: { kind: 'length', of: 0.003, about: 'how wide the gaps are' },
      vary: part(0.35, 'how much one differs from the other'),
      grain: part(0.6, 'how much of the wood shows'),
      knots: part(0.2, 'how many knots they have'),
      lay: LAY,
    },
    base: { color: '#b08655', color2: '#6d4a2c', roughness: 0.66, roughness2: 0.8 },
    high: ({ gap }) => Math.max(gap * 1.2, 0.0008),
    unit: ({ scale: s, length, gap }) => [length + gap, s + gap],
    make: boards,
  },
  marble: {
    label: 'Marble',
    about: 'veins that run through it, a few strong ones and many fine',
    fields: {
      scale: scale(0.25, 'how far the strong veins are apart'),
      veins: part(0.5, 'how many there are'),
      sharp: part(0.6, 'how thin they are'),
      bent: part(0.5, 'how much they wind'),
    },
    base: { color: '#ece9e3', color2: '#6f6e72', roughness: 0.16, roughness2: 0.26 },
    high: () => 0,
    make: veined,
  },
  brick: {
    label: 'Brick',
    about: 'a wall of bricks: color is theirs, color2 that of the mortar',
    flat: true,
    fields: {
      scale: scale(0.22, 'how long a brick is'),
      tall: part(0.31, 'how high it is against its length'),
      gap: part(0.05, 'how wide the mortar is against its length'),
      shift: part(0.5, 'how far each row is moved against the one below'),
      vary: part(0.35, 'how much one differs from the other'),
      worn: part(0.5, 'how uneven their edges are'),
      lay: LAY,
    },
    base: { color: '#9d4f38', color2: '#b5aa9b', roughness: 0.88, roughness2: 0.96 },
    high: ({ scale: s, gap }) => s * Math.max(gap, 0.01) * 0.7,
    unit: ({ scale: s, tall, gap, shift }) => [s * (1 + gap), s * (Math.max(tall, 0.02) + gap) * turnsIn(shift)],
    make: walled,
  },
  tiles: {
    label: 'Tiles',
    about: 'square tiles, six-sided ones, or round cobbles: color is theirs, color2 that of the joints',
    flat: true,
    fields: {
      scale: scale(0.2, 'how wide a tile is'),
      form: { kind: 'choice', of: 'square', from: ['square', 'hexagon', 'cobble'], about: 'their form' },
      gap: part(0.03, 'how wide the joints are against a tile'),
      vary: part(0.12, 'how much one differs from the other'),
      round: part(0.15, 'how round their edges are'),
      lay: LAY,
    },
    base: { color: '#d8d3c8', color2: '#8a857b', roughness: 0.32, roughness2: 0.92 },
    high: ({ scale: s, gap, form }) => (form === 'cobble' ? s * 0.16 : s * Math.max(gap, 0.01) * 0.5),
    unit: ({ scale: s, form }) => (form === 'hexagon' ? [s, s * Math.sqrt(3)] : [s, s]),
    make: tiled,
  },
  weave: {
    label: 'Weave',
    about: 'threads over and under one another: linen, twill, a basket. color runs one way, color2 the other',
    flat: true,
    fields: {
      scale: scale(0.002, 'how far apart the threads are'),
      form: { kind: 'choice', of: 'plain', from: ['plain', 'twill', 'basket'], about: 'how they cross: one by one, in slanting lines, two by two' },
      loose: part(0.25, 'how much of what is under it shows between the threads, and how uneven they are'),
      lay: LAY,
    },
    base: { color: '#c9bda6', color2: '#b7a98e', roughness: 0.92 },
    high: ({ scale: s }) => s * 0.35,
    unit: ({ scale: s, form }) => [s, s].map((n) => n * { plain: 2, twill: 4, basket: 4 }[form]),
    make: woven,
  },
  knit: {
    label: 'Knit',
    about: 'stitches of wool in rows',
    flat: true,
    fields: { scale: scale(0.008, 'how wide a stitch is'), loose: part(0.3, 'how uneven they are'), lay: LAY },
    base: { color: '#a8584a', color2: '#5e2a25', roughness: 0.95 },
    high: ({ scale: s }) => s * 0.3,
    unit: ({ scale: s }) => [s, s * 0.78],
    make: knitted,
  },
  denim: {
    label: 'Denim',
    about: 'blue threads over white ones in slanting lines, worn unevenly',
    flat: true,
    fields: { scale: scale(0.0012, 'how far apart the threads are'), loose: part(0.5, 'how much of the white shows'), lay: LAY },
    base: { color: '#33476e', color2: '#c3c9d2', roughness: 0.9 },
    high: ({ scale: s }) => s * 0.3,
    unit: ({ scale: s }) => [s * 3, s * 3],
    make: denim,
  },
  leather: {
    label: 'Leather',
    about: 'grained skin: small cushions with creases between them, and longer folds',
    fields: { scale: scale(0.004, 'how wide a cushion is'), folds: part(0.4, 'how much of the longer folds shows') },
    base: { color: '#75492f', color2: '#3f2517', roughness: 0.52, roughness2: 0.7 },
    high: ({ scale: s }) => s * 0.12,
    make: grained,
  },
  scales: {
    label: 'Scales',
    about: 'of a fish or a dragon, or shingles: each lies over the next one below it',
    flat: true,
    fields: { scale: scale(0.03, 'how wide a scale is'), form: { kind: 'choice', of: 'round', from: ['round', 'pointed', 'square'], about: 'the form of their ends' }, vary: part(0.25, 'how much one differs from the other'), lay: LAY },
    base: { color: '#5c8a52', color2: '#24432c', roughness: 0.4, roughness2: 0.7 },
    high: ({ scale: s }) => s * 0.14,
    unit: ({ scale: s }) => [s, s],
    make: scaled,
  },
  brushed: {
    label: 'Brushed',
    about: 'fine lines side by side, as a brush leaves them on metal. It runs along x: turn 90 stands it up',
    flat: true,
    fields: { scale: scale(0.0015, 'how far apart the lines are'), length: scale(0.15, 'how long they are'), lay: LAY },
    base: { color: null, color2: null, roughness: 0.42, roughness2: 0.24 },
    high: ({ scale: s }) => s * 0.012,
    unit: ({ length }) => [length, length],
    make: brushed,
  },
  scratches: {
    label: 'Scratches',
    about: 'thin lines that something has left, all ways or along one',
    flat: true,
    own: true,
    fields: {
      scale: scale(0.06, 'how long the longest are'),
      amount: part(0.4, 'how many there are'),
      width: { kind: 'length', of: 0.0005, some: true, about: 'how wide they are' },
      spread: part(1, '1 has them go all ways, 0 along x, or as turn says'),
      vary: part(0.64, 'how much shorter than the longest some are'),
      bent: part(0.12, 'how much they are bent'),
      broken: part(0, 'how much of each is left out, as where something skipped over it'),
      patchy: part(0, '1 has them in groups, with whole places between them'),
      lay: LAY,
    },
    base: { color: null, color2: null },
    high: ({ width }) => -width * 0.4,
    unit: ({ scale: s }) => [s, s],
    make: scratched,
  },
  dents: {
    label: 'Dents',
    about: 'hits here and there: round pits with a raised rim, some with a hole in the middle. It is relief alone; a mask by layer of its name has the paint above come off around them',
    flat: true,
    own: true,
    fields: {
      scale: scale(0.15, 'how far apart they are'),
      amount: part(0.4, 'how many there are'),
      width: { kind: 'length', of: 0.014, some: true, about: 'how wide the largest are' },
      vary: part(0.6, 'how much smaller than that some are'),
      deep: part(0.4, 'how many of them have a hole in the middle'),
      lay: LAY,
    },
    base: { color: null, color2: null },
    high: ({ width }) => -width * 0.24,
    unit: ({ scale: s }) => [s, s],
    make: dented,
  },
  rust: {
    label: 'Rust',
    about: 'patches that eat into metal, orange at their rims and dark within, over what is beneath',
    own: true,
    fields: { scale: scale(0.08, 'how wide a patch is'), amount: part(0.5, 'how much of it there is'), pitted: part(0.5, 'how much it has eaten into it') },
    base: { color: '#9a4f22', color2: '#4e2c1c', roughness: 0.93, metalness: 0 },
    high: ({ scale: s }) => s * 0.02,
    make: rusty,
  },
  speckle: {
    label: 'Speckle',
    about: 'grains strewn about: granite, terrazzo, splashes, freckles, sand',
    fields: { scale: scale(0.01, 'how far apart they are'), amount: part(0.6, 'how many there are'), width: part(0.5, 'how large they are against that'), vary: part(0.4, 'how much they differ in size and shade'), angular: part(0, '0 has them round, 1 broken, as chips of stone are') },
    base: { color: '#4d4a46', color2: null },
    high: () => 0,
    make: speckled,
  },
  dots: {
    label: 'Dots',
    about: 'round dots in rows: a pattern on cloth, rivets, holes',
    flat: true,
    fields: { scale: scale(0.05, 'how far apart they are'), width: part(0.5, 'how wide a dot is against that'), form: { kind: 'choice', of: 'shifted', from: ['grid', 'shifted'], about: 'rows under one another, or each moved by half' }, edge: part(0.05, 'how soft their edges are; 1 makes domes'), lay: LAY },
    base: { color: '#f3f0e8', color2: null },
    high: () => 0,
    unit: ({ scale: s, form }) => (form === 'grid' ? [s, s] : [s, s * Math.sqrt(3)]),
    make: dotted,
  },
  stripes: {
    label: 'Stripes',
    about: 'upright stripes: turn 90 lays them down, which are rings on what is round',
    flat: true,
    fields: { scale: scale(0.05, 'how far from one to the next'), width: part(0.5, 'how wide one is against that'), edge: part(0.02, 'how soft its edges are; 1 makes waves'), lay: LAY },
    base: { color: '#c7382c', color2: null },
    high: () => 0,
    unit: ({ scale: s }) => [s, s],
    make: striped,
  },
  checker: {
    label: 'Checker',
    about: 'squares of two colours',
    flat: true,
    fields: { scale: scale(0.1, 'how wide a square is'), lay: LAY },
    base: { color: '#2b2d30', color2: '#e8e5dd' },
    high: () => 0,
    unit: ({ scale: s }) => [s * 2, s * 2],
    make: checkered,
  },
  gradient: {
    label: 'Gradient',
    about: 'from color2 at one end of the body to color at the other; without color2 it fades out',
    fields: {
      along: { kind: 'way', of: 'up', about: 'which way it goes' },
      from: part(0, 'where on the way it begins'),
      to: part(1, 'where it ends'),
    },
    base: { color: '#f2c27a', color2: null },
    high: () => 0,
    make: graded,
  },
  adjust: ADJUST,
  formula: {
    label: 'Formula',
    about: 'what you write down: 1 is color, 0 is color2, or nothing without one. In it high = …; there = …; shade = …; say how high it is, how much of it there is, and how much lighter; guide textures has what a formula can say',
    whole: true,
    own: true,
    fields: FORMULA,
    base: { color: null, color2: null },
    high: () => 0,
    make(layer, room) {
      const at = spotted(layer, room)
      return (i, bit, x, y, z, out) => {
        const v = clamp(at(i, bit, x, y, z, out))
        out[0] = v
        out[1] = Number.isNaN(out[1]) ? v : clamp(out[1])
        out[2] = Number.isNaN(out[2]) ? (layer.color2 === null ? v : 1) : clamp(out[2])
        out[3] = Number.isNaN(out[3]) ? 0 : clamp(out[3], -1, 1)
      }
    },
  },
  picture: {
    label: 'Picture',
    about: 'a .png, .jpg, .webp or .svg of the project, again and again. Where it is clear, what lies beneath shows. For one in one place there is decal in paint',
    flat: true,
    own: true,
    fields: {
      file: { kind: 'text', of: null, most: 300, needed: true, about: 'the picture, by its path in the project' },
      scale: scale(0.5, 'how wide it is on the body'),
      as: { kind: 'choice', of: 'colour', from: ['colour', 'height', 'both'], about: 'colour shows it; height takes its light and dark for high and low, and goes from color2 to color by it' },
      lay: LAY,
    },
    base: { color: null, color2: null },
    high: () => 0,
    unit: ({ scale: s }, { picture }) => [s, picture ? (s * picture.height) / picture.width : s],
    make: pictured,
  },
}

// turnsIn is after how many rows that are each moved by so much one lies as the first does.
function turnsIn(shift) {
  for (let n = 1; n <= 6; n++) if (Math.abs(shift * n - Math.round(shift * n)) < 0.02) return n
  return 6
}

// ---- through a body ------------------------------------------------------------------------------------------

function noisy({ scale: s, style, detail, contrast, amount, stretch, width, seed }, room) {
  const [sx, wx] = fitted(s * (stretch[0] || 1), room)
  const [sy, wy] = fitted(s * (stretch[1] || 1), room)
  const sz = s * (stretch[2] || 1)
  const octaves = fine(s * Math.min(...stretch.map((n) => n || 1)), detail, room)
  const half = 0.5 * (1 - contrast) + 0.01
  const middle = 1 - amount
  if (style === 'cells' || style === 'cracks') {
    const cracks = style === 'cracks'
    return (x, y, z, out) => {
      const bend = octaves > 1 ? 0.18 : 0
      const [px, py, pz] = [x / sx, y / sy, z / sz]
      const off = bend ? clouds(px * 2, py * 2, pz * 2, octaves - 1, seed + 7, wx * 2, wy * 2) * bend : 0
      const more = bend ? clouds(px * 2, py * 2, pz * 2 + 4.7, octaves - 1, seed + 8, wx * 2, wy * 2) * bend : 0
      cells(px + off, py + more, pz - off, seed, wx, wy)
      const edge = CELL[1] - CELL[0]
      if (cracks) {
        const v = 1 - step(width * 0.35, width, edge + (CELL[2] - 0.5) * width * 0.5)
        out[0] = out[1] = out[2] = v
        out[3] = 0
        return
      }
      const v = 1 - Math.min(1, CELL[0] * 1.25)
      out[0] = step(middle - half, middle + half, v)
      out[1] = Math.sqrt(Math.min(1, edge * 2.2))
      out[2] = out[0]
      out[3] = (CELL[2] - 0.5) * 0.3
    }
  }
  const ridged = style === 'ridged'
  return (x, y, z, out) => {
    const n = ridged ? ridges(x / sx, y / sy, z / sz, octaves, seed, wx, wy) : 0.5 + 0.55 * clouds(x / sx, y / sy, z / sz, octaves, seed, wx, wy)
    out[0] = out[2] = step(middle - half, middle + half, n)
    out[1] = clamp(n)
    out[3] = 0
  }
}

// timber tells of a place in a trunk: a along it, b and c across from its pith, all in rings. Of a square that goes on into
// itself the rings lie side by side along b, count of them.
function timber({ grain, rings, knots, seed }, ring, room) {
  const sharp = shown(ring, room)
  const fibres = grain * Math.max(0.35, shown(ring * 0.16, room))
  const pores = grain * shown(ring * 0.1, room)
  const every = 60 / Math.max(knots, 0.02)
  return (a, b, c, own, out, count, wa, wb) => {
    let far = count ? b : Math.sqrt(b * b + c * c)
    far += clouds(wa ? (a * wa) / count : a / 46, wb ? (b * wb) / count : b / 13, c / 13, 2, own, wb && wa, wb) * 1.9
    let core = 0
    if (knots > 0 && !count) {
      const at = Math.floor(a / every)
      for (let i = at - 1; i <= at + 1; i++) {
        if (chance(i, 3, own, seed) > 0.35 + knots * 0.65) continue
        const turn = chance(i, 5, own, seed) * 6.2832
        const da = a - (i + chance(i, 7, own, seed)) * every
        const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
        if (b * cos + c * sin < 0) continue
        const wide = 1.6 + chance(i, 9, own, seed) * 2.6
        const across = c * cos - b * sin
        const d = Math.sqrt(across * across + da * da * 0.45) / wide
        if (d > 5) continue
        far += 2.6 * wide * 0.4 * Math.exp(-d * d * 0.45)
        const inside = 1 - step(0.75, 1.15, d)
        if (inside > core) core = inside
      }
    }
    const row = Math.floor(far)
    const t = far - row
    const own2 = chance(count ? wrap(row, count) : row, 1, 0, own)
    // Light in spring, darker to the end of the summer, and then at once light again.
    const late = t * t * t * (1 - step(0.93, 1, t)) * (0.45 + own2 * 0.75)
    const ringed = (late * sharp + 0.2 * (1 - sharp)) * rings
    const f = fibres > 0 ? 0.5 + 0.7 * soft(a / 9, b * 7, c * 7, own + 3) : 0.5
    const p = pores > 0 ? step(0.18, 0.42, soft(a / 2.6, b * 11, c * 11, own + 5)) * (1 - late) * pores : 0
    const slow = 0.12 * soft(a / 30, b / 5, c / 5, own + 9)
    out[0] = clamp(1 - ringed * 1.05 - (f - 0.35) * 0.42 * fibres - p * 0.55 - slow - core * 0.75)
    out[1] = 1 - p - late * 0.25 * rings - f * 0.15 * fibres
    out[2] = 1
    out[3] = 0
  }
}

function wooden({ along, scale: s, ...layer }, room) {
  const { box, tile } = room
  const { seed } = layer
  if (tile) {
    const [ring, count] = fitted(s, room)
    const at = timber({ ...layer, knots: 0 }, ring, room)
    const [wa, wb] = [Math.max(1, Math.round(count / 46)), Math.max(1, Math.round(count / 13))]
    // The square goes on upwards into itself as well: its fibres are as long as it takes a whole number of.
    return (x, y, z, out) => {
      const [f, k] = [Math.max(1, Math.round(count * 7)), Math.max(1, Math.round(count / 9))]
      at(y / ring, x / ring, 0.5, seed, out, count, wa, wb)
      const n = 0.5 + 0.7 * soft((x / tile) * f, (y / tile) * k, 3.3, seed + 3, f, k)
      const o = step(0.18, 0.42, soft((x / tile) * f * 1.5 - 0, (y / tile) * k * 3, 7.7, seed + 5, Math.round(f * 1.5), k * 3)) * shown(ring * 0.1, room)
      out[0] = clamp(out[0] - (n - 0.35) * 0.3 * layer.grain - o * 0.35 * layer.grain)
      out[1] = clamp(out[1] - o * 0.6 * layer.grain)
    }
  }
  const size = [0, 1, 2].map((k) => box.max[k] - box.min[k])
  const a = along === 'long' ? size.indexOf(Math.max(...size)) : 'xyz'.indexOf(along)
  const [one, two] = [0, 1, 2].filter((k) => k !== a)
  const [thin, broad] = size[one] <= size[two] ? [one, two] : [two, one]
  // The trunk's middle lies beside the board, more often than in it.
  const wide = Math.max(size[broad], s * 6)
  const pith = [0, 0, 0]
  pith[thin] = (box.min[thin] + box.max[thin]) / 2 - wide * (0.32 + 0.3 * chance(1, 1, 1, seed))
  pith[broad] = (box.min[broad] + box.max[broad]) / 2 + wide * 0.35 * (chance(2, 1, 1, seed) - 0.5)
  const lean = 0.05 * (chance(3, 1, 1, seed) - 0.5)
  const at = timber(layer, s, room)
  return (x, y, z, out) => {
    const p = [x, y, z]
    const l = p[a]
    at(l / s, (p[thin] - pith[thin] + l * lean) / s, (p[broad] - pith[broad]) / s, seed, out, 0, 0, 0)
  }
}

function veined({ scale: s, veins, sharp, bent, seed }, room) {
  const [size, w] = fitted(s, room)
  const octaves = fine(s, 5, room)
  const thin = 0.2 - 0.17 * sharp
  const off = (t) => Math.abs(t - Math.floor(t) - 0.5) * 2
  return (x, y, z, out) => {
    const [px, py, pz] = [x / size, y / size, z / size]
    const a = clouds(px, py, pz, octaves, seed, w, w) * bent * 1.1
    const b = clouds(px + (w ? 0 : 5.2), py, pz + 1.3, octaves, seed + 11, w, w) * bent * 1.1
    // Veins run the same way, more or less: each is where a slanting plane that winds comes round again.
    const strong = off((w ? px + py : px * 0.62 + py * 0.95) + pz * 0.55 + a * 1.5 + 0.13)
    const faint = off((w ? px * 3 - py * 2 : px * 2.3 - py * 1.6) + pz * 1.9 + b * 3.4)
    const where = step(0.75 - veins, 1.15 - veins * 0.6, 0.5 + 0.6 * soft(px * 0.5 + 9, py * 0.5, pz * 0.5, seed + 41, w > 1 && w % 2 === 0 ? w / 2 : w, w > 1 && w % 2 === 0 ? w / 2 : w) + (w ? 0.05 : 0))
    const one = (1 - step(0, thin, strong)) * where
    const two = (1 - step(0, thin * 2, faint)) * 0.4 * step(0.1, 0.9, where + a * 0.6)
    const cloud = 0.14 * clamp(0.5 + a)
    out[0] = clamp(1 - Math.max(one * (0.6 + 0.4 * where), two) - cloud * veins)
    out[1] = 1
    out[2] = 1
    out[3] = 0
  }
}

function grained({ scale: s, folds, seed }, room) {
  const [size, w] = fitted(s, room)
  const [long, wl] = fitted(s * 9, room)
  const seen = shown(s, room)
  return (x, y, z, out) => {
    const [px, py, pz] = [x / size, y / size, z / size]
    let v = 0.72
    if (seen > 0) {
      cells(px, py, pz, seed, w, w)
      const one = step(0, 0.34, CELL[1] - CELL[0]) * (0.85 + 0.15 * CELL[2])
      v += (one - v) * seen
    }
    let fold = 0
    if (folds > 0) {
      const n = ridges(x / long, y / long, z / long, 2, seed + 13, wl, wl)
      fold = step(0.62, 0.95, n) * folds
    }
    const h = v * (1 - fold * 0.7)
    out[0] = clamp(0.15 + h * 0.9)
    out[1] = h
    out[2] = 1
    out[3] = 0.06 * soft(x / long + 3, y / long, z / long, seed + 17, wl, wl)
  }
}

function rusty({ scale: s, amount, pitted, seed }, room) {
  const [size, w] = fitted(s, room)
  const octaves = fine(s, 6, room)
  const least = 0.95 - amount * 0.9
  return (x, y, z, out) => {
    const [px, py, pz] = [x / size, y / size, z / size]
    const n = 0.5 + 0.55 * clouds(px, py, pz, octaves, seed, w, w)
    const there = step(least - 0.05, least + 0.09, n)
    if (there <= 0) {
      out[0] = out[1] = out[2] = out[3] = 0
      return
    }
    const deep = step(least + 0.05, least + 0.4, n)
    const grain = clouds(px * 6, py * 6, pz * 6, Math.max(1, octaves - 2), seed + 5, w * 6, w * 6)
    out[0] = clamp(1 - deep * 0.85 + grain * 0.35)
    out[1] = there * (0.55 + grain * 0.45) - deep * pitted * 1.4
    out[2] = clamp(there * 1.1 + grain * 0.15 * there)
    out[3] = grain * 0.22
  }
}

function speckled({ scale: s, amount, width, vary, angular, seed }, room) {
  const [size, w] = fitted(s, room)
  const seen = shown(s * 0.6, room)
  return (x, y, z, out) => {
    cells(x / size, y / size, z / size, seed, w, w)
    const [near, next, id] = CELL
    const there = id < amount ? 1 : 0
    const own = (id * 7919) % 1
    const wide = 0.62 * width * (1 - vary * own * 0.8)
    // A chip ends half-way to the next one, a round grain at its own rim.
    const chip = step(0, 0.09, (next - near) * 0.5 - (1 - width) * 0.35 * (0.5 + own * 0.5))
    const drop = 1 - step(wide * 0.82, wide, near)
    const v = there * (angular >= 0.5 ? chip : drop)
    out[0] = v * seen + (1 - seen) * amount * width * 0.6
    out[1] = v * Math.sqrt(Math.max(0, 1 - (near / (wide || 1)) ** 2))
    out[2] = out[0]
    out[3] = (own - 0.5) * vary * 0.9
  }
}

function graded({ along, from, to }, { box, tile }) {
  if (tile) return (x, y, z, out) => {
    out[0] = out[1] = out[2] = step(from, to, 1 - Math.abs((y / tile) * 2 - 1))
    out[3] = 0
  }
  const way = typeof along === 'string' ? { up: [0, 1, 0], y: [0, 1, 0], down: [0, -1, 0], '-y': [0, -1, 0], left: [-1, 0, 0], '-x': [-1, 0, 0], right: [1, 0, 0], x: [1, 0, 0], front: [0, 0, 1], z: [0, 0, 1], back: [0, 0, -1], '-z': [0, 0, -1] }[along] : along.map((n) => n / Math.hypot(...along))
  let [low, high] = [0, 0]
  for (let k = 0; k < 3; k++) {
    low += Math.min(way[k] * box.min[k], way[k] * box.max[k])
    high += Math.max(way[k] * box.min[k], way[k] * box.max[k])
  }
  const long = high - low || 1
  return (x, y, z, out) => {
    const t = (x * way[0] + y * way[1] + z * way[2] - low) / long
    out[0] = out[1] = out[2] = clamp((t - from) / (to - from || 1e-6))
    out[3] = 0
  }
}

// ---- on a surface --------------------------------------------------------------------------------------------

// rim is how far a place is inside a box with round corners, x and y being how far it is from the nearest sides.
const rim = (x, y, round) => (x < round && y < round ? round - Math.sqrt((round - x) ** 2 + (round - y) ** 2) : Math.min(x, y))

function walled({ scale: s, tall, gap, shift, vary, worn, seed }, room) {
  const joint = s * gap
  const [wide, high] = [s + joint, s * Math.max(tall, 0.02) + joint]
  const rows = turnsIn(shift)
  const [wu, wv] = [room.wraps[0], room.wraps[1] * rows]
  const soften = Math.max(joint * 0.35, room.px * 0.7)
  const octaves = fine(s * 0.12, 3, room)
  return (u, v, _, out) => {
    const row = Math.floor(v / high)
    const x = u / wide + shift * wrap(row, rows)
    const col = Math.floor(x)
    const [fu, fv] = [(x - col) * wide, v - row * high]
    const [i, j] = [wrap(col, wu), wrap(row, wv)]
    const id = chance(i, j, 1, seed)
    const other = chance(i, j, 2, seed)
    const n = clouds(fu / (s * 0.12) + id * 97, fv / (s * 0.12) + other * 53, id * 31, octaves, seed + 3)
    const d = rim(Math.min(fu, wide - fu) - joint / 2, Math.min(fv, high - fv) - joint / 2, s * 0.03) + n * worn * joint * 0.45
    const on = step(-soften * 0.2, soften, d)
    const large = soft(fu / (s * 0.5) + other * 41, fv / (s * 0.5), id * 13, seed + 4)
    out[0] = on
    out[1] = on * (0.82 + (id - 0.5) * 0.22 + n * 0.14 * (0.4 + worn)) + (1 - on) * (0.12 + n * 0.08)
    out[2] = 1
    out[3] = on * ((id - 0.5) * vary * 1.1 + n * 0.1 + large * 0.12) + (1 - on) * n * 0.1
  }
}

function tiled({ scale: s, form, gap, vary, round, seed }, room) {
  const joint = s * gap
  const soften = Math.max(joint * 0.4, room.px * 0.7)
  const [wu, wv] = room.wraps
  const lay = (d, id, n, out, dome = 0) => {
    const on = step(-soften * 0.1, soften, d)
    const curve = s * 0.5 * round
    const arch = curve > 0 ? 1 - (1 - clamp(d / curve)) ** 2 : 1
    out[0] = on
    out[1] = on * (dome ? dome : 0.35 + 0.6 * arch) * (0.95 + (id - 0.5) * 0.1)
    out[2] = 1
    out[3] = on * ((id - 0.5) * vary * 1.4 + n * 0.05) + (1 - on) * n * 0.12
  }
  if (form === 'cobble') {
    return (u, v, _, out) => {
      cells(u / s, v / s, 0.5, seed, wu, wv, 0.35)
      const [near, next, id] = CELL
      const d = ((next - near) * 0.5 - gap * 0.6) * s
      const n = clouds(u / (s * 0.15), v / (s * 0.15), id * 77, fine(s * 0.15, 3, room), seed + 3, wu * 7, wv * 7)
      lay(d, id, n, out, Math.sqrt(clamp(((next - near) * 1.15 - gap) * 1.4)) * (0.92 + n * 0.08) + 0.001)
    }
  }
  if (form === 'hexagon') {
    const high = s * Math.sqrt(3)
    return (u, v, _, out) => {
      const [x, y] = [u / s, v / high]
      const [ax, ay] = [x - Math.floor(x) - 0.5, (y - Math.floor(y) - 0.5) * Math.sqrt(3)]
      const [bx, by] = [x + 0.5 - Math.floor(x + 0.5) - 0.5, (y + 0.5 - Math.floor(y + 0.5) - 0.5) * Math.sqrt(3)]
      const first = ax * ax + ay * ay < bx * bx + by * by
      const [gx, gy] = first ? [Math.abs(ax), Math.abs(ay)] : [Math.abs(bx), Math.abs(by)]
      const [i, j] = first ? [Math.floor(x) * 2, Math.floor(y) * 2] : [Math.floor(x + 0.5) * 2 - 1, Math.floor(y + 0.5) * 2 - 1]
      const id = chance(wrap(i, wu * 2), wrap(j, wv * 2), 1, seed)
      const d = (0.5 - Math.max(gx, gx * 0.5 + gy * 0.8660254)) * s - joint / 2
      lay(d, id, clouds(gx * 8 + id * 57, gy * 8, id * 77, fine(s * 0.12, 2, room), seed + 3), out)
    }
  }
  return (u, v, _, out) => {
    const [i, j] = [Math.floor(u / s), Math.floor(v / s)]
    const [fu, fv] = [u - i * s, v - j * s]
    const id = chance(wrap(i, wu), wrap(j, wv), 1, seed)
    const d = rim(Math.min(fu, s - fu) - joint / 2, Math.min(fv, s - fv) - joint / 2, s * 0.04)
    lay(d, id, clouds((fu / s) * 8 + id * 57, (fv / s) * 8, id * 77, fine(s * 0.12, 2, room), seed + 3), out)
  }
}

function boards({ scale: s, length: long, gap, vary, grain, knots, seed }, room) {
  const [wide, high] = [long + gap, s + gap]
  const [wu, wv] = room.wraps
  const ring = s * 0.055
  const at = timber({ grain, rings: grain, knots, seed }, ring, room)
  const soften = Math.max(gap * 0.4, room.px * 0.7)
  return (u, v, _, out) => {
    const row = Math.floor(v / high)
    const j = wrap(row, wv)
    const x = u / wide + chance(j, 11, 1, seed)
    const col = Math.floor(x)
    const i = wrap(col, wu)
    const [fu, fv] = [(x - col) * wide, v - row * high]
    const id = chance(i, j, 1, seed)
    const other = chance(i, j, 2, seed)
    // Each is cut from a place of its own in a trunk of its own.
    const deep = (0.25 + other * 0.9) * s
    at(fu / ring + id * 900, (deep + fu * 0.03 * (other - 0.5)) / ring, (fv - s * (0.15 + id * 0.7)) / ring, seed + Math.floor(id * 1000), out, 0, 0, 0)
    const d = Math.min(fu, wide - fu, fv, high - fv) - gap / 2
    const on = step(-soften * 0.1, soften, d)
    const round = 1 - (1 - clamp(d / (s * 0.03))) ** 2
    out[1] = on * (0.72 + 0.12 * round + 0.1 * out[1] + (other - 0.5) * 0.1)
    out[3] = on * (id - 0.5) * vary * 1.2 - (1 - on) * 0.85
    out[2] = 1
  }
}

// thread is how high a round thread is at a place across it, from 0 to 1.
const thread = (t) => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2))

function woven({ scale: s, form, loose, seed }, room) {
  const seen = shown(s, room)
  const over = { plain: (i, j) => (i + j) & 1, twill: (i, j) => ((i + j) & 3) < 2, basket: (i, j) => ((i >> 1) + (j >> 1)) & 1 }[form]
  const long = { plain: 1, twill: 2, basket: 2 }[form]
  const n = { plain: 2, twill: 4, basket: 4 }[form]
  const [wu, wv] = [room.wraps[0] * n, room.wraps[1] * n]
  return (u, v, _, out) => {
    const [i, j] = [Math.floor(u / s), Math.floor(v / s)]
    const [fu, fv] = [u / s - i, v / s - j]
    const [a, b] = [chance(wrap(i, wu), 1, 1, seed), chance(1, wrap(j, wv), 2, seed)]
    const up = over(wrap(i, wu || 1048576), wrap(j, wv || 1048576))
    // The one that is above bulges over the other, highest at the middle of where it does.
    const [m, k] = [wrap(i, wu || 1048576), wrap(j, wv || 1048576)]
    const cell = form === 'plain' ? 0 : form === 'basket' ? (up ? k & 1 : m & 1) : up ? (m + k) & 3 : ((m + k) & 3) - 2
    const place = (cell + (up ? fv : fu)) / long
    const wide = 1 - loose * 0.35 * (up ? 0.6 + a * 0.8 : 0.6 + b * 0.8)
    const across = up ? fu : fv
    const t = clamp((across - 0.5) / wide + 0.5)
    const profile = thread(t)
    const bulge = 0.55 + 0.45 * Math.sin(Math.PI * place)
    const twist = 0.06 * Math.sin((up ? fv * 9 + fu * 5 : fu * 9 + fv * 5) * 6.2832 * 0.5)
    const h = profile * bulge
    out[0] = up ? 1 : 0
    if (seen < 1) out[0] = 0.5 + (out[0] - 0.5) * seen
    out[1] = h * seen + 0.6 * (1 - seen)
    out[2] = 1
    out[3] = (seen * (h * 0.55 - 0.42 + twist) + ((up ? a : b) - 0.5) * 0.3 * loose) * (profile > 0 ? 1 : 1.6)
  }
}

function denim({ scale: s, loose, seed }, room) {
  const seen = shown(s, room)
  const [wu, wv] = [room.wraps[0] * 3, room.wraps[1] * 3]
  return (u, v, _, out) => {
    const [i, j] = [Math.floor(u / s), Math.floor(v / s)]
    const [fu, fv] = [u / s - i, v / s - j]
    const a = chance(wrap(i, wu), 1, 1, seed)
    const b = chance(1, wrap(j, wv), 2, seed)
    const up = wrap(wrap(i, wu || 3e6) + wrap(j, wv || 3e6), 3) !== 0
    const slub = 0.5 + 0.7 * soft(wrap(i, wu) * 3.7, v / (s * 40), 1, seed + 3)
    const profile = thread(up ? fu : fv)
    const white = up ? 0.12 * loose * (1 - slub) + 0.1 * step(0.75, 1, profile) * loose : 0.55 + 0.45 * loose
    const v1 = up ? 1 - white : 1 - white
    out[0] = clamp(seen * v1 + (1 - seen) * (0.82 - 0.2 * loose))
    out[1] = seen * profile * (up ? 1 : 0.7) + (1 - seen) * 0.7
    out[2] = 1
    out[3] = seen * (profile * 0.5 - 0.4) + (slub - 0.5) * 0.3 + (a - 0.5) * 0.16 + (b - 0.5) * 0.06
  }
}

function knitted({ scale: s, loose, seed }, room) {
  const high = s * 0.78
  const [wu, wv] = room.wraps
  const seen = shown(s * 0.5, room)
  return (u, v, _, out) => {
    const i = Math.floor(u / s)
    const wob = loose * 0.1 * (chance(wrap(i, wu), wrap(Math.floor(v / high), wv), 1, seed) - 0.5)
    const fu = u / s - i - 0.5 + wob
    const side = fu < 0 ? -1 : 1
    const x = Math.abs(fu)
    let best = 0
    let along = 0
    let id = 0
    // Two legs a stitch, that lean outwards and lie over those of the row below.
    for (let k = 0; k <= 1; k++) {
      const y = v / high
      const j = Math.floor(y) - k
      const t = y - j // from 0 at the foot of the stitch to 2, where the next but one begins
      if (t < 0 || t > 1.55) continue
      const middle = 0.1 + 0.2 * Math.sin(Math.min(1, t / 1.25) * 1.75)
      const wide = 0.205 * Math.sqrt(Math.max(0, 1 - ((t - 0.75) / 0.82) ** 2))
      if (!(wide > 0)) continue
      const d = (x - middle) / wide
      if (Math.abs(d) >= 1) continue
      const h = Math.sqrt(1 - d * d) * (0.55 + 0.45 * Math.sin(Math.min(1, t / 1.5) * Math.PI)) * (k ? 0.92 : 1)
      if (h <= best) continue
      best = h
      along = t * 7 + d * 1.6 * side
      id = chance(wrap(i, wu), wrap(j, wv), side + 3, seed)
    }
    const ply = best > 0 ? 0.5 + 0.5 * Math.sin(along * 6.2832) : 0
    out[0] = clamp(seen * (best > 0 ? 0.35 + best * 0.75 : 0) + (1 - seen) * 0.75)
    out[1] = seen * best * (0.86 + 0.14 * ply) + (1 - seen) * 0.6
    out[2] = 1
    out[3] = seen * (best > 0 ? (ply - 0.5) * 0.16 + (id - 0.5) * 0.2 * loose : -0.2)
  }
}

function scaled({ scale: s, form, vary, seed }, room) {
  const [wu, wv] = [room.wraps[0], room.wraps[1] * 2]
  const soften = Math.max(0.03, (room.px / s) * 0.8)
  return (u, v, _, out) => {
    const [x, y] = [u / s, (v / s) * 2]
    // The upper rows lie over the lower: the first that covers the place, from above, is seen.
    for (let j = Math.floor(y) + 2; j >= Math.floor(y) - 1; j--) {
      const off = wrap(j, 2) * 0.5
      const i = Math.floor(x - off)
      const dx = x - off - i - 0.5
      const dy = (j - y) / 2 // how far below the middle of the scale the place is
      const reach = form === 'square' ? (Math.abs(dx) < 0.485 ? 0.52 : 0) : form === 'pointed' ? 0.72 * (1 - Math.abs(dx) * 1.55) : Math.sqrt(Math.max(0, 0.31 - dx * dx))
      if (dy > reach) continue
      const id = chance(wrap(i, wu), wrap(j, wv), 1, seed)
      const d = reach - dy // to its end
      const edge = step(0, soften * 2, d)
      const ridge = 1 - Math.abs(dx) * 1.6
      const t = clamp(1 - d / 1.1)
      out[0] = clamp((0.25 + 0.75 * t) * edge * (0.75 + 0.25 * ridge))
      out[1] = clamp(0.25 + 0.7 * t * (0.7 + 0.3 * ridge)) * edge
      out[2] = 1
      out[3] = (id - 0.5) * vary * 1.1 - (1 - edge) * 0.4
      return
    }
    out[0] = out[1] = 0
    out[2] = 1
    out[3] = -0.4
  }
}

function brushed({ scale: s, length: long, seed }, room) {
  const [wu, wv] = room.wraps
  const across = Math.max(1, Math.round(long / s))
  const seen = Math.max(0.35, shown(s, room))
  return (u, v, _, out) => {
    const [x, y] = [u / long, (v / long) * across]
    const a = soft(x * 2, y, 0.5, seed, wu * 2, wv * across)
    const b = soft(x * 5, y * 2, 3.5, seed + 1, wu * 5, wv * across * 2)
    const c = soft(x, y / Math.max(1, Math.round(across / 24)), 7.5, seed + 2, wu, across % 24 === 0 ? (wv * across) / 24 : 0)
    const n = 0.5 + (a * 0.7 + b * 0.45) * seen + (wv ? 0 : c * 0.25)
    out[0] = out[1] = clamp(n)
    out[2] = 1
    out[3] = (n - 0.5) * 0.22
  }
}

function scratched({ scale: s, amount, width, spread, vary, bent, broken, patchy, seed }, room) {
  // Less than a dot to each side of its middle, a line would come out as beads.
  const wide = Math.max(width, room.px * 1.1)
  const pale = Math.min(1, width / wide)
  // How many a lot of four by four cells has, so that they stand in groups.
  const some = patchy ? (a, b, lot) => amount * (1 - patchy + patchy * 2.6 * step(0.35, 0.95, chance((a + (b & 3)) >> 2, b >> 2, lot * 8 + 7, seed))) : () => amount
  // Three lots, each finer than the one before, with one in every cell that may reach into the next ones. Those about a cell
  // are looked up once, as the next spot most often lies in the same one.
  const lots = [0, 1, 2].map((lot) => {
    const k = lot + 1
    const size = s / k
    const [wu, wv] = [room.wraps[0] * k, room.wraps[1] * k]
    const own = { size, near: [], x: NaN, y: NaN }
    own.about = (xi, yi) => {
      own.x = xi
      own.y = yi
      own.near.length = 0
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const [a, b] = [wrap(xi + i, wu), wrap(yi + j, wv)]
          if (chance(a, b, lot * 8, seed) > some(a, b, lot)) continue
          const half = 0.5 * (1 - vary * (1 - chance(a, b, lot * 8 + 2, seed)))
          const turn = (chance(a, b, lot * 8 + 1, seed) - 0.5) * Math.PI * spread + (1 - spread) * 0.06 * (chance(a, b, lot * 8 + 5, seed) - 0.5)
          own.near.push({
            x: xi + i + chance(a, b, lot * 8 + 3, seed), y: yi + j + chance(a, b, lot * 8 + 4, seed), c: Math.cos(turn), n: Math.sin(turn), half,
            far: half * half + (wide / size + 0.25 * bent + 0.001) ** 2, // how far off its middle it is still seen, as it is bent
            strong: 0.5 + 0.5 * chance(a, b, lot * 8 + 6, seed), p: a * 7.3 + lot, q: b * 5.1,
          })
        }
      }
    }
    return own
  })
  return (u, v, _, out) => {
    let best = 0
    for (const lot of lots) {
      const { size } = lot
      const x = u / size
      const y = v / size
      const xi = Math.floor(x)
      const yi = Math.floor(y)
      if (xi !== lot.x || yi !== lot.y) lot.about(xi, yi)
      for (const one of lot.near) {
        const dx = x - one.x
        const dy = y - one.y
        if (dx * dx + dy * dy > one.far) continue // it is too far off, whichever way it runs
        const { c, n, half } = one
        const along = dx * c + dy * n
        if (along > half || along < -half) continue
        const off = Math.abs(dy * c - dx * n + bent * along * along) * size
        if (off > wide) continue
        let end = 1 - (along / half) ** 2
        if (broken) end *= 1 - broken * step(0.42, 0.56, 0.5 + 0.7 * soft((along * size) / (width * 9), one.p, one.q, seed + 23))
        const h = (1 - off / wide) * end * pale * one.strong
        if (h > best) best = h
      }
    }
    out[0] = 1
    out[1] = best
    out[2] = clamp(best * 1.6)
    out[3] = 0
  }
}

// dented has one hit in some of the cells: an oval pit whose rim is no even line, as deep as high says at 1, with the metal
// pushed up around it.
function dented({ scale: s, amount, width, vary, deep, seed }, room) {
  const seen = shown(width * 0.8, room)
  const edge = Math.min(0.5, Math.max(0.12, (room.px * 2) / width))
  const [wu, wv] = room.wraps
  const near = []
  let [lastX, lastY] = [NaN, NaN]
  const about = (xi, yi) => {
    lastX = xi
    lastY = yi
    near.length = 0
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const [a, b] = [wrap(xi + i, wu), wrap(yi + j, wv)]
        if (chance(a, b, 0, seed) > amount) continue
        const r = (width / 2) * (1 - vary * chance(a, b, 1, seed))
        const turn = chance(a, b, 5, seed) * Math.PI
        near.push({ x: (xi + i + chance(a, b, 3, seed)) * s, y: (yi + j + chance(a, b, 4, seed)) * s, r, c: Math.cos(turn), n: Math.sin(turn), long: 1 + 0.5 * chance(a, b, 6, seed), deep: chance(a, b, 7, seed) < deep, p: a * 7.1, q: b * 3.3 })
      }
    }
  }
  return (u, v, _, out) => {
    const xi = Math.floor(u / s)
    const yi = Math.floor(v / s)
    if (xi !== lastX || yi !== lastY) about(xi, yi)
    let high = 0
    let there = 0
    for (const one of near) {
      const { r, c, n } = one
      const dx = u - one.x
      const dy = v - one.y
      if (dx * dx + dy * dy > r * r * 8) continue
      const p = (dx * c + dy * n) / (r * one.long)
      const q = (dy * c - dx * n) / r
      const d = Math.sqrt(p * p + q * q) * (1 + 0.24 * soft(p * 1.6 + one.p, q * 1.6 + one.q, 0.5, seed + 9))
      if (d > 1.9) continue
      const hole = d < 0.45 && one.deep ? 1 - (d / 0.45) ** 2 : 0
      const h = (d < 1 ? 0.55 * (1 - d * d) ** 1.5 : 0) + 0.45 * Math.sqrt(hole) - 0.13 * Math.exp(-(((d - 1.15) / 0.2) ** 2))
      if (Math.abs(h) > Math.abs(high)) high = h
      const own = 1 - step(1 - edge, 1, d)
      if (own > there) there = own
    }
    out[0] = clamp(high)
    out[1] = high * seen
    out[2] = there * seen
    out[3] = 0
  }
}

function dotted({ scale: s, width, form, edge }, room) {
  const high = form === 'grid' ? s : s * Math.sqrt(3)
  const r = width / 2
  const soften = Math.max(edge * r, (room.px / s) * 0.7)
  return (u, v, _, out) => {
    const [x, y] = [u / s, v / high]
    let d = Math.hypot(x - Math.floor(x) - 0.5, ((y - Math.floor(y) - 0.5) * high) / s)
    if (form !== 'grid') d = Math.min(d, Math.hypot(x + 0.5 - Math.floor(x + 0.5) - 0.5, ((y + 0.5 - Math.floor(y + 0.5) - 0.5) * high) / s))
    out[0] = out[2] = 1 - step(r - soften, r + soften * 0.2, d)
    out[1] = d < r ? Math.sqrt(1 - (d / r) ** 2) * edge + (1 - edge) * out[0] : 0
    out[3] = 0
  }
}

function striped({ scale: s, width, edge }, room) {
  const soften = Math.max(edge * 0.5 * Math.min(width, 1 - width), (room.px / s) * 0.6)
  return (u, _v, _, out) => {
    const x = u / s - Math.floor(u / s)
    const d = width / 2 - Math.abs(x - 0.5)
    out[0] = out[1] = out[2] = step(-soften, soften, d)
    out[3] = 0
  }
}

function checkered({ scale: s }, room) {
  const soften = Math.max(1e-4, (room.px / s) * 0.6)
  return (u, v, _, out) => {
    const [x, y] = [u / s, v / s]
    const wave = (n) => step(-soften, soften, 0.25 - Math.abs(n / 2 - Math.floor(n / 2) - 0.25)) * 2 - 1
    out[0] = out[1] = out[2] = 0.5 + 0.5 * wave(x) * wave(y)
    out[3] = 0
  }
}

// PIXEL is the colour that a pattern found in a picture, four numbers from 0 to 1.
export const PIXEL = new Float64Array(4)

// sample reads a picture { width, height, data }, its rows from above, at a place from 0 to 1 whose v goes up. Beyond its
// edges it goes on again.
export function sample({ width, height, data }, u, v, on = true) {
  const x = (u - Math.floor(u)) * width - 0.5
  const y = (1 - (v - Math.floor(v))) * height - 0.5
  const [x0, y0] = [Math.floor(x), Math.floor(y)]
  const [fx, fy] = [x - x0, y - y0]
  const col = on ? (n) => ((n % width) + width) % width : (n) => clamp(n, 0, width - 1)
  const row = on ? (n) => ((n % height) + height) % height : (n) => clamp(n, 0, height - 1)
  const [a, b] = [col(x0), col(x0 + 1)]
  const [c, d] = [row(y0) * width, row(y0 + 1) * width]
  const [w00, w10, w01, w11] = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy]
  const [p, q, r, s] = [(c + a) * 4, (c + b) * 4, (d + a) * 4, (d + b) * 4]
  for (let k = 0; k < 4; k++) PIXEL[k] = (data[p + k] * w00 + data[q + k] * w10 + data[r + k] * w01 + data[s + k] * w11) / 255
}

function pictured({ scale: s, as }, { picture, wraps: _ }) {
  if (!picture) return (u, v, _z, out) => {
    out[0] = out[1] = out[2] = out[3] = 0
  }
  const high = (s * picture.height) / picture.width
  const own = as !== 'height'
  return (u, v, _z, out) => {
    sample(picture, u / s, v / high)
    const grey = 0.2126 * PIXEL[0] + 0.7152 * PIXEL[1] + 0.0722 * PIXEL[2]
    out[0] = own ? 1 : grey
    out[1] = as === 'colour' ? 1 : grey
    out[2] = PIXEL[3]
    out[3] = 0
  }
}
