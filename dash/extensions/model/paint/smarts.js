// smarts.js: smart materials and masks that Model brings, each made to fit any body: what is worn, dirty or overgrown goes by the
// edges and hollows of whatever it is on, and a few parameters turn what one wants another way. What follows a colour that
// somebody turns is lighter or darker by adjust, and has none of its own. The skill skills/materials tells how such are made.
// Those that look used are in worn.js.
import { LIVING } from './living.js'
import { WORN } from './worn.js'

// STICKER is a mask of one sticker in each square of a grid, turned, moved and sized by chance: round, or with corners. inner
// is how large it is: what is printed on one leaves a rim of paper. Every other print has stripes inside a border.
const STICKER = (inner, print = '1') => ({ by: 'formula', scale: 0.06, a: 0.85, formula: `i = floor(across); j = floor(up)
t = (random(i, j, 3) - 0.5) * 1.2; p = cos(t); q = sin(t)
m = fract(across) - 0.5 - (random(i, j, 1) - 0.5) * 0.16; n = fract(up) - 0.5 - (random(i, j, 2) - 0.5) * 0.16
e = abs(m * p + n * q); f = abs(n * p - m * q)
w = (0.3 + random(i, j, 4) * 0.16) * ${inner}; h = (0.22 + random(i, j, 5) * 0.18) * ${inner}
s = random(i, j, 6) < 0.35 ? length(m, n) - h : max(e - w, f - h)
(random(i, j, 7) < a) * smooth(0.012, -0.012, s) * ${print}` })
const STRIPES = '(random(i, j, 9) < 0.5 ? 1 : max(smooth(-0.1, 0.1, abs(fract(e * 9) - 0.5) - 0.2), smooth(-0.06, -0.04, s)))'
const SHEETS = ['Paper', 'Print']
// ink is one colour of the prints, on every fourth of them.
const ink = (name, color, n) => ({ kind: 'fill', name, color, roughness: 0.5, metalness: 0, height: 0, ...(n ? { mask: { by: 'formula', scale: 0.06, formula: `floor(random(floor(across), floor(up), 8) * 4) == ${n}` } } : {}) })
const INKS = ['Blue', 'Yellow', 'Black']

