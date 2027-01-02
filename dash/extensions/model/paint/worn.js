// worn.js: materials that have been used: paint that came off where things strike it, steel with bright edges, old leather. They
// know what they lie on. What sticks out is worn, rust sits in the chips and runs down from them, dirt stays in the hollows and
// dust on what looks up, so one does for any body. Each has a few parameters, and every value of those looks right.
//
// How they are made, for whoever makes another: what is beneath comes first and is a whole material of its own. The coat is
// a layer with a name, whose mask is where it has worn off, inverted. What belongs to its border goes by that name (a mask
// by layer): its lighter lip, the rust, the stain around that and what runs down. Scratches, dirt and dust come last.

// by is a mask by where another layer lies.
const by = (name, more = {}) => ({ by: 'layer', name, ...more })
const fill = (name, more) => ({ kind: 'fill', name, height: 0, ...more })
const noise = (name, more) => ({ kind: 'noise', name, height: 0, ...more })
// rubbed is a mask of edges in stretches: hands and feet get to some of them, and others stay as they were.
const rubbed = (from, to, ragged) => [{ by: 'edges', from, to, ragged }, { by: 'noise', scale: 0.15, detail: 4, from: 0.42, to: 0.62, seed: 13 }]

// uneven has a colour that somebody turns be lighter in some places and darker in others.
const uneven = (name, { scale = 0.35, opacity = 0.35, detail = 5, blend = 'soft', mask, ...more } = {}) => noise(name, { scale, detail, contrast: 0.15, color: '#f2f2ee', color2: '#8c8c86', blend, opacity, ...(mask ? { mask } : {}), ...more })
// grained is the fine unevenness of a coat, which its shine shows: of paint and plastic.
const grained = (name, { scale = 0.0024, opacity = 0.14, height = 0.00004, mask, ...more } = {}) => noise(name, { scale, detail: 2, contrast: 0.2, color: '#ffffff', color2: '#000000', blend: 'soft', opacity, height, ...(mask ? { mask } : {}), ...more })

// scratched are long scratches and, closer together, short ones. Most are where others are.
const scratched = (color, { amount = 0.5, mask, width = 0.0006, roughness = 0.42, height = -0.0001, ...more } = {}) => [
  { kind: 'scratches', name: 'Long scratches', scale: 0.1, amount: 0.16 * amount * 2, width: width * 1.15, bent: 0.16, vary: 0.85, broken: 0.5, patchy: 0.8, color, roughness, height, ...(mask ? { mask } : {}), ...more },
  { kind: 'scratches', name: 'Short scratches', scale: 0.04, amount: 0.14 * amount * 2, width, bent: 0.1, vary: 0.85, patchy: 0.9, color, roughness, height, opacity: 0.75, seed: 4, ...(mask ? { mask } : {}), ...more },
]
const SCRATCHES = { about: 'how many scratches there are', sets: [{ at: 'Long scratches/amount', low: 0, high: 0.34 }, { at: 'Short scratches/amount', low: 0, high: 0.3 }] }

// grime is what stays in the hollows, and dust what settles on all that looks up.
const grime = (opacity, { color = '#1d1b16', color2 = '#37332a', width = 0.05, from = 0.2, ...more } = {}) => noise('Grime', { scale: 0.03, detail: 5, color, color2, roughness: 0.92, roughness2: 0.85, metalness: 0, opacity, mask: { by: 'hollows', width, from, to: 0.8, ragged: 0.6 }, ...more })
const DIRT = { about: 'how much dirt sits in the hollows', sets: 'Grime/opacity' }
const dust = (opacity, { color = '#a49b86', color2 = '#8d8470' } = {}) => noise('Dust', { scale: 0.05, detail: 6, contrast: 0.3, color, color2, roughness: 0.95, metalness: 0, opacity, mask: [{ by: 'facing', way: 'up', within: 70, from: 0.3, to: 0.95, ragged: 0.5 }, { by: 'noise', scale: 0.16, detail: 6, from: 0.35, to: 0.75 }] })
const DUST = { about: 'how much dust lies on what looks up', sets: 'Dust/opacity' }

