// crate.mjs: the crate as an agent would write it that was told to collect all the real thing has. Present tools only.
import { writeFileSync } from 'node:fs'
const SIZE = Number(process.argv[2] ?? 2048)
const r = (n) => Math.round(n * 1e4) / 1e4
const box = (name, size, position, bevel, more = {}) => ({ name, shape: 'box', size, position, bevel, bevelSteps: 3, ...more })
const FRONT = [90, 0, 0], SIDE = [0, 0, -90]

// ---- what it is made of
const chips = (from, to, scale = 0.05, seed = 1) => ({ by: 'noise', scale, detail: 6, from, to, seed })
const steelLayers = (dark, light, rub = 0.6) => [
  { kind: 'noise', name: 'Cast', scale: 0.05, detail: 6, color: light, color2: dark, contrast: 0.12, roughness: 0.36, roughness2: 0.46, metalness: 1, height: 0 },
  { kind: 'noise', name: 'Grain', scale: 0.004, detail: 3, color: '#ffffff', color2: '#a5a5a5', blend: 'multiply', opacity: 0.22, roughness: 0.36, roughness2: 0.5, height: 0.00005 },
  { kind: 'speckle', name: 'Pits', scale: 0.011, amount: 0.35, width: 0.22, vary: 0.9, color: '#2b2926', roughness: 0.85, metalness: 0.5, height: -0.0003 },
  { kind: 'fill', name: 'Grime', color: '#1d1b18', roughness: 0.85, metalness: 0.2, opacity: 0.6, height: 0, mask: { by: 'hollows', from: 0.35, to: 0.9, ragged: 0.4 } },
  { kind: 'scratches', name: 'Old scratches', scale: 0.07, amount: 0.4, width: 0.0007, color: '#4e5054', roughness: 0.6, height: 0, opacity: 0.8, seed: 5 },
  { kind: 'scratches', name: 'Bright scratches', scale: 0.045, amount: 0.3, width: 0.0004, color: '#dfe1e3', roughness: 0.25, metalness: 1, height: 0, opacity: 0.7 },
  { kind: 'fill', name: 'Rubbed edges', color: '#c2c5c8', roughness: 0.3, metalness: 1, height: 0, opacity: rub, mask: [{ by: 'edges', width: 0.01, from: 0.3, to: 1, ragged: 0.8 }, { by: 'noise', scale: 0.02, detail: 5, from: 0.3, to: 0.65 }] },
  { kind: 'rust', name: 'Rust', scale: 0.012, amount: 0.3, opacity: 0.45, color: '#5e3a24', color2: '#38241a', height: 0, mask: [{ by: 'hollows', from: 0.2, to: 0.6 }, chips(0.55, 0.65, 0.04, 9)] } ]
