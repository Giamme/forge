// flow.js: the tool that makes the light mesh of a sculpt with an edge flow that is said: a body of its own over the sculpt,
// whose modifiers have the change flow (geo/ops/flow.js) with the lines. Called again it changes that one: other lines, a line
// more or less, another number of faces. The answer says what a game artist looks for: how many faces have four corners, where
// the points are that do not have four edges, how far it lies from the sculpt, and shows the mesh on it.
import { change, insert } from '../doc/edit.js'
import { find, freshName, kindOf, namesOf, whatIs } from '../doc/scene.js'
import { bodyIn, localOf } from '../geo/build.js'
import { CHANGES } from '../geo/change.js'
import { measured } from '../geo/flow/measure.js'
import { denseIn } from '../geo/lay.js'
import { boxOf, boxSize, product } from '../geo/vec.js'
import { START, fitting } from '../view/eye.js'
import { framed, frameOf, tunedOf } from './within.js'
import { count, plain, point } from './words.js'

const PLACED = 6 // points of a kind that are told of by their place
const SHAPE = 640 / 560 // of one of two pictures (look.js)
const ENDS = /[\s_-]+(high[\s_-]?poly|high|hi|sculpt|hp)$/i
const FIELDS = ['faces', 'edge', 'mirror', 'dense', 'lines']

export const flowTools = ({ desk, tell, known, nothing }) => ({
  flow({ model, object, name: wanted, look = true, ...asked }, call) {
    return desk.on(call, async (bench) => {
      const doc = await bench.doc(model)
      const [said] = known(doc.scene, [object])
      const { name, over, isNew } = lightIn(doc.scene, said, wanted)
      let next = null
      const step = await bench.change(doc, `${isNew ? 'Lay a light mesh over' : 'Change the light mesh over'} ${over}`, async (was) => {
        const { scene: begun, at } = lightIn(was, said, wanted)
        const { object: light, path } = find(begun, name)
        const own = light.modifiers[at]
        next = tuned(own, asked, asked.places === 'body' ? null : placeOf(bench.space({ scene: begun }), light, path))
        if (!isNew && JSON.stringify(next) === JSON.stringify(own)) return was
        let scene = change(begun, name, { modifiers: light.modifiers.with(at, next) })
        // Both lie in one place, so only one of them can be seen.
        if (isNew && !find(scene, over).object.hidden) scene = change(scene, over, { hidden: true })
        await bench.made(scene)
        const { error } = bench.builder.of(find(scene, name).object, scene)
        if (error) throw new Error(`Nothing was changed. ${error}`)
        return scene
      }, { names: () => [name] }) // prettier-ignore
      if (!step) return nothing
      const seen = overlook(bench, doc, name, over)
      const head = [`${name} ${isNew ? `is the light mesh over ${over} now, a body of its own in the same place, and ${over} is hidden` : `lies over ${over}`}.`, ...flowSay(seen, next)]
      return tell(bench, doc, step, { head, look, shots: look ? shotsOf(seen, name, next) : null, how: { mode: 'mesh' } })
    })
  },
})

const flowIn = ({ modifiers = [] }) => modifiers.findIndex(({ kind }) => kind === 'flow')

