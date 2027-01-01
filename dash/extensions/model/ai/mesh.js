// mesh.js: the tool that edits the mesh of a body. What it is told goes into the body's changes (its modifiers, or those of one
// of its forms), all of it or nothing: it is made before it is written, so that a change that cannot be done leaves the model
// as it was. The answer says how many faces, edges or points each change met, how the body is now, and where what is new lies.
import { change } from '../doc/edit.js'
import { sculptOf } from '../doc/pair.js'
import { cleanName, find } from '../doc/scene.js'
import { closed, areaVector, pointOf } from '../geo/body.js'
import { STROKE } from '../geo/brush.js'
import { bodyIn, placed } from '../geo/build.js'
import { CHANGES } from '../geo/change.js'
import { partsOf, rimsOf } from '../geo/draft.js'
import { netOf } from '../geo/net.js'
import { AROUND, NEW, facesOf } from '../geo/select.js'
import { RAD, add, boxCentre, boxOf, boxSize, clamp, dot, length, mul, sub, tripleOf, unit } from '../geo/vec.js'
import { bent, pointsAs } from '../rig/bend.js'
import { START, Eye, fitting } from '../view/eye.js'
import { aloneIn, bared, besideRest, claySay, isSlow, restSay, standsBetween } from './look.js'
import { frameFor, frameOf, hasBody, intoBody, noBody, tunedOf } from './within.js'
import { boxSay, clip, count, plain, point, sizeSay } from './words.js'

const PATCHES = 8 // groups of new faces that are told of by themselves
const LISTED = 24 // changes of a body that are named
const TRIED = 80 // changes that are looked through for the one that fails

export const meshTools = ({ desk, tell, known, nothing }) => ({
  mesh({ model, object, look = true, ...asked }, call) {
    return desk.on(call, async (bench) => {
      const doc = await bench.doc(model)
      const [name] = known(doc.scene, [object])
      const order = orderOf(bench, doc, name, asked)
      const { own } = order
      const has = bench.builder.of(order.was, doc.scene)
      const body = has && !has.error && has.mesh.index.length ? bodyIn(has) : null
      const { done, hides } = await carriedOut(bench, doc, name, order)
      if (!done) return nothing

      const { scene } = doc
      const made = bench.builder.of(find(scene, name).object, scene)
      const now = bodyIn(made)
      const at = frameOf(bench.space(doc), name)
      const met = metIn(own === null ? now : made.forms[own], order.list, order.first, order.ops.length)
      const head = [...doneSay(name, order, met, at.size), ...hidesSay(hides)]
      if (own === null) head.push(...stateSay(now, at, bench.space(doc).where(name).box), ...(met.some((one) => one.fresh) ? newSay(now, at) : []))
      else head.push(formSay(own, made.forms[own], made.mesh, at))
      if (!look || !bench.painter) return tell(bench, doc, done, { head, look })
      // What lies over a sculpt would be hidden by that: it shows alone, with its edges.
      const isOver = sculptOf(scene, find(scene, name).object) !== null
      const isClay = !isOver && isSlow(bench, scene, name)
      const how = isOver ? { mode: 'mesh' } : isClay ? { mode: 'clay' } : {}
      if (isClay) head.push(claySay(name))
      const parts = () => bench.space(doc).parts(name)
      if (own === null) {
        const around = isOver || bared(scene, [name]).hid.length ? parts() : placed(scene, bench.builder)
        const shots = shotsOf(now, body, at, name, { hides: standsBetween(around), fresh: facesOf(now, { tag: NEW }) })
        return tell(bench, doc, done, { head, how, shots: aloneIn(scene, name, shots).map((one) => (isOver ? { ...one, alone: [name] } : one)) })
      }
      // A form is shown as it is when it is there wholly. It makes no faces: those that are new are so since the last change of the body itself.
      const formed = bent(made, { forms: [[own, 1]] })
      const shots = shotsOf({ ...now, points: pointsAs(formed, now) }, now, at, name, { hides: standsBetween(parts().map((one) => (one.object.name === name ? { ...one, made: formed } : one))) })
      return tell(bench, doc, done, { head: [...head, restSay(own)], how, shots: aloneIn(scene, name, besideRest(scene, name, own, shots)) })
    })
  },
})