const paintLayers = (paint, wide) => [
  { kind: 'noise', name: 'Bare steel', scale: 0.03, detail: 5, color: '#a6a8ab', color2: '#6a6c70', roughness: 0.32, roughness2: 0.55, metalness: 1, height: 0 },
  { kind: 'rust', name: 'Old rust', scale: 0.02, amount: 0.8, pitted: 0.6, color: '#6b3f26', color2: '#3a241a', opacity: 0.9, height: 0.0002, mask: chips(0.52, 0.58, 0.09, 4) },
  { kind: 'fill', name: 'Primer', color: '#7d7f74', roughness: 0.8, metalness: 0, height: 0.00012, mask: [{ by: 'edges', width: wide, invert: true, from: 0.38, to: 0.46, ragged: 0.8 }, chips(0.19, 0.205, 0.07)] },
  { kind: 'fill', name: 'Paint', color: paint, roughness: 0.55, metalness: 0, height: 0.00022, mask: [{ by: 'edges', width: wide, invert: true, from: 0.46, to: 0.54, ragged: 0.8 }, chips(0.205, 0.22, 0.07), { by: 'formula', scale: 0.006, formula: 'n = noise(x, y, z, 3)\nw = noise(x * 0.12 + 7, y * 0.12, z * 0.12, 3)\nsmooth(0.17, 0.2, n + (0.62 - w) * 0.35)' }] },
  { kind: 'noise', name: 'Faded', scale: 0.22, detail: 5, color: '#ffffff', color2: '#8c9188', blend: 'multiply', opacity: 0.55, roughness: 0.46, roughness2: 0.66, height: 0, mask: { by: 'relief', from: 0.4, to: 0.8 } },
  { kind: 'noise', name: 'Orange peel', scale: 0.006, detail: 3, color: '#ffffff', color2: '#b9b9b9', blend: 'multiply', opacity: 0.3, height: 0.00008, mask: { by: 'relief', from: 0.4, to: 0.8 } },
  { kind: 'fill', name: 'Sun and dust', color: '#a9ac98', roughness: 0.75, opacity: 0.28, height: 0, mask: { by: 'facing', way: 'up', within: 60 } },
  { kind: 'rust', name: 'Rust', scale: 0.014, amount: 0.8, pitted: 0.4, color: '#6b3f26', color2: '#3a241a', opacity: 0.85, height: 0, mask: [{ by: 'relief', invert: true, from: 0.25, to: 0.6 }, chips(0.5, 0.56, 0.05, 3)] },
  { kind: 'fill', name: 'Rust runs', color: '#5c3520', roughness: 0.85, opacity: 0.4, height: 0, mask: { by: 'formula', scale: 0.02, formula: 'n = noise(x, y * 0.08, z, 4)\nw = noise(x * 0.2 + 3, y * 0.15, z * 0.2, 3)\nsmooth(0.62, 0.8, n) * smooth(0.5, 0.7, w) * (abs(ny) < 0.6)' } },
  { kind: 'fill', name: 'Grime', color: '#1f1e18', roughness: 0.92, opacity: 0.8, height: 0, mask: { by: 'hollows', width: 0.05, from: 0.15, to: 0.75, ragged: 0.5 } },
  { kind: 'fill', name: 'Splashes', color: '#3a3528', roughness: 0.95, opacity: 0.5, height: 0, mask: [{ by: 'height', from: 0.32, to: 0, ragged: 0.7 }, chips(0.4, 0.65, 0.03, 12)] },
  { kind: 'speckle', name: 'Specks', scale: 0.016, amount: 0.3, width: 0.12, vary: 1, color: '#2a2a22', roughness: 0.8, height: 0, opacity: 0.7 },
  { kind: 'scratches', name: 'Scuffs', scale: 0.1, amount: 0.16, width: 0.0009, color: '#79836f', roughness: 0.7, metalness: 0, height: 0, opacity: 0.6, seed: 8 },
  { kind: 'scratches', name: 'Scratches', scale: 0.05, amount: 0.22, width: 0.0005, color: '#c9ccc8', roughness: 0.35, metalness: 1, height: -0.0001 } ]
const materials = {
  'Crate paint': { color: '#8e9093', metalness: 1, roughness: 0.42, layers: paintLayers('#575e4e', 0.012) },
  'Emblem paint': { color: '#8e9093', metalness: 1, roughness: 0.42, layers: paintLayers('#707866', 0.0045) },
  Steel: { color: '#787b7f', metalness: 1, roughness: 0.45, layers: steelLayers('#7a7d81', '#8d9094') },
  Gunmetal: { color: '#55585d', metalness: 1, roughness: 0.42, layers: steelLayers('#4a4c50', '#5b5e63', 0.7) },
  Rubber: { color: '#1b1b1c', roughness: 0.86, layers: [{ kind: 'noise', name: 'Dust', scale: 0.03, detail: 5, color: '#3b3a36', opacity: 0.4, height: 0 }, { kind: 'fill', name: 'Rubbed', color: '#4a4946', opacity: 0.6, height: 0, mask: { by: 'edges', ragged: 0.6 } }] },
  Slats: { color: '#77797c', metalness: 1, roughness: 0.5, layers: [{ kind: 'noise', scale: 0.02, detail: 5, color: '#8d8f92', color2: '#55575a', roughness: 0.4, roughness2: 0.65, height: 0 }, { kind: 'rust', scale: 0.015, amount: 0.7, opacity: 0.9, color: '#6b3f26', color2: '#3a241a', mask: chips(0.5, 0.6, 0.03, 2) }, { kind: 'fill', color: '#15130f', opacity: 0.8, roughness: 0.9, mask: { by: 'hollows' } }] },
  Floor: { color: '#4b4c4d', roughness: 0.62, tile: 3, size: 1024, layers: [{ kind: 'noise', scale: 0.5, detail: 7, color: '#515253', color2: '#48494a', contrast: 0.1, roughness: 0.5, roughness2: 0.68, height: 0 }, { kind: 'noise', scale: 0.02, detail: 4, color: '#ffffff', color2: '#a0a0a0', blend: 'multiply', opacity: 0.4, height: 0.0002 }, { kind: 'scratches', scale: 0.3, amount: 0.2, width: 0.0015, color: '#6b6c6d', height: 0, opacity: 0.6 }] },
  'Dark glass': { color: '#0b0c0c', roughness: 0.15, clearcoat: 1 },
  Lit: { color: '#d8ff4a', emissive: '#c8ff2e', emissiveIntensity: 6 },
  Label: { color: '#b9b29a', roughness: 0.7 },
}

