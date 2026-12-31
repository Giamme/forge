// acts.js: what a figure (figure.js) does on the spot: it breathes, waves, sits down, jumps, looks about, strikes. And the
// way from any of its movements, those of gaits.js with them, to the keys of a clip.
import { rounded, STILL, add, anglesOf, between, clamp, distance, length, spin, sub, turnBetween, turned, unit } from '../geo/vec.js'
import { valueAt } from './clip.js'
import { Stance } from './figure.js'
import { SIDES, about, armed, flap, heightOf, legsOf, outFor, pace, planted, run, sideOf, slither, steady, tailed, trot, walk } from './gaits.js'
import { softer } from './soft.js'

const { PI, cos, max, min, sin, sqrt } = Math

// soft goes from 0 to 1 between two times, and stays there.
const soft = (time, from, to) => {
  const t = clamp((time - from) / (to - from || 1e-9), 0, 1)
  return t * t * (3 - 2 * t)
}
// keyed is a line through keys [time, value].
const keyed = (keys) => (time) => valueAt(keys, time)

// standing puts the feet of a stance where they stand at rest, under hips that went elsewhere. bent is how much the feet
// lift their heels.
function standing(stance, { pitch = 0, off = [0, 0, 0], legs = legsOf(stance.figure) } = {}) {
  for (const leg of legs) {
    const pivot = pitch > 0 ? leg.ball : leg.heel
    const [x, , z] = add(add(pivot, off), spin(about.x(pitch), sub(leg.ankle, pivot)))
    planted(stance, leg, { ankle: [x, heightOf(leg, pitch, min(0, pitch)) + off[1], z], pitch, toes: min(0, pitch) })
  }
}

const armsDown = (stance, out, more = {}) => {
  for (const side of SIDES) armed(stance, side, { out, bend: 14, swing: 0, ...more, ...more[side] })
}
const sizeOf = (figure) => {
  const [leg] = legsOf(figure)
  return leg?.long ?? distance(figure.place('hips') ?? [0, 0, 0], figure.place('head') ?? [0, 0.5, 0])
}

function idle(figure, { amount = 1, time = 4, arms = null }) {
  const long = sizeOf(figure)
  const legs = [...legsOf(figure), ...legsOf(figure, 'front '), ...legsOf(figure, 'back ')]
  const out = arms ?? outFor(figure)
  return {
    length: time,
    at: (seconds) => {
      const part = seconds / time
      // It breathes twice while it shifts its weight once.
      const [breath, sway] = [sin(4 * PI * part - PI / 2) * amount, sin(2 * PI * part) * amount]
      const stance = new Stance(figure)
      stance.shift = [0.018 * long * sway, (0.004 * breath - 0.012) * long * amount, 0]
      stance.turn('hips', about.z(1.2 * sway))
      stance.turn('spine', turned(about.z(-1.2 * sway), about.x(-0.8 * breath)))
      stance.turn('chest', turned(about.z(-0.8 * sway), about.x(-1.6 * breath)))
      for (const side of SIDES) stance.turn(`${side} shoulder`, about.z(sideOf(side) * 1.6 * breath))
      standing(stance, { legs })
      armsDown(stance, out + 1.2 * breath, { bend: 13 + 2 * breath, swing: 1.5 * sway })
      steady(stance, 0.9)
      stance.turn('head', turned(about.y(5 * amount * sin(2 * PI * part + 0.8)), about.x(1.5 * amount * sin(4 * PI * part))))
      for (const side of SIDES) stance.turn(`${side} upper wing`, about.z(sideOf(side) * 1.5 * breath))
      tailed(stance, part, { much: 6 * amount, up: 1.5 })
      return stance
    },
  }
}

