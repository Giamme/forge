// fit.js: finds in a body where the joints of a skeleton are. The body is looked at as cells of a grid (grid.js): legs
// are what is apart below, the neck is where it is narrow above, an arm goes from the place that is furthest out to where it
// widens into the trunk. What cannot be told is taken from how people and animals are built, and said in notes.
import { boxOf, boxJoin, clamp, distance, dot, mix, mul, NOTHING, sub, unit } from '../geo/vec.js'
import { Grid, along, joined, lineOf } from './grid.js'

const [LEFT, RIGHT] = [1, -1] // a body looks to the front, +z: its left is at +x

// Form is a body as all that looks for joints in it needs it.
class Form {
  constructor(bodies) {
    this.box = bodies.reduce((box, { positions }) => boxJoin(box, boxOf(positions)), NOTHING)
    this.grid = joined(new Grid(bodies, this.box))
    this.high = this.box.max[1] - this.box.min[1]
    this.foot = this.box.min[1]
    this.notes = []
    const cells = []
    for (let i = 0; i < this.grid.count; i++) if (this.grid.full[i]) cells.push(i)
    this.cells = cells
  }

  // at is a height as a part of the whole.
  at = (part) => this.foot + part * this.high

  // middle is the middle of the filled cells of a level that keep(x, z) says, in the scene, with how many there are and how
  // far they reach: { at, count, min, max }, or null.
  middle(level, keep = () => true) {
    const { low, cell } = this.grid
    const out = { count: 0, at: [0, this.grid.height(level), 0], min: [Infinity, 0, Infinity], max: [-Infinity, 0, -Infinity] }
    this.grid.slice(level, (i, x, z) => {
      if (!keep(i, x, z)) return
      const [px, pz] = [low[0] + (x + 0.5) * cell, low[2] + (z + 0.5) * cell]
      out.count++
      out.at[0] += px
      out.at[2] += pz
      out.min = [Math.min(out.min[0], px), 0, Math.min(out.min[2], pz)]
      out.max = [Math.max(out.max[0], px), 0, Math.max(out.max[2], pz)]
    })
    if (!out.count) return null
    out.at[0] /= out.count
    out.at[2] /= out.count
    return out
  }
}

// ---- two legs, or four

// feetOf finds what stands on the ground: the parts of the lowest slices, each { side, end, cells }.
function feetOf(form, wide = 0.05) {
  const { grid } = form
  const top = grid.level(form.at(wide))
  const { of, sizes } = grid.parts((i) => grid.placeOf(i)[1] <= top)
  const feet = sizes.map(() => [])
  for (const i of form.cells) if (of[i]) feet[of[i]].push(i)
  return feet.filter((cells) => cells.length > 3).map((cells) => ({ cells, at: middle(grid, cells) }))
}
const middle = (grid, cells) => cells.reduce((sum, i) => grid.spot(i).map((n, k) => sum[k] + n / cells.length), [0, 0, 0])

// joinedAt is the level at which what stands on one cell becomes one body with what stands on any of some others, going up
// from the ground, or null when it never does.
function joinedAt(form, one, others) {
  const { grid } = form
  const [, ny] = grid.many
  const up = new Int32Array(grid.count).fill(-1)
  const root = (i) => {
    while (up[i] !== i) {
      up[i] = up[up[i]]
      i = up[i]
    }
    return i
  }
  for (let level = 0; level < ny; level++) {
    grid.slice(level, (i) => {
      up[i] = i
      for (const way of grid.steps) if (up[i - way] >= 0) up[root(i)] = root(i - way)
    })
    if (up[one] >= 0 && others.some((two) => up[two] >= 0 && root(one) === root(two))) return level
  }
  return null
}

// legOf follows a leg up from its foot to a level: { line: [{ at, wide, min, max }], from the ground up.
function legOf(form, foot, top) {
  const { grid } = form
  const { of } = grid.parts((i) => grid.placeOf(i)[1] < top)
  const number = of[foot.cells[0]]
  const line = []
  for (let level = 0; level < top; level++) {
    const slice = form.middle(level, (i) => of[i] === number)
    if (!slice) continue
    // Where it meets the belly before it meets the other leg, all of that is no leg.
    if (level > top * 0.5 && line.length && slice.count > line.at(-1).count * 1.8) break
    line.push({ ...slice, wide: Math.sqrt(slice.count / Math.PI) * grid.cell })
  }
  return { line, holds: (i) => of[i] === number }
}

const levelOf = (line, y) => line.reduce((best, one) => (Math.abs(one.at[1] - y) < Math.abs(best.at[1] - y) ? one : best))

