// brush.js: brushes: what pushes, pulls, smooths and creases the surface of a body where somebody strokes it. The change
// `sculpt` (ops/sculpt.js) does strokes that are written down; a hand in the view does one as it moves. Both go this way,
// so that what a hand did and what the file gives later is the same to the last bit.
//
//   const state = begin(body)                 a Surface (surface.js): state.points and state.normals are flat arrays, three
//                                             numbers a point, in the order of the body's own points
//   stroke(state, { brush: 'draw', at: [0, 1, 0], radius: 0.2 })
//                                             does a stroke, with the fields of STROKE, and says what came of it:
//                                             { moved: { far, from, to }, touched, stroke }, and of a stamp how many prints
//   bodyOf(state)                             is the body that came of it, for finish() in body.js
//
// and by hand, some sixty times a second:
//
//   const live = start(state, { brush, radius, … })    a stroke without at and path
//   dab(live, [x, y, z])                      the hand is there now: a place on the surface or near it, in the body's own
//                                             place. dab(live, { at, radius }) says how wide the brush is there, for a pen.
//                                             A brush that holds on to what it took (HOLDS) goes by dab(live, { by }),
//                                             { angle } or { strength }, all of it from where it took hold
//                                             It gives { points, faces }: the points that stand or look elsewhere now, and
//                                             the numbers of the faces that are other ones, or null while none are
//   close(live)                               does what the brush still has to do once the hand goes up, and gives what a dab gives:
//                                             a stamp knows only then that no other place comes after its first, and the sides of
//                                             a mirror that they end beside one another
//   goOn(live, isOver)                        of a stroke that was begun with { later: true } a stamp only notes at a dab where its
//                                             prints go: live.waiting are those that are not pressed in yet. This presses them in,
//                                             until there is none or isOver() is true, and gives what a dab gives. close(live, isOver)
//                                             does so too. All go in one after the other, so the body is the same however it is done
//   finish(live)                              ends it: { moved, touched, stroke, anew, full }. stroke is what goes in the file: played
//                                             by stroke(), it gives the same body. anew says that points and faces have
//                                             other numbers now
//   cancel(live)                              takes it back; a stroke that has made other faces cannot be: begin again
//
// shown.js draws a state while a stroke goes on: new Shown(state).follow(dab(live, place)). state.nearest(place) says where the
// surface is nearest to a place, and grainAt how fine its mesh is there. Strokes that a form is made of go by
// start(state, said, { form: true }): they make no other faces.
//
// A stroke does not pile up on itself: how far a point goes is told from where it was before the stroke, by the nearest
// place of the brush's way over it. So a stroke is as high all along, however quickly the hand went. A second one goes on
// from there. What a point gets of several places of the brush is weighed by how near they came: see `Live`.
//
// A stroke with `keep` works on the large form of the body, and all that is smaller than that rides on it (riding.js). A stroke
// that names a picture needs options.pictures, { [file]: … } as picture.js reads them (stamp.js).
import { filled, readStrictly } from '../doc/fields.js'
import { dragged } from './drag.js'
import { fitting, ran } from './fit.js'
import { slots } from './large.js'
import { LARGEST } from './limits.js'
import { PATTERNS, patternOf, repeated } from './pattern.js'
import { through } from './path.js'
import { EACH, FEWEST, PICTURE, lackOf, needHeights, pictureIn, reliefOf } from './picture.js'
import { Riding } from './riding.js'
import { FRESH, fade, pointsOf, wayOf } from './select.js'
import { Stamp } from './stamp.js'
import { Surface } from './surface.js'
import { spin, turnAbout, turnBetween, turnOf } from './vec.js'
import { walling } from './walls.js'

const AXES = ['x', 'y', 'z']
const STEP = 0.22 // of its radius: how far a brush goes from one place where it works to the next,
const STRIDE = 0.4 // and one that smooths: it takes longer at each, and one sees as little of them. A hand in the view goes some 0.3 on
const SMOOTHEST = 40 // times that a smoothing goes over its points at the most
const ROUND = 80 // degrees: after a stroke what turns by less is smooth
const BENDS = 0.3 // of its radius: a smoothing has gone out what is smaller than that,
const ROUNDS = 50 // in so many rounds at the most: what a dab has the time for on a body of a million faces
const RISE = 0.15 // of its radius: how far a horn is out of the body before it is pulled
const LEAN = 1 // how much a horn rises out of the body at least, against how far it goes aside
const EVEN = 4 // times that what a fold leaves uneven along it is evened out
const LOOKS = 24 // places of a long edge at which it is asked how near a brush comes to it
const CHANCE = 1e-3 // of an edge: how far two points that mirror one another may be apart by rounding alone
const PARTS = 0.7 // of its radius: how far the sides of a mirror are apart for them to be two brushes and not one
const LOOKED = 2000 // points at which it is asked how long the edges are under a picture,
const EVERY = Math.sqrt(3) / 2 // and how much surface one of them has on an even mesh, by the square of its edges
const TILE = 12_000 // triangles that one time of a picture is worth in a pattern of one's own,
const DAB = 40_000 // and those under one place of its brush
const MOST = Math.floor(LARGEST * 0.99) // faces that a brush makes of a body: what is cut last may come out a few more
const SHARE = 1 / 4 // of the room that is left: what one place of a pattern may take where nobody has said how fine
const KEEPS = 0.35 // of how wide a body is: what is larger than that is no detail of it

// How strongly a brush works from its middle (0) to its rim (1).
export const FALLOFFS = {
  soft: (t) => (1 - t * t) ** 2,
  round: (t) => Math.sqrt(Math.max(0, 1 - t * t)),
  sharp: (t) => (1 - t) ** 2,
  cone: (t) => 1 - t,
  flat: (t) => fade((t - 0.55) / 0.45),
}

// The brushes. usual is what strength 1 is: of its radius for one that has a height, else a number of its own.
export const BRUSHES = {
  draw: { about: 'raises the surface, or lowers it with a strength below 0', usual: 0.3, falloff: 'soft', high: true },
  clay: { about: 'puts on a flat layer of clay that fills what is lower first; below 0 it takes one off', usual: 0.16, falloff: 'flat', high: true },
  inflate: { about: 'blows up: each point goes out the way it looks itself', usual: 0.3, falloff: 'soft', high: true },
  layer: { about: 'raises all under it by the same height, with a steep rim: a plate, a badge, a lip; below 0 a recess', usual: 0.14, falloff: 'flat', high: true, even: true },
  crease: { about: 'cuts a sharp fold and draws its sides together: height is how deep it cuts, below 0 a sharp ridge stands out', usual: 0.25, falloff: 'sharp', high: true },
  pinch: { about: 'draws the surface together toward the stroke, so that an edge gets sharper; below 0 it spreads it', usual: 0.6, falloff: 'soft', most: 1 },
  smooth: { about: 'smooths out what is small against its radius, only where it goes: the modifier smooth does all of a body', usual: 1, falloff: 'soft', most: 1, least: 0 },
  flatten: { about: 'makes it flat: what stands out goes down, what lies deep comes up', usual: 1, falloff: 'flat', most: 1, least: 0, plane: true },
  scrape: { about: 'takes off what stands out, down to a plane', usual: 1, falloff: 'flat', most: 1, least: 0, plane: true },
  fill: { about: 'fills what lies deep, up to a plane', usual: 1, falloff: 'flat', most: 1, least: 0, plane: true },
  pattern: { about: 'puts a pattern in it: pores, scales, bark, cracks, or a picture of yours that goes on and on', usual: 0.08, falloff: 'flat', high: true, finer: true },
  stamp: { about: 'has a picture stand out of the surface, one print of it or one after the other along a path: scars, letters, bolts, stitches, skin; below 0 it goes in', usual: 0.1, falloff: null, high: true, finer: true, prints: true, even: true },
  grab: { about: 'takes hold of what is under it and moves it along, on both sides of a thin part. On a way that is long for its radius it pushes on what lies ahead, and folds nothing', usual: 1, falloff: 'soft', holds: 'by' },
  snake: { about: 'pulls a horn, a tentacle or a branch out along its path; radius says how thick it is at each place', usual: 1, falloff: 'flat', finer: true, moves: true },
  twist: { about: 'turns what is under it about the way that it looks there', usual: 1, falloff: 'soft', holds: 'angle' },
  grow: { about: 'makes what is under it larger about its place, or smaller with a strength below 0', usual: 0.35, falloff: 'soft', holds: 'strength' },
}
// What shapes the form beneath can leave what is finer on top of it: all but those that bring something fine themselves.
export const KEEPERS = Object.keys(BRUSHES).filter((name) => !BRUSHES[name].finer)
export const HOLDS = Object.keys(BRUSHES).filter((name) => BRUSHES[name].holds)
const named = (key) => Object.keys(BRUSHES).filter((name) => BRUSHES[name][key]).join(', ')

