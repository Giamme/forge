// check.js: what is likely wrong with a model and shows without a picture: parts that hang in the air, faces in the same
// place that flicker, lamps shut in a body, clips that jump. The page and the AI's tools say the same of it. A finding
// is { kind, names, say }; it may well be meant, so nothing is mended by itself.
import { valueAt } from '../anim/clip.js'
import { closed } from '../geo/body.js'
import { bodyIn, boxAround, placed } from '../geo/build.js'
import { CHANGES } from '../geo/change.js'
import { crossingOf, faultsOf, fineOf, layOf, looseOf, stretchedOf } from '../geo/faults.js'
import { LARGEST } from '../geo/limits.js'
import { Skin, gapOf } from '../geo/near.js'
import { Reach } from '../geo/reach.js'
import { SHAPES, shaped } from '../geo/shapes.js'
import { add, areaWithin, boxSize, cross, determinant, dot, isNothing, leftOf, length, moved, round, sub } from '../geo/vec.js'
import { filled } from './fields.js'
import { lacksOf } from './lacks.js'
import { isBright, PLAIN } from './looks.js'
import { find, kindOf, walk } from './scene.js'
import { unused, usersOf } from './edit.js'
import { bakedState, formOf, highsIn, isOver, lightsIn, numbered } from './pair.js'
import { unlinked } from '../paint/fields.js'
import { titleOf } from '../paint/stack.js'

const MOST = 60_000 // triangles of a body that are looked at closely; of a larger one only its box
const MANY = 1500 // bodies that are set against one another
const PICTURE = 1 / 20 // seconds between two pictures of a film, at the most
const LOOKS = 2000 // pairs of triangles after which it is good enough to know about how wide a gap is
const HEAVY = 400_000 // triangles
const FINE = 30_000 // triangles of a body that may be finer than anybody sees
const FULL = 40_000 // triangles: more than a model for a web page or a game needs (skills/build)
const TOLD = 4 // findings of one kind that are told by themselves
const ROUND = ['sphere', 'icosphere', 'capsule', 'torus'] // shapes that lie well when they are sunk in a little

const listed = (names, most = 4) => `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`
const plain = (n) => String(round(n, Math.abs(n) < 0.01 ? 5 : 3))
export const metres = (n) => `${plain(n)} m`
const s = (names) => (names.length === 1 ? 's' : '')

// adriftIn are the layers whose mask goes by another layer that is not there, or lies above it: { names, material, object, say }.
// Such a mask finds nothing, so the layer shows nowhere, or with invert all over.
export function adriftIn(scene) {
  const out = []
  const told = (layers, under, where, more) => {
    for (const { layer, name } of unlinked(layers, under)) out.push({ ...more, say: `${where}: the mask of ${titleOf(layer)} goes by the layer ${name}, and none that lies further down is called that. Say the name of one that does, or move ${titleOf(layer)} above it.` })
  }
  for (const [name, { layers }] of Object.entries(scene.materials)) if (layers) told(layers, [], `The material ${name}`, { names: usersOf(scene, name), material: name })
  const go = (list, over) => {
    for (const object of list) {
      const material = object.material ?? over
      if (object.paint?.layers) told(object.paint.layers, scene.materials[material]?.layers, `The paint on ${object.name}`, { names: [object.name], object: object.name })
      if (object.children) go(object.children, object.join ? null : material)
    }
  }
  go(scene.objects, null)
  return out
}

// bodies are what a scene shows, each copy by itself, with its box and its skin.
export function bodies(scene, builder, pose) {
  return placed(scene, builder, pose)
    .filter(({ made }) => made?.mesh.index.length)
    .map((one) => new Body(one))
}

class Body {
  constructor({ object, matrix, made, material, copy }) {
    Object.assign(this, { name: object.name, object, matrix, made, material, copy, box: boxAround([{ matrix, made }]) })
  }

  get skin() {
    this.own ??= this.made.mesh.index.length / 3 > MOST ? null : new Skin(this.made.mesh, this.matrix)
    return this.own
  }

  // faces are its larger flat faces, each { normal, at, area, triangles }: at is how far along the normal it lies.
  get faces() {
    this.flats ??= facesOf(this.made).map(({ corners }) => {
      const to = corners.map((p) => moved(this.matrix, p))
      const way = cross(sub(to[1], to[0]), sub(to[2], to[0]))
      const size = length(way) || 1
      const turned = determinant(this.matrix) < 0 ? -1 : 1
      const normal = way.map((n) => (n / size) * turned)
      return { normal, at: dot(normal, to[0]), corners: to }
    })
    return this.flats
  }
}

const kept = new WeakMap()
// facesOf are the flat faces of a mesh that are a fair part of it, by its own measure: { corners }, three for each
// triangle, those of one plane together.
function facesOf({ mesh }) {
  if (kept.has(mesh)) return kept.get(mesh)
  const { positions, index } = mesh
  const planes = new Map()
  let whole = 0
  if (index.length / 3 <= MOST) {
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => [positions[index[i + j] * 3], positions[index[i + j] * 3 + 1], positions[index[i + j] * 3 + 2]])
      const way = cross(sub(b, a), sub(c, a))
      const size = length(way)
      if (!(size > 0)) continue
      const normal = way.map((n) => n / size)
      const key = [...normal.map((n) => Math.round(n * 200)), Math.round(dot(normal, a) * 1e5)].join()
      if (!planes.has(key)) planes.set(key, { area: 0, corners: [] })
      const plane = planes.get(key)
      plane.area += size / 2
      plane.corners.push(a, b, c)
      whole += size / 2
    }
  }
  const out = [...planes.values()].filter((one) => one.area > whole * 0.02 && one.corners.length < 1500)
  kept.set(mesh, out)
  return out
}

