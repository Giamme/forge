// rig.js: the tool that gives bodies bones to bend with: it finds a skeleton in them, or makes one that somebody says, has
// the bodies hold on to it, and sets what bones do by themselves. The pictures show what came of it: the bones through the
// body, whose each part of it is, and a pose in which a wrong weight can be seen.
import { figureIn, rootOf } from '../anim/figure.js'
import { tried } from '../anim/acts.js'
import { change, insert, near } from '../doc/edit.js'
import { readStrictly } from '../doc/fields.js'
import { find, freshName, kindOf, namesOf, walk } from '../doc/scene.js'
import { placed } from '../geo/build.js'
import { inverse, moved, rounded } from '../geo/vec.js'
import { BONE, SKIN } from '../rig/fields.js'
import { roleOf } from '../rig/kinds.js'
import { restOf, under } from '../rig/rest.js'
import { begun, bodiesOf, bound, heldBy, limitsFor, singled } from '../rig/setup.js'
import { choiceIntoBody, frameOf } from './within.js'
import { count, listed, point } from './words.js'

const FORM = { smooth: SKIN.smooth, without: SKIN.without, strength: SKIN.strength, rigid: SKIN.rigid, adjust: SKIN.adjust }
const DOES = { reach: BONE.reach, aim: BONE.aim, copy: BONE.copy, limits: BONE.limits, spring: BONE.spring, bone: BONE.bone }
const TOLD = 6

export const rigTools = ({ desk, tell, known, nothing }) => ({
  rig({ model, show, look = true, ...said }, call) {
    const { skeleton, set = {}, handles = [], limits = false, weights } = said
    return desk.on(call, async (bench) => {
      const doc = await bench.doc(model)
      const work = meantBy(doc.scene, said, known)
      if (skeleton) await grown(bench, work, said)
      else if (Object.keys(said.joints ?? {}).length) throw new Error('joints are for a new skeleton: say which skeleton as well. A bone that is there is moved with place')
      const goesOn = said.bind !== 'none' && work.root && work.own.length > 0 && (skeleton ? work.asked !== null || !said.parent : said.to !== undefined)
      if (goesOn) await held(bench, work, said)
      if (weights) await weighed(bench, work, said)
      moving(work, said, known)
      const acts = Object.keys(set).length + handles.length
      if (!skeleton && !goesOn && !weights && !acts && !limits && show === undefined) throw new Error('Say what to do: skeleton to make one, bodies and to for the bodies that go along with one that is there, weights, set, handles or limits. Or show, to look at the weights that are there.')

      const { scene, root, own, bends, fresh, head } = work
      await bench.made(scene)
      const wrong = bends.map((one) => bench.builder.of(find(scene, one).object, scene)?.error).find(Boolean)
      if (wrong) throw new Error(`Nothing was done. ${wrong}`)
      const title = skeleton ? `Skeleton for ${listed(own.length ? own : fresh, 2)}` : bends.length ? `Weights of ${listed(bends, 2)}` : `Bones of ${listed([...Object.keys(set), ...handles], 2)}`
      const about = [...(root ? [root] : []), ...bends, ...Object.keys(set), ...(skeleton ? [] : fresh)].filter((one, i, all) => all.indexOf(one) === i)
      const seen = scene !== doc.scene
      const done = seen ? await bench.change(doc, title, () => scene, { names: () => about }) : null
      if (seen && !done) return nothing

      const holds = bends.map((one) => [one, heldBy(doc.scene, bench.builder, one)]).filter(([, one]) => one)
      head.push(...holdSay(doc.scene, holds, Boolean(skeleton)))
      const main = root ?? rootOf(doc.scene, about[0] ?? skinned(doc.scene)[0] ?? '')
      if (CAN[skeleton]) head.push(`Its bones stand unturned: a turn about x below 0 brings what hangs down to the front. ${skeleton === 'humanoid' ? 'The names are those of the humanoids of Unity, Godot and VRM in words, "Left upper arm" for LeftUpperArm. ' : ''}motion has it ${CAN[skeleton]} and more.`)
      return tell(bench, doc, done ?? { names: about, fresh: [] }, { head, look, shots: look ? shotsOf(bench, doc.scene, main, { show, bends }) : null, how: fitting(doc.scene, main, bends) })
    })
  },
})