// jointsOf are the joints of a leg that stands on a foot with toes: { knee, ankle, ball, toe }. hip is where it begins.
function jointsOf(form, { line }, hip) {
  const foot = line[0].at[1] - form.grid.cell / 2
  const long = hip[1] - foot
  const shin = levelOf(line, foot + long * 0.6)
  // A foot reaches further to the front than the shin over it.
  const deep = shin.max[2] - shin.min[2]
  const over = line.findIndex((one) => one.at[1] > foot + long * 0.02 && one.max[2] < shin.max[2] + deep * 0.45)
  const has = over > 0
  const ankleY = clamp(has ? line[over].at[1] + form.grid.cell * 0.5 : foot + long * 0.08, foot + long * 0.05, foot + long * 0.3)
  const low = line.filter((one) => one.at[1] <= ankleY)
  const [heel, toe] = [Math.min(...low.map((one) => one.min[2])), Math.max(...low.map((one) => one.max[2]))]
  const above = levelOf(line, ankleY + long * 0.03)
  const ankle = [above.at[0], ankleY, clamp(above.at[2], heel, toe)]
  const sole = foot + (ankleY - foot) * 0.35
  const x = low.length ? low.reduce((sum, one) => sum + one.at[0] * one.count, 0) / low.reduce((sum, one) => sum + one.count, 0) : ankle[0]
  const front = Math.max(toe, ankle[2] + long * 0.08)
  const kneeY = ankleY + (hip[1] - ankleY) * 0.5
  const knee = levelOf(line, kneeY)
  return {
    // A hair to the front, so that it is plain which way it bends.
    knee: [knee.at[0], kneeY, knee.at[2] + long * 0.012],
    ankle,
    ball: [x, sole, ankle[2] + (front - ankle[2]) * 0.62],
    toe: [x, sole, front],
  }
}

// ---- the trunk, the neck and the head

// runAt is how wide a body is at a level along x through a place, with what is apart from there left out: { wide, from, to }.
function runAt({ grid }, level, x) {
  const [nx, , nz] = grid.many
  const middle = Math.round((x - grid.low[0]) / grid.cell - 0.5)
  let best = { wide: 0 }
  for (let z = 0; z < nz; z++) {
    if (!grid.full[grid.number(middle, level, z)]) continue
    let [from, to] = [middle, middle]
    while (from > 0 && grid.full[grid.number(from - 1, level, z)]) from--
    while (to < nx - 1 && grid.full[grid.number(to + 1, level, z)]) to++
    if (to - from + 1 > best.wide) best = { wide: to - from + 1, from, to }
  }
  return best
}

// neckOf goes down from the crown: where the body is at its narrowest under the head, before it widens to the shoulders.
function neckOf(form, x, low) {
  const { grid } = form
  const top = grid.level(form.box.max[1])
  const runs = Array.from({ length: top + 1 }, (_, level) => runAt(form, level, x).wide)
  // An antenna on the head is no head: that is at least a third as wide as the trunk.
  const trunk = runs.slice(low, top + 1).toSorted((a, b) => a - b)
  const wideEnough = trunk[Math.floor(trunk.length / 2)] * 0.4
  let head = 0
  let least = null
  for (let level = top; level > low; level--) {
    const wide = runs[level]
    if (wide > head && !least) head = wide
    if (level < top - 2 && head >= wideEnough && wide < head * 0.82 && (!least || wide < runs[least])) least = level
    if (least !== null && wide > Math.max(runs[least], 1) * 1.45) {
      // A step from the crown to the ears is none.
      if (grid.height(least) > form.at(0.97)) {
        ;[head, least] = [wide, null]
        continue
      }
      const over = (from, by, most) => {
        let at = from
        while (at > low && at < top && runs[at] <= Math.max(runs[from], 1) * most) at += by
        return at
      }
      return { chin: grid.height(over(least, 1, 1.35)), base: grid.height(over(least, -1, 1.35)) }
    }
  }
  return null
}

// ---- arms, wings, tails: what stands out

// limbOf is what reaches out furthest from the trunk among some cells: its middle line from the end inwards, up to where it
// widens into the trunk, or comes as near to its middle as the trunk is thick: { line, long, end }, or null where nothing
// stands out.
function limbOf(form, trunk, within, least, { thick = 0, middle = null } = {}) {
  const { grid } = form
  const far = grid.away(trunk)
  let end = -1
  for (const i of form.cells) if (within(i) && far[i] < Infinity && (end < 0 || far[i] > far[end])) end = i
  if (end < 0) return null
  const line = lineOf(grid, end, () => true, far[end] + 6)
  // It ends where it is far thicker than it was: from there back to where that began.
  let stop = line.length - 1
  for (let n = 6; n < line.length; n++) {
    if (middle && distance(line[n].at, middle) < thick) {
      stop = n
      break
    }
    if (line[n].far < least * 0.8 || line[n].wide < wideOf(line.slice(2, n)) * 1.7) continue
    stop = n
    while (stop > 4 && line[stop].wide - line[stop - 1].wide > (line[stop].far - line[stop - 1].far) * 0.2) stop--
    break
  }
  const { at, far: gone, wide } = line[stop]
  if (gone < least) return null
  // The joint is a little deeper in than that, the way that the limb comes.
  const before = line[Math.max(0, stop - 4)].at
  const deep = wide * 0.5
  const way = distance(at, before) || 1
  return { line: [...line.slice(0, stop + 1), { at: at.map((n, k) => n + ((n - before[k]) / way) * deep), far: gone + deep, wide }], long: gone + deep, end: grid.spot(end) }
}
const wideOf = (list) => list.map((one) => one.wide).toSorted((a, b) => a - b)[Math.floor(list.length * 0.75)]

