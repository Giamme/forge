// formula.js: a pattern or a mask that somebody writes down as a formula, such as `smooth(0.4, 0.6, noise(x*8, y*8, z*8))`.
// It is read by this file alone and never by the browser: what it can name is what stands here, so nothing in it can be run.
// There are no loops in it, and what each spot may cost has a limit, so that it always comes to an end, and soon. The same
// formula gives the same everywhere: chance goes by places and seeds.
import { CELL, cells, chance, clouds, ridges } from './noise.js'

const MOST = 2000 // letters
const DEEP = 60 // brackets in one another
const COST = 6000 // for one spot, in about billionths of a second: a texture of 1024 has a million spots
const SUM = 26 // of that for an operator

const clamp = (n, low, high) => (n < low ? low : n > high ? high : n)
const step = (from, to, n) => {
  if (from === to) return n < from ? 0 : 1
  const t = clamp((n - from) / (to - from), 0, 1)
  return t * t * (3 - 2 * t)
}
const whole = (n) => (Number.isFinite(n) ? Math.floor(n) % 2147483647 : 0)
const place = (n) => (n > -1e8 && n < 1e8 ? n : 0)

// Functions are [how many it takes at least, at the most, what it costs, what it does]. One that names detail
// as its last has that as a plain number, since what it costs goes by it.
const noises = (does) => (seed) => (x, y, z, detail) => does(place(x), place(y), place(z), detail, seed)
const FUNCTIONS = new Map(Object.entries({
  sin: [1, 1, 40, Math.sin], cos: [1, 1, 40, Math.cos], tan: [1, 1, 40, Math.tan], asin: [1, 1, 40, (n) => Math.asin(clamp(n, -1, 1))], acos: [1, 1, 40, (n) => Math.acos(clamp(n, -1, 1))],
  atan: [1, 2, 50, (y, x = 1) => Math.atan2(y, x)],
  sqrt: [1, 1, 30, (n) => Math.sqrt(Math.max(0, n))], exp: [1, 1, 40, Math.exp], log: [1, 1, 40, (n) => (n > 0 ? Math.log(n) : 0)], pow: [2, 2, 60, (n, p) => (n < 0 && p % 1 ? 0 : n ** p)],
  abs: [1, 1, 28, Math.abs], sign: [1, 1, 28, Math.sign], floor: [1, 1, 28, Math.floor], ceil: [1, 1, 28, Math.ceil], round: [1, 1, 28, Math.round],
  fract: [1, 1, 28, (n) => n - Math.floor(n)], mod: [2, 2, 30, (n, m) => (m ? n - m * Math.floor(n / m) : 0)],
  min: [2, 8, 60, Math.min], max: [2, 8, 60, Math.max], clamp: [1, 3, 30, (n, low = 0, high = 1) => clamp(n, low, high)],
  mix: [3, 3, 30, (a, b, t) => a + (b - a) * t], step: [2, 2, 28, (from, n) => (n < from ? 0 : 1)], smooth: [3, 3, 36, step],
  wave: [1, 1, 45, (n) => 0.5 - 0.5 * Math.cos(n * 2 * Math.PI)], tri: [1, 1, 30, (n) => 1 - Math.abs((n - Math.floor(n)) * 2 - 1)],
  length: [2, 3, 36, (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z)],
})) // prettier-ignore
// Those that go by chance: [least, most places, cost of each round, whether it has rounds, does(seed)(x, y, z, rounds)].
const CHANCES = new Map(Object.entries({
  noise: [1, 3, 66, true, noises((x, y, z, detail, seed) => 0.5 + 0.55 * clouds(x, y, z, detail, seed))],
  ridges: [1, 3, 66, true, noises((x, y, z, detail, seed) => ridges(x, y, z, detail, seed))],
  random: [1, 3, 50, false, noises((x, y, z, _, seed) => chance(whole(x), whole(y), whole(z), seed))],
  cell: [1, 3, 290, false, noises((x, y, z, _, seed) => (cells(x, y, z, seed), CELL[2]))],
  dots: [1, 3, 290, false, noises((x, y, z, _, seed) => (cells(x, y, z, seed), CELL[0]))],
  cracks: [1, 3, 290, false, noises((x, y, z, _, seed) => (cells(x, y, z, seed), Math.min(1, CELL[1] - CELL[0])))],
})) // prettier-ignore

