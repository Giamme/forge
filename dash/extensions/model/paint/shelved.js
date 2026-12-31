// shelved.js: the smart materials and masks, tips and stencils that Model brings (shelf.js), each by its name: { about, tags, thing }. What
// they turn is chosen so that every value of it looks right, and none of them asks for a body of its own.
import { TEXTURED } from './ready.js'
import { MATERIALS, SMART_MASKS } from './smarts.js'

const GROUPS = Object.entries(TEXTURED.groups).flatMap(([group, names]) => names.map((name) => [name, group.replace(/^Textured: /, '')]))

const material = {
  ...Object.fromEntries(GROUPS.map(([name, group]) => [name, MATERIALS[name] ?? { tags: group.split(/ and | /), thing: TEXTURED.looks[name] }])),
}

const mask = {
  'worn edges': {
    about: 'where paint comes off first: along the edges, ragged',
    tags: ['wear', 'edges'],
    thing: { parameters: { Amount: { about: 'how far it goes in from the edges', sets: { at: 'mask/1/from', low: 0.75, high: 0.05 } }, Ragged: { about: 'how uneven its border is', sets: 'mask/1/ragged' } }, masks: [{ by: 'edges', from: 0.35, ragged: 0.7 }] },
  },
  ...SMART_MASKS,
}

const tip = {
  'dry brush': { about: 'streaks of a stiff brush with little paint on it', tags: ['brush'], thing: { form: 'bristle', vary: 0.1 } },
  'broad pen': { about: 'thick across and thin along, as a pen held at an angle', tags: ['pen'], thing: { form: 'flat', turn: 45 } },
  chalk: { about: 'rough, with the grain of what is under it', tags: ['chalk', 'crayon'], thing: { form: 'chalk' } },
  sponge: { about: 'blotches with holes, each turned another way', tags: ['sponge', 'moss', 'dirt'], thing: { form: 'sponge', vary: 0.5, scatter: 0.15 } },
  drops: { about: 'drops and specks all around the line', tags: ['spatter', 'mud', 'paint'], thing: { form: 'spatter', vary: 0.5, scatter: 0.4 } },
  'fine spray': { about: 'a mist of specks, denser with every stroke', tags: ['spray', 'dust'], thing: { form: 'chalk', scatter: 0.5, vary: 0.6, spacing: 0.3 } },
  pebbles: { about: 'single round dots thrown about the line', tags: ['dots', 'gravel'], thing: { spacing: 1.6, scatter: 1.2, vary: 0.8 } },
  stitches: { about: 'short dashes along the line, like a thread', tags: ['stitch', 'seam'], thing: { form: 'flat', follow: true, turn: 90, spacing: 2.6 } },
}

const stencil = {
  dots: { about: 'round holes in even rows', tags: ['dots'], thing: { kind: 'dots', scale: 0.05 } },
  bricks: { about: 'a wall, with its joints left out', tags: ['brick', 'wall'], thing: { kind: 'brick' } },
  stripes: { about: 'one stripe free, one covered', tags: ['stripes'], thing: { kind: 'stripes' } },
  'warning stripes': { about: 'broad stripes that lean', tags: ['stripes', 'sign'], thing: { kind: 'stripes', turn: 45, scale: 0.2 } },
  chequer: { about: 'one square free, one covered', tags: ['checker'], thing: { kind: 'checker' } },
  'wire mesh': { about: 'a weave of wires, as a sieve leaves it', tags: ['mesh', 'net'], thing: { kind: 'weave', scale: 0.03 } },
  camouflage: { about: 'large blots with clean borders', tags: ['camouflage', 'blots'], thing: { kind: 'noise', scale: 0.3, contrast: 1, detail: 2 } },
  cracks: { about: 'a net of cracks', tags: ['cracks'], thing: { kind: 'noise', style: 'cracks', scale: 0.2 } },
}

export const SHELVED = { material, mask, tip, stencil }