// topOver is how high the body goes on straight over a place in it.
function topOver({ grid }, p) {
  const [x, y, z] = p.map((n, k) => Math.round((n - grid.low[k]) / grid.cell - 0.5))
  let level = y
  while (grid.full[grid.number(x, level + 1, z)]) level++
  return grid.height(level) + grid.cell / 2
}

// headward goes from the trunk out to the front and finds where the head ends, and what grows on the way there: horns, ears,
// a crest. Where the body parts in two on that way, what is far thinner is none of it, nor what is far shorter, and of two
// that are alike the one goes on that comes further to the front: the muzzle, and not the crown. Of a body that is the same
// on both sides only its middle counts, so what there is twice is never the head, however long it is. within says which
// cells may be of it: { end, long, aside }, aside being the cells of what grows there, or null where there is nothing.
function headward(form, from, within, middle) {
  const { grid } = form
  const [nx, ny] = grid.many
  const far = grid.away([from], within)
  const cells = form.cells.filter((i) => far[i] < Infinity).sort((a, b) => far[b] - far[a])
  const deep = grid.away(form.cells.filter((i) => grid.steps.some((way) => !grid.full[i - way] || !grid.full[i + way]))) // under the skin
  const mid = (middle - grid.low[0]) / grid.cell - 0.5
  const even = cells.filter((i) => grid.full[i + Math.round(2 * (mid - (i % nx)))]).length > cells.length * 0.8
  const counts = (i) => !even || Math.abs((i % nx) - mid) <= 1
  const around = [-1, 0, 1].flatMap((z) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => x + nx * (y + ny * z)))).filter(Boolean)

  // From the far end inwards every cell joins the parts that it touches. A part is { top, end, cells, core }: top is how far
  // its furthest cell is, end the furthest of its core, which are the cells that count.
  const thick = ({ core }) => core.map((i) => deep[i]).sort((a, b) => a - b)[Math.floor(core.length * 0.75)] + 1
  const goesOn = (a, b, level) => {
    if (!a.core.length || !b.core.length) return a.core.length ? a : b
    if (Math.min(a.top, b.top) - level <= GROWN) return a.top > b.top ? a : b
    const wide = thick(a) / thick(b)
    const long = (far[a.end] - level + 1) / (far[b.end] - level + 1)
    if (wide < LESS || wide > 1 / LESS) return wide > 1 ? a : b
    if (long < LESS || long > 1 / LESS) return long > 1 ? a : b
    return grid.spot(a.end)[2] > grid.spot(b.end)[2] ? a : b
  }
  const up = new Int32Array(grid.count).fill(-1)
  const root = (i) => {
    while (up[i] !== i) i = up[i] = up[up[i]]
    return i
  }
  const parts = new Map()
  const aside = new Set()
  for (const i of cells) {
    up[i] = i
    parts.set(i, { top: far[i], end: i, cells: [i], core: counts(i) ? [i] : [] })
    for (const way of around) {
      if (up[i + way] < 0) continue
      const [one, two] = [root(i), root(i + way)]
      if (one === two) continue
      const [own, part] = [parts.get(one), parts.get(two)]
      const main = own.cells.length === 1 && part.core.length ? part : goesOn(own, part, far[i])
      const less = main === part ? own : part
      // What stands out less than that is only how the skin runs.
      if (less.top - far[i] > GROWN) for (const cell of less.cells) aside.add(cell)
      const [large, small] = own.cells.length > part.cells.length ? [own, part] : [part, own]
      for (const cell of small.cells) large.cells.push(cell)
      for (const cell of small.core) large.core.push(cell)
      parts.delete(one)
      up[one] = two
      parts.set(two, { top: Math.max(own.top, part.top), end: main.end, cells: large.cells, core: large.core })
    }
  }
  const [whole] = [...parts.values()].filter(({ core }) => core.length).sort((a, b) => b.cells.length - a.cells.length)
  return whole && far[whole.end] > GROWN ? { end: whole.end, long: far[whole.end] * grid.cell, aside } : null
}
const LESS = 0.4 // a part that is so much thinner or shorter than another is none of the way
const GROWN = 3 // cells