// ---- small things, once, and then where they sit
const RIVET = [[0, 0], [0.0098, 0], [0.0098, 0.0014], [0.0082, 0.0022], [0.0074, 0.0052], [0.0048, 0.0072], [0, 0.0078]]
const rivets = (name, position, rotation, repeat, material = 'Steel', scale = 1) => ({ name, shape: 'lathe', profile: RIVET, sides: 20, position, rotation, scale, ...(repeat ? { repeat } : {}), material })
// a screw with a socket in its head, on a washer
const screw = (name, position, rotation, more = {}, material = 'Gunmetal') => ({ name, join: 'subtract', material, position, rotation, ...more, children: [
  { name: `${name} head`, shape: 'lathe', profile: [[0, 0], [0.0095, 0], [0.0095, 0.0012], [0.0072, 0.0016], [0.0072, 0.0056], [0.0062, 0.0068], [0, 0.0068]], sides: 24 },
  { name: `${name} socket`, shape: 'cylinder', radius: 0.0034, height: 0.008, sides: 6, position: [0, 0.0072, 0] } ] })
const bolt = (name, position, rotation) => ({ name, position, rotation, children: [
  { name: `${name} washer`, shape: 'cylinder', radius: 0.0265, height: 0.004, bevel: 0.0012, position: [0, 0.002, 0] },
  { name: `${name} hex`, shape: 'cylinder', radius: 0.0225, height: 0.013, sides: 6, bevel: 0.002, position: [0, 0.0095, 0] },
  { name: `${name} end`, shape: 'cylinder', radius: 0.0125, height: 0.006, bevel: 0.0018, position: [0, 0.018, 0] } ], material: 'Steel' })

// ---- labels: a thin plate with its print
const rect = (x0, x1, y0, y1) => `smooth(-0.0002, 0.0002, x - ${r(x0)}) * smooth(0.0002, -0.0002, x - ${r(x1)}) * smooth(-0.0002, 0.0002, y - ${r(y0)}) * smooth(0.0002, -0.0002, y - ${r(y1)})`
const ink = (formula, color = '#1c1b18') => ({ kind: 'fill', color, roughness: 0.7, height: 0, mask: { by: 'formula', formula } })
const words = (text, x, y, size, color = '#1c1b18', weight = 0.45, align = 'left') => ({ kind: 'text', text, at: [x, y, 0.0006], size, weight, color, align, facing: 'front', height: 0 })
const LABELWEAR = [{ kind: 'noise', color: '#ffffff', color2: '#8a7f66', blend: 'multiply', scale: 0.02, detail: 5, opacity: 0.6, height: 0 }, { kind: 'rust', scale: 0.01, amount: 0.4, opacity: 0.5, height: 0, mask: chips(0.6, 0.7, 0.02) }, { kind: 'fill', color: '#3f4a3c', roughness: 0.6, height: 0, mask: { by: 'edges', width: 0.004, from: 0.45, to: 0.6, ragged: 1 } }]
const label = (name, position, w, h, print, rotation = [0, 0, 0]) => ({ name, shape: 'box', size: [w, h, 0.0012], bevel: 0.0004, bevelSteps: 1, position, rotation, material: 'Label', paint: { size: 512, layers: [...print, ...LABELWEAR] } })
const [W, H] = [0.086, 0.047]
const code = ink(`${rect(-0.036, 0.036, -0.016, 0.001)} * (random(floor(x * 1400), 1, 3) < 0.52)`)
const labels = [
  label('Label contents', [0.262, 0.345, 0.3095], W, H, [ink(rect(-0.0405, 0.0405, 0.011, 0.0205)), words('TRAUMA KIT TYPE 3', 0, 0.0158, 0.0052, '#cfc8b0', 0.6, 'center'), words('PLASMA  O-NEG   12 PCS\nMORPHINE  10ML   24 PCS\nTOURNIQUET       8 PCS\nEXP. 04/2217', -0.038, -0.006, 0.0036)]),
  label('Label barcode', [0.385, 0.4, 0.3095], W, H, [words('KX7-4471-B', 0, 0.0155, 0.0068, '#1c1b18', 0.75, 'center'), words('PROPERTY OF FLEET MEDICAL', 0, 0.0065, 0.0034, '#1c1b18', 0.4, 'center'), code, words('8 41120 77315 6', 0, -0.0198, 0.0034, '#1c1b18', 0.45, 'center')]),
  label('Label handling', [0.312, 0.174, 0.3095], W, H, [ink(rect(-0.0405, 0.0405, 0.0115, 0.0205)), words('HANDLING', 0, 0.016, 0.0056, '#cfc8b0', 0.65, 'center'), ink(`${rect(-0.0005, 0.0003, -0.02, 0.009)} + ${rect(-0.0405, 0.0405, -0.006, -0.0054)}`), words('MAX STACK 4\nKEEP DRY\n+2C TO +8C', -0.038, -0.006, 0.0034), words('GROSS 68 KG\nNET 41 KG\nLOT 0093', 0.003, -0.006, 0.0034)]) ]