const nearBoxes = (a, b, by) => [0, 1, 2].every((k) => a.min[k] <= b.max[k] + by && b.min[k] <= a.max[k] + by)
const inBox = (a, b) => [0, 1, 2].every((k) => a.min[k] >= b.min[k] && a.max[k] <= b.max[k])
const boxGap = (a, b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(a.min[k] - b.max[k], b.min[k] - a.max[k], 0)))

// mouths tells of teeth and gums that stick out through the cheeks or the lips of somebody, and of what is said of them that does nothing.
const ASKED = 240 // points of them that are asked
const LIP = 0.16 // of half a row is how thick a lip is at the most: so far behind gums that came through one lies its skin
function mouths(scene, shown, say) {
  walk(scene, ({ name, shape, of, scale, position }) => {
    if (!SHAPES[shape]?.inside || !of) return
    if (position && Math.hypot(...position) > 1e-6) say('inside', [name], `The position of ${name} does nothing: it has its place from ${of}.`)
    if (scale && [scale].flat().some((n) => Math.abs(n - 1) > 1e-6)) say('inside', [name], `The scale of ${name} does nothing: it has its place and its size from ${of}. ${shape === 'eyes' ? 'size says how wide an eye is' : 'wide says how wide the rows are'}.`)
    const [own, skull] = [name, of].map((one) => shown.find((body) => body.name === one))
    if (shape !== 'teeth' || !own || !skull) return
    const reach = new Reach([skull])
    const side = [0, 1, 2].map((k) => skull.matrix[k])
    const middle = boxMiddle(own.box)
    const p = own.made.mesh.positions
    const all = []
    for (let i = 0; i < p.length; i += 3 * Math.max(1, Math.floor(p.length / 3 / (ASKED * 3)))) {
      const at = moved(own.matrix, [p[i], p[i + 1], p[i + 2]])
      all.push({ at, off: dot(sub(at, middle), side) / length(side) ** 2 })
    }
    const wide = Math.max(...all.map(({ off }) => Math.abs(off)))
    const back = all.filter(({ off }) => Math.abs(off) > wide * 0.62)
    const bare = back.filter(({ at, off }) => !reach.meet(at, side.map((n) => (n / length(side)) * Math.sign(off))))
    if (bare.length > back.length * 0.04) say('inside', [name], `${name} stick out through the cheeks of ${of}, at ${placeSay(bare[0].at)}: say wide ${round(0.9 * Math.max(0.5, 1 - bare.length / back.length / 2), 2)} for ${name}, or give ${of} fuller cheeks.`)
    // Before the gums lies a lip, or nothing where the mouth is open. Where the skin is right behind them they came through it.
    const ahead = [0, 1, 2].map((k) => skull.matrix[8 + k] / length([0, 1, 2].map((n) => skull.matrix[8 + n])))
    const { points, faces, tags } = bodyIn(own.made)
    const flesh = [...new Set(faces.filter((_, f) => tags?.[f]?.includes('gums')).flat())]
    const out = []
    for (let i = 0; i < flesh.length; i += Math.max(1, Math.floor(flesh.length / (ASKED * 4)))) {
      const at = moved(own.matrix, [0, 1, 2].map((k) => points[flesh[i] * 3 + k] + (own.made.shift?.[k] ?? 0)))
      if (Math.abs(dot(sub(at, middle), side) / length(side) ** 2) > wide * 0.62 || reach.meet(at, ahead)) continue
      const behind = reach.meet(at, ahead.map((n) => -n))
      if (behind && behind.far < wide * length(side) * LIP && dot(behind.looks, ahead) > 0.3) out.push(at)
    }
    if (out.length > 3) say('inside', [name], `${name} stick out through a lip of ${of}, at ${placeSay(out[0])}: give ${of} fuller or taller lips, or less grin and sneer.`)
  })
}
const boxMiddle = ({ min, max }) => min.map((n, k) => (n + max[k]) / 2)
const placeSay = (p) => `[${p.map((n) => round(n, 3)).join(', ')}]`

