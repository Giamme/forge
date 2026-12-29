// motions.js: movements that are ready to give to an object: it nods, spins, bobs. Each makes the keys of a track or
// two around where the object is, for as long as the clip.
import { add, times } from '../geo/vec.js'

const axisOf = (axis) => ['x', 'y', 'z'].map((one) => (one === axis ? 1 : 0))
const turnBy = (o, axis, degrees) => axisOf(axis).map((k, i) => round((o.rotation ?? [0, 0, 0])[i] + k * degrees))
const moveBy = (o, axis, far) => axisOf(axis).map((k, i) => round((o.position ?? [0, 0, 0])[i] + k * far))
const sizeBy = (o, k) => (o.scale ?? [1, 1, 1]).map((n) => round(n * k))
const round = (n) => Math.round(n * 1e5) / 1e5

// beats spreads parts of a movement over its length, as often as it is done.
const beats = (length, count, parts) => Array.from({ length: count }, (_, i) => parts.map(([at, ...rest]) => [round(((i + at) * length) / count), ...rest])).flat()

const closed = (keys, length, value) => [...keys.filter(([time]) => time < length - 1e-6), [length, value]]

export const MOTIONS = {
  nod: {
    label: 'Nod',
    about: 'leans forward and back, as a head says yes',
    axis: 'x',
    amount: 20,
    unit: 'degrees',
    count: 2,
    make: (o, { length, axis, amount, count }) => {
      const still = turnBy(o, axis, 0)
      return { rotation: closed(beats(length, count, [[0, still], [0.35, turnBy(o, axis, amount)], [0.7, turnBy(o, axis, -amount * 0.12)]]), length, still) } // prettier-ignore
    },
  },
  shake: {
    label: 'Shake',
    about: 'turns left and right, as a head says no',
    axis: 'y',
    amount: 18,
    unit: 'degrees',
    count: 2,
    make: (o, { length, axis, amount, count }) => {
      const still = turnBy(o, axis, 0)
      return { rotation: closed(beats(length, count, [[0, still], [0.25, turnBy(o, axis, amount)], [0.75, turnBy(o, axis, -amount)]]), length, still) } // prettier-ignore
    },
  },
  sway: {
    label: 'Sway',
    about: 'leans from side to side, slowly, as a tree in the wind',
    axis: 'z',
    amount: 5,
    unit: 'degrees',
    count: 1,
    make: (o, { length, axis, amount, count }) => {
      const still = turnBy(o, axis, 0)
      return { rotation: closed(beats(length, count, [[0, still], [0.25, turnBy(o, axis, amount)], [0.75, turnBy(o, axis, -amount)]]), length, still) } // prettier-ignore
    },
  },
  spin: {
    label: 'Spin',
    about: 'turns round and round',
    axis: 'y',
    amount: 360,
    unit: 'degrees',
    count: 1,
    make: (o, { length, axis, amount, count }) => ({ rotation: [[0, turnBy(o, axis, 0), 'linear'], [length, turnBy(o, axis, amount * count)]] }), // prettier-ignore
  },
  bob: {
    label: 'Bob',
    about: 'floats up and down',
    axis: 'y',
    amount: 0.05,
    unit: 'metres',
    count: 1,
    make: (o, { length, axis, amount, count }) => {
      const still = moveBy(o, axis, 0)
      return { position: closed(beats(length, count, [[0, still], [0.5, moveBy(o, axis, amount)]]), length, still) } // prettier-ignore
    },
  },
  bounce: {
    label: 'Bounce',
    about: 'falls, bounces and goes up again',
    axis: 'y',
    amount: 0.4,
    unit: 'metres',
    count: 1,
    make: (o, { length, axis, amount, count }) => {
      const [low, high] = [moveBy(o, axis, 0), moveBy(o, axis, amount)]
      const s = o.scale ?? [1, 1, 1]
      const flat = times(s, axisOf(axis).map((k) => (k ? 0.82 : 1.1))).map(round) // prettier-ignore
      return {
        position: closed(beats(length, count, [[0, low, [0.2, 0.7, 0.5, 1]], [0.5, high, [0.5, 0, 0.8, 0.3]]]), length, low), // prettier-ignore
        scale: closed(beats(length, count, [[0, flat], [0.12, s], [0.88, s]]), length, flat), // prettier-ignore
      }
    },
  },
  pulse: {
    label: 'Pulse',
    about: 'grows and shrinks, as a heart beats',
    axis: 'y',
    amount: 0.12,
    unit: 'part of its size',
    count: 1,
    make: (o, { length, amount, count }) => {
      const still = sizeBy(o, 1)
      return { scale: closed(beats(length, count, [[0, still], [0.3, sizeBy(o, 1 + amount)], [0.7, still]]), length, still) } // prettier-ignore
    },
  },
  slide: {
    label: 'Slide',
    about: 'goes to one side and back',
    axis: 'x',
    amount: 0.5,
    unit: 'metres',
    count: 1,
    make: (o, { length, axis, amount, count }) => {
      const still = moveBy(o, axis, 0)
      return { position: closed(beats(length, count, [[0, still], [0.5, moveBy(o, axis, amount)]]), length, still) } // prettier-ignore
    },
  },
  orbit: {
    label: 'Orbit',
    about: 'goes in a ring about the middle of its group',
    axis: 'y',
    amount: 360,
    unit: 'degrees',
    count: 1,
    make: (o, { length, axis, amount, count }) => {
      const at = o.position ?? [0, 0, 0]
      const [u, v] = { x: [1, 2], y: [2, 0], z: [0, 1] }[axis]
      const far = Math.hypot(at[u], at[v]) || 1
      const from = Math.atan2(at[v], at[u])
      const steps = Math.max(8, Math.ceil(Math.abs(amount * count) / 30))
      const keys = Array.from({ length: steps + 1 }, (_, i) => {
        const a = from + ((amount * count * i) / steps) * (Math.PI / 180)
        const to = at.slice()
        to[u] = round(Math.cos(a) * far)
        to[v] = round(Math.sin(a) * far)
        return [round((length * i) / steps), to]
      })
      return { position: keys }
    },
  },
  arrive: {
    label: 'Arrive',
    about: 'grows out of nothing and springs into its size',
    axis: 'y',
    amount: 1,
    unit: 'part of its size',
    count: 1,
    play: 'once',
    make: (o, { length }) => ({ scale: [[0, sizeBy(o, 0.001), 'overshoot'], [round(length * 0.6), sizeBy(o, 1)]] }), // prettier-ignore
  },
}

// motionFor is the tracks of a ready movement for an object, with what is not said filled in.
export function motionFor(kind, object, { length = 2, axis, amount, count } = {}) {
  const motion = MOTIONS[kind]
  return motion.make(object, { length, axis: axis ?? motion.axis, amount: amount ?? motion.amount, count: Math.max(1, Math.round(count ?? motion.count)) })
}

// amountFor is how far a ready movement goes for something of a size [x, y, z]: what goes some metres goes as far as
// fits what moves.
export const amountFor = (kind, size) => MOTIONS[kind].amount * (MOTIONS[kind].unit === 'metres' ? Math.max(0.001, ...size) : 1)

export const shift = (keys, by) => keys.map(([time, value, ...rest]) => [time, add(value, by), ...rest])