// STROKE is what a stroke says.
export const STROKE = {
  brush: { kind: 'choice', of: null, needed: true, from: Object.keys(BRUSHES), about: 'what it does there' },
  at: { kind: 'point', place: true, of: null, about: 'the place on the surface where it works; it goes to the nearest place of it' },
  path: { kind: 'points', least: 1, of: null, about: 'or places that it goes through, one after the other. Between them it stays on the surface; only snake goes through the air' },
  curve: { kind: 'flag', of: true, about: 'a path of three places or more is a curve through them; false goes straight from one to the next' },
  radius: { kind: 'lengths', of: null, needed: true, about: 'how far it reaches from its place, in metres, or one for each place of the path: a brow of 5 cm has about 0.02' },
  strength: { kind: 'factor', of: 1, min: -4, max: 4, about: `how strongly; 1 is as much as usual, below 0 it goes the other way. At 1 ${Object.entries(BRUSHES).filter(([, one]) => one.high).map(([name, { usual }]) => `${name} goes ${usual}`).join(', ')} of its radius` },
  height: { kind: 'offset', of: null, about: `how far it goes in its middle, in metres, in the place of strength, for ${named('high')}: above 0 out of the body and below 0 into it, but for crease, which goes in above 0; with a way, that way. With a list of radii it goes so far where that is largest, and less where the stroke is thinner, but for ${named('even')}; for ${named('plane')} how much further out the plane lies, or in below 0` },
  by: { kind: 'point', of: null, about: 'for grab: how far and which way, such as [0, 0.1, 0]' },
  angle: { kind: 'angle', of: 45, min: -720, max: 720, about: 'for twist: how far it turns' },
  falloff: { kind: 'choice', of: null, from: Object.keys(FALLOFFS), about: `how it fades out toward its rim: flat works evenly nearly to there, sharp only in its middle. When left out ${Object.keys(FALLOFFS).map((one) => [one, Object.keys(BRUSHES).filter((name) => BRUSHES[name].falloff === one)]).filter(([, list]) => list.length).map(([one, list]) => `${one} for ${list.join(', ')}`).join('; ')}` },
  way: { kind: 'way', of: null, about: 'goes this way, and not the way that the surface looks; for twist the axis' },
  mirror: { kind: 'names', of: null, from: AXES, about: 'does the same on the other side: "x" for left and right, across the middle of the body\'s own place, or several of x, y and z' },
  mask: { kind: 'select', of: null, about: 'only there: the name of a mark, or of a tag, or a choice; { "not": … } for all but that' },
  detail: { kind: 'length', of: null, about: `makes the mesh under it as fine as this, in metres, or as coarse. When left out the mesh stays as it is, but for ${named('finer')}, which make what they need; 0 keeps it there too` },
  through: { kind: 'flag', of: false, about: 'takes all within its radius, also what looks away or hangs together elsewhere: a thin wall is dented on both its sides' },
  keep: { kind: 'length', of: null, about: `shapes the form below, and all that is smaller than this, in metres, stays on top of it: as high as it was, turned with the form, and drawn out where that is. For ${KEEPERS.join(', ')}` },
  pattern: { kind: 'choice', of: 'pores', from: Object.keys(PATTERNS), about: 'for pattern: which one' },
  file: { ...PICTURE, about: 'for stamp, and for pattern in the place of a pattern: a picture of heights, by its path in the project (.png, .jpg, .webp). Light goes out by the height; best is a .png of 16 bits. Where it is clear nothing is done' },
  ground: { kind: 'part', of: null, about: 'the grey of the picture that stays where it is: 0 for white on black, 0.5 for one that goes both ways, 1 for black on white; when left out what its rim has, and for pattern what most of it is' },
  size: { kind: 'length', of: null, about: 'for pattern: how wide one bump, scale or brick is, in metres; when left out a quarter of the radius. With file how wide the picture is, or as wide as the radius' },
  turn: { kind: 'turn', of: [0, 0, 0], single: true, about: 'for stamp and pattern: how it is turned where it lies, in degrees, to the left; a pattern can also be turned about x, y and z' },
  spacing: { kind: 'factor', of: null, min: 0.02, max: 50, about: 'for stamp along a path: how far one print is from the next, as a part of the radius; when left out they lie side by side' },
  follow: { kind: 'flag', of: true, about: 'for stamp along a path: what is up in the picture goes the way of the path; false leaves it upright' },
  scatter: { kind: 'factor', of: 0, max: 20, about: 'for stamp along a path: how far beside it prints land, as a part of the radius' },
  vary: { kind: 'part', of: 0, about: 'for stamp along a path: how much prints differ in size, turn and height' },
  seed: { kind: 'count', of: 1, min: 0, max: 99999, about: 'for pattern, scatter and vary: another number gives another one of the kind' },
}

export const begin = (of) => new Surface(of)

export function bodyOf(state) {
  const crease = state.of.crease ?? 40
  return state.body({ fresh: FRESH, crease: state.worked && crease !== 0 ? Math.max(crease, ROUND) : state.of.crease })
}

export const start = (state, said, options) => new Live(state, said, options)
export const dab = (live, to) => live.dab(to)
export const close = (live, isOver) => live.close(isOver)
export const goOn = (live, isOver) => live.goOn(isOver)
export const finish = (live) => live.finish()
export const cancel = (live) => live.cancel()

// grainAt is how long the edges are, in the mean, where the surface is nearest to a place: 0 where there is none. A brush
// wants four of them within its radius, and does hardly anything with two.
export function grainAt(state, place) {
  const hit = state.nearest(place)
  return hit ? hit.corners.reduce((sum, i) => sum + state.edgeNear(i), 0) / 3 : 0
}

// deepOf is how far a stroke goes into the body at the most: 0 for one that goes out, or that has no height.
export function deepOf({ brush, height, strength = 1, radius }) {
  if (!BRUSHES[brush].high) return 0
  const far = height ?? strength * BRUSHES[brush].usual * Math.max(...[radius].flat())
  return Math.max(0, brush === 'crease' ? far : -far)
}

// stroke does one that is written down. form true moves points and makes no others.
export function stroke(state, said, options = {}) {
  const live = new Live(state, said, options)
  const { p } = live
  const { holds } = BRUSHES[p.brush]
  try {
    if (!p.at && !p.path) throw new Error('at or path: where on the body it goes')
    if (p.at && p.path) throw new Error('at or path, and not both of them')
    if (holds) live.hold()
    else for (const [place, radius] of live.places()) live.lay(place, radius)
    live.close()
    if (!live.list.length) throw live.missed()
  } catch (error) {
    if (!live.anew) live.cancel()
    throw error
  }
  return { ...live.finish(), stroke: live.said }
}

// mostKept is up to which size detail can ride on a body: of what is larger than that there would be no form left beneath.
export const mostKept = (state) => KEEPS * Math.sqrt(state.area / Math.PI)

const OUT = new Float64Array(3)

// Live is a stroke as it goes on. Most brushes work so: each place of the brush says of each point how strongly it has it
// (f, from 0 to 1) and how far it would take it (d). A point then goes most * (the mean of all d, weighed by f), from where
// it was before the stroke. snake goes on from where the points are now, and grab, twist and grow take hold once.
class Live {
  constructor(state, said, { form = false, pictures = null, later = false, most = MOST } = {}) {
    this.state = state
    this.most = most
    this.full = false // whether the body has as many faces as it may, so that the mesh stays as it is from then on
    this.later = later
    this.said = readStrictly(STROKE, said)
    this.form = form
    const p = (this.p = filled(STROKE, this.said))
    const own = BRUSHES[p.brush]
    this.own = own
    this.radii = [p.radius].flat()
    if (this.radii.some((r) => r <= 0) && !own.moves) throw new Error('radius: a length in metres above 0')
    this.radii = this.radii.map((r) => Math.max(r, 1e-6))
    const strength = Math.min(own.most ?? Infinity, Math.max(own.least ?? -Infinity, p.strength))
    if (strength === 0 && !p.height) throw new Error('strength 0 does nothing')
    if (own.high && p.height === 0) throw new Error('height 0 does nothing: say how far it goes, in metres')
    this.much = strength * own.usual
    this.widest = own.high && !own.even && this.radii.length > 1 ? Math.max(...this.radii) : 0 // of a stroke that runs out where it gets thinner
    this.step = p.brush === 'smooth' ? STRIDE : STEP
    this.amount = p.brush === 'smooth' ? this.much : 1 // how much of its work a point has in its middle
    this.fall = FALLOFFS[p.falloff ?? own.falloff] ?? null
    // A grab along a path goes from its first place to its last.
    if (own.holds === 'by' && p.path && !p.by) Object.assign(p, { at: p.path[0], by: p.path.at(-1).map((n, k) => n - p.path[0][k]), path: null })
    if (own.holds === 'by' && !p.by && said.at) throw new Error('by: how far a grab moves what it holds, such as [0, 0.1, 0]')
    // What mirrors a place: one for each way to do so, itself first.
    const axes = [...new Set(p.mirror ?? [])].map((axis) => AXES.indexOf(axis)).sort()
    this.signs = axes.reduce((all, axis) => [...all, ...all.map((one) => one.map((n, k) => (k === axis ? -n : n)))], [[1, 1, 1]])
    this.axes = axes
    if (form && p.detail) throw new Error('detail: a form only moves the points that the body has')
    if (p.file && p.brush !== 'pattern' && !own.prints) throw new Error(`file: a picture is for stamp and pattern, and not for ${p.brush}`)
    this.relief = own.prints || p.file ? needHeights(reliefOf(pictureIn(pictures, p.file), { ground: p.ground, again: !own.prints }), p.file) : null
    this.size = p.size ?? least(this.radii[0] / (this.relief ? 1 : 4))
    // What presses a picture in asks for a mesh at each place by itself.
    this.fine = form ? 0 : (p.detail ?? (own.finer && !this.relief ? least((p.brush === 'snake' ? Math.max(...this.radii) : this.size) / 5) : 0))
    this.coarsest = this.fine // of what it was given in the end, where there was not room for that everywhere
    if (p.keep) this.riding = this.rides(p.keep)
    this.list = [] // the points that it has touched
    this.stirred = [] // and at its end all that it has moved, also those that only went along as the pair of another
    this.trail = [] // of a fold: the bits of the way that it went on the surface, on all its sides
    this.path = [] // where a hand has been, with how wide the brush was there
    this.least = null // the place that came nearest to the surface of those that missed it
    this.last = null
    this.faced = [] // where the surface looked where the brush was last, on each side of a mirror
    this.found = new Set() // the sides, by their number, on which there was something of the body for it
    const { layers, count } = state
    const add = (name, wide, data = new Float64Array(count * wide)) => layers.set(name, { wide, data })
    const { riding } = this
    add('was', 3, riding?.at ?? state.points.slice(0, count * 3))
    add('looks', 3, riding?.looks ?? state.normals.slice(0, count * 3))
    add('most', 1)
    if (!own.moves) {
      add('sum', 1)
      add('way', 3)
      if (riding) add('stood', 3, riding.was)
      state.still = riding ? 'stood' : 'was'
    }
    if (p.mask) add('mask', 1, maskOf(state, p.mask))
    state.pair(axes)
    if (p.brush === 'pattern') this.pattern = this.relief ? repeated(this.relief, this.size, p.turn) : patternOf(p.pattern, this.size, p.seed, turnsOf(p.turn).some((n) => n) ? turnOf(turnsOf(p.turn)) : null)
    if (p.way) this.way = wayOf(p.way)
    if (own.prints) this.stamp = new Stamp(this)
  }

