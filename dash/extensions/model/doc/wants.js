// wants.js: what a model still wants before it looks as if somebody had made it for a living. The check (check.js) says what is
// wrong; this says what is too little: entries of the plan that nobody has made, lists that are shorter than they are for such a
// thing, even colours, edges like knives, nothing small on it. All of it may be meant so, and none of it keeps anybody from
// anything.
import { bodyIn } from '../geo/build.js'
import { netOf } from '../geo/net.js'
import { SHAPES, shaped } from '../geo/shapes.js'
import { boxSize, determinant, dot, isNothing, sub } from '../geo/vec.js'
import { looksOf } from '../out/glb.js'
import { bodies, metres } from './check.js'
import { filled } from './fields.js'
import { isBright } from './looks.js'
import { highsIn, lightsIn } from './pair.js'
import { LEVELS, LISTS, shortOf } from './plan.js'
import { find, walk } from './scene.js'

const SOFT = 60 // how much smaller than somebody the folds are that the shape of a person has of its own
const KNIFE = 50 // degrees between two faces from which on an edge that nobody rounded looks like a knife's
const FINEST = 300 // as many times as thick as a wire or a sheet is, a model is long: nobody sees that the edge of one is sharp
const ROUGH = 40_000 // faces of a body whose edges are looked at
const EVEN = 0.04 // of the surface: an even colour on less of it is nobody's trouble
const TOLD = 12 // names in a line

const listed = (names, most = TOLD) => `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`
const percent = (n) => `${Math.round(n * 100)} %`
const sizeIn = (matrix) => Math.cbrt(Math.abs(determinant(matrix))) || 1

// ---- what of the plan is there

const EMPTY = new Set(['the', 'a', 'an', 'of', 'at', 'on', 'in', 'and', 'with', 'to', 'its', 'for', 'by', 'from'])
const single = (word) => (word.length < 4 ? word : word.replace(/(ch|sh|x|ss|z)es$/, '$1').replace(/ies$/, 'y').replace(/([^s])s$/, '$1'))
const wordsIn = (name) => String(name).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word && !EMPTY.has(word)).map(single) // prettier-ignore

// hasOf gives what says whether something of a name is there: an object, a material, a layer, a text, a movement. It goes by the
// words, of one or of many: "Hex bolts" are there with an object "Hex bolt front", and with "Bolts, hex" as well.
export function hasOf(scene) {
  const all = []
  const take = (...names) => names.forEach((name) => name && all.push(new Set(wordsIn(name))))
  const layers = (list = []) => list.forEach((one) => (take(one.name, one.text), layers(one.layers)))
  walk(scene, (object) => (take(object.name), layers(object.paint?.layers)))
  for (const [name, look] of Object.entries(scene.materials)) (take(name), layers(look.layers))
  for (const name of Object.keys(scene.clips)) take(name)
  const known = new Map()
  return (name) => {
    if (!known.has(name)) {
      const words = wordsIn(name)
      known.set(name, words.length > 0 && all.some((one) => words.every((word) => one.has(word))))
    }
    return known.get(name)
  }
}

// entriesOf are the entries of a scene's plan: [{ list, name, by, done }].
export function entriesOf(scene) {
  const { plan } = scene
  if (!plan) return []
  const has = hasOf(scene)
  return Object.keys(LISTS).flatMap((list) => Object.entries(plan[list] ?? {}).map(([name, by]) => ({ list, name, by, done: by.length ? by.some(has) : has(name) })))
}

// ---- what is too little

// wantsOf tells what a model wants: [{ kind, names, say }], the weightiest first. builder has its bodies ready. dotsOf(object, made,
// over) is how many dots its texture has to a metre, where somebody knows that (Coats.dots).
export function wantsOf(scene, builder, { dotsOf = null } = {}) {
  const out = []
  const say = (kind, names, text) => out.push({ kind, names, say: text })
  const pairs = lightsIn(scene)
  const lights = new Set(pairs.map(({ object }) => object.name))
  // A light version is as good as its sculpt is: that one is looked at, also where it is hidden.
  const seen = lights.size ? shownAs(scene, pairs) : scene
  const all = withoutGround(bodies(seen, builder).filter(({ name }) => !lights.has(name)))
  const { plan } = scene
  const level = LEVELS[plan?.level ?? 'game']
  planned(scene, say)
  if (!all.length || plan?.level === 'simple') return out
  const whole = all.reduce((box, { box: own }) => ({ min: box.min.map((n, k) => Math.min(n, own.min[k])), max: box.max.map((n, k) => Math.max(n, own.max[k])) }), all[0].box)
  if (isNothing(whole)) return out
  const long = Math.max(...boxSize(whole))
  smallest(seen, all, { long, level }, say)
  even(seen, all, say)
  // What a light version was made of has no texture that anybody comes near: the light one has.
  const shown = withoutGround(bodies(scene, builder))
  knives(scene, all, long, say)
  living(scene, say)
  if (dotsOf) dots(shown, { long, level, dotsOf }, say)
  weight(scene, builder, { lights, level }, say)
  return out
}