const tri = 'abs(x + 0.027) * 1.75 + (y + 0.004)'
const warning = (name, position, rotation) => label(name, position, 0.1, 0.052, [
  ink(rect(-0.05, -0.006, -0.026, 0.026), '#c79a24'), ink(`smooth(0.0003, -0.0003, ${tri} - 0.018) * step(-0.018, y)`), ink(`smooth(0.0003, -0.0003, ${tri} - 0.0115) * step(-0.0148, y)`, '#c79a24'), ink(`${rect(-0.0285, -0.0255, -0.005, 0.0045)} + ${rect(-0.0285, -0.0255, -0.0115, -0.0082)}`),
  ink(rect(-0.004, 0.046, 0.011, 0.022), '#9c2f22'), words('WARNING', 0.021, 0.0165, 0.0062, '#e6dcc4', 0.7, 'center'), words('PRESSURISED SEAL\nVENT BEFORE OPENING\nDO NOT PUNCTURE\nREF. KX-7 / 12.4', -0.002, -0.007, 0.0036)], rotation)

// ---- the body: one bevelled block, cut into tub and lid, so that both have one outline
const block = { shape: 'box', size: [1, 0.58, 0.64], position: [0, 0.35, 0] }
const round = { kind: 'bevel', select: { sharp: 30 }, width: 0.028, steps: 8 }
const dent = (at, radius, height, detail) => ({ brush: 'draw', at, radius, height, detail })
const hole = (x, y, z) => [dent([x, y, z], 0.03, -0.003, 0.004), dent([x, y, z], 0.012, -0.0065, 0.0018)]
const HOLES = [[0.055, 0.462, 0.32], [0.018, 0.392, 0.308], [0.372, 0.222, 0.308], [-0.36, 0.385, 0.308]]
const bare = (points, radius, seed) => ({ kind: 'noise', name: `Struck ${seed}`, scale: 0.015, detail: 5, color: '#9fa1a3', color2: '#5f6062', roughness: 0.3, roughness2: 0.55, metalness: 1, height: -0.0003, mask: [{ by: 'near', points, radius, soft: 0.75 }, { by: 'formula', scale: 0.016, formula: `smooth(0.4, 0.46, noise(x + ${seed}, y, z, 6))` }] })
const soot = (at) => ({ kind: 'fill', color: '#0d0c0b', roughness: 0.95, metalness: 0, height: 0, opacity: 0.95, mask: { by: 'near', at, radius: 0.0085, soft: 0.6 } })
const tub = { name: 'Tub', ...block, material: 'Crate paint', modifiers: [ round,
  { kind: 'knife', at: [0, 0.145, 0], way: 'up', keep: 'behind' },
  { kind: 'inset', select: { any: [{ near: [0, -0.1, 0.32] }, { near: [0, -0.1, -0.32] }] }, each: true, by: 0.042 },
  { kind: 'extrude', select: { tag: 'new' }, by: -0.012, size: 0.985 },
  { kind: 'bevel', select: { sharp: 35 }, width: 0.0035, steps: 3 },
  { kind: 'boolean', with: 'Tub cutters' },
  { kind: 'sculpt', strokes: [...HOLES.map(([x, y, z]) => hole(x, y - 0.35, z)).flat(), dent([-0.2, -0.16, 0.31], 0.07, -0.004, 0.008), dent([0.499, -0.17, -0.1], 0.05, -0.006, 0.006)] } ],
  paint: { size: SIZE, layers: [
    ...HOLES.map(([x, y, z], i) => bare([[x, y - 0.35, z]], 0.032, i * 3 + 2)), ...HOLES.map(([x, y, z]) => soot([x, y - 0.35, z - 0.004])),
    { kind: 'text', name: 'Stencil', text: 'MEDICAL SUPPLY', at: [-0.01, -0.176, 0.308], size: 0.0405, weight: 0.72, facing: 'front', color: '#c9c3ad', roughness: 0.6, metalness: 0, height: 0.0001, mask: [{ by: 'noise', scale: 0.02, detail: 6, from: 0.3, to: 0.36 }, { by: 'formula', scale: 0.0025, formula: 'smooth(0.2, 0.32, noise(x, y, z, 3))' }] },
    { kind: 'text', name: 'Number', text: 'KX-7', at: [0.108, -0.072, 0.308], size: 0.066, weight: 0.78, facing: 'front', color: '#b5b09b', roughness: 0.6, metalness: 0, height: 0.0008, mask: [{ by: 'noise', scale: 0.03, detail: 6, from: 0.3, to: 0.4, seed: 6 }, { by: 'formula', scale: 0.003, formula: 'smooth(0.2, 0.34, noise(x + 5, y, z, 3))' }] },
    { kind: 'text', name: 'Side print', text: 'OPEN\nVALVE FIRST', at: [0.5, 0.085, 0.215], size: 0.007, weight: 0.6, facing: 'right', color: '#b5b09b', metalness: 0, height: 0 },
    { kind: 'text', name: 'Side number', text: 'UNIT 04 / BAY C', at: [0.5, -0.225, 0.02], size: 0.015, weight: 0.6, facing: 'right', color: '#b5b09b', metalness: 0, height: 0, mirror: 'x', mask: chips(0.32, 0.4, 0.02) } ] } }