const CAN = { humanoid: 'walk, run, wave, sit', quadruped: 'walk, trot', bird: 'flap, walk' }

// meantBy reads what a call is about, as the steps after it go on with it:
//   scene   as it is by now
//   asked   the names that were said, or null; own the bodies among them, or all that a skeleton is found in
//   root    the first bone of the skeleton that it is about, and binds the one that bodies are bound to with all on it
//   bends   the bodies that have got a skin or other weights
//   fresh   the names of what is new; head what is said of it
function meantBy(scene, { skeleton, bodies, to, parent }, known) {
  const asked = bodies ? known(scene, bodies) : null
  const goes = asked ?? (skeleton && !['chain', 'custom'].includes(skeleton) ? bodiesOf(scene).filter((one) => find(scene, one).object.shape !== 'plane') : [])
  const own = goes.length ? bodiesOf(scene, goes) : []
  if (asked && !own.length) throw new Error(`${listed(asked)} ${asked.length === 1 ? 'has' : 'have'} no body: name shapes, joins or files, or a group with some in it`)
  const root = to === undefined ? null : rootOf(scene, known(scene, [to])[0])
  if (to !== undefined && !root) throw new Error(`${to} is no bone and has none: say skeleton to make some`)
  if (parent !== undefined && kindOf(find(scene, known(scene, [parent])[0]).object) !== 'bone') throw new Error(`${parent} is no bone: parent is the bone that a new chain hangs on`)
  return { scene, asked, own, root, binds: null, bends: [], fresh: [], head: [] }
}

// grown puts a new skeleton in.
async function grown(bench, work, { skeleton, joints = {}, even = true, line, bones, parent, count: many, fingers = false, name }) {
  const made = begun(work.scene, bench.builder, { kind: skeleton, bodies: work.own, places: joints, line, bones, parent, count: many, fingers, name, even })
  work.scene = made.scene
  work.fresh.push(...made.names)
  work.head.push(`A skeleton of ${count(made.names.length, 'bone')}: ${listed(made.names, 40)}${parent ? `. It hangs on ${parent}` : ''}.`)
  const odd = made.other.filter(([from, one]) => one !== `${from} bone`)
  if (made.other.length) work.head.push(`Where a name was taken already the bone has another: ${odd.length ? odd.map(([from, one]) => `${from} is ${one}`).join(', ') : `${made.other[0][0]} is ${made.other[0][1]}, and so on`}.`)
  work.head.push(...made.notes)
  work.root = parent ? rootOf(work.scene, parent) : made.root
  // Hair goes along with its own bones, and a body with a tail with all of them, as it does already.
  work.binds = made.root
  work.own = work.own.filter((one) => !parent || rootOf(work.scene, one) !== work.root)
  await bench.made(work.scene)
}

// held has bodies go along with the bones.
async function held(bench, work, { bind = 'auto' }) {
  // What is there several times goes along with a bone each time.
  const single = singled(work.scene, work.own, { own: bind === 'parts' })
  await bench.made(single.scene)
  const made = bound(single.scene, bench.builder, { bodies: single.bodies, root: work.binds ?? work.root, how: bind })
  Object.assign(work, { scene: made.scene, own: single.bodies, bends: made.bends })
  const by = new Map()
  for (const [one, bone] of made.held) by.set(bone, [...(by.get(bone) ?? []), one])
  work.head.push(...single.notes, ...made.notes)
  if (by.size) work.head.push(`Held by one bone as they are, and in it now: ${[...by].map(([bone, list]) => `${listed(list, 12)} by ${bone}`).join('; ')}.`)
}

// weighed corrects how much each bone holds.
async function weighed(bench, work, { weights, places = 'scene' }) {
  const all = [work.bends, work.own].find((list) => list.length) ?? skinned(work.scene)
  if (!all.length) throw new Error('no body here has a skin: say bodies, and to, the skeleton that they go along with')
  if (all.length > 1 && (weights.rigid || weights.adjust)) throw new Error(`a choice is about one body: say which of ${listed(all)}`)
  await bench.made(work.scene)
  for (const one of all) work.scene = corrected(work.scene, one, weights, places === 'scene' ? frameOf(bench.space({ scene: work.scene }), one) : null)
  work.bends = all
}