const CONSTANTS = new Map([['pi', Math.PI], ['tau', Math.PI * 2]])
// SPOT are the names for what is known of a spot, in the order of the list that a formula is asked with.
const SPOT = ['x', 'y', 'z', 'across', 'up', 'bx', 'by', 'bz', 'nx', 'ny', 'nz', 'u', 'v', 'edge', 'hollow', 'light', 'relief', 'rough', 'metal', 'bright', 'a', 'b', 'c', 'd', 'seed']
const AT = new Map(SPOT.map((name, i) => [name, i]))
// OUT are names that a formula of a layer may give besides what it comes to.
const OUT = ['high', 'there', 'shade']

// SAYS is what a formula can say, for the guide and for whoever wrote one that does not read.
export const SAYS = [
  'x, y, z: the place in units of scale; bx, by, bz: from 0 to 1 within the body; nx, ny, nz: which way it looks; u, v: on the flat texture',
  'across, up: the place on whichever side of the body a spot looks to, in units of scale: for what lies flat, such as tiles, stitches, letters and stickers. Where one side ends and the next begins it breaks off; x, y, z run through',
  'edge: 1 on an edge; hollow: 1 deep in a hollow; light: how much comes to it; relief: how high what lies beneath stands; rough, metal, bright: what lies beneath, all from 0 to 1',
  'a, b, c, d: numbers of the layer or the mask itself, for sliders; seed; pi, tau',
  '+ - * / % ^, < <= > >= == !=, && || !, and test ? this : that',
  `noise(x, y, z, 4), ridges(x, y, z, 4): soft clouds and sharp crests from 0 to 1, the last a plain number for how many finer ones lie over it; cell, dots, cracks(x, y, z): of cells as pebbles lie a number of its own, how far its middle is, how far its border; random(n, m, k) for whole numbers. The same place and seed give the same, also in another layer: add a number for another one, as noise(x + 9, y, z)`,
  `${[...FUNCTIONS.keys()].join(', ')}. smooth(from, to, n) goes softly from 0 to 1, step(from, n) at once, wave(n) and tri(n) go up and down once in 1`,
  'names of your own, each before it is used, with ; or a new line after it: r = length(x, z); wave(r * 20). One that has a meaning, such as d or v, means yours from then on',
]

// ---- reading

const WORD = /\s*(?:\/\/[^\n]*)?(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-z_][a-z0-9_]*)|(<=|>=|==|!=|&&|\|\||[-+*/%^<>!?:(),;=\n]))/iy

function wordsOf(text) {
  const out = []
  let at = 0
  // A new line ends what came before it, but in brackets, where the line cannot end there, or where the next one goes on.
  let open = 0
  while (at < text.length) {
    const blank = /[ \t\r]*(?:\/\/[^\n]*)?/y
    blank.lastIndex = at
    at += blank.exec(text)[0].length
    if (at >= text.length) break
    if (text[at] === '\n') {
      const last = out.at(-1)
      if (!open && last && !/^\s*(?:\/\/[^\n]*\n\s*)*(?:[-+*%^<>?:&|]|\/(?!\/)|[=!]=)/.test(text.slice(at)) && (last.number !== undefined || last.name || last.sign === ')')) out.push({ sign: ';', at })
      at++
      continue
    }
    WORD.lastIndex = at
    const found = WORD.exec(text)
    if (!found) throw wrong(text, at, `${JSON.stringify(text[at])} means nothing there`)
    const [all, number, name, sign] = found
    if (sign === '(') open++
    if (sign === ')') open--
    out.push(number !== undefined ? { number: Number(number), at } : name !== undefined ? { name, at } : { sign, at })
    at += all.length
  }
  return out
}

const wrong = (text, at, why) => new Error(`the formula does not read at ${JSON.stringify(text.slice(at, at + 16) || 'its end')} (letter ${at + 1}): ${why}`)

// A part of a formula is { cost, run(spot, own) => a number } and, where it is a plain number, { value }.
const plain = (value) => ({ cost: 0, value, run: () => value })
const RULES = [
  { '||': (a, b) => (a || b ? 1 : 0) },
  { '&&': (a, b) => (a && b ? 1 : 0) },
  { '<': (a, b) => (a < b ? 1 : 0), '<=': (a, b) => (a <= b ? 1 : 0), '>': (a, b) => (a > b ? 1 : 0), '>=': (a, b) => (a >= b ? 1 : 0), '==': (a, b) => (a === b ? 1 : 0), '!=': (a, b) => (a !== b ? 1 : 0) },
  { '+': (a, b) => a + b, '-': (a, b) => a - b },
  { '*': (a, b) => a * b, '/': (a, b) => (b ? a / b : 0), '%': (a, b) => (b ? a - b * Math.floor(a / b) : 0) },
].map((rules) => new Map(Object.entries(rules)))
// Those that need not ask for what stands behind them once what stands before says it all: 0 times anything is 0.
const SHORT = {
  '||': (a, b) => (s, o) => (a(s, o) || b(s, o) ? 1 : 0),
  '&&': (a, b) => (s, o) => (a(s, o) && b(s, o) ? 1 : 0),
  '*': (a, b) => (s, o) => {
    const n = a(s, o)
    return n === 0 ? 0 : n * b(s, o)
  },
}