// living says of persons (geo/person.js) what one misses at once: eyes behind open lids, teeth in an open mouth, and a character.
function living(scene, say) {
  const all = []
  walk(scene, (object) => void all.push(object))
  const has = (shape, name) => all.some((one) => one.shape === shape && one.of === name)
  for (const { name, shape, part = 'head', face, form, hidden } of all) {
    if (shape !== 'person' || hidden || ['hand', 'foot'].includes(part)) continue
    const does = (...names) => names.reduce((sum, one) => sum + (face?.[one] ?? 0), 0)
    if (!has('eyes', name) && does('eyes shut') < 0.8) say('living', [name], `${name} has no eyes behind its lids: an object with the shape eyes, of ${name}, finds its place by itself.`)
    if (!has('teeth', name) && does('mouth open', 'lips apart', 'grin', 'sneer') > 0.25) say('living', [name], `The mouth of ${name} is open and empty: an object with the shape teeth, of ${name}, puts teeth, gums and a tongue there.`)
    if (Object.keys(form ?? {}).length < 3 && part !== 'figure') say('living', [name], `${name} has the features of nobody: five or more forms make it somebody (guide people).`)
  }
}

// withoutGround leaves out what a model only stands on: a sheet, or a flat slab beneath all the rest.
export function withoutGround(all) {
  const wide = ({ box }) => boxSize(box)
  const flat = (one) => one.object.shape === 'plane' || (wide(one)[1] < Math.min(wide(one)[0], wide(one)[2]) * 0.03 && one.box.min[1] < 1e-3)
  const rest = all.filter((one) => !flat(one))
  if (!rest.length) return all
  const [min, max] = [0, 2].reduce(([a, b], k) => [[...a, Math.min(...rest.map(({ box }) => box.min[k]))], [...b, Math.max(...rest.map(({ box }) => box.max[k]))]], [[], []])
  const isUnder = ({ box }) => box.min[0] <= min[0] && box.min[2] <= min[1] && box.max[0] >= max[0] && box.max[2] >= max[1]
  return all.filter((one) => !(flat(one) && isUnder(one)))
}

// shownAs is the scene with what light versions were made of in their place.
function shownAs(scene, pairs) {
  const over = new Set(pairs.flatMap(({ of }) => of))
  const go = (list) => list.map((object) => {
    const children = object.children && go(object.children)
    const next = over.has(object.name) && object.hidden ? (({ hidden: _, ...rest }) => rest)(object) : object
    return children ? { ...next, children } : next
  }) // prettier-ignore
  return { ...scene, objects: go(scene.objects) }
}

// planned tells what of the plan is still to be made, and what the plan itself lacks.
function planned(scene, say) {
  const { plan } = scene
  if (!plan) return say('plan', [], 'It has no plan. Write down with the tool plan for what it is meant and all that the real thing consists of: that shows what is missing.')
  if (!plan.level) say('plan', [], `The plan does not say for what it is meant: level is ${Object.keys(LEVELS).join(', ')}.`)
  const open = entriesOf(scene).filter(({ done }) => !done)
  for (const list of Object.keys(LISTS)) {
    const own = open.filter((one) => one.list === list).map(({ name }) => name)
    if (own.length) say('open', own, `Still to be made, of the ${LISTS[list].label.toLowerCase()}: ${listed(own, 20)}.`)
  }
  const alive = isAlive(scene)
  const short = shortOf(plan, alive)
  for (const [list, more] of Object.entries(short)) {
    const has = Object.keys(plan[list] ?? {}).length
    say('short', [list], `The plan has ${has || 'no'} ${LISTS[list].label.toLowerCase()}, and ${LEVELS[plan.level].label.toLowerCase()} such ${alive ? 'a creature' : 'a thing'} has ${has + more} or more. ${LISTS[list][alive ? 'alive' : 'asks']}`)
  }
}