// check looks a model over. builder has its bodies ready (Builder.ready), missing are the pictures on its materials that
// cannot be read (Pictures.missing), and sign(path) is a sign for what is in a file, where that is known (Library.sign).
export function check(scene, builder, missing = [], sign = undefined) {
  const out = []
  const say = (kind, names, text) => out.push({ kind, names, say: text })
  // several tells findings of one kind: each of the first ones by itself, the others in one line.
  // What is so of many copies of an object is told once.
  const several = (kind, all, one, more) => {
    const list = [...new Map(all.map((each) => [one(each).text, each])).values()]
    for (const { names, text } of list.slice(0, TOLD).map(one)) say(kind, names, text)
    if (list.length > TOLD) say(kind, list.slice(TOLD).flatMap((each) => one(each).names), more(list.slice(TOLD)))
  }
  const material = (name) => scene.materials[name] ?? PLAIN
  const shown = bodies(scene, builder)
  const pairs = lightsIn(scene)
  const highs = highsIn(scene)
  // A sculpt that lies over its light version is not there for the game: what stands, touches and lies in what goes by that one.
  const all = shown.filter(({ name }) => !(highs.has(name) && coveredBy(scene, pairs, name)))
  const whole = boxAround(all)
  const long = Math.max(...boxSize(whole))

  // ---- what does not come to be

  // An empty group is of use where a bone reaches for it or looks at it.
  const marks = new Set()
  walk(scene, ({ reach, aim }) => void [reach?.to, reach?.pole, aim?.at].forEach((one) => marks.add(one)))
  walk(scene, (object) => {
    const made = object.hidden ? null : builder.of(object, scene)
    const words = made?.error ?? made?.note
    // One that has a body all the same stands there without the change that could not be made, and without those after it.
    const halted = made?.error && made.mesh.index.length ? ' It is there as it was before that change, without what comes after it: give that another number, or take it away.' : ''
    if (words) say('broken', [object.name], `${words.startsWith(object.name) ? words : `${object.name}: ${words}`}${halted && !/[.!?]$/.test(words) ? '.' : ''}${halted}`)
    for (const { say: lack } of lacksOf(object, made)) say('broken', [object.name], `${object.name}: ${lack}. Give them another picture with change of sculpt or mesh, take them away with drop, or bring the file back.`)
    if (['group', 'join'].includes(kindOf(object)) && !object.children?.length && !marks.has(object.name)) say('empty', [object.name], `${object.name} is a group with nothing in it.`)
    return !object.join
  })
  for (const { name, why, object, part } of missing) say('broken', object ? [name] : usersOf(scene, name), part ? `${name}: ${why}.` : object ? `${name} shows without its paint: ${why}.` : `The material ${name} shows without its picture: ${why}.`)
  for (const { names, say: words } of adriftIn(scene)) say('broken', names, words)
  paired(scene, pairs, all, say, sign)
  if (isNothing(whole)) return [...out, ...clipsOf(scene, highs)]
  mouths(scene, shown, say)
  if (long > 1000 || long < 0.002) say('size', [], `The model is ${metres(long)} long. All is measured in metres.`)

  // ---- how the bodies stand to one another

  const touch = Math.max(long * 0.001, 1e-6)
  // A 3D file that is only looked at stands where it likes.
  const ground = (scene.world.ground ?? 'shadow') !== 'none' && scene.floor === undefined
  if (all.length <= MANY) {
    const sorted = all.slice().sort((a, b) => a.box.min[0] - b.box.min[0])
    const pairs = []
    sorted.forEach((a, i) => {
      for (let j = i + 1; j < sorted.length && sorted[j].box.min[0] <= a.box.max[0] + touch; j++) if (nearBoxes(a.box, sorted[j].box, touch)) pairs.push([a, sorted[j]])
    })
    const groups = new Together(all)
    const inside = new Map() // a body that lies wholly in another -> that one
    const twins = []
    for (const [a, b] of pairs) {
      if (a.made.key === b.made.key && a.matrix.every((n, i) => Math.abs(n - b.matrix[i]) < 1e-6)) {
        twins.push([a, b])
        groups.join(a, b)
        continue
      }
      // One that lies wholly in another has all its points there; one is looked at before the two are set against each other.
      const [one, other] = [[a, b], [b, a]].find(([small, large]) => !large.made.open && large.skin && small.skin && inBox(small.box, large.box) && large.skin.holds([...small.skin.points.subarray(0, 3)])) ?? []
      if (!one && groups.of(a) === groups.of(b)) continue
      if (a.skin && b.skin && !gapOf(a.skin, b.skin, { stop: touch, most: touch })) {
        if (!one) continue
        if (!inside.has(one)) inside.set(one, other)
      }
      groups.join(a, b)
    }
    several('twins', twins, ([a, b]) => ({ names: [...new Set([a.name, b.name])], text: `${b.name} is in the very same place as ${a.name === b.name ? 'another copy of it' : a.name}: move one of them, or take it away.` }), (list) => `${list.length} more objects are in the very same place as another.`)
    const shut = [...inside].filter(([, other]) => !isBright(material(other.material)))
    several('hidden', shut, ([one, other]) => ({ names: [one.name], text: `${one.name} lies wholly inside ${other.name}, where nobody sees it.` }), (list) => `${list.length} more lie wholly inside others.`)
    loose(all, groups, { whole, touch, ground, flies: flying(scene), several, say })
    flicker(pairs, { scene, long, ground, floor: whole.min[1], several, material })
  }
  meshes(shown, scene, builder, { long, several, highs })

  // ---- the ground, the lamps, the clips, the rest

  if (ground) {
    // A stone or a cloud of dust that is sunk in a little lies on the ground; one that is sunk to its middle was put there
    // without a thought of it.
    const sunk = ({ object, box }) => ROUND.includes(object.shape) && -box.min[1] < (box.max[1] - box.min[1]) * 0.45
    const deep = [...new Set(all.filter((one) => one.box.min[1] < -Math.max(touch * 4, long * 0.004) && !sunk(one)).map((one) => one.name))]
    if (deep.length) say('under', deep, `${listed(deep)} reach${deep.length === 1 ? 'es' : ''} into the ground, down to ${metres(Math.min(...all.filter((one) => deep.includes(one.name)).map((one) => one.box.min[1])))}. The ground is at 0.`)
  }
  for (const { object, matrix } of placed(scene, builder)) {
    if (object.light !== 'point' && object.light !== 'spot') continue
    const at = [matrix[12], matrix[13], matrix[14]]
    const over = all.find((one) => !one.made.open && one.skin && !isBright(material(one.material)) && one.skin.holds(at))
    if (over) say('dark', [object.name, over.name], `${object.name} stands inside ${over.name}, which lets no light out: move it out, or give ${over.name} a material that glows or lets light through.`)
  }
  out.push(...clipsOf(scene, highs))
  // What is high-poly may be as heavy as it likes.
  const weights = new Map()
  for (const { name, made } of all) if (!highs.has(name)) weights.set(name, (weights.get(name) ?? 0) + made.mesh.index.length / 3)
  const most = [...weights].sort((a, b) => b[1] - a[1]).slice(0, 3)
  const triangles = [...weights.values()].reduce((sum, n) => sum + n, 0)
  const thousands = (n) => Math.round(n / 1000)
  if (triangles > HEAVY) {
    say('heavy', most.map(([name]) => name), `It has ${thousands(triangles)} thousand triangles, which is much for a web page or a phone. Most are in ${most.map(([name, n]) => `${name} (${thousands(n)} thousand)`).join(', ')}: detail makes them fewer.${sculptSay(scene, most.map(([name]) => name))}`)
  } else if (triangles > FULL && weights.size > 1 && most[0][1] > triangles / 2 && find(scene, most[0][0])?.object.shape !== 'person') {
    // Somebody needs so many for the folds.
    say('heavy', [most[0][0]], `${most[0][0]} alone has ${thousands(most[0][1])} thousand triangles, ${Math.floor((most[0][1] / triangles) * 100)} % of all. Where that does not show, ${SHAPES[find(scene, most[0][0])?.object.shape]?.fields.detail?.kind === 'count' ? 'a lower detail makes' : 'detail "low", fewer sides or steps, or wider bumps make'} them fewer.${sculptSay(scene, [most[0][0]])}`)
  }
  const spare = unused(scene)
  if (spare.length) say('unused', [], `No object is made of ${spare.length > 1 ? 'the materials' : 'the material'} ${listed(spare)}: remove takes ${spare.length > 1 ? 'them' : 'it'} out, where ${spare.length > 1 ? 'they are' : 'it is'} not wanted later.`)
  return out
}