  // rides has all that is smaller than a size ride on the form that the brush works on.
  rides(size) {
    const { state, p } = this
    if (this.own.finer) throw new Error(`keep is for ${KEEPERS.join(', ')}: a ${p.brush} brings fine detail itself`)
    if (p.detail) throw new Error('keep and detail: a stroke that keeps what is fine leaves the mesh as it is. Make it finer with a stroke before that, or with remesh')
    const most = mostKept(state)
    if (size > most) throw new Error(`keep: ${size} m is nearly as large as the body itself, of which nothing would be left to shape: say less than ${round5(most)} m`)
    return new Riding(state, size, this.axes)
  }

  // at is where the points are that the brush works on: those of the form where detail rides on it. floor is where it finds them:
  // mostly where they were before the stroke.
  get at() {
    return this.riding?.now ?? this.state.points
  }

  get floor() {
    if (!this.riding) return this.state.ground
    return this.state.still ? this.riding.at : this.riding.now
  }

  // onFloor is a place of the surface as the brush has it: right below, where detail rides on the form.
  onFloor({ at, corners, parts }) {
    if (!this.riding) return at
    const { floor } = this
    return [0, 1, 2].map((k) => corners.reduce((sum, i, n) => sum + floor[i * 3 + k] * parts[n], 0))
  }

  layer = (name) => this.state.layers.get(name)?.data

  // places are those of a path that is written down, each with its radius, as they are gone to one after the other.
  places() {
    const { p, radii } = this
    if (p.at) return [[p.at, radii[0]]]
    const known = p.path.map((at, i) => [...at, radii[Math.min(i, radii.length - 1)]])
    const line = p.curve && known.length > 2 ? through(known, { parts: 10, places: 3 }) : known
    return line.map(([x, y, z, r]) => [[x, y, z], Math.max(r, 1e-6)])
  }

  // ---- by hand

  dab(to) {
    const { own } = this
    const { at, radius, ...rest } = Array.isArray(to) ? { at: to } : to
    const before = this.list.length
    this.begins()
    if (own.holds) {
      if (!this.held) {
        const place = at?.map((n) => round5(n))
        if (!place) throw new Error('at: where it takes hold')
        this.said = { ...this.said, at: place }
        this.p.at = place
      }
      const said = readStrictly(Object.fromEntries(Object.keys(rest).map((key) => [key, STROKE[key]])), rest)
      Object.assign(this.p, said)
      Object.assign(this.said, said)
      if (own.holds === 'strength') this.much = this.p.strength * own.usual
      this.hold()
      return this.told()
    }
    const place = at.map(round5)
    const wide = radius === undefined ? this.radii[0] : Math.max(round5(radius), 1e-5)
    const last = this.path.at(-1)
    if (last && Math.hypot(...place.map((n, k) => n - last[0][k])) < wide * this.step * 0.6) return { points: [], faces: null }
    this.path.push([place, wide])
    this.lay(place, wide)
    return this.told(before)
  }

  // close does what is still to be done when a hand goes up, and tells it as a dab.
  close(isOver) {
    this.stamp?.end()
    this.begins()
    this.pressIn(isOver)
    this.meet()
    return this.told()
  }

  get waiting() {
    return this.stamp?.waiting ?? []
  }

  // goOn stops after each print where somebody waits to see it.
  goOn(isOver = null) {
    this.begins()
    this.pressIn(isOver)
    return this.told()
  }

  pressIn(isOver = null) {
    while (this.waiting.length && !isOver?.()) {
      this.stamp.goOn()
      if (isOver && !this.stamp.job) break
    }
  }

  // begins is asked before anything is done that told tells of. Of a print that is half pressed in nothing is told before it is all there.
  begins() {
    if (this.stamp?.job) return
    this.state.changed = []
    this.dirty = []
  }

  told() {
    if (this.stamp?.job) return { points: [], faces: null }
    const faces = this.state.changed
    this.state.changed = null
    return { points: this.dirty ?? [], faces: faces.length ? [...new Set(faces)] : null }
  }

  // record is the stroke as it goes in the file.
  record() {
    if (!this.path.length) return this.said
    const { at: _, path: _path, ...said } = this.said
    const radii = this.path.map(([, r]) => r)
    const radius = radii.every((r) => r === radii[0]) ? radii[0] : radii
    // What went by how wide the brush was at first is said, where the file would have it go by another width.
    if (this.own.finer && (Math.max(...radii) !== this.radii[0] || radii[0] !== this.radii[0])) {
      if (this.p.brush === 'pattern') said.size = this.size
      else if (!this.form && !this.stamp) said.detail = this.fine // a stamp asks for a mesh at each print by itself
    }
    if (this.path.length === 1) return { ...said, at: this.path[0][0], radius }
    return { ...said, path: this.path.map(([place]) => place), ...(this.path.length > 2 ? { curve: false } : {}), radius }
  }

  // ---- the way of the brush