// neckIn finds the joints of a neck on the line from the end of a head to the trunk, which is as thick as round about its
// place at chest: { neck, skull, end }. The head sits on the neck over where that is thinnest, or goes into the trunk as a bull's
// does; and it sits so high that the way from there to its end goes through the midst of it, and not under its chin.
function neckIn({ grid }, line, chest, round) {
  const all = line.at(-1).far
  // Where the line comes into the trunk.
  const into = (part) => line.find((one) => distance(one.at, chest) < round * part)?.far ?? all
  // From the trunk outwards it grows thinner up to the neck, and thicker again to the skull.
  let [thin, wide] = [null, null]
  for (const one of line.slice(0, line.findLastIndex((at) => at.wide === Math.max(...line.map((it) => it.wide))) + 1).reverse()) {
    if (one.far < all * 0.2) break
    if (!wide && (!thin || one.wide < thin.wide)) thin = one
    else if (one.wide > (wide?.wide ?? thin.wide * 1.07)) wide = one
  }
  const low = wide ? line.find((one) => one.far > wide.far && one.wide < thin.wide + (wide.wide - thin.wide) * 0.5).far : Math.min(into(1), all * 0.75)
  const end = along(line, grid.cell * 3)
  // How much of the way from there to the end is not in it, or closer under its skin than a good part of how thick it is.
  const outside = (far) => {
    const from = along(line, far)
    return Array.from({ length: 24 }, (_, i) => (i + 0.5) / 24).filter((part) => {
      const [x, y, z] = mix(from, end, part)
      const { wide: thick } = line.find((one) => one.far >= far * (1 - part)) ?? line.at(-1)
      return ![-0.35, 0, 0.35].every((n) => grid.full[grid.cellAt([x, y + n * thick, z])])
    }).length
  }
  let [at, least] = [low, Infinity]
  for (let far = low; far >= Math.max(all * 0.3, wide ? wide.far - wide.wide * 0.8 : all * 0.4) && least; far -= grid.cell) {
    const out = outside(far)
    if (out < least) [at, least] = [far, out]
  }
  // Even a short neck is some way long.
  const base = clamp(Math.max(into(1), at + all * 0.12), at, all)
  return { skull: along(line, at), neck: along(line, base), end }
}

// flip mirrors a place across the middle of a body.
const flip = ([x, y, z], middle) => [2 * middle - x, y, z]

// evenly has the two sides of a body be the same where they nearly are.
function evenly(places, middle, size) {
  for (const name of Object.keys(places)) {
    if (!name.startsWith('Left ')) continue
    const other = name.replace('Left', 'Right')
    const [a, b] = [places[name], places[other]]
    if (!b || distance(a, flip(b, middle)) > size * 0.06) continue
    places[name] = mix(a, flip(b, middle), 0.5)
    places[other] = flip(places[name], middle)
  }
  return places
}

// upright is what a person and a bird have alike: where their legs, their trunk and their head are.
function upright(form) {
  const { grid, notes } = form
  const places = {}
  const feet = feetOf(form).sort((a, b) => b.cells.length - a.cells.length)
  const middleX = (form.box.min[0] + form.box.max[0]) / 2
  const left = feet.filter(({ at }) => at[0] > middleX + grid.cell)
  const right = feet.filter(({ at }) => at[0] < middleX - grid.cell)
  const level = left.length && right.length ? joinedAt(form, left[0].cells[0], [right[0].cells[0]]) : null
  const crotch = level === null ? form.at(0.46) : grid.height(level)
  let middle = middleX
  let holds = () => false
  if (level !== null && crotch > form.at(0.05)) {
    const legs = [left[0], right[0]].map((foot) => legOf(form, foot, level))
    middle = (legs[0].line.at(-1).at[0] + legs[1].line.at(-1).at[0]) / 2
    holds = (i) => legs.some((leg) => leg.holds(i))
    legs.forEach((leg, n) => {
      const side = n ? 'Right' : 'Left'
      const top = leg.line.at(-Math.min(3, leg.line.length))
      // The joint lies higher than the legs part, in the hip.
      const hip = [top.at[0], Math.min(crotch + Math.min(form.high * 0.05, top.wide * 0.9), form.at(0.75)), top.at[2]]
      const { knee, ankle, ball, toe } = jointsOf(form, leg, hip)
      Object.assign(places, { [`${side} upper leg`]: hip, [`${side} lower leg`]: knee, [`${side} foot`]: ankle, [`${side} toes`]: ball, [`${side} toe end`]: toe })
    })
  } else {
    notes.push('No gap between two legs was found, so where they are is a guess: say joints for "Left upper leg", "Left lower leg" and "Left foot".')
    const wide = runAt(form, grid.level(form.at(0.2)), middle).wide * grid.cell
    const z = form.middle(grid.level(form.at(0.3)))?.at[2] ?? 0
    for (const [side, m] of [['Left', LEFT], ['Right', RIGHT]]) {
      const x = middle + m * wide * 0.24
      Object.assign(places, { [`${side} upper leg`]: [x, form.at(0.5), z], [`${side} lower leg`]: [x, form.at(0.27), z + form.high * 0.006], [`${side} foot`]: [x, form.at(0.05), z], [`${side} toes`]: [x, form.at(0.015), z + form.high * 0.05], [`${side} toe end`]: [x, form.at(0.015), z + form.high * 0.09] })
    }
  }
  const hipY = (places['Left upper leg'][1] + places['Right upper leg'][1]) / 2
  let neck = neckOf(form, middle, grid.level(crotch + (form.box.max[1] - crotch) * 0.3))
  if (!neck) {
    const over = form.box.max[1] - hipY
    neck = { chin: hipY + over * 0.68, base: hipY + over * 0.6 }
    notes.push('No neck was found, so where the head begins is a guess: say joints for "Neck" and "Head".')
  }
  return { places, middle, hipY, crotch, neck, holds }
}