const lid = { name: 'Lid', ...block, material: 'Crate paint', modifiers: [ round,
  { kind: 'knife', at: [0, 0.156, 0], way: 'up', keep: 'ahead' },
  { kind: 'inset', select: { near: [0, 0.29, 0] }, by: 0.05 }, { kind: 'extrude', select: { tag: 'new' }, by: -0.007, size: 0.985 },
  { kind: 'bevel', select: { sharp: 35 }, width: 0.003, steps: 3 },
  { kind: 'boolean', with: 'Lid grooves' },
  { kind: 'sculpt', strokes: [dent([0.162, 0.275, 0.312], 0.045, -0.009, 0.005), dent([0.165, 0.262, 0.318], 0.014, -0.005, 0.002), dent([-0.3, 0.285, 0.3], 0.04, -0.005, 0.005), dent([-0.05, 0.283, 0.06], 0.012, -0.004, 0.002), dent([0.42, 0.28, 0.1], 0.03, -0.006, 0.004), dent([0.1, 0.283, -0.12], 0.09, -0.005, 0.01)] } ],
  paint: { size: SIZE, layers: [
    { kind: 'stripes', name: 'Hazard', scale: 0.058, color: '#c9971f', color2: '#1b1b1a', roughness: 0.5, metalness: 0, turn: 45, height: 0.0001, mask: [{ by: 'formula', formula: 'smooth(0.0004, -0.0004, abs(y - 0.224) - 0.03) * (nz > 0.8)' }, { by: 'noise', scale: 0.05, detail: 6, from: 0.3, to: 0.325, seed: 3 }, { by: 'formula', scale: 0.005, formula: 'smooth(0.2, 0.26, noise(x, y, z, 3))' }] },
    { kind: 'noise', name: 'Dirt on stripes', scale: 0.03, detail: 6, color: '#ffffff', color2: '#7a7263', blend: 'multiply', opacity: 0.55, height: 0, mask: { by: 'formula', formula: 'smooth(0.0004, -0.0004, abs(y - 0.224) - 0.03) * (nz > 0.8)' } },
    bare([[0.12, 0.28, 0.315], [0.2, 0.28, 0.315]], 0.045, 31), bare([[-0.05, 0.283, 0.06]], 0.02, 37), bare([[-0.34, 0.284, 0.31], [-0.25, 0.284, 0.31]], 0.03, 41), soot([0.166, 0.258, 0.314]),
    { kind: 'scratches', name: 'Dragged over', scale: 0.16, amount: 0.25, width: 0.0008, spread: 0.25, color: '#c4c7c2', metalness: 1, roughness: 0.35, height: -0.0001, mask: { by: 'facing', way: 'up', within: 30 } } ] } }

// ---- hardware
const guardAt = [0.437, 0.228, 0.257]
const four = [{ count: 2, offset: [0.108, 0, 0] }, { count: 2, offset: [0, 0.108, 0] }]
const hardware = { name: 'Guards', position: [0, 0.35, 0], material: 'Steel', children: [
  box('Corner guards', [0.156, 0.156, 0.156], guardAt, 0.014, { mirror: ['x', 'y', 'z'], bevelSteps: 5 }),
  ...[['front', [0, 0, 0.078], FRONT, [-0.054, -0.054, 0.078], four], ['side', [0.078, 0, 0], SIDE, [0.078, -0.054, -0.054], [{ count: 2, offset: [0, 0, 0.108] }, { count: 2, offset: [0, 0.108, 0] }]], ['top', [0, 0.078, 0], [0, 0, 0], [-0.054, 0.078, -0.054], [{ count: 2, offset: [0.108, 0, 0] }, { count: 2, offset: [0, 0, 0.108] }]]].flatMap(([side, off, turn, first, repeat]) => {
    const at = (p) => p.map((n, k) => r(n + guardAt[k]))
    const one = bolt(`Guard bolt ${side}`, at(off), turn)
    const copies = [-1, 1].flatMap((a) => [-1, 1].map((b) => [a, b]))
    return [{ ...one, mirror: ['x', 'y', 'z'] }, { name: `Guard rivets ${side}`, mirror: ['x', 'y', 'z'], children: copies.map(([a, b], i) => rivets(`Guard rivet ${side} ${i + 1}`, at(side === 'front' ? [a * 0.054, b * 0.054, 0.078] : side === 'side' ? [0.078, a * 0.054, b * 0.054] : [a * 0.054, 0.078, b * 0.054]), turn)) }] }) ] }