  // lay goes on to a place, and works on the way there every so often.
  lay(place, r) {
    if (this.stamp) return this.stamp.go(place, r)
    const { last } = this
    const far = last ? Math.hypot(...place.map((n, k) => n - last.place[k])) : 0
    if (last && far < 1e-9) return
    const steps = last ? Math.max(1, Math.ceil(far / (Math.min(r, last.r) * this.step))) : 1
    if (steps > 5000) throw new Error(`a way of ${round5(far)} m is too long for a radius of ${round5(r)} m`)
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const at = last ? place.map((n, k) => last.place[k] + (n - last.place[k]) * t) : place
      const wide = last ? last.r + (r - last.r) * t : r
      if (this.own.moves) this.pull(at, wide)
      else if (this.p.brush === 'smooth') this.soften(at, wide)
      else this.press(at, wide)
    }
    this.last = { place, r }
  }

  // hits are where a place of the brush meets the surface, on each side that it is mirrored to: { at, from, near, sign },
  // where from is the place before this one on that side, and near the point that is nearest.
  hits(place, r) {
    const { signs } = this
    const out = []
    const before = this.met
    this.met = []
    signs.forEach((sign, g) => {
      const own = place.map((n, k) => n * sign[k])
      const hit = this.nearestTo(own, r, g)
      if (!hit || hit.far > r) {
        if (hit && (!this.least || hit.far < this.least.far)) this.least = { far: hit.far, place: own, near: hit.at, r }
        return
      }
      this.found.add(g)
      let at = this.onFloor(hit)
      // Where both sides are alike, the brush is in places that mirror one another to the last bit.
      if (g && this.met[0]) {
        const over = this.met[0].map((n, k) => n * sign[k])
        if (Math.hypot(...over.map((n, k) => n - at[k])) < r * 0.02) at = over
      }
      this.met[g] = at
      // In the middle both sides are one place, unless they go different ways from there.
      if (!this.way && !this.own.moves && out.some((one) => Math.hypot(...one.at.map((n, k) => n - at[k])) < r * 1e-6)) return
      this.faced[g] = hit.look
      out.push({ at, from: before?.[g] ?? at, near: this.nearOf(hit.corners, at), sign, parts: hit.parts, corners: hit.corners, look: hit.look })
    })
    return out
  }

  // nearestTo is the place of the surface that a place of the brush means on one side of a mirror. A mesh that was made finer goes round
  // where it was cut off straight, and a wall that is thinner than that has its inner side come to lie where the outer one was: the
  // stroke stays on the side where it is.
  nearestTo(place, r, g) {
    const { state } = this
    const seen = (hit) => hit && Object.assign(hit, { look: unit(state.areaOf(hit.face, state.ground)) })
    const hit = seen(state.nearest(place))
    const look = this.anew && this.faced[g]
    if (!hit || !look || hit.look[0] * look[0] + hit.look[1] * look[1] + hit.look[2] * look[2] > 0) return hit
    const same = seen(state.nearest(place, look))
    return same && same.far < r ? same : hit
  }

  // nearOf is which of some points is nearest to a place.
  nearOf(corners, at) {
    const { floor } = this
    return corners.reduce((best, i) => (farFrom(floor, i, at) < farFrom(floor, best, at) ? i : best))
  }

  missed() {
    const { least, state, p } = this
    if (this.full) return new Error(this.fullSay)
    const e = round5(state.edge)
    if (!least) return new Error(`the mesh is too coarse for a radius of ${round5(this.radii[0])} m: not one point of it lies under the brush, as its edges are some ${e} m long. remesh makes it finer, or detail under the brush alone`)
    const place = `[${least.place.map(round5).join(', ')}]`
    return Object.assign(new Error(`it touches nothing: ${p.at ? `its place ${place}` : `of its path the place that comes nearest, ${place},`} is ${round5(least.far)} m from the surface, which is nearest at [${least.near.map(round5).join(', ')}], and its radius is ${round5(least.r)} m`), { least })
  }

  // room is how many faces there may still be more.
  get room() {
    return Math.max(0, this.most - this.state.whole)
  }

  get fullSay() {
    const { detail } = this.p
    return detail ? `a detail of ${round5(detail)} m makes more than the ${LARGEST} faces of it that a body may have: say a larger one, or 0, which leaves the mesh as it is, with edges of ${round5(this.state.edge)} m` : `it has nearly the ${LARGEST} faces that a body may have, and no room for more: fewer make room again, or a larger detail with what is still to come`
  }

  // around are the points under the brush: those within r of the line from one place to the next that hang together with the
  // point nearest to it. far(x, y, z) is how far one is from that line; fars gets that of each.
  around({ near }, r, far, fars = null) {
    const { state, floor: at } = this
    const { corners, first, sides, owner, next, head, stamp } = state
    const mark = ++state.now
    const out = []
    const look = (i) => {
      if (stamp[i] === mark) return
      stamp[i] = mark
      const own = far(at[i * 3], at[i * 3 + 1], at[i * 3 + 2])
      if (!(own < r)) return
      out.push(i)
      fars?.push(own)
    }
    if (this.p.through) for (let i = 0; i < state.count; i++) state.gone[i] || look(i)
    else {
      look(near)
      // Of a coarse mesh the nearest point may lie outside while another of its face does not.
      if (!out.length) for (let c = head[near]; c >= 0; c = next[c]) for (let d = first[owner[c]], end = d + sides[owner[c]]; d < end; d++) look(corners[d])
    }
    for (let n = 0; n < out.length; n++) {
      for (let c = head[out[n]]; c >= 0; c = next[c]) {
        const f = owner[c]
        for (let d = first[f], end = d + sides[f]; d < end; d++) if (stamp[corners[d]] !== mark) look(corners[d])
      }
    }
    return out
  }

  // finer makes the mesh fit under the brush: as fine as `detail` there, and coarser bit by bit beyond it. isCoarser says whether
  // what is finer than that already gets as coarse as well. flat has edges count as long as they are on the ground: how fine a picture
  // is does not change where it goes up and down steeply.
  finer(hits, r, lines, { fine = this.fine, isCoarser = true, flat = false } = {}) {
    if (!fine || this.full) return
    this.coarsest = Math.max(this.coarsest, fine)
    const { state } = this
    const seeds = new Set()
    hits.forEach((hit, g) => {
      for (const i of this.around(hit, r, lines[g])) seeds.add(i)
      for (const i of hit.corners) seeds.add(i)
    })
    const want = (a, b) => {
      const at = state.ground
      const [i, j] = [a * 3, b * 3]
      const far = Math.sqrt(square(at[i] - at[j], at[i + 1] - at[j + 1], at[i + 2] - at[j + 2]))
      // A long one may pass right by the brush, and have its middle far from there.
      const looks = Math.min(LOOKS, Math.max(1, Math.ceil((far * 2) / r)))
      let over = Infinity
      for (let n = 0; n < looks; n++) {
        const t = (n + 0.5) / looks
        for (const line of lines) over = Math.min(over, line(at[i] * (1 - t) + at[j] * t, at[i + 1] * (1 - t) + at[j + 1] * t, at[i + 2] * (1 - t) + at[j + 2] * t) - r)
      }
      const steep = flat ? Math.max(1, farFrom(state.points, a, state.points.subarray(j, j + 3)) / Math.max(far, 1e-12)) : 1
      return (fine + Math.max(0, over) * (isCoarser ? 0.6 : 1)) * steep
    }
    const under = (i) => {
      const at = state.ground
      return lines.some((line) => line(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]) < r)
    }
    this.refit([...seeds], want, isCoarser ? under : null, fine)
    this.again(hits)
  }

  // again finds the points nearest to where the brush is anew: they may be other ones now.
  again(hits) {
    for (const hit of hits) {
      const { corners, parts } = this.state.nearest(hit.at, hit.look ?? null) ?? this.state.nearest(hit.at)
      Object.assign(hit, { corners, parts, near: this.nearOf(corners, hit.at) })
    }
  }

  // refit has the mesh be as fine as want says about some points, and answers which it has touched. refitting does it bit by bit.
  refit(...args) {
    return ran(this.refitting(...args))
  }

  refitting(seeds, want, coarser, least = this.fine) {
    return this.remade((skins) => fitting(this.state, seeds, want, { least, coarser, most: this.most, skins }))
  }

  // walling builds what stands on it steeply of rows (walls.js), bit by bit. place puts a new point where it has to be.
  walling(seeds, print, how) {
    return this.remade((skins) => walling(this.state, seeds, print, { ...how, skins, most: this.most }))
  }

  *remade(work) {
    const { state } = this
    if (!this.anew) {
      this.anew = true
      state.made.fill(0)
    }
    const { points, full } = yield* work([[() => state.points, () => state.normals], [() => this.layer('was'), () => this.layer('looks')]])
    // What is there stays: whoever has the stroke done says what is missing (fullSay).
    if (full) this.full = true
    state.turnAll(points)
    this.list = this.list.filter((i) => !state.gone[i])
    const known = new Set(this.list)
    const most = this.layer('most')
    for (const i of points) if (most[i] > 0 && !known.has(i)) this.list.push(i)
    if (this.dirty) for (const i of points) this.dirty.push(i)
    return points
  }

  // ---- those that go from where the surface was

  press(place, r) {
    const hits = this.hits(place, r)
    if (!hits.length) return
    const lines = hits.map(({ at, from }) => lineOf(from, at))
    const fine = this.fits(r, hits.length)
    this.finer(hits, r, lines, fine)
    const { p } = this
    const apart = this.relief ? (fine?.fine ?? this.fine) || grainAt(this.state, hits[0].at) : 0
    if (p.brush === 'crease' || p.brush === 'pinch') this.trail.push(...hits.map(({ at, from }) => [from, at]).filter(([a, b]) => farFrom(a, 0, b) > r * 1e-3))
    const { own, fall } = this
    const [was, looks, most, sum, way, mask] = ['was', 'looks', 'most', 'sum', 'way', 'mask'].map(this.layer)
    const high = own.plane ? (p.height ?? 0) : (p.height ?? null) === null ? this.much * r : this.widest ? p.height * (r / this.widest) : p.height
    const moved = []
    const sides = hits.map((hit, g) => {
      const list = this.around(hit, r, lines[g])
      const { sign, at: c } = hit
      const line = lines[g]
      const strong = new Float64Array(list.length)
      const n = [0, 0, 0]
      list.forEach((i, l) => {
        strong[l] = fall(Math.min(1, line(was[i * 3], was[i * 3 + 1], was[i * 3 + 2]) / r))
        for (let k = 0; k < 3; k++) n[k] += looks[i * 3 + k] * strong[l]
      })
      const N = this.way ? this.way.map((one, k) => one * sign[k]) : unit(n)
      const middle = own.plane ? middleUnder(list, (i, l) => strong[l] * faces(looks, i, N), was, c) : null
      const work = this.taking({ N, n: unit(n), c, line, high, middle, apart })
      list.forEach((i, l) => {
        let f = strong[l] * (p.through ? 1 : faces(looks, i, unit(n)))
        if (mask) f *= mask[i]
        strong[l] = f
        if (!(f > 1e-6)) return
        work(i, was, looks)
        if (!most[i]) this.list.push(i)
        most[i] = Math.max(most[i], f)
        sum[i] += f
        for (let k = 0; k < 3; k++) way[i * 3 + k] += OUT[k] * f
        moved.push(i)
      })
      return { list, strong }
    })
    if (sides.length > 1) this.join(sides, partingsOf(hits, r))
    this.ending = sides.length > 1 ? [sides, partingsOf(hits, r, true)] : null
    this.settleAt(moved)
    this.turned(moved)
  }

  // join has the sides of a mirror work together, and answers which points they have more strongly than before.
  join(sides, partings) {
    const most = this.layer('most')
    const { list, strong } = joined(sides, partings)
    return list.filter((i, l) => {
      const f = strong[l] * this.amount
      if (!(f > most[i])) return false
      most[i] = f
      return true
    })
  }

  // meet is what a brush still has to do where its way ends right beside the end of its other side: only now is it known that the two do
  // not run into one another there.
  meet() {
    const { ending } = this
    this.ending = null
    const moved = ending ? this.join(...ending) : []
    if (!moved.length) return
    this.settleAt(moved)
    this.turned(moved)
  }

  // fits is the mesh that a pattern asks for under a brush so wide, where nobody has said one, as far as there is room for it: a picture
  // only a finer one than there is, never a coarser. sides is on how many sides it is done.
  fits(r, sides) {
    const { relief, form, p, own, size } = this
    if (!own.finer && !relief || form || p.detail !== null) return undefined
    const room = this.room / sides
    if (room < FEWEST * 2) this.full = true
    if (this.full) return { fine: 0 }
    const faces = Math.max(FEWEST, room * SHARE)
    const by = (many) => r * Math.sqrt((Math.PI * EACH) / many)
    if (!relief) return { fine: Math.max(this.fine, least(by(faces))) }
    return { fine: least(Math.max(relief.leastFor(TILE) * size, by(Math.min(DAB, faces)))), isCoarser: false, flat: true }
  }

  // settleAt puts points where all that the brush did to them has them be.
  settleAt(list) {
    const { at: points } = this
    const [was, most, sum, way] = ['was', 'most', 'sum', 'way'].map(this.layer)
    for (const i of list) {
      const part = sum[i] ? most[i] / sum[i] : 0
      for (let k = i * 3; k < i * 3 + 3; k++) points[k] = was[k] + way[k] * part
    }
  }

  // turned has the points round some that have moved look where they do now.
  turned(list) {
    const { state, dirty, riding } = this
    if (riding) {
      list = riding.put(list)
      if (!state.still) {
        // Placed first: which point mirrors which is found where they are now.
        for (const i of list) state.place(i)
        this.alike(list)
      }
    }
    const all = state.turnAll(list)
    if (dirty) for (const i of all) dirty.push(i)
  }

  // taking is what a brush does to a point: it writes into OUT how far it takes it.
  taking({ N, n, c, line, high, middle, apart }) {
    const { p, much, pattern, axes } = this
    const along = (i, was, from) => (was[i * 3] - from[0]) * N[0] + (was[i * 3 + 1] - from[1]) * N[1] + (was[i * 3 + 2] - from[2]) * N[2]
    const go = (far) => {
      for (let k = 0; k < 3; k++) OUT[k] = N[k] * far
    }
    // together draws a point toward the line of the stroke, and not up or down.
    const together = (i, was, part) => {
      const [x, y, z] = [was[i * 3], was[i * 3 + 1], was[i * 3 + 2]]
      const q = line.at(x, y, z)
      const off = [q[0] - x, q[1] - y, q[2] - z]
      const up = off[0] * n[0] + off[1] * n[1] + off[2] * n[2]
      for (let k = 0; k < 3; k++) OUT[k] += (off[k] - n[k] * up) * part
    }
    const plane = (which) => (i, was) => {
      const off = along(i, was, middle) - high
      go(which(off) ? -off * much : 0)
    }
    return {
      draw: () => go(high),
      layer: () => go(high),
      inflate: (i, was, looks) => {
        if (this.way) return go(high)
        for (let k = 0; k < 3; k++) OUT[k] = looks[i * 3 + k] * high
      },
      clay: (i, was) => {
        const up = along(i, was, c) * Math.sign(high)
        const size = Math.abs(high)
        go(Math.min(Math.max(size - up, 0), size * 2) * Math.sign(high))
      },
      crease: (i, was) => {
        go(-high)
        together(i, was, high > 0 ? 0.55 : 0.4)
      },
      pinch: (i, was) => {
        OUT.fill(0)
        together(i, was, much)
      },
      flatten: plane(() => true),
      scrape: plane((off) => off > 0),
      fill: plane((off) => off < 0),
      pattern: (i, was, looks) => {
        // On the side across it is the same pattern, seen in the mirror.
        const side = [0, 1, 2].map((k) => (axes.includes(k) && was[i * 3 + k] < 0 ? -1 : 1))
        const [x, y, z] = side.map((one, k) => was[i * 3 + k] * one)
        const far = pattern(x, y, z, side.map((one, k) => looks[i * 3 + k] * one), apart) * high
        if (this.way) return go(far)
        for (let k = 0; k < 3; k++) OUT[k] = looks[i * 3 + k] * far
      },
    }[p.brush]
  }

  // ---- those that take hold once

  hold() {
    const { state, p, own, fall, signs } = this
    const r = this.radii[0]
    if (!this.held) {
      const places = this.places()
      this.held = signs.flatMap((sign, g) => {
        const line = places.map(([place]) => place.map((n, k) => n * sign[k]))
        if (g && p.brush === 'grow' && line.every((at, i) => Math.hypot(...at.map((n, k) => n - places[i][0][k])) < r * 1e-6)) return this.found.add(g), []
        return [{ sign, line, g }]
      })
      const [first] = this.held
      // What is grabbed is on the surface; what is turned or grown may have its middle within the body.
      for (const one of this.held) {
        const hits = one.line.map((at) => state.nearest(at)).map((hit) => ({ ...hit, on: this.onFloor(hit) }))
        const near = hits.reduce((a, b) => (b.far < a.far ? b : a))
        if (near.far > r) {
          if (!this.least || near.far < this.least.far) this.least = { far: near.far, place: one.line[hits.indexOf(near)], near: near.at, r }
          continue
        }
        this.found.add(one.g)
        one.hit = { at: near.on, near: this.nearOf(near.corners, near.on), corners: near.corners, look: unit(state.areaOf(near.face, state.ground)) }
        if (own.holds === 'by') one.line = one === first ? hits.map(({ on }) => on) : first.line.map((at) => at.map((n, k) => n * one.sign[k]))
        else if (this.riding) one.line = one.line.map((at, i) => at.map((n, k) => n + hits[i].on[k] - hits[i].at[k]))
        one.far = lineOf(...(one.line.length === 1 ? [one.line[0], one.line[0]] : one.line))
      }
      this.held = this.held.filter(({ hit }) => hit)
      if (!this.held.length) return
      this.finer(this.held.map(({ hit }) => hit), r, this.held.map(({ far }) => far))
      const [was, looks, most, mask] = ['was', 'looks', 'most', 'mask'].map(this.layer)
      for (const one of this.held) {
        one.list = this.around(one.hit, r, one.far)
        one.strong = one.list.map((i) => fall(Math.min(1, one.far(was[i * 3], was[i * 3 + 1], was[i * 3 + 2]) / r)) * (mask ? mask[i] : 1))
        const n = [0, 0, 0]
        one.list.forEach((i, l) => looks.subarray(i * 3, i * 3 + 3).forEach((look, k) => (n[k] += look * one.strong[l])))
        one.N = this.way ? this.way.map((way, k) => way * one.sign[k]) : unit(n)
        one.list.forEach((i, l) => {
          if (one.strong[l] > 0 && !most[i]) this.list.push(i)
          most[i] = Math.max(most[i], one.strong[l])
        })
      }
    }
    if (!this.held.length) return
    this.dirty = this.dirty && []
    this.taken()
    this.turned(this.list)
  }

  // taken puts what is held where the hand has it now.
  taken() {
    const { p, much, held, at: points } = this
    const [was, sum, way] = ['was', 'sum', 'way'].map(this.layer)
    for (const i of this.list) {
      sum[i] = 0
      way.fill(0, i * 3, i * 3 + 3)
    }
    if (p.brush === 'grab') this.drag()
    else for (const { sign, list, strong, N, far } of held) {
      // Across a mirror a turn goes the other way round.
      const hand = sign[0] * sign[1] * sign[2]
      list.forEach((i, l) => {
        const f = strong[l]
        if (!f) return
        const at = [was[i * 3], was[i * 3 + 1], was[i * 3 + 2]]
        const c = far.at(...at)
        const off = at.map((n, k) => n - c[k])
        const to = p.brush === 'grow' ? off.map((n) => n * (1 + Math.max(much * f, -0.95))) : spin(turnAbout(N, p.angle * f * hand), off)
        sum[i] += f
        for (let k = 0; k < 3; k++) way[i * 3 + k] += (to[k] - off[k]) * f
      })
    }
    for (const i of this.list) for (let k = 0; k < 3; k++) points[i * 3 + k] = was[i * 3 + k] + (sum[i] ? way[i * 3 + k] / sum[i] : 0)
  }

  // drag is what a grab does (drag.js): on a long way it comes to points that it did not hold at first.
  drag() {
    const { p, held, fall } = this
    const [was, looks, most, sum, way, mask] = ['was', 'looks', 'most', 'sum', 'way', 'mask'].map(this.layer)
    const r = this.radii[0]
    const sides = held.map(({ line, list, strong, hit, sign }) => ({ at: line[0], by: (p.by ?? [0, 0, 0]).map((n, k) => n * sign[k]), list, strong, hit }))
    const reach = ({ hit }, from, to) => this.around(hit, r, lineOf(from, to))
    const { ids, by, much } = dragged(sides, { was, looks, fall, r, mask, axes: this.axes, reach })
    ids.forEach((i, n) => {
      if (!most[i]) this.list.push(i)
      if (much[n] > most[i]) most[i] = much[n]
      sum[i] = 1
      for (let k = 0; k < 3; k++) way[i * 3 + k] = by[n * 3 + k]
    })
  }

  // ---- those that go on from where it is

  // soften takes each point toward where it lies once what is small under the brush is smoothed out. It is found from where the surface
  // was before the stroke: smoothed again at each place, on top of the place before, the way would show a dot for each of them.
  soften(place, r) {
    const { state, fall, riding } = this
    const hits = this.hits(place, r)
    if (!hits.length) return
    const lines = hits.map(({ at, from }) => lineOf(from, at))
    this.finer(hits, r, lines)
    const [was, most, sum, way, mask] = ['was', 'most', 'sum', 'way', 'mask'].map(this.layer)
    const sides = hits.map((hit, g) => {
      const fars = []
      const list = this.around(hit, r, lines[g], fars)
      return { list, fars, strong: fars.map((far, l) => fall(far / r) * (mask ? mask[list[l]] : 1)) }
    })
    const { list, strong } = sides.length > 1 ? joined(sides, partingsOf(hits, r)) : sides[0]
    this.ending = sides.length > 1 ? [sides, partingsOf(hits, r, true)] : null
    // A falloff that ends or begins at once would show the places again, were the mean weighed by it.
    const near = fall === FALLOFFS.soft ? strong : nearest(sides, list).map((far) => FALLOFFS.soft(far / r))
    // Where detail rides on a form that is found from the form as it was smoothed: right beneath the points it is ragged about each print.
    const from = riding?.base ?? was
    const smooth = melted(state, list, BENDS * r, from)
    const moved = []
    list.forEach((i, l) => {
      const f = strong[l]
      if (!(f > 1e-6)) return
      if (!most[i]) this.list.push(i)
      most[i] = Math.max(most[i], f * this.amount)
      sum[i] += near[l]
      for (let k = 0; k < 3; k++) OUT[k] = smooth[l * 3 + k] - from[i * 3 + k]
      if (riding) {
        // Along itself it stays where it is: what rides on it would be drawn together.
        const { looks } = riding
        const out = OUT[0] * looks[i * 3] + OUT[1] * looks[i * 3 + 1] + OUT[2] * looks[i * 3 + 2]
        for (let k = 0; k < 3; k++) OUT[k] = looks[i * 3 + k] * out
      }
      for (let k = 0; k < 3; k++) way[i * 3 + k] += OUT[k] * near[l]
      moved.push(i)
    })
    this.settleAt(moved)
    this.turned(moved)
  }

  // pull goes on with a horn: it takes what is at its tip along.
  pull(place, r) {
    const { state, fall } = this
    if (!this.tips) {
      const hits = this.hits(place, r)
      if (!hits.length) return
      this.tips = hits.map((hit) => ({ ...hit, r, way: null, root: hit.at, look: unit([0, 1, 2].map((k) => hit.corners.reduce((sum, i, n) => sum + state.normals[i * 3 + k] * hit.parts[n], 0))) }))
      this.place0 = place
      this.finer(hits, r, hits.map(({ at }) => lineOf(at, at)))
      return
    }
    const [most, mask] = ['most', 'mask'].map(this.layer)
    const at = state.points
    const go = new Map()
    for (const tip of this.tips) {
      const to = this.outOf(tip, place.map((n, k) => n * tip.sign[k]), r)
      const by = to.map((n, k) => n - tip.at[k])
      const far = Math.hypot(...by)
      if (!(far > 1e-9)) continue
      // It begins where the path has come out of the body: a place within it, or on it, has no way out of it yet.
      if (!tip.way && far < r && by[0] * tip.look[0] + by[1] * tip.look[1] + by[2] * tip.look[2] < r * RISE) continue
      const way = by.map((n) => n / far)
      const turn = turnBetween(tip.way ?? tip.look, way)
      const hit = state.nearest(tip.at)
      const near = hit.corners.reduce((best, i) => (farFrom(at, i, tip.at) < farFrom(at, best, tip.at) ? i : best))
      const line = lineOf(tip.at, tip.at)
      const wide = tip.r * 1.15
      const grown = r / tip.r
      for (const i of this.around({ near }, wide, line)) {
        const p = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]
        const f = fall(Math.min(1, line(...p) / wide)) * (mask ? mask[i] : 1)
        if (!(f > 1e-6)) continue
        const off = p.map((n, k) => n - tip.at[k])
        const now = rounded(spin(turn, off).map((n) => n * grown), way, r).map((n, k) => n + to[k])
        const one = go.get(i) ?? go.set(i, [0, 0, 0, 0, 0]).get(i)
        one[3] += f
        one[4] = Math.max(one[4], f)
        for (let k = 0; k < 3; k++) one[k] += (now[k] - p[k]) * f
      }
      Object.assign(tip, { at: to, r, way })
    }
    const moved = [...go.keys()]
    for (const [i, one] of go) {
      if (!most[i]) this.list.push(i)
      most[i] = Math.max(most[i], one[4])
      for (let k = 0; k < 3; k++) at[i * 3 + k] += (one[k] / one[3]) * one[4]
    }
    for (const i of moved) state.place(i)
    this.alike(moved)
    this.turned(moved)
    if (!this.fine || this.full) return
    const lines = this.tips.map((tip) => lineOf(tip.at, tip.at))
    // The tip of a horn is finer than its foot.
    const fine = Math.min(this.fine, Math.max(r / 3, this.fine / 6))
    const want = (a, b) => {
      let over = Infinity
      const middle = [0, 1, 2].map((k) => (state.points[a * 3 + k] + state.points[b * 3 + k]) / 2)
      for (const line of lines) over = Math.min(over, line(...middle))
      return fine + Math.max(0, over - r * 2) * 0.6
    }
    this.refit(moved, want, (i) => lines.some((line) => line(state.points[i * 3], state.points[i * 3 + 1], state.points[i * 3 + 2]) < r), fine)
  }

  // outOf is a place of a horn's path as the horn goes to it: one that lies flat beside where it began is raised, so that it
  // comes out of the body before it bends over, and does not run along in it.
  outOf({ root, look }, place, r) {
    const off = place.map((n, k) => n - root[k])
    const up = off[0] * look[0] + off[1] * look[1] + off[2] * look[2]
    const aside = Math.hypot(...off.map((n, k) => n - look[k] * up))
    const more = Math.min(aside, r * 1.2) * LEAN - up
    return more > 0 ? place.map((n, k) => n + look[k] * more) : place
  }

  // alike has points that mirror one another do so to the last bit. Where the two sides are not the same, pores for one, some points
  // have another one across by chance, and that has gone elsewhere: those stay beside the points that they were beside, and are no pair any
  // more. What is cut between them on one side would else go to the other, far from its own edge, and each such edge would be cut again.
  // It answers the points that it has put where their pair says.
  alike(list) {
    const { state, axes } = this
    const at = state.points
    const put = []
    this.isEven ??= axes.every((axis) => isSameAcross(state, axis))
    const most = this.isEven ? Infinity : (state.edge * CHANCE) ** 2
    for (const axis of axes) {
      for (const i of list) {
        const j = state.twin(axis, i)
        if (j === i) at[i * 3 + axis] = 0
        if (j === i || j < 0) continue
        // The brush may have come to one of them alone, by a hair at its rim.
        const [from, to] = at[i * 3 + axis] > at[j * 3 + axis] ? [i, j] : [j, i]
        const over = [0, 1, 2].map((k) => (k === axis ? -at[from * 3 + k] : at[from * 3 + k]))
        if (farFrom(at, to, over) ** 2 <= most) {
          at.set(over, to * 3)
          put.push(to)
        } else state.apart(axis, i, j)
      }
    }
    return put
  }

  // ---- its end

  finish() {
    const { state, own, riding } = this
    // Not by close: who calls this may be noting which faces change (live.js), and that would begin anew.
    this.stamp?.end()
    this.pressIn()
    this.meet()
    if (this.list.length) state.worked = true
    // What was stretched is made as fine as all under the brush.
    const { coarsest } = this
    if (this.fine && this.list.length && !own.moves && !this.full) this.refit(this.list.slice(), (a, b) => (this.layer('most')[a] > 0 && this.layer('most')[b] > 0 ? coarsest : 0), null, coarsest)
    if (this.trail.length) this.even(this.list.filter((i) => !state.gone[i]))
    const live = riding ? this.across(riding.list) : this.list.filter((i) => !state.gone[i])
    this.stirred = state.still || riding ? [...live, ...this.alike(live)] : live
    const was = riding?.was ?? this.layer('was')
    const moved = { far: 0, from: null, to: null }
    for (const i of live) {
      const far = farFrom(state.points, i, was.subarray(i * 3, i * 3 + 3))
      if (far > moved.far) Object.assign(moved, { far, from: Array.from(was.subarray(i * 3, i * 3 + 3)), to: Array.from(state.points.subarray(i * 3, i * 3 + 3)) })
    }
    const anew = !!this.anew
    const lacks = this.stamp ? this.stamp.lacks : this.relief && live.length && !this.form ? this.lacksIn(live) : null
    const alone = this.signs.length - this.found.size // the sides of its mirror where nothing is
    this.leave()
    state.settle()
    return { moved, touched: live.length, stroke: this.record(), anew, ...(this.stamp ? { prints: this.stamp.count } : {}), ...(lacks ? { lacks } : {}), ...(alone ? { alone } : {}), ...(this.full ? { full: this.fullSay, left: this.stamp?.missed ?? 0 } : {}) }
  }

  // lacksIn is what of the picture of a pattern does not come through on some points, by how long the edges are between them: see lackOf.
  lacksIn(list) {
    const { state, relief, size } = this
    const step = Math.ceil(list.length / LOOKED)
    const some = list.filter((_, n) => n % step === 0)
    const edge = some.reduce((sum, i) => sum + state.edgeNear(i, state.ground), 0) / some.length
    return lackOf(relief, { file: this.p.file, lost: relief.lost(edge / size), edge, wide: size, area: list.length * edge ** 2 * EVERY })
  }

  // across are some points with those that mirror them.
  across(list) {
    const { state, axes } = this
    const out = new Set(list)
    for (const axis of axes) for (const i of [...out]) {
      const j = state.twin(axis, i)
      if (j >= 0) out.add(j)
    }
    return [...out]
  }

  // even takes out of a fold what goes up and down along it: its points lie by chance a little beside the line of the stroke,
  // so that its ground and its rims would be ragged. Each goes toward those before and behind it on that way, and only across
  // the way, so that the fold stays as deep and as sharp as it is.
  even(list) {
    const { state, trail, at } = this
    const { head, next, owner, corners, first, sides } = state
    const most = this.layer('most')
    const ways = list.map((i) => {
      let [least, way] = [Infinity, null]
      for (const [a, b] of trail) {
        const far = (at[i * 3] - (a[0] + b[0]) / 2) ** 2 + (at[i * 3 + 1] - (a[1] + b[1]) / 2) ** 2 + (at[i * 3 + 2] - (a[2] + b[2]) / 2) ** 2
        if (far < least) [least, way] = [far, [b[0] - a[0], b[1] - a[1], b[2] - a[2]]]
      }
      return unit(way)
    })
    const to = new Float64Array(list.length * 3)
    for (let turn = 0; turn < EVEN; turn++) {
      list.forEach((i, l) => {
        const [x, y, z] = ways[l]
        const sum = [0, 0, 0, 0]
        for (let c = head[i]; c >= 0; c = next[c]) {
          const f = owner[c]
          for (const step of [1, sides[f] - 1]) {
            const j = corners[first[f] + ((c - first[f] + step) % sides[f])] * 3
            const off = [at[j] - at[i * 3], at[j + 1] - at[i * 3 + 1], at[j + 2] - at[i * 3 + 2]]
            const along = off[0] * x + off[1] * y + off[2] * z
            const long = Math.hypot(...off)
            if (!(long > 1e-12)) continue
            const w = (along / long) ** 8
            sum[0] += (off[0] - x * along) * w
            sum[1] += (off[1] - y * along) * w
            sum[2] += (off[2] - z * along) * w
            sum[3] += w
          }
        }
        const part = sum[3] > 1e-3 ? Math.min(1, most[i] * 3) * 0.6 / sum[3] : 0
        for (let k = 0; k < 3; k++) to[l * 3 + k] = at[i * 3 + k] + sum[k] * part
      })
      list.forEach((i, l) => {
        for (let k = 0; k < 3; k++) at[i * 3 + k] = to[l * 3 + k]
      })
    }
    for (const i of list) state.place(i)
    this.turned(list)
  }

  cancel() {
    const { state } = this
    if (this.anew) throw new Error('it has made other faces: begin again with the body')
    state.points.set(this.riding?.was ?? this.layer('was'))
    this.leave()
    state.lookAnew()
  }

  leave() {
    const { state } = this
    for (const name of ['was', 'looks', 'most', 'sum', 'way', 'mask', 'stood', 'spots', 'fars', 'ways']) state.layers.delete(name)
    state.still = null
    state.twins = null
  }
}

