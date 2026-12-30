// fields.js: what an object says to bend with bones: a bone is a group with a tip, what it does by itself, and a skin,
// which is a body that goes along with bones.

const spot = (about, more = {}) => ({ kind: 'spot', of: null, about, ...more })
const weight = (about) => ({ kind: 'part', of: 1, about })

// WEIGHTS are what a clip can move of a bone beside its place, turn and size: how much of what it does by itself.
export const WEIGHTS = {
  reach: { kind: 'part', of: 1, about: 'how much of its reach there is: 0 none, 1 all' },
  aim: { kind: 'part', of: 1, about: 'how much of its aim there is: 0 none, 1 all' },
}

export const BONE = {
  bone: { kind: 'point', of: null, about: 'where its tip is, from its own place: that makes a group a bone' },
  reach: {
    kind: 'fields',
    of: null,
    about: 'has it come to a place, by turning the bones above it: a hand on a cup, a foot that stays where it is put. A clip moves how much of that there is: "reach": [[0, 0], [1, 1]]',
    fields: {
      to: spot('where to: the name of an object, whose own place is meant, or a place in the scene. A group with nothing in it does, and a clip can move it', { needed: true }),
      bones: { kind: 'count', of: 2, min: 1, max: 24, about: 'how many bones turn for it: 2 for an arm or a leg' },
      tip: { kind: 'flag', of: false, about: 'its tip comes there and it turns itself as well, as the last of them; else it is its own place that does: the wrist of a hand' },
      pole: spot('what the elbow or the knee points to: an object, or a place in the scene. Left out, it bends as it is bent at rest'),
      turn: { kind: 'choice', of: 'along', from: ['along', 'keep', 'take'], about: 'how it is turned itself then: along goes with the bone above it, keep leaves it turned in the scene as it was, as a foot on the ground, take turns it as what it reaches for' },
      weight: weight('how much of it there is where no clip says it'),
    },
  },
  aim: {
    kind: 'fields',
    of: null,
    about: 'has it look at something: a head, an eye, a gun',
    fields: {
      at: spot('the name of an object, or a place in the scene', { needed: true }),
      front: { kind: 'way', of: 'front', about: 'which side of it looks there, as it stands in the scene at rest' },
      most: { kind: 'angle', of: 180, min: 1, max: 180, about: 'how far it turns for it at most' },
      weight: weight('how much of it there is where no clip says it'),
    },
  },
  copy: {
    kind: 'fields',
    of: null,
    about: 'follows the turn of another bone by a part of it: a bone that spreads a twist, an eye that goes with the other',
    fields: {
      of: { kind: 'object', of: null, needed: true, about: 'the bone that it follows' },
      part: { kind: 'factor', of: 0.5, min: -4, max: 4, about: 'how much of its turn; below 0 the other way' },
      axis: { kind: 'choice', of: null, from: ['x', 'y', 'z', 'along'], about: 'only what of that turn is about this axis of the bone; along is about the bone itself, its twist' },
    },
  },
  limits: {
    kind: 'fields',
    of: null,
    about: 'how far it may turn from how it stands at rest, whatever a clip or a reach wants',
    fields: {
      low: { kind: 'turn', of: [-180, -180, -180], about: 'the least about x, y and z' },
      high: { kind: 'turn', of: [180, 180, 180], about: 'the most: a knee that only bends has low [0, 0, 0] and high [150, 0, 0]' },
    },
  },
  spring: {
    kind: 'fields',
    of: null,
    about: 'it and the bones that hang on it lag behind what moves them and swing: a tail, hair, an ear, an antenna',
    fields: {
      speed: { kind: 'factor', of: 2, min: 0.1, max: 12, about: 'how often it swings in a second: 1 is long and heavy, 2 a tail, 4 an ear, 8 a stiff antenna' },
      calm: { kind: 'part', of: 0.3, about: 'how soon it comes to rest: 0 swings on for long, 1 does not swing at all' },
      hang: { kind: 'part', of: 0, about: 'how much it hangs down from its place at rest' },
    },
  },
}

export const SKIN = {
  bones: { kind: 'names', of: null, refers: 'object', needed: true, most: 1000, about: 'the bones it goes along with: a name stands for that bone and all that hang on it' },
  without: { kind: 'names', of: null, refers: 'object', most: 1000, about: 'bones of those that hold nothing of it' },
  smooth: { kind: 'factor', of: 1, max: 6, about: 'how far a bend spreads about a joint: 0 is a hinge, 1 flesh, 3 rubber' },
  strength: {
    kind: 'list',
    of: null,
    about: 'bones that take more or less than is theirs by their place',
    item: {
      bone: { kind: 'object', of: null, needed: true, about: 'the bone' },
      by: { kind: 'factor', of: 1, min: 0.05, max: 20, about: 'above 1 it reaches further, below 1 less far' },
    },
  },
  rigid: {
    kind: 'list',
    of: null,
    about: 'parts that one bone holds alone, so that they never bend: a helmet, teeth, a buckle',
    item: {
      select: { kind: 'select', of: null, needed: true, about: 'which part' },
      bone: { kind: 'object', of: null, needed: true, about: 'the bone' },
    },
  },
  adjust: {
    kind: 'list',
    of: null,
    about: 'corrections, one after the other',
    item: {
      select: { kind: 'select', of: null, needed: true, about: 'which points; soft lets it fade out' },
      bone: { kind: 'object', of: null, needed: true, about: 'the bone' },
      how: { kind: 'choice', of: 'add', from: ['add', 'less', 'replace'], about: 'add gives the bone more hold there, less takes some away, replace has it be just so much' },
      value: { kind: 'part', of: 1, about: 'how much, 1 is all' },
    },
  },
  from: { kind: 'choice', of: null, from: ['file'], about: 'the weights are those of its 3D file, and bones are the bones as they come there, one by one' },
}
