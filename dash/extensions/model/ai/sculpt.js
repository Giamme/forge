// sculpt.js: the tool that works on a body with brushes. Strokes that come one call after the other are one change of the
// body, which grows: so they stay a list that can be read, and the last of them can be taken back. All of it is tried
// before anything is written: a stroke that misses the body, or a mesh too coarse for a brush, leaves the model as it was,
// and says what would do.
import { change } from '../doc/edit.js'
import { readStrictly } from '../doc/fields.js'
import { cleanName, find, kindOf, whatIs } from '../doc/scene.js'
import { STROKE, begin, grainAt, stroke } from '../geo/brush.js'
import { bodyIn, saidOf } from '../geo/build.js'
import { step } from '../geo/change.js'
import { RAD, add, boxOf, boxSize, distance, length, mul, sub, unit } from '../geo/vec.js'
import { START } from '../view/eye.js'
import { frameOf, intoBody } from './within.js'
import { count, plain, point } from './words.js'

const LISTED = 12 // strokes that are told of by themselves
const WANTED = 4 // edges within the radius of a brush, for it to work well
const LEAST = 1.6 // and fewer than that is no use
const MOST = 120_000 // faces that a remesh gives by itself
const MANY = 2000 // strokes of one change

const placesOf = ({ at, path }) => path ?? (at ? [at] : [])
const radiiOf = ({ radius }) => [radius].flat()