// ---- sums ----------------------------------------------------------------------------------------------------

const round5 = (n) => Math.round(n * 1e5) / 1e5 || 0
const least = (n) => Math.max(round5(n), 1e-5)
const farFrom = (at, i, p) => Math.hypot(at[i * 3] - p[0], at[i * 3 + 1] - p[1], at[i * 3 + 2] - p[2])
const unit = (v) => {
  const size = Math.hypot(...v)
  return size > 1e-12 ? v.map((n) => n / size) : [0, 1, 0]
}

// turnsOf is a turn about x, y and z: a number alone is one about z, as it looks from the front.
const turnsOf = (turn) => (typeof turn === 'number' ? [0, 0, turn] : turn)

// faces is how much a point looks the way of the brush: 1 for one that does, 0 for the other side of a thin thing.
function faces(looks, i, n) {
  const to = looks[i * 3] * n[0] + looks[i * 3 + 1] * n[1] + looks[i * 3 + 2] * n[2]
  return 1 - fade((to + 0.15) / 0.4)
}

// rounded has the tip of a horn become a half ball of its radius, bit by bit as it goes on, and what is just behind it
// as thick as that. off is told from the middle of the tip, way is where it goes.
function rounded(off, way, r) {
  const up = off[0] * way[0] + off[1] * way[1] + off[2] * way[2]
  const side = off.map((n, k) => n - way[k] * up)
  const wide = Math.hypot(...side)
  const top = up > -r * 0.6 && wide < r ? up + (Math.sqrt(r * r - wide * wide) - up) * 0.3 * (1 - fade((up / r + 0.6) / 0.5)) : up
  const thick = wide > 1e-12 ? 1 + (r / wide - 1) * 0.3 * (1 - fade((wide / r - 0.5) / 0.4)) : 1
  return side.map((n, k) => n * thick + way[k] * top)
}

