// swing.js: what lags behind and swings: a tail, hair, an ear. The end of each bone is a weight on a spring that pulls it
// to where the bone would be. A movement is gone through once from its beginning, and what came of it is kept: so a moment of
// it is the same however one gets there. One that plays over and over is gone through until it comes round as it began.
import { placeIn, poseAt } from '../anim/clip.js'
import { kindOf } from '../doc/scene.js'
import { STILL, add, between, clamp, distance, inverse, length, matrixOf, mix, moved, mul, partsOf, product, spin, sub, turnBack, turnBetween, turned, unit } from '../geo/vec.js'
import { placesIn } from './rest.js'

const PACE = 60 // moments a second
const MOST = 7200 // moments of one movement
const ROUNDS = 40 // times that one is gone through at the most
const CLOSE = 1e-4 // of a bone's length: it comes round as it began
const WIDEST = 120 // degrees that a bone swings out
const DOWN = [0, -1, 0]

const known = new WeakMap() // a scene -> what came of its clips

// swinging gives what tells the turns of all that swings after so many seconds of a clip, as [[name, turn], …], each in
// the bone's own group. at(pose) is where all stands in a pose, without the swinging: a Now (solve.js).
export function swinging(scene, springs, moves, at) {
  const kept = known.get(scene) ?? known.set(scene, new Map()).get(scene)
  if (!kept.has(moves)) kept.set(moves, moves ? gone(scene, springs, moves, at) : hung(scene, springs, at))
  return kept.get(moves)
}

// chainsOf are the bones that swing, each after the one it hangs on: [{ name, up, long, tip, …how }].
function chainsOf(scene, springs) {
  const places = placesIn(scene)
  const own = new Map(springs.map((one) => [one.name, one]))
  const out = []
  const go = (object, how, up) => {
    // What is further out is lighter and quicker, so that a tail does not swing ever wider to its end.
    const now = own.get(object.name) ?? (how && { ...how, speed: how.speed * (up === null ? 1 : 1.3) })
    let last = up
    if (now && kindOf(object) === 'bone') {
      const tip = length(object.bone) > 1e-9 ? object.bone : null
      if (tip) {
        out.push({ name: object.name, up, tip, how: now })
        last = object.name
      }
    }
    if (!object.join) for (const child of object.children ?? []) go(child, now, last)
  }
  for (const object of scene.objects) go(object, null, null)
  return out.filter(({ name }) => places.has(name))
}

// framesOf are the bones as a pose has them without swinging: { turn, matrix }, the matrix from the bone it swings with.
const frameOf = (now, { name, up }) => ({ turn: now.own(name), matrix: up ? product(inverse(now.at(up)) ?? now.at(up), now.at(name)) : now.at(name) })

// aimOf is where the end of a bone would be if it did not swing: { from, to, facing }.
function aimOf(matrix, { tip, how }) {
  const from = matrix.slice(12, 15)
  const way = sub(moved(matrix, tip), from)
  const far = length(way)
  const ahead = mul(way, 1 / (far || 1))
  return { from, far, ahead, to: add(from, mul(unit(mix(ahead, DOWN, how.hang), ahead), far)), facing: partsOf(matrix).turn }
}

// swung is a bone that is turned so that its end lies the way that `to` is: { matrix, turn }.
function swung(matrix, turn, { from, ahead, facing }, to) {
  const by = turnBetween(ahead, sub(to, from))
  const about = product(matrixOf(from, by, [1, 1, 1]), matrixOf(mul(from, -1), STILL, [1, 1, 1]))
  return { matrix: product(about, matrix), turn: turned(turn, turned(turnBack(facing), turned(by, facing))) }
}

// hung is how all hangs that is not moved.
function hung(scene, springs, at) {
  const now = at(null)
  const all = new Map()
  const out = []
  for (const bone of chainsOf(scene, springs)) {
    const { turn, matrix } = frameOf(now, bone)
    const here = bone.up ? product(all.get(bone.up), matrix) : matrix
    const aim = aimOf(here, bone)
    const to = swung(here, turn, aim, aim.to)
    all.set(bone.name, to.matrix)
    if (bone.how.hang) out.push([bone.name, to.turn])
  }
  return () => out
}

