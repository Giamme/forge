// flow.js: the tool that makes the light mesh of a sculpt with an edge flow that is said: a body of its own over the sculpt,
// whose modifiers have the change flow (geo/ops/flow.js) with the lines. Called again it changes that one: other lines, a line
// more or less, another number of faces. The answer says what a game artist looks for: how many faces have four corners, where
// the points are that do not have four edges, how far it lies from the sculpt, and shows the mesh on it.
import { change } from '../doc/edit.js'
import { formOf, numbered, seenAs, withLight } from '../doc/pair.js'
import { find, kindOf, whatIs } from '../doc/scene.js'
import { axesOf } from '../geo/across.js'
import { bodyAlone, bodyIn, localOf, packedIn } from '../geo/build.js'
import { CHANGES } from '../geo/change.js'
import { measured } from '../geo/flow/measure.js'
import { denseIn } from '../geo/lay.js'
import { boxOf, boxSize, product } from '../geo/vec.js'
import { START, fitting } from '../view/eye.js'
import { framed, frameOf, tunedOf } from './within.js'
import { count, listed, plain, point } from './words.js'

const PLACED = 6 // points of a kind that are told of by their place
const SHAPE = 640 / 560 // of one of two pictures (look.js)
const FIELDS = ['faces', 'edge', 'mirror', 'dense', 'lines']

export const flowTools = ({ desk, tell, known, nothing }) => ({
  flow({ model, object, name: wanted, look = true, ...asked }, call) {
    return desk.on(call, async (bench) => {
      const doc = await bench.doc(model)
      const [said] = known(doc.scene, [object])
      const { name, high, isNew } = lightIn(doc.scene, said, wanted)
      let next = null
      const step = await bench.change(doc, `${isNew ? 'Lay a light mesh over' : 'Change the light mesh over'} ${high}`, async (was) => {
        const { scene: begun } = lightIn(was, said, wanted)
        const { object: light, path } = find(begun, name)
        const at = flowIn(light)
        next = tuned(light.modifiers[at], asked, asked.places === 'body' ? null : placeOf(bench.space({ scene: begun }), light, path))
        const there = find(was, name)?.object
        if (there && JSON.stringify(next) === JSON.stringify(there.modifiers?.[flowIn(there)])) return was
        const scene = change(begun, name, { modifiers: light.modifiers.with(at, next) })
        await bench.made(scene)
        const { object: laid } = find(scene, name)
        const made = bench.builder.of(laid, scene)
        if (made.error) throw new Error(`Nothing was changed. ${made.error}`)
        // Who says another number of faces has another budget in mind.
        const kept = laid.budget && asked.faces ? change(scene, name, { budget: Math.max(asked.faces * 2, made.mesh.index.length / 3) }) : scene
        // Both lie in one place, so only one of them can be seen.
        return isNew ? seenAs(kept, [{ object: laid, of: laid.looksOf }], 'light') : kept
      }, { names: () => [name] }) // prettier-ignore
      const seen = overlook(bench, doc, name, high, next)
      const head = [
        ...(step ? [`${name} ${isNew ? `is the light mesh over ${high} now, a body of its own in the same place, and ${high} is hidden and marked as high-poly` : `lies over ${high}`}.`, ...othersSay(numbered(find(doc.scene, name).object))] : [`${nothing} This is how ${name} lies over ${high}.`]),
        ...flowSay(seen, next),
        ...(next.lines?.length ? ['add puts more lines to them, drop takes some away by their numbers.'] : []),
      ]
      return tell(bench, doc, step, { head, look, shots: look ? shotsOf(seen, name, next) : null, how: { mode: 'mesh' } })
    })
  },
})

const flowIn = ({ modifiers = [] }) => modifiers.findIndex(({ kind }) => kind === 'flow')

// lightIn finds the light body that a call is about, or puts one into the scene, as the tool light does (doc/pair.js): { scene,
// name, high, isNew }. What is named is the sculpt, or the light body itself.
function lightIn(scene, said, wanted) {
  const { object } = find(scene, said)
  const at = flowIn(object)
  if (at >= 0 && !object.modifiers[at].over) throw new Error(`${said} has the change flow among its own modifiers, so it is its own light mesh: the tool mesh changes that, by its number`)
  if (['light', 'camera', 'bone'].includes(kindOf(object))) throw new Error(`${said} is ${whatIs(object)}: flow lays a mesh over a body, or a group of them`)
  const high = object.high ? null : formOf(object)
  if (high && wanted && wanted !== said) throw new Error(`${said} is a light body itself, over ${high}: leave out name, or name that one as object for another light body`)
  return { ...withLight(scene, high ?? said, { name: high ? said : wanted, flow: {} }), high: high ?? said }
}