const latch = { name: 'Latch', position: [0.243, 0.5, 0.319], mirror: 'x', material: 'Gunmetal', children: [
  box('Latch base', [0.12, 0.118, 0.012], [0, -0.068, 0.006], 0.003), box('Latch rails', [0.024, 0.118, 0.028], [0.048, -0.068, 0.014], 0.0045, { mirror: 'x' }),
  box('Latch foot', [0.07, 0.016, 0.02], [0, -0.116, 0.01], 0.004),
  box('Strike plate', [0.12, 0.062, 0.01], [0, 0.038, 0.005], 0.003), box('Strike ears', [0.028, 0.062, 0.026], [0.046, 0.038, 0.013], 0.0045, { mirror: 'x' }),
  box('Strike hook', [0.056, 0.036, 0.024], [0, 0.048, 0.015], 0.005), { name: 'Hook lip', shape: 'cylinder', radius: 0.0062, height: 0.056, bevel: 0.001, position: [0, 0.029, 0.026], rotation: [0, 0, 90] },
  { name: 'Bail', shape: 'tube', closed: true, smooth: false, radius: 0.0042, sides: 14, material: 'Steel', points: [[-0.0295, 0.026, 0.031], [-0.0255, 0.0305, 0.031], [0.0255, 0.0305, 0.031], [0.0295, 0.026, 0.031], [0.0295, -0.026, 0.034], [0.0255, -0.0305, 0.034], [-0.0255, -0.0305, 0.034], [-0.0295, -0.026, 0.034]] },
  { name: 'Lever', join: 'subtract', children: [box('Lever plate', [0.066, 0.066, 0.02], [0, -0.062, 0.03], 0.006, { bevelSteps: 4 }), box('Lever grips', [0.036, 0.0034, 0.008], [0, -0.052, 0.041], 0.001, { repeat: { count: 5, offset: [0, -0.0062, 0] } })] },
  { name: 'Lever pin', shape: 'cylinder', radius: 0.0052, height: 0.078, bevel: 0.001, position: [0, -0.031, 0.027], rotation: [0, 0, 90], material: 'Steel' },
  screw('Latch screw', [0.046, 0.05, 0.026], FRONT, { mirror: 'x', scale: 0.8 }), screw('Latch base screw', [0.048, -0.114, 0.028], FRONT, { mirror: 'x', scale: 0.8 }) ] }
const lamp = { name: 'Lamp', position: [0.362, 0.466, 0.3125], mirror: 'x', children: [
  { name: 'Lamp rim', join: 'subtract', material: 'Gunmetal', children: [box('Rim plate', [0.074, 0.026, 0.017], [0, 0, 0.0005], 0.008), box('Rim hole', [0.061, 0.0145, 0.03], [0, 0, 0.004], 0.007)] },
  box('Lamp glass', [0.063, 0.017, 0.004], [0, 0, 0.0035], 0.001, { material: 'Dark glass', paint: { size: 512, layers: [{ kind: 'text', text: 'SEALED  4.1 C', at: [0.006, 0, 0.002], size: 0.0052, weight: 0.4, facing: 'front', color: '#8b9270', height: 0, glow: '#4c5a1c' }] } }),
  { name: 'Lamp dot', shape: 'sphere', radius: 0.0042, position: [-0.0225, 0, 0.0055], material: 'Lit' } ] }