class Reader {
  constructor(text, seed) {
    Object.assign(this, { text, seed, words: wordsOf(text), n: 0, deep: 0, own: new Map(), uses: new Set() })
  }

  get now() {
    return this.words[this.n]
  }
  is = (sign) => this.now?.sign === sign
  fail(why, at = this.now?.at ?? this.text.length) {
    throw wrong(this.text, at, why)
  }
  take(sign) {
    if (!this.is(sign)) this.fail(`${sign} is missing there`)
    this.n++
  }

  // all is the whole of it: { steps, last, uses, gives }.
  all() {
    const steps = []
    let last = null
    while (this.n < this.words.length) {
      if (this.is(';')) {
        this.n++
        continue
      }
      const { name, at } = this.now
      if (name && this.words[this.n + 1]?.sign === '=') {
        // What is known of a spot may be called over: whoever writes d = … means that from then on.
        if (FUNCTIONS.has(name) || CHANCES.has(name)) this.fail(`${name} is a function: take another name`)
        this.n += 2
        const part = this.either()
        if (!this.own.has(name)) this.own.set(name, this.own.size)
        steps.push([this.own.get(name), part])
        last = null
      } else {
        if (last) this.fail('there is one thing that it comes to, and it stands last: give what is before it a name, as r = …;', at)
        last = this.either()
      }
      if (this.now && !this.is(';')) this.fail('an operator, a ; or a new line is missing there')
    }
    if (!last) this.fail(this.words.length ? 'it ends with a name: what it comes to stands last, by itself' : 'it is empty')
    const cost = steps.reduce((sum, [, one]) => sum + one.cost, last.cost)
    if (cost > COST) throw new Error(`the formula takes too long: about ${Math.round(cost / 1000)} s for a texture of 1024, and ${COST / 1000} is the most. What costs is noise and ridges with much detail, and cell, dots and cracks: ask each once, give it a name, and use that`)
    return { steps, last, uses: this.uses, gives: OUT.map((name) => this.own.get(name) ?? -1), many: this.own.size }
  }

  // either is a whole expression.
  either() {
    if (++this.deep > DEEP) this.fail(`there are more than ${DEEP} brackets in one another`)
    const test = this.joined(0)
    if (this.is('?')) {
      this.n++
      const yes = this.either()
      this.take(':')
      const no = this.either()
      this.deep--
      return { cost: test.cost + yes.cost + no.cost + SUM, run: (s, o) => (test.run(s, o) ? yes.run(s, o) : no.run(s, o)) }
    }
    this.deep--
    return test
  }

  joined(level) {
    if (level === RULES.length) return this.signed()
    let left = this.joined(level + 1)
    for (let does; (does = RULES[level].get(this.now?.sign)); ) {
      const { sign } = this.now
      this.n++
      const [a, b] = [left, this.joined(level + 1)]
      const run = SHORT[sign]?.(a.run, b.run) ?? ((s, o) => does(a.run(s, o), b.run(s, o)))
      left = a.value !== undefined && b.value !== undefined ? plain(does(a.value, b.value)) : { cost: a.cost + b.cost + SUM, run }
    }
    return left
  }

  signed() {
    const sign = this.now?.sign
    if (sign === '-' || sign === '+' || sign === '!') {
      if (++this.deep > DEEP) this.fail('there are too many signs in a row')
      this.n++
      const one = this.signed()
      this.deep--
      if (sign === '+') return one
      if (one.value !== undefined) return plain(sign === '-' ? -one.value : one.value ? 0 : 1)
      return { cost: one.cost + SUM, run: sign === '-' ? (s, o) => -one.run(s, o) : (s, o) => (one.run(s, o) ? 0 : 1) }
    }
    const base = this.one()
    if (!this.is('^')) return base
    if (++this.deep > DEEP) this.fail('there are too many powers in a row')
    this.n++
    const by = this.signed()
    this.deep--
    const [, , cost, does] = FUNCTIONS.get('pow')
    if (base.value !== undefined && by.value !== undefined) return plain(does(base.value, by.value))
    if (by.value === 2) return { cost: base.cost + SUM, run: (s, o) => base.run(s, o) ** 2 }
    return { cost: base.cost + by.cost + cost, run: (s, o) => does(base.run(s, o), by.run(s, o)) }
  }