// trunkOf sets the bones from the hips to the crown, in the middle of the body at each height.
function trunkOf(form, { places, middle, hipY, neck }, half) {
  const { grid } = form
  const deep = (y) => form.middle(grid.level(y), (_, x) => Math.abs(grid.low[0] + (x + 0.5) * grid.cell - middle) < half)?.at[2]
  const at = (y) => [middle, y, deep(y) ?? 0]
  const hips = hipY + (neck.base - hipY) * 0.05
  const long = neck.base - hips
  Object.assign(places, { Hips: at(hips), Spine: at(hips + long * 0.25), Chest: at(hips + long * 0.55), Neck: at(neck.base), Head: at(neck.chin), 'Head end': at(form.box.max[1]) })
  places['Head end'][2] = places.Head[2]
}

// person finds a person's joints.
function person(form) {
  const found = upright(form)
  const { places, middle, hipY, crotch, neck, holds } = found
  const { grid, notes } = form
  const level = (y) => grid.level(y)
  const [low, high] = [level(Math.max(crotch, hipY - form.high * 0.02)), level(neck.base)]
  const spot = Math.round((middle - grid.low[0]) / grid.cell - 0.5)
  const trunk = form.cells.filter((i) => {
    const [x, y] = grid.placeOf(i)
    return Math.abs(x - spot) <= 1 && y >= low && y <= high
  })
  const over = (i) => !holds(i) && grid.placeOf(i)[1] <= high + 2
  const arms = trunk.length ? [LEFT, RIGHT].map((m) => limbOf(form, trunk, (i) => over(i) && (grid.placeOf(i)[0] - spot) * m > 1, form.high * 0.13)) : [null, null]
  arms.forEach((arm, n) => {
    const side = n ? 'Right' : 'Left'
    if (!arm) return
    const { line, long, end } = arm
    const from = (part) => along(line, long * (1 - part))
    // What stands out below is no arm.
    if (from(0)[1] < hipY + (neck.base - hipY) * 0.35) {
      arms[n] = null
      return
    }
    const [shoulder, wrist] = [from(0), from(0.755)]
    // The joint of an arm that hangs is as deep under the top of the shoulder as the arm is thick.
    if (Math.abs(shoulder[1] - from(0.3)[1]) > long * 0.2) shoulder[1] = Math.max(shoulder[1], topOver(form, shoulder) - line.at(-1).wide * 1.05)
    // A bent arm says itself where its elbow is; a straight one has it a little below the middle.
    let elbow = from(0.42)
    const off = (p) => {
      const way = wrist.map((n, k) => n - shoulder[k])
      const t = way.reduce((sum, n, k) => sum + n * (p[k] - shoulder[k]), 0) / way.reduce((sum, n) => sum + n * n, 0)
      return distance(p, shoulder.map((n, k) => n + way[k] * t))
    }
    const bent = [0.32, 0.36, 0.4, 0.44, 0.48, 0.52].map(from).reduce((a, b) => (off(b) > off(a) ? b : a))
    if (off(bent) > long * 0.07) elbow = bent
    else elbow = [elbow[0], elbow[1], elbow[2] - long * 0.012] // a hair to the back, so that it is plain which way it bends
    Object.assign(places, { [`${side} upper arm`]: shoulder, [`${side} lower arm`]: elbow, [`${side} hand`]: wrist, [`${side} hand end`]: end })
  })
  const shoulders = arms.flatMap((arm, n) => (arm ? [places[`${n ? 'Right' : 'Left'} upper arm`]] : []))
  if (shoulders.length === 1) notes.push('Only one arm was found: the other mirrors it. Say joints for "Left upper arm", "Left lower arm" and "Left hand", or the right ones, where that is not so.')
  if (!shoulders.length) {
    notes.push('No arms were found that stand out from the body, so where they are is a guess: say joints for "Left upper arm", "Left lower arm" and "Left hand".')
    const y = hipY + (neck.base - hipY) * 0.86
    const x = middle + Math.max(1, runAt(form, level(y), middle).wide * 0.42) * grid.cell
    const z = form.middle(level(y))?.at[2] ?? 0
    const long = form.high * 0.4
    Object.assign(places, { 'Left upper arm': [x, y, z], 'Left lower arm': [x + long * 0.05, y - long * 0.42, z - long * 0.01], 'Left hand': [x + long * 0.08, y - long * 0.75, z], 'Left hand end': [x + long * 0.1, y - long, z] })
  }
  for (const part of ['upper arm', 'lower arm', 'hand', 'hand end']) {
    places[`Left ${part}`] ??= flip(places[`Right ${part}`], middle)
    places[`Right ${part}`] ??= flip(places[`Left ${part}`], middle)
  }
  evenly(places, middle, form.high)
  const reach = Math.abs(places['Left upper arm'][0] - middle)
  trunkOf(form, found, reach * 0.8)
  for (const side of ['Left', 'Right']) places[`${side} shoulder`] = mix([middle, places[`${side} upper arm`][1], places[`${side} upper arm`][2]], places[`${side} upper arm`], 0.18)
  return places
}