// ---- high-poly bodies and their light versions

// sculptSay is what there is to know of one that was worked on by brushes, or has a mesh made for them: it may be meant so.
const sculptSay = (scene, names) => (names.some((name) => (({ looksOf, modifiers = [] }) => !looksOf && modifiers.some(({ kind }) => ['sculpt', 'remesh'].includes(CHANGES[kind].group)))(find(scene, name).object)) ? ' One that is there to be baked from says high true, and light makes the version for the game.' : '')

// coveredBy says whether a high-poly body has a light version that shows as well.
const coveredBy = (scene, pairs, name) => pairs.some(({ object, of }) => !object.hidden && of.some((one) => one === name || find(scene, name).path.some((up) => up.name === one)))

// aged tells of light versions that nothing was baked on yet, or that are not as they were baked any more: [{ kind, names, say }].
// A file that goes out with one of them in it is not what somebody has before them.
export function aged(scene, pairs, sign) {
  return pairs.flatMap(({ object, of }) => {
    const { name } = object
    const state = bakedState(scene, { object, of }, sign)
    if (!state) return []
    const { none, changed, own, files, off } = state
    const until = off ? ` Until then it is plain, as its pictures do not fit the form that it has now.` : ''
    if (none) return [{ kind: 'unbaked', names: [name], say: `${name} is the light version of ${listed(of)}, and nothing was baked on it yet: bake puts the bumps and colours on it.` }]
    if (changed.length) return [{ kind: 'stale', names: [name, ...changed], say: `${listed(changed)} ${changed.length === 1 ? 'is' : 'are'} not as ${changed.length === 1 ? 'it was' : 'they were'} when ${name} was baked: bake ${name} again.${until}` }]
    if (files.length) return [{ kind: 'stale', names: [name], say: `${listed(files)} ${files.length === 1 ? 'holds' : 'hold'} something else than when ${name} was baked: bake ${name} again.${until}` }]
    if (!own) return [{ kind: 'stale', names: [name], say: `${name} was baked by an earlier version of Model, which laid its faces elsewhere on the pictures: bake ${name} again.${until}` }]
    return [{ kind: 'stale', names: [name], say: `${name} itself was changed since it was baked${off ? '' : ', and its pictures may not lie right any more'}: bake it again.${until}` }]
  })
}

// paired tells what is still to be done for the light versions, whether they show or not.
function paired(scene, pairs, all, say, sign) {
  for (const one of aged(scene, pairs, sign)) say(one.kind, one.names, one.say)
  walk(scene, ({ name, looksOf = [] }) => {
    const lost = looksOf.filter((one) => !find(scene, one))
    if (lost.length) say('broken', [name], `${name} takes its looks from ${listed(lost)}, and there is no object of that name: looksOf says from whom.`)
    if (looksOf.includes(name)) say('broken', [name], `${name} takes its looks from itself: looksOf names the high-poly body that it is the light version of.`)
  })
  // A join is one body, which is high-poly or is not.
  walk(scene, (join) => {
    if (kindOf(join) !== 'join') return
    const parts = []
    walk({ objects: join.children }, ({ name, high }) => void (high && parts.push(name)))
    if (parts.length) say('part', parts, `${listed(parts)} say${s(parts)} high, but ${parts.length === 1 ? 'is a part' : 'are parts'} of ${join.name}, which is one body: ${join.high ? 'that says it already' : `it means nothing there. Say it of ${join.name}, if all of that is high-poly`}.`)
  })
  // A mesh that comes of another object is made anew whenever that changes, or the lines that it follows.
  walk(scene, (object) => {
    const [own, form] = [numbered(object), formOf(object)]
    if (own.length) say('numbers', [object.name], `${object.name} has its mesh from ${form}, and its change${own.length === 1 ? '' : 's'} ${listed(own)} tell${s(own)} faces or points by their numbers, and these are others as soon as ${form} or a line changes. Say where they lie, as { "near": [x, y, z], "radius": … }, or several of those in any.`)
  })
  const said = new Set()
  for (const { name, object, made } of all) {
    const count = made.mesh.index.length / 3
    if (said.has(name) || !isOver(object, count)) continue
    said.add(name)
    // A light version that was asked for so few already does not come down any further by that.
    const isLeast = object.modifiers?.some(({ kind, triangles }) => kind === 'lighter' && triangles <= object.budget)
    say('budget', [name], `${name} has ${count} triangles, more than its budget of ${object.budget}: ${isLeast ? 'with fewer the parts of its sculpt fall apart, so light with a larger loose leaves more of them out of the form, or how soft makes one skin of them' : `${object.looksOf ? 'light with fewer triangles' : 'fewer'} brings it there`}.`)
  }
}