function jump(figure, { amount = 1, time, arms = null }) {
  const long = sizeOf(figure)
  const high = 0.42 * long * amount // that the hips go up over where they stand
  const legs = legsOf(figure)
  if (legs.length < 2) throw new Error('it has no two legs to jump with')
  // It falls as things fall: up and down again takes as long as it takes.
  const air = 2 * sqrt((2 * high) / 9.81)
  const own = { crouch: 0.42, push: 0.16, land: 0.16, rise: 0.5 }
  const plain = own.crouch + own.push + air + own.land + own.rise
  const k = time ? time / plain : 1
  const t1 = own.crouch
  const t2 = t1 + own.push
  const t3 = t2 + air
  const t4 = t3 + own.land
  const [deep, lift] = [0.3 * long * min(1.2, 0.7 + 0.3 * amount), 0.055 * long]
  const speed = 9.81 * (air / 2)
  // The way of the hips: down, up through the legs, through the air, and into the knees again.
  const hips = (t) => {
    if (t < t1) return -deep * soft(t, 0, t1 * 0.85)
    if (t < t2) return hermite(-deep, lift, 0, speed * own.push, (t - t1) / own.push)
    if (t < t3) return lift + speed * (t - t2) - (9.81 * (t - t2) ** 2) / 2
    if (t < t4) return hermite(lift, -deep * 0.8, -speed * own.land, 0, (t - t3) / own.land)
    return -deep * 0.8 * (1 - soft(t, t4, plain))
  }
  const swing = keyed([[0, 0], [t1, -48], [t2, 70], [t2 + air * 0.5, 95], [t3, 40], [t4, -12], [plain, 0]])
  const lean = keyed([[0, 0], [t1, 34], [t2, 4], [t2 + air * 0.5, 8], [t3, 10], [t4, 30], [plain, 0]])
  const heels = keyed([[0, 0], [t1 + own.push * 0.35, 0], [t2, 52], [t3, 26], [t3 + own.land * 0.55, 0], [plain, 0]])
  const out = arms ?? outFor(figure)
  return {
    length: plain * k,
    play: 'once',
    high,
    at: (seconds) => {
      const t = seconds / k
      const stance = new Stance(figure)
      const rises = hips(t)
      stance.shift = [0, rises, -0.09 * long * (lean(t) / 34)]
      stance.turn('hips', about.x(lean(t) * 0.55))
      stance.turn('spine', about.x(lean(t) * 0.35))
      stance.turn('chest', about.x(lean(t) * 0.25))
      const pitch = heels(t)
      if (t > t2 && t < t3) {
        // In the air the legs go along, a little drawn up.
        const u = (t - t2) / air
        const goes = rises - lift
        const drawn = 0.1 * long * sin(PI * u) ** 2 * min(1, amount)
        standing(stance, { pitch, legs, off: [0, goes + drawn, 0] })
      } else standing(stance, { pitch, legs })
      armsDown(stance, out, { swing: swing(t), bend: 16 + 26 * soft(Math.abs(swing(t)), 10, 60) })
      steady(stance, 0.7)
      return stance
    },
  }
}
const hermite = (a, b, va, vb, u) => a * (2 * u ** 3 - 3 * u * u + 1) + va * (u ** 3 - 2 * u * u + u) + b * (3 * u * u - 2 * u ** 3) + vb * (u ** 3 - u * u)

// raised has an arm stand so that its bones go two ways of the figure, by a part.
function raised(stance, side, first, second, much, hand = second) {
  const { figure } = stance
  const [upper, lower, end] = ['upper arm', 'lower arm', 'hand'].map((one) => `${side} ${one}`)
  const own = (role, to) => (figure.has(to) ? figure.place(to) : figure.tip(role))
  for (const [role, goes, next] of [[upper, first, lower], [lower, second, end], [end, hand, '']]) {
    if (!figure.has(role)) continue
    const went = unit(sub(own(role, next), figure.place(role)))
    const chest = stance.whole(figure.up.get(figure.bones.get(upper)))
    const to = turned(chest, turnBetween(went, goes))
    stance.face(role, between(stance.whole(stance.name(role)), to, much))
  }
}

