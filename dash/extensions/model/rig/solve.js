// solve.js: what bones do by themselves once the keys have had their say: reach for something, look at it, follow one
// another, keep a limit, and swing after what moves them (swing.js). It is worked out anew for every moment, from that
// moment alone, so that a picture is the same however one gets there.
import { filled } from '../doc/fields.js'
import { kindOf } from '../doc/scene.js'
import { wayOf } from '../geo/select.js'
import { STILL, add, anglesOf, between, clamp, cross, distance, dot, length, moved, mul, partsOf, rounded, spin, sub, turnAbout, turnBack, turnBetween, turnOf, turned, unit } from '../geo/vec.js'
import { BONE } from './fields.js'
import { bent, framed, hingeOf, stood } from './limb.js'
import { Stand, placesIn, restOf } from './rest.js'
import { swinging } from './swing.js'

const [X, Y, Z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
const FINE = 1e-6 // of a chain: that near is there
const TRIES = 80

const known = new WeakMap() // a scene -> what its bones do by themselves

// doesIn is what the bones of a scene do by themselves: { acts, limits, springs, names }, or null where none does
// anything. acts are in the order in which they are done, what lies further out in the skeleton after what holds it.
export function doesIn(scene) {
  if (known.has(scene)) return known.get(scene)
  const places = placesIn(scene)
  const depth = (name) => {
    let n = 0
    for (let up = places.get(name)?.up; up; up = places.get(up).up) n++
    return n
  }
  const own = (object, what) => filled(BONE[what].fields, object[what])
  const [acts, copies, springs] = [[], [], []]
  const limits = new Map()
  for (const { object } of places.values()) {
    if (kindOf(object) !== 'bone') continue
    if (object.reach) {
      const chain = chainOf(places, object, own(object, 'reach'))
      if (chain) acts.push({ kind: 'reach', name: object.name, ...own(object, 'reach'), chain, deep: depth(chain[0]) })
    }
    if (object.aim || object.look) acts.push({ kind: 'aim', name: object.name, ...(object.aim ? own(object, 'aim') : filled(BONE.aim.fields, { at: object.look })), deep: depth(object.name) })
    if (object.copy) copies.push({ kind: 'copy', name: object.name, ...own(object, 'copy') })
    if (object.limits) limits.set(object.name, own(object, 'limits'))
    if (object.spring) springs.push({ name: object.name, ...own(object, 'spring') })
  }
  acts.sort((a, b) => a.deep - b.deep)
  // One that follows another comes after it, also where that follows a third.
  const done = new Set()
  const follow = (one, seen = new Set()) => {
    if (done.has(one) || seen.has(one)) return
    seen.add(one)
    const before = copies.find(({ name }) => name === one.of)
    if (before) follow(before, seen)
    done.add(one)
    if (places.has(one.of)) acts.push(one)
  }
  for (const one of copies) follow(one)
  const out = acts.length || limits.size || springs.length ? { acts, limits, springs } : null
  known.set(scene, out)
  return out
}

// chainOf are the names of the bones that turn for a reach, from the innermost: those above it, and with `tip` itself.
function chainOf(places, object, { bones, tip }) {
  const out = tip ? [object.name] : []
  for (let up = places.get(object.name).up; up && out.length < bones; up = places.get(up).up) {
    if (kindOf(places.get(up).object) === 'bone') out.unshift(up)
  }
  return out.length ? out : null
}

// solved gives a pose with all that in it, or the same pose where nothing is done. A pose may be null: at rest. moves is
// the clip that it is a moment of, and seconds how long that has played: what swings has to know.
export function solved(scene, pose, moves = null, seconds = 0) {
  const does = doesIn(scene)
  if (!does) return pose
  const now = new Now(scene, pose)
  settle(now, does)
  if (does.springs.length) {
    const swings = swinging(scene, does.springs, moves, (at) => {
      const then = new Now(scene, at)
      settle(then, does)
      return then
    })
    for (const [name, turn] of swings(seconds)) {
      now.turn(name, turn)
      if (does.limits.has(name)) keep(now, name, does.limits.get(name))
    }
  }
  return now.changed ? now.pose : pose
}

// settle does what the bones do of a moment alone.
function settle(now, { acts, limits }) {
  for (const [name, one] of limits) keep(now, name, one)
  for (const one of acts) {
    ;({ reach, aim, copy })[one.kind](now, one, limits)
    if (one.kind !== 'reach' && limits.has(one.name)) keep(now, one.name, limits.get(one.name))
  }
}

// Now is a pose that is being worked on: where everything stands in it, and how to turn a bone in it.
export class Now {
  constructor(scene, pose) {
    this.scene = scene
    this.places = placesIn(scene)
    this.pose = { ...pose }
    this.stand = new Stand(scene, this.pose)
    this.changed = false
  }

  at = (name) => this.stand.of(name)
  place = (name) => this.at(name).slice(12, 15)
  object = (name) => this.places.get(name).object
  tip = (name) => moved(this.at(name), this.object(name).bone ?? [0, 0, 0])

  // facing is how a bone is turned in the scene, and over how its group is.
  facing = (name) => partsOf(this.at(name)).turn
  over = (name) => partsOf(this.stand.over(name)).turn

  own = (name) => turnOf(this.pose[name]?.rotation ?? this.object(name).rotation ?? [0, 0, 0])
  rest = (name) => turnOf(this.object(name).rotation ?? [0, 0, 0])

  // turn has a bone be turned so in its group; face has it be turned so in the scene.
  turn(name, turn) {
    this.pose[name] = { ...this.pose[name], rotation: rounded(anglesOf(turn), 7) }
    this.changed = true
    this.stand.all.delete(name)
    const gone = [name]
    for (const at of this.stand.all.keys()) {
      for (let up = this.places.get(at).up; up; up = this.places.get(up).up) {
        if (up === name) {
          gone.push(at)
          break
        }
      }
    }
    for (const one of gone) this.stand.all.delete(one)
  }

  face(name, turn) {
    // In a group that is mirrored a turn goes the other way round.
    const over = this.stand.over(name)
    const { turn: held, scale } = partsOf(over)
    const own = turned(turnBack(held), turn)
    this.turn(name, scale[0] < 0 ? [own[0], -own[1], -own[2], own[3]] : own)
  }

  // spot is where something is that a bone is after: an object's place, or a place in the scene; null where it is gone.
  spot = (said) => (Array.isArray(said) ? said : this.places.has(said) ? this.place(said) : null)
}

const weightOf = (now, one) => clamp(now.pose[one.name]?.[one.kind] ?? one.weight, 0, 1)

// ---- limits

function keep(now, name, { low, high }) {
  const rest = now.rest(name)
  const by = anglesOf(turned(turnBack(rest), now.own(name)))
  const to = by.map((n, k) => clamp(n, low[k], high[k]))
  if (to.every((n, k) => Math.abs(n - by[k]) < 1e-4)) return false
  now.turn(name, turned(rest, turnOf(to)))
  return true
}

// ---- looking at something

function aim(now, one) {
  const weight = weightOf(now, one)
  const to = now.spot(one.at)
  if (!to || !weight) return
  const place = now.place(one.name)
  if (distance(to, place) < 1e-9) return
  const rest = restOf(now.scene)
  const stood = partsOf(rest.of(one.name)).turn
  // How its group is turned since: straight on is where it would look if it only went along with that.
  const since = turned(now.over(one.name), turnBack(partsOf(rest.over(one.name)).turn))
  const front = wayOf(one.front)
  const ahead = spin(since, front)
  let way = unit(sub(to, place))
  const angle = Math.acos(clamp(dot(ahead, way), -1, 1)) * (180 / Math.PI)
  let much = weight
  if (angle > one.most) {
    way = spin(between(STILL, turnBetween(ahead, way), one.most / angle), ahead)
    // What is right behind it is on neither side: there it looks straight on.
    much *= clamp((180 - angle) / 25, 0, 1)
  }
  const up = Math.abs(front[1]) > 0.9 ? Z : Y
  const looking = turned(turned(framed(way, spin(since, up)), turnBack(framed(front, up))), stood)
  now.face(one.name, between(now.facing(one.name), looking, much))
}

// ---- following another bone

function copy(now, { name, of, part, axis }) {
  let by = turned(turnBack(now.rest(of)), now.own(of))
  if (axis) {
    const about = axis === 'along' ? unit(now.object(of).bone ?? Y) : { x: X, y: Y, z: Z }[axis]
    const much = dot(by, about)
    const size = Math.hypot(much, by[3])
    by = size > 1e-9 ? [...mul(about, much / size), by[3] / size] : STILL
  }
  if (by[3] < 0) by = by.map((n) => -n)
  const half = Math.acos(clamp(by[3], -1, 1))
  const turn = half < 1e-9 ? STILL : turnAbout(by.slice(0, 3), (half * 2 * part * 180) / Math.PI)
  now.turn(name, turned(now.own(name), turn))
}

// ---- reaching for something

function reach(now, one, limits) {
  const weight = weightOf(now, one)
  const to = now.spot(one.to)
  if (!to || !weight) return
  const { chain, name } = one
  const was = [...new Set([...chain, name])].map((bone) => [bone, now.own(bone)])
  const facing = one.turn === 'along' ? null : now.facing(name)
  const end = () => (one.tip ? now.tip(name) : now.place(name))
  const joints = () => [...chain.map(now.place), end()]
  const pole = one.pole === null ? null : now.spot(one.pole)
  if (chain.length === 1) swing(now, chain[0], end(), to)
  else if (chain.length === 2) hinge(now, chain, bendOf(now, one), joints(), to, pole)
  else pull(now, chain, end, joints(), to, pole)
  // Where a limit takes back some of it, the others make up for it as far as they can.
  if (chain.some((bone) => limits.has(bone))) {
    for (let i = 0; i < TRIES; i++) {
      const kept = chain.map((bone) => limits.has(bone) && keep(now, bone, limits.get(bone)))
      if (!kept.some(Boolean) || distance(end(), to) < FINE) break
      for (const bone of chain.toReversed()) swing(now, bone, end(), to)
    }
    for (const bone of chain) if (limits.has(bone)) keep(now, bone, limits.get(bone))
  }
  if (one.turn === 'keep') now.face(name, facing)
  else if (one.turn === 'take' && now.places.has(one.to)) {
    const rest = restOf(now.scene)
    const since = turned(now.facing(one.to), turnBack(partsOf(rest.of(one.to)).turn))
    now.face(name, turned(since, partsOf(rest.of(name)).turn))
  }
  if (weight < 1) for (const [bone, turn] of was) now.turn(bone, between(turn, now.own(bone), weight))
}

// swing turns one bone so that a place that hangs on it comes as near to another as it goes.
function swing(now, name, end, to) {
  const from = now.place(name)
  if (distance(end, from) < 1e-9 || distance(to, from) < 1e-9) return
  now.face(name, turned(turnBetween(sub(end, from), sub(to, from)), now.facing(name)))
}

const BACK = /arm|elbow|wing/i

// bendOf is how two bones bend against one another at rest, told in the place of each: the way along it, and the axis of
// their hinge. Where they stand in a line, an elbow bends to the back and a knee to the front, as with people.
const bends = new WeakMap()
function bendOf(now, { chain, name, tip }) {
  const kept = bends.get(now.scene) ?? bends.set(now.scene, new Map()).get(now.scene)
  if (kept.has(name)) return kept.get(name)
  const rest = restOf(now.scene)
  const place = (bone) => rest.of(bone).slice(12, 15)
  const [a, b, c] = [place(chain[0]), place(chain[1]), tip ? moved(rest.of(name), now.object(name).bone ?? Y) : place(name)]
  const axis = hingeOf(a, b, c, BACK.test(chain.join()) ? [0, 0, -1] : Z)
  const own = (bone, from, to) => {
    const back = turnBack(partsOf(rest.of(bone)).turn)
    return { way: spin(back, unit(sub(to, from))), axis: spin(back, axis) }
  }
  const bend = [own(chain[0], a, b), own(chain[1], b, c)]
  kept.set(name, bend)
  return bend
}

// hinge brings the end of two bones to a place exactly, as an arm and a leg do it.
function hinge(now, chain, [upper, lower], [a, b, c], to, pole) {
  const [one, two] = [distance(a, b), distance(b, c)]
  if (one < 1e-9 || two < 1e-9) return
  const way = distance(a, to) > 1e-9 ? unit(sub(to, a)) : unit(sub(c, a))
  // The hinge goes along with the whole of them as they turn to where it is.
  let axis = spin(turned(turnBetween(sub(c, a), way), now.facing(chain[0])), upper.axis)
  if (pole) {
    const side = sub(sub(pole, a), mul(way, dot(sub(pole, a), way)))
    if (length(side) > 1e-6 * (one + two)) axis = cross(way, unit(side))
  }
  const { middle, end, axis: about } = bent(a, one, two, to, axis)
  now.face(chain[0], stood(sub(middle, a), about, upper.way, upper.axis))
  now.face(chain[1], stood(sub(end, middle), about, lower.way, lower.axis))
}

// pull brings the end of a longer chain to a place, as Aristidou and Lasenby do it: from the end to where it begins and
// back again, each bone as long as it is.
function pull(now, chain, end, joints, to, pole) {
  const longs = joints.slice(1).map((p, i) => distance(p, joints[i]))
  const whole = longs.reduce((sum, n) => sum + n, 0)
  if (whole < 1e-9) return
  const [first] = joints
  let at = joints.slice()
  if (distance(first, to) >= whole) {
    const way = unit(sub(to, first))
    let gone = 0
    at = [first, ...longs.map((n) => add(first, mul(way, (gone += n))))]
  } else {
    // A chain that stands in a line with where it is to go knows no side: it is bent a hair to the one it is told.
    const line = unit(sub(at.at(-1), first))
    const off = Math.max(...at.map((p) => length(cross(sub(p, first), line))))
    if (off < whole * 1e-3) {
      const hint = pole ? sub(pole, first) : Z
      let side = sub(hint, mul(line, dot(hint, line)))
      if (length(side) < 1e-6) side = sub(Y, mul(line, dot(Y, line)))
      at = at.map((p, i) => add(p, mul(unit(side), whole * 0.02 * Math.sin((Math.PI * i) / (at.length - 1)))))
    }
    for (let i = 0; i < TRIES; i++) {
      at[at.length - 1] = to
      for (let k = at.length - 2; k >= 0; k--) at[k] = add(at[k + 1], mul(unit(sub(at[k], at[k + 1])), longs[k]))
      at[0] = first
      for (let k = 1; k < at.length; k++) at[k] = add(at[k - 1], mul(unit(sub(at[k], at[k - 1])), longs[k - 1]))
      if (distance(at.at(-1), to) < whole * FINE) break
    }
    if (pole) at = turnedTo(at, pole)
  }
  chain.forEach((name, i) => {
    const from = now.place(name)
    const goes = i + 1 < chain.length ? now.place(chain[i + 1]) : end()
    now.face(name, turned(turnBetween(sub(goes, from), sub(at[i + 1], at[i])), now.facing(name)))
  })
}

// turnedTo turns a chain about the line between its ends until its middle is on the side of a place.
function turnedTo(at, pole) {
  const [first, last] = [at[0], at.at(-1)]
  const way = unit(sub(last, first))
  const off = (p) => sub(sub(p, first), mul(way, dot(sub(p, first), way)))
  const middle = at.reduce((sum, p) => add(sum, off(p)), [0, 0, 0])
  const side = off(pole)
  if (length(middle) < 1e-9 || length(side) < 1e-9) return at
  const [a, b] = [unit(middle), unit(side)]
  const angle = Math.atan2(dot(cross(a, b), way), dot(a, b)) * (180 / Math.PI)
  const turn = turnAbout(way, angle)
  return at.map((p) => add(first, spin(turn, sub(p, first))))
}