// rusted is the rust where a coat is gone: in some of the chips, with a stain around it, and runs down from it.
const rusted = (coat, { from = 0.57, color = '#734730', color2 = '#2f1e18', runs = 0.5, dents = true } = {}) => [
  noise('Rust', { scale: 0.012, detail: 6, contrast: 0.3, color, color2, roughness: 0.95, roughness2: 0.85, metalness: 0, height: 0.0004, mask: [
    by(coat, { grow: -0.0008, invert: true, torn: 0.0015 }), { by: 'noise', scale: 0.05, detail: 6, from, to: from + 0.04, seed: 7 }, ...(dents ? [by('Dents', { grow: 0.018, torn: 0.01, how: 'less' })] : []),
  ] }),
  noise('Rust dust', { scale: 0.004, detail: 3, contrast: 0.3, color: '#8a573a', color2: '#573524', roughness: 0.95, metalness: 0, opacity: 0.55, mask: [by('Rust', { grow: 0.001, fade: 0.014, torn: 0.006 }), { by: 'noise', scale: 0.02, detail: 5, from: 0.4, to: 0.75 }] }),
  fill('Rust runs', { color: '#623b25', roughness: 0.85, metalness: 0, opacity: runs, mask: by('Rust', { down: 0.1, thin: 0.006, amount: 0.6 }) }),
]
const RUST = { about: 'how much of the bare metal has rusted', sets: [{ at: 'Rust/mask/2/from', low: 0.9, high: 0.25 }, { at: 'Rust/mask/2/to', low: 0.94, high: 0.29 }] }

// bare is steel as it comes to light under paint: one piece of metal, scuffed this way and that. What is uneven about it is its
// shine rather than its colour, or it looks like stone.
const bare = () => [
  noise('Bare steel', { scale: 0.045, detail: 4, contrast: 0.2, color: '#ced0d1', color2: '#9a9c9e', roughness: 0.32, roughness2: 0.5, metalness: 0.68 }),
  noise('Steel stains', { scale: 0.0065, detail: 6, contrast: 0.5, color: '#ffffff', color2: '#242424', blend: 'overlay', opacity: 0.42, roughness: 0.3, roughness2: 0.62, seed: 15 }),
  noise('Steel grain', { scale: 0.0011, stretch: [5, 1, 1], detail: 3, contrast: 0.3, color: '#ffffff', color2: '#3c3c3c', blend: 'overlay', opacity: 0.12, roughness: 0.3, roughness2: 0.55 }),
  { kind: 'scratches', name: 'Scuffs', scale: 0.022, amount: 0.7, width: 0.0005, vary: 0.7, patchy: 0.4, color: '#d9dbdc', roughness: 0.24, height: -0.00005, opacity: 0.6, seed: 9 },
  // Where the paint went first, the steel was rubbed on ever since.
  fill('Polished', { color: '#eef0f1', roughness: 0.2, metalness: 0.75, opacity: 0.8, mask: [{ by: 'edges', from: 0.35, to: 0.95, ragged: 0.55 }, { by: 'noise', scale: 0.02, detail: 5, from: 0.3, to: 0.6, seed: 23 }] }),
]
const dents = (amount, more = {}) => ({ kind: 'dents', name: 'Dents', scale: 0.17, amount, width: 0.02, vary: 0.65, height: -0.0042, ...more })
const DENTS = { about: 'how many blows it has taken', sets: { at: 'Dents/amount', low: 0, high: 0.8 } }

// steel is bare metal that was handled for years: uneven and dull, dark in the hollows, bright along its edges.
const steel = (color, { wear = 0.6, rust = 0.86, dirt = 0.7, about, tags, edges = '#e6e6e2', edges2 = '#a9aaa8' }) => ({
  about, tags: ['metal', 'worn', 'used', ...tags],
  thing: { color, metalness: 1, roughness: 0.45, parameters: {
    Metal: { about: 'the colour of the metal', sets: 'Metal/color' },
    Wear: { about: 'how far its edges are rubbed bright', sets: [{ at: 'Bright edges/mask/1/amount', low: 0, high: 0.95 }, { at: 'Rubbed edges/opacity', low: 0, high: 0.9 }] },
    Scratches: SCRATCHES,
    Rust: { about: 'how much rust is on it', sets: [{ at: 'Rust/mask/1/from', low: 1, high: 0.4 }, { at: 'Rust/mask/1/to', low: 1, high: 0.5 }] },
    Dirt: DIRT,
  }, layers: [
    fill('Metal', { color, roughness: 0.44, metalness: 0.85 }),
    uneven('Uneven', { scale: 0.16, opacity: 0.55, color: '#ffffff', color2: '#5f5f5f', blend: 'overlay', roughness: 0.36, roughness2: 0.54 }),
    noise('Mottled', { scale: 0.03, detail: 6, contrast: 0.3, color: '#ffffff', color2: '#4a4a4a', blend: 'overlay', opacity: 0.14, roughness: 0.4, roughness2: 0.6 }),
    noise('Grain', { scale: 0.0016, detail: 2, contrast: 0.1, color: '#ffffff', color2: '#5a5a5a', blend: 'overlay', opacity: 0.1, height: 0.00002 }),
    { kind: 'dents', name: 'Nicks', scale: 0.07, amount: 0.3, width: 0.006, height: -0.0009, deep: 0 },
    noise('Rust', { scale: 0.012, detail: 6, contrast: 0.3, color: '#734730', color2: '#2f1e18', roughness: 0.95, roughness2: 0.85, metalness: 0, height: 0.0002, mask: [{ by: 'noise', scale: 0.08, detail: 7, from: rust, to: rust + 0.06, seed: 3 }] }),
    grime(dirt, { from: 0.12, color: '#171614', color2: '#2b2822' }),
    fill('Rubbed edges', { color: edges2, roughness: 0.3, metalness: 0.9, opacity: wear, mask: rubbed(0.1, 0.9, 0.7) }),
    noise('Bright edges', { scale: 0.01, contrast: 0.4, color: edges, color2: edges2, roughness: 0.22, roughness2: 0.36, metalness: 0.9, height: -0.00006, mask: [{ by: 'wear', amount: wear, size: 0.006, open: 0.1, patchy: 0.95 }] }),
    ...scratched('#d2d2ce', { amount: 0.9, roughness: 0.3, height: -0.00008 }),
    { kind: 'speckle', name: 'Pits', scale: 0.012, amount: 0.16, width: 0.16, vary: 0.9, color: '#151412', opacity: 0.7, height: -0.0002 },
  ] },
})