export const MATERIALS = {
  ...WORN,
  ...LIVING,
  'verdigris brass': {
    about: 'old brass, tarnished, with green in the hollows and a shine where hands polish it',
    tags: ['metal', 'brass', 'copper', 'old', 'green'],
    thing: { color: '#b28c48', metalness: 1, roughness: 0.32, parameters: {
      Green: { about: 'how far the green has spread out of the hollows', sets: { at: 'Verdigris/mask/1/a', low: -0.3, high: 0.95 } },
      'Green colour': { sets: 'Verdigris/color', about: 'the colour of the green' },
      Tarnish: { about: 'how brown the metal has become', sets: 'Tarnish/opacity' },
      Polish: { about: 'how bright the edges are rubbed', sets: 'Polish/opacity' },
    }, layers: [
      { kind: 'noise', name: 'Tarnish', scale: 0.09, detail: 6, contrast: 0.3, color: '#5d4728', color2: '#94703a', roughness: 0.6, roughness2: 0.4, metalness: 1, height: 0, opacity: 0.6 },
      { kind: 'fill', name: 'Dirt', color: '#2b2112', roughness: 0.85, metalness: 0.3, height: 0, opacity: 0.85, mask: { by: 'hollows', from: 0.1, to: 0.7 } },
      { kind: 'noise', name: 'Verdigris', scale: 0.018, detail: 6, contrast: 0.2, color: '#86b8a2', color2: '#4b8674', roughness: 0.97, roughness2: 0.9, metalness: 0, height: 0.0004, mask: { by: 'formula', a: 0.5, scale: 0.1, formula: `g = hollow * 1.1 + (noise(x, y * 0.6, z, 6) - 0.5) * 1.3
smooth(1.05 - a, 1.3 - a, g + 0.1) * (0.75 + 0.25 * noise(x * 6, y * 6, z * 6, 3))` } },
      { kind: 'fill', name: 'Polish', color: '#ecd092', roughness: 0.14, metalness: 1, height: 0, opacity: 0.75, mask: { by: 'edges', from: 0.05, to: 0.7, ragged: 0.35 } },
      { kind: 'scratches', name: 'Scratches', opacity: 0.3 },
    ] },
  },
  'sticker case': {
    about: 'brushed metal with stickers all over: how many, how large and how worn can be turned',
    tags: ['metal', 'laptop', 'stickers', 'case'],
    thing: { color: '#b4b7bb', metalness: 1, roughness: 0.36, parameters: {
      Stickers: { about: 'how many places have one', sets: SHEETS.map((one) => `${one}/mask/1/a`) },
      Size: { about: 'how large they are', sets: [...SHEETS, ...INKS].map((one) => ({ at: `${one}/mask/1/scale`, low: 0.02, high: 0.16 })) },
      Worn: { about: 'how far they are rubbed off at the edges', sets: { at: 'Stickers/mask/1/from', low: 0.9, high: 0.05 } },
      Metal: { sets: 'color', about: 'the colour of the metal' },
    }, layers: [
      { kind: 'brushed', name: 'Brushed metal', opacity: 0.6 },
      { kind: 'group', name: 'Stickers', mask: { by: 'edges', invert: true, from: 0.55, to: 0.75, ragged: 1 }, layers: [
        { kind: 'fill', name: 'Paper', color: '#f4f1e8', roughness: 0.5, metalness: 0, height: 0.00025, mask: STICKER(1) },
        { kind: 'group', name: 'Print', mask: STICKER(0.82, STRIPES), layers: [ink('Red', '#c8412f', 0), ink('Blue', '#2c6e8f', 1), ink('Yellow', '#e3b23c', 2), ink('Black', '#23262b', 3)] },
      ] },
      { kind: 'scratches', name: 'Scratches', opacity: 0.4 },
    ] },
  },
  'wet mossy rock': {
    about: 'grey rock with cracks, wet and dark below, moss on what looks up and in the hollows',
    tags: ['stone', 'rock', 'moss', 'wet', 'nature'],
    thing: { color: '#7c7a74', roughness: 0.9, parameters: {
      Moss: { about: 'how much of it is overgrown', sets: { at: 'Moss/mask/1/a', low: -0.6, high: 1.3 } },
      'Moss colour': { sets: 'Moss/color', about: 'the colour of the moss' },
      Wet: { about: 'how wet it is', sets: 'Wet/opacity' },
      'Water rises': { about: 'how high it is wet', sets: [{ at: 'Wet/mask/1/from', low: 0.3, high: 1 }, { at: 'Wet/mask/1/to', low: 0, high: 0.8 }] },
    }, layers: [
      { kind: 'noise', name: 'Stone', scale: 0.14, detail: 7, contrast: 0.3, color: '#96938a', color2: '#5a5852', roughness: 0.92, roughness2: 0.84, height: 0.005 },
      { kind: 'speckle', name: 'Grains', opacity: 0.45 },
      { kind: 'noise', name: 'Cracks', style: 'cracks', scale: 0.2, detail: 5, width: 0.05, color: '#2c2a27', height: -0.003, opacity: 0.8 },
      { kind: 'group', name: 'Wet', mask: { by: 'height', from: 0.75, to: 0.35, ragged: 0.6 }, layers: [
        { kind: 'adjust', name: 'Darker', only: ['color'], lightness: -0.3, saturation: 1.3 },
        { kind: 'adjust', name: 'Shine', only: ['roughness'], darkest: 0.06, lightest: 0.22 },
      ] },
      { kind: 'noise', name: 'Moss', scale: 0.018, detail: 6, contrast: 0.2, color: '#69703f', color2: '#2b3a22', roughness: 1, roughness2: 0.95, height: 0.004, mask: { by: 'formula', a: 0.5, scale: 0.1, formula: `g = ny * 0.7 + hollow * 0.7 + (noise(x, y, z, 6) - 0.5) * 1.2
smooth(0.95 - a, 1.1 - a, g)` } },
    ] },
  },
  'candy paint': {
    about: 'deep car paint with flakes under a clear coat, and dust on what looks up',
    tags: ['car', 'paint', 'varnish', 'dust', 'metallic'],
    thing: { color: '#8e1220', metalness: 0.55, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.03, parameters: {
      Paint: { about: 'the colour of the paint', sets: 'Paint/color' },
      Dust: { about: 'how much dust lies on what looks up', sets: 'Dust/mask/1/a' },
      Flakes: { about: 'how much the metal in it glitters', sets: 'Flakes/opacity' },
    }, layers: [
      { kind: 'fill', name: 'Paint', color: '#a3121f', metalness: 0.55, roughness: 0.3 },
      { kind: 'formula', name: 'Flakes', scale: 0.0016, formula: 'there = random(x, y, z) > 0.72; there * random(x, y, z)', color: '#ff9a86', color2: '#c32a35', metalness: 1, roughness: 0.18, opacity: 0.35 },
      { kind: 'adjust', name: 'Darker below', only: ['color'], lightness: -0.25, mask: { by: 'facing', way: 'down', from: 0, to: 1, within: 120, ragged: 0 } },
      { kind: 'noise', name: 'Dust', scale: 0.12, detail: 6, contrast: 0.1, color: '#cdbfa6', color2: '#b3a489', roughness: 0.95, metalness: 0, height: 0, opacity: 0.92, mask: { by: 'formula', a: 0.55, scale: 0.1, formula: `up = smooth(0.35, 1, ny)
fine = 0.55 + 0.45 * noise(x * 14, y * 14, z * 14, 3)
smooth(0, 1, up * a * 2.2 + hollow * a - noise(x, y, z, 5) * 0.7) * fine` } },
    ] },
  },
  'quilted leather': {
    about: 'padded leather, sewn in lozenges with a thread that shows',
    tags: ['leather', 'seat', 'sofa', 'stitches', 'cloth'],
    thing: { color: '#23252a', roughness: 0.5, parameters: {
      Leather: { sets: 'Leather/color', about: 'the colour of the leather' },
      Thread: { sets: 'Thread/color', about: 'the colour of the thread' },
      Size: { about: 'how large the lozenges are', sets: [{ at: 'Padding/scale', low: 0.04, high: 0.2 }, { at: 'Seam/scale', low: 0.04, high: 0.2 }, { at: 'Thread/scale', low: 0.04, high: 0.2 }] },
      Padding: { about: 'how thick it is padded', sets: { at: 'Padding/height', low: 0, high: 0.018 } },
    }, layers: [
      { kind: 'leather', name: 'Leather', scale: 0.004, color: '#2c2f36', color2: '#1d1f24', roughness: 0.48, roughness2: 0.62, height: 0.0002 },
      { kind: 'formula', name: 'Padding', scale: 0.09, height: 0.009, formula: `s = across + up; t = across - up
e = min(0.5 - abs(fract(s) - 0.5), 0.5 - abs(fract(t) - 0.5)) * 2
high = 1 - (1 - min(1, e * 1.25)) ^ 2.4; there = 1; 0`, opacity: 1, only: ['height'] },
      { kind: 'formula', name: 'Seam', scale: 0.09, color: '#0f1013', opacity: 0.6, roughness: 0.8, height: 0, formula: `s = across + up; t = across - up
e = min(0.5 - abs(fract(s) - 0.5), 0.5 - abs(fract(t) - 0.5))
smooth(0.05, 0.004, e)` },
      { kind: 'formula', name: 'Thread', scale: 0.09, color: '#c9b48a', roughness: 0.75, height: 0.0012, formula: `s = across + up; t = across - up
d = 0.5 - abs(fract(s) - 0.5); e = 0.5 - abs(fract(t) - 0.5)
one = smooth(0.016, 0.008, abs(d - 0.035)) * smooth(0.32, 0.26, abs(fract(t * 14) - 0.5)) * (e > 0.03)
two = smooth(0.016, 0.008, abs(e - 0.035)) * smooth(0.32, 0.26, abs(fract(s * 14) - 0.5)) * (d > 0.03)
max(one, two)` },
      { kind: 'fill', name: 'Worn', color: '#6b6f78', roughness: 0.34, height: 0, opacity: 0.4, mask: [{ by: 'relief', from: 0.7, to: 1 }, { by: 'edges', from: 0.05, to: 0.8, ragged: 0.4 }] },
    ] },
  },
  'painted game wood': {
    about: 'wood as if painted by hand for a game: broad grain, light edges, dark hollows, no small detail',
    tags: ['wood', 'stylised', 'game', 'cartoon', 'hand-painted'],
    thing: { color: '#a5673a', roughness: 0.75, parameters: {
      Wood: { sets: 'Wood/color', about: 'the colour of the wood' },
      Grain: { sets: 'Grain/mask/1/a', about: 'how strong the dark lines are' },
      Edges: { sets: 'Edges/opacity', about: 'how light its edges are painted' },
      Shade: { sets: 'Shade/opacity', about: 'how dark its hollows are' },
    }, layers: [
      { kind: 'fill', name: 'Wood', color: '#a8683a', roughness: 0.75 },
      { kind: 'adjust', name: 'Grain', only: ['color'], lightness: -0.42, mask: { by: 'formula', scale: 0.1, a: 0.5, formula: `w = noise(x * 0.5, y * 1.6, z * 1.6, 2) * 5
n = fract(w + y * 1.2 + z * 1.2)
smooth(0.12, 0.02, abs(n - 0.5)) * smooth(0.35, 0.6, noise(x * 0.8, y * 5, z * 5, 2)) * a * 2` } },
      { kind: 'adjust', name: 'Strokes', only: ['color'], lightness: 0.14, saturation: 1.15, mask: { by: 'formula', scale: 0.1, formula: 'smooth(0.5, 0.62, noise(x * 0.35, y * 3, z * 3, 2))' } },
      { kind: 'fill', name: 'Shade', color: '#4a2440', opacity: 0.75, blend: 'multiply', mask: { by: 'hollows', from: 0.02, to: 0.55, ragged: 0.15 } },
      { kind: 'adjust', name: 'Light from above', only: ['color'], lightness: 0.18, mask: { by: 'formula', formula: 'by * by' } },
      { kind: 'adjust', name: 'Edges', only: ['color'], lightness: 0.4, saturation: 1.35, opacity: 0.8, mask: { by: 'edges', from: 0.2, to: 0.5, ragged: 0.25 } },
    ] },
  },
} // prettier-ignore