// sizes of things that are parts of a join, each once: these have no body of their own.
const sizeOfPart = (object) => {
  if (!SHAPES[object.shape] || object.shape === 'mesh') return null
  try {
    const { points } = shaped(object.shape, filled(SHAPES[object.shape].fields, object))
    let [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
    for (let i = 0; i < points.length; i += 3) for (let k = 0; k < 3; k++) [min[k], max[k]] = [Math.min(min[k], points[i + k]), Math.max(max[k], points[i + k])]
    return Math.max(...boxSize({ min, max }))
  } catch {
    return null
  }
}

// lives says whether an object is somebody, or a light version of one: that is soft, and has folds and pores instead of bevels and seams.
function lives(scene, object) {
  const over = object.modifiers?.findLast(({ kind }) => kind === 'lighter')?.over
  return Boolean(SHAPES[(over ? find(scene, over)?.object : object)?.shape]?.lives)
}

// isAlive says whether a model is somebody or a creature, and not a thing that has one on it: many of its objects are, or it has somebody
// with no more than what one wears, holds and stands on.
const WORN = 30 // objects
export function isAlive(scene) {
  let [all, own, some] = [0, 0, 0]
  walk(scene, (object) => {
    if (!object.shape || object.looksOf) return
    all++
    if (SHAPES[object.shape]?.lives) own++
    if (object.shape === 'person') some++
  })
  return own > 0 && own * 3 >= all - some * WORN
}

// smallest tells where nothing on a model is as small as the smallest things on a real one are.
function smallest(scene, all, { long, level }, say) {
  // A ready part has screws, links and slots of its own, about a fifth as large as it is, and somebody lids, lips and folds.
  const isSoft = new Set(all.filter(({ object }) => lives(scene, object)).map(({ name }) => name))
  const sizes = all.map(({ name, object, box }) => ({ name, size: Math.max(...boxSize(box)) / (object.shape === 'part' ? 5 : isSoft.has(name) ? SOFT : 1) }))
  walk(scene, (object) => {
    if (object.join) walk({ objects: object.children ?? [] }, ({ name, ...part }) => {
      const size = sizeOfPart(part)
      if (size) sizes.push({ name, size })
    })
    for (const { kind, strokes = [], radius, size } of object.modifiers ?? []) {
      for (const stroke of strokes) sizes.push({ name: object.name, size: 2 * Math.min(...[stroke.radius ?? Infinity].flat()) })
      if (kind === 'displace' && size) sizes.push({ name: object.name, size })
      else if (radius && kind !== 'sculpt') sizes.push({ name: object.name, size: 2 * radius })
    }
  }) // prettier-ignore
  const small = sizes.filter(({ size }) => size > 0).sort((a, b) => a.size - b.size)[0]
  const least = long / level.finest
  if (small && small.size > least * 2.5) say('coarse', [small.name], `The smallest thing on it is ${small.name}, ${metres(small.size)} long, which is 1/${Math.round(long / small.size)} of its length. ${level.label} the smallest that shows is about ${metres(least)}: ${isSoft.size === all.length ? 'folds, veins, scars, moles and pores, by strokes and by its skin' : 'what holds the parts on, seams, slots, the edge of a label, creases'}.`)
}

// even tells of materials that are one even colour on a good part of the surface.
function even(scene, all, say) {
  const areas = new Map()
  let whole = 0
  for (const { object, made, material, matrix } of all) {
    const { mesh } = made
    const size = sizeIn(matrix)
    const painted = Boolean(object.paint?.layers?.length || mesh.colours)
    looksOf(scene, object, made, material).forEach(({ name, look }, r) => {
      const run = mesh.runs?.[r] ?? { start: 0, count: mesh.index.length }
      const area = areaOf(mesh, run) * size * size
      whole += area
      if (painted || !isEven(look)) return
      const key = name ?? 'what has no material'
      const own = areas.get(key) ?? { area: 0, names: new Set() }
      own.area += area
      own.names.add(object.name)
      areas.set(key, own)
    })
  }
  const found = [...areas].filter(([, { area }]) => area > whole * EVEN).sort((a, b) => b[1].area - a[1].area)
  if (found.length) say('even', found.flatMap(([, { names }]) => [...names]), `One even colour: ${found.slice(0, 6).map(([name, { area, names }]) => `${name}, on ${percent(area / whole)} of the surface (${listed([...names], 3)})`).join('; ')}. Real stuff has grain, and wear where hands and ground touch it: give the material layers, or begin with one that has them.`)
}

// isEven says whether a look has nothing on it that changes from one place to the next. Glass and what glows may be even.
function isEven(look) {
  if (!look || look.three || look.baked || look.layers?.length || isBright(look)) return false
  return !Object.keys(look).some((key) => key === 'map' || (key.endsWith('Map') && look[key]))
}

function areaOf({ positions: p, index }, { start, count }) {
  let sum = 0
  for (let i = start; i < start + count; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]
    const [x, y, z] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const [u, v, w] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    sum += Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / 2
  }
  return sum
}

