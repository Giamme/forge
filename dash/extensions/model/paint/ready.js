// ready.js: materials with a texture, ready to be used and to begin from. Each has a name of its own, so that a model that
// says oak or stone looks as it always did. All their lengths are those of the real thing: `scale` on a material makes
// them larger or smaller at once.
import { MATERIALS } from './smarts.js'
import { WORN } from './worn.js'

const looks = {
  // ---- wood
  'oak wood': { color: '#b98a57', roughness: 0.6, layers: [
    { kind: 'wood', color: '#bf935f', color2: '#8a5f38', scale: 0.0055, grain: 0.75, rings: 0.55, knots: 0.1 },
    { kind: 'noise', scale: 0.25, stretch: [3, 1, 1], color: '#8d6237', opacity: 0.25, height: 0, mask: { by: 'noise', scale: 0.3 } },
  ] },
  'walnut wood': { color: '#6b4630', roughness: 0.5, layers: [
    { kind: 'wood', color: '#7a5238', color2: '#3d2518', scale: 0.0065, grain: 0.7, rings: 0.7, knots: 0.12 },
    { kind: 'noise', scale: 0.18, stretch: [4, 1, 1], color: '#2f1c12', opacity: 0.35, height: 0 },
  ] },
  'pine wood': { color: '#d8b27c', roughness: 0.66, layers: [{ kind: 'wood', color: '#e0bd88', color2: '#b98146', scale: 0.0085, rings: 0.75, grain: 0.45, knots: 0.45 }] },
  'floor boards': { color: '#a87b4b', roughness: 0.4, clearcoat: 0.25, layers: [{ kind: 'planks', color: '#b98d5c', color2: '#7e5533', scale: 0.12, length: 1.4, gap: 0.0015, vary: 0.25, knots: 0.1, roughness: 0.42, roughness2: 0.6 }] },
  'old planks': { color: '#7f7466', roughness: 0.92, layers: [
    { kind: 'planks', color: '#94887a', color2: '#4d4238', scale: 0.16, length: 2.2, gap: 0.007, vary: 0.6, grain: 1, knots: 0.5, roughness: 0.94, roughness2: 0.98 },
    { kind: 'noise', style: 'ridged', scale: 0.012, stretch: [14, 1, 1], color: '#3a3129', opacity: 0.55, height: -0.0012 },
    { kind: 'fill', color: '#5a5a3c', opacity: 0.45, roughness: 1, mask: [{ by: 'relief', invert: true, from: 0.2, to: 0.7 }, { by: 'noise', scale: 0.4, from: 0.45, to: 0.7 }] },
  ] },
  'tree bark': { color: '#5a4433', roughness: 0.96, layers: [
    { kind: 'noise', style: 'ridged', scale: 0.045, stretch: [1, 4.5, 1], detail: 5, color: '#77604b', color2: '#2c2119', height: 0.012, roughness: 0.96 },
    { kind: 'noise', style: 'cracks', scale: 0.07, stretch: [1, 2.6, 1], color: '#1d1510', opacity: 0.8, height: -0.006 },
    { kind: 'noise', scale: 0.02, color: '#8a745d', opacity: 0.35, height: 0.0015 },
    { kind: 'noise', scale: 0.06, color: '#66743d', opacity: 0.6, roughness: 1, height: 0.001, mask: [{ by: 'facing', way: 'back', within: 110 }, { by: 'noise', scale: 0.12, from: 0.5, to: 0.62 }] },
  ] },
  // ---- stone
  'rough stone': { color: '#8d8c88', roughness: 0.93, layers: [
    { kind: 'noise', scale: 0.25, detail: 7, color: '#9d9a93', color2: '#6e6c68', height: 0.02, roughness: 0.93 },
    { kind: 'noise', style: 'cracks', scale: 0.4, width: 0.035, detail: 6, color: '#4d4b47', opacity: 0.7, height: -0.006, warp: 0.5, mask: { by: 'noise', scale: 0.4, from: 0.42, to: 0.6 } },
    { kind: 'speckle', scale: 0.008, color: '#55534f', opacity: 0.5 },
    { kind: 'fill', color: '#b5b2aa', opacity: 0.5, mask: { by: 'edges' } },
    { kind: 'fill', color: '#5a5852', opacity: 0.45, mask: { by: 'hollows' } },
  ] },
  'mossy stone': { color: '#83837c', roughness: 0.94, layers: [
    { kind: 'noise', scale: 0.25, detail: 7, color: '#95938b', color2: '#65635e', height: 0.02, roughness: 0.94 },
    { kind: 'noise', style: 'cracks', scale: 0.35, width: 0.035, detail: 6, color: '#45443f', opacity: 0.7, height: -0.006, warp: 0.5, mask: { by: 'noise', scale: 0.4, from: 0.42, to: 0.6 } },
    { kind: 'fill', color: '#46443c', opacity: 0.6, mask: { by: 'hollows' } },
    { kind: 'noise', scale: 0.012, detail: 3, color: '#7d9340', color2: '#3f5423', roughness: 1, height: 0.006, mask: [{ by: 'facing', way: 'up', within: 100, ragged: 0.9 }, { by: 'hollows', how: 'plus' }, { by: 'noise', scale: 0.16, from: 0.38, to: 0.5 }] },
  ] },
  granite: { color: '#a8a29a', roughness: 0.3, layers: [
    { kind: 'noise', scale: 0.03, detail: 5, color: '#b9b1a7', color2: '#8f8880', height: 0, roughness: 0.28 },
    { kind: 'speckle', scale: 0.007, amount: 0.55, width: 0.8, angular: 1, color: '#2f2d2c', roughness: 0.18 },
    { kind: 'speckle', scale: 0.009, amount: 0.5, width: 0.85, angular: 1, color: '#e4ddd2', seed: 7 },
    { kind: 'speckle', scale: 0.012, amount: 0.3, width: 0.7, angular: 1, color: '#9c6f5d', seed: 21, opacity: 0.8 },
  ] },
  'white marble': { color: '#ece9e4', roughness: 0.15, clearcoat: 0.3, layers: [{ kind: 'marble', color: '#f1eeea', color2: '#77777d', scale: 0.3 }] },
  'dark marble': { color: '#23262a', roughness: 0.13, clearcoat: 0.4, layers: [
    { kind: 'marble', color: '#1f2327', color2: '#b9b2a2', scale: 0.28, veins: 0.4, sharp: 0.8, roughness: 0.12, roughness2: 0.2 },
    { kind: 'noise', scale: 0.12, color: '#39434a', opacity: 0.35, height: 0 },
  ] },
  terrazzo: { color: '#e4dfd6', roughness: 0.28, layers: [
    { kind: 'speckle', scale: 0.045, amount: 0.45, width: 0.8, angular: 1, color: '#c08a6e' },
    { kind: 'speckle', scale: 0.036, amount: 0.38, width: 0.75, angular: 1, color: '#5d6a66', seed: 9 },
    { kind: 'speckle', scale: 0.026, amount: 0.35, width: 0.7, angular: 1, color: '#2f3133', seed: 4 },
    { kind: 'speckle', scale: 0.022, amount: 0.3, width: 0.7, angular: 1, color: '#cfa94f', seed: 15 },
  ] },
  'bare concrete': { color: '#a5a4a0', roughness: 0.93, layers: [
    { kind: 'noise', scale: 0.5, detail: 6, color: '#b1b0ab', color2: '#8e8d88', height: 0.002, roughness: 0.92 },
    { kind: 'noise', scale: 0.02, detail: 4, height: 0.0006 },
    { kind: 'speckle', scale: 0.035, amount: 0.35, width: 0.2, vary: 0.9, color: '#5f5e5a', height: -0.002, opacity: 0.8 },
    { kind: 'noise', style: 'cracks', scale: 0.7, width: 0.02, warp: 2, color: '#55534f', opacity: 0.6, height: -0.001, mask: { by: 'noise', scale: 0.8, from: 0.55, to: 0.62 } },
    { kind: 'fill', color: '#77756f', opacity: 0.4, mask: { by: 'hollows' } },
  ] },
  plaster: { color: '#e6dfd2', roughness: 0.95, layers: [
    { kind: 'noise', scale: 0.07, detail: 6, stretch: [1.6, 1, 1], color: '#ebe5d9', color2: '#e0d8ca', height: 0.003, roughness: 0.95 },
    { kind: 'noise', scale: 0.6, color: '#c3b69f', opacity: 0.4, height: 0, mask: { by: 'noise', scale: 0.7, from: 0.5, to: 0.8 } },
  ] },
  'brick wall': { color: '#a3523d', roughness: 0.9, layers: [
    { kind: 'brick', worn: 0.6 },
    { kind: 'noise', scale: 0.05, detail: 5, color: '#5f2c22', opacity: 0.35, height: 0.0015, mask: { by: 'relief' } },
    { kind: 'noise', scale: 0.4, color: '#cfc6b8', opacity: 0.3, height: 0, mask: { by: 'noise', scale: 0.5, from: 0.5, to: 0.75 } },
  ] },
  'floor tiles': { color: '#d8d3c8', roughness: 0.25, layers: [
    { kind: 'tiles', scale: 0.3, vary: 0.1, roughness: 0.22 },
    { kind: 'noise', scale: 0.2, color: '#b9b0a0', opacity: 0.35, height: 0, mask: { by: 'relief' } },
  ] },
  cobblestones: { color: '#85827b', roughness: 0.85, layers: [
    { kind: 'tiles', form: 'cobble', scale: 0.13, gap: 0.09, round: 0.8, vary: 0.4, color: '#8d8982', color2: '#4d4639', roughness: 0.8, roughness2: 0.98, height: 0.022 },
    { kind: 'noise', scale: 0.03, detail: 5, height: 0.002, color: '#6b6862', opacity: 0.4, mask: { by: 'relief' } },
    { kind: 'fill', color: '#586034', opacity: 0.6, roughness: 1, mask: [{ by: 'relief', invert: true, from: 0.1, to: 0.45 }, { by: 'noise', scale: 0.4, from: 0.45, to: 0.6 }] },
  ] },
  'roof tiles': { color: '#a4553c', roughness: 0.85, layers: [
    { kind: 'scales', form: 'round', scale: 0.18, color: '#b3603f', color2: '#6b3022', vary: 0.45, roughness: 0.85, roughness2: 0.95 },
    { kind: 'noise', scale: 0.08, detail: 5, color: '#5b4a39', opacity: 0.4, height: 0.001, mask: { by: 'noise', scale: 0.3, from: 0.45, to: 0.7 } },
  ] },
  // ---- metal
  'brushed steel': { color: '#c3c7cb', metalness: 1, roughness: 0.32, anisotropy: 0.5, layers: [{ kind: 'brushed' }] },
  'scratched metal': { color: '#aeb2b6', metalness: 1, roughness: 0.28, layers: [
    { kind: 'noise', scale: 0.12, detail: 4, roughness: 0.46, roughness2: 0.24, height: 0 },
    { kind: 'scratches', scale: 0.05, amount: 0.8, width: 0.0006, roughness: 0.65, color: '#d9dcdf', opacity: 0.7 },
    { kind: 'scratches', scale: 0.11, amount: 0.5, width: 0.0012, roughness: 0.55, color: '#7f8387', opacity: 0.8, seed: 5 },
    { kind: 'fill', color: '#d8dbde', roughness: 0.2, opacity: 0.8, mask: { by: 'edges' } },
    { kind: 'fill', color: '#4b4a48', roughness: 0.75, metalness: 0.4, opacity: 0.6, mask: { by: 'hollows' } },
  ] },
  'worn painted metal': { color: '#8f9296', metalness: 1, roughness: 0.42, layers: [
    { kind: 'noise', scale: 0.03, color: '#a9acb0', color2: '#74777b', roughness: 0.5, height: 0 },
    { kind: 'fill', color: '#2f6f8f', roughness: 0.42, metalness: 0, height: 0.0004, mask: [{ by: 'edges', invert: true, ragged: 0.7 }, { by: 'noise', scale: 0.09, from: 0.24, to: 0.28 }] },
    { kind: 'noise', scale: 0.2, color: '#a9a9a9', blend: 'multiply', opacity: 0.5, height: 0, mask: { by: 'relief', from: 0.4, to: 0.9 } },
    { kind: 'rust', scale: 0.05, amount: 0.75, opacity: 0.9, mask: [{ by: 'relief', invert: true, from: 0.3, to: 0.7 }, { by: 'noise', scale: 0.1, from: 0.42, to: 0.55 }] },
    { kind: 'fill', color: '#33302b', roughness: 0.9, opacity: 0.55, mask: { by: 'hollows' } },
    { kind: 'scratches', scale: 0.08, amount: 0.35, width: 0.0006, color: '#c4c8cb', metalness: 1, roughness: 0.4 },
  ] },
  'rusty iron': { color: '#6d6f72', metalness: 1, roughness: 0.6, layers: [
    { kind: 'noise', scale: 0.06, color: '#7b7e81', color2: '#4f5154', roughness: 0.62, height: 0.0004 },
    { kind: 'rust', scale: 0.14, amount: 0.8, pitted: 0.8 },
    { kind: 'noise', scale: 0.03, detail: 6, color: '#c4722f', opacity: 0.45, height: 0.0005, mask: { by: 'noise', scale: 0.11, from: 0.5, to: 0.7 } },
  ] },
  'old copper': { color: '#b8734f', metalness: 1, roughness: 0.4, layers: [
    { kind: 'noise', scale: 0.08, color: '#c17e57', color2: '#6e4330', roughness: 0.45, height: 0 },
    { kind: 'noise', scale: 0.05, detail: 6, color: '#6fb39d', color2: '#3f8a7a', roughness: 0.92, metalness: 0, height: 0.0004, mask: [{ by: 'hollows' }, { by: 'noise', scale: 0.12, from: 0.42, to: 0.62, how: 'plus' }, { by: 'edges', how: 'less' }] },
  ] },
  'hammered brass': { color: '#d9b46c', metalness: 1, roughness: 0.26, layers: [
    { kind: 'noise', style: 'cells', scale: 0.028, detail: 1, height: -0.0016 },
    { kind: 'fill', color: '#5d4524', roughness: 0.6, opacity: 0.6, mask: { by: 'hollows' } },
  ] },
  'carbon fibre': { color: '#17191b', roughness: 0.3, clearcoat: 1, layers: [{ kind: 'weave', form: 'twill', scale: 0.004, color: '#2c2f33', color2: '#0f1012', roughness: 0.35, height: 0.0002 }] },
  // ---- cloth and hide
  linen: { color: '#c9bda6', roughness: 0.95, sheen: 0.25, layers: [{ kind: 'weave', scale: 0.0016, loose: 0.4 }, { kind: 'noise', scale: 0.12, color: '#a9997c', opacity: 0.3, height: 0 }] },
  tweed: { color: '#6f6656', roughness: 0.96, sheen: 0.3, layers: [
    { kind: 'weave', form: 'twill', scale: 0.0028, color: '#8a7f6a', color2: '#4a4437', loose: 0.5 },
    { kind: 'speckle', scale: 0.008, amount: 0.3, width: 0.35, color: '#b0673b', opacity: 0.7 },
  ] },
  'knitted wool': { color: '#a8584a', roughness: 0.96, sheen: 0.4, layers: [{ kind: 'knit' }] },
  denim: { color: '#33476e', roughness: 0.92, sheen: 0.15, layers: [
    { kind: 'denim' },
    { kind: 'fill', color: '#a9b7cd', opacity: 0.45, mask: { by: 'edges' } },
    { kind: 'noise', scale: 0.15, color: '#8fa3c4', opacity: 0.25, height: 0 },
  ] },
  'grained leather': { color: '#6a3f2a', roughness: 0.5, sheen: 0.1, layers: [{ kind: 'leather' }, { kind: 'noise', scale: 0.15, color: '#3a2015', opacity: 0.35, height: 0 }] },
  'worn leather': { color: '#5a3524', roughness: 0.6, layers: [
    { kind: 'leather', color: '#63392a', color2: '#2c1710', folds: 0.8, scale: 0.005 },
    { kind: 'noise', scale: 0.05, color: '#a5764e', opacity: 0.7, roughness: 0.75, height: 0, mask: { by: 'edges', width: 0.012 } },
    { kind: 'noise', scale: 0.1, color: '#8a5b3c', opacity: 0.45, roughness: 0.7, height: 0, mask: { by: 'noise', scale: 0.12, from: 0.5, to: 0.75 } },
    { kind: 'scratches', scale: 0.04, amount: 0.4, width: 0.0005, color: '#a57d5a', opacity: 0.6 },
  ] },
  // ---- living things
  'human skin': { color: '#dfa588', roughness: 0.5, sheen: 0.2, layers: [
    { kind: 'noise', scale: 0.05, detail: 4, color: '#e6ae92', color2: '#d18f76', height: 0 },
    { kind: 'noise', style: 'cells', scale: 0.0018, height: 0.00012, roughness: 0.55, roughness2: 0.42 },
    { kind: 'speckle', scale: 0.012, amount: 0.25, width: 0.18, color: '#a9654a', opacity: 0.4 },
    { kind: 'fill', color: '#b5604d', opacity: 0.35, blend: 'multiply', mask: { by: 'hollows' } },
  ] },
  'dragon scales': { color: '#3f6b44', roughness: 0.4, layers: [
    { kind: 'scales', form: 'pointed', color: '#4f8453', color2: '#152a1c', scale: 0.035, vary: 0.4, roughness: 0.32, roughness2: 0.7 },
    { kind: 'noise', scale: 0.2, color: '#1d4a4f', opacity: 0.5, blend: 'soft', height: 0 },
    { kind: 'fill', color: '#c8b46a', opacity: 0.45, mask: { by: 'edges' } },
  ] },
  // ---- the ground
  'grass ground': { color: '#5c8a3a', roughness: 0.97, tile: 2, size: 1024, layers: [
    { kind: 'noise', scale: 0.5, detail: 5, color: '#6c9540', color2: '#4a6d2c', height: 0.02, roughness: 0.97 },
    { kind: 'noise', style: 'ridged', scale: 0.035, detail: 3, stretch: [1, 2.5, 1], color: '#93b455', opacity: 0.6, height: 0.012 },
    { kind: 'noise', style: 'ridged', scale: 0.028, detail: 3, stretch: [2.5, 1, 1], color: '#35521f', opacity: 0.6, height: -0.01, seed: 4 },
    { kind: 'noise', scale: 0.3, color: '#a89a55', opacity: 0.35, height: 0, seed: 8, mask: { by: 'noise', scale: 0.5, from: 0.55, to: 0.75 } },
  ] },
  'dry earth': { color: '#86694c', roughness: 0.98, layers: [
    { kind: 'noise', scale: 0.4, detail: 6, color: '#977a5a', color2: '#6f553c', height: 0.008, roughness: 0.98 },
    { kind: 'noise', style: 'cracks', scale: 0.16, width: 0.1, color: '#35271b', height: -0.014, warp: 0.4 },
    { kind: 'speckle', scale: 0.03, amount: 0.3, width: 0.4, color: '#a99a84', height: 0.003 },
  ] },
  'forest floor': { color: '#5d4630', roughness: 0.98, tile: 2, size: 1024, layers: [
    { kind: 'noise', scale: 0.3, detail: 7, color: '#6b5239', color2: '#3f2e1f', height: 0.03, roughness: 0.98 },
    { kind: 'speckle', scale: 0.09, amount: 0.8, width: 0.75, vary: 0.6, angular: 0.6, color: '#8f6a35', height: 0.006 },
    { kind: 'speckle', scale: 0.07, amount: 0.7, width: 0.7, vary: 0.6, angular: 0.6, color: '#6d4c26', height: 0.006, seed: 12 },
    { kind: 'noise', scale: 0.03, detail: 4, color: '#5f7434', color2: '#3f5222', height: 0.012, mask: { by: 'noise', scale: 0.5, from: 0.55, to: 0.63 }, seed: 3 },
  ] },
  'desert sand': { color: '#dcc08c', roughness: 0.96, layers: [
    { kind: 'noise', style: 'ridged', scale: 0.14, stretch: [4, 1, 1], detail: 2, warp: 0.6, color: '#e6cd9c', color2: '#c9a871', height: 0.012, roughness: 0.96 },
    { kind: 'speckle', scale: 0.0035, amount: 0.8, width: 0.6, color: '#a98a58', opacity: 0.5 },
  ] },
  'fresh snow': { color: '#f4f7fa', roughness: 0.75, sheen: 0.3, layers: [
    { kind: 'noise', scale: 0.4, detail: 4, color: '#fbfdff', color2: '#e3ebf4', height: 0.02 },
    { kind: 'noise', scale: 0.03, detail: 4, height: 0.0014 },
  ] },
  lava: { color: '#1b1514', roughness: 0.9, emissiveIntensity: 3, layers: [
    { kind: 'noise', scale: 0.2, detail: 6, color: '#3a2e2a', color2: '#120e0d', height: 0.03, roughness: 0.92 },
    { kind: 'noise', style: 'cracks', scale: 0.28, width: 0.14, warp: 1.5, color: '#ff8a1f', glow: '#ff5a0a', height: -0.02, roughness: 0.5 },
    { kind: 'noise', style: 'cracks', scale: 0.28, width: 0.05, warp: 1.5, color: '#ffd45a', glow: '#ffc23a', height: 0 },
  ] },
  // ---- those that one can turn
  ...Object.fromEntries(Object.entries(MATERIALS).map(([name, { thing }]) => [name, { from: name, ...thing }])),
} // prettier-ignore