  one() {
    const word = this.now
    if (!word) this.fail('something is missing there')
    this.n++
    if (word.number !== undefined) return plain(word.number)
    if (word.sign === '(') {
      const inside = this.either()
      this.take(')')
      return inside
    }
    const { name, at } = word
    if (!name) this.fail('a number, a name or a bracket is missing there', at)
    if (this.is('(')) return this.asked(name, at)
    if (this.own.has(name)) {
      const n = this.own.get(name)
      return { cost: 4, run: (_, own) => own[n] }
    }
    if (CONSTANTS.has(name)) return plain(CONSTANTS.get(name))
    if (!AT.has(name)) this.fail(FUNCTIONS.has(name) || CHANCES.has(name) ? `${name} is a function: ${name}(…)` : `there is no ${name}: there are ${[...AT.keys(), ...CONSTANTS.keys(), ...this.own.keys()].join(', ')}`, at)
    this.uses.add(name)
    const n = AT.get(name)
    return { cost: 4, run: (spot) => spot[n] }
  }

  // asked is a function with what is in its brackets.
  asked(name, at) {
    const args = []
    this.take('(')
    while (!this.is(')')) {
      if (args.length) this.take(',')
      args.push(this.either())
    }
    this.take(')')
    const few = (least, most) => {
      if (args.length < least || args.length > most) this.fail(`${name} takes ${least === most ? least : `${least} to ${most}`}, and there ${args.length === 1 ? 'is' : 'are'} ${args.length}`, at)
    }
    const [f, g, h] = args
    const spent = args.reduce((sum, one) => sum + one.cost, 0)
    const lucky = CHANCES.get(name)
    if (lucky) {
      const [least, most, cost, rounds, does] = lucky
      few(least, most + (rounds ? 1 : 0))
      let detail = 4
      if (rounds && args.length > most) {
        const { value } = args.pop()
        if (!(value >= 1 && value <= 8)) this.fail(`the last of ${name}, how many finer ones lie over it, is a plain number from 1 to 8`, at)
        detail = Math.round(value)
      }
      // The same place gives the same, wherever it stands: so two layers can go by one pattern.
      const at_ = does(this.seed)
      const go = h ? (s, o) => at_(f.run(s, o), g.run(s, o), h.run(s, o), detail) : g ? (s, o) => at_(f.run(s, o), g.run(s, o), 0, detail) : (s, o) => at_(f.run(s, o), 0, 0, detail)
      return { cost: spent + cost * (rounds ? detail : 1), run: go }
    }
    const known = FUNCTIONS.get(name)
    if (!known) this.fail(`there is no function ${name}: there are ${[...CHANCES.keys(), ...FUNCTIONS.keys()].join(', ')}`, at)
    const [least, most, cost, does] = known
    few(least, most)
    if (args.every((one) => one.value !== undefined)) return plain(does(...args.map((one) => one.value)))
    const run = [null, (s, o) => does(f.run(s, o)), (s, o) => does(f.run(s, o), g.run(s, o)), (s, o) => does(f.run(s, o), g.run(s, o), h.run(s, o))][args.length] ?? ((s, o) => does(...args.map((one) => one.run(s, o))))
    return { cost: spent + cost, run }
  }
}

// formulaOf reads a formula, or says where it is wrong and why: { uses, at }. at(spot, out) reckons it for a list of what is
// SPOT, and gives what it comes to; out, where it is there, gets [value, high, there, shade], those it does not give being
// NaN. What is no number is 0.
export function formulaOf(text, seed = 1) {
  if (text.length > MOST) throw new Error(`the formula has ${text.length} letters, and ${MOST} is the most`)
  const { steps, last, uses, gives, many } = new Reader(text, seed).all()
  const own = new Float64Array(many)
  const safe = (n) => (n > -1e9 && n < 1e9 ? n : 0)
  return {
    uses,
    gives: Object.fromEntries(OUT.map((name, k) => [name, gives[k] >= 0])),
    at(spot, out = null) {
      for (let i = 0; i < steps.length; i++) own[steps[i][0]] = steps[i][1].run(spot, own)
      const value = safe(last.run(spot, own))
      if (out) {
        out[0] = value
        for (let k = 0; k < 3; k++) out[k + 1] = gives[k] < 0 ? NaN : safe(own[gives[k]])
      }
      return value
    },
  }
}