const sharp = new WeakMap() // a mesh -> how much of its edges are like knives, as a part of the edges of its box

// knives tells of bodies with edges that nobody rounded: in a picture these have no line of light.
function knives(scene, all, long, say) {
  const found = new Map()
  for (const { name, object, made, matrix, box } of all) {
    const size = Math.max(...boxSize(box))
    if (found.has(name) || size < long / 30 || (object.shape === 'file' && !object.modifiers) || object.shape === 'plane' || object.shape === 'part' || lives(scene, object)) continue
    const isBevelled = object.bevel > 0 || object.modifiers?.some(({ kind }) => kind === 'bevel') // what is left sharp then, somebody left so
    if (isBevelled || thickOf(made.mesh) * sizeIn(matrix) < long / FINEST) continue
    if (!sharp.has(made.mesh)) sharp.set(made.mesh, sharpOf(made))
    if (sharp.get(made.mesh) > 0.2) found.set(name, size)
  }
  const names = [...found].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  if (names.length) say('knife', names, `Edges like a knife’s, which catch no light: ${listed(names)}. Nothing real has them: a bevel of about ${metres(long / 250)}, a wider one on what is large or cast, or soft, and on what is thin no more than a quarter of how thick it is.`)
}

// thickOf is how thick a mesh is on the whole: a sheet as it is, a wire by half of that.
const thick = new WeakMap()
function thickOf(mesh) {
  if (!thick.has(mesh)) {
    const { positions: p, index } = mesh
    let sum = 0
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]
      sum += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])
    }
    const area = areaOf(mesh, { start: 0, count: index.length })
    thick.set(mesh, area > 0 ? Math.abs(sum / 3 / area) : 0)
  }
  return thick.get(mesh)
}

function sharpOf(made) {
  const body = bodyIn(made)
  if (body.faces.length > ROUGH) return 0
  const { points } = body
  const { edges, looks, middles } = netOf(body)
  const least = Math.cos((KNIFE * Math.PI) / 180)
  let sum = 0
  for (const { a, b, faces } of edges) {
    if (faces.length !== 2) continue
    const [f, g] = faces
    if (dot(looks[f], looks[g]) > least) continue
    // Where two faces meet in a corner that goes in, no light is caught on a real thing either.
    if (dot(looks[f], sub(middles[g], middles[f])) > 0) continue
    sum += Math.hypot(points[a * 3] - points[b * 3], points[a * 3 + 1] - points[b * 3 + 1], points[a * 3 + 2] - points[b * 3 + 2])
  }
  const round = boxSize(made.box).reduce((all, n) => all + n * 4, 0)
  return round > 0 ? sum / round : 0
}

// dots tells of textures that are too coarse for how near one comes.
function dots(all, { long, level, dotsOf }, say) {
  const poor = new Map()
  for (const { name, object, made, material, matrix, box } of all) {
    if (poor.has(name) || Math.max(...boxSize(box)) < long / 5) continue
    const own = (dotsOf(object, made, material) ?? Infinity) / sizeIn(matrix)
    if (own * long < level.pixels * 0.7) poor.set(name, own * long)
  }
  const names = [...poor].sort((a, b) => a[1] - b[1])
  if (names.length) say('dots', names.map(([name]) => name), `Too coarse a texture: ${names.slice(0, 6).map(([name, n]) => `${name} has about ${Math.round(n)} dots`).join(', ')} along the length of the model. ${level.label} ${level.pixels} are good: a larger size of its material, or more than one body.`)
}

// weight tells of a model for a phone or a game that has no light version yet.
function weight(scene, builder, { lights, level }, say) {
  if (lights.size || !level.triangles) return
  const highs = highsIn(scene)
  const count = bodies(scene, builder).reduce((sum, { name, made }) => sum + (highs.has(name) ? 0 : made.mesh.index.length / 3), 0)
  if (highs.size || count > level.triangles * 1.5) say('light', [], `It has no light version yet${highs.size ? '' : `, and ${Math.round(count)} triangles`}. ${level.label} make one of about ${level.triangles} with light, and bake, once all else is done.`)
}
