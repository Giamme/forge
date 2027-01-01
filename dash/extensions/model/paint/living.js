// living.js: materials of living things: skin with the blood under it, eyes, teeth and gums. The skin knows a person's places by the
// marks that the shape person gives its body (geo/person/places.js): ears, nose, lids and lips are redder, the forehead shines. On a
// body that has no such marks it is the same skin without them.

const fill = (name, more) => ({ kind: 'fill', name, height: 0, ...more })
const noise = (name, more) => ({ kind: 'noise', name, height: 0, ...more })
const mark = (name) => ({ by: 'mark', name })
// patchy has something be there more in some spots than in others, and nowhere with a border.
const patchy = (scale, from = 0.2, to = 0.75, seed = 3) => ({ by: 'noise', scale, detail: 5, from, to, seed })

// skin is the skin of something: of which colour, with which blood, how old and how coarse.
const skin = ({ about, tags, color, light, dark, blood, lips, spots, coarse = 0.5, spotted = 0.35, ruddy = 0.5, shine = 0.5 }) => ({
  about, tags: ['skin', 'living', 'face', ...tags],
  thing: { color, metalness: 0, roughness: 0.5, size: 2048, scattering: 0.7, scatterColor: blood, sheen: 0.12, sheenColor: light, parameters: {
    Skin: { about: 'the colour of the skin', sets: 'Skin/color' },
    Blood: { about: 'the colour of what shines through where it is thin', sets: ['Ears/color', 'Nose/color', 'Lids/color', 'Lid rims/color', 'Cheeks/color', 'Flush/color'] },
    Ruddy: { about: 'how much of that shows', sets: [{ at: 'Ears/opacity', low: 0, high: 0.95 }, { at: 'Nose/opacity', low: 0, high: 0.8 }, { at: 'Lids/opacity', low: 0, high: 0.75 }, { at: 'Cheeks/opacity', low: 0, high: 0.6 }, { at: 'Flush/opacity', low: 0, high: 0.4 }] },
    Lips: { about: 'the colour of the lips', sets: 'Lips/color' },
    Spots: { about: 'how many spots and freckles it has', sets: [{ at: 'Spots/amount', low: 0, high: 0.7 }, { at: 'Freckles/amount', low: 0, high: 0.6 }] },
    Coarse: { about: 'how coarse its grain is, from a child to a toad', sets: [{ at: 'Grain/height', low: 0.00001, high: 0.0003 }, { at: 'Pores/height', low: -0.00002, high: -0.00016 }] },
    Shine: { about: 'how greasy it is', sets: [{ at: 'Grease/opacity', low: 0, high: 1 }] },
  }, layers: [
    fill('Skin', { color, roughness: 0.52, metalness: 0 }),
    noise('Uneven', { scale: 0.06, detail: 5, contrast: 0.2, color: light, color2: dark, opacity: 0.5 }),
    noise('Mottled', { scale: 0.014, detail: 5, contrast: 0.35, color: light, color2: dark, opacity: 0.3, seed: 5 }),
    noise('Flush', { scale: 0.02, detail: 5, color: blood, color2: blood, opacity: 0.4 * ruddy, mask: patchy(0.03, 0.45, 0.85, 11) }),
    fill('Cheeks', { color: blood, opacity: 0.6 * ruddy, mask: [mark('cheeks'), patchy(0.02, 0.1, 0.8, 7)] }),
    fill('Nose', { color: blood, opacity: 0.8 * ruddy, mask: [mark('nose'), patchy(0.012, 0, 0.7, 8)] }),
    fill('Ears', { color: blood, opacity: 0.95 * ruddy, mask: [mark('ears'), patchy(0.03, 0, 0.6, 9)] }),
    fill('Lids', { color: blood, opacity: 0.75 * ruddy, mask: [mark('lids'), patchy(0.01, 0, 0.6, 10)] }),
    fill('Lid rims', { color: blood, opacity: 0.7, roughness: 0.14, mask: mark('lid rims') }),
    fill('Lips', { color: lips, opacity: 0.8, roughness: 0.38, mask: mark('lips') }),
    { kind: 'noise', name: 'Veins', style: 'ridged', scale: 0.035, detail: 3, warp: 1.5, height: 0, color: dark, opacity: 0.22, mask: [{ by: 'noise', style: 'ridged', scale: 0.035, detail: 3, from: 0.78, to: 0.95 }, patchy(0.05, 0.45, 0.7, 21)] },
    fill('Folds', { color: blood, blend: 'multiply', opacity: 0.55, mask: { by: 'hollows', width: 0.008, from: 0.12, to: 0.75, ragged: 0.15 } }),
    fill('Raised', { color: light, opacity: 0.28, mask: { by: 'edges', width: 0.006, from: 0.1, to: 0.9, ragged: 0.3 } }),
    { kind: 'speckle', name: 'Spots', scale: 0.016, amount: spotted * 0.7, width: 0.22, vary: 0.9, angular: 0.3, warp: 0.6, color: spots, opacity: 0.5, height: 0 },
    { kind: 'speckle', name: 'Freckles', scale: 0.005, amount: spotted * 0.6, width: 0.2, vary: 0.8, color: spots, opacity: 0.35, height: 0, seed: 6 },
    { kind: 'leather', name: 'Grain', scale: 0.0011 + 0.0008 * coarse, folds: 0.5, color: '#ffffff', color2: '#65544d', blend: 'soft', opacity: 0.12 + 0.1 * coarse, roughness: 0.46, roughness2: 0.62, height: 0.00001 + 0.00029 * coarse },
    noise('Pores', { style: 'cells', scale: 0.0011, detail: 1, color: '#ffffff', color2: '#8a7a74', blend: 'soft', opacity: 0.14, height: -0.00002 - 0.00014 * coarse }),
    fill('Grease', { only: ['roughness'], roughness: 0.3, opacity: shine, mask: [...['nose', 'forehead', 'lips', 'lids', 'chin', 'scalp'].map((name, i) => ({ ...mark(name), ...(i ? { how: 'plus' } : {}) })), patchy(0.03, 0.1, 0.7, 14)] }),
  ] },
})