// ---- the meshes themselves

const place = (p) => `[${p.map(plain).join(', ')}]`
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
// hasPicture says whether a material has a picture of the project on it. What is painted for each body by itself lies as it should.
const hasPicture = (look) => Object.keys(look ?? {}).some((key) => (key === 'map' || key.endsWith('Map')) && look[key])

// wasClosed says whether an object had no hole before anything was done to it: one that a hand makes open is told of, one
// that was open is meant to be.
const shut = new Map()
function wasClosed(object, scene, builder) {
  if (!object.modifiers) return false
  // One that takes its form from another is as closed as that one.
  const from = formOf(object)
  if (from) {
    const made = builder.of(find(scene, from)?.object ?? {}, scene)
    return Boolean(made?.mesh.index.length) && !made.open
  }
  if (object.shape === 'file' || !object.shape) {
    const { modifiers: _, forms: _f, skin: _s, ...plainly } = object
    return !builder.of(plainly, scene, `${object.name}\n`)?.open
  }
  const fields = filled(SHAPES[object.shape].fields, object)
  const key = JSON.stringify([object.shape, fields])
  if (!shut.has(key)) {
    if (shut.size > 500) shut.clear()
    shut.set(key, closed(shaped(object.shape, fields)))
  }
  return shut.get(key)
}

// meshes finds what is wrong with the bodies by themselves. What a shape is without anything done to it is right, and a
// 3D file is as others made it: only what was worked on is looked at closely.
function meshes(all, scene, builder, { long, several, highs }) {
  const found = { holes: [], seams: [], forks: [], turned: [], flat: [], bits: [], apart: [], through: [], thin: [], bent: [], fine: [], lay: [], held: [], coarse: [] }
  for (const body of new Map(all.map((one) => [one.name, one]).reverse()).values()) {
    const { name, object, made, matrix } = body
    // What tells of a body has tell(kind, text), and there(p), which says a place of it as it is in the scene.
    const say = {
      tell: (kind, text) => found[kind].push({ names: [name], text }),
      there: (p) => place(moved(matrix, add(p, made.shift ?? [0, 0, 0]))),
    }
    if (object.modifiers?.length || object.shape === 'mesh' || object.join || object.shape === 'file') surfaceTold(body, say, () => wasClosed(object, scene, builder))
    const held = looseOf(made)
    if (held) say.tell('held', `${many(held.count, 'point')} of ${name} hold${held.count === 1 ? 's' : ''} on to no bone, such as at ${say.there(held.at)}: ${held.count === 1 ? 'it stays' : 'they stay'} behind when the others move.`)
    const count = made.mesh.index.length / 3
    const fine = count > FINE && !highs.has(name) ? fineOf(made) * sizeIn(matrix) : Infinity
    if (fine < long / 1500) say.tell('fine', `${name} has ${Math.round(count / 1000)} thousand triangles, each about ${metres(fine)} wide: with all of the model in the picture that is less than a dot. Fewer would look the same.${sculptSay(scene, [name])}`)
    layTold(body, say, scene)
    picturesTold(body, say)
  }
  for (const [kind, list] of Object.entries(found)) several(kind, list, (one) => one, (more) => `${more.length} more bodies have the same: ${listed(more.flatMap(({ names }) => names), 12)}.`)
}

const sizeIn = (matrix) => Math.cbrt(Math.abs(determinant(matrix)))

// surfaceTold tells what is wrong with the surface of a body.
function surfaceTold(body, say, wasShut) {
  const { name, object, made } = body
  const changes = object.modifiers ?? []
  const faults = faultsOf(made)
  if (faults?.turned?.all) say.tell('turned', `${name} is inside out: its faces look inwards, and light falls on it the wrong way. outward turns them round.`)
  if (!faults || (object.shape === 'file' && !changes.length)) return
  // What goes over all of a body, as a taper to a point or bumps on a thin plate, leaves little things that nobody minds.
  const byHand = object.shape === 'mesh' || changes.some(({ kind }) => (CHANGES[kind].group ?? 'whole') !== 'whole')
  edgesTold(body, faults, say, wasShut)
  facesTold(body, faults, say, byHand)
  piecesTold(body, faults, say)
  const through = byHand || changes.some(({ kind }) => kind === 'bend') ? crossingOf(made) : null
  if (through) say.tell('through', throughSay(name, through.places.map(say.there), changes))
  const thin = changes.some(({ kind }) => CHANGES[kind].group === 'sculpt') ? stretchedOf(made) : null
  if (thin) say.tell('thin', `${Math.round(thin.share * 100)} % of the surface of ${name} is long thin triangles, the longest at ${say.there(thin.at)}: brushes leave marks there. remesh makes them even.`)
}

