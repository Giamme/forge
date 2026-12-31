// move.js: the tools that have a model move: ready movements of things, skeletons and faces, and keys, for one object or for
// many bones at a time.
import { ACTS } from '../anim/acts.js'
import { figureIn, rootOf } from '../anim/figure.js'
import { MOTIONS, amountFor, motionFor } from '../anim/motions.js'
import { copied, delayed, mirrored, posed, repeated, reversed } from '../anim/poses.js'
import { FACES, faced, performed } from '../anim/ready.js'
import * as edit from '../doc/edit.js'
import { find, formOf, walk } from '../doc/scene.js'
import { placed } from '../geo/build.js'
import { boxSize } from '../geo/vec.js'
import { clipSay, count, listed, plain, point } from './words.js'

const FEW = 6 // joints that are told of
const replayed = ({ play: _, ...clip }, play) => (play === 'loop' ? clip : { ...clip, play })
const clipOf = (scene, said) => Object.keys(scene.clips).find((one) => one.toLowerCase() === said.trim().toLowerCase()) ?? null

export function moveTools({ desk, blind, tell, known, nothing, moving, called }) {
  // moved answers what was done to a clip, with pictures of some of its moments.
  async function moved(bench, doc, done, clip, look, says = []) {
    const { scene } = doc
    const pivots = done.names.filter((name) => scene.clips[clip].tracks[name]?.rotation && !find(scene, name).object.bone).map((name) => `${name} turns about ${point(bench.space(doc).pivot(name))}`)
    return tell(bench, doc, done, { head: [`Clip ${clipSay(clip, scene.clips[clip])}`, ...says, ...pivots.slice(0, FEW)], look, shots: look && !blind(bench) ? moving(bench, scene, clip) : null })
  }

  return {
    animate({ model, clip, like, tracks = {}, poses = [], copy = [], mirror = false, delay = [], reverse = false, length, play, stretch = false, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        let own = null
        const names = known(doc.scene, Object.keys(tracks))
        const turns = known(doc.scene, poses.flatMap((pose) => Object.keys(pose?.[1] ?? {})))
        const done = await bench.change(doc, `Movement ${clip}`, (scene) => {
          let next = scene
          own = clipOf(scene, clip)
          if (like !== undefined && own) throw new edit.Cannot(`there is a clip ${own} already: like is for a new one, which begins as another is`)
          const from = like === undefined ? { play, tracks: {} } : { ...edit.clipNamed(scene, clipOf(scene, like) ?? like), ...(play ? { play } : {}) }
          if (!own) {
            ;({ scene: next, name: own } = edit.addClip(scene, clip, { ...from, ...(like === undefined ? { length } : {}) }))
            if (like !== undefined && length !== undefined) next = edit.setLength(next, own, length, stretch)
          } else if (length !== undefined) next = edit.setLength(next, own, length, stretch)
          if (play !== undefined) next = edit.withClip(next, own, replayed(next.clips[own], play))
          Object.entries(tracks).forEach(([, fields], i) => {
            if (fields === null) for (const field of Object.keys(next.clips[own].tracks[names[i]] ?? {})) next = edit.track(next, own, names[i], field, null)
            else for (const [field, keys] of Object.entries(fields)) next = edit.track(next, own, names[i], field, keys)
          })
          const moments = []
          if (poses.length) next = posed(next, own, poses, moments)
          if (copy.length) next = copied(next, own, copy, moments)
          if (mirror) next = mirrored(next, own)
          if (delay.length) next = delayed(next, own, delay)
          if (reverse) next = reversed(next, own)
          for (const [name, fields] of Object.entries(next.clips[own].tracks)) doable(next, name, fields)
          return next
        }, { names: () => [...new Set([...names, ...turns])], clip: clip.trim() }) // prettier-ignore
        if (!done) return nothing
        const { [own]: made } = doc.scene.clips
        const single = Object.entries(made.tracks).filter(([name, fields]) => turns.includes(name) && poses.length === 1 && Object.values(fields).every((keys) => keys.length === 1))
        const says = single.length ? [`${count(single.length, 'object')} ${single.length === 1 ? 'has' : 'have'} one key only, so ${single.length === 1 ? 'it stands' : 'they stand'} so all through the clip: give another pose at another time.`] : []
        return moved(bench, doc, done, own, look, says)
      })
    },

    motion({ model, objects, kind, clip, length, amount, axis, count: times, from = 0, lasts, look = true, ...how }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const names = known(doc.scene, objects)
        const wanted = (clip ?? kind).trim()
        const roots = [...new Set(names.map((name) => rootOf(doc.scene, name)))]
        const acts = ACTS[kind] && (!MOTIONS[kind] || (roots[0] && figureIn(doc.scene, roots[0], []).has('head')))
        const given = Object.entries({ axis, ...how }).filter(([, value]) => value !== undefined && value !== false).map(([key]) => key)
        const wrong = given.filter((key) => (key === 'axis' ? acts || FACES[kind] : !acts))
        if (wrong.length) throw new Error(`${kind} takes no ${wrong.join(' and no ')}${acts ? ': that is for what turns or goes about its own pivot' : ': that is for what skeletons do'}`)
        if (!acts && !FACES[kind]) return things(bench, doc, { names, kind, wanted, length, amount, axis, times, from, lasts, look })
        const lost = acts ? names.filter((_, i) => !roots[i] && rootOf(doc.scene, names[i]) === null) : []
        if (lost.length) throw new Error(`${listed(lost)} ${lost.length === 1 ? 'has' : 'have'} no skeleton, and only one of those can ${kind}. ${skeletonsSay(doc.scene, lost)}`)

        const work = { own: null, says: [], touched: new Set() }
        const parts = placed(doc.scene, bench.builder)
        const { label } = ACTS[kind] ?? FACES[kind]
        const done = await bench.change(doc, `${label}: ${called(names)}`, (scene) => {
          work.own = clipOf(scene, wanted)
          return (acts ? roots : names).reduce((next, one) => {
            const figure = figureIn(next, one, parts)
            const more = { ...how, amount, count: times, from, lasts }
            const make = (fits) => (acts ? performed(figure, kind, { ...more, ...fits }) : faced(next, one, kind, { ...more, ...fits }, figure))
            return played(next, work, { make, figure, kind, acts, wanted, length, bones: how.bones, travel: how.travel, from, lasts })
          }, scene)
        }, { names: () => (acts ? roots : names), clip: wanted }) // prettier-ignore
        return done ? moved(bench, doc, done, work.own, look, [...new Set(work.says)]) : nothing
      })
    },
  }

  // things has objects do something about their own pivots.
  async function things(bench, doc, { names, kind, wanted, length, amount, axis, times, from, lasts, look }) {
    const space = bench.space(doc)
    const { label, play } = MOTIONS[kind]
    let own = null
    const done = await bench.change(doc, `${label}: ${called(names)}`, (scene) => {
      let next = scene
      own = clipOf(scene, wanted)
      if (!own) ({ scene: next, name: own } = edit.addClip(scene, wanted, { length: length ?? Math.max(2, from + (lasts ?? 0)), play, tracks: {} }))
      else if (length !== undefined) next = edit.setLength(next, own, length)
      const whole = next.clips[own].length
      for (const name of names) {
        const long = lasts ?? whole - from
        if (!(long > 0)) throw new edit.Cannot(`the clip ${own} ends at ${plain(whole)} s: say from before that, or a length`)
        const far = amount ?? amountFor(kind, boxSize(space.around([name])))
        const made = motionFor(kind, find(next, name).object, { length: long, axis, amount: far, count: times })
        for (const [field, keys] of Object.entries(made)) next = edit.track(next, own, name, field, keys.map(([time, ...rest]) => [time + from, ...rest]))
      }
      return next
    }, { names: () => names, clip: wanted }) // prettier-ignore
    return done ? moved(bench, doc, done, own, look) : nothing
  }
}

