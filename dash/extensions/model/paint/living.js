// living.js: materials of living things: skin with the blood under it, eyes, teeth and gums. The skin knows a person's places by the
// marks that the shape person gives its body (geo/person/places.js): ears, nose, lids and lips are redder, the forehead shines. On a
// body that has no such marks it is the same skin without them.

const fill = (name, more) => ({ kind: 'fill', name, height: 0, ...more })
const noise = (name, more) => ({ kind: 'noise', name, height: 0, ...more })
const mark = (name) => ({ by: 'mark', name })
// patchy has something be there more in some spots than in others, and nowhere with a border.
const patchy = (scale, from = 0.2, to = 0.75, seed = 3) => ({ by: 'noise', scale, detail: 5, from, to, seed })

// skin is the skin of something: of which colour, with which blood, how old and how coarse. What folds and moles the body of a person has are
// marks on it: a fold is darker and redder within, a mole has a colour of its own. What is lighter or darker than the rest is so by how it
// lies over the colour of the skin, so that another colour takes all of it along. round is the colour about the eyes, and deep that of shade. Nobody's
// skin has one hue: warm and cool are what it leans to here and there.
const skin = ({ about, tags, color, light, dark, blood, lips, spots, moles = spots, round = blood, deep = '#4e3c36', lipped = 0.85, warm = '#d8a04c', cool = '#7c6a86', coarse = 0.5, spotted = 0.35, ruddy = 0.5, shine = 0.5 }) => ({
  about, tags: ['skin', 'living', 'face', ...tags],
  thing: { color, metalness: 0, roughness: 0.55, specularIntensity: 0.45, size: 2048, scattering: 0.7, scatterColor: blood, sheen: 0.05, sheenColor: light, parameters: {
    Skin: { about: 'the colour of the skin in bright light: a dark one looks like rubber, as it shines more than it is lit', sets: ['Skin/color', 'color', 'sheenColor'] },
    Blood: { about: 'the colour of what shines through where it is thin', sets: ['Ears/color', 'Nose/color', 'Lid rims/color', 'Cheeks/color', 'Flush/color'] },
    'Round the eyes': { about: 'the colour of the lids and bags', sets: 'Lids/color' },
    Ruddy: { about: 'how much of that shows', sets: [{ at: 'Ears/opacity', low: 0, high: 1 }, { at: 'Nose/opacity', low: 0, high: 0.8 }, { at: 'Lids/opacity', low: 0.2, high: 0.8 }, { at: 'Cheeks/opacity', low: 0, high: 0.42 }, { at: 'Flush/opacity', low: 0, high: 0.2 }] },
    Lips: { about: 'the colour of the lips', sets: 'Lips/color' },
    Spots: { about: 'how many spots and freckles it has', sets: [{ at: 'Spots/amount', low: 0, high: 0.6 }, { at: 'Freckles/amount', low: 0, high: 0.6 }] },
    Moles: { about: 'the colour of its moles', sets: 'Moles/color' },
    Coarse: { about: 'how coarse its grain is, from a child to a toad', sets: [{ at: 'Grain/height', low: 0.00002, high: 0.00056 }, { at: 'Rough grain/height', low: 0, high: 0.00056 }, { at: 'Rough grain/opacity', low: 0, high: 0.4 }, { at: 'Bumps/height', low: 0, high: 0.0007 }, { at: 'Creases/height', low: 0, high: 0.0008 }, { at: 'Fine lines/height', low: 0, high: -0.0007 }, { at: 'Pores/height', low: -0.00003, high: -0.00025 }] },
    Shine: { about: 'how greasy it is', sets: [{ at: 'Grease/opacity', low: 0, high: 1 }] },
  }, layers: [
    fill('Skin', { color, roughness: 0.5, metalness: 0 }),
    noise('Undertone', { scale: 0.055, detail: 4, contrast: 0.45, color: warm, color2: cool, blend: 'soft', opacity: 0.3, seed: 51 }),
    noise('Uneven', { scale: 0.08, detail: 5, contrast: 0.1, color: '#d8d8d8', color2: deep, blend: 'soft', opacity: 0.34 }),
    noise('Mottled', { scale: 0.012, detail: 6, contrast: 0.2, color: '#e4e4e4', color2: deep, blend: 'soft', opacity: 0.3, seed: 5 }),
    noise('Flush', { scale: 0.02, detail: 5, color: blood, color2: blood, opacity: 0.2 * ruddy, mask: patchy(0.045, 0.45, 0.95, 11) }),
    fill('Cheeks', { color: blood, opacity: 0.42 * ruddy, mask: [mark('cheeks'), patchy(0.014, 0, 0.8, 7)] }),
    fill('Nose', { color: blood, opacity: 0.8 * ruddy, mask: [mark('nose'), patchy(0.009, 0, 0.7, 8)] }),
    fill('Ears', { color: blood, opacity: ruddy, mask: [mark('ears'), patchy(0.05, 0, 0.6, 9)] }),
    fill('Lids', { color: round, opacity: 0.2 + 0.6 * ruddy, mask: [mark('lids'), patchy(0.008, 0, 0.35, 10)] }),
    fill('Lid rims', { color: blood, opacity: 0.7, roughness: 0.14, mask: mark('lid rims') }),
    noise('Mouth', { scale: 0.006, detail: 4, color: '#7e2b28', color2: '#3c1011', roughness: 0.42, roughness2: 0.6, opacity: 0.95, mask: mark('mouth') }),
    fill('Lips', { color: lips, opacity: lipped, roughness: 0.38, height: 0.0005, mask: [mark('lips'), patchy(0.012, 0, 0.45, 12)] }),
    noise('Lip lines', { style: 'ridged', scale: 0.0028, detail: 3, stretch: [1, 5, 1], color: dark, color2: dark, opacity: 0.4, height: -0.00028, seed: 23, mask: [mark('lips'), { by: 'noise', style: 'ridged', scale: 0.0028, detail: 3, stretch: [1, 5, 1], from: 0.6, to: 0.95, seed: 23 }] }),
    { kind: 'noise', name: 'Veins', style: 'ridged', scale: 0.035, detail: 3, warp: 1.5, height: 0, color: dark, blend: 'multiply', opacity: 0.25, mask: [{ by: 'noise', style: 'ridged', scale: 0.035, detail: 3, from: 0.78, to: 0.95 }, patchy(0.05, 0.45, 0.7, 21)] },
    fill('Hollows', { color: dark, blend: 'multiply', opacity: 0.4, mask: { by: 'hollows', width: 0.012, from: 0.1, to: 0.8, ragged: 0.15 } }),
    fill('Folds', { color: blood, blend: 'multiply', opacity: 0.55, mask: { by: 'hollows', width: 0.004, from: 0.15, to: 0.8, ragged: 0.2 } }),
    fill('Fold lines', { color: dark, blend: 'multiply', opacity: 0.45, roughness: 0.62, mask: { ...mark('folds'), from: 0.2, to: 1 } }),
    fill('Raised', { color: '#ffffff', blend: 'soft', opacity: 0.16, mask: { by: 'edges', width: 0.005, from: 0.1, to: 0.9, ragged: 0.35 } }),
    { kind: 'speckle', name: 'Spots', scale: 0.014, amount: spotted * 0.6, width: 0.17, vary: 0.95, angular: 0.2, warp: 0.5, color: spots, opacity: 0.42, height: 0 },
    { kind: 'speckle', name: 'Freckles', scale: 0.005, amount: spotted * 0.6, width: 0.2, vary: 0.8, color: spots, opacity: 0.35, height: 0, seed: 6 },
    // The skin is not smooth between its folds: low bumps that run into one another, and lines along them that go out softly.
    noise('Bumps', { scale: 0.0046, detail: 4, only: ['height'], height: 0.0005 * coarse, seed: 31, mask: patchy(0.045, 0, 0.7, 34) }),
    { kind: 'leather', name: 'Creases', scale: 0.0058, warp: 0.7, folds: 0.8, color: '#ffffff', color2: dark, blend: 'soft', opacity: 0.16 * coarse, height: 0.0006 * coarse, seed: 33, mask: patchy(0.03, 0.38, 0.85, 32) },
    { kind: 'noise', name: 'Fine lines', style: 'ridged', scale: 0.0046, detail: 3, stretch: [7, 1, 2], color: dark, color2: dark, blend: 'multiply', opacity: 0.4 * coarse, height: -0.0007 * coarse, seed: 41, mask: [{ by: 'noise', style: 'ridged', scale: 0.0046, detail: 3, stretch: [7, 1, 2], from: 0.42, to: 1, seed: 41 }, patchy(0.034, 0.4, 0.68, 42)] },
    { kind: 'leather', name: 'Grain', scale: 0.0008 + 0.0002 * coarse, folds: 0.55, color: '#ffffff', color2: '#4b3c36', blend: 'soft', opacity: 0.1 + 0.08 * coarse, roughness: 0.38, roughness2: 0.7, height: 0.00002 + 0.00054 * coarse },
    { kind: 'leather', name: 'Rough grain', scale: 0.0016 + 0.0006 * coarse, folds: 0.75, color: '#ffffff', color2: '#4b3c36', blend: 'soft', opacity: 0.24 * coarse, height: 0.0004 * coarse, seed: 4, mask: patchy(0.022, 0.5, 0.82, 17) },
    { kind: 'speckle', name: 'Pores', scale: 0.0017, amount: 0.9, width: 0.15, vary: 0.75, color: dark, blend: 'multiply', roughness: 0.66, opacity: 0.6, height: -0.00003 - 0.00028 * coarse, seed: 27, mask: [...['nose', 'cheeks', 'forehead', 'chin'].map((name, i) => ({ ...mark(name), ...(i ? { how: 'plus' } : {}) })), patchy(0.02, 0, 0.6, 28)] },
    fill('Moles', { color: moles, opacity: 0.8, roughness: 0.42, mask: mark('moles') }),
    fill('Dry', { only: ['roughness'], roughness: 0.68, opacity: 0.6, mask: patchy(0.024, 0.55, 0.8, 43) }),
    fill('Grease', { only: ['roughness'], roughness: 0.34, opacity: shine, mask: [...['nose', 'forehead', 'lids', 'chin', 'scalp', 'cheeks'].map((name, i) => ({ ...mark(name), ...(i ? { how: 'plus' } : {}) })), patchy(0.02, 0.05, 0.6, 14)] }),
    // Where the lips turn in to the mouth they are wet, and as red as that.
    fill('Wet lips', { color: '#6a2420', opacity: 0.75, roughness: 0.15, mask: [{ ...mark('lips'), from: 0.05, to: 0.6 }, { ...mark('mouth'), from: 0.02, to: 0.45 }] }),
  ] },
})