// bird finds those of a bird: wings where a person has arms, and what stands out behind.
function bird(form) {
  const places = person(form)
  const wings = { 'upper arm': 'upper wing', 'lower arm': 'lower wing', hand: 'wing tip', 'hand end': 'wing end' }
  for (const side of ['Left', 'Right']) {
    for (const [arm, wing] of Object.entries(wings)) {
      places[`${side} ${wing}`] = places[`${side} ${arm}`]
      delete places[`${side} ${arm}`]
    }
    delete places[`${side} shoulder`]
  }
  form.notes = form.notes.map((note) => note.replaceAll('upper arm', 'upper wing').replaceAll('lower arm', 'lower wing').replaceAll(' hand"', ' wing tip"').replaceAll('arm', 'wing'))
  // A wing that is spread goes along the middle of its feathers, not to a corner of them.
  const { grid } = form
  for (const [side, m] of [['Left', LEFT], ['Right', RIGHT]]) {
    const names = ['upper wing', 'lower wing', 'wing tip', 'wing end'].map((wing) => `${side} ${wing}`)
    const [root, end] = [places[names[0]], places[names[3]]]
    if (Math.abs(end[0] - root[0]) < distance(root, end) * 0.7) continue
    const out = m > 0 ? form.box.max[0] : form.box.min[0]
    names.forEach((name, n) => {
      const x = root[0] + (out - m * grid.cell - root[0]) * [0, 0.42, 0.72, 1][n]
      const cells = form.cells.filter((i) => Math.abs(grid.spot(i)[0] - x) < grid.cell)
      if (n && cells.length) places[name] = [x, ...middle(grid, cells).slice(1)]
    })
  }
  places.Hips[2] = (places['Left upper leg'][2] + places['Right upper leg'][2]) / 2
  Object.assign(places, tailOf(form, places.Hips, (at) => Math.abs(at[0] - places.Hips[0]) < Math.abs(places['Left upper wing'][0] - places.Hips[0]) && at[2] < places.Hips[2] - form.high * 0.05 && at[1] > places['Left upper leg'][1] * 0.8 + form.foot * 0.2 && at[1] < places.Neck[1], form.high * 0.2))
  return places
}

const nearest = ({ grid, cells }, place) => cells.reduce((a, b) => (distance(grid.spot(b), place) < distance(grid.spot(a), place) ? b : a))

// tailOf is what stands out behind, as so many bones as it is long: { 'Tail 1': place, … , 'Tail end': place }.
function tailOf(form, root, within, thick) {
  const { grid } = form
  const tail = limbOf(form, [nearest(form, root)], (i) => within(grid.spot(i), i), form.high * 0.12, { thick, middle: root })
  // A rump is round: a tail is longer than it is thick.
  if (!tail || tail.long < wideOf(tail.line) * 2) return {}
  const count = clamp(Math.round(tail.long / Math.max(form.high * 0.09, tail.line[2].wide * 2)), 2, 8)
  return { ...Object.fromEntries(Array.from({ length: count }, (_, i) => [`Tail ${i + 1}`, along(tail.line, tail.long * (1 - i / count))])), 'Tail end': tail.end }
}

// acrossAt is how many cells a body is wide from left to right through one of them.
function acrossAt({ full }, i) {
  let [from, to] = [i, i]
  while (full[from - 1]) from--
  while (full[to + 1]) to++
  return to - from + 1
}

