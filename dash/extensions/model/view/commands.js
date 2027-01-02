// commands.js: what a person can do to the open model, by a key, the menu under the right button, the palette or a
// control: each command once, with its words, its key and when it is there.
import { chord } from '../~kit/controls.js'
import { listed } from '../ai/words.js'
import { MOTIONS, amountFor, motionFor } from '../anim/motions.js'
import { lastKey, placeIn } from '../anim/clip.js'
import { addClip, change, duplicate, group, insert, outermost, ownLooks, repivot, separate, setKey, setLength, track, unite, withClip } from '../doc/edit.js'
import { needsOf } from '../doc/pair.js'
import { saidIn } from '../doc/refs.js'
import { find, freshName, kindOf, walk } from '../doc/scene.js'
import { add, boxSize, inverse, moved, mul, rounded, sub } from '../geo/vec.js'
import { splits, unpack } from '../in/apart.js'
import { FLOW_COMMANDS } from './flow-start.js'
import { PAIR_COMMANDS, removed, ungroupedHere } from './pairing.js'
import { openStanding } from './standing.js'
import { GOES, pressIn } from './way-commands.js'
import { MODES } from './world.js'

// ---- to the objects

const does = (title, work) => (studio) => studio.edit(`${title} ${studio.called(studio.tops)}`, (scene) => work(scene, studio.tops, studio))

export function removePicked(studio) {
  const names = studio.tops
  // What is picked from then on is what holds them, so that the hand stays where it was.
  const up = find(studio.scene, names[0])?.path.at(-1)
  return removed(studio, names, `Delete ${studio.called(names)}`, { pick: up ? [up.name] : [] })
}

// aside is how far a copy lies from what it is of, so that it can be seen.
export function duplicatePicked(studio) {
  const { stage } = studio
  const { scene, names } = duplicate(studio.doc.scene, studio.tops)
  const step = stage.step * 10
  const next = names.reduce((out, name) => {
    const at = find(out, name).object.position ?? [0, 0, 0]
    return change(out, name, { position: rounded(add(at, [step, 0, 0]), 5) })
  }, scene)
  studio.commit(next, `Copy ${studio.called(studio.tops)}`, { pick: names })
}

export function groupPicked(studio, fields = {}, title = 'Group') {
  const { stage, tops } = studio
  const { min, max } = stage.world.boxOf(tops)
  // A group turns about the middle of its foot, until somebody says another place.
  const pivot = min[0] <= max[0] ? [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2] : null
  const { scene, name } = group(studio.doc.scene, tops, { pivot, ...fields })
  studio.commit(scene, `${title} ${studio.called(tops)}`, { pick: [name] })
  return name
}

export const ungroupPicked = (studio) => ungroupedHere(studio, studio.objects.filter(({ children }) => children?.length).map(({ name }) => name), `Ungroup ${studio.called()}`)

const NAMED = { union: 'Joined', subtract: 'Cut', intersect: 'Shared', hull: 'Wrapped' }

// joinPicked makes one body of what is picked: a group joins what is in it, several objects get a group. The first of
// them is what the others are cut from. Joined on to one another they keep their own materials, where they have several.
export function joinPicked(studio, join) {
  const { tops, objects } = studio
  const word = { union: 'Join', subtract: 'Cut', intersect: 'Keep what is shared by', hull: 'Wrap' }[join]
  if (tops.length === 1 && objects[0].children) return studio.edit(join ? `${word} ${tops[0]}` : `Take ${tops[0]} apart`, (scene) => unite(scene, tops[0], { join }))
  if (!join) return undefined
  const all = tops.map((name) => find(studio.scene, name).object)
  const material = join === 'union' && ownLooks(all).length > 1 ? null : all[0].material
  return groupPicked(studio, { join, name: NAMED[join], ...(material ? { material } : {}) }, word)
}

export function toggleFlag(studio, field, names = studio.picked) {
  const list = names.map((name) => find(studio.scene, name)?.object).filter(Boolean)
  const on = !list.every((one) => one[field])
  const word = { hidden: ['Hide', 'Show'], locked: ['Lock', 'Unlock'] }[field][on ? 0 : 1]
  return studio.edit(`${word} ${studio.called(names)}`, (scene) => names.reduce((out, name) => change(out, name, { [field]: on || null }), scene))
}