function wave(figure, { amount = 1, time = 2.6, side = 'right', count = 3, arms = null }) {
  if (!figure.has(`${side} upper arm`, `${side} lower arm`)) throw new Error(`it has no ${side} arm to wave with`)
  const s = sideOf(side)
  const out = arms ?? outFor(figure)
  const [up, down] = [0.5, time - 0.55]
  return {
    length: time,
    play: 'once',
    roles: [`${side} arm`, 'head', 'trunk'],
    at: (seconds) => {
      const stance = new Stance(figure)
      const much = soft(seconds, 0.05, up) * (1 - soft(seconds, down, time))
      const waves = sin(((seconds - up) / (down - up)) * count * 2 * PI) * soft(seconds, up * 0.7, up * 1.2) * (1 - soft(seconds, down - 0.15, down + 0.1))
      const angle = ((16 + 26 * amount * waves) * PI) / 180
      stance.turn('spine', about.z(-s * 1.5 * much))
      stance.turn('chest', about.z(-s * 2.5 * much))
      armsDown(stance, out)
      raised(stance, side, unit([s * 0.86, -0.12, 0.34]), unit([s * sin(angle), cos(angle), 0.26]), much, unit([s * sin(angle * 1.5), cos(angle * 1.5), 0.16]))
      stance.turn('head', about.z(s * 5 * much))
      return stance
    },
  }
}

function sit(figure, { amount = 1, time = 1.6, height, arms = null }) {
  const legs = legsOf(figure)
  if (legs.length < 2) throw new Error('it has no two legs to sit down with')
  const [leg] = legs
  const long = leg.long
  const hips = figure.place('hips')
  const under = hips[1] - max(...legs.map((one) => one.hip[1])) // the hips over their joints
  const seat = height === undefined ? leg.low + distance(leg.ankle, figure.place(leg.roles[1])) + (leg.ankle[1] - leg.low) : height
  // It sits on its skin, not on its bones.
  const thick = figure.thick(leg.roles[0])
  const to = [0, seat + thick + under - hips[1], -distance(leg.hip, figure.place(leg.roles[1])) * 0.92]
  const out = arms ?? outFor(figure)
  return {
    length: time,
    play: 'once',
    seat,
    at: (seconds) => {
      const stance = new Stance(figure)
      const [goes, back_] = [soft(seconds, time * 0.12, time * 0.9) * amount, soft(seconds, 0, time * 0.7) * amount]
      const lean = 34 * sin(PI * clamp(seconds / (time * 0.95), 0, 1)) ** 1.5 * amount
      stance.shift = [0, to[1] * goes, to[2] * back_]
      stance.turn('hips', about.x(lean * 0.7 - 6 * goes))
      stance.turn('spine', about.x(lean * 0.3 + 3 * goes))
      stance.turn('chest', about.x(lean * 0.15 + 2 * goes))
      standing(stance, { legs })
      armsDown(stance, out, { swing: 20 * goes + lean * 0.6, bend: 14 + 36 * goes })
      steady(stance, 0.85)
      return stance
    },
    drop: long,
  }
}

function lookAround(figure, { amount = 1, time = 4 }) {
  const turn = keyed([[0, 0], [time * 0.16, 52 * amount], [time * 0.38, 46 * amount], [time * 0.6, -50 * amount], [time * 0.82, -45 * amount], [time, 0]])
  const tilt = keyed([[0, 0], [time * 0.2, -4], [time * 0.42, 3], [time * 0.62, -7], [time * 0.82, 2], [time, 0]])
  return {
    length: time,
    roles: ['head', 'trunk'],
    at: (seconds) => {
      const stance = new Stance(figure)
      // The chest goes along a little later, and the head is ahead of the neck.
      const [now, late] = [turn(seconds), turn(max(0, seconds - time * 0.035))]
      stance.turn('spine', about.y(late * 0.1))
      stance.turn('chest', about.y(late * 0.14))
      stance.turn('neck', about.y(now * 0.3))
      stance.turn('head', turned(about.y(now * 0.46), about.x(tilt(seconds))))
      return stance
    },
  }
}

