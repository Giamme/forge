// looks.js: what things are made of. A material has the fields of three.js and glTF, and is kept in the scene by its
// name; READY has common ones to begin with, which a scene takes in when an object asks for one. A material may have a
// texture of layers besides (paint/fields.js), and pictures of the project on it.
import { readStrictly } from './fields.js'
import { LAYER, layered, needsOf } from '../paint/fields.js'
import { SMART } from '../paint/masks.js'
import { LAYERS } from '../paint/patterns.js'
import { TEXTURED } from '../paint/ready.js'

export const PLAIN = { color: '#c9ccd0', metalness: 0, roughness: 0.62 }

const picture = (about) => ({ kind: 'text', of: null, most: 300, about })

// THROUGH is the part of its light that a body of full scattering lets through where it is thin, as a .glb says it.
export const THROUGH = 0.35

export const MATERIAL = {
  color: { kind: 'colour', of: PLAIN.color, about: 'its colour' },
  metalness: { kind: 'part', of: 0, about: '1 for bare metal, 0 for all else' },
  roughness: { kind: 'part', of: PLAIN.roughness, about: '0 mirrors, 1 is chalk' },
  emissive: { kind: 'colour', of: '#000000', about: 'the colour it glows in' },
  emissiveIntensity: { kind: 'factor', of: 1, max: 100, about: 'how brightly it glows' },
  opacity: { kind: 'part', of: 1, about: '0 is not there, 1 hides what is behind it' },
  transmission: { kind: 'part', of: 0, about: '1 lets light through as glass does' },
  ior: { kind: 'factor', of: 1.5, min: 1, max: 2.6, about: 'how much glass bends light: water 1.33, glass 1.5, diamond 2.4' },
  thickness: { kind: 'length', of: 0, about: 'how thick glass is where light goes through it, in metres' },
  scattering: { kind: 'part', of: 0, about: 'how far light goes into it and comes out again beside, as in skin, wax, jade, milk and leaves: its shadows begin softly and in scatterColor' },
  clearcoat: { kind: 'part', of: 0, about: 'a coat of clear varnish over it' },
  sheen: { kind: 'part', of: 0, about: 'the soft light on the rim of cloth' },
  map: { kind: 'text', of: null, about: 'a picture on it: a .png, .jpg or .webp file of the project' },
  ...SMART,
  layers: layered(LAYERS, LAYER, 'a texture that is made of layers, from below up, each { kind, … }: see guide textures'),
  scale: { kind: 'factor', of: 1, min: 0.0001, max: 10_000, about: 'how much larger all patterns of its layers are than they say: 0.1 on a toy' },
  tile: { kind: 'length', of: 0, about: 'has its layers make one square of so many metres that goes on into itself, for what is large: a ground, a wall. 0 paints each body by itself, with no seam and with masks by its form' },
  size: { kind: 'choice', of: null, from: [256, 512, 1024, 2048, 4096], about: 'how many pixels wide the texture of the largest body is that has it; smaller ones get as many to a metre and no more. Left out, the largest body of the model has 1024' },
  occlusion: { kind: 'part', of: 0, about: 'how dark the hollows of the body are in its texture: for games, whose light does not reckon it' },
  normalMap: picture('a picture of bumps, as games have them: blue, with green up'),
  roughnessMap: picture('a picture of how rough it is, by its green; roughness goes over all of it'),
  metalnessMap: picture('a picture of where it is metal, by its blue; metalness goes over all of it. One file can be this and roughnessMap and occlusionMap'),
  occlusionMap: picture('a picture of where little light comes to, by its red'),
  emissiveMap: picture('a picture of where it glows, and in which colours; emissive goes over all of it'),
  heightMap: picture('a picture of how high it is, light and dark: it becomes bumps, as deep as heightScale says'),
  opacityMap: picture('a picture of how solid it is, light and dark'),
  normalScale: { kind: 'factor', of: 1, min: -10, max: 10, about: 'how strongly its bumps show' },
  heightScale: { kind: 'length', of: 0.01, about: 'how far it is from the darkest to the lightest of heightMap, in metres' },
  repeat: { kind: 'pair', of: [1, 1], min: -1000, max: 1000, about: 'how often its pictures go on it, across and up' },
  offset: { kind: 'pair', of: [0, 0], min: -1000, max: 1000, about: 'how far they are moved, as a part of the picture' },
  turn: { kind: 'angle', of: 0, min: -360, max: 360, about: 'how far they are turned' },
  cutout: { kind: 'part', of: 0, about: 'what is less solid than this is not there, with a clean edge: leaves, grilles, lace' },
  doubleSided: { kind: 'flag', of: null, about: 'whether its back shows as well: leaves, paper, cloth. Left out, it does on a body that is open somewhere, and not on a closed one' },
  colours: { kind: 'flag', of: true, about: 'whether colours that a body has at its corners show through it, as those of a soft join' },
  scatterColor: { kind: 'colour', of: '#c8452a', about: 'the colour of the light that goes through it: red in flesh, green in leaves' },
  glint: { kind: 'part', of: 0, about: 'a small light in it from beside whoever looks at it, as a photographer gives eyes, whichever way the light of the scene is turned. Pictures of Model have it, and not a .glb' },
  clearcoatRoughness: { kind: 'part', of: 0.08, about: 'how rough the varnish is' },
  sheenColor: { kind: 'colour', of: null, about: 'the colour of that light on cloth; left out a lighter one of its own' },
  sheenRoughness: { kind: 'part', of: 0.5, about: 'how wide it spreads: 0.3 satin, 0.8 velvet' },
  specularIntensity: { kind: 'part', of: 1, about: 'how much what is no metal mirrors' },
  specularColor: { kind: 'colour', of: '#ffffff', about: 'the colour in which it does' },
  iridescence: { kind: 'part', of: 0, about: 'colours that change with the side it is seen from: soap, beetles, oil' },
  iridescenceThickness: { kind: 'factor', of: 400, min: 50, max: 1500, about: 'how thick that film is, in millionths of a millimetre: other colours' },
  anisotropy: { kind: 'part', of: 0, about: 'draws its highlights out into lines, as on brushed metal, records and hair' },
  anisotropyRotation: { kind: 'angle', of: 0, min: -360, max: 360, about: 'which way: 0 along its pictures' },
  attenuationColor: { kind: 'colour', of: '#ffffff', about: 'the colour that light takes on in glass, the more the further it goes' },
  attenuationDistance: { kind: 'length', of: 0, about: 'how far it goes in it until it has that colour, in metres; 0 is never' },
  dispersion: { kind: 'factor', of: 0, max: 20, about: 'how much glass parts light into its colours: 0.4 diamond' },
}