// FORMULA is the field for one, and what goes with it: numbers that it can name, for sliders.
const slider = (about) => ({ kind: 'factor', of: 0.5, min: -10000, max: 10000, about })
export const FORMULA = {
  formula: { kind: 'text', most: MOST, of: null, needed: true, check: (text) => void formulaOf(text), about: 'what it comes to at each spot, from 0 to 1, such as "smooth(0.4, 0.6, noise(x*8, y*8, z*8))"' },
  scale: { kind: 'length', of: 1, some: true, about: 'how many metres 1 of x, y and z is' },
  a: slider('a number that the formula may name, so that a parameter can turn it; b, c and d as well'),
  b: slider('another'),
  c: slider('another'),
  d: slider('another'),
}

// spotted has a formula asked for the i-th spot of a bit: (i, bit, x, y, z, out). x, y and z are where that is in metres, after
// turn and warp; room is as patterns and masks have it.
export function spotted({ formula, scale, a, b, c, d, seed = 1 }, room) {
  const { uses, at } = formulaOf(formula, seed)
  const { box, tile, spots } = room
  const body = ['edge', 'hollow', 'light', 'nx', 'ny', 'nz', 'bx', 'by', 'bz'].filter((name) => uses.has(name))
  if (tile && body.length) throw new Error(`a formula with ${body.join(', ')} is about the form of a body, and a texture with tile lies on none: leave out tile, or those`)
  const bend = uses.has('edge') || uses.has('hollow') ? spots.bend() : null
  const shade = uses.has('hollow') || uses.has('light') ? spots.shade() : null
  const spot = new Float64Array(SPOT.length)
  spot.set([a, b, c, d, seed], AT.get('a'))
  const long = [0, 1, 2].map((k) => box.max[k] - box.min[k] || 1)
  const [X, B, N, U, E] = ['x', 'bx', 'nx', 'u', 'edge'].map((name) => AT.get(name))
  // A square goes on into itself: near its far rims a formula runs into what it has before the near ones.
  const rim = tile * 0.15
  const ends = new Float64Array(4)
  let [side, way] = [2, 1]
  const reckon = (x, y, z, out) => {
    spot[X] = x / scale
    spot[X + 1] = y / scale
    spot[X + 2] = z / scale
    // As a pattern lies on a body from all six sides.
    const [s, t] = side === 0 ? [-z * way, y] : side === 1 ? [x, -z * way] : [x * way, y]
    spot[X + 3] = s / scale
    spot[X + 4] = t / scale
    return at(spot, out)
  }
  return (i, bit, x, y, z, out = null) => {
    const { at: places, looks, n, relief, low, high, state } = bit
    if (!tile) {
      for (let k = 0; k < 3; k++) {
        spot[B + k] = (places[i * 3 + k] - box.min[k]) / long[k]
        spot[N + k] = looks[i * 3 + k]
      }
      const [p, q, r] = [Math.abs(spot[N]), Math.abs(spot[N + 1]), Math.abs(spot[N + 2])]
      side = p > q * 1.0001 && p > r * 1.0001 ? 0 : q > r * 1.0001 ? 1 : 2
      way = spot[N + side] < 0 ? -1 : 1
      if (bend) spot[E] = Math.max(0, bend[n[i]])
      if (shade) {
        spot[E + 1] = Math.min(1, Math.max(0, -(bend?.[n[i]] ?? 0)) * 0.6 + (1 - shade[n[i]]) * 1.15)
        spot[E + 2] = shade[n[i]]
      }
    }
    spot[U] = tile ? places[i * 3] / tile : bit.u[i]
    spot[U + 1] = tile ? places[i * 3 + 1] / tile : bit.v[i]
    if (relief) spot[E + 3] = high > low ? (relief[i] - low) / (high - low) : 1
    if (state) {
      spot[E + 4] = state.rough[i]
      spot[E + 5] = state.metal[i]
      spot[E + 6] = state.r[i] * 0.2126 + state.g[i] * 0.7152 + state.b[i] * 0.0722
    }
    let value = reckon(x, y, z, out)
    if (!tile) return value
    const [p, q] = [(x - (tile - rim)) / rim, (y - (tile - rim)) / rim].map((t) => (t > 0 ? step(0, 1, t) : 0))
    for (const [t, dx, dy] of [[p, tile, 0], [q, 0, tile]]) {
      if (!t) continue
      // In the corner both rims are run into.
      let far = reckon(x - dx, y - dy, z, out && ends)
      if (dy && p) {
        const first = out && ends.slice()
        far += (reckon(x - tile, y - dy, z, out && ends) - far) * p
        if (out) for (let k = 0; k < 4; k++) ends[k] = first[k] + (ends[k] - first[k]) * p
      }
      value += (far - value) * t
      if (out) for (let k = 0; k < 4; k++) out[k] += (ends[k] - out[k]) * t
    }
    return value
  }
}