export const LIVING = {
  'human skin': skin({ about: 'the skin of a human being, with red under it where it is thin, spots, pores and a little grease', tags: ['human', 'person'], color: '#d9a184', light: '#e8b79c', dark: '#b9795c', blood: '#b2492f', lips: '#a9564b', spots: '#8a5136', coarse: 0.35 }),
  'dark skin': skin({ about: 'dark human skin', tags: ['human', 'person', 'brown'], color: '#6b4230', light: '#87573f', dark: '#472819', blood: '#6e2417', lips: '#6d3a33', spots: '#2f1a11', coarse: 0.35, ruddy: 0.4, shine: 0.7 }),
  'old skin': skin({ about: 'the skin of somebody very old: thin, pale, spotted and coarse', tags: ['human', 'person', 'old', 'aged'], color: '#d3a78d', light: '#e6c3ab', dark: '#ae7c63', blood: '#a8452f', lips: '#a46358', spots: '#7c4a30', coarse: 0.6, spotted: 0.8, ruddy: 0.6, shine: 0.4 }),
  'green skin': skin({ about: 'the skin of a creature that is green on the outside and red within', tags: ['creature', 'monster', 'orc', 'troll', 'fantasy'], color: '#6f7f35', light: '#93a04c', dark: '#4a5722', blood: '#a3452c', lips: '#7d4a32', spots: '#3f3a1a', coarse: 0.75, spotted: 0.7, ruddy: 0.65, shine: 0.6 }),
  'grey skin': skin({ about: 'the cold skin of an undead, a gargoyle or something from the sea', tags: ['creature', 'monster', 'zombie', 'undead', 'alien'], color: '#8b9290', light: '#abb2ae', dark: '#5f6668', blood: '#6d3b4d', lips: '#6b4f59', spots: '#3f4648', coarse: 0.6, spotted: 0.5, ruddy: 0.45, shine: 0.6 }),
  'teeth': { about: 'teeth: ivory, yellow at the gums, with stains', tags: ['tooth', 'fang', 'tusk', 'claw', 'ivory', 'bone'],
    thing: { color: '#e5d6b8', roughness: 0.2, scattering: 0.4, scatterColor: '#c98a4a', parameters: {
      Teeth: { about: 'their colour', sets: 'Teeth/color' }, Stains: { about: 'how stained they are', sets: [{ at: 'Stains/opacity', low: 0, high: 0.9 }, { at: 'Yellow/opacity', low: 0, high: 0.8 }] },
    }, layers: [
      fill('Teeth', { color: '#e5d6b8', roughness: 0.2 }),
      noise('Yellow', { scale: 0.008, detail: 4, color: '#c9a45e', color2: '#b98a45', opacity: 0.4, mask: [{ by: 'hollows', width: 0.004, from: 0, to: 0.7 }] }),
      noise('Stains', { scale: 0.003, detail: 5, stretch: [1, 3, 1], color: '#7a5226', color2: '#a67c45', roughness: 0.4, opacity: 0.3, mask: patchy(0.004, 0.45, 0.75) }),
    ] } },
  'gums': { about: 'wet gums, a tongue, the inside of a mouth', tags: ['mouth', 'tongue', 'flesh', 'wet'],
    thing: { color: '#a3504c', roughness: 0.22, scattering: 0.8, scatterColor: '#b02a1e', parameters: { Flesh: { about: 'its colour', sets: 'Flesh/color' } }, layers: [
      fill('Flesh', { color: '#a3504c', roughness: 0.24 }),
      noise('Mottled', { scale: 0.006, detail: 5, contrast: 0.3, color: '#c27a72', color2: '#7a302e', opacity: 0.5, roughness: 0.16, roughness2: 0.34 }),
      noise('Bumps', { style: 'cells', scale: 0.0009, detail: 1, color: '#d09088', color2: '#8a3a36', opacity: 0.25, height: 0.00008 }),
    ] } },
} // prettier-ignore