// throughSay is what is said of a surface that runs through itself. A light version has a remedy of its own: the two sides of a thin wall
// are each of so few faces that these cut across to the other.
function throughSay(name, places, changes) {
  const there = places[0]
  const light = changes.findLast(({ kind }) => kind === 'lighter')
  if (light) return `Two sides of a thin wall of ${name} run through one another at ${there}: ${light.triangles ? `${light.triangles} triangles` : 'its triangles'} are too few to follow both of them. light with about twice as many keeps them apart.`
  const all = places.length > 1 ? `${places.slice(0, -1).join(', ')} and ${places.at(-1)}` : there
  return `The surface of ${name} runs through itself at ${all}: from outside that shows as a black hole or a hard edge. Move or smooth it there, or let remesh make one skin of it.`
}

// isPeeled says whether an object is a light version without the faces that nobody sees: that is open there on purpose, and light told so.
const isPeeled = ({ modifiers = [] }) => modifiers.some(({ kind, inside }) => kind === 'lighter' && !inside)

// edgesTold tells of edges that have one face, where that is not meant, or more than two.
function edgesTold({ name, object, made }, { rims, twice, forks }, { tell, there }, wasShut) {
  if (twice) tell('seams', `${name} has a seam that is not joined: ${many(twice.count, 'point')} of its open edges lie at the same place as others, such as ${there(twice.at)}. merge makes them one.`)
  else if (rims.length && made.open && !isPeeled(object) && wasShut()) tell('holes', `${name} is not closed any more: it has ${many(rims.length, 'hole')}, ${rims.length > 1 ? 'the largest ' : ''}with ${many(rims[0].edges, 'edge')}, at ${there(rims[0].at)}. Where that is not meant, fill closes it.`)
  if (forks) tell('forks', `${many(forks.count, 'edge')} of ${name} ha${forks.count === 1 ? 's' : 've'} more than two faces, such as at ${there(forks.at)}: take away the face inside, or the one that is there twice.`)
}

// facesTold tells of faces that look the wrong way, have no area, or are bent.
function facesTold({ name, matrix }, { turned, none, bent }, { tell, there }, byHand) {
  if (turned && !turned.all) tell('turned', `${many(turned.count, 'face')} of ${name} look${turned.count === 1 ? 's' : ''} the other way than those beside ${turned.count === 1 ? 'it' : 'them'}, such as at ${there(turned.at)}: outward has all of them look out of it.`)
  if (none && byHand) tell('flat', `${many(none.count, 'face')} of ${name} ha${none.count === 1 ? 's' : 've'} no area, such as at ${there(none.at)}: merge takes them away.`)
  if (bent) tell('bent', `${bent.count === 1 ? 'A face' : `${bent.count} faces`} of ${name} with more than four corners ${bent.count === 1 ? 'is' : 'are'} not flat, up to ${metres(bent.far * sizeIn(matrix))} off at ${there(bent.at)}: cut ${bent.count === 1 ? 'it' : 'them'} into quads, or it shows a crease.`)
}

// piecesTold tells of what does not hang together with the rest.
function piecesTold({ name, object }, { bits, apart }, { tell, there }) {
  // A light version has the small parts of its sculpt.
  if (bits && !object.looksOf) tell('bits', `${bits.count === 1 ? 'A tiny piece' : `${bits.count} tiny pieces`} of ${name} hang${bits.count === 1 ? 's' : ''} loose beside the rest, such as at ${there(bits.at)}: delete ${bits.count === 1 ? 'it' : 'them'}, chosen with part, unless ${bits.count === 1 ? 'it is' : 'they are'} meant, as bolts and letters are.`)
  // Parts that are to run into one another, and do not reach: an ear that floats beside its head.
  if (apart && object.join === 'union' && object.blend > 0) tell('apart', `${name} joins its parts softly, and is of ${apart.count} pieces that do not hang together: the smallest is at ${there(apart.at)}. Move it into the rest, or where that is meant leave it.`)
}

// layTold tells where a picture does not lie well on a body.
function layTold({ name, object, made, material }, { tell, there }, scene) {
  const lay = layFor(object, made, material, scene)
  if (lay?.none) tell('lay', `${name} wears a picture but has no places for it, so it shows one colour of it: unwrap lays it out.`)
  else if (lay?.stretched > 0.5) tell('lay', `The picture on ${name} is stretched more than six times as far one way as the other on ${Math.round(lay.stretched * 100)} % of it, such as at ${there(lay.at)}: unwrap lays it out evenly.`)
  else if (lay?.over > 0.03 && object.paint) tell('lay', `${Math.round(lay.over * 100)} % of what is painted on ${name} shows in two places of it: unwrap gives each its own.`)
}