// nods is a yes or a no of the head, with the neck.
const nods = (axis, much) => (figure, { amount = 1, time = 1.6, count = 2 }) => ({
  length: time,
  roles: ['head'],
  at: (seconds) => {
    const stance = new Stance(figure)
    const turn = much * amount * sin((seconds / time) * count * 2 * PI) * sin((PI * seconds) / time)
    stance.turn('neck', about[axis](turn * 0.35))
    stance.turn('head', about[axis](turn * 0.65))
    return stance
  },
})

function strike(figure, { amount = 1, time = 1.25, side = 'right', arms = null }) {
  if (!figure.has(`${side} upper arm`, `${side} lower arm`)) throw new Error(`it has no ${side} arm to strike with`)
  const s = sideOf(side)
  const other = side === 'left' ? 'right' : 'left'
  const legs = legsOf(figure)
  const long = sizeOf(figure)
  const out = arms ?? outFor(figure)
  const at = (list) => keyed(list.map(([t, n]) => [t * time, n]))
  // It draws back slowly, strikes in a tenth of a second, goes on past it, and comes to rest.
  const [draw, hit, past] = [0.42, 0.52, 0.64]
  const twist = at([[0, 0], [draw, -38], [draw + 0.03, -36], [hit, 26], [past, 38], [1, 0]])
  const lean = at([[0, 0], [draw, -9], [hit, 16], [past, 21], [1, 0]])
  const goes = at([[0, 0], [draw, -0.05], [hit, 0.05], [past, 0.07], [1, 0]])
  const low = at([[0, 0], [draw, -0.035], [hit, -0.07], [past, -0.08], [1, 0]])
  const ways = [
    // when, the way of the upper arm, of the lower one, and how much of it there is
    [0, [s * 0.2, -1, 0], [s * 0.1, -1, 0.2]],
    [draw, unit([s * 0.72, 0.52, -0.46]), unit([-s * 0.1, 0.62, -0.78])],
    [hit, unit([s * 0.3, 0.2, 0.93]), unit([-s * 0.05, 0.05, 1])],
    [past, unit([-s * 0.4, -0.62, 0.68]), unit([-s * 0.52, -0.72, 0.45])],
    [1, [s * 0.2, -1, 0], [s * 0.1, -1, 0.2]],
  ]
  const wayAt = (part, n) => {
    const i = clamp(ways.findIndex(([t]) => t > part) - 1, 0, ways.length - 2)
    const j = part >= 1 ? ways.length - 2 : i
    const [from, to] = [ways[j], ways[j + 1]]
    const t = clamp((part - from[0]) / (to[0] - from[0]), 0, 1)
    const eased = to[0] === hit ? t * t : to[0] === past ? 1 - (1 - t) ** 2 : t * t * (3 - 2 * t)
    return spin(between(STILL, turnBetween(from[n], to[n]), eased), from[n])
  }
  return {
    length: time,
    play: 'once',
    hit: hit * time,
    at: (seconds) => {
      const part = clamp(seconds / time, 0, 1)
      const stance = new Stance(figure)
      const turn = -s * twist(seconds) * amount
      stance.shift = [0, low(seconds) * long * amount, goes(seconds) * long * amount * 1.6]
      stance.turn('hips', turned(about.y(turn * 0.35), about.x(lean(seconds) * 0.3 * amount)))
      stance.turn('spine', turned(about.y(turn * 0.35), about.x(lean(seconds) * 0.4 * amount)))
      stance.turn('chest', turned(about.y(turn * 0.5), about.x(lean(seconds) * 0.45 * amount)))
      if (legs.length === 2) standing(stance, { legs })
      armed(stance, other, { out: out + 14 * soft(part, 0, 0.4) * (1 - soft(part, 0.75, 1)), swing: 34 * soft(part, 0.05, 0.4) * (1 - soft(part, 0.46, 0.7)) - 12 * soft(part, 0.5, 0.65) * (1 - soft(part, 0.75, 1)), bend: 16 + 48 * soft(part, 0, 0.4) * (1 - soft(part, 0.75, 1)) })
      armed(stance, side, { out, bend: 14 })
      raised(stance, side, wayAt(part, 1), wayAt(part, 2), amount * soft(part, 0, 0.18) * (1 - soft(part, 0.8, 1)))
      steady(stance, 0.8)
      return stance
    },
  }
}

