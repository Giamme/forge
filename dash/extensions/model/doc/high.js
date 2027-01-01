// high.js: what a body says of itself while a game asset is made: that it is high-poly, there to be baked from and not for
// the game, or that it is the light version of one that is. What follows from it is in pair.js.
import { LARGEST } from '../geo/limits.js'

// HIGH is for a body and for a group: all in one that says it is high-poly.
export const HIGH = {
  high: { kind: 'flag', of: false, about: 'it is high-poly, or all that lies in the group: a sculpt with as many faces as it likes, whose bumps are baked onto a light body. It is not for the game: export leaves it out, and the check finds it never too heavy. The tool light makes the light version' },
}

export const LIGHTENED = {
  looksOf: { kind: 'names', refers: 'object', of: null, most: 20, about: 'it is the light version of these high-poly bodies: bake puts their bumps and colours on it when from is left out' },
  budget: { kind: 'count', of: null, min: 1, max: LARGEST, about: 'how many triangles it may have: the check says when it has more' },
  baked: {
    kind: 'fields',
    of: null,
    about: 'what bake writes down of the pictures that it made of looksOf, to make them the same way again, and for the check to see whether something is another since. Leave it to bake',
    fields: {
      size: { kind: 'count', of: null, min: 256, max: 4096, about: 'how many pixels wide they are' },
      occlusion: { kind: 'part', of: 0, about: 'how dark hollows are in them' },
      reach: { kind: 'length', of: null, about: 'how far from the body the others were looked for' },
      form: { kind: 'text', of: null, most: 40, about: 'a sign for the body as it was' },
      laid: { kind: 'text', of: null, most: 40, about: 'a sign for how it lies on them: where that is another they do not fit it, and it is plain until it is baked again' },
      of: { kind: 'names', of: null, most: 20, about: 'a sign for each of looksOf as it was' },
      files: { kind: 'names', of: null, most: 200, about: 'the files that all of these are made of, each with a sign for what was in it' },
    },
  },
}

// PAIR are the fields of both.
export const PAIR = { ...HIGH, ...LIGHTENED }