// lightIn finds the light body that a call is about, or puts one into the scene: { scene, name, over, at, isNew }: over is the
// sculpt, and at the place of the change flow among its modifiers. What is named is the sculpt, or the light body itself.
function lightIn(scene, said, wanted) {
  const { object } = find(scene, said)
  const at = flowIn(object)
  if (at >= 0 && object.modifiers[at].over) {
    if (wanted && wanted !== said) throw new Error(`${said} is a light mesh itself, over ${object.modifiers[at].over}: leave out name, or name that one as object for another light mesh`)
    return { scene, name: said, over: object.modifiers[at].over, at, isNew: false }
  }
  if (at >= 0) throw new Error(`${said} has the change flow among its own modifiers, so it is its own light mesh: the tool mesh changes that, by its number`)
  if (['light', 'camera', 'bone'].includes(kindOf(object))) throw new Error(`${said} is ${whatIs(object)}: flow lays a mesh over a body, or a group of them`)
  const there = wanted && find(scene, wanted)?.object
  if (there) {
    const own = flowIn(there)
    if (own < 0 || there.modifiers[own].over !== said) throw new Error(`${wanted} is there already, and no light mesh over ${said}: say another name`)
    return { scene, name: wanted, over: said, at: own, isNew: false }
  }
  const lights = []
  for (const name of namesOf(scene)) if (find(scene, name).object.modifiers?.[flowIn(find(scene, name).object)]?.over === said) lights.push(name)
  if (!wanted && lights.length > 1) throw new Error(`${said} has ${lights.length} light meshes, ${lights.join(', ')}: name one of them as object, or another name for a new one`)
  if (!wanted && lights.length) return lightIn(scene, lights[0])
  const plainly = said.replace(ENDS, '').trim()
  const name = wanted ?? (plainly !== said && plainly && !find(scene, plainly) ? plainly : freshName(namesOf(scene), `${plainly || said} light`))
  // It stands as the sculpt does, so that its axes, which mirror goes by, are those of the sculpt.
  const { position, rotation, scale, material } = object
  const light = { name, shape: 'mesh', modifiers: [{ kind: 'flow', over: said }], ...Object.fromEntries(Object.entries({ position, rotation, scale, material }).filter(([, value]) => value !== undefined)) }
  return { scene: insert(scene, [light], { after: said }), name, over: said, at: 0, isNew: true }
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

// overlook looks a light body over: { frame, body, told, found }.
function overlook(bench, doc, name, over) {
  const space = bench.space(doc)
  const frame = frameOf(space, name)
  const body = bodyIn(frame.made)
  const parts = space.parts(over).filter(({ made }) => made?.mesh.index.length).map(({ made, matrix }) => ({ key: made.key, mesh: made.mesh, matrix: product(frame.back, matrix) }))
  const dense = denseIn(parts, over)
  return { frame, body, told: body.told?.find(({ kind }) => kind === 'flow') ?? {}, found: measured(body, dense), dense: dense.index.length / 3, over }
}

const lineSay = (line) => ['path', 'ring', 'round', 'sharp'].filter((key) => line[key] !== undefined).map((key) => (key === 'path' ? `a ${line.closed ? 'closed ' : ''}path` : key === 'round' ? `${count(line.rings ?? 2, 'ring')} about a place` : key === 'ring' ? 'a ring' : `edges sharper than ${line.sharp} degrees`))[0]

function flowSay({ frame, found, told, dense, over }, { lines = [], mirror }) {
  const { faces, quads, odd, mean, most, at } = found
  const mm = (n) => `${plain(n * frame.size * 1000)} mm`
  const out = [`It has ${count(faces, 'face')}, ${count(quads + faces, 'triangle')}, for the ${dense} triangles of ${over}. ${quads === faces ? 'All of its faces have four corners.' : `${plain((quads / faces) * 100)} % of its faces have four corners: ${count(faces - quads, 'face')} ${faces - quads === 1 ? 'does' : 'do'} not.`}`]
  const kinds = [...new Set(odd.map(({ edges }) => edges))].sort((a, b) => a - b).map((edges) => ({ edges, list: odd.filter((one) => one.edges === edges) }))
  // Of what is the same on both sides one is told of.
  const axes = [mirror ?? []].flat().map((axis) => ['x', 'y', 'z'].indexOf(axis))
  const one = (list) => list.filter((it) => axes.every((k) => it.at[k] >= 0))
  if (!odd.length) out.push('Every point has four edges.')
  else out.push(`${count(odd.length, 'point')} ${odd.length === 1 ? 'has' : 'have'} not four edges${axes.length ? ', counted on both sides and told of on one' : ''}: ${kinds.map(({ edges, list }) => `${list.length} with ${edges}, at ${one(list).slice(0, PLACED).map((it) => point(frame.toScene(it.at))).join(', ')}${one(list).length > PLACED ? ' …' : ''}`).join('; ')}. A closed form needs some; they do well on flat and still places, and badly where it bends.`)
  const isOther = at && axes.some((k) => at[k] < 0)
  out.push(`${over} lies ${mm(mean)} from it in the mean and ${mm(most)} at most${at ? `, at ${point(frame.toScene(at))}` : ''}. ${isOther ? 'That is on the side that the mirror makes: where the sculpt is another there, leave mirror out. ' : ''}Where that is too much, dense has smaller faces there, or a line goes along the form that it misses.`)
  if (lines.length) out.push(`Its lines: ${lines.map((line, i) => `${i + 1}: ${lineSay(line)}, ${told.flow?.lines?.[i] ? count(told.flow.lines[i], 'edge') : 'which no edge runs along: it lies on another one, or goes over nothing'}`).join('; ')}. add puts more to them, drop takes some away by their numbers.`)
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