// ---- all of them

// takes is what of a movement can be said beside its amount and its time; counts how often it is done in one go by itself.
export const ACTS = {
  walk: { label: 'Walk', about: 'walks on its two legs, or on four', make: (figure, how) => (figure.has('left back upper leg') ? pace : walk)(figure, how), goes: true, takes: ['speed', 'arms', 'travel'] },
  run: { label: 'Run', about: 'runs on two legs; an animal trots', make: (figure, how) => (figure.has('left back upper leg') ? trot : run)(figure, how), goes: true, takes: ['speed', 'arms', 'travel'] },
  trot: { label: 'Trot', about: 'an animal on four legs, two and two', make: trot, goes: true, takes: ['speed', 'travel'] },
  idle: { label: 'Stand', about: 'stands, breathes and shifts its weight', make: idle, takes: ['arms'] },
  jump: { label: 'Jump', about: 'crouches, jumps and lands on the spot', make: jump, takes: ['arms'] },
  wave: { label: 'Wave', about: 'raises an arm and waves', make: wave, takes: ['side', 'arms'], counts: 3 },
  sit: { label: 'Sit down', about: 'sits down on something behind it, as high as its knees or as height says', make: sit, takes: ['height', 'arms'] },
  'look around': { label: 'Look about', about: 'looks to one side and to the other', make: lookAround, takes: [] },
  attack: { label: 'Strike', about: 'draws an arm back and strikes over the shoulder', make: strike, takes: ['side', 'arms'] },
  flap: { label: 'Flap', about: 'a bird beats its wings', make: flap, takes: [] },
  slither: { label: 'Slither', about: 'a snake goes along in its bends', make: slither, goes: true, takes: ['speed', 'travel'] },
  nod: { label: 'Nod', about: 'says yes', make: nods('x', 26), takes: [], counts: 2 },
  shake: { label: 'Shake', about: 'says no', make: nods('y', 34), takes: [], counts: 2 },
}

const PACE = 60 // moments a second that a movement is worked out at
const SLOW = 24
const CLOSE = 0.12 // degrees that a key may leave it off by: a foot does not slide by that

// keysOf are the tracks of what a figure does: { name: { rotation, position } }, with few keys each. from is when in the clip
// it begins, count how often it is done, and only the bones that keep it to some.
export function keysOf(figure, act, { from = 0, count = 1, only = null, close = CLOSE } = {}) {
  const loops = (act.play ?? 'loop') === 'loop'
  // What takes long goes slowly: it needs fewer moments a second.
  const steps = clamp(Math.round(act.length * PACE), 16, clamp(Math.round(act.length * SLOW), 100, 600))
  const moments = Array.from({ length: steps + 1 }, (_, i) => (act.length * i) / steps)
  const stances = moments.map((time, i) => act.at(loops && i === steps ? 0 : time))
  const used = new Set(stances.flatMap((stance) => [...stance.turns.keys()]))
  const tracks = {}
  for (const name of figure.names) {
    if (!used.has(name) || (only && !only.has(name))) continue
    let last = figure.places.get(name).object.rotation ?? [0, 0, 0]
    const rest = last
    const list = stances.map((stance, i) => {
      last = onwards(anglesOf(figure.told(name, stance.turns.get(name) ?? STILL)), last)
      return { time: moments[i], value: last }
    })
    const keys = few(list, close, rest)
    if (keys) tracks[name] = { rotation: keys }
  }
  const { root } = figure
  if (!only || only.has(root)) {
    const rest = figure.places.get(root).object.position ?? [0, 0, 0]
    const size = max(...figure.names.map((name) => length(sub(figure.at.get(name), figure.at.get(root)))), 1e-6)
    const keys = few(stances.map((stance, i) => ({ time: moments[i], value: figure.gone(stance.shift) })), size * 2e-4, rest)
    if (keys) tracks[root] = { position: keys, ...tracks[root] }
  }
  const places = (field) => (field === 'position' ? 5 : 2)
  for (const fields of Object.values(tracks)) {
    for (const [field, keys] of Object.entries(fields)) {
      const all = Array.from({ length: count }, (_, n) => keys.slice(n && keys.length > 1 ? 1 : 0).map(([time, value]) => [Math.round((from + n * act.length + time) * 1000) / 1000, rounded(value, places(field))])).flat()
      fields[field] = all
    }
  }
  return tracks
}