// bothOf is how strongly two sides of a mirror have a point together. The stronger one alone would leave a crease in the middle, where
// the one takes over from the other. parting says how far they are two: where they are in one place they count once.
const bothOf = (a, b, parting) => Math.max(a, b) + parting * (Math.min(a, b) - a * b)

// joined are the points that any side has, with how strongly all of them have each.
function joined(sides, partings) {
  const all = new Map()
  sides.forEach(({ list, strong }, g) => list.forEach((i, l) => all.set(i, bothOf(all.get(i) ?? 0, strong[l], partings[g]))))
  return { list: [...all.keys()], strong: [...all.values()] }
}

// nearest is how near any side came to each of the points that they have.
function nearest(sides, all) {
  const out = new Map()
  for (const { list, fars } of sides) list.forEach((i, l) => out.set(i, Math.min(out.get(i) ?? Infinity, fars[l])))
  return all.map((i) => out.get(i))
}

// partingsOf are how far each side of a mirror is a brush of its own: 0 where it is in the place of another one before it. On the way
// it counts how far it is aside of where that one goes: two that run into one another are one stroke through the middle, which is
// no wider there. At the end of the way (isEnd) it counts how far they are apart.
function partingsOf(hits, r, isEnd = false) {
  return hits.map(({ at }, g) => fade(1 - Math.min(...hits.slice(0, g).map((one) => (isEnd ? farFrom(at, 0, one.at) : asideOf(at, one)))) / (r * PARTS)))
}