// placeOf is how a light body lies in the scene, whether it is made or not.
function placeOf(space, light, path) {
  if (light.origin) return frameOf(space, light.name)
  return framed(product(space.base(path), localOf(light)), light.name)
}

// tuned is the change with what a call says of it. add has more lines come to those that are there, and drop takes some away.
function tuned(own, { add = [], drop = [], ...asked }, frame) {
  const { fields } = CHANGES.flow
  const lines = own.lines ?? []
  for (const n of drop) if (n > lines.length) throw new Error(`There is no line ${n}: it has ${lines.length ? count(lines.length, 'line') : 'no lines yet'}.`)
  if (asked.lines && (add.length || drop.length)) throw new Error('lines are all of its lines anew: say that, or add and drop for some of them')
  const set = Object.fromEntries(FIELDS.filter((key) => asked[key] !== undefined).map((key) => [key, asked[key]]))
  // One of the two says how many faces it has.
  if (set.edge) set.faces ??= null
  if (set.faces) set.edge ??= null
  const next = tunedOf(fields, own, set, frame, 'flow')
  if (!add.length && !drop.length) return next
  const { lines: more = [] } = tunedOf(fields, {}, { lines: add }, frame, 'add')
  const kept = [...lines.filter((_, i) => !drop.includes(i + 1)), ...more]
  const { lines: _, ...rest } = next
  return kept.length ? { ...rest, lines: kept } : rest
}

// overlook looks a light body over that the change flow made: { frame, body, told, found, dense, over }, told being what that says of
// itself (geo/flow.js).
export function overlook(bench, doc, name, over, { mirror }) {
  const frame = frameOf(bench.space(doc), name)
  const body = bodyIn(frame.made)
  const { scene } = doc
  const dense = denseIn(bodyAlone(scene, bench.builder, find(scene, over).object).filter(({ made }) => made?.mesh.index.length).map(packedIn), over)
  return { frame, body, told: { flow: {}, ...body.told?.find(({ kind }) => kind === 'flow') }, found: measured(body, dense, axesOf(mirror)), dense: dense.index.length / 3, over }
}

const lineSay = (line) => ['path', 'ring', 'round', 'sharp'].filter((key) => line[key] !== undefined).map((key) => (key === 'path' ? `a ${line.closed ? 'closed ' : ''}path` : key === 'round' ? `${count(line.rings ?? 2, 'ring')} about a place` : key === 'ring' ? 'a ring' : `edges sharper than ${line.sharp} degrees`))[0]

// othersSay tells of changes by numbers that these mean others now.
const othersSay = (own) => (own.length ? [`Its change${own.length === 1 ? '' : 's'} ${listed(own)} tell${own.length === 1 ? 's' : ''} faces or points by their numbers, and these are others now: look at them, and say with mesh where they lie, as { "near": [x, y, z], "radius": … }.`] : [])