// few are the keys that tell some moments, or null where nothing moves from where it is at rest.
function few(list, close, rest) {
  const off = (value, to) => max(...value.map((n, k) => Math.abs(n - to[k])))
  if (list.every(({ value }) => off(value, rest) < close / 4)) return null
  if (list.every(({ value }) => off(value, list[0].value) < close / 4)) return [[list[0].time, list[0].value]]
  return (softer(list, close, list.length - 1) ?? list).map(({ time, value }) => [time, value])
}

// onwards has three angles go on from those before: two sets of them, and whole rounds more or less, say the same turn.
export function onwards([x, y, z], last) {
  const ways = [[x, y, z], [x + 180, 180 - y, z + 180]].map((way) => way.map((n, k) => n + 360 * Math.round((last[k] - n) / 360)))
  const far = ways.map((way) => way.reduce((sum, n, k) => sum + Math.abs(n - last[k]), 0))
  return far[1] < far[0] - 1e-6 ? ways[1] : ways[0]
}


// tried is a pose that shows how a skin bends: one arm raised with a bent elbow, one to the front, a knee lifted, the head
// turned; and of what is no person, each limb bent a little. It is a clip that stands still.
export function tried(figure) {
  const stance = new Stance(figure)
  const has = (...roles) => figure.has(...roles)
  if (has('left upper arm', 'left lower arm')) {
    const s = 1
    raised(stance, 'left', unit([s * 0.94, 0.3, 0.1]), unit([s * 0.1, 1, 0.12]), 1)
    if (has('right upper arm', 'right lower arm')) raised(stance, 'right', unit([-s * 0.35, -0.55, 0.75]), unit([s * 0.25, 0.1, 1]), 1)
    stance.turn('spine', about.y(8))
    stance.turn('chest', about.y(10))
    stance.turn('head', about.y(24))
  }
  if (has('left upper leg', 'left lower leg', 'left foot') && !has('left upper wing')) {
    stance.turn('left upper leg', about.x(-75))
    stance.turn('left lower leg', about.x(88))
    stance.turn('right upper leg', about.x(10))
  } else if (has('left back upper leg')) {
    for (const [role, a, b] of [['left front', -38, 60], ['right front', 24, 10], ['left back', 28, 24], ['right back', -34, 40]]) {
      stance.turn(`${role} upper leg`, about.x(a))
      stance.turn(`${role} lower leg`, about.x(b))
    }
    stance.turn('neck', about.x(-14))
    stance.turn('head', about.y(24))
    tailed(stance, 0.3, { much: 16 })
  } else if (has('left upper wing')) {
    for (const side of SIDES) for (const [wing, turn] of [['upper wing', 32], ['lower wing', 18], ['wing tip', 22]]) stance.turn(`${side} ${wing}`, about.z(sideOf(side) * turn))
  } else if (!has('left upper arm', 'left lower arm')) {
    // A chain rolls up by a half.
    const chain = figure.names
    chain.slice(1).forEach((name) => stance.put(name, about[Math.abs(figure.places.get(name).object.bone[1]) > 0.8 * length(figure.places.get(name).object.bone) ? 'z' : 'y'](100 / Math.max(1, chain.length - 1))))
  }
  const tracks = Object.fromEntries([...stance.turns].map(([name, turn]) => [name, { rotation: [[0, rounded(anglesOf(figure.told(name, turn)), 3)]] }]))
  return { length: 1, play: 'once', tracks }
}