// asideOf is how far a place is from the line on which a brush goes, or from the brush where it has not gone anywhere yet.
function asideOf(place, { from, at }) {
  const way = at.map((n, k) => n - from[k])
  const off = place.map((n, k) => n - at[k])
  const long = square(...way)
  const along = long > 1e-24 ? off[0] * way[0] + off[1] * way[1] + off[2] * way[2] : 0
  return Math.sqrt(Math.max(0, square(...off) - (along * along) / (long || 1)))
}

// lineOf gives how far a place is from the line through some others, as a function; its at() is the place of the line
// that is nearest.
function lineOf(...places) {
  const parts = places.slice(1).map((b, i) => {
    const a = places[i]
    const d = b.map((n, k) => n - a[k])
    return { a, d, long: d[0] * d[0] + d[1] * d[1] + d[2] * d[2] }
  })
  const near = [0, 0, 0]
  const line = (x, y, z) => {
    let least = Infinity
    for (const { a, d, long } of parts) {
      const t = long > 1e-24 ? Math.min(1, Math.max(0, ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / long)) : 0
      const [px, py, pz] = [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]
      const far = square(x - px, y - py, z - pz)
      if (far >= least) continue
      least = far
      near[0] = px
      near[1] = py
      near[2] = pz
    }
    return Math.sqrt(least)
  }
  line.at = (x, y, z) => (line(x, y, z), near.slice())
  return line
}
const square = (x, y, z) => x * x + y * y + z * z