const groups = {
  'Textured: worn': Object.keys(WORN),
  'Textured: wood': ['oak wood', 'walnut wood', 'pine wood', 'floor boards', 'old planks', 'tree bark', 'painted game wood'],
  'Textured: stone': ['rough stone', 'mossy stone', 'granite', 'white marble', 'dark marble', 'terrazzo', 'bare concrete', 'plaster', 'brick wall', 'floor tiles', 'cobblestones', 'roof tiles', 'wet mossy rock'],
  'Textured: metal': ['brushed steel', 'scratched metal', 'worn painted metal', 'rusty iron', 'old copper', 'hammered brass', 'carbon fibre', 'verdigris brass', 'candy paint', 'sticker case'],
  'Textured: cloth and hide': ['linen', 'tweed', 'knitted wool', 'denim', 'grained leather', 'worn leather', 'quilted leather', 'human skin', 'dragon scales'],
  'Textured: ground': ['grass ground', 'dry earth', 'forest floor', 'desert sand', 'fresh snow', 'lava'],
}

const also = { 'worn metal': 'worn painted metal', 'painted metal': 'worn painted metal', rust: 'rusty iron', 'oak planks': 'floor boards', parquet: 'floor boards', jeans: 'denim', knitted: 'knitted wool', cobbles: 'cobblestones', patina: 'old copper', verdigris: 'verdigris brass', 'old brass': 'verdigris brass', 'game wood': 'painted game wood', 'mossy rock': 'wet mossy rock', stickers: 'sticker case', 'cracked earth': 'dry earth', moss: 'mossy stone' }

export const TEXTURED = { looks, groups, also }