// shifted moves objects by a way in the scene, whatever group they lie in.
export function shifted(studio, scene, names, by) {
  const { world } = studio.stage
  return names.reduce((out, name) => {
    const back = inverse(world.groupOf(name))
    if (!back) return out
    const own = sub(moved(back, typeof by === 'function' ? by(name) : by), moved(back, [0, 0, 0]))
    return studio.placed(out, name, { position: rounded(add(studio.at(name, 'position'), own), 5) })
  }, scene)
}

// onGround has each of them stand on the ground.
export const onGround = does('Put on the ground:', (scene, names, studio) => shifted(studio, scene, names, (name) => [0, -lowest(studio, name), 0]))
const lowest = (studio, name) => {
  const { min } = studio.stage.world.boxOf([name])
  return Number.isFinite(min[1]) ? min[1] : 0
}

// lined moves the picked ones so that they are on one line along an axis: by their low sides, middles or high sides.
export function lined(studio, axis, side) {
  const { world } = studio.stage
  const boxes = new Map(studio.tops.map((name) => [name, world.boxOf([name])]))
  const at = ({ min, max }) => (side < 0 ? min[axis] : side > 0 ? max[axis] : (min[axis] + max[axis]) / 2)
  const all = [...boxes.values()].reduce((sum, box) => ({ min: sum.min.map((n, i) => Math.min(n, box.min[i])), max: sum.max.map((n, i) => Math.max(n, box.max[i])) }))
  // One alone is lined up with the middle of the scene.
  const to = boxes.size > 1 ? at(all) : 0
  return studio.edit(`Line up ${studio.called(studio.tops)}`, (scene) => shifted(studio, scene, studio.tops, (name) => [0, 1, 2].map((i) => (i === axis ? to - at(boxes.get(name)) : 0))))
}

// spread leaves the same room between each of them along an axis.
export function spread(studio, axis) {
  const { world } = studio.stage
  const boxes = studio.tops.map((name) => ({ name, box: world.boxOf([name]) })).sort((a, b) => a.box.min[axis] + a.box.max[axis] - b.box.min[axis] - b.box.max[axis])
  const long = ({ box }) => box.max[axis] - box.min[axis]
  const room = (boxes.at(-1).box.max[axis] - boxes[0].box.min[axis] - boxes.reduce((sum, one) => sum + long(one), 0)) / (boxes.length - 1)
  let next = boxes[0].box.min[axis]
  const by = new Map()
  for (const one of boxes) {
    by.set(one.name, next - one.box.min[axis])
    next += long(one) + room
  }
  return studio.edit(`Space ${studio.called(studio.tops)} evenly`, (scene) => shifted(studio, scene, studio.tops, (name) => [0, 1, 2].map((i) => (i === axis ? by.get(name) : 0))))
}