// picturesTold tells of pictures that were pressed into a body whose mesh is too coarse for them, each once: of the change that shows the
// least of it.
function picturesTold({ name, made, matrix }, { tell }) {
  const worst = new Map()
  for (const { kind, lacks } of made.packed?.told ?? []) if (lacks && !(lacks.shows >= worst.get(lacks.file)?.shows)) worst.set(lacks.file, { kind, ...lacks })
  const long = (n) => Number((n * sizeIn(matrix)).toPrecision(2))
  for (const { kind, file, shows, edge, needs, faces, size } of worst.values()) {
    const ways = []
    if (made.packed.starts.length + faces < LARGEST) ways.push(`detail ${long(needs)} with ${kind === 'sculpt' ? 'the stroke' : kind} shows all of it, for about ${Math.max(1, Math.round(faces / 1000))} thousand faces`)
    if (size && kind !== 'sculpt') ways.push(`${ways.length ? 'or ' : ''}a size of ${long(size)} does on the edges that there are`)
    tell('coarse', `${name} shows only about ${Math.round(shows * 100)} % of what goes up and down in ${file}: its edges there are ${long(edge)} m long, which is too coarse for it. ${ways.length ? `${ways.join(', ').replace(/^./, (one) => one.toUpperCase())}.` : `It would need them at ${long(needs)} m, and more faces than a body may have: press it in larger, or take a picture with less in it.`}`)
  }
}

// layFor is how the pictures of an object's materials lie on it, or null where it wears none.
function layFor(object, made, material, scene) {
  const own = new Set((made.mesh.runs ?? []).map((run) => run.material))
  const look = (name) => scene.materials[name ?? material]
  const wears = (name) => hasPicture(look(name))
  if (![...own].some(wears) && !wears(null)) return null
  return layOf(made, wears, (name) => look(name).repeat ?? [1, 1])
}

// Together keeps which bodies hold together.
class Together {
  constructor(all) {
    this.up = new Map(all.map((one) => [one, one]))
  }

  of(one) {
    let top = one
    while (this.up.get(top) !== top) top = this.up.get(top)
    while (this.up.get(one) !== top) [one] = [this.up.get(one), this.up.set(one, top)]
    return top
  }

  join(a, b) {
    this.up.set(this.of(a), this.of(b))
  }
}

// flying are the names of what a clip carries through the air, or has come out of nothing, with all that lies in it: a
// rocket, a ball, steam. That it touches nothing is meant.
function flying(scene) {
  const go = new Set(Object.values(scene.clips).flatMap(({ tracks }) => Object.keys(tracks).filter((name) => tracks[name].position || away(tracks[name]))))
  const out = new Set()
  walk(scene, (object, parent) => void (go.has(object.name) || out.has(parent?.name) ? out.add(object.name) : null))
  return out
}

// jumps says whether what plays over and over is elsewhere when it begins again. What goes on as it went is not: movements
// that come from films end a picture short of where they began.
function jumps(field, keys, length) {
  const turns = field === 'rotation'
  // How much there is of a form is one number.
  const [first, last, before] = [keys[0][1], keys[keys.length - 1][1], valueAt(keys, Math.max(0, length - PICTURE))].map((value) => [value].flat())
  return first.some((n, k) => {
    const off = turns ? ((((n - last[k]) % 360) + 540) % 360) - 180 : n - last[k]
    const pace = last[k] - before[k]
    return Math.abs(off) > (turns ? 0.1 : 1e-4) && !(off * pace > 0 && Math.abs(off) <= Math.abs(pace))
  })
}

// away says whether something has shrunk to nothing when its clip begins or ends.
const away = ({ scale }) => !!scale && [scale[0], scale[scale.length - 1]].some(([, size]) => Math.min(...size.map(Math.abs)) < 0.02)

// loose finds what touches nothing of the rest: a leg that ends short of its table.
function loose(all, groups, { whole, touch, ground, flies, several, say }) {
  const parts = new Map()
  for (const one of all) {
    const top = groups.of(one)
    parts.set(top, [...(parts.get(top) ?? []), one])
  }
  const lists = [...parts.values()]
  const low = (list) => Math.min(...list.map((one) => one.box.min[1]))
  const stands = ground ? lists.filter((list) => low(list) <= touch * 2) : []
  const names = (list) => [...new Set(list.map((one) => one.name))]
  if (ground && !stands.length && !all.every((one) => flies.has(one.name))) {
    const high = whole.min[1]
    if (high < (whole.max[1] - whole.min[1]) * 0.5) say('hangs', [], `All of it hangs ${metres(high)} over the ground.`)
  }
  const size = (list) => boxSize(boxAround(list)).reduce((sum, n) => sum + n, 0)
  const firm = new Set(stands.length ? stands : [lists.reduce((a, b) => (size(b) > size(a) ? b : a))])
  const off = lists.filter((list) => !firm.has(list) && !list.every((one) => flies.has(one.name)))
  several(
    'loose',
    off,
    (list) => {
      const own = names(list)
      const near = nearest(list, all.filter((one) => !list.includes(one)), { looks: LOOKS })
      const many = all.filter((one) => one.name === own[0]).length
      const who = own.length === 1 && many > list.length ? `${list.length} of the ${many} copies of ${own[0]}` : listed(own)
      return { names: own, text: `${who} touch${own.length === 1 && list.length === 1 ? 'es' : ''} nothing else${near ? `: ${metres(near.far)} are between ${near.from.name} and ${near.to.name}, which ${near.from.name === near.to.name ? 'is its nearest copy' : 'is nearest'}` : ''}.` }
    },
    (list) => `${list.length} more parts touch nothing else: ${listed(list.flatMap(names), 12)}.`,
  )
}