// orderOf is what a call asks for, with the changes that come of it: list is all of them, for the body `was` or for its form
// own, first where the new ones, ops, begin in it, and old what was there.
function orderOf(bench, doc, name, { ops = [], before, drop = [], change: tuned = [], form, places = 'scene' }) {
  const { object: was } = find(doc.scene, name)
  if (!hasBody(was)) throw new Error(noBody(was, 'mesh'))
  if (!ops.length && !drop.length && !tuned.length) throw new Error('Say ops, what is to be done to it, change, other fields for a change that is there, or drop, the numbers of changes that go.')
  const own = form === undefined ? null : cleanName(form)
  if (own === '') throw new Error('A form has a name of at least one letter.')
  const old = (own === null ? was.modifiers : was.forms?.[own]?.modifiers) ?? []
  for (const n of [...drop, ...tuned.map(({ at }) => at), ...(before === undefined ? [] : [before])]) if (n > old.length) throw new Error(`There is no change ${n}: ${own === null ? name : `the form ${own}`} has ${old.length ? listOf(old) : 'none yet'}.`)
  const frame = (ops.length || tuned.length) && places === 'scene' ? placeOf(bench, doc, name) : null
  const said = ops.map((op) => (frame && CHANGES[op?.kind] ? intoBody(CHANGES[op.kind].fields, op, frame) : op)).map((op) => ({ ...op, ...CHANGES[op?.kind]?.fresh?.(op) }))
  return { was, own, old, ops, drop, tuned, ...joined(tuned.reduce((all, one) => tunedIn(all, one, frame), old), said, { before, drop }) }
}

// carriedOut makes the body with its changes, and writes them down where that can be done: { done, hides }, hides being the
// objects that it is cut or joined with, which would stand in the way of what comes of it.
async function carriedOut(bench, doc, name, { was, own, old, ops, drop, tuned, list, first }) {
  const hides = []
  const done = await bench.change(doc, title(name, ops, drop, own, tuned), async (scene) => {
    let next = change(scene, name, own === null ? { modifiers: list.length ? list : null } : { forms: { ...was.forms, [own]: { ...was.forms?.[own], modifiers: list } } })
    for (const op of ops) {
      const other = op.kind === 'boolean' ? find(next, op.with)?.object : null
      if (!other || other.hidden) continue
      next = change(next, other.name, { hidden: true })
      hides.push(other.name)
    }
    await bench.made(next)
    const { error } = bench.builder.of(find(next, name).object, next)
    if (error) throw new Error(await whyNot(bench, next, name, own, error, list.length > old.length && first === old.length))
    return next
  }, { names: () => [name] }) // prettier-ignore
  return { done, hides }
}

// doneSay tells what was done, what each new change met, and which there are now.
function doneSay(name, { own, old, ops, drop, tuned, list, first }, met, size) {
  const head = []
  if (ops.length) head.push(`Done to ${own === null ? name : `the form ${own} of ${name}`}:`, ...met.map((one, i) => `- ${first + i + 1} ${ops[i].kind}${metSay(one, size)}`))
  if (drop.length) head.push(`${drop.length === 1 ? 'Change' : 'Changes'} ${drop.join(', ')} ${drop.length === 1 ? 'is' : 'are'} gone.`)
  for (const { at: n, stroke, set } of tuned) if (!drop.includes(n)) head.push(`Change ${n}, ${old[n - 1].kind}${stroke ? `, stroke ${stroke}` : ''}: ${Object.entries(set).map(([key, value]) => (value === null ? `${key} is what it is when left out` : `${key} ${clip(JSON.stringify(value), 80)}`)).join(', ')}.`)
  if (list.length > ops.length || drop.length) head.push(`It has ${list.length ? listOf(list) : 'no changes any more'}.`)
  return head
}

function hidesSay(hides) {
  if (!hides.length) return []
  const [are, they, them] = hides.length === 1 ? ['is', 'it', 'it'] : ['are', 'they', 'them']
  return [`${hides.join(', ')} ${are} hidden now, as ${they} would stand in the way of what came of it: change with hidden false shows ${them}.`]
}

const title = (name, ops, drop, form, tuned) => {
  const labels = [...new Set(ops.map((op) => CHANGES[op?.kind]?.label).filter(Boolean))]
  return `${labels.length ? labels.slice(0, 3).join(', ') : drop.length ? `Take back ${count(drop.length, 'change')}` : `Change ${[...new Set(tuned.map(({ at }) => at))].join(', ')}`}${labels.length > 3 ? ' and more' : ''}: ${name}${form === null ? '' : `, ${form}`}`
}