// moving sets what bones do by themselves.
function moving(work, { skeleton, set = {}, limits = false, handles = [] }, known) {
  const { root, fresh, head } = work
  for (const one of handles) {
    const made = reaching(work.scene, known(work.scene, [one])[0], root ?? rootOf(work.scene, one))
    work.scene = made.scene
    fresh.push(made.name)
    head.push(`${one} reaches for ${made.name}, an empty group at its place: move that, in the scene or in a clip.`)
  }
  // What a bone looks at may be one of those.
  for (const [bone, does] of Object.entries(set)) work.scene = doing(work.scene, bone, does)
  if (!limits) return
  const of = fresh.length && skeleton ? walked(work.scene).filter((one) => fresh.includes(one)) : root ? under(work.scene, [root]) : walked(work.scene)
  const list = limitsFor(work.scene, of)
  for (const [bone, one] of Object.entries(list)) work.scene = change(work.scene, bone, { limits: one })
  head.push(Object.keys(list).length ? `${count(Object.keys(list).length, 'joint')} turn only as far as a person’s.` : 'None of its joints is one that has a usual limit: say limits of a bone with set.')
}

const skinned = (scene) => {
  const out = []
  walk(scene, (object) => void (object.skin && out.push(object.name)))
  return out
}
const walked = (scene) => {
  const out = []
  walk(scene, (object) => void (kindOf(object) === 'bone' && out.push(object.name)))
  return out
}

// corrected is a scene in which the weights of a body are said otherwise. What is said of the fields there are replaces it,
// null takes it away, and corrections go on after those that are there.
function corrected(scene, name, said, frame) {
  const { object } = find(scene, name)
  if (!object.skin) throw new Error(`${name} has no skin: say to, the skeleton that it goes along with`)
  if (object.skin.from === 'file') throw new Error(`the weights of ${name} are those of its file, which stay as they are. bodies ["${name}"] with to "${object.skin.bones[0]}" gives it weights of its own, which can be corrected`)
  const taken = Object.fromEntries(Object.entries(said).map(([key, value]) => [key, frame && Array.isArray(value) ? value.map((one) => (one?.select ? { ...one, select: choiceIntoBody(one.select, frame) } : one)) : value]))
  const gone = Object.keys(taken).filter((key) => taken[key] === null)
  const read = readStrictly(FORM, Object.fromEntries(Object.entries(taken).filter(([, value]) => value !== null)))
  const skin = { ...object.skin }
  for (const key of gone) delete skin[key]
  for (const [key, value] of Object.entries(read)) {
    if (key === 'strength') skin[key] = [...(skin[key] ?? []).filter((one) => !value.some(({ bone }) => bone === one.bone)), ...value]
    else if (key === 'rigid' || key === 'adjust') skin[key] = [...(skin[key] ?? []), ...value]
    else skin[key] = value
  }
  return change(scene, name, { skin })
}

// doing is a scene in which a bone does something by itself, or does it no more.
function doing(scene, name, does) {
  const { object } = find(scene, name) ?? {}
  if (!object) throw new Error(`there is no bone called ${name}${near(name, walked(scene))}`)
  if (kindOf(object) !== 'bone') throw new Error(`${name} is no bone: set is for bones`)
  const taken = Object.fromEntries(Object.entries(does).filter(([, value]) => value !== null))
  const read = readStrictly(DOES, taken)
  for (const [key, field] of [['reach', 'to'], ['reach', 'pole'], ['aim', 'at'], ['copy', 'of']]) {
    const spot = read[key]?.[field]
    if (typeof spot === 'string' && !find(scene, spot)) throw new Error(`${name} cannot ${key === 'reach' ? 'reach for' : key === 'aim' ? 'look at' : 'follow'} ${spot}: there is no object called that${near(spot, [...namesOf(scene)])}`)
  }
  return change(scene, name, { ...read, ...Object.fromEntries(Object.entries(does).filter(([, value]) => value === null)) })
}