// nearest is the smallest gap between some bodies and others: { far, from, to }. looks is as in gapOf.
export function nearest(some, others, { looks } = {}) {
  const pairs = some.flatMap((a) => others.map((b) => ({ from: a, to: b, far: boxGap(a.box, b.box) }))).sort((a, b) => a.far - b.far)
  let best = null
  for (const pair of pairs.slice(0, 12)) {
    if (best && pair.far >= best.far) break
    const gap = pair.from.skin && pair.to.skin ? gapOf(pair.from.skin, pair.to.skin, { most: best?.far ?? Infinity, looks }) : pair
    if (gap && (!best || gap.far < best.far)) best = { ...pair, far: gap.far, places: [gap.from, gap.to] }
  }
  return best
}

// flicker finds faces of two bodies that lie in the same place and look the same way: which of them is seen changes from
// one point of the picture to the next.
function flicker(pairs, { scene, long, ground, floor, several, material }) {
  const found = new Map()
  for (const [a, b] of pairs) {
    if (a.material === b.material || JSON.stringify(material(a.material)) === JSON.stringify(material(b.material))) continue
    for (const one of a.faces) {
      if (ground && one.normal[1] < -0.999 && Math.abs(-one.at - floor) < long * 0.001) continue // what stands on the ground
      for (const two of b.faces) {
        if (dot(one.normal, two.normal) < 0.99999 || Math.abs(one.at - two.at) > long * 0.0002) continue
        if (shared(one, two) > long * long * 0.0002) found.set([a.name, b.name].sort().join('\n'), [a, b])
      }
    }
  }
  several('flicker', [...found.values()], ([a, b]) => ({ names: [a.name, b.name], text: flickerSay(scene, a.name, b.name) }), (list) => `${list.length} more pairs have faces in the same place.`)
}

// A light version lies where its sculpt does: then it is not the place of the one that is wrong.
function flickerSay(scene, ...names) {
  const isOf = (light, high) => find(scene, light)?.object.looksOf?.some((one) => one === high || find(scene, high)?.path.some(({ name }) => name === one))
  const [light, high] = [names, names.toReversed()].find(([one, other]) => isOf(one, other)) ?? []
  return light ? `${light} is the light version of ${high}, and both are seen, each in the place of the other: hide ${high}.` : `${names.join(' and ')} have a face in the same place, and it flickers between the two: move one a millimetre out, or make them one body.`
}

// shared is how much of a plane two faces in it both cover.
function shared(one, two) {
  const across = Math.abs(one.normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
  const u = cross(across, one.normal)
  const v = cross(one.normal, u)
  const flat = ({ corners }) => {
    const all = corners.map((p) => [dot(p, u), dot(p, v)])
    return Array.from({ length: all.length / 3 }, (_, i) => {
      const [a, b, c] = all.slice(i * 3, i * 3 + 3)
      return areaWithin([a, b, c]) < 0 ? [a, c, b] : [a, b, c]
    })
  }
  const [a, b] = [flat(one), flat(two)]
  let sum = 0
  for (const first of a) for (const second of b) sum += Math.max(0, areaWithin(clipped(first, second)))
  return sum
}

// clipped is what of a polygon lies in a triangle; both go round counter-clockwise.
function clipped(polygon, triangle) {
  let out = polygon
  for (let i = 0; i < 3 && out.length; i++) {
    const [from, to] = [triangle[i], triangle[(i + 1) % 3]]
    const next = []
    out.forEach((p, k) => {
      const q = out[(k + 1) % out.length]
      const [a, b] = [leftOf(from, to, p), leftOf(from, to, q)]
      if (a >= 0) next.push(p)
      if ((a > 0 && b < 0) || (a < 0 && b > 0)) next.push([p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)])
    })
    out = next
  }
  return out
}

// unseenOf are those of some objects that nobody sees. A sculpt goes on moving with its light version while it is hidden.
const unseenOf = (scene, names, highs) => names.filter((name) => !highs.has(name) && find(scene, name)?.object.hidden)

// clipsOf finds what is likely wrong with the clips.
function clipsOf(scene, highs) {
  const out = []
  for (const [clip, { length, play = 'loop', tracks }] of Object.entries(scene.clips)) {
    if (!Object.keys(tracks).length) out.push({ kind: 'still', names: [], say: `Nothing moves in the clip ${clip}.` })
    const hidden = unseenOf(scene, Object.keys(tracks), highs)
    if (hidden.length) out.push({ kind: 'unseen', names: hidden, say: `The clip ${clip} moves ${listed(hidden)}, which ${hidden.length === 1 ? 'is' : 'are'} hidden.` })
    if (play !== 'loop') continue
    // What has shrunk to nothing when the clip ends comes anew without a jump.
    const jump = Object.entries(tracks).flatMap(([name, fields]) => (!away(fields) && Object.entries(fields).some(([field, keys]) => jumps(field, keys, length)) ? [name] : []))
    if (jump.length) out.push({ kind: 'jump', names: jump, say: `${listed(jump)} jump${s(jump)} each time the clip ${clip} begins again: end as it began, or have it play once or swing.` })
  }
  return out
}

// fresh are the findings that were not there before. A gap that is wider now, or to another part, is still the same one.
const MEASURED = ['size', 'hidden', 'loose', 'hangs', 'under', 'heavy', 'holes', 'seams', 'forks', 'turned', 'flat', 'bits', 'apart', 'through', 'thin', 'bent', 'fine', 'lay', 'held', 'budget']
export const fresh = (now, before) => {
  const same = ({ kind, names, say }) => (MEASURED.includes(kind) ? [kind, ...names].join('\n') : say)
  const known = new Set(before.map(same))
  return now.filter((one) => !known.has(same(one)))
}