export const SMART_MASKS = {
  'rain streaks': {
    about: 'runs of water and dirt down every wall, denser towards the top',
    tags: ['rain', 'water', 'dirt', 'streaks', 'weather'],
    thing: { parameters: {
      Amount: { about: 'how many runs there are', sets: 'mask/1/a' },
      'From the top': { about: 'how much they fade out on their way down', sets: 'mask/1/b' },
      Size: { about: 'how wide they are', sets: { at: 'mask/1/scale', low: 0.008, high: 0.08 } },
    }, masks: [
      { by: 'formula', scale: 0.03, a: 0.5, b: 0.6, formula: `n = noise(x, y * 0.05, z, 5)
fine = noise(x * 3, y * 0.12, z * 3, 3)
wall = smooth(0.85, 0.45, abs(ny))
run = smooth(0.7 - a * 0.4, 0.95 - a * 0.4, n + (by - 0.5) * b * 0.5)
run * (0.45 + 0.55 * fine) * wall` },
    ] },
  },
  fingerprints: {
    about: 'prints of fingers here and there, with their ridges: for glass, polish and screens',
    tags: ['finger', 'smudge', 'glass', 'grease'],
    thing: { parameters: {
      Amount: { about: 'how many there are', sets: 'mask/1/a' },
      Size: { about: 'how large one is with the room around it', sets: { at: 'mask/1/scale', low: 0.025, high: 0.12 } },
    }, masks: [
      { by: 'formula', scale: 0.045, a: 0.45, formula: `i = floor(across); j = floor(up)
t = (random(i, j, 1) - 0.5) * 2.4
m = fract(across) - 0.5 - (random(i, j, 2) - 0.5) * 0.3
n = fract(up) - 0.5 - (random(i, j, 3) - 0.5) * 0.3
p = m * cos(t) + n * sin(t); q = n * cos(t) - m * sin(t)
oval = length(p * 1.45, q)
bent = length(p * 1.3, q + 0.12) + (noise(across * 3, up * 3, 1, 2) - 0.5) * 0.12
ridge = smooth(0.25, 0.65, wave(bent * 17))
press = smooth(0.36, 0.24, oval + (noise(across * 5, up * 5, 7, 3) - 0.5) * 0.16)
(random(i, j, 4) < a) * press * (0.25 + 0.75 * ridge) * (0.6 + 0.4 * random(i, j, 5))` },
    ] },
  },
  'worn by hands': {
    about: 'where a hand holds it: a band about it, most on edges and least in hollows',
    tags: ['wear', 'hand', 'grip', 'handle', 'polish'],
    thing: { parameters: {
      Wear: { about: 'how much it is worn', sets: 'mask/1/a' },
      Where: { about: 'how high the hand holds it, from the foot to the top', sets: 'mask/1/b' },
      Width: { about: 'how broad the place is', sets: { at: 'mask/1/c', low: 0.08, high: 0.7 } },
    }, masks: [
      { by: 'formula', scale: 0.1, a: 0.55, b: 0.5, c: 0.35, formula: `band = smooth(c, c * 0.25, abs(by - b + (noise(x, y, z, 3) - 0.5) * 0.15))
rub = 0.55 + edge * 0.7 - hollow * 0.9 + (noise(x * 3, y * 3, z * 3, 5) - 0.5) * 0.9
smooth(1 - a, 1.35 - a, band * rub + band * 0.15)` },
    ] },
  },
  'water line': {
    about: 'where it stood in water: stained below, with a hard line of scum on top and older ones over it',
    tags: ['water', 'stain', 'flood', 'boat', 'dirt'],
    thing: { parameters: {
      Level: { about: 'how high the water stood', sets: { at: 'mask/1/a', low: 0, high: 0.95 } },
      Stain: { about: 'how dark it is below the line', sets: 'mask/1/b' },
    }, masks: [
      { by: 'formula', scale: 0.1, a: 0.45, b: 0.4, formula: `h = by + (noise(x, y, z, 5) - 0.5) * 0.05
below = smooth(a + 0.006, a - 0.012, h) * b * (0.6 + 0.8 * noise(x * 2, y * 0.6, z * 2, 5))
line = smooth(0.022, 0.002, abs(h - a)) * (0.6 + 0.4 * noise(x * 6, y * 6, z * 6, 3))
older = smooth(0.01, 0.001, abs(h - a - 0.07)) * 0.55 + smooth(0.008, 0.001, abs(h - a - 0.12)) * 0.35
max(below, line, older * smooth(0.38, 0.52, noise(x * 2, 3, z * 2, 3)))` },
    ] },
  },
} // prettier-ignore