// middleUnder is the middle of some points, each counted as strongly as `of` says, and `c` where none counts.
function middleUnder(list, of, was, c) {
  const middle = [0, 0, 0]
  let all = 0
  list.forEach((i, l) => {
    const f = of(i, l)
    for (let k = 0; k < 3; k++) middle[k] += was[i * 3 + k] * f
    all += f
  })
  return middle.map((n, k) => (all ? n / all : c[k]))
}

// isSameAcross says whether each point of a body has another one across the middle.
function isSameAcross(state, axis) {
  for (let i = 0; i < state.count; i++) if (!state.gone[i] && state.twin(axis, i) < 0) return false
  return true
}

// maskOf is how strongly the brush may work at each point. A name alone is that of a mark where there is one.
function maskOf(state, choice) {
  const name = Object.keys(choice).length === 1 ? (choice.mark ?? choice.tag) : null
  const own = typeof name === 'string' && state.layers.get(`mark ${name}`)
  if (own) return own.data.slice(0, state.count)
  // All but a mark is what a mask painted by hand says: that needs no look at the whole body either.
  const { not } = choice
  const less = not && Object.keys(choice).length === 1 && Object.keys(not).length === 1 && typeof not.mark === 'string' && state.layers.get(`mark ${not.mark}`)
  if (less) {
    const left = less.data.slice(0, state.count).map((n) => 1 - n)
    if (left.some((n) => n > 0)) return left
  }
  if (choice.mark && !own) throw new Error(`mask: there is no mark called ${[choice.mark].flat().join(', ')} on it${marksSay(state)}`)
  const out = pointsOf(state.body(), choice)
  if (!out.some((n) => n > 0)) throw new Error(`mask: it finds nothing on the body${marksSay(state)}`)
  return out
}
const marksSay = ({ layers }) => {
  const names = [...layers.keys()].filter((name) => name.startsWith('mark ')).map((name) => name.slice(5))
  return names.length ? `: its marks are ${names.join(', ')}` : ', which has no marks'
}

// faired gives where some points go when all that is smaller than `size` is smoothed out, with those round them held: the
// heat of a surface that cools for a while. The mesh may be fine or coarse, it comes to about the same.
export function faired(state, list, size, times = SMOOTHEST, points = state.points) {
  const { start, beside, heat, most, places } = besideOf(state, list, size, points)
  let now = places
  let old = now.slice()
  let to = now.slice()
  const own = now.slice()
  const reach = most / (1 + most)
  let step = 1
  const rounds = Math.min(times, Math.ceil(2.2 * Math.sqrt(most)) + 3)
  for (let round = 0; round < rounds; round++) {
    // Chebyshev's way: each round goes a little beyond where it would, so that a wide smoothing needs few of them.
    step = round === 0 ? 1 : round === 1 ? 1 / (1 - (reach * reach) / 2) : 1 / (1 - (reach * reach * step) / 4)
    cooled({ start, near: beside, heat, own, step, now, old, to })
    ;[old, now, to] = [now, to, old]
  }
  return now
}

// besideOf is whom each of some points has beside it, how much heat goes to them (most is what the finest place of the mesh has),
// and where they are, with those that are held behind them.
function besideOf(state, list, size, points) {
  const { corners, head, next, rim } = state
  const slot = slots(state)
  const n = list.length
  list.forEach((i, l) => (slot[i] = l))
  // Whom each has beside it, by where its three numbers begin: those that move by their place in the list, and those that are
  // held behind them.
  const held = []
  const start = new Int32Array(n + 1)
  const near = []
  const heat = new Float64Array(n)
  let most = 0
  for (let l = 0; l < n; l++) {
    const i = list[l]
    let long = 0
    const from = near.length
    const take = (j) => {
      if (slot[j] < 0) slot[j] = n + held.push(j) - 1
      near.push(slot[j] * 3)
      long += square(points[i * 3] - points[j * 3], points[i * 3 + 1] - points[j * 3 + 1], points[i * 3 + 2] - points[j * 3 + 2])
    }
    for (let c = head[i]; c >= 0; c = next[c]) {
      const j = corners[state.after(c)]
      if (!rim[i]) take(j)
      else {
        // The rim of an open body goes along itself.
        if (rim[j] && state.edgeAt(j, i) < 0) take(j)
        const b = corners[state.before(c)]
        if (rim[b] && state.edgeAt(i, b) < 0) take(b)
      }
    }
    start[l + 1] = near.length
    const many = near.length - from
    heat[l] = many ? (size * size * 2) / Math.max(long / many, 1e-30) : 0
    if (heat[l] > most) most = heat[l]
  }
  const places = new Float64Array((n + held.length) * 3)
  for (const some of [list, held]) {
    for (const i of some) {
      for (let k = 0; k < 3; k++) places[slot[i] * 3 + k] = points[i * 3 + k]
      slot[i] = -1
    }
  }
  return { start, beside: Int32Array.from(near), heat, most, places }
}

// cooled is one round of that. It has a function of its own, and the points with four neighbours, as nearly all have, are
// written out: so a program has it at its quickest after the first few.
function cooled({ start, near, heat, own, step, now, old, to }) {
  for (let l = 0; l < heat.length; l++) {
    const from = start[l]
    const end = start[l + 1]
    let x = 0
    let y = 0
    let z = 0
    if (end - from === 4) {
      const a = near[from]
      const b = near[from + 1]
      const c = near[from + 2]
      const d = near[from + 3]
      x = 0 + now[a] + now[b] + now[c] + now[d]
      y = 0 + now[a + 1] + now[b + 1] + now[c + 1] + now[d + 1]
      z = 0 + now[a + 2] + now[b + 2] + now[c + 2] + now[d + 2]
    } else {
      for (let e = from; e < end; e++) {
        const o = near[e]
        x += now[o]
        y += now[o + 1]
        z += now[o + 2]
      }
    }
    const h = heat[l]
    const k = end > from ? h / (end - from) : 0
    const o = l * 3
    to[o] = step * ((own[o] + x * k) / (1 + h) - old[o]) + old[o]
    to[o + 1] = step * ((own[o + 1] + y * k) / (1 + h) - old[o + 1]) + old[o + 1]
    to[o + 2] = step * ((own[o + 2] + z * k) / (1 + h) - old[o + 2]) + old[o + 2]
  }
}

// melted is what the smoothing brush does: as faired, but it goes by the time that the heat takes, and not by one long step. So less
// is left of what is small, and where the mesh is so fine that the rounds do not suffice, nothing comes out turned round, a pit
// where a bump was: the smoothing is a little narrower there, and no more.
function melted(state, list, size, points) {
  const { start, beside, heat, most, places } = besideOf(state, list, size, points)
  if (!(most > 0)) return places
  const parts = roundsOf(most, Math.min(ROUNDS, Math.ceil(1.8 * Math.sqrt(most)) + 3))
  const share = heat.map((h) => h / most)
  // The sum of all rounds, each with its part, is reckoned from the last one back, as Clenshaw does it.
  let [old, now, to] = [1, 2, 3].map(() => new Float64Array(places.length))
  for (let round = parts.length - 1; round >= 0; round--) {
    spread({ start, near: beside, share, own: places, part: parts[round], gain: round ? 2 : 1, now, old, to })
    ;[old, now, to] = [now, to, old]
  }
  return now
}

// roundsOf is how much of each round goes into a surface that has cooled for so long: the numbers of Bessel, by Miller's way from the
// last one down, so that they fade out toward it. Together they are 1.
function roundsOf(long, times) {
  const parts = new Float64Array(times + 2)
  parts[times] = 1
  for (let k = times; k > 0; k--) parts[k - 1] = parts[k + 1] + ((2 * k) / long) * parts[k]
  const all = parts.reduce((sum, n, k) => sum + (k ? n * 2 : n), 0)
  return parts.subarray(0, times + 1).map((n, k) => (k ? n * 2 : n) / all)
}

// spread is one round of that: twice as far as each point would go toward the middle of those beside it, and back from where it was a
// round before. Its points with four neighbours are written out as those of cooled: a function that
// both share would take half as long again.
function spread({ start, near, share, own, part, gain, now, old, to }) {
  for (let l = 0; l < share.length; l++) {
    const from = start[l]
    const end = start[l + 1]
    let x = 0
    let y = 0
    let z = 0
    if (end - from === 4) {
      const a = near[from]
      const b = near[from + 1]
      const c = near[from + 2]
      const d = near[from + 3]
      x = 0 + now[a] + now[b] + now[c] + now[d]
      y = 0 + now[a + 1] + now[b + 1] + now[c + 1] + now[d + 1]
      z = 0 + now[a + 2] + now[b + 2] + now[c + 2] + now[d + 2]
    } else {
      for (let e = from; e < end; e++) {
        const o = near[e]
        x += now[o]
        y += now[o + 1]
        z += now[o + 2]
      }
    }
    const k = end > from ? (gain * share[l]) / (end - from) : 0
    const stays = gain * (1 - share[l])
    const o = l * 3
    to[o] = own[o] * part + now[o] * stays + x * k - old[o]
    to[o + 1] = own[o + 1] * part + now[o + 1] * stays + y * k - old[o + 1]
    to[o + 2] = own[o + 2] * part + now[o + 2] * stays + z * k - old[o + 2]
  }
  // Those that are held do not move.
  for (let o = share.length * 3; o < own.length; o++) to[o] = own[o] * part + now[o] * gain - old[o]
}