// MAPS are the fields of a material that name a picture of the project.
export const MAPS = Object.keys(MATERIAL).filter((key) => key === 'map' || key.endsWith('Map'))

// filesIn are the pictures that a material names, on it or in its layers.
export const filesIn = (look) => [...new Set([...MAPS.map((key) => look[key]), ...layersFiles(look.layers)].filter((one) => typeof one === 'string'))]
export const layersFiles = (layers) => (Array.isArray(layers) ? needsOf(layers).files : [])

const metal = (color, roughness) => ({ color, metalness: 1, roughness })
const matt = (color, roughness = 0.75) => ({ color, roughness })

const written = {
  // Everyday
  'white plastic': { color: '#eeeeec', roughness: 0.35 },
  'black plastic': { color: '#1c1d1f', roughness: 0.4 },
  'red plastic': { color: '#c8352b', roughness: 0.32 },
  'blue plastic': { color: '#2b62c9', roughness: 0.32 },
  'yellow plastic': { color: '#f2bf2f', roughness: 0.32 },
  'green plastic': { color: '#3b9b57', roughness: 0.32 },
  rubber: matt('#232425', 0.92),
  clay: matt('#c26b4a', 0.85),
  ceramic: { color: '#f1ece2', roughness: 0.22, clearcoat: 0.6 },
  porcelain: { color: '#f8f7f4', roughness: 0.12, clearcoat: 1 },
  'car paint': { color: '#a51e24', metalness: 0.35, roughness: 0.38, clearcoat: 1 },
  // Metal
  steel: metal('#c3c7cb', 0.32),
  chrome: metal('#e6e9ec', 0.06),
  aluminium: metal('#dcdedf', 0.42),
  iron: metal('#6d7073', 0.6),
  brass: metal('#e3c281', 0.26),
  gold: metal('#f6cd7c', 0.18),
  copper: metal('#e8a887', 0.26),
  bronze: metal('#b48a5c', 0.36),
  'black metal': metal('#34373b', 0.42),
  // Wood and stone
  oak: matt('#b98a57', 0.66),
  walnut: matt('#6b4630', 0.58),
  pine: matt('#d8b27c', 0.68),
  bark: matt('#5a4433', 0.95),
  stone: matt('#8d8c88', 0.9),
  marble: { color: '#ece9e4', roughness: 0.2, clearcoat: 0.4 },
  concrete: matt('#a5a4a0', 0.94),
  brick: matt('#a3523d', 0.9),
  // Soft
  cloth: { color: '#6f7f95', roughness: 0.95, sheen: 0.6 },
  leather: { color: '#6a3f2a', roughness: 0.55, sheen: 0.15 },
  paper: matt('#f3f0e8', 0.95),
  skin: { color: '#e3a889', roughness: 0.55, sheen: 0.25 },
  'wet eye': { color: '#ffffff', roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.24 },
  // Both lie in water, behind the clear skin: they mirror nothing by themselves, and a pupil is a hole.
  iris: { color: '#ffffff', roughness: 0.8, specularIntensity: 0.1 },
  pupil: { color: '#050505', roughness: 1, specularIntensity: 0 },
  'clear eye': { color: '#ffffff', roughness: 0.08, transmission: 1, ior: 1.376, thickness: 0, glint: 1 },
  'wet rim': { color: '#ffffff', roughness: 0.18, clearcoat: 0.4, clearcoatRoughness: 0.1 },
  // Out of doors
  leaf: matt('#4f8b3b', 0.7),
  grass: matt('#6c9f43', 0.95),
  earth: matt('#6d5139', 0.98),
  sand: matt('#dcc593', 0.95),
  snow: { color: '#f4f7fa', roughness: 0.82, sheen: 0.3 },
  water: { color: '#8fc3d8', roughness: 0.05, transmission: 0.9, ior: 1.33, thickness: 0.1 },
  // Clear and bright
  glass: { color: '#ffffff', roughness: 0.02, transmission: 1, ior: 1.5, thickness: 0.01 },
  'frosted glass': { color: '#f4f8fa', roughness: 0.42, transmission: 1, ior: 1.5, thickness: 0.01 },
  'warm light': { color: '#ffe2b0', emissive: '#ffcf85', emissiveIntensity: 4 },
  'cold light': { color: '#dcecff', emissive: '#bfdcff', emissiveIntensity: 4 },
  neon: { color: '#ff4fa3', emissive: '#ff2d8f', emissiveIntensity: 3 },
  screen: { color: '#0e1116', roughness: 0.12, clearcoat: 1 },
  ...TEXTURED.looks,
}
// They are as a scene has them once it was read, also where nobody read it since: there one mask is a list as well.
export const READY = Object.fromEntries(Object.entries(written).map(([name, look]) => [name, readStrictly(MATERIAL, look)]))