export const WORN = {
  // ---- metal
  'worn painted steel': {
    about: 'thick paint on steel that has been knocked about: it is off where things strike it, with bright dents, rust in some of the chips that runs down, scratches, dirt in the hollows and dust on top',
    tags: ['metal', 'paint', 'painted', 'worn', 'chipped', 'military', 'industrial', 'crate', 'machine', 'vehicle', 'rust', 'dents'],
    thing: { color: '#a7a9ab', metalness: 1, roughness: 0.42, parameters: {
      Paint: { about: 'the colour of the paint', sets: 'Paint/color' },
      Wear: { about: 'how much of the paint is gone', sets: [{ at: 'Paint/mask/1/amount', low: 0, high: 0.9 }, { at: 'Paint/mask/2/from', low: 0, high: 0.46 }, { at: 'Paint/mask/2/to', low: 0.01, high: 0.475 }] },
      Rust: RUST, Dents: DENTS, Scratches: SCRATCHES, Dirt: DIRT, Dust: DUST,
    }, layers: [
      ...bare(),
      dents(0.35),
      fill('Paint', { color: '#434e3c', roughness: 0.56, metalness: 0, height: 0.0003, mask: [{ by: 'wear', amount: 0.4, patchy: 0.95, size: 0.01, invert: true }, { by: 'noise', scale: 0.032, detail: 7, from: 0.25, to: 0.262, seed: 5 }, by('Dents', { grow: 0.003, torn: 0.009, how: 'less' })] }),
      // Along the border of a chip the primer still holds here and there.
      noise('Primer', { scale: 0.01, detail: 4, contrast: 0.2, color: '#8a8175', color2: '#665a4e', roughness: 0.8, metalness: 0, height: 0.00014, mask: [by('Paint', { band: 0.0034, torn: 0.0034 }), { by: 'noise', scale: 0.016, detail: 6, from: 0.47, to: 0.5, seed: 19 }] }),
      grained('Orange peel', { opacity: 0.08, roughness: 0.47, roughness2: 0.63, mask: by('Paint') }),
      uneven('Faded', { scale: 0.5, mask: by('Paint') }),
      { kind: 'adjust', name: 'Thin paint', only: ['color'], lightness: 0.3, saturation: 0.7, mask: [by('Paint', { grow: -0.0024, band: 0.0026, torn: 0.0032 }), { by: 'noise', scale: 0.022, detail: 5, from: 0.42, to: 0.6 }] },
      ...rusted('Paint'),
      grime(0.6),
      ...scratched('#b9bfb3'),
      { kind: 'speckle', name: 'Specks', scale: 0.014, amount: 0.16, width: 0.13, vary: 0.9, color: '#24231d', opacity: 0.7, height: 0 },
      dust(0.35),
    ] },
  },
  'worn steel': steel('#77787b', { about: 'bare steel that was handled for years: dull and uneven, scratched, dark in the hollows and rubbed bright along its edges', tags: ['steel', 'iron', 'guard', 'bolt', 'tool', 'machine'] }),
  'worn gunmetal': steel('#424347', { wear: 0.5, edges: '#c9cacb', edges2: '#85868a', about: 'nearly black steel, as of latches, tools and weapons, with bright worn edges and scratches', tags: ['steel', 'black', 'dark', 'weapon', 'latch', 'tool', 'blued'] }),
  'old aluminium': {
    about: 'bare aluminium from an aircraft or a pan: pale and dull, brushed by years of cleaning, with dark streaks that run down and bright scratches',
    tags: ['metal', 'aluminium', 'aluminum', 'aircraft', 'silver', 'worn', 'old', 'pan'],
    thing: { color: '#a9abad', metalness: 1, roughness: 0.42, parameters: {
      Metal: { about: 'the colour of the metal', sets: 'Metal/color' },
      Dull: { about: 'how far it has gone dull', sets: 'Dull/opacity' },
      Streaks: { about: 'how dark the streaks are that run down it', sets: 'Streaks/opacity' },
      Scratches: SCRATCHES, Dirt: DIRT,
    }, layers: [
      fill('Metal', { color: '#a4a6a8', roughness: 0.34, metalness: 0.92 }),
      noise('Brushed', { scale: 0.004, stretch: [14, 1, 1], detail: 3, contrast: 0.2, color: '#ffffff', color2: '#4c4c4c', blend: 'overlay', opacity: 0.16, roughness: 0.28, roughness2: 0.44 }),
      noise('Dull', { scale: 0.14, detail: 7, contrast: 0.35, color: '#8d8f90', color2: '#5f6163', roughness: 0.62, roughness2: 0.48, metalness: 0.75, opacity: 0.6, mask: { by: 'noise', scale: 0.22, detail: 7, from: 0.3, to: 0.7 } }),
      { kind: 'dents', name: 'Nicks', scale: 0.08, amount: 0.25, width: 0.007, height: -0.0008, deep: 0 },
      noise('Streaks', { scale: 0.03, stretch: [1, 9, 1], detail: 6, contrast: 0.4, color: '#2e2a24', color2: '#5a4a38', roughness: 0.7, metalness: 0.3, opacity: 0.45, mask: [{ by: 'noise', scale: 0.035, stretch: [1, 8, 1], detail: 6, from: 0.56, to: 0.74 }, { by: 'noise', scale: 0.25, detail: 4, from: 0.4, to: 0.65, seed: 5 }] }),
      grime(0.7, { from: 0.14 }),
      fill('Bright edges', { color: '#e3e4e4', roughness: 0.22, metalness: 0.95, opacity: 0.8, mask: [{ by: 'wear', amount: 0.5, size: 0.006, open: 0.1, patchy: 0.95 }] }),
      ...scratched('#dcdddd', { amount: 0.8, roughness: 0.25, height: -0.00006 }),
      { kind: 'speckle', name: 'Pits', scale: 0.009, amount: 0.2, width: 0.18, vary: 0.9, color: '#2a2926', opacity: 0.6, height: -0.0002 },
    ] },
  },
  'cast iron': {
    about: 'iron as it comes from the mould, rough all over, with a thin old coat of black, worn to grey on its edges and a little rust',
    tags: ['metal', 'iron', 'cast', 'rough', 'stove', 'lamp post', 'anvil', 'machine', 'old'],
    thing: { color: '#3d3e40', metalness: 1, roughness: 0.62, parameters: {
      Iron: { about: 'the colour of what it is coated with', sets: 'Coat/color' },
      Rough: { about: 'how rough it was cast', sets: { at: 'Cast/height', low: 0, high: 0.0016 } },
      Wear: { about: 'how far its edges are bare', sets: { at: 'Coat/mask/1/amount', low: 0, high: 0.9 } },
      Rust: RUST, Dirt: DIRT, Dust: DUST,
    }, layers: [
      noise('Bare iron', { scale: 0.02, detail: 6, contrast: 0.4, color: '#8e8f90', color2: '#55575a', roughness: 0.38, roughness2: 0.56, metalness: 0.8 }),
      noise('Cast', { scale: 0.006, detail: 4, contrast: 0.1, height: 0.0007 }),
      noise('Lumps', { scale: 0.05, detail: 3, height: 0.0009 }),
      fill('Coat', { color: '#2b2c2e', roughness: 0.66, metalness: 0.35, height: 0.0001, mask: [{ by: 'wear', amount: 0.42, patchy: 0.8, size: 0.01, invert: true }] }),
      uneven('Uneven', { scale: 0.12, opacity: 0.4, roughness: 0.56, roughness2: 0.74, mask: by('Coat') }),
      ...rusted('Coat', { from: 0.62, runs: 0.35, dents: false }),
      grime(0.55), dust(0.3),
    ] },
  },
  'chipped enamel': {
    about: 'glassy enamel baked onto steel, as on an old sign, stove or mug: chips with a dark rim and rust in their middle',
    tags: ['enamel', 'glaze', 'white', 'sign', 'stove', 'mug', 'kitchen', 'chipped', 'old', 'metal'],
    thing: { color: '#e9e6dc', metalness: 0, roughness: 0.18, parameters: {
      Enamel: { about: 'the colour of the enamel', sets: 'Enamel/color' },
      Chips: { about: 'how much of it has come off', sets: { at: 'Enamel/mask/1/amount', low: 0, high: 0.85 } },
      Rust: RUST, Scratches: SCRATCHES, Dirt: DIRT,
    }, layers: [
      noise('Under', { scale: 0.01, detail: 5, contrast: 0.3, color: '#26262a', color2: '#141416', roughness: 0.6, roughness2: 0.75, metalness: 0.2 }),
      fill('Enamel', { color: '#e9e6dc', roughness: 0.16, metalness: 0, height: 0.0007, mask: [{ by: 'wear', amount: 0.3, patchy: 1, size: 0.014, open: 0.25, invert: true }] }),
      uneven('Yellowed', { scale: 0.3, opacity: 0.2, color: '#ffffff', color2: '#b8ac8a', blend: 'multiply', mask: by('Enamel') }),
      grained('Waves', { scale: 0.02, opacity: 1, only: ['roughness', 'height'], height: 0.00005, roughness: 0.12, roughness2: 0.24, mask: by('Enamel') }),
      fill('Dark rim', { color: '#3c3a3a', roughness: 0.4, opacity: 0.55, mask: by('Enamel', { grow: -0.0016, band: 0.0016, torn: 0.0012 }) }),
      ...rusted('Enamel', { from: 0.42, runs: 0.55, dents: false }),
      grime(0.45, { color: '#3a3226', color2: '#5b503d' }),
      ...scratched('#8f8b82', { amount: 0.3, width: 0.0004, roughness: 0.5, height: -0.00005 }),
    ] },
  },
  'worn brass': {
    about: 'brass that has gone brown, rubbed bright along its edges, with dirt in its hollows',
    tags: ['metal', 'brass', 'bronze', 'old', 'worn', 'handle', 'instrument', 'lamp'],
    thing: { color: '#a5844a', metalness: 1, roughness: 0.36, parameters: {
      Metal: { about: 'the colour of the metal', sets: 'Metal/color' },
      Tarnish: { about: 'how brown it has gone', sets: 'Tarnish/opacity' },
      Wear: { about: 'how far its edges are rubbed bright', sets: [{ at: 'Bright edges/mask/1/amount', low: 0, high: 0.95 }, { at: 'Rubbed edges/opacity', low: 0, high: 0.9 }] },
      Scratches: SCRATCHES, Dirt: DIRT,
    }, layers: [
      fill('Metal', { color: '#b08c4c', roughness: 0.32, metalness: 0.95 }),
      noise('Tarnish', { scale: 0.11, detail: 7, contrast: 0.3, color: '#6d5230', color2: '#3f3020', roughness: 0.58, roughness2: 0.46, metalness: 0.8, opacity: 0.75, mask: { by: 'noise', scale: 0.16, detail: 7, from: 0.22, to: 0.62 } }),
      noise('Spots', { scale: 0.012, detail: 5, contrast: 0.3, color: '#33281b', color2: '#57442a', roughness: 0.7, metalness: 0.5, opacity: 0.6, mask: { by: 'noise', scale: 0.03, detail: 6, from: 0.62, to: 0.7, seed: 5 } }),
      { kind: 'dents', name: 'Nicks', scale: 0.07, amount: 0.25, width: 0.005, height: -0.0006, deep: 0 },
      grime(0.8, { from: 0.12, color: '#1e170d', color2: '#3a2e1b' }),
      fill('Rubbed edges', { color: '#c9a45c', roughness: 0.24, metalness: 0.95, opacity: 0.6, mask: rubbed(0.1, 0.85, 0.6) }),
      fill('Bright edges', { color: '#efd596', roughness: 0.16, metalness: 1, opacity: 0.9, mask: [{ by: 'wear', amount: 0.55, size: 0.006, open: 0.15, patchy: 0.9 }] }),
      ...scratched('#e0c384', { amount: 0.6, width: 0.0005, roughness: 0.22, height: -0.00005 }),
    ] },
  },
  // ---- plastic and rubber
  'worn plastic': {
    about: 'moulded plastic with a fine grain: shiny where hands hold it, scuffed pale along its edges, scratched, with dirt in its seams',
    tags: ['plastic', 'grip', 'case', 'toy', 'radio', 'tool', 'worn', 'used'],
    thing: { color: '#2e3033', metalness: 0, roughness: 0.55, parameters: {
      Plastic: { about: 'the colour of the plastic', sets: 'Plastic/color' },
      Wear: { about: 'how far its edges are scuffed', sets: [{ at: 'Scuffs/mask/1/amount', low: 0, high: 0.9 }, { at: 'Whitened/opacity', low: 0, high: 0.8 }] },
      Scratches: SCRATCHES, Dirt: DIRT, Dust: DUST,
    }, layers: [
      fill('Plastic', { color: '#2e3033', roughness: 0.56, metalness: 0 }),
      grained('Grain', { scale: 0.0011, opacity: 0.1, height: 0.00005, roughness: 0.5, roughness2: 0.64 }),
      uneven('Faded', { scale: 0.3, opacity: 0.25 }),
      { kind: 'adjust', name: 'Handled', only: ['roughness'], darkest: 0.3, lightest: 0.42, opacity: 0.8, mask: { by: 'noise', scale: 0.18, detail: 6, from: 0.5, to: 0.72 } },
      { kind: 'dents', name: 'Nicks', scale: 0.06, amount: 0.25, width: 0.004, height: -0.0005, deep: 0 },
      grime(0.6, { from: 0.16, color: '#5d5544', color2: '#3b3528' }),
      { kind: 'adjust', name: 'Whitened', only: ['color'], lightness: 0.24, saturation: 0.7, opacity: 0.4, mask: rubbed(0.15, 0.9, 0.6) },
      // Plastic does not chip: what sticks out of it is rubbed pale, here more and there less, and never with a border.
      { kind: 'adjust', name: 'Scuffs', only: ['color'], lightness: 0.26, saturation: 0.6, mask: [
        { by: 'wear', amount: 0.36, size: 0.003, open: 0.2, patchy: 0.9 }, { by: 'noise', scale: 0.006, detail: 6, from: 0.44, to: 0.6, seed: 21 }, { by: 'noise', scale: 0.0016, detail: 3, from: 0.28, to: 0.6, seed: 22 },
      ] },
      fill('Dull scuffs', { roughness: 0.82, mask: by('Scuffs') }),
      ...scratched('#8b8d8f', { amount: 0.6, width: 0.0004, roughness: 0.6, height: -0.00005 }),
      dust(0.25),
    ] },
  },
  'old rubber': {
    about: 'matt black rubber, grey with dust and age, with fine cracks and scuffs: tyres, feet, hoses, seals',
    tags: ['rubber', 'tyre', 'tire', 'black', 'hose', 'seal', 'foot', 'grip', 'old'],
    thing: { color: '#1f2022', metalness: 0, roughness: 0.86, parameters: {
      Rubber: { about: 'the colour of the rubber', sets: 'Rubber/color' },
      Age: { about: 'how grey and cracked it has become', sets: ['Bloom/opacity', 'Cracks/opacity'] },
      Scuffs: { about: 'how far its edges are scuffed', sets: { at: 'Scuffs/mask/1/amount', low: 0, high: 0.9 } },
      Dirt: DIRT, Dust: DUST,
    }, layers: [
      fill('Rubber', { color: '#1f2022', roughness: 0.84, metalness: 0 }),
      grained('Grain', { scale: 0.002, opacity: 0.16, height: 0.00006, roughness: 0.78, roughness2: 0.92 }),
      noise('Bloom', { scale: 0.09, detail: 7, contrast: 0.3, color: '#5a5a58', color2: '#39393a', roughness: 0.95, opacity: 0.4, mask: { by: 'noise', scale: 0.14, detail: 7, from: 0.35, to: 0.75 } }),
      noise('Cracks', { style: 'cracks', scale: 0.018, detail: 4, width: 0.045, color: '#0b0b0c', height: -0.0004, opacity: 0.6, mask: { by: 'noise', scale: 0.1, detail: 4, from: 0.45, to: 0.65, seed: 3 } }),
      { kind: 'adjust', name: 'Scuffs', only: ['color'], lightness: 0.12, mask: [{ by: 'wear', amount: 0.42, size: 0.004, open: 0.25, patchy: 0.8 }] },
      grime(0.6, { color: '#6b604c', color2: '#484032' }),
      dust(0.45),
    ] },
  },
  // ---- wood
  'worn varnished wood': {
    about: 'wood under old varnish: the varnish is gone from the edges, where the wood is grey and dry, and is dark and glossy elsewhere',
    tags: ['wood', 'varnish', 'furniture', 'handle', 'stock', 'instrument', 'boat', 'old', 'worn'],
    thing: { color: '#7c5230', metalness: 0, roughness: 0.5, parameters: {
      Varnish: { about: 'the colour that the varnish gives the wood', sets: 'Varnish/color' },
      Wear: { about: 'how much of the varnish is gone', sets: { at: 'Varnished/mask/1/amount', low: 0, high: 0.9 } },
      Scratches: SCRATCHES, Dirt: DIRT, Dust: DUST,
    }, layers: [
      { kind: 'wood', name: 'Wood', color: '#a58d70', color2: '#5f4e3f', scale: 0.0065, grain: 0.8, rings: 0.6, knots: 0.15, roughness: 0.82, roughness2: 0.92 },
      { kind: 'group', name: 'Varnished', mask: [{ by: 'wear', amount: 0.42, size: 0.014, patchy: 0.8, open: 0.2, invert: true }], layers: [
        fill('Varnish', { color: '#b88a58', blend: 'multiply', roughness: 0.24, height: 0.00012 }),
        uneven('Darker', { scale: 0.2, opacity: 0.35, color2: '#6a6a64', roughness: 0.2, roughness2: 0.36 }),
      ] },
      fill('Lip', { color: '#3b2413', opacity: 0.45, mask: by('Varnished', { grow: -0.0025, band: 0.0025, torn: 0.002 }) }),
      { kind: 'dents', name: 'Nicks', scale: 0.09, amount: 0.3, width: 0.007, height: -0.0011, deep: 0 },
      grime(0.65, { color: '#1c130b', color2: '#33261a' }),
      ...scratched('#c9ab84', { amount: 0.5, roughness: 0.7 }),
      dust(0.25),
    ] },
  },
  'flaking painted wood': {
    about: 'paint on old boards that flakes off and lets the grey wood show, as on a door, a fence or a boat',
    tags: ['wood', 'paint', 'painted', 'flaking', 'peeling', 'old', 'door', 'fence', 'boat', 'furniture'],
    thing: { color: '#8a8072', metalness: 0, roughness: 0.8, parameters: {
      Paint: { about: 'the colour of the paint', sets: 'Paint/color' },
      Wear: { about: 'how much of the paint is gone', sets: { at: 'Paint/mask/1/amount', low: 0, high: 0.92 } },
      Dirt: DIRT, Dust: DUST,
    }, layers: [
      { kind: 'wood', name: 'Grey wood', color: '#9a8f80', color2: '#4f463c', scale: 0.006, grain: 1, rings: 0.6, knots: 0.25, roughness: 0.9, roughness2: 0.96, height: 0.0009 },
      fill('Paint', { color: '#5f7c7a', roughness: 0.6, metalness: 0, height: 0.0006, mask: [{ by: 'wear', amount: 0.5, size: 0.018, patchy: 0.9, open: 0.65, invert: true }] }),
      uneven('Faded', { scale: 0.3, mask: by('Paint') }),
      noise('Crazed', { style: 'cracks', scale: 0.022, stretch: [1, 2, 1], detail: 4, width: 0.035, color: '#2e2a25', height: -0.0004, opacity: 0.4, mask: [by('Paint'), { by: 'noise', scale: 0.14, detail: 5, from: 0.48, to: 0.62 }] }),
      { kind: 'adjust', name: 'Thin paint', only: ['color'], lightness: 0.28, saturation: 0.7, mask: [by('Paint', { grow: -0.003, band: 0.003, torn: 0.002 }), { by: 'noise', scale: 0.03, detail: 4, from: 0.4, to: 0.6 }] },
      grime(0.6, { color: '#241f18', color2: '#40392c' }),
      dust(0.3),
    ] },
  },
  // ---- hide and cloth
  'old leather': {
    about: 'thick leather that was carried for years: creased, pale and raw along its edges, dark where hands touch it, scratched',
    tags: ['leather', 'bag', 'satchel', 'belt', 'saddle', 'boot', 'strap', 'book', 'old', 'worn'],
    thing: { color: '#6b4226', metalness: 0, roughness: 0.55, parameters: {
      Leather: { about: 'the colour of the leather', sets: 'Leather/color' },
      Wear: { about: 'how far its edges are rubbed raw', sets: [{ at: 'Raw/mask/1/amount', low: 0, high: 0.9 }, { at: 'Rubbed/opacity', low: 0, high: 0.8 }] },
      Creases: { about: 'how creased it is', sets: 'Creases/opacity' },
      Scratches: SCRATCHES, Dirt: DIRT,
    }, layers: [
      fill('Leather', { color: '#553822', roughness: 0.6, metalness: 0 }),
      { kind: 'leather', name: 'Grain', scale: 0.0016, folds: 0.35, color: '#ffffff', color2: '#4d4d4d', blend: 'overlay', opacity: 0.26, roughness: 0.56, roughness2: 0.74, height: 0.00015 },
      uneven('Uneven', { scale: 0.16, opacity: 0.6, color: '#fbf4ea', color2: '#5d5048', roughness: 0.52, roughness2: 0.72 }),
      noise('Creases', { style: 'ridged', scale: 0.022, stretch: [3.2, 1, 1], detail: 5, warp: 1.6, color: '#1d1109', height: -0.0008, opacity: 0.55, mask: [{ by: 'noise', scale: 0.022, style: 'ridged', stretch: [3.2, 1, 1], detail: 5, from: 0.6, to: 0.85 }, { by: 'noise', scale: 0.12, detail: 4, from: 0.4, to: 0.66, seed: 4 }] }),
      grime(0.7, { color: '#170d07', color2: '#2f2015' }),
      { kind: 'adjust', name: 'Rubbed', only: ['color'], lightness: 0.16, saturation: 0.9, opacity: 0.5, mask: rubbed(0.05, 0.8, 0.7) },
      noise('Raw', { scale: 0.004, detail: 4, contrast: 0.2, color: '#94704c', color2: '#6f5036', roughness: 0.92, roughness2: 0.8, height: -0.0001, opacity: 0.85, mask: [{ by: 'wear', amount: 0.5, size: 0.006, open: 0.2, patchy: 0.8 }] }),
      ...scratched('#b0845a', { amount: 0.7, width: 0.0006, roughness: 0.75 }),
    ] },
  },
  'worn canvas': {
    about: 'coarse cloth of bags, tents and covers: faded, stained, pale where it was folded and rubbed',
    tags: ['canvas', 'cloth', 'fabric', 'tent', 'bag', 'cover', 'military', 'strap', 'worn'],
    thing: { color: '#7d7358', metalness: 0, roughness: 0.95, parameters: {
      Cloth: { about: 'the colour of the cloth', sets: 'Cloth/color' },
      Wear: { about: 'how pale its edges are rubbed', sets: [{ at: 'Rubbed/mask/1/amount', low: 0, high: 0.95 }] },
      Stains: { about: 'how stained it is', sets: 'Stains/opacity' },
      Dirt: DIRT, Dust: DUST,
    }, layers: [
      fill('Cloth', { color: '#766c50', roughness: 0.94, metalness: 0 }),
      { kind: 'weave', name: 'Weave', scale: 0.0018, loose: 0.5, color: '#ffffff', color2: '#4a4a4a', blend: 'overlay', opacity: 0.4, height: 0.0003 },
      uneven('Faded', { scale: 0.25, opacity: 0.5 }),
      noise('Stains', { scale: 0.13, detail: 7, contrast: 0.5, color: '#3a3020', color2: '#5c5038', opacity: 0.45, blend: 'multiply', mask: { by: 'noise', scale: 0.2, detail: 7, from: 0.52, to: 0.68, seed: 6 } }),
      grime(0.6),
      { kind: 'adjust', name: 'Rubbed', only: ['color'], lightness: 0.3, saturation: 0.7, opacity: 0.8, mask: [{ by: 'wear', amount: 0.5, size: 0.006, open: 0.25, patchy: 0.6 }] },
      dust(0.3),
    ] },
  },
  // ---- glass
  'dusty glass': {
    about: 'a pane, lens or bottle that nobody has wiped: dust in the corners, smears and fine scratches, clear in the middle',
    tags: ['glass', 'window', 'lens', 'bottle', 'dirty', 'dust'],
    thing: { color: '#dfe8e6', metalness: 0, roughness: 0.06, opacity: 0.28, parameters: {
      Glass: { about: 'the colour of the glass', sets: 'Glass/color' },
      Dust: { about: 'how dusty it is', sets: [{ at: 'Dust/opacity', low: 0, high: 0.95 }, { at: 'Film/opacity', low: 0, high: 0.6 }] },
      Scratches: SCRATCHES,
    }, layers: [
      fill('Glass', { color: '#cfdcd8', roughness: 0.05, metalness: 0 }),
      noise('Film', { scale: 0.12, detail: 7, contrast: 0.3, color: '#b9b5a6', color2: '#8f8b7c', roughness: 0.6, opacity: 0.25, alpha: 0.7, mask: { by: 'noise', scale: 0.16, stretch: [1, 2.2, 1], detail: 7, from: 0.35, to: 0.8 } }),
      noise('Dust', { scale: 0.02, detail: 6, contrast: 0.3, color: '#b3ab96', color2: '#8d8570', roughness: 0.95, alpha: 1, opacity: 0.6, mask: [{ by: 'hollows', width: 0.05, from: 0.1, to: 0.7, ragged: 0.6 }, { by: 'facing', way: 'up', within: 70, from: 0.3, to: 0.9, ragged: 0.5, how: 'plus' }] }),
      ...scratched('#f4f7f6', { amount: 0.5, width: 0.0005, roughness: 0.5, height: 0, alpha: 0.8 }),
    ] },
  },
} // prettier-ignore