// beast finds the joints of an animal on four legs.
function beast(form) {
  const { grid, notes } = form
  const places = {}
  const feet = feetOf(form, 0.06).sort((a, b) => b.cells.length - a.cells.length).slice(0, 4)
  const middle = (form.box.min[0] + form.box.max[0]) / 2
  const back = (form.box.min[2] + form.box.max[2]) / 2
  const ends = feet.length === 4 ? feet.toSorted((a, b) => b.at[2] - a.at[2]) : null
  const pairs = ends && [ends.slice(0, 2), ends.slice(2)].map((pair) => pair.toSorted((a, b) => b.at[0] - a.at[0]))
  let belly = form.at(0.4)
  const [front, hind] = [{}, {}]
  const legs = []
  if (pairs) {
    // A front leg may meet a hind one over the belly before it meets the other front one.
    const starts = feet.map(({ cells }) => cells[0])
    const levels = pairs.map((pair) => Math.min(...pair.map(({ cells: [own] }) => joinedAt(form, own, starts.filter((one) => one !== own)) ?? grid.level(belly))))
    belly = grid.height(Math.max(...levels))
    pairs.forEach((pair, end) => {
      pair.forEach((foot, n) => {
        const name = `${n ? 'Right' : 'Left'} ${end ? 'back' : 'front'}`
        const leg = legOf(form, foot, levels[end])
        legs.push(leg)
        const top = leg.line.at(-Math.min(3, leg.line.length))
        const hip = [top.at[0], Math.min(grid.height(levels[end]) + top.wide * 1.1, form.at(0.8)), top.at[2]]
        const long = hip[1] - form.foot
        const on = (part) => levelOf(leg.line, form.foot + long * part)
        const [knee, ankle] = [on(0.52), on(0.2)]
        const low = leg.line.filter((one) => one.at[1] < form.foot + long * 0.12)
        const toe = Math.max(...low.map((one) => one.max[2]))
        Object.assign(places, {
          [`${name} upper leg`]: hip,
          [`${name} lower leg`]: [knee.at[0], form.foot + long * 0.52, knee.at[2] + long * (end ? 0.03 : -0.03)],
          [`${name} foot`]: [ankle.at[0], form.foot + long * 0.2, ankle.at[2] + (end ? -long * 0.02 : 0)],
          [`${name} foot end`]: [low[0]?.at[0] ?? hip[0], form.foot + long * 0.02, Math.max(toe - long * 0.03, ankle.at[2] + long * 0.02)],
        })
        ;(end ? hind : front).at = hip
      })
    })
  } else {
    notes.push(`${feet.length} feet were found and not four, so where the legs are is a guess: say joints for "Left front upper leg", "Left front foot", "Left back upper leg" and "Left back foot".`)
    const [x, z] = [(form.box.max[0] - middle) * 0.6, (form.box.max[2] - back) * 0.5]
    for (const [side, m] of [['Left', LEFT], ['Right', RIGHT]]) for (const [end, n] of [['front', 1], ['back', -1]]) {
      const at = (part, off = 0) => [middle + m * x, form.at(part), back + n * z + off * form.high]
      Object.assign(places, { [`${side} ${end} upper leg`]: at(0.5), [`${side} ${end} lower leg`]: at(0.27, -n * 0.02), [`${side} ${end} foot`]: at(0.1), [`${side} ${end} foot end`]: at(0.01, 0.05) })
    }
    front.at = places['Left front upper leg']
    hind.at = places['Left back upper leg']
  }
  evenly(places, middle, form.high)
  // The back: over the legs, in the middle of the trunk.
  const trunkAt = (z) => {
    const cells = form.cells.filter((i) => {
      const at = grid.spot(i)
      return Math.abs(at[2] - z) < grid.cell && Math.abs(at[0] - middle) < grid.cell * 1.5 && at[1] > belly - grid.cell
    })
    if (!cells.length) return { at: [middle, belly, z], thick: form.high * 0.1 }
    // Spikes and a mane on the back are thin: they are none of it.
    const wide = cells.map((i) => acrossAt(grid, i))
    const least = Math.max(...wide) * 0.35
    const ys = cells.filter((_, n) => wide[n] > least).map((i) => grid.spot(i)[1])
    const low = Math.min(...ys)
    // Not up into a neck that stands over it.
    const top = Math.min(Math.max(...ys), low + (form.box.max[2] - form.box.min[2]) * 0.3)
    return { at: [middle, low + (top - low) * 0.62, z], thick: (top - low) / 2 }
  }
  const [{ at: chest }, { at: hips, thick }] = [trunkAt(front.at[2]), trunkAt(hind.at[2])]
  const { thick: round } = trunkAt((chest[2] + hips[2]) / 2)
  Object.assign(places, { Hips: hips, Spine: trunkAt(hips[2] + (chest[2] - hips[2]) * 0.36).at, Chest: trunkAt(hips[2] + (chest[2] - hips[2]) * 0.72).at })
  const free = (i) => !legs.some((leg) => leg.holds(i))
  const inFront = (i) => free(i) && grid.spot(i)[2] > chest[2] - grid.cell
  const head = headward(form, nearest(form, chest), inFront, middle)
  if (head && head.long > form.high * 0.08) {
    const line = lineOf(grid, head.end, (i) => free(i) && !head.aside.has(i), head.long / grid.cell + 1)
    const { neck, skull, end } = neckIn(form, line, chest, round * 1.1)
    for (const [name, [, y, z]] of [['Neck', neck], ['Head', skull], ['Head end', end]]) places[name] = [middle, y, z]
  } else {
    notes.push('No head was found that stands out: say joints for "Neck" and "Head".')
    Object.assign(places, { Neck: [middle, chest[1], chest[2] + form.high * 0.1], Head: [middle, form.at(0.8), chest[2] + form.high * 0.2], 'Head end': [middle, form.at(0.8), form.box.max[2]] })
  }
  // A haunch stands out as well, but not in the middle: a short tail does not reach so far to the side.
  const behind = (at, i) => free(i) && at[2] < hind.at[2] - grid.cell * 2
  const aside = Math.abs(hind.at[0] - middle) * 0.6
  let tail = tailOf(form, hips, behind, thick * 1.1)
  if (tail['Tail end'] && Math.abs(tail['Tail end'][0] - middle) > aside && distance(tail['Tail 1'], tail['Tail end']) < form.high * 0.35) tail = tailOf(form, hips, (at, i) => behind(at, i) && Math.abs(at[0] - middle) < aside, thick * 1.1)
  Object.assign(places, tail)
  for (const name of Object.keys(places)) if (name.startsWith('Tail')) places[name] = [Math.abs(places[name][0] - middle) < form.high * 0.05 ? middle : places[name][0], ...places[name].slice(1)]
  return places
}