// flowSay tells how it came out, in as many sentences.
export function flowSay({ frame, found, told, dense, over }, { lines = [], mirror }) {
  const { faces, quads, mean, most, at, own } = found
  const { asked, wrong = [], gaps = [], small = [] } = told.flow
  const where = (list) => `${list.slice(0, PLACED).map((it) => point(frame.toScene(it))).join(', ')}${list.length > PLACED ? ' …' : ''}`
  const [odd, rims] = [found.odd.filter(({ rim }) => !rim), found.odd.filter(({ rim }) => rim)]
  const mm = (n) => `${plain(n * frame.size * 1000)} mm`
  const out = [`It has ${count(faces, 'face')}, ${count(quads + faces, 'triangle')}, for the ${dense} triangles of ${over}. ${quads === faces ? 'All of its faces have four corners.' : `${plain((quads / faces) * 100)} % of its faces have four corners: ${count(faces - quads, 'face')} ${faces - quads === 1 ? 'does' : 'do'} not.`}`]
  if (asked) out.push(`That is more than the ${asked} it was asked for: with fewer its thin or small parts would be crumpled, as four faces have to go round each. A part of ${over} that need not be in it can be a body of its own.`)
  if (wrong.length) out.push(`${count(wrong.length, 'face')} of it ${wrong.length === 1 ? 'is' : 'are'} wrong still, folded over or across a gap, at ${where(wrong)}: more faces, smaller ones there with dense, or a line less mend that.`)
  if (small.length) out.push(`${small.map((n) => `dense ${n + 1}`).join(' and ')} ${small.length === 1 ? 'is' : 'are'} smaller than a face there, so ${small.length === 1 ? 'it changes' : 'they change'} nothing: say a larger radius, or more faces.`)
  const kinds = [...new Set(odd.map(({ edges }) => edges))].sort((a, b) => a - b).map((edges) => ({ edges, list: odd.filter((one) => one.edges === edges) }))
  // Of what is the same on both sides one is told of.
  const axes = axesOf(mirror)
  const one = (list) => list.filter((it) => axes.every((k) => it.at[k] >= 0))
  if (!odd.length) out.push('Every point has four edges.')
  else out.push(`${count(odd.length, 'point')} ${odd.length === 1 ? 'has' : 'have'} not four edges${axes.length ? ', counted on both sides and told of on one' : ''}: ${kinds.map(({ edges, list }) => `${list.length} with ${edges}, at ${where(one(list).map((it) => it.at))}`).join('; ')}. A closed form needs some; they do well on flat and still places, and badly where it bends.`)
  if (rims.length) out.push(`Besides, ${count(rims.length, 'point')} at its open rims ${rims.length === 1 ? 'has' : 'have'} more than three edges, as the corners of a hole have, at ${where(one(rims).map((it) => it.at))}.`)
  const isOther = most > own * 1.5
  out.push(`${over} lies ${mm(mean)} from it in the mean, and the two are ${mm(most)} apart at most${at ? `, at ${point(frame.toScene(at))}` : ''}. ${isOther ? 'That is on the side that the mirror makes: where the sculpt is another there, leave mirror out. ' : ''}Where that is too much, dense has smaller faces there, or a line goes along the form that it misses.`)
  const ran = (i) => {
    const many = told.flow.lines?.[i]
    if (!many) return 'which no edge runs along: it lies on another one, or goes over nothing'
    const gap = gaps.find(({ n }) => n === i)
    return `${count(many, 'edge')}${gap ? `, and none along ${plain(gap.part * 100)} % of it, as at ${point(frame.toScene(gap.at))}: the faces are too large for it there, or another line is too close` : ''}`
  }
  if (lines.length) out.push(`Its lines: ${lines.map((line, i) => `${i + 1}: ${lineSay(line)}, ${ran(i)}`).join('; ')}.`)
  if (told.mended) out.push(`The faces of ${over} do not hang together as those of one skin do, so this lies on a skin round all of it: outward, merge or remesh mend that there.`)
  return out
}

// shotsOf are two pictures: all of it from a corner, and what its lines are about from nearer, or its front.
function shotsOf({ frame, body }, name, { lines = [] }) {
  const whole = { caption: `the mesh of ${name}`, view: { turn: 34, lift: 14 }, alone: [name], fit: [name] }
  const front = { caption: 'front', view: { turn: 0, lift: 4 }, alone: [name], fit: [name] }
  const places = lines.flatMap(({ path, ring, round, radius = 0 }) => path ?? (ring ? [ring] : round ? [-1, 1].flatMap((sign) => [0, 1, 2].map((k) => round.map((n, c) => n + (c === k ? sign * radius : 0)))) : []))
  if (!places.length) return [whole, front]
  const [near, all] = [boxSize(boxOf(places.flat())), boxSize(boxOf(body.points))].map((size) => Math.max(...size))
  if (near > all * 0.6) return [whole, front]
  const box = boxOf(places.flat())
  const wide = Math.max(near * 0.2, all * 0.05)
  const points = Array.from({ length: 8 }, (_, i) => frame.toScene([0, 1, 2].map((k) => (i & (1 << k) ? box.max[k] + wide : box.min[k] - wide)))).flat()
  const middle = box.min.map((n, k) => (n + box.max[k]) / 2)
  const centre = boxOf(body.points)
  const out = frame.wayToScene(middle.map((n, k) => n - (centre.min[k] + centre.max[k]) / 2))
  const turn = Math.hypot(out[0], out[2]) > all * frame.size * 0.05 ? (Math.atan2(out[0], out[2]) * 180) / Math.PI : 0
  return [whole, { caption: 'nearer, where its lines are', view: fitting({ ...START, turn, lift: 6 }, points, SHAPE, 0.06), alone: [name] }]
}