// placeOf is how a body lies in the scene. One that cannot be made now has no place there.
function placeOf(bench, doc, name) {
  const { error } = bench.builder.of(find(doc.scene, name).object, doc.scene)
  if (error) throw new Error(`${error}. Until that is mended nothing goes on from it: drop takes a change of it away by its number, and with places "body" ops can take the place of one`)
  return frameFor(bench.space(doc), name)
}

const listOf = (changes) => `${count(changes.length, 'change')}: ${changes.slice(0, LISTED).map(({ kind }, i) => `${i + 1} ${kind}`).join(', ')}${changes.length > LISTED ? ', …' : ''}`

// tunedIn is a list of changes with other fields for one of them, or for one stroke of one that has strokes.
function tunedIn(list, { at, stroke, set }, frame) {
  const one = list[at - 1]
  const put = (all, n, value) => all.map((each, i) => (i === n - 1 ? value : each))
  if (!stroke) return put(list, at, tunedOf({ ...CHANGES[one.kind].fields, kind: {} }, one, set, frame, `Change ${at}, ${one.kind}`))
  if (stroke > (one.strokes?.length ?? 0)) throw new Error(`Change ${at}, ${one.kind}, has ${one.strokes ? count(one.strokes.length, 'stroke') : 'no strokes'}, so there is no stroke ${stroke} in it.`)
  return put(list, at, { ...one, strokes: put(one.strokes, stroke, tunedOf(STROKE, one.strokes[stroke - 1], set, frame, `Stroke ${stroke} of change ${at}`)) })
}

// joined is a list of changes with new ones in it: at its end, before one of them, or in the place of the first that goes. The
// numbers are those that the changes have before.
function joined(old, ops, { before, drop }) {
  const gone = new Set(drop.map((n) => n - 1))
  const place = before !== undefined ? before - 1 : gone.size ? Math.min(...gone) : old.length
  const head = old.slice(0, place).filter((_, i) => !gone.has(i))
  const tail = old.slice(place).filter((_, i) => !gone.has(i + place))
  return { list: [...head, ...ops, ...tail], first: head.length }
}

// whyNot says which change cannot be done, and why: the first after which there is no body. The numbers are those that the
// changes would have; as they are where new ones only came to the end.
async function whyNot(bench, scene, name, form, error, atEnd) {
  const { object } = find(scene, name)
  const list = (form === null ? object.modifiers : object.forms[form].modifiers) ?? []
  const less = (text, kind) => {
    const short = text.startsWith(`${name}: `) ? text.slice(name.length + 2) : text
    return short.startsWith(`${kind}: `) ? short.slice(kind.length + 2) : short
  }
  const say = (n, text) => {
    const space = bench.space({ scene: bench.scene })
    const { size } = frameFor(space, name)
    const more = []
    if (text.includes("in the body's own place")) more.push(`In the scene it goes ${boxSay(space.where(name).box)}.`)
    if (Math.abs(size - 1) > 1e-6) more.push(`Lengths are told here in the body's own measure, and are ${plain(size)} times as long in the scene.`)
    return [`Nothing was changed. Change ${n + 1} of ${atEnd ? '' : 'the '}${list.length}${atEnd ? '' : ' there would be'}, ${list[n].kind}, cannot be done: ${less(text, list[n].kind)}${/[.!?]$/.test(text) ? '' : '.'}`, ...more].join(' ')
  }
  if (list.length > TRIED) return `Nothing was changed. ${error}`
  for (let n = 0; n < list.length; n++) {
    const part = list.slice(0, n + 1)
    const tried = change(scene, name, form === null ? { modifiers: part, forms: null, skin: null } : { forms: { [form]: { modifiers: part } }, skin: null })
    await bench.made(tried)
    const { error: wrong } = bench.builder.of(find(tried, name).object, tried)
    if (!wrong) continue
    await bench.made(change(scene, name, form === null ? { modifiers: list.slice(0, n).length ? list.slice(0, n) : null, forms: null, skin: null } : { forms: null, skin: null }))
    return say(n, wrong)
  }
  return `Nothing was changed. ${error}`
}