// pivotTo moves the middle that a group turns about to the middle of what is in it, or to its foot.
export const pivotTo = (foot) => (studio) => {
  const [{ name }] = studio.objects
  const { min, max } = studio.stage.world.boxOf([name])
  studio.edit(`Middle of ${name}`, (scene) => repivot(scene, name, [(min[0] + max[0]) / 2, foot ? min[1] : (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]))
}

// canUnpack says whether an object stands for a 3D file with something in it to take apart.
export function canUnpack({ shelf }, { shape, file, part, alone }) {
  const open = shape === 'file' && !alone && shelf.known(file)
  return !!open && (!part || !!open.parts?.some((one) => one.name === part)) && splits(open, part ?? null)
}

// unpackPicked makes a group of a 3D file that is picked, with its parts in it.
export async function unpackPicked(studio) {
  const { doc, picked: [name] } = studio // prettier-ignore
  const before = doc.scene
  const { scene, clips, looks, files, left } = await unpack(studio.shelf, before, name, doc.folder)
  // Somebody may have gone on meanwhile: then it is for them to ask again.
  if (doc !== studio.doc || doc.scene !== before) return
  // The list shows what came of it, down to where it parts.
  for (let { object: one } = find(scene, name); one?.children; one = one.children.length === 1 ? one.children[0] : null) studio.open_.add(one.name)
  studio.commit(scene, `Take ${name} apart`, { pick: [name], files })
  const brought = [clips.length ? `the movement${clips.length === 1 ? '' : 's'} ${listed(clips)}` : '', looks.length ? (looks.length === 1 ? `the material ${looks[0]}` : `${looks.length} materials`) : ''].filter(Boolean)
  const more = [brought.length ? `It brought ${brought.join(' and ')}.` : '', left.length ? `Left out: ${listed(left)}.` : ''].filter(Boolean)
  studio.say(`${name} is a group of its parts now`, more.join(' ') || undefined)
}

export function apart(studio) {
  const made = separate(studio.doc.scene, studio.picked[0])
  studio.commit(made.scene, `Make the copies of ${studio.picked[0]} objects`, { pick: [made.name] })
}

export function nudge(studio, by) {
  studio.edit(`Move ${studio.called(studio.tops)}`, (scene) => shifted(studio, scene, studio.tops, by), { join: `nudge ${studio.picked}` })
}

// ---- what is picked

const siblings = (studio) => {
  const path = studio.picked.length ? find(studio.scene, studio.picked[0]).path : []
  return path.length ? path.at(-1).children : (studio.scene?.objects ?? [])
}
const pickAll = (studio) => studio.pick(siblings(studio).map((one) => one.name))
const up = (studio) => {
  if (studio.keys.length) return void ((studio.keys = []), studio.draw())
  const { path } = find(studio.scene, studio.picked[0])
  return studio.pick(path.length ? [path.at(-1).name] : [])
}
// into goes to the first thing of the group that is picked, or of the model.
const into = (studio) => {
  const [first] = studio.objects.length ? (studio.objects[0].children ?? []) : studio.scene.objects
  if (first) studio.pick([first.name])
}
const next = (by) => (studio) => {
  const all = siblings(studio)
  if (!all.length) return
  const at = all.findIndex((one) => one.name === studio.picked.at(-1))
  studio.pick([all[at < 0 ? (by > 0 ? 0 : all.length - 1) : (at + by + all.length) % all.length].name])
}
const alike = (studio) => {
  const [{ material }] = studio.objects
  const names = []
  walk(studio.scene, (one) => void ((one.material ?? null) === (material ?? null) && kindOf(one) !== 'light' && kindOf(one) !== 'camera' && names.push(one.name)))
  studio.pick(names)
}

// ---- movement

// clipFor is the clip that a movement goes into: the open one, the first, or a new one.
const clipFor = (studio, scene, name, length = 2) => {
  const known = studio.clip ?? Object.keys(scene.clips)[0]
  return known ? { scene, name: known } : addClip(scene, name, { length, play: 'loop', tracks: {} })
}

// moveBy gives what is picked one of the ready movements.
export function moveBy(studio, kind) {
  const names = studio.tops
  if (!names.length) throw new Error('Pick what moves first')
  let { scene, name: clip } = clipFor(studio, studio.doc.scene, MOTIONS[kind].label)
  for (const name of names) {
    const amount = amountFor(kind, boxSize(studio.stage.world.boxOf([name])))
    const tracks = motionFor(kind, find(scene, name).object, { length: scene.clips[clip].length, amount })
    for (const [field, keys] of Object.entries(tracks)) scene = track(scene, clip, name, field, keys)
  }
  studio.commit(scene, `${MOTIONS[kind].label}: ${studio.called(names)}`)
  if (studio.clip !== clip) studio.showClip(clip)
  studio.seek(0)
  studio.play(true)
}

export function newClip(studio, name = 'Movement') {
  const made = addClip(studio.doc.scene, name, { length: 2, play: 'loop', tracks: {} })
  studio.commit(made.scene, `New movement: ${made.name}`)
  studio.showClip(made.name)
}

// keyPicked sets keys for where what is picked stands now, at the time that shows: for the fields that move already, or
// for its place and its turn.
export function keyPicked(studio) {
  if (!studio.clip) newClip(studio)
  const { clip, tops } = studio
  let { scene } = studio.doc
  const time = placeIn(scene.clips[clip], studio.time)
  for (const name of tops) {
    const own = Object.keys(scene.clips[clip].tracks[name] ?? {})
    for (const field of own.length ? own : ['position', 'rotation']) scene = setKey(scene, clip, name, field, time, studio.at(name, field))
  }
  studio.commit(scene, `Set a key: ${studio.called(tops)}`)
}

// keyTimes are all times of the open clip at which there is a key, of what is picked if something is.
export function keyTimes(studio) {
  const clip = studio.scene?.clips[studio.clip]
  if (!clip) return []
  const names = studio.picked.filter((name) => clip.tracks[name])
  const of = names.length ? names.map((name) => clip.tracks[name]) : Object.values(clip.tracks)
  return [...new Set(of.flatMap((tracks) => Object.values(tracks).flat().map(([time]) => time)))].sort((a, b) => a - b)
}
const toKey = (by) => (studio) => {
  const { time } = studio
  const times = keyTimes(studio)
  const to = by > 0 ? times.find((one) => one > time + 1e-3) : times.findLast((one) => one < time - 1e-3)
  studio.seek(to ?? (by > 0 ? studio.scene.clips[studio.clip].length : 0))
}

// removeKeys takes away the keys that are picked in the timeline.
export function removeKeys(studio) {
  const { clip, keys } = studio
  let { scene } = studio.doc
  for (const { name, field } of keys) {
    const gone = keys.filter((one) => one.name === name && one.field === field).map((one) => one.time)
    const list = scene.clips[clip].tracks[name]?.[field]
    if (list) scene = track(scene, clip, name, field, list.filter(([time]) => !gone.some((one) => Math.abs(one - time) < 5e-4)))
  }
  studio.keys = []
  studio.commit(scene, keys.length === 1 ? 'Delete a key' : `Delete ${keys.length} keys`)
}

export function fitLength(studio) {
  const { clip, doc } = studio
  const last = lastKey(doc.scene.clips[clip])
  if (last > 0) studio.commit(setLength(doc.scene, clip, last), `Length of ${clip}`)
}

export function copyClip(studio) {
  const { doc, clip } = studio
  const name = freshName(new Set(Object.keys(doc.scene.clips)), clip)
  studio.commit(withClip(doc.scene, name, doc.scene.clips[clip]), `Copy ${clip}`)
  studio.showClip(name)
}

// ---- the clipboard

const MARK = 'forge_model_part'

// copied is what is picked as a text: the objects with the materials they need and the way they move. of is the model that they are from,
// and needs are the sculpts that light bodies among them have their form or their looks from: another model needs these too (paste in
// files.js).
export function copied(studio, names = studio.tops) {
  const { scene } = studio
  const objects = names.map((name) => find(scene, name).object)
  const needs = outermost(scene, Object.values(needsOf(scene, names, { looks: true })).flat()).map((name) => find(scene, name).object)
  const looks = new Set()
  const inside = new Set()
  walk({ objects }, (one) => void inside.add(one.name))
  walk({ objects: [...objects, ...needs] }, (one) => saidIn(one, 'material').forEach((name) => looks.add(name)))
  const materials = Object.fromEntries([...looks].filter((name) => scene.materials[name]).map((name) => [name, scene.materials[name]]))
  const clips = Object.fromEntries(Object.entries(scene.clips).map(([name, { length, tracks }]) => [name, { length, tracks: Object.fromEntries(Object.entries(tracks).filter(([one]) => inside.has(one))) }]).filter(([, { tracks }]) => Object.keys(tracks).length))
  return JSON.stringify({ [MARK]: 1, objects, materials, ...(Object.keys(clips).length ? { clips } : {}), ...(needs.length ? { of: studio.doc.folder, needs } : {}) }, null, 2)
}
export const isPart = (text) => text.trimStart().startsWith('{') && text.includes(MARK)

// ---- the list

const on = {
  doc: (s) => !!s.doc,
  any: (s) => s.objects.length > 0,
  one: (s) => s.objects.length === 1,
  many: (s) => s.tops.length > 1,
  groups: (s) => s.objects.some((one) => one.children?.length),
  bodies: (s) => s.tops.length > 1 || (s.objects.length === 1 && s.objects[0].children?.length > 1),
  clip: (s) => !!s.clip,
}
const writes = (when) => (s) => !s.readOnly && !!s.doc && when(s)
const toggle = (name) => (s) => {
  s[name] = !s[name]
  s.stage.update()
  s.draw()
}
const cycle = (s) => {
  const all = Object.keys(MODES).filter((mode) => !MODES[mode].apart)
  s.mode = all[(all.indexOf(s.mode) + 1) % all.length]
  s.stage.update()
  s.draw()
}
const look = (name) => (s) => s.stage.view(name)

export const COMMANDS = [
  // Where they cannot be, Tab goes on through the page.
  ...GOES,
  { id: 'copy', title: 'Copy', icon: 'copy', keys: 'Ctrl C', native: true, when: on.any, run: (s) => s.bridge.ui.copy({ text: copied(s) }) },
  { id: 'cut', title: 'Cut', icon: 'scissors', keys: 'Ctrl X', native: true, when: writes(on.any), run: async (s) => (await s.bridge.ui.copy({ text: copied(s) }), removePicked(s)) },
  { id: 'duplicate', title: 'Duplicate', icon: 'copy-plus', keys: 'Ctrl D', when: writes(on.any), run: duplicatePicked },
  { id: 'delete', title: 'Delete', icon: 'trash', keys: 'Delete', also: 'Backspace', danger: true, when: writes((s) => s.keys.length > 0 || on.any(s)), run: (s) => (s.keys.length ? removeKeys(s) : removePicked(s)) },
  { id: 'all', title: 'Pick all beside it', keys: 'Ctrl A', when: on.doc, run: pickAll },
  { id: 'none', title: 'Pick what holds it, then nothing', keys: 'Escape', also: 'Shift Enter', when: (s) => on.any(s) || s.keys.length > 0, run: up },
  { id: 'into', title: 'Go into it', keys: 'Enter', when: (s) => !!s.doc && s.objects.length < 2, run: into },
  { id: 'next', title: 'Pick the next one', keys: 'N', when: on.any, run: next(1) },
  { id: 'before', title: 'Pick the one before', keys: 'Shift N', when: on.any, run: next(-1) },
  { id: 'box', title: 'Pick with a box', icon: 'square-dashed-mouse-pointer', keys: 'B', when: on.doc, run: (s) => s.stage.hands?.boxes() },
  { id: 'alike', title: 'Pick all of this material', icon: 'palette', when: on.one, run: alike },
  { id: 'group', title: 'Group', icon: 'group', keys: 'Ctrl G', when: writes(on.any), run: (s) => groupPicked(s) },
  { id: 'ungroup', title: 'Ungroup', icon: 'ungroup', keys: 'Ctrl Shift G', when: writes(on.groups), run: ungroupPicked },
  { id: 'union', title: 'Join', icon: 'squares-unite', keys: 'Alt Shift U', when: writes(on.bodies), run: (s) => joinPicked(s, 'union') },
  { id: 'subtract', title: 'Cut the others from the first', icon: 'squares-subtract', keys: 'Alt Shift S', when: writes(on.bodies), run: (s) => joinPicked(s, 'subtract') },
  { id: 'intersect', title: 'Keep what they share', icon: 'squares-intersect', keys: 'Alt Shift I', when: writes(on.bodies), run: (s) => joinPicked(s, 'intersect') },
  { id: 'hull', title: 'Wrap them in one skin', icon: 'package', when: writes(on.bodies), run: (s) => joinPicked(s, 'hull') },
  { id: 'apart', title: 'Leave its parts as they are', icon: 'unlink', when: writes((s) => on.one(s) && !!s.objects[0].join), run: (s) => joinPicked(s, null) },
  { id: 'unpack', title: 'Take the file apart', icon: 'unlink', when: writes((s) => on.one(s) && canUnpack(s, s.objects[0])), run: unpackPicked },
  { id: 'separate', title: 'Make its copies objects', icon: 'layers', when: writes((s) => on.one(s) && !!(s.objects[0].repeat || s.objects[0].mirror)), run: apart },
  { id: 'hide', title: 'Hide or show', icon: 'eye-off', keys: 'H', when: writes(on.any), run: (s) => toggleFlag(s, 'hidden') },
  { id: 'lock', title: 'Lock or unlock', icon: 'lock', keys: 'Shift H', when: writes(on.any), run: (s) => toggleFlag(s, 'locked') },
  ...PAIR_COMMANDS,
  ...FLOW_COMMANDS,
  { id: 'set', title: 'Set on what is under the pointer', icon: 'magnet', keys: 'T', when: writes((s) => on.any(s) && !s.ways?.on), run: (s) => s.stage.hands?.grab('set') },
  { id: 'set-many', title: 'Set on a side, in a pattern…', icon: 'layout-grid', when: writes((s) => on.any(s) && !s.ways?.on), run: (s) => openStanding(s) },
  { id: 'ground', title: 'Put on the ground', icon: 'to-ground', keys: 'End', when: writes(on.any), run: onGround },
  { id: 'pivot', title: 'Turn about its middle', icon: 'pivot', when: writes((s) => on.one(s) && on.groups(s)), run: pivotTo(false) },
  { id: 'pivot-foot', title: 'Turn about its foot', icon: 'pivot', when: writes((s) => on.one(s) && on.groups(s)), run: pivotTo(true) },
  { id: 'fit', title: 'The whole model', icon: 'maximize', keys: 'Home', also: 'Shift 1', view: true, when: on.doc, run: (s) => s.stage.fit() },
  { id: 'fit-picked', title: 'What is picked', icon: 'focus', keys: 'F', also: 'Shift 2', view: true, when: on.any, run: (s) => s.stage.fit(s.picked) },
  { id: 'view-corner', title: 'From a corner', icon: 'box', keys: '2', view: true, when: on.doc, run: look('corner') },
  { id: 'view-front', title: 'From the front', keys: '1', view: true, when: on.doc, run: look('front') },
  { id: 'view-back', title: 'From behind', keys: 'Ctrl 1', view: true, when: on.doc, run: look('back') },
  { id: 'view-right', title: 'From the right', keys: '3', view: true, when: on.doc, run: look('right') },
  { id: 'view-left', title: 'From the left', keys: 'Ctrl 3', view: true, when: on.doc, run: look('left') },
  { id: 'view-top', title: 'From above', keys: '7', view: true, when: on.doc, run: look('top') },
  { id: 'view-bottom', title: 'From below', keys: 'Ctrl 7', view: true, when: on.doc, run: look('bottom') },
  { id: 'flat', title: 'Without perspective', icon: 'square-dashed', keys: '5', view: true, check: (s) => !!s.stage?.eye.state.flat, when: on.doc, run: (s) => (s.stage.flat(), s.draw()) },
  { id: 'zoom-in', title: 'Nearer', icon: 'zoom-in', keys: 'Ctrl =', also: 'Ctrl +', view: true, when: on.doc, run: (s) => s.stage.go({ far: s.stage.eye.state.far * 0.8 }) },
  { id: 'zoom-out', title: 'Further away', icon: 'zoom-out', keys: 'Ctrl -', view: true, when: on.doc, run: (s) => s.stage.go({ far: s.stage.eye.state.far * 1.25 }) },
  { id: 'mode', title: 'Another way to draw it', icon: 'eye', keys: 'Z', view: true, when: on.doc, run: cycle },
  { id: 'grid', title: 'Grid, lights and cameras', icon: 'grid-3x3', keys: 'Alt G', view: true, check: (s) => s.grid, when: on.doc, run: toggle('grid') },
  { id: 'snaps', title: 'Snap to whole steps', icon: 'magnet', keys: 'Shift S', view: true, check: (s) => s.snaps, when: on.doc, run: toggle('snaps') },
  { id: 'own', title: 'Along its own sides', icon: 'axis-3d', keys: 'L', view: true, check: (s) => s.own, when: on.doc, run: toggle('own') },
  { id: 'play', title: 'Play or stop', icon: 'play', keys: ' ', shown: 'Space', time: true, when: (s) => !!s.doc && Object.keys(s.scene.clips).length > 0, run: (s) => s.play() },
  { id: 'key', title: 'Set a key', icon: 'diamond-plus', keys: 'K', time: true, when: writes(on.any), run: keyPicked },
  { id: 'record', title: 'Set keys by moving things', icon: 'record', keys: 'Shift K', time: true, check: (s) => s.record, when: writes(on.clip), run: toggle('record') },
  { id: 'key-before', title: 'To the key before', icon: 'skip-back', keys: ',', time: true, when: on.clip, run: toKey(-1) },
  { id: 'key-next', title: 'To the next key', icon: 'skip-forward', keys: '.', time: true, when: on.clip, run: toKey(1) },
  { id: 'rest', title: 'Close the timeline', icon: 'chevron-down', keys: 'Shift Space', time: true, when: on.clip, run: (s) => s.showClip(null) },
  { id: 'follow', title: 'Follow what an AI does', icon: 'crosshair', view: true, check: (s) => s.follows, when: () => true, run: toggle('follows') },
]
export const command = (id) => COMMANDS.find((one) => one.id === id)

const byKeys = new Map(COMMANDS.flatMap((one) => (one.native ? [] : [one.keys, one.also].filter(Boolean).map((keys) => [keys, one]))))
const TOOL_KEYS = { G: 'move', R: 'turn', S: 'size' }

// ARROWS go along the ground as the eye sees it: to the right, or away from it.
function arrow(studio, event) {
  const by = { ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 0, -1], ArrowDown: [0, 0, 1], PageUp: [0, 1, 0], PageDown: [0, -1, 0] }[event.key]
  if (!by || event.ctrlKey || event.metaKey || event.altKey) return null
  const quarter = Math.round(studio.stage.eye.state.turn / 90) * (Math.PI / 2)
  const [x, y, z] = by
  const way = [Math.round(x * Math.cos(quarter) + z * Math.sin(quarter)), y, Math.round(z * Math.cos(quarter) - x * Math.sin(quarter))]
  return mul(way, studio.stage.step * (event.shiftKey ? 10 : 1))
}