// snake finds the middle line of what is long: so many places, the first at its head.
function snake(form, count) {
  const { grid } = form
  const furthest = (from) => {
    const far = grid.away([from])
    return form.cells.reduce((a, b) => (far[b] < Infinity && far[b] > far[a] ? b : a), from)
  }
  const one = furthest(form.cells[0])
  const two = furthest(one)
  // The end that lies more to the front is the head.
  const [head] = [one, two].sort((a, b) => grid.spot(b)[2] - grid.spot(a)[2] || grid.spot(b)[0] - grid.spot(a)[0])
  const line = lineOf(grid, head, () => true)
  const long = line.at(-1).far
  return Array.from({ length: count + 1 }, (_, i) => (i === 0 ? grid.spot(head) : i === count ? line.at(-1).at : along(line, (long * i) / count)))
}

// fitted finds the joints of a kind of body: { places: { name: place }, notes }, or for a snake { line }. bodies are
// { positions, index } in the scene; they look to the front.
export function fitted(kind, bodies, { count = 8 } = {}) {
  const form = new Form(bodies)
  if (!form.cells.length) throw new Error('there is nothing solid to find a skeleton in: say the places of its joints')
  if (kind === 'snake') return { line: snake(form, count), notes: form.notes }
  const places = { humanoid: person, bird, quadruped: beast }[kind](form)
  return { places, notes: form.notes, form }
}

// ---- fingers

const NAMES = ['index', 'middle', 'ring', 'little']

// fingersIn finds the fingers of a hand between its wrist and its tip: [[finger, [three joints, its end]], …].
export function fingersIn(solids, wrist, tip) {
  const way = tip.map((n, k) => n - wrist[k])
  const long = Math.hypot(...way)
  if (!(long > 0)) return []
  const middle = mix(wrist, tip, 0.55)
  const grid = new Grid(solids, { min: middle.map((n) => n - long * 0.85), max: middle.map((n) => n + long * 0.85) }, 100)
  const on = (i) => grid.spot(i).reduce((sum, n, k) => sum + (n - wrist[k]) * way[k], 0) / (long * long)
  const cells = []
  for (let i = 0; i < grid.count; i++) if (grid.full[i] && on(i) > 0.05) cells.push(i)
  const inside = new Set(cells)
  const free = (i) => inside.has(i)
  const from = cells.filter((i) => on(i) < 0.12)
  if (!from.length) return []
  // A tip is what is further from the wrist than all about it.
  const far = grid.away(from, free)
  const [nx, ny] = grid.many
  const about = Math.max(2, Math.round((long * 0.05) / grid.cell))
  const tops = (i) => {
    for (let z = -about; z <= about; z++) for (let y = -about; y <= about; y++) for (let x = -about; x <= about; x++) {
      const at = i + x + nx * (y + ny * z)
      if (at !== i && inside.has(at) && far[at] < Infinity && (far[at] > far[i] || (far[at] === far[i] && at < i))) return false
    }
    return true
  } // prettier-ignore
  const found = []
  for (const end of cells.filter((i) => far[i] < Infinity && far[i] > long * 0.3).filter(tops)) {
    const line = lineOf(grid, end, free, far[end])
    // It ends where it widens into the hand.
    let stop = line.length - 1
    for (let n = 5; n < line.length; n++) {
      if (line[n].far < long * 0.12 || line[n].wide < wideOf(line.slice(2, n)) * 1.5) continue
      stop = n - 1
      break
    }
    const { far: length, at: base } = line[stop]
    if (length < long * 0.17 || length < wideOf(line.slice(1, stop + 1)) * 2.4 || stop === line.length - 1) continue
    // The line bends into the palm at its end: a knuckle lies where the finger itself goes on to.
    const [near, deep] = [along(line, length * 0.35), along(line, length * 0.75)]
    const goes = unit(sub(near, deep))
    const knuckle = deep.map((n, k) => n - goes[k] * (length * 0.25 + long * 0.04))
    found.push({ base, way: goes, joints: [knuckle, along(line, length * 0.56), along(line, length * 0.28), grid.spot(end)], length, on: base.reduce((sum, n, k) => sum + (n - wrist[k]) * way[k], 0) / (long * long) })
  }
  found.sort((a, b) => b.length - a.length).splice(5)
  if (found.length < 2) return []
  found.sort((a, b) => a.on - b.on)
  // The thumb begins nearer to the wrist, and goes another way than the rest.
  const [first, ...others] = found
  const mean = unit(others.reduce((sum, one) => sum.map((n, k) => n + one.way[k]), [0, 0, 0]))
  const apart = first.on < others.reduce((sum, one) => sum + one.on, 0) / others.length - 0.1
  const thumb = found.length === 5 || (apart && dot(first.way, mean) < 0.94) ? first : null
  // The others lie side by side, from the thumb on; without one, from the front.
  const list = thumb ? others : found
  const middleOne = mul(list.reduce((sum, one) => sum.map((n, k) => n + one.joints[1][k]), [0, 0, 0]), 1 / list.length)
  const across = thumb ? sub(middleOne, thumb.joints[1]) : [0, 0, -1]
  const side = unit(sub(across, mul(mean, dot(across, mean))))
  const rest = list.sort((a, b) => dot(a.joints[1], side) - dot(b.joints[1], side))
  return [...(thumb ? [['thumb', thumb.joints]] : []), ...rest.slice(0, 4).map((one, i) => [NAMES[i], one.joints])]
}