export const sculptTools = ({ desk, tell, known, nothing }) => ({
  sculpt({ model, object, strokes = [], detail, mirror, form, places = 'scene', back = 0, remesh, look = true }, call) {
    return desk.on(call, async (bench) => {
      const doc = await bench.doc(model)
      const [name] = known(doc.scene, [object])
      const { object: was } = find(doc.scene, name)
      if (!['shape', 'join', 'file'].includes(kindOf(was))) throw new Error(`${name} is ${whatIs(was)}, which has no surface of its own: name a shape, a join or a file.`)
      if (!strokes.length && !back) throw new Error('Say strokes, or back: how many of the last ones are taken back.')
      const own = form === undefined ? null : cleanName(form)
      const list = (own === null ? was.modifiers : was.forms?.[own]?.modifiers) ?? []
      const last = list.at(-1)?.kind === 'sculpt' ? list.at(-1).strokes : []
      if (back > last.length) throw new Error(last.length ? `Only ${count(last.length, 'stroke')} of ${name} can be taken back: what comes before them in its modifiers is something else.` : `The last thing done to ${own === null ? name : `the form ${own}`} is no stroke, so there is none to take back.`)
      const kept = last.slice(0, last.length - back)
      const before = last.length ? list.slice(0, -1) : list

      // What a call says for all of its strokes stands in each of them.
      const frame = frameOf(bench.space(doc), name)
      const said = strokes.map((one, n) => {
        try {
          const all = { ...(detail === undefined ? {} : { detail }), ...(mirror === undefined ? {} : { mirror }), ...one }
          return readStrictly(STROKE, places === 'scene' ? intoBody(STROKE, all, frame) : all)
        } catch (error) {
          throw new Error(`Stroke ${n + 1}: ${error.message}`, { cause: error })
        }
      })
      if (kept.length + said.length > MANY) throw new Error(`${name} has ${last.length} strokes in one change already, and ${MANY} are the most: have a remesh between them, or begin with fewer.`)

      // written is the model with other changes of the body, or of its form.
      const written = (modifiers) => change(doc.scene, name, own === null ? { modifiers } : { forms: { ...was.forms, [own]: { ...was.forms?.[own], modifiers } } })
      const madeOf = async (modifiers) => {
        const scene = written(modifiers)
        await bench.made(scene)
        const made = bench.builder.of(find(scene, name).object, scene)
        if (made.error) throw new Error(made.error)
        return made
      }

      // ---- tried on the body as it is by then

      const notes = []
      const asIs = kept.length ? [...before, { kind: 'sculpt', strokes: kept }] : before
      const made = back ? await madeOf(asIs) : bench.builder.of(was, doc.scene)
      // A form begins as the body at rest, with what is done for the form so far.
      const bodyAs = (one) => (own === null ? bodyIn(one) : saidOf(asIs).reduce((of, each) => step(of, each, { form: true }), bodyIn(one)))
      if (own !== null && (remesh || said.some((one) => one.detail))) throw new Error('A form only moves the points that the body has: give the body itself a finer mesh first, with remesh or detail and without form.')
      let state = begin(bodyAs(made))
      let modifiers = asIs
      const evenly = async (edge) => {
        modifiers = [...asIs, { kind: 'remesh', edge }]
        state = begin(bodyIn(await madeOf(modifiers)))
        notes.push(`It has an even mesh first, a remesh with edges of ${plain(edge * frame.size)} m: ${state.whole} faces.`)
      }
      if (typeof remesh === 'number') await evenly(remesh / frame.size)
      else if (remesh) {
        const worst = coarsest(state, said)
        if (worst) await evenly(offered(state, worst).edge)
      }
      const old = { faces: state.whole, box: boxOf(state.points), volume: fillOf(state) }
      const done = []
      said.forEach((one, n) => {
        const which = `troke ${n + 1}, ${one.brush}`
        // What the strokes before it have made finer counts.
        const coarse = own === null ? coarsest(state, [one]) : null
        const lengths = coarse && `edges there are ${plain(coarse.grain * frame.size)} m long, for a radius of ${plain(coarse.r * frame.size)} m`
        if (coarse?.bad) {
          const { edge, faces } = offered(state, coarse)
          throw new Error(`Nothing was done: the mesh of ${name} is too coarse for s${which}: its ${lengths}, and it needs them at about ${plain(edge * frame.size)} m. Say remesh true: that first gives it an even mesh, of about ${faces} faces. Or say detail ${plain(edge * frame.size)} with the stroke: that makes the mesh finer under the brush alone.`)
        }
        if (coarse) notes.push(`The mesh is a little coarse for s${which}: its ${lengths}. detail makes it finer under a brush.`)
        try {
          const looks = placesOf(one).slice(0, 1).map((at) => lookAt(state, at))[0]
          done.push({ ...stroke(state, one, { form: own !== null }), looks })
        } catch (error) {
          throw new Error(`Nothing was done. S${which}: ${missed(error, frame, places) ?? error.message}`, { cause: error })
        }
      })

      // ---- written

      const next = said.length ? grown(modifiers, said) : modifiers
      const work = await bench.change(doc, `Sculpt ${name}${own === null ? '' : `, the form ${own}`}`, () => written(next), { names: () => [name] })
      if (!work) return nothing
      const all = next.at(-1)?.kind === 'sculpt' ? next.at(-1).strokes.length : 0
      const toScene = (p) => point(frame.toScene(p))
      const head = [
        ...notes,
        ...(back ? [`${back === 1 ? 'The last stroke is' : `The last ${back} strokes are`} taken back.`] : []),
        ...done.slice(0, LISTED).map(({ moved, stroke: { brush, path } }, n) => {
          if (moved.far * frame.size < 1e-7) return `${n + 1}. ${brush}: it moved nothing, as what it does is there already.`
          return `${n + 1}. ${brush}${path ? ` along ${path.length} places` : ''} moved the surface by ${plain(moved.far * frame.size)} m at most, from ${toScene(moved.from)} to ${toScene(moved.to)}`
        }),
        ...(done.length > LISTED ? [`… and ${done.length - LISTED} more`] : []),
      ]
      if (own === null) head.push(`${name} has ${count(all, 'stroke')} in its last change, ${state.whole} faces (${old.faces} before), edges of ${plain(state.edge * frame.size)} m in the mean${changeSay(old, state)}`)
      else {
        const { value = 0 } = was.forms?.[own] ?? {}
        head.push(`The form ${own} has ${count(all, 'stroke')}. ${value ? `At rest there is ${plain(value)} of it.` : `At rest there is none of it, so the picture shows it not: give it a value under forms, or move "form ${own}" in a clip.`}`)
      }
      return tell(bench, doc, work, { head, look, shots: look ? shotsOf(done, frame, bench.space(doc).around([name])) : null })
    })
  },
})

// grown has strokes go on the last change where that has some, and be one of their own where it has not.
function grown(modifiers, strokes) {
  const last = modifiers.at(-1)
  if (last?.kind === 'sculpt') return [...modifiers.slice(0, -1), { ...last, strokes: [...last.strokes, ...strokes] }]
  return [...modifiers, { kind: 'sculpt', strokes }]
}

// coarsest is the stroke for which the mesh is the coarsest: { r, grain, bad }, or null where it does for all of them. One
// that makes its mesh itself asks for nothing.
function coarsest(state, strokes) {
  let worst = null
  for (const one of strokes) {
    if (one.detail || ((one.brush === 'snake' || one.brush === 'pattern') && one.detail !== 0)) continue
    const r = Math.min(...radiiOf(one).filter((radius) => radius > 0))
    for (const at of placesOf(one)) {
      const grain = grainAt(state, at)
      const few = r / grain
      if (few < WANTED * 0.7 && (!worst || few < worst.few)) worst = { r, grain, few, bad: few < LEAST }
    }
  }
  return worst
}