// reaching gives a bone an empty group that it reaches for.
function reaching(scene, bone, root) {
  const { object, path } = find(scene, bone)
  if (kindOf(object) !== 'bone') throw new Error(`${bone} is no bone`)
  const home = find(scene, root).path.at(-1)?.name ?? null
  const name = freshName(namesOf(scene), `${bone} handle`)
  const stand = restOf(scene)
  const at = stand.of(bone).slice(12, 15)
  const flat = insert(scene, [{ name, children: [] }], { into: home })
  const place = home ? moved(inverse(stand.of(home)), at) : at
  const deep = path.filter((one) => one.bone).length
  if (!deep) throw new Error(`${bone} hangs on no bone, so there is none that turns to bring it somewhere`)
  return { scene: change(change(flat, name, { position: rounded(place, 5) }), bone, { reach: { to: name, bones: Math.min(2, deep), ...(/foot$/.test(roleOf(bone) ?? '') ? { turn: 'keep' } : {}) } }), name }
}
// holdSay says how bodies hold on to their bones, and what is wrong with that.
function holdSay(scene, holds, fresh) {
  if (!holds.length) return []
  const short = ([name, { most }]) => `${name} with ${listed([...most].sort((a, b) => b[1] - a[1]).map(([bone]) => bone), 4)}`
  const out = holds.length === 1 ? [`${holds[0][0]} bends with ${count(holds[0][1].most.size, 'bone')}: ${holds[0][1].points.toLocaleString('en')} points, each held by four at most.`] : [`${holds.length} bodies bend: ${holds.slice(0, 12).map(short).join('; ')}${holds.length > 12 ? '; …' : ''}.`]
  // A bone that holds nothing of any of them, and has nothing in it, is of no use or stands in the wrong place.
  const bones = fresh ? [...new Set(holds.flatMap(([, one]) => one.bones))] : []
  const idle = bones.filter((bone) => holds.every(([, one]) => one.idle.includes(bone) || !one.bones.includes(bone)) && !find(scene, bone).object.children?.some((one) => !one.bone))
  if (idle.length) out.push(`${listed(idle, TOLD * 2)} ${idle.length === 1 ? 'holds' : 'hold'} nothing: ${idle.length === 1 ? 'it stands' : 'they stand'} outside of the body, or others are nearer.`)
  for (const [name, { far, coarse }] of holds) {
    for (const [bone, many, at] of far.slice(0, TOLD)) out.push(`${count(many, 'point')} of ${name} ${many === 1 ? 'holds' : 'hold'} on to ${bone}, which is far off, such as at ${point(at)}: give them to another with weights.adjust, or put a bone there.`)
    if (coarse.length) out.push(`The mesh of ${name} has too few points to bend at ${listed(coarse, TOLD * 2)}: make it finer before the skin, with a change such as subdivide or remesh.`)
  }
  return out
}

// fitting has the pictures show what goes along with a skeleton, and nothing else of the scene.
const fitting = (scene, root, bends) => {
  const names = [...new Set([...(root ? [root] : []), ...bends, ...skinned(scene).filter((name) => root && rootOf(scene, name) === root)])].filter((name) => find(scene, name))
  return names.length ? { fit: names } : {}
}

// shotsOf are the pictures: the bones, whose the skin is, and a pose.
function shotsOf(bench, scene, root, { show, bends }) {
  const corner = { turn: 34, lift: 14 }
  if (!root) return null
  const figure = figureIn(scene, root, placed(scene, bench.builder))
  const shots = [{ caption: 'its bones', view: corner, bones: [root] }]
  const holds = bends.length || skinned(scene).length
  if (show && show !== 'weights') {
    const { object } = find(scene, show) ?? {}
    if (!object || kindOf(object) !== 'bone') throw new Error(`show takes "weights" or the name of a bone, not ${show}`)
    const bone = object.name
    shots.push({ caption: `what ${bone} holds: red all, blue a little`, view: corner, weights: bone }, { caption: 'from behind', view: { turn: 214, lift: 14 }, weights: bone })
  } else if (holds) shots.push({ caption: 'whose each part is', view: corner, weights: 'all' })
  shots.push({ caption: 'a pose to try it', view: corner, clip: tried(figure), time: 0 })
  return shots
}