// gone goes through a movement.
function gone(scene, springs, moves, at) {
  const { length: once, play = 'loop' } = moves
  const round = play !== 'once'
  const whole = play === 'swing' ? once * 2 : once
  const count = clamp(Math.ceil(whole * PACE), 2, MOST)
  const step = whole / count
  const bones = chainsOf(scene, springs)
  const frames = Array.from({ length: count + 1 }, (_, i) => {
    const now = at(poseAt(moves, placeIn(moves, round && i === count ? 0 : i * step)))
    return bones.map((bone) => frameOf(now, bone))
  })
  const state = new Map() // of each bone: where its end is, how fast that goes, and where it was drawn to
  const pass = (keep) => {
    for (let i = 0; i <= count; i++) {
      const all = new Map()
      bones.forEach((bone, b) => {
        const { turn, matrix } = frames[i][b]
        const here = bone.up ? product(all.get(bone.up), matrix) : matrix
        const aim = aimOf(here, bone)
        if (!state.has(bone.name)) state.set(bone.name, { at: aim.to, speed: [0, 0, 0], aim })
        const now = state.get(bone.name)
        if (i) goes(now, aim, bone.how, step)
        now.aim = aim
        const to = swung(here, turn, aim, now.at)
        all.set(bone.name, to.matrix)
        keep?.[b].push(to.turn)
      })
    }
  }
  if (round) {
    for (let i = 0; i < ROUNDS; i++) {
      const before = new Map([...state].map(([name, one]) => [name, one.at]))
      pass()
      if (before.size && bones.every(({ name }) => distance(before.get(name), state.get(name).at) < CLOSE * (state.get(name).aim.far || 1))) break
    }
  }
  const turns = bones.map(() => [])
  pass(turns)
  // What is still not quite as it began is spread over all of it.
  if (round) {
    for (const list of turns) {
      const off = turned(list[0], turnBack(list[count]))
      list.forEach((turn, i) => (list[i] = turned(between(STILL, off, i / count), turn)))
    }
  }
  return (seconds) => {
    const time = round ? seconds % whole : clamp(seconds, 0, whole)
    const i = Math.min(Math.floor(time / step), count - 1)
    return bones.map(({ name }, b) => [name, between(turns[b][i], turns[b][i + 1], clamp(time / step - i, 0, 1))])
  }
}

// goes has the end of a bone go on for a moment: drawn to where it belongs, and held back by the air.
function goes(now, aim, { speed, calm }, step) {
  const pull = 2 * Math.PI * speed
  const hold = 2 * pull * (0.03 + 0.97 * calm)
  const many = Math.max(1, Math.ceil(step * pull * 4))
  const dt = step / many
  const before = now.aim
  const own = mul(sub(aim.from, before.from), 1 / step)
  for (let i = 1; i <= many; i++) {
    const t = i / many
    const [from, to] = [mix(before.from, aim.from, t), mix(before.to, aim.to, t)]
    const was = now.at
    now.speed = add(now.speed, mul(sub(mul(sub(to, now.at), pull * pull), mul(sub(now.speed, own), hold)), dt))
    let way = sub(add(now.at, mul(now.speed, dt)), from)
    way = unit(way, sub(to, from))
    // It never swings out so far that it would come round on the other side.
    const middle = unit(sub(to, from), way)
    const angle = (Math.acos(clamp(way[0] * middle[0] + way[1] * middle[1] + way[2] * middle[2], -1, 1)) * 180) / Math.PI
    if (angle > WIDEST) way = spin(between(STILL, turnBetween(middle, way), WIDEST / angle), middle)
    now.at = add(from, mul(way, aim.far))
    now.speed = mul(sub(now.at, was), 1 / dt)
  }
}