// skeletonsSay says which skeletons there are to name in the place of what has none, or how to make one.
function skeletonsSay(scene, lost) {
  const there = new Map() // the innermost bone of each -> the bodies that go along with it
  walk(scene, (object) => {
    const root = object.bone || object.skin ? rootOf(scene, object.name) : null
    if (root) there.set(root, [...(there.get(root) ?? []), ...(object.skin ? [object.name] : [])])
  })
  const make = `rig { "skeleton": "humanoid", "bodies": [${JSON.stringify(lost[0])}] }, or quadruped, bird, snake`
  if (!there.size) return `Make one: ${make}`
  return `There ${there.size === 1 ? 'is the skeleton' : 'are the skeletons'} ${[...there].map(([root, bodies]) => `${root}${bodies.length ? `, which ${listed(bodies, 4)} ${bodies.length === 1 ? 'goes' : 'go'} along with` : ''}`).join('; ')}: name that, or a body of it. Or make another: ${make}`
}

// played puts what a skeleton or a face does into a clip, a new one or one that is there, and gives the scene with it. work
// goes on from one of them to the next: { own, says, touched }, own being the clip's name, touched what has got keys by now.
function played(scene, work, { make, figure, kind, acts, wanted, length, bones, travel, from, lasts }) {
  let next = scene
  const { says, touched } = work
  const first = !touched.size
  const isOf = (name) => Boolean(figure?.names.includes(name))
  // Asked for again under its own name, it is made anew, as long as it is by itself.
  const alone = work.own && Object.keys(next.clips[work.own].tracks).every(isOf)
  if (acts && first && alone && work.own.toLowerCase() === kind && bones === undefined && !from && lasts === undefined) {
    next = edit.removeClip(next, work.own)
    says.push(`${work.own} was there: it is made anew.`)
    work.own = null
  } else if (work.own && length !== undefined && first) next = edit.setLength(next, work.own, length)
  let made
  if (work.own) {
    const { length: whole, play = 'loop', tracks } = next.clips[work.own]
    const busy = Object.keys(tracks).some(isOf)
    // What is done once beside a short loop takes as long as it does: the loop goes round more often.
    const once = acts && busy && play === 'loop' && length === undefined && lasts === undefined && first ? make({}) : null
    const rounds = once?.play === 'once' && !travel && once.length > whole * 1.2 ? Math.ceil((once.length * 0.999) / whole) : 1
    if (rounds > 1) {
      next = repeated(next, work.own, rounds)
      says.push(`${work.own} goes round ${rounds} times in it now, so that there is time to ${kind}.`)
    }
    made = make({ whole: next.clips[work.own].length, busy })
    const gone = made.names.filter((name) => tracks[name] && !touched.has(name))
    if (gone.length) says.push(`It replaces the keys that ${gone.length > FEW ? `${gone.length} bones` : listed(gone)} had there: bones keeps it to some.`)
  } else {
    made = make({ length })
    ;({ scene: next, name: work.own } = edit.addClip(next, wanted, { length: made.length, play: made.play, tracks: {} }))
  }
  for (const [name, fields] of Object.entries(made.tracks)) for (const [field, keys] of Object.entries(fields)) next = edit.track(next, work.own, name, field, keys)
  for (const name of made.names) touched.add(name)
  says.push(...made.says)
  return next
}

// doable says when a clip moves something that an object does not have.
function doable(scene, name, fields) {
  const { object } = find(scene, name)
  for (const field of Object.keys(fields)) {
    const form = formOf(field)
    if (form && !object.forms?.[form]) throw new edit.Cannot(`${name} has no form ${form}${object.forms ? `: it has ${Object.keys(object.forms).join(', ')}` : ': give it one with change { forms }'}`)
    if ((field === 'reach' || field === 'aim') && !object[field]) throw new edit.Cannot(`${name} ${field === 'reach' ? 'reaches for nothing' : 'looks at nothing'} yet: give it that with rig { set }`)
  }
}
