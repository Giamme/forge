// shelved.js: the smart materials and masks that Model brings (shelf.js), each by its name: { about, tags, thing }. What
// they turn is chosen so that every value of it looks right, and none of them asks for a body of its own.
import { TEXTURED } from './ready.js'

const GROUPS = Object.entries(TEXTURED.groups).flatMap(([group, names]) => names.map((name) => [name, group.replace(/^Textured: /, '')]))

const material = {
  ...Object.fromEntries(GROUPS.map(([name, group]) => [name, { tags: group.split(/ and | /), thing: TEXTURED.looks[name] }])),
}

const mask = {
  'worn edges': {
    about: 'where paint comes off first: along the edges, ragged',
    tags: ['wear', 'edges'],
    thing: { parameters: { Amount: { about: 'how far it goes in from the edges', sets: { at: 'mask/1/from', low: 0.75, high: 0.05 } }, Ragged: { about: 'how uneven its border is', sets: 'mask/1/ragged' } }, masks: [{ by: 'edges', from: 0.35, ragged: 0.7 }] },
  },
}

export const SHELVED = { material, mask }