// ---- what is told of it --------------------------------------------------------------------------------------

// metIn gives for each of some changes in a list what it said of itself (geo/told.js). One that is made in many steps said
// something at each: the last counts.
function metIn({ told = [] }, list, first, many) {
  const steps = (one) => CHANGES[one.kind].steps?.({ ...one })?.length ?? 1
  const before = told.length - list.reduce((sum, one) => sum + steps(one), 0)
  let at = before + list.slice(0, first).reduce((sum, one) => sum + steps(one), 0)
  return list.slice(first, first + many).map((one) => told[(at += steps(one)) - 1] ?? {})
}

function metSay({ faces, edges, points, parts, from, to, rims, loops, cut, gone, made, laid, welded, turned, thin, idle, asked }, size) {
  const met = [faces !== undefined && from === undefined && count(faces, 'face'), edges !== undefined && from === undefined && count(edges, 'edge'), points !== undefined && count(points, 'point'), rims !== undefined && count(rims, 'rim'), loops !== undefined && count(loops, 'loop')].filter(Boolean)
  const words = []
  if (met.length) words.push(`met ${met.join(', ')}${parts > 1 ? ` in ${parts} parts` : ''}`)
  if (from !== undefined) words.push(`joins an end of ${count(from, 'edge')} with one of ${to}`)
  if (cut !== undefined) words.push(`cut ${count(cut, 'face')}`)
  if (gone !== undefined) words.push(`${count(gone, 'point')} less`)
  if (made !== undefined) words.push(`${count(made, 'face')} of the other body in it`)
  if (laid !== undefined) words.push(`laid ${count(laid, 'face')}, with ${count(welded, 'corner')} on points that were there`)
  if (turned !== undefined) words.push(turned ? `turned ${count(turned, 'face')} over` : 'found nothing to turn over')
  if (idle) words.push(`number ${idle.join(', ')} of its ${asked} choices in any met nothing: probe says where the surface is`)
  if (thin) words.push(thinSay(thin, size))
  return words.length ? `: ${words.join('; ')}` : ''
}

// thinSay warns of a remesh that is too wide for the walls of a body (geo/remesh.js).
export const thinSay = ({ wide, edge }, size) => `its walls are about ${plain(wide * size)} m thick, and with edges of ${plain(edge * size)} m their two sides and their rim come out torn: edges of ${plain((wide * size) / 3)} m would do, or remesh it before it is made hollow`

const SHOWN = 3 // places that are told of one fault

// stateSay is how a body is now, in a few lines: how much there is of it, whether it is closed, and what of it may make trouble.
function stateSay(of, { toScene, size }, box) {
  const net = netOf(of)
  const sides = of.faces.reduce((out, { length: n }) => ((out[n] = (out[n] ?? 0) + 1), out), {})
  const others = Object.entries(sides).filter(([n]) => n !== '4')
  const odd = others.reduce((sum, [, n]) => sum + n, 0)
  const places = (list) => `${list.slice(0, SHOWN).map((p) => point(toScene(p))).join(', ')}${list.length > SHOWN ? ' …' : ''}`
  const middle = (e) => [0, 1, 2].map((k) => (of.points[net.edges[e].a * 3 + k] + of.points[net.edges[e].b * 3 + k]) / 2)
  const out = [`Its mesh now: ${count(of.faces.length, 'face')}, ${count(net.edges.length, 'edge')}, ${count(of.points.length / 3, 'point')}; ${sizeSay(boxSize(box))}, ${boxSay(box)}.`]
  if (odd) out.push(`${odd === of.faces.length ? 'None of its faces has' : `${count(odd, 'face')} ${odd === 1 ? 'does' : 'do'} not have`} four corners: ${others.map(([n, many]) => `${many} of ${n}`).join(', ')}.${others.some(([n]) => n > 4) ? ' Those of more bend and subdivide less evenly.' : ''}`)
  else out.push('All its faces have four corners.')
  const rims = rimsOf(of)
  const crowded = net.edges.flatMap(({ faces }, e) => (faces.length > 2 ? [e] : []))
  const parts = partsOf(of, of.faces.map((_, f) => f)).length
  if (closed(of)) out.push(`It is closed${parts > 1 ? `, of ${parts} pieces that do not hang together` : ''}, and holds ${litres(Math.abs(holds(of)) * size ** 3)}.${holds(of) < 0 ? ' Its faces look inwards: outward turns them.' : ''}`)
  else {
    if (parts > 1) out.push(`It is of ${parts} pieces that do not hang together.`)
    if (rims.length) out.push(`It is open: ${count(rims.length, 'rim')}, ${rims.slice(0, SHOWN).map(({ points }) => `one of ${points.length} points round ${point(toScene(middleOf(of, points)))}`).join(', ')}${rims.length > SHOWN ? ' …' : ''}. fill closes it, solidify gives it a thickness.`)
    if (crowded.length) out.push(`${count(crowded.length, 'edge')} ${crowded.length === 1 ? 'has' : 'have'} more than two faces, at ${places(crowded.map(middle))}: such a body cannot be cut or joined, and prints badly.`)
    if (!rims.length && !crowded.length) out.push('Some of its faces look the other way than those beside them: outward mends it.')
  }
  const flat = of.faces.flatMap((face, f) => (length(areaVector(of.points, face)) < 1e-14 ? [net.middles[f]] : []))
  if (flat.length) out.push(`${count(flat.length, 'face')} ${flat.length === 1 ? 'has' : 'have'} no area, at ${places(flat)}: merge takes such away.`)
  if (of.held?.length) out.push(`${count(of.held.length / 3, 'edge')} of it ${of.held.length === 3 ? 'is' : 'are'} held.`)
  return out
}

