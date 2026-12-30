// gaits.js: how a figure (figure.js) goes: on two legs, on four, on none. The feet come first: one that stands on the ground
// goes back under the body just as fast as the ground does, so it never slides, and the rest of the body is put over the
// feet. A figure stays where it is; speed says how fast the ground goes by, and so how fast it has to be moved on.
import { STILL, add, between, clamp, cross, distance, length, moved, mul, spin, sub, turnAbout, turnBetween, turned, unit } from '../geo/vec.js'
import { valueAt } from './clip.js'
import { Stance } from './figure.js'

const { PI, cos, max, min, sin, sqrt } = Math
const [X, Y, Z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
export const SIDES = ['left', 'right']
export const sideOf = (side) => (side === 'left' ? 1 : -1)
export const about = { x: (a) => turnAbout(X, a), y: (a) => turnAbout(Y, a), z: (a) => turnAbout(Z, a) }
const LONG = 0.88 // metres: the leg of a person, whose steps all others are measured by

// curve is a line through keys [part, value] that comes round again.
export const curve = (keys) => {
  const list = keys.map(([t, n]) => [t, n])
  return (part) => valueAt(list, part - Math.floor(part), true)
}
const round = (part) => part - Math.floor(part)

// ---- feet

// legsOf are the legs of a figure: { side, roles, long, hip, ankle, heel, ball, tip, low, wide, foot, front }. heel, ball and
// tip are where its sole is at rest, from the skin of its foot, and low how high the ground is; foot and front are the
// points of the skin of its foot from the ankle, and of its toes from the ball.
export function legsOf(figure, end = '') {
  return SIDES.map((side) => {
    const own = (what) => `${side} ${end}${what}`
    const roles = ['upper leg', 'lower leg', 'foot'].map(own)
    if (!figure.has(...roles)) return null
    const [hip, knee, ankle] = roles.map(figure.place)
    const long = distance(hip, knee) + distance(knee, ankle)
    const skin = figure.skinOf(own('foot'), own('toes'))
    const tip = figure.has(own('toes')) ? figure.tip(own('toes')) : figure.tip(own('foot'))
    const low = skin.length ? min(...skin.map((p) => p[1])) : min(tip[1], ankle[1])
    const on = skin.filter((p) => p[1] < low + max(ankle[1] - low, long * 0.03) * 0.5).map((p) => p[2])
    const [back, front] = on.length ? [min(...on), max(...on)] : [ankle[2], tip[2]]
    const paw = Boolean(end)
    const ball = paw ? tip[2] : figure.has(own('toes')) ? figure.place(own('toes'))[2] : back + (front - back) * 0.7
    const sole = (z) => [ankle[0], low, z]
    const wide = skin.length ? max(...skin.map((p) => (p[0] - ankle[0]) * -sideOf(side))) : long * 0.05 // to the middle
    const at = { heel: sole(paw ? ball : back), ball: sole(ball), tip: sole(paw ? ball : max(front, ball)) }
    const joint = figure.has(own('toes')) ? figure.place(own('toes')) : at.ball
    const foot = [...figure.skinOf(own('foot')), at.heel, at.ball].map((p) => sub(p, ankle))
    const toes = [...figure.skinOf(own('toes')), at.tip].map((p) => sub(p, joint))
    return { side, roles, toes: own('toes'), long, hip, ankle, ...at, joint, low, wide, paw, foot: lowest(foot), front: lowest(toes) }
  }).filter(Boolean)
}

// lowest are those of some points that can be the lowest when all are turned about x: the hull of them, seen from the side.
function lowest(points) {
  const out = new Set()
  for (let a = 0; a < 360; a += 6) {
    const [s, c] = [sin((a * PI) / 180), cos((a * PI) / 180)]
    out.add(points.reduce((best, p) => (p[1] * c + p[2] * s < best[1] * c + best[2] * s ? p : best)))
  }
  return [...out]
}

// footAt is where the ankle of a leg is, and how its foot is turned about x, at a part of a step: { ankle, pitch, toes }. A
// step begins as the foot comes down. how is { duty, reach, pitch, lift, x, behind }: for which part of it the foot stands,
// how far it goes back meanwhile, how it is turned, how high it is lifted, how far from the middle it is put down, and how
// much further it goes behind the body than before it.
function footAt(leg, part, how) {
  const p = round(part)
  const { duty, reach, pitch, lift, x, behind = 0 } = how
  const stands = (at) => {
    const turn = pitch(at)
    const pivot = turn < 0 ? leg.heel : leg.ball
    const on = add([x, leg.low, pivot[2]], [0, 0, reach * (0.5 - at / duty) - behind])
    const [x_, , z] = add(on, spin(about.x(turn), sub(leg.ankle, pivot)))
    return [x_, heightOf(leg, turn, min(turn, 0)), z] // its lowest point is on the ground
  }
  if (p <= duty) return { ankle: stands(p), pitch: pitch(p), toes: min(pitch(p), 0) }
  // Through the air it goes on as it left the ground, and comes down as the ground goes by.
  const u = (p - duty) / (1 - duty)
  const e = 1e-3
  const [a, b] = [stands(duty), stands(0)]
  const over = 1 - duty
  const [va, vb] = [sub(a, stands(duty - e)), sub(stands(e), b)].map((v) => v.map((n) => (n / e) * over))
  const [u2, u3] = [u * u, u * u * u]
  const ankle = a.map((n, k) => n * (2 * u3 - 3 * u2 + 1) + va[k] * (u3 - 2 * u2 + u) + b[k] * (3 * u2 - 2 * u3) + vb[k] * (u3 - u2))
  const turn = pitch(p)
  const toes = turn > 0 ? turn * clamp(u * 3, 0, 1) : turn
  // No part of the foot gets to the ground on the way.
  const least = heightOf(leg, turn, toes) + lift.least * sin(PI * u) ** 2
  ankle[1] = max(ankle[1] + lift.high * hump(u, lift.when), least)
  return { ankle, pitch: turn, toes }
}

// hump goes up to 1 and down again, at its highest at `when`.
const hump = (u, when) => sin((PI / 2) * (u < when ? u / when : 1 + (u - when) / (1 - when))) ** 2

// heightOf is how high an ankle is over the ground when the foot turned so just touches it.
export function heightOf(leg, turn, toes = 0) {
  const [foot, front] = [about.x(turn), about.x(toes)]
  const joint = spin(foot, sub(leg.joint, leg.ankle))[1]
  return leg.low - min(...leg.foot.map((p) => spin(foot, p)[1]), ...leg.front.map((p) => joint + spin(front, p)[1]))
}

// planted puts a leg of a stance on a foot.
export function planted(stance, leg, { ankle, pitch, toes = 0, yaw = 0 }, out = leg.paw ? null : Z) {
  const off = stance.reach(leg.roles, ankle, spin(about.y(yaw), out ?? (leg.roles[0].includes('front') ? [0, 0, -1] : Z)))
  stance.face(leg.roles[2], turned(about.y(yaw), about.x(pitch)))
  stance.face(leg.toes, turned(about.y(yaw), about.x(toes)))
  return off
}

// ---- arms and the head

// armed has the arms of a stance hang from the shoulders: swing is how far to the front, bend how far the elbow is bent, out
// how far from the body, in degrees.
export function armed(stance, side, { swing = 0, bend = 12, out = 8, turn = 0 }) {
  const { figure } = stance
  const [upper, lower, hand] = ['upper arm', 'lower arm', 'hand'].map((one) => `${side} ${one}`)
  if (!figure.has(upper, lower)) return
  const s = sideOf(side)
  const way = (from, to) => unit(sub(to, from))
  const [a, b] = [figure.place(upper), figure.place(lower)]
  const c = figure.has(hand) ? figure.place(hand) : figure.tip(lower)
  const hangs = (angle) => [s * sin((angle * PI) / 180), -cos((angle * PI) / 180), 0]
  const swung = turned(about.x(-swing), about.y(s * turn))
  const first = turned(swung, turnBetween(way(a, b), hangs(out)))
  const second = turned(turned(swung, about.x(-bend)), turnBetween(way(b, c), hangs(out * 0.5)))
  stance.turn(upper, first)
  stance.turn(lower, turned(back(first), second))
  if (figure.has(hand)) stance.turn(hand, turned(back(second), turned(turned(swung, about.x(-bend * 1.15 - 4)), turnBetween(way(c, figure.tip(hand)), hangs(out * 0.3)))))
}
export const back = (q) => [-q[0], -q[1], -q[2], q[3]]

// outFor is how far from the body the arms of a figure have to hang so that they do not go through it.
export function outFor(figure) {
  const skin = figure.skinOf('hips', 'spine', 'chest', 'upper chest', 'left upper leg', 'right upper leg')
  if (!figure.has('left upper arm', 'left lower arm') || !skin.length) return 8
  const [x, y] = figure.place('left upper arm')
  const long = distance(figure.place('left upper arm'), figure.place('left lower arm')) + (figure.has('left hand') ? distance(figure.place('left lower arm'), figure.tip('left hand')) : 0)
  const thick = figure.thick('left lower arm') * 1.15
  const [, , z] = figure.place('left upper arm')
  let out = 4
  for (const p of skin) {
    const down = y - p[1]
    if (down < long * 0.35 || down > long * 1.02 || Math.abs(p[2] - z) > thick * 1.5) continue
    out = max(out, (Math.atan2(Math.abs(p[0]) + thick - x, down) * 180) / PI)
  }
  return min(out, 40)
}

// steady has the head look ahead, whatever the body under it does: by all of it, or a part.
export function steady(stance, much = 0.8) {
  for (const [role, part] of [['neck', much * 0.5], ['head', much]]) {
    const name = stance.name(role)
    if (name) stance.face(role, between(stance.whole(name), STILL, part))
  }
}

// ---- on two legs

const WALK = {
  duty: 0.62,
  pitch: (much) => curve([[0, -21 * much], [0.1, 0], [0.34, 0], [0.62, 50 * much], [0.72, 42 * much], [0.88, -4 * much], [1, -21 * much]]),
  lift: { least: 0.018, high: 0.03, when: 0.42 },
  behind: 0.06, // legs
  stride: 1.42, // legs: from one step of a foot to its next
  time: 1.06, // seconds, of a person
  // The body is highest as one leg goes by the other, and up and down by so much of a leg.
  bob: { straight: 0.995, least: 0.008, most: 0.04, when: [0.28, 0.36] },
  lean: 3,
  arms: { swing: 23, bend: 13, more: 8 },
  yaw: 6,
  roll: 3,
  sway: 0.022,
}
const RUN = {
  duty: 0.36,
  pitch: (much) => curve([[0, -4 * much], [0.05, 0], [0.16, 0], [0.36, 48 * much], [0.52, 78 * much], [0.8, 12 * much], [0.94, -7 * much], [1, -4 * much]]),
  lift: { least: 0.03, high: 0.3, when: 0.42 },
  behind: 0.11,
  stride: 2.35,
  time: 0.7,
  // It is highest in the air.
  bob: { straight: 0.985, least: 0.035, most: 0.045, when: [0.42, 0.44] },
  lean: 9,
  arms: { swing: 38, bend: 78, more: 22 },
  yaw: 9,
  roll: 3,
  sway: 0.012,
}

// goes works out how a gait goes for legs of a length: { stride, time, speed }, in metres and seconds. What is said of the
// speed or the time holds; the steps get longer the faster it is.
function goes(gait, long, { amount, speed, time }) {
  const size = long / LONG
  let stride = gait.stride * long * amount
  // A toy on short legs would patter: what is small is seen as something larger that is far away, so its steps take longer.
  let own = gait.time * (size < 1 ? size ** 0.25 : sqrt(size))
  if (time) own = time
  if (speed) {
    if (!time) stride *= sqrt(speed / (stride / own))
    else stride = speed * time
    own = time ?? stride / speed
  }
  // A step cannot be longer than the legs reach.
  const most = (gait.most ?? 1.05) * long
  const reach = min(stride * gait.duty, most)
  return { stride: reach / gait.duty, time: own, speed: reach / gait.duty / own, short: stride * gait.duty > most * 1.001 }
}

// overFeet is how high the hips go over the feet at every part of a step, so that both feet are reached and the legs are as
// straight as they can be: a line that goes up and down twice. hipOf(leg, part) is where the joint of a leg is while the
// body is not lowered. most is how far it goes up and down at the most, and when where it is highest, from one part to
// another.
function overFeet(feet, hipOf, { straight, least = 0, most, when: [early, late] }) {
  const many = 48
  const free = Array.from({ length: many }, (_, i) => {
    const part = i / many
    return min(
      ...feet.map(([leg, how, off]) => {
        const { ankle } = footAt(leg, part + off, how)
        const hip = hipOf(leg, part)
        return ankle[1] + sqrt(max((leg.long * straight) ** 2 - (hip[0] - ankle[0]) ** 2 - (hip[2] - ankle[2]) ** 2, 0)) - hip[1]
      }),
    )
  })
  let best = null
  for (let a = 0; a <= 8; a++) {
    for (let w = 0; w <= 4; w++) {
      const [much, when] = [least + ((most - least) * a) / 8, early + ((late - early) * w) / 4]
      const bob = (part) => much * cos(4 * PI * (part - when))
      const drop = min(0, ...free.map((n, i) => n - bob(i / many)))
      if (!best || drop - much * 0.25 > best.score) best = { score: drop - much * 0.25, at: (part) => drop + bob(part) }
    }
  }
  return best.at
}

function biped(gait, figure, { amount = 1, speed, time, arms = null, lean = gait.lean }) {
  const legs = legsOf(figure)
  if (legs.length < 2) throw new Error('it has no two legs to go on: hips, upper legs, lower legs and feet have to be among its bones')
  const long = (legs[0].long + legs[1].long) / 2
  const { stride, time: whole, speed: fast, short } = goes(gait, long, { amount, speed, time })
  const much = min(1.25, stride / (gait.stride * long))
  const how = (leg) => ({
    duty: gait.duty,
    reach: stride * gait.duty,
    behind: gait.behind * long * much,
    pitch: gait.pitch(min(much, 1.1)),
    lift: { least: gait.lift.least * long, high: gait.lift.high * long * much, when: gait.lift.when },
    x: sideOf(leg.side) * max(Math.abs(leg.ankle[0]) * 0.82, min(leg.wide * 1.12, Math.abs(leg.ankle[0]))),
  })
  const feet = legs.map((leg) => [leg, how(leg), leg.side === 'left' ? 0 : 0.5])
  const wave = (part, off = 0) => cos(2 * PI * (part - off))
  const out = arms ?? outFor(figure)
  const posed = (part, drop) => {
    const stance = new Stance(figure)
    const s = sin(2 * PI * (part - 0.02))
    stance.shift = [gait.sway * long * s * much, drop, 0]
    stance.turn('hips', turned(about.y(-gait.yaw * much * wave(part)), turned(about.z(gait.roll * much * s), about.x(lean * 0.35))))
    stance.turn('spine', turned(about.y(gait.yaw * much * 0.9 * wave(part)), turned(about.z(-gait.roll * much * 0.8 * s), about.x(lean * 0.3))))
    stance.turn('chest', turned(about.y(gait.yaw * much * 1.1 * wave(part)), turned(about.z(-gait.roll * much * 0.6 * s), about.x(lean * 0.35))))
    return stance
  }
  const hipOf = (leg, part) => posed(part, 0).place(figure.bones.get(leg.roles[0]))
  const bob = { ...gait.bob, least: gait.bob.least * long * much, most: gait.bob.most * long * much }
  const high = overFeet(feet, hipOf, bob)
  return {
    length: whole,
    speed: fast,
    short,
    plants: feet.map(([leg, , off]) => ({ bone: figure.bones.get(leg.roles[2]), from: round(0.12 - off + 1) * whole, to: (round(0.12 - off + 1) + (gait.duty > 0.5 ? 0.21 : 0.03)) * whole })),
    at: (time_) => {
      const part = round(time_ / whole)
      const stance = posed(part, high(part))
      for (const [leg, one, off] of feet) planted(stance, leg, footAt(leg, part + off, one))
      for (const side of SIDES) {
        const front = -sideOf(side) * wave(part, 0.02)
        armed(stance, side, { swing: gait.arms.swing * much * front - lean * 0.5, bend: gait.arms.bend + gait.arms.more * max(0, front + 0.3) * much, out })
        winged(stance, side, part, 0.12)
      }
      steady(stance)
      tailed(stance, part, { much: 7 * much, up: 3 })
      return stance
    },
  }
}

// winged has wings that are not used move a little; a figure without wings has none of it.
function winged(stance, side, part, much) {
  if (stance.figure.has(`${side} upper wing`)) stance.turn(`${side} upper wing`, about.z(sideOf(side) * -30 * much * (1 + cos(4 * PI * part))))
}

// tailed has a tail swing from side to side, its end after its root.
export function tailed(stance, part, { much = 8, up = 0, times = 1, late = 0.12 }) {
  const { figure } = stance
  for (let n = 1; figure.has(`tail ${n}`); n++) stance.turn(`tail ${n}`, turned(about.y(much * sin(2 * PI * (part * times - late * n))), about.x(up * sin(2 * PI * (2 * part * times - late * n)))))
}

export const walk = (figure, how) => biped(WALK, figure, how)
export const run = (figure, how) => biped(RUN, figure, how)

// ---- on four legs

// off is when each foot comes down: left and right in front, left and right behind.
const PACES = {
  walk: { duty: 0.66, stride: 0.98, most: 0.8, time: 1.0, off: [0.25, 0.75, 0, 0.5], bob: { straight: 0.995, least: 0.002, most: 0.02, when: [0, 0.25] }, lift: { least: 0.05, high: 0.05, when: 0.4 }, bends: 34, yaw: 3 },
  trot: { duty: 0.42, stride: 1.6, most: 0.8, time: 0.6, off: [0, 0.5, 0.5, 0], bob: { straight: 0.992, least: 0.015, most: 0.03, when: [0.2, 0.24] }, lift: { least: 0.08, high: 0.12, when: 0.4 }, bends: 55, yaw: 1.5 },
}

function beast(gait, figure, { amount = 1, speed, time }) {
  const legs = [...legsOf(figure, 'front '), ...legsOf(figure, 'back ')]
  if (legs.length < 4) throw new Error('it has no four legs to go on: "Left front upper leg", "Left front lower leg", "Left front foot" and the others have to be among its bones')
  const long = legs.reduce((sum, leg) => sum + leg.long, 0) / 4
  const { stride, time: whole, speed: fast, short } = goes(gait, long, { amount, speed, time })
  const { duty } = gait
  const much = min(1.2, stride / (gait.stride * long))
  const feet = legs.map((leg, n) => [
    leg,
    {
      duty,
      reach: stride * duty,
      // A paw comes down flat, tips over as the leg goes back, and hangs as it is brought on.
      pitch: curve([[0, -10 * much], [duty * 0.25, 0], [duty * 0.6, 4], [duty, 26 * much], [duty + (1 - duty) * 0.4, gait.bends * much], [duty + (1 - duty) * 0.85, -4 * much], [1, -10 * much]]),
      lift: { least: gait.lift.least * long, high: gait.lift.high * long * much, when: gait.lift.when },
      x: leg.ankle[0],
    },
    1 - gait.off[n],
  ])
  const wave = (part) => cos(2 * PI * part)
  const posed = (part, drop) => {
    const stance = new Stance(figure)
    stance.shift = [0, drop, 0]
    stance.turn('hips', turned(about.y(gait.yaw * much * wave(part)), about.z(gait.yaw * 0.6 * much * sin(2 * PI * part))))
    stance.turn('spine', about.y(-gait.yaw * much * wave(part)))
    stance.turn('chest', turned(about.y(-gait.yaw * 0.7 * much * wave(part + 0.2)), about.x(1.2 * much * wave(2 * part))))
    return stance
  }
  const high = overFeet(feet, (leg, part) => posed(part, 0).place(figure.bones.get(leg.roles[0])), { ...gait.bob, least: gait.bob.least * long * much, most: gait.bob.most * long * much })
  return {
    length: whole,
    speed: fast,
    short,
    plants: feet.map(([leg, , off]) => ({ bone: figure.bones.get(leg.roles[2]), tip: true, from: round(0.05 - off + 1) * whole, to: (round(0.05 - off + 1) + duty - 0.1) * whole })),
    at: (time_) => {
      const part = round(time_ / whole)
      const stance = posed(part, high(part))
      for (const [leg, how, off] of feet) planted(stance, leg, footAt(leg, part + off, how))
      stance.turn('neck', about.x(3 * much * wave(2 * part + 0.3)))
      steady(stance, 0.6)
      tailed(stance, part, { much: 9, up: 2, times: 1 })
      return stance
    },
  }
}
export const pace = (figure, how) => beast(PACES.walk, figure, how)
export const trot = (figure, how) => beast(PACES.trot, figure, how)

// ---- on none

// slither has a chain of bones go in a wave to and fro, its first bone in front. The wave lies still on the ground and the
// body goes along it.
export function slither(figure, { amount = 1, speed, time, waves = 1.5 }) {
  const chain = figure.names
  if (chain.length < 4) throw new Error('it takes a chain of four bones or more: a snake')
  const long = chain.map((name) => length(figure.places.get(name).object.bone))
  const whole = long.reduce((sum, n) => sum + n, 0)
  const wide = 34 * amount // degrees that it goes to the side at the most
  const lasts = time ?? (speed ? whole / waves / speed : 1.6 * sqrt(max(whole, 1e-6)))
  let far = 0
  const middles = long.map((n) => ((far += n), (far - n / 2) / whole))
  // Which way it goes, on the ground, and how each bone lies at rest.
  const tips = chain.map((name) => figure.own(moved(figure.rest.of(name), figure.places.get(name).object.bone)))
  const [head, end] = [figure.at.get(chain[0]), tips.at(-1)]
  const ahead = unit([head[0] - end[0], 0, head[2] - end[2]], Z)
  const aside = cross(Y, ahead)
  const lies = chain.map((name, n) => unit(sub(tips[n], figure.at.get(name))))
  const angle = (part, at) => (wide * PI * sin(2 * PI * (part - at * waves))) / 180
  // Where the head is: as far to the side and ahead as it went the way that it looked. Along the ground it gets only as far as
  // its bends leave.
  const many = 240
  const gets = Array.from({ length: many }, (_, i) => cos(angle((i + 0.5) / many, 0))).reduce((sum, n) => sum + n, 0) / many
  const went = [[0, 0]]
  for (let i = 0; i < many; i++) {
    const a = angle((i + 0.5) / many, 0)
    went.push([went[i][0] + (sin(a) * whole) / waves / many, went[i][1] + ((cos(a) - gets) * whole) / waves / many])
  }
  const mean = [0, 1].map((k) => went.reduce((sum, one) => sum + one[k], 0) / went.length)
  // It lies where it lay: its middle stays in its place.
  const lay = mul(add(head, end), 0.5)
  const lain = add(head, mul(ahead, (-whole * gets) / 2))
  return {
    length: lasts,
    speed: ((whole / waves) * gets) / lasts,
    ahead,
    at: (time_) => {
      const part = round(time_ / lasts)
      const stance = new Stance(figure)
      const i = min(many - 1, Math.floor(part * many))
      const [side, on] = [0, 1].map((k) => went[i][k] + (went[i + 1][k] - went[i][k]) * (part * many - i) - mean[k])
      stance.shift = add([lay[0] - lain[0], 0, lay[2] - lain[2]], add(mul(aside, side), mul(ahead, on)))
      chain.forEach((name, n) => {
        const a = angle(part, middles[n])
        stance.set(name, turnBetween(lies[n], add(mul(ahead, -cos(a)), mul(aside, -sin(a)))))
      })
      return stance
    },
  }
}

// flap has a bird beat its wings, the tips after the shoulders.
export function flap(figure, { amount = 1, time }) {
  if (!figure.has('left upper wing', 'right upper wing')) throw new Error('it has no wings: "Left upper wing" and "Right upper wing" have to be among its bones')
  const span = distance(figure.place('left upper wing'), figure.tip(figure.has('left wing tip') ? 'left wing tip' : 'left upper wing'))
  const whole = time ?? clamp(0.75 * sqrt(span / 0.5), 0.12, 1.6)
  const beat = (part, late) => cos(2 * PI * (part - late))
  return {
    length: whole,
    at: (time_) => {
      const part = round(time_ / whole)
      const stance = new Stance(figure)
      stance.shift = [0, -beat(part, 0.18) * span * 0.07 * amount, 0]
      stance.turn('hips', about.x(3 * amount * beat(part, 0.3)))
      for (const side of SIDES) {
        const s = sideOf(side)
        stance.turn(`${side} upper wing`, turned(about.z(s * amount * (8 + 38 * beat(part, 0))), about.x(-8 * amount * beat(part, 0.25))))
        stance.turn(`${side} lower wing`, about.z(s * amount * (-14 + 24 * beat(part, 0.13))))
        stance.turn(`${side} wing tip`, about.z(s * amount * (-6 + 24 * beat(part, 0.24))))
        stance.turn(`${side} upper leg`, about.x(28))
        stance.turn(`${side} foot`, about.x(50))
      }
      steady(stance, 0.9)
      tailed(stance, part, { much: 0, up: 4 })
      return stance
    },
  }
}
