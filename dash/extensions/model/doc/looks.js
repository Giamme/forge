// looks.js: what things are made of. A material has the fields of three.js and glTF, and is kept in the scene by its
// name; READY has common ones to begin with, which a scene takes in when an object asks for one.

export const PLAIN = { color: '#c9ccd0', metalness: 0, roughness: 0.62 }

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
  clearcoat: { kind: 'part', of: 0, about: 'a coat of clear varnish over it' },
  sheen: { kind: 'part', of: 0, about: 'the soft light on the rim of cloth' },
  map: { kind: 'text', of: null, about: 'a picture on it: a .png, .jpg or .webp file of the project' },
}

const metal = (color, roughness) => ({ color, metalness: 1, roughness })
const matt = (color, roughness = 0.75) => ({ color, roughness })

export const READY = {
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
}

export const GROUPS = {
  Everyday: ['white plastic', 'black plastic', 'red plastic', 'blue plastic', 'yellow plastic', 'green plastic', 'rubber', 'clay', 'ceramic', 'porcelain', 'car paint'],
  Metal: ['steel', 'chrome', 'aluminium', 'iron', 'brass', 'gold', 'copper', 'bronze', 'black metal'],
  'Wood and stone': ['oak', 'walnut', 'pine', 'bark', 'stone', 'marble', 'concrete', 'brick'],
  Soft: ['cloth', 'leather', 'paper', 'skin'],
  Outdoors: ['leaf', 'grass', 'earth', 'sand', 'snow', 'water'],
  'Clear and bright': ['glass', 'frosted glass', 'warm light', 'cold light', 'neon', 'screen'],
}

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