// offered is a mesh that would do: { edge, faces }.
function offered(state, { r }) {
  const edge = Math.max(r / WANTED, Math.sqrt(state.area / MOST))
  const faces = state.area / (edge * edge)
  return { edge, faces: Math.round(faces / 10 ** Math.floor(Math.log10(faces) - 1)) * 10 ** Math.floor(Math.log10(faces) - 1) }
}

// missed says in the scene what an error of brush.js says in the body's own place.
function missed({ least }, frame, places) {
  if (!least) return null
  const at = (p) => (places === 'scene' ? point(frame.toScene(p)) : point(p))
  const size = places === 'scene' ? frame.size : 1
  return `it touches nothing: ${at(least.place)} is ${plain(least.far * size)} m from the surface, which is nearest at ${at(least.near)}, and its radius is ${plain(least.r * size)} m.`
}

const lookAt = (state, at) => {
  const { corners, parts } = state.nearest(at)
  return unit([0, 1, 2].map((k) => corners.reduce((sum, i, n) => sum + state.normals[i * 3 + k] * parts[n], 0)))
}

// fillOf is what a surface holds.
function fillOf({ points, corners, first, sides, faces }) {
  let sum = 0
  for (let f = 0; f < faces; f++) {
    const a = corners[first[f]] * 3
    for (let c = first[f] + 1; c < first[f] + sides[f] - 1; c++) {
      const [b, d] = [corners[c] * 3, corners[c + 1] * 3]
      sum += points[a] * (points[b + 1] * points[d + 2] - points[b + 2] * points[d + 1]) + points[a + 1] * (points[b + 2] * points[d] - points[b] * points[d + 2]) + points[a + 2] * (points[b] * points[d + 1] - points[b + 1] * points[d])
    }
  }
  return sum / 6
}

const percent = (part) => `${plain(Math.round(Math.abs(part) * 1000) / 10)} %`

function changeSay(old, state) {
  const [now, was] = [boxSize(boxOf(state.points.subarray(0, state.count * 3))), boxSize(old.box)]
  const more = ['wide', 'high', 'deep'].flatMap((word, k) => (was[k] > 0 && Math.abs(now[k] / was[k] - 1) > 0.005 ? [`${percent(now[k] / was[k] - 1)} ${now[k] > was[k] ? 'more' : 'less'} ${word}`] : []))
  const volume = Math.abs(old.volume) > 1e-12 ? fillOf(state) / old.volume - 1 : 0
  if (Math.abs(volume) > 0.0005) more.push(`it holds ${percent(volume)} ${volume > 0 ? 'more' : 'less'}`)
  return more.length ? `; ${more.join(', ')}.` : '.'
}

// shotsOf are two pictures: all of the body, and nearer where the strokes were, both from the side that they face.
function shotsOf(done, frame, box) {
  const at = done.flatMap(({ moved }) => (moved.to ? [frame.toScene(moved.to)] : []))
  if (!at.length) return null
  const middle = mul(at.reduce(add), 1 / at.length)
  const way = unit(done.reduce((sum, { looks }) => add(sum, unit(frame.wayToScene(looks))), [0, 0, 0]), [0, 0, 1])
  const turn = Math.atan2(way[0], way[2]) / RAD
  const lift = Math.asin(Math.min(1, Math.max(-1, way[1]))) / RAD
  // Not straight on, where a form shows least.
  const side = { turn: Math.abs(turn) < 60 ? turn + (turn > 5 ? -28 : 28) : turn - Math.sign(turn) * 28, lift: Math.min(70, Math.max(-60, lift * 0.8 + 12)) }
  const wide = Math.max(...done.map(({ moved }, n) => (moved.to ? distance(at[Math.min(n, at.length - 1)], middle) : 0))) + 1.6 * Math.max(...done.map(({ stroke: one }) => Math.max(...radiiOf(one)))) * frame.size
  const whole = { target: mul(add(box.min, box.max), 0.5), fov: START.fov, ...side, far: (length(sub(box.max, box.min)) / 2 / Math.tan((START.fov * RAD) / 2)) * 1.12 }
  const near = { ...whole, target: middle, far: (wide / Math.tan((START.fov * RAD) / 2)) * 1.1, turn, lift: Math.min(80, lift * 0.9 + 8) }
  return near.far > whole.far * 0.8 ? [{ caption: 'all of it', view: whole }, { caption: 'straight on', view: { ...whole, turn, lift: lift * 0.9 } }] : [{ caption: 'all of it', view: whole }, { caption: 'nearer, where the strokes were', view: near }]
}