const side = { name: 'Side', mirror: 'x', children: [
  ...[1, -1].map((s) => ({ name: s > 0 ? 'Handle front' : 'Handle back', position: [0.499, 0.408, s * 0.105], material: 'Gunmetal', children: [
    box(`Bracket plate ${s}`, [0.01, 0.1, 0.056], [0.004, 0, 0], 0.003), box(`Bracket ${s}`, [0.036, 0.062, 0.036], [0.02, 0, 0], 0.006), screw(`Bracket screw ${s}`, [0.009, 0.04, 0], SIDE, { scale: 0.75 }), screw(`Bracket screw low ${s}`, [0.009, -0.04, 0], SIDE, { scale: 0.75 }) ] })),
  { name: 'Handle bar', shape: 'tube', radius: 0.0105, sides: 24, material: 'Steel', points: [[0.525, 0.408, 0.105], [0.553, 0.404, 0.1], [0.565, 0.4, 0.085], [0.567, 0.398, 0], [0.565, 0.4, -0.085], [0.553, 0.404, -0.1], [0.525, 0.408, -0.105]] },
  { name: 'Grip', shape: 'capsule', radius: 0.0158, height: 0.15, position: [0.5668, 0.3985, 0], rotation: [90, 0, 0], material: 'Rubber' },
  { name: 'Grip rings', shape: 'torus', radius: 0.0158, tube: 0.0026, sides: 28, position: [0.5668, 0.3985, -0.066], rotation: [90, 0, 0], repeat: { count: 18, offset: [0, 0, 0.00776] }, material: 'Rubber' },
  { name: 'Louvre frame', join: 'subtract', material: 'Gunmetal', children: [box('Louvre plate', [0.012, 0.168, 0.236], [0.5, 0.262, 0], 0.004), box('Louvre hole', [0.05, 0.136, 0.204], [0.5, 0.262, 0], 0.003)] },
  box('Louvre slats', [0.034, 0.0035, 0.21], [0.489, 0.21, 0], 0.001, { rotation: [0, 0, -52], repeat: { count: 5, offset: [0, 0.0265, 0] }, material: 'Slats' }),
  ...[[0.336, 0.108], [0.336, -0.108], [0.188, 0.108], [0.188, -0.108]].map(([y, z], i) => rivets(`Louvre rivet ${i + 1}`, [0.506, y, z], SIDE, null, 'Gunmetal', 0.55)),
  { name: 'Valve', position: [0.5, 0.4, 0.232], material: 'Gunmetal', children: [box('Valve plate', [0.01, 0.086, 0.07], [0.003, 0, 0], 0.003), { name: 'Valve ring', shape: 'lathe', profile: [[0.0165, 0], [0.027, 0], [0.027, 0.008], [0.0245, 0.0105], [0.019, 0.0105], [0.0165, 0.008], [0.0165, 0]], sides: 40, position: [0.007, 0, 0], rotation: SIDE, material: 'Steel' }, { name: 'Valve cap', shape: 'cylinder', radius: 0.0158, height: 0.007, bevel: 0.0015, position: [0.0095, 0, 0], rotation: SIDE, material: 'Gunmetal' }, box('Valve slot', [0.004, 0.022, 0.005], [0.0135, 0, 0], 0.001, { material: 'Steel' }), ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b], i) => rivets(`Valve rivet ${i + 1}`, [0.008, a * 0.035, b * 0.0275], SIDE, null, 'Steel', 0.42))] },
  screw('Side screw', [0.5, 0.455, 0.045], SIDE, { mirror: 'z' }), screw('Side screw low', [0.5, 0.1, 0.16], SIDE, { mirror: 'z' }) ] }
const skids = { name: 'Skids', material: 'Gunmetal', children: [
  { name: 'Runner', join: 'subtract', mirror: 'z', children: [box('Runner bar', [0.86, 0.066, 0.11], [0, 0.033, 0.215], 0.007), box('Fork pocket', [0.14, 0.03, 0.3], [0.235, 0.032, 0.215], 0.006, { mirror: 'x' })] },
  box('Cross bars', [0.07, 0.04, 0.4], [0.1, 0.045, 0], 0.005, { mirror: 'x' }), box('Runner shoes', [0.12, 0.008, 0.116], [0.37, 0.006, 0.215], 0.002, { mirror: ['x', 'z'], material: 'Rubber' }) ] }
const HEX = (n) => `M${[0, 1, 2, 3, 4, 5].map((i) => { const a = (i * 60 + 90) * Math.PI / 180; return `${r(n * Math.cos(a))} ${r(n * Math.sin(a))}` }).join('L')}Z`
const emblem = { name: 'Emblem', position: [-0.118, 0.278, 0.308], material: 'Emblem paint', children: [
  { name: 'Emblem ring', join: 'subtract', position: [0, 0, 0.007], children: [{ name: 'Ring out', shape: 'extrude', path: HEX(0.08), depth: 0.016, bevel: 0.003, bevelSteps: 2 }, { name: 'Ring in', shape: 'extrude', path: HEX(0.062), depth: 0.05 }] },
  { name: 'Emblem plate', shape: 'extrude', path: HEX(0.053), depth: 0.01, bevel: 0.0025, bevelSteps: 2, position: [0, 0, 0.005] },
  { name: 'Emblem arrow', join: 'subtract', position: [0, -0.002, 0.012], children: [{ name: 'Arrow', shape: 'extrude', path: 'M0 0.04C0.004 0.012 0.014 -0.012 0.036 -0.026L0 -0.01L-0.036 -0.026C-0.014 -0.012 -0.004 0.012 0 0.04Z', depth: 0.012, bevel: 0.0012, bevelSteps: 2 }, { name: 'Arrow notch', shape: 'box', size: [0.0012, 0.08, 0.004], position: [0, 0.01, 0.0065] }] } ] }