// press does what a key says, and answers whether it said anything.
export function press(studio, event) {
  const { stage } = studio
  if (stage.hands?.key(event)) return true
  const keys = chord(event)
  const run = (work) => (studio.attempt(work), true)
  // In another way to work the keys of the objects do nothing: who presses Delete there does not mean the whole thing.
  const { ways } = studio
  if (ways?.on) {
    // What is still pressed in of a stroke that is done is done at once; Escape takes it back.
    if (keys !== 'Escape') ways.hurry()
    if (ways.busy) {
      if (keys === 'Escape') ways.release(true) // the stroke that is under way is taken back
      return true
    }
    if (keys === 'Escape' && (ways.hand.open ?? ways.hand.tool)) return ways.hand.stop(), true
    if (pressIn(studio, keys)) return true
    if (ways.way === 'mesh' && (keys === 'V' || TOOL_KEYS[keys])) {
      studio.tool = TOOL_KEYS[keys] ?? 'select'
      if (keys !== 'V') stage.hands?.grab(studio.tool)
      studio.draw()
      return true
    }
    const found = byKeys.get(keys)
    if ((found?.view || found?.time || found?.goes) && found.when(studio)) return run(() => found.run(studio))
    return arrow(studio, event) ? (turnBy(stage, event), true) : false
  }
  if (keys === 'V') return (studio.tool = 'select'), studio.draw(), true
  if (TOOL_KEYS[keys] && !studio.readOnly) {
    studio.tool = TOOL_KEYS[keys]
    if (studio.tops.length) stage.hands?.grab(studio.tool)
    studio.draw()
    return true
  }
  const found = byKeys.get(keys)
  if (found?.when(studio)) return run(() => found.run(studio))
  const by = arrow(studio, event)
  if (!by) return false
  if (studio.keys.length && !studio.readOnly && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return run(() => studio.shiftKeys?.((event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 0.25 : 0.05)))
  if (studio.picked.length && !studio.readOnly) return run(() => nudge(studio, by))
  turnBy(stage, event)
  return true
}

function turnBy(stage, { key }) {
  const [dx, dy] = { ArrowLeft: [24, 0], ArrowRight: [-24, 0], ArrowUp: [0, 24], ArrowDown: [0, -24] }[key] ?? [0, 0]
  stage.turn(dx, dy)
}

// put adds objects, already read, where the view looks, as one step.
export const put = (studio, objects, title, scene = studio.doc.scene, where = {}) => studio.commit(insert(scene, objects, where), title, { pick: objects.map((one) => one.name) })