const middleOf = (of, list) => list.reduce((sum, i) => add(sum, pointOf(of.points, i)), [0, 0, 0]).map((n) => n / list.length)
const litres = (n) => (n >= 0.1 ? `${plain(n)} m³` : n >= 1e-4 ? `${plain(n * 1000)} l` : `${plain(n * 1e6)} cm³`)

function holds(of) {
  let sum = 0
  for (const face of of.faces) {
    const a = pointOf(of.points, face[0])
    for (let i = 1; i < face.length - 1; i++) sum += tripleOf(a, pointOf(of.points, face[i]), pointOf(of.points, face[i + 1])) / 6
  }
  return sum
}

// newSay says where the faces lie that the last change made, each patch of them by itself.
function newSay(of, { toScene, wayToScene, size }) {
  const own = facesOf(of, { tag: NEW })
  if (!own.length) return []
  const patches = partsOf(of, own).map((faces) => {
    const look = faces.reduce((sum, f) => add(sum, areaVector(of.points, of.faces[f])), [0, 0, 0])
    const wide = faces.reduce((sum, f) => sum + length(areaVector(of.points, of.faces[f])), 0)
    return { faces, look: length(look) > wide * 0.2 ? unit(look) : null, area: (wide / 2) * size ** 2, middle: middleOf(of, [...new Set(faces.flatMap((f) => of.faces[f]))]) }
  }).sort((a, b) => b.area - a.area) // prettier-ignore
  const say = ({ faces, look, area, middle }) => `${count(faces.length, 'face')} round ${point(toScene(middle))}, ${look ? `looking ${lookSay(wayToScene(look))}` : 'looking all ways'}, ${plain(area)} m²`
  const around = facesOf(of, { tag: AROUND }).length
  return [
    `New are ${count(own.length, 'face')}${patches.length > 1 ? ` in ${patches.length} patches` : ''}, which { "tag": "new" } finds until another change makes some:`,
    ...patches.slice(0, PATCHES).map((one) => `- ${say(one)}`),
    ...(patches.length > PATCHES ? [`… and ${patches.length - PATCHES} more patches`] : []),
    ...(around ? [`${count(around, 'face')} around ${own.length === 1 ? 'it' : 'them'} came with ${own.length === 1 ? 'it' : 'them'}: { "tag": "around" }.`] : []),
  ]
}

const SIDES = { right: [1, 0, 0], left: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], front: [0, 0, 1], back: [0, 0, -1] }
function lookSay(way) {
  const look = unit(way)
  const [word] = Object.entries(SIDES).find(([, side]) => dot(side, look) > 0.9998) ?? []
  return word ?? point(look)
}

