// whole.js: finds the whole numbers of a grid (grid.js): one is rounded after the other, and then it is looked whether one more or
// one less would do better.
import { less, plus } from './sums.js'

const PAIRS = 16 // others that a whole number is tried together with
const ROUNDS = 12 // times that what fell together is held apart and all are rounded anew, at most,
const WORK = 1e8 // and with many of them as often as this has their third power in it, but twice at least: each time takes so long

// Rounding finds whole numbers z for which z · S z / 2 - w · z is about as small as can be, and each of the sums `apart` is 1 at
// least, or as much as it says, as far as that goes. What it learns for one w it goes on with for the next, which is much the same.
export class Rounding {
  constructor(s, many, apart) {
    Object.assign(this, { s, many, apart })
    this.inverse = many ? inverted(s, many) : null
    this.held = new Set(apart.filter((one) => one.is !== undefined)) // sums that are held at what they have to be: those that would fall together otherwise, too
    this.ways = [true, false] // of rounding, the surest first or the cheapest: the better one is gone on with
  }

  // loose are the numbers for which it is as small as can be, whole or not.
  loose(w) {
    const { many, inverse } = this
    return Float64Array.from({ length: many }, (_, i) => {
      let sum = 0
      for (let j = 0; j < many; j++) sum += inverse[i * many + j] * w[j]
      return sum
    })
  }

  cost(z, w) {
    const { s, many } = this
    let sum = 0
    for (let i = 0; i < many; i++) {
      let row = 0
      for (let j = 0; j < many; j++) row += s[i * many + j] * z[j]
      sum += z[i] * (row / 2 - w[i])
    }
    return sum
  }

  of(w) {
    const { s, many, apart, held, inverse } = this
    if (!many) return new Float64Array(0)
    const isLess = (one, other) => !other || one.wrong.length < other.wrong.length || (one.wrong.length === other.wrong.length && one.much < other.much - 1e-9)
    let best = null
    const rounds = Math.max(2, Math.min(ROUNDS, Math.floor(WORK / many ** 3)))
    for (let round = 0; round < rounds; round++) {
      let own = null
      for (const surest of this.ways) {
        const z = better(s, w, many, inTurn(inverse, w, many, surest, lastOf(held)), apart)
        const one = { z, surest, much: this.cost(z, w), wrong: apart.filter((sum) => offOf(sum, z) < -0.5) }
        if (isLess(one, own)) own = one
      }
      this.ways = [own.surest]
      if (isLess(own, best)) best = own
      const more = own.wrong.filter((sum) => !held.has(sum))
      if (!more.length) break
      // The nearest ones first: with those apart others often are as well.
      for (const sum of more.slice(0, Math.max(1, Math.ceil(more.length / 2)))) held.add(sum)
    }
    return best.z
  }
}

// offOf is how far a sum is above what it has to be: less than nothing where it falls short, or is not just that.
function offOf({ pairs, least, is }, z) {
  let sum = 0
  for (const [i, n] of pairs) sum += z[i] * n
  return is === undefined ? sum - least : -Math.abs(sum - is)
}

// lastOf gives of some sums that are held those that go together, and of each a number that is in it just once: that one is
// left for the end, when it follows from the others and is a whole one because they are.
function lastOf(held) {
  const own = []
  const last = new Map() // such a number -> what it is, as a Map of the others; '' is a number by itself
  for (const sum of held) {
    let rest = new Map([['', -(sum.is ?? sum.least)]].filter(([, n]) => n))
    for (const [i, n] of sum.pairs) rest = plus(rest, last.get(i) ?? [[i, 1]], n)
    const [found] = [...rest].filter(([i, n]) => i !== '' && Math.abs(n) === 1).sort(([i], [j]) => i - j)
    if (!found) continue
    const [i, n] = found
    rest.delete(i)
    const is = n > 0 ? less(rest) : rest
    for (const [j, other] of last) if (other.has(i)) last.set(j, plus(new Map([...other].filter(([k]) => k !== i)), is, other.get(i)))
    last.set(i, is)
    own.push(sum)
  }
  return { held: own, last: new Set(last.keys()) }
}

// inTurn rounds one number after the other: the one that is nearest to a whole one, or that costs least. The others follow it.
// The sums that are held are so from the beginning, and the numbers `last` come at the end (lastOf).
function inTurn(inverse, w, many, surest, { held, last }) {
  const p = inverse.slice()
  const z = new Float64Array(many)
  for (let i = 0; i < many; i++) for (let j = 0; j < many; j++) z[i] += p[i * many + j] * w[j]
  const row = new Float64Array(many)
  // hold has a sum of the numbers be one that is said, and the others go where it is best then.
  const hold = (sum, value) => {
    row.fill(0)
    for (const [k, n] of sum) for (let j = 0; j < many; j++) row[j] += p[k * many + j] * n
    let own = 0
    let now = 0
    for (const [k, n] of sum) {
      own += row[k] * n
      now += z[k] * n
    }
    // One that follows from those that are held already cannot be moved any more.
    if (!(own > 1e-9 * Math.abs(inverse[sum[0][0] * (many + 1)]))) return
    const by = (value - now) / own
    for (let i = 0; i < many; i++) z[i] += row[i] * by
    for (let i = 0; i < many; i++) {
      const share = row[i] / own
      if (share) for (let j = 0; j < many; j++) p[i * many + j] -= share * row[j]
    }
  }
  for (const { pairs, least, is } of held) hold(pairs, is ?? least)
  const left = new Set([...z.keys()].filter((i) => !last.has(i)))
  const end = [...last]
  while (left.size || end.length) {
    if (!left.size) left.add(end.pop())
    let [k, least] = [-1, Infinity]
    for (const i of left) {
      const off = Math.abs(z[i] - Math.round(z[i]))
      const much = surest ? off : (off * off) / Math.max(p[i * many + i], 1e-12)
      if (much < least) [k, least] = [i, much]
    }
    left.delete(k)
    const value = Math.round(z[k])
    hold([[k, 1]], value)
    z[k] = value
  }
  return z.map(Math.round)
}