// EVEN are those of one colour all over, and GROUPS these and the ones that have a texture.
export const EVEN = {
  Everyday: ['white plastic', 'black plastic', 'red plastic', 'blue plastic', 'yellow plastic', 'green plastic', 'rubber', 'clay', 'ceramic', 'porcelain', 'car paint'],
  Metal: ['steel', 'chrome', 'aluminium', 'iron', 'brass', 'gold', 'copper', 'bronze', 'black metal'],
  'Wood and stone': ['oak', 'walnut', 'pine', 'bark', 'stone', 'marble', 'concrete', 'brick'],
  Soft: ['cloth', 'leather', 'paper', 'skin'],
  Eyes: ['wet eye', 'iris', 'pupil', 'clear eye', 'wet rim'],
  Outdoors: ['leaf', 'grass', 'earth', 'sand', 'snow', 'water'],
  'Clear and bright': ['glass', 'frosted glass', 'warm light', 'cold light', 'neon', 'screen'],
}
export const GROUPS = { ...EVEN, ...TEXTURED.groups }

// readyFor is the ready material a name means, also with other capitals: { name, look }, or null.
export function readyFor(name) {
  const key = String(name).trim().toLowerCase()
  const known = READY[key] ? key : ALSO[key]
  return known ? { name: known, look: READY[known] } : null
}

// What else they are called.
const ALSO = {
  terracotta: 'clay', wood: 'oak', birch: 'pine', metal: 'steel', aluminum: 'aluminium', tin: 'aluminium', silver: 'chrome', mirror: 'chrome', plastic: 'white plastic', wool: 'cloth', fabric: 'cloth',
  felt: 'cloth', velvet: 'cloth', dirt: 'earth', soil: 'earth', leaves: 'leaf', rock: 'stone', asphalt: 'concrete', ice: 'frosted glass', light: 'warm light', glow: 'warm light',
  ...TEXTURED.also,
} // prettier-ignore

// isBright says whether a look keeps no light in: it lets light through, or glows itself. Such a body throws no shadow, so
// a lamp may stand in its own bulb.
export const isBright = (look) => look.transmission > 0.5 || look.opacity < 0.5 || (!!look.emissive && look.emissive !== '#000000' && look.emissiveIntensity !== 0)

// lit is one of a colour's three numbers, from 0 to 1, as a part of light, as a graphics card reckons with it.
export const lit = (n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)

// linear is a colour as three such numbers.
export function linear(colour) {
  const n = parseInt(colour.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255].map((c) => lit(c / 255))
}

// glowOf is the colour that a material glows in: with a picture that says where, and no colour, white.
export const glowOf = (look, { emissive, emissiveMap }) => (emissiveMap && !look.emissive ? '#ffffff' : emissive)