export const LIVING = {
  'human skin': skin({ about: 'the skin of a human being, with red under it where it is thin, spots, pores and a little grease', tags: ['human', 'person'], color: '#d9a184', light: '#e8b79c', dark: '#b9795c', blood: '#b2492f', lips: '#a9564b', spots: '#8a5136', coarse: 0.35 }),
  'dark skin': skin({ about: 'dark human skin', tags: ['human', 'person', 'brown'], color: '#6b4230', light: '#87573f', dark: '#472819', blood: '#6e2417', lips: '#6d3a33', spots: '#2f1a11', coarse: 0.35, ruddy: 0.4, shine: 0.7 }),
  'old skin': skin({ about: 'the skin of somebody very old: thin, pale, spotted and coarse', tags: ['human', 'person', 'old', 'aged'], color: '#d3a78d', light: '#e6c3ab', dark: '#ae7c63', blood: '#a8452f', lips: '#a46358', spots: '#7c4a30', coarse: 0.6, spotted: 0.8, ruddy: 0.6, shine: 0.4 }),
  'green skin': skin({ about: 'the skin of a creature that is green on the outside and red within', tags: ['creature', 'monster', 'orc', 'troll', 'fantasy'], color: '#8a9152', light: '#a9ae74', dark: '#5a6132', warm: '#c9a03c', cool: '#4f7c5e', blood: '#b0503c', lips: '#744a36', lipped: 0.6, spots: '#3d351c', moles: '#7c5539', round: '#5a2f2b', deep: '#3d4030', coarse: 0.75, spotted: 0.6, ruddy: 0.6, shine: 0.7 }),
  'grey skin': skin({ about: 'the cold skin of an undead, a gargoyle or something from the sea', tags: ['creature', 'monster', 'zombie', 'undead', 'alien'], color: '#8b9290', light: '#abb2ae', dark: '#5f6668', blood: '#6d3b4d', lips: '#6b4f59', spots: '#3f4648', round: '#4f3a48', deep: '#3a4046', coarse: 0.6, spotted: 0.5, ruddy: 0.45, shine: 0.65 }),
  'teeth': { about: 'teeth: ivory, yellow at the gums, with stains', tags: ['tooth', 'fang', 'tusk', 'claw', 'ivory', 'bone'],
    thing: { color: '#e5d6b8', roughness: 0.2, scattering: 0.4, scatterColor: '#c98a4a', parameters: {
      Teeth: { about: 'their colour', sets: 'Teeth/color' }, Stains: { about: 'how stained they are', sets: [{ at: 'Stains/opacity', low: 0, high: 0.9 }, { at: 'Yellow/opacity', low: 0, high: 0.8 }] },
    }, layers: [
      fill('Teeth', { color: '#e5d6b8', roughness: 0.2 }),
      noise('Yellow', { scale: 0.008, detail: 4, color: '#c39a52', color2: '#a8793c', opacity: 0.6, mask: [{ ...mark('roots'), ragged: 0.25 }, { by: 'hollows', width: 0.004, from: 0, to: 0.6, ragged: 0.3, how: 'plus' }] }),
      // Fine ridges from the gum to the tip, and what has settled where a tooth comes out of it.
      noise('Ridges', { scale: 0.0008, stretch: [1, 9, 1], detail: 3, contrast: 0.35, color: '#ffffff', color2: '#6b4f2c', blend: 'soft', opacity: 0.55, roughness: 0.16, roughness2: 0.46, height: 0.00018, seed: 5 }),
      noise('Tartar', { scale: 0.0016, detail: 5, color: '#6f4a22', color2: '#8d6a38', roughness: 0.7, opacity: 0.7, height: 0.0001, mask: [{ ...mark('roots'), from: 0.35, to: 0.95, ragged: 0.5 }, patchy(0.0024, 0.3, 0.6, 9)] }),
      noise('Stains', { scale: 0.003, detail: 5, stretch: [1, 3, 1], color: '#7a5226', color2: '#a67c45', roughness: 0.4, opacity: 0.3, mask: patchy(0.004, 0.45, 0.75) }),
    ] } },
  'gums': { about: 'wet gums, a tongue, the inside of a mouth', tags: ['mouth', 'tongue', 'flesh', 'wet'],
    thing: { color: '#96504b', roughness: 0.34, scattering: 0.8, scatterColor: '#a02a1e', parameters: { Flesh: { about: 'its colour', sets: 'Flesh/color' } }, layers: [
      fill('Flesh', { color: '#96504b', roughness: 0.46 }),
      noise('Blood', { scale: 0.009, detail: 5, contrast: 0.3, color: '#7c2624', color2: '#b9736a', opacity: 0.5, mask: patchy(0.007, 0.3, 0.75, 6) }),
      noise('Vessels', { style: 'ridged', scale: 0.006, detail: 3, warp: 1.4, color: '#5d1618', color2: '#5d1618', opacity: 0.35, mask: { by: 'noise', style: 'ridged', scale: 0.006, detail: 3, from: 0.76, to: 0.95 } }),
      fill('Deep', { color: '#4a1413', blend: 'multiply', opacity: 0.6, mask: { by: 'hollows', width: 0.004, from: 0.1, to: 0.8 } }),
      fill('Edge', { color: '#5a1716', opacity: 0.75, roughness: 0.4, mask: { ...mark('roots'), from: 0.15, to: 0.9, ragged: 0.4 } }),
      noise('Mottled', { scale: 0.006, detail: 5, contrast: 0.3, color: '#ffffff', color2: '#3c2220', blend: 'soft', opacity: 0.45, roughness: 0.34, roughness2: 0.56 }),
      noise('Bumps', { style: 'cells', scale: 0.0011, detail: 1, color: '#d09088', color2: '#5a2a26', opacity: 0.18, height: 0.00022 }),
    ] } },
} // prettier-ignore