const screws = [screw('Lid screw', [0.336, 0.524, 0.32], FRONT, { mirror: ['x', 'z'] }), screw('Lid screw inner', [0.16, 0.524, 0.32], FRONT, { mirror: ['x', 'z'] }), screw('Tub screw', [0.16, 0.466, 0.32], FRONT, { mirror: ['x', 'z'] }),
  ...[[0.42, 0.428], [0.334, 0.428], [0.16, 0.428], [0.42, 0.225], [0.34, 0.135]].map(([x, y], i) => screw(`Panel screw ${i + 1}`, [x, y, 0.3085], FRONT, { mirror: ['x', 'z'] }))]
const hinge = { name: 'Hinge', position: [0.27, 0.5, -0.322], mirror: 'x', material: 'Gunmetal', children: [box('Hinge leaf up', [0.13, 0.052, 0.008], [0, 0.034, 0], 0.002), box('Hinge leaf low', [0.13, 0.06, 0.008], [0, -0.038, 0], 0.002), { name: 'Hinge knuckles', shape: 'cylinder', radius: 0.0105, height: 0.0245, bevel: 0.0015, position: [-0.052, 0, -0.007], rotation: [0, 0, 90], repeat: { count: 5, offset: [0.026, 0, 0] } }, ...[-0.045, 0, 0.045].flatMap((x, i) => [0.042, -0.05].map((y, k) => rivets(`Hinge rivet ${i}${k}`, [x, y, -0.004], [-90, 0, 0], null, 'Steel', 0.7)))] }
const ribs = box('Lid ribs', [0.024, 0.008, 0.36], [0.27, 0.6345, 0], 0.0038, { mirror: 'x', material: 'Emblem paint' })
const gasket = [box('Gasket', [0.986, 0.03, 0.626], [0, 0.5, 0], 0.012, { material: 'Rubber' }), box('Gasket lip', [0.996, 0.0035, 0.636], [0, 0.5, 0], 0.0015, { material: 'Gunmetal' })]
const cutters = [
  { name: 'Tub cutters', join: 'union', hidden: true, children: [box('Cut lamp', [0.07, 0.022, 0.024], [0.362, 0.466, 0.32], 0.0075, { mirror: 'x' }), box('Cut louvre', [0.06, 0.14, 0.208], [0.5, 0.262, 0], 0.004, { mirror: 'x' }), box('Cut side line', [0.01, 0.35, 0.0035], [0.5, 0.29, 0.186], 0, { mirror: ['x', 'z'] }), box('Cut side line low', [0.01, 0.0035, 0.372], [0.5, 0.117, 0], 0, { mirror: 'x' })] },
  { name: 'Lid grooves', join: 'union', hidden: true, children: [box('Cut lid line', [0.0035, 0.01, 0.52], [0.36, 0.633, 0], 0, { mirror: 'x' })] } ]

const scene = { forge_model: 1, title: 'Supply crate', about: 'A sci-fi medical supply crate of painted steel, 1 m wide, high-poly',
  world: { light: 'studio', strength: Number(process.argv[3] ?? 0.62), exposure: 1.1, background: '#353637', ground: 'none' },
  materials, objects: [{ name: 'Crate high', high: true, children: [tub, lid, ...gasket, hardware, latch, lamp, side, skids, emblem, ribs, hinge, ...screws, { name: 'Labels', children: [...labels, warning('Label warning side', [0.5006, 0.565, 0.02], [0, 90, 0]), warning('Label warning top', [-0.06, 0.6338, 0.17], [-90, 0, 0])] }] }, { name: 'Studio floor', shape: 'plane', size: [14, 14], material: 'Floor' }, ...cutters], clips: {} }
writeFileSync('crate-scene.json', JSON.stringify(scene, null, 1))
let kinds = 0; const go = (o) => { if (!o.children) kinds++; else o.children.forEach(go) }; scene.objects.forEach(go); console.log('objects with a form', kinds)