// Room says how far each of the sums `apart` is from falling together while numbers change, and whether a change may be.
class Room {
  constructor(apart, z, many) {
    Object.assign(this, { apart, z })
    this.sumsWith = Array.from({ length: many }, () => []) // of each number: the sums that it is in, and how often
    this.left = apart.map((sum) => offOf(sum, z))
    apart.forEach(({ pairs }, k) => pairs.forEach(([i, n]) => this.sumsWith[i].push([k, n])))
  }

  isBad(k, by) {
    return this.apart[k].is === undefined ? by < 0 && this.left[k] + by < 0 : by !== 0 && this.left[k] === 0
  }

  // fits says whether the i-th number may become more by a, and the j-th by b at once; j is -1 for the one alone.
  fits(i, a, j, b) {
    return this.isFine(i, a, j, b) && (j < 0 || this.isFine(j, b, i, a))
  }

  isFine(i, a, j, b) {
    for (const [k, n] of this.sumsWith[i]) {
      let by = n * a
      if (j >= 0) for (const [l, m] of this.sumsWith[j]) if (l === k) by += m * b
      if (this.isBad(k, by)) return false
    }
    return true
  }

  moved(i) {
    for (const [k] of this.sumsWith[i]) this.left[k] = offOf(this.apart[k], this.z)
  }
}

// closest are for each number those others that have most to do with it.
const closest = (s, many) => Array.from({ length: many }, (_, i) => {
  const share = (j) => Math.abs(s[i * many + j]) / Math.sqrt(Math.max(s[i * many + i] * s[j * many + j], 1e-30))
  return Array.from({ length: many }, (__, j) => j).filter((j) => j !== i).sort((j, k) => share(k) - share(j) || j - k).slice(0, PAIRS)
})

// better goes on as long as one more or one less of a number, or of two of them, does better, and nothing falls together by it.
function better(s, w, many, z, apart) {
  const slope = Float64Array.from({ length: many }, (_, i) => {
    let sum = -w[i]
    for (let j = 0; j < many; j++) sum += s[i * many + j] * z[j]
    return sum
  })
  const room = new Room(apart, z, many)
  // Of two at once only those are tried that have much to do with one another.
  const pairs = closest(s, many)
  const move = (i, by) => {
    z[i] += by
    for (let j = 0; j < many; j++) slope[j] += s[i * many + j] * by
    room.moved(i)
  }
  // best is what a change of the i-th number by a brings, with another one or without: [how much, i, a, j, by].
  const best = (i, a, so) => {
    let out = so
    const one = a * slope[i] + s[i * many + i] / 2
    if (one < out[0] && room.fits(i, a, -1, 0)) out = [one, i, a, -1, 0]
    for (const j of pairs[i]) {
      const by = slope[j] + a * s[i * many + j] > 0 ? -1 : 1
      const both = one - Math.abs(slope[j] + a * s[i * many + j]) + s[j * many + j] / 2
      if (both < out[0] && room.fits(i, a, j, by)) out = [both, i, a, j, by]
    }
    return out
  }
  for (let round = 0; round < many * 4; round++) {
    let now = [-1e-7, -1, 0, -1, 0]
    for (let i = 0; i < many; i++) for (const a of [1, -1]) now = best(i, a, now)
    if (now[1] < 0) break
    move(now[1], now[2])
    if (now[3] >= 0) move(now[3], now[4])
  }
  return z
}

// inverted is the inverse of a matrix that is the same on both sides of its middle. Where some of its unknowns may all move
// together it has none: a little that holds them where they are gives it one.
function inverted(s, many) {
  let mean = 0
  for (let i = 0; i < many; i++) mean += s[i * many + i] / many
  const hold = Math.max(mean, 1e-12) * 1e-6
  const l = new Float64Array(many * many)
  for (let j = 0; j < many; j++) {
    for (let i = j; i < many; i++) {
      let sum = s[i * many + j] + (i === j ? hold : 0)
      for (let k = 0; k < j; k++) sum -= l[i * many + k] * l[j * many + k]
      l[i * many + j] = i === j ? Math.sqrt(Math.max(sum, hold)) : sum / l[j * many + j]
    }
  }
  const out = new Float64Array(many * many)
  const x = new Float64Array(many)
  for (let c = 0; c < many; c++) {
    for (let i = 0; i < many; i++) {
      let sum = i === c ? 1 : 0
      for (let k = 0; k < i; k++) sum -= l[i * many + k] * x[k]
      x[i] = sum / l[i * many + i]
    }
    for (let i = many - 1; i >= 0; i--) {
      let sum = x[i]
      for (let k = i + 1; k < many; k++) sum -= l[k * many + i] * x[k]
      x[i] = sum / l[i * many + i]
      out[i * many + c] = x[i]
    }
  }
  return out
}