// formSay says how far a form moves the points of its body.
function formSay(name, form, { from }, { size }) {
  const far = new Map()
  from.forEach((i, corner) => far.set(i, Math.hypot(...form.positions.subarray(corner * 3, corner * 3 + 3))))
  const moves = [...far.values()].filter((n) => n > 1e-7)
  return `The form ${name} moves ${moves.length} of ${count(far.size, 'point')}, ${plain(moves.reduce((most, n) => Math.max(most, n), 0) * size)} m at most. Its value says how much of it is there, and a clip moves that as "form ${name}".`
}

// ---- how it looks --------------------------------------------------------------------------------------------

const SHAPE = 640 / 560 // of one of two pictures (look.js)
const ASKED = 32 // faces that have to be in the picture of what changed
const ENOUGH = 0.5 // of them that are seen from the side where they look, for it to be taken from there
const OTHERS = [0, 34, -34, 75, -75, 120, -120, 180].flatMap((turn) => [12, 50, -30].map((lift) => ({ turn, lift }))) // from which it is looked at else

// shotsOf are two pictures: all of it, and what changed from nearer, from the side where it looks, or from another one where something
// stands before it. fresh are the faces that the last change made, and hides(from, to) says whether something stands between two places.
function shotsOf(now, before, { toScene, wayToScene, size }, name, { hides, fresh = [] }) {
  const corner = { turn: 34, lift: 22 }
  const whole = { caption: 'from a corner', view: corner }
  const all = boxOf(now.points)
  const keyOf = (points, i) => pointOf(points, i).map((n) => Math.round(n * 1e6)).join()
  const known = new Set(before ? Array.from({ length: before.points.length / 3 }, (_, i) => keyOf(before.points, i)) : [])
  const ids = Array.from({ length: now.points.length / 3 }, (_, i) => i).filter((i) => !known.has(keyOf(now.points, i)))
  if (!ids.length) return [whole, { caption: 'front', view: { turn: 0, lift: 6 } }]
  const other = new Set(ids)
  const faces = fresh.length ? fresh : now.faces.flatMap((face, f) => (face.some((i) => other.has(i)) ? [f] : []))
  const sum = faces.reduce((out, f) => add(out, areaVector(now.points, now.faces[f])), [0, 0, 0])
  const wide = faces.reduce((out, f) => out + length(areaVector(now.points, now.faces[f])), 0)
  const box = boxOf(ids.flatMap((i) => pointOf(now.points, i)))
  // With as much of what lies around as shows where it is.
  const half = boxSize(box).map((n, k) => Math.min(Math.max(n * 0.75, Math.max(...boxSize(all)) * 0.1), (all.max[k] - all.min[k]) / 2 + 1e-6))
  const middle = boxCentre(box).map((n, k) => clamp(n, all.min[k], all.max[k]))
  const points = Array.from({ length: 8 }, (_, i) => toScene(middle.map((n, k) => n + (i & (1 << k) ? half[k] : -half[k])))).flat()
  let way = { turn: -28, lift: 26 }
  if (length(sum) > wide * 0.3) {
    const [x, y, z] = unit(wayToScene(unit(sum)))
    const steep = Math.asin(clamp(y, -1, 1)) / RAD
    // Not straight at it, where its depth does not show.
    way = Math.abs(steep) > 70 ? { turn: 34, lift: 48 * Math.sign(steep) } : { turn: Math.atan2(x, z) / RAD + 32, lift: clamp(steep + 20, -60, 60) }
  }
  const off = Math.max(...boxSize(all)) * size * 1e-3
  const asked = Array.from({ length: Math.min(ASKED, faces.length) }, (_, n) => {
    const face = now.faces[faces[Math.floor((n * faces.length) / Math.min(ASKED, faces.length))]]
    const looks = unit(wayToScene(unit(areaVector(now.points, face))))
    return { looks, at: add(toScene(middleOf(now, face)), mul(looks, off)) }
  })
  // from is the picture from a side, and how much of what changed is seen in it.
  const from = (side) => {
    const view = fitting({ ...START, ...side }, points, SHAPE, 0.12)
    const eye = Eye.at(view)
    return { view, part: asked.filter(({ looks, at }) => dot(unit(sub(eye, at)), looks) > 0.1 && !hides(at, eye)).length / asked.length }
  }
  let best = from(way)
  if (best.part < ENOUGH) for (const side of OTHERS) {
    const next = from(side)
    if (next.part > best.part * 1.1) best = next
  }
  return [whole, { caption: `nearer: what changed of ${name}`, view: best.view }]
}
