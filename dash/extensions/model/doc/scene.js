// scene.js: what a model's file holds, and reading it. A scene is plain JSON:
//   { forge_model: 1, title, about, plan, world, materials: { name: look }, objects: [object], clips: { name: clip } }
// An object has a name that no other has, and is a shape, a light, a camera, or a group of the objects within it; a
// group with `join` makes one body of them. A scene is never changed in place: edit.js gives a new one.
import { CHANGES } from '../geo/change.js'
import { JOINS } from '../geo/join.js'
import { PARTS } from '../geo/parts.js'
import { SHAPES, piecesOf } from '../geo/shapes.js'
import { SIDES } from '../geo/sides.js'
import { EASES } from '../anim/ease.js'
import { readPaint } from '../paint/fields.js'
import { BONE, SKIN, WEIGHTS } from '../rig/fields.js'
import { alike, colour, filled, hasNo, read, readAll, readStrictly } from './fields.js'
import { HIGH, PAIR } from './high.js'
import { faultIn } from './json.js'
import { MATERIAL, filesIn, layersFiles, readyFor } from './looks.js'
import { PLAN, readPlan } from './plan.js'
import { named, saidIn } from './refs.js'

export const VERSION = 1
export const MOST = { objects: 3000, deep: 32, copies: 500, clips: 40, keys: 2000, changes: 500, forms: 100 }

export { SIDES }
const AXES = ['x', 'y', 'z']

// ---- what an object can say ----------------------------------------------------------------------------------

// Every object: where it is in the object it lies in.
export const PLACE = {
  position: { kind: 'point', of: [0, 0, 0], about: 'where it is in the group it lies in, in metres: x to the right, y up, z to the front' },
  rotation: { kind: 'turn', of: [0, 0, 0], about: 'how it is turned about x, y and z, in degrees' },
  scale: { kind: 'scale', of: [1, 1, 1], about: 'how large it is, one number or one for each axis' },
}

export const LOOKS = {
  material: { kind: 'text', of: null, most: 60, about: 'the name of its material; one with none has that of its group' },
  hidden: { kind: 'flag', of: false, about: 'is not drawn' },
  locked: { kind: 'flag', of: false, about: 'cannot be picked in the view' },
}

export const LIGHTS = {
  point: { label: 'Lamp', about: 'shines all ways, like a bulb' },
  spot: { label: 'Spot', about: 'a cone of light that shines down, or where it is turned' },
  sun: { label: 'Sun', about: 'even light from one side that shines down, or where it is turned' },
}
export const LIGHT = {
  color: { kind: 'colour', of: '#ffffff', about: 'its colour' },
  intensity: { kind: 'factor', of: 1, max: 100_000, about: 'how bright it is: a desk lamp is about 1, a ceiling light 20, a sun 3' },
  distance: { kind: 'length', of: 0, about: 'how far it reaches, in metres; 0 is as far as light goes' },
  angle: { kind: 'angle', of: 60, min: 1, max: 170, about: 'how wide the cone of a spot is' },
  soft: { kind: 'part', of: 0.4, about: 'how soft the rim of its cone is' },
  shadow: { kind: 'flag', of: true, about: 'throws shadows' },
}

export const CAMERA = {
  fov: { kind: 'angle', of: 35, min: 5, max: 120, about: 'how much it sees, from below to above; 20 is a long lens, 60 a wide one' },
  blur: { kind: 'factor', of: 0, max: 1, about: 'how soft all becomes that is nearer or further away than its focus, as with an open lens: 0.2 is a little, 1 much. Pictures and the view at rest show it' },
  focus: { kind: 'length', of: 0, about: 'how far away all is clear, in metres; 0 is what it looks at, and without that the middle of the model' },
}

export const FILE = {
  file: { kind: 'text', of: null, most: 300, about: 'a .glb, .gltf or .obj file, by its path in the project' },
  part: { kind: 'text', of: null, most: 200, about: 'only this part of it, by the name the file gives it, with the parts that lie in it' },
  alone: { kind: 'flag', of: false, about: 'without the parts that lie in it, which are objects of their own then' },
  size: { kind: 'length', of: 0, about: 'how long its longest side is, in metres; 0 leaves it as it is' },
}

export const JOIN = {
  join: { kind: 'choice', of: null, from: Object.keys(JOINS), about: 'makes one body of what is in the group' },
  blend: { kind: 'length', of: 0, about: 'how softly its parts run into one another, in metres; 0 is a hard edge' },
  detail: SHAPES.sphere.fields.detail,
}

export const REPEAT = {
  count: { kind: 'count', of: 3, min: 2, max: 200, about: 'how many there are, the first one with them' },
  offset: { kind: 'point', of: [0, 0, 0], about: 'how far each is from the one before, along the axes of the group or the scene that it lies in, however it is turned itself' },
  turn: { kind: 'turn', of: [0, 0, 0], about: 'how far each is turned against the one before' },
  grow: { kind: 'factor', of: 1, min: 0.01, max: 100, about: 'how large each is against the one before' },
  around: { kind: 'choice', of: null, from: AXES, about: 'the axis of the group they stand around, in a ring' },
  angle: { kind: 'angle', of: 360, min: -3600, max: 3600, about: 'how far round the ring goes' },
  places: { kind: 'seats', of: null, about: 'where each of them stands instead, [x, y, z] or [x, y, z, rx, ry, rz], counted from the object itself, along its own axes as it is turned; the tool attach sets many on a surface and writes them' },
}

export const WORLD = {
  light: { kind: 'choice', of: 'studio', from: ['studio', 'dark', 'soft', 'day', 'sunset', 'night', 'none'], about: 'the light all around: dark is a dark studio with large soft lamps on a floor of concrete, for a picture to show; none leaves only the lights of the scene' },
  turn: { kind: 'angle', of: 0, min: -360, max: 360, about: 'turns that light about the scene' },
  strength: { kind: 'factor', of: 1, max: 10, about: 'how strong it is' },
  exposure: { kind: 'factor', of: 1, min: 0.05, max: 10, about: 'how bright the picture is' },
  ground: { kind: 'choice', of: 'shadow', from: ['shadow', 'floor', 'concrete', 'none'], about: 'what is under the scene: only shadows, a floor, one of concrete that things are reflected in a little, or nothing' },
  background: { kind: 'backdrop', of: 'plain', about: 'what is behind the scene: plain, sky (the sky of its light, in a dark studio its wall), clear (see-through in pictures), or a colour' },
}

// What a light brings along where the world does not say it.
const BRINGS = { dark: { ground: 'concrete', background: 'sky' } }
export const aroundOf = (world = {}) => filled(WORLD, { ...BRINGS[world.light], ...world })

// What an object is, by what it says.
export const kindOf = (object) => (object.shape === 'file' ? 'file' : object.shape ? 'shape' : object.light ? 'light' : object.camera ? 'camera' : object.join ? 'join' : object.bone ? 'bone' : 'group')

// holds says whether an object is there for what lies in it, and turns about its own place: a group, a bone or a join.
export const holds = (object) => ['group', 'bone', 'join'].includes(kindOf(object))

// fieldsOf names the fields that say what an object is, besides its place and its looks.
export function fieldsOf(object) {
  const kind = kindOf(object)
  return { shape: SHAPES[object.shape]?.fields, file: FILE, light: LIGHT, camera: CAMERA, join: JOIN, bone: BONE, group: {} }[kind] ?? {}
}

// pairOf are the fields for the making of a game asset that an object may have: all for a body, and for a group whether what
// lies in it is high-poly.
export const pairOf = (object) => ({ shape: PAIR, file: PAIR, join: PAIR, group: HIGH })[kindOf(object)] ?? {}

// known are all names an object of its kind may say.
const ALWAYS = ['name', 'about', 'origin', 'mirror', 'repeat', 'modifiers', 'look', 'children', 'shape', 'light', 'camera', 'join', 'forms', 'skin', 'paint']
export const knownFields = (object) => [...ALWAYS, ...Object.keys(PLACE), ...Object.keys(LOOKS), ...Object.keys(pairOf(object)), ...Object.keys(fieldsOf(object))]

// ---- reading -------------------------------------------------------------------------------------------------

export class Wrong extends Error {}

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

// readScene reads the text of a file: { scene, problems }. What is wrong in it is left out and told, so a file that
// somebody else wrote opens as far as it can; only one that is no scene at all throws.
export function readScene(text) {
  let raw
  try {
    raw = JSON.parse(text.replace(/^\ufeff/, ''))
  } catch (error) {
    const fault = faultIn(text)
    throw Object.assign(new Wrong(`it is not JSON: ${fault ? `line ${fault.line}, ${fault.says}` : error.message}`), { fault })
  }
  if (!isPlain(raw) || !Array.isArray(raw.objects)) throw new Wrong('it is no model: a model is an object with a list of objects in it')
  if (Number(raw.forge_model) > VERSION) throw new Wrong(`it is of a later kind (${raw.forge_model}) than this extension reads (${VERSION}): update the extension`)
  const problems = []
  const say = (where) => (field, message) => problems.push({ where, field, message })
  const { forge_model: _, title, about, plan, world, materials, objects, clips, ...rest } = raw
  const used = new Set()
  const scene = {
    forge_model: VERSION,
    ...(typeof title === 'string' && title.trim() ? { title: title.trim().slice(0, 200) } : {}),
    ...(typeof about === 'string' && about.trim() ? { about: about.trim().slice(0, 2000) } : {}),
    ...(isPlain(plan) ? { plan: { ...others(plan, PLAN), ...readPlan(plan, say('the plan')) } } : {}),
    ...rest,
    world: isPlain(world) ? { ...others(world, WORLD), ...readAll(WORLD, world, say('world')) } : {},
    materials: {},
    objects: [],
    clips: {},
  }
  for (const [name, look] of Object.entries(isPlain(materials) ? materials : {})) if (isPlain(look)) scene.materials[name] = lookFrom(scene, look, say(`material ${name}`))
  const count = { objects: 0 }
  scene.objects = objects.map((object) => readObject(dressed(scene, object, say), { used, count, say, deep: 0 })).filter(Boolean)
  if (count.objects > MOST.objects) problems.push({ where: 'the scene', field: 'objects', message: `it has more than ${MOST.objects} objects: the others are left out` })
  for (const [name, clip] of Object.entries(isPlain(clips) ? clips : {})) if (isPlain(clip)) scene.clips[name] = readClip(clip, used, say(`clip ${name}`))
  return { scene, problems }
}

// Who writes a file by hand may name a ready material that the file does not describe, or say a colour or a look in the
// place of a name: those become materials of the scene.
function dressed(scene, raw, say) {
  if (!isPlain(raw)) return raw
  const out = { ...raw }
  if (typeof raw.material === 'string' || isPlain(raw.material)) out.material = worn(scene, raw, say(cleanName(raw.name ?? '') || labelOf(raw)))
  if (Array.isArray(raw.children)) out.children = raw.children.map((child) => dressed(scene, child, say))
  if (!Array.isArray(raw.modifiers)) return out
  return named(out, (what, one) => (what === 'material' ? worn(scene, { name: raw.name, material: one }, say(cleanName(raw.name ?? '') || labelOf(raw))) : one))
}

function worn({ materials }, { name: object, material }, problem) {
  if (isPlain(material)) {
    const { name, ...look } = material
    const read = lookFrom({ materials }, look, problem)
    const wanted = cleanName(name ?? '') || `${cleanName(object ?? '') || 'Its'} material`
    const label = materials[wanted] && alike(materials[wanted], read) ? wanted : freshName(new Set(Object.keys(materials)), wanted)
    materials[label] = read
    return label
  }
  if (materials[material]) return material
  const ready = readyFor(material)
  if (ready) {
    materials[ready.name] ??= ready.look
    return ready.name
  }
  try {
    materials[material] = { color: colour(material) }
  } catch {
    problem('material', `there is no material called ${material}: it is plain`)
  }
  return material
}

// lookFrom reads a look, which may begin as another: { base, … }.
function lookFrom({ materials }, { base, ...look }, problem) {
  if (base === undefined) return readLook(look, problem)
  const from = materials[base] ?? readyFor(base)?.look
  if (!from) problem('base', `there is no material called ${base} to begin from`)
  return { ...from, ...readLook(look, problem) }
}

const others = (from, ...fields) => Object.fromEntries(Object.entries(from).filter(([key]) => !fields.some((one) => key in one)))

export const readLook = (look, say) => ({ ...others(look, MATERIAL), ...readAll(MATERIAL, look, say) })

// cleanName is a name as it may stand: one line, not too long, and no word that every object of the language has.
export function cleanName(name) {
  const clean = String(name).replace(/\s+/g, ' ').trim().slice(0, 60)
  return clean in {} ? `${clean} 1` : clean
}

// freshName is a name that `used` does not have: the one asked for, or that with the next free number.
export function freshName(used, wanted) {
  const name = cleanName(wanted) || 'Object'
  if (!used.has(name)) return name
  const [, stem, number] = /^(.*?)(?: (\d+))?$/.exec(name)
  for (let i = Math.max(2, Number(number ?? 1) + 1); ; i++) if (!used.has(`${stem} ${i}`)) return `${stem} ${i}`
}

// Other words that people and AIs have for a shape.
const ALIKE = {
  cube: { shape: 'box' }, cuboid: { shape: 'box' }, block: { shape: 'box' }, ball: { shape: 'sphere' }, dome: { shape: 'sphere', part: 0.5 }, hemisphere: { shape: 'sphere', part: 0.5 },
  cone: { shape: 'cylinder', top: 0 }, pyramid: { shape: 'cylinder', top: 0, sides: 4 }, prism: { shape: 'cylinder', sides: 6 }, disc: { shape: 'cylinder' }, disk: { shape: 'cylinder' },
  ring: { shape: 'torus' }, donut: { shape: 'torus' }, pill: { shape: 'capsule' }, sheet: { shape: 'plane' }, quad: { shape: 'plane' }, curve: { shape: 'tube' }, cable: { shape: 'tube' },
  revolve: { shape: 'lathe' }, extrusion: { shape: 'extrude' }, polygon: { shape: 'extrude' }, polyhedron: { shape: 'mesh' }, group: { shape: undefined }, empty: { shape: undefined },
} // prettier-ignore

const plainly = (raw) => {
  const said = typeof raw.shape === 'string' && !SHAPES[raw.shape] && raw.shape.toLowerCase()
  const part = said && Object.keys(PARTS).find((name) => name.toLowerCase() === said) // D ring and T handle have a capital
  const other = said && (ALIKE[said] ?? (part ? { shape: 'part', part } : null))
  return other ? { ...other, ...raw, shape: other.shape } : raw
}

// readObject reads one object with those within it. context: { used: names taken, count, say(where) }.
export function readObject(from, { used, count = { objects: 0 }, say, deep = 0, strict = false }) {
  if (!isPlain(from)) return null
  const raw = plainly(from)
  if (++count.objects > MOST.objects) return null
  const asked = cleanName(raw.name ?? '') || labelOf(raw)
  const name = freshName(used, asked)
  const problem = say(name)
  if (raw.name && name !== asked) problem('name', `there are two objects called ${asked}: this one is ${name} now`)
  used.add(name)
  const out = { name }
  if (typeof raw.about === 'string' && raw.about.trim()) out.about = raw.about.trim().slice(0, 500)
  if (raw.shape !== undefined) {
    if (SHAPES[raw.shape] || raw.shape === 'file') out.shape = raw.shape
    else problem('shape', `there is no shape ${JSON.stringify(raw.shape)}: there are ${[...Object.keys(SHAPES), 'file'].join(', ')}`)
  } else if (raw.light !== undefined) {
    if (LIGHTS[raw.light]) out.light = raw.light
    else problem('light', `there is no light ${JSON.stringify(raw.light)}: there are ${Object.keys(LIGHTS).join(', ')}`)
  } else if (raw.camera) out.camera = true
  const bare = !out.shape && !out.light && !out.camera
  const fields = fieldsOf(bare && raw.join !== undefined ? { join: raw.join } : bare && raw.bone ? { bone: raw.bone } : out)
  Object.assign(out, readAll(fields, raw, problem))
  if (out.pieces) readPieces(out, problem)
  if (strict) for (const key of Object.keys(raw)) if (raw[key] !== undefined && !knownFields(out).includes(key)) problem(key, hasNo(whatIs(out), [key], Object.keys(fields), knownFields(out)))
  Object.assign(out, readAll(PLACE, raw, problem))
  readRest(out, raw, problem, strict)
  Object.assign(out, readAll(LOOKS, raw, problem), readAll(pairOf(out), raw, problem))
  const known = new Set([...knownFields(out), 'children'])
  for (const [key, value] of Object.entries(raw)) if (!known.has(key) && !(key in out) && value !== undefined) out[key] = value
  if (Array.isArray(raw.children) && raw.children.length) {
    if (deep >= MOST.deep) problem('children', `it lies ${MOST.deep} groups deep: what is in it is left out`)
    else out.children = raw.children.map((child) => readObject(child, { used, count, say, deep: deep + 1, strict })).filter(Boolean)
  } else if (holds(out)) out.children = []
  return out
}

// readPieces leaves out what a ready part has no piece of.
function readPieces(out, problem) {
  const { part = SHAPES.part.fields.part.of, pieces } = out
  const has = piecesOf(out).tags ?? []
  const strange = Object.keys(pieces).filter((one) => !has.includes(one))
  if (!strange.length) return
  problem('pieces', `${out.shape === 'part' ? `a ${part} has` : `${out.shape} have`} no piece called ${strange.join(', ')}: ${has.length ? `it has ${has.join(', ')}` : 'it is all of one'}`)
  const left = Object.entries(pieces).filter(([one]) => has.includes(one))
  if (left.length) out.pieces = Object.fromEntries(left)
  else delete out.pieces
}

const labelOf = (raw) => (isPlain(raw) && ((raw.shape === 'part' && Object.hasOwn(PARTS, raw.part ?? '') ? `${raw.part[0].toUpperCase()}${raw.part.slice(1)}` : SHAPES[raw.shape]?.label) ?? LIGHTS[raw.light]?.label ?? (raw.shape === 'file' ? 'File' : raw.camera ? 'Camera' : raw.join ? JOINS[raw.join]?.label : raw.bone ? 'Bone' : 'Group'))) || 'Object'

export const whatIs = (object) => ({ shape: `a ${object.shape}`, file: 'a file', light: `a ${object.light} light`, camera: 'a camera', join: 'a join', bone: 'a bone', group: 'a group' })[kindOf(object)]

// readRest reads what has a form of its own: the origin, the copies, the changes, and where it looks.
function readRest(out, raw, problem, strict) {
  const attempt = (field, work) => {
    if (raw[field] === undefined || raw[field] === null || raw[field] === false) return
    try {
      const value = work(raw[field])
      if (value !== undefined) out[field] = value
    } catch (error) {
      problem(field, `${field} takes ${error.message}`)
    }
  }
  attempt('origin', readOrigin)
  attempt('mirror', (value) => {
    const list = [value].flat()
    if (!list.length || list.some((axis) => !AXES.includes(axis))) throw new Error('x, y or z, or a list of them')
    const axes = AXES.filter((axis) => list.includes(axis))
    return axes.length === 1 ? axes[0] : axes
  })
  attempt('repeat', (value) => {
    const list = [value].flat()
    if (!list.length) return undefined
    const all = list.map((one) => {
      if (!isPlain(one)) throw new Error('{ count, offset } for a row, { count, around } for a ring, or { places } for any')
      const got = readAll(REPEAT, one, (_, message) => {
        throw new Error(message.replace(/ takes /, ': '))
      })
      if (got.places) return { places: got.places }
      return { count: got.count ?? REPEAT.count.of, ...got }
    })
    if (all.reduce((n, one) => n * (one.places?.length ?? one.count), 1) > MOST.copies) throw new Error(`${MOST.copies} copies at most`)
    return all.length === 1 ? all[0] : all
  })
  attempt('modifiers', (value) => {
    const list = readChanges(value, strict)
    return list.length ? list : undefined
  })
  attempt('forms', (value) => readForms(value, strict))
  attempt('skin', (value) => readStrictly(SKIN, value))
  attempt('paint', (value) => readPaint(value, strict))
  attempt('look', (value) => (typeof value === 'string' ? cleanName(value) : read(PLACE.position, value)))
}

// readChanges reads a list of changes. With strict, what a change does not know is a fault.
export function readChanges(value, strict = false) {
  const kinds = `a list of changes, each { kind }, where kind is one of ${Object.keys(CHANGES).join(', ')}`
  if (!Array.isArray(value)) throw new Error(kinds)
  if (value.length > MOST.changes) throw new Error(`${MOST.changes} changes at most`)
  return value.map((one) => {
    if (!isPlain(one) || !CHANGES[one.kind]) throw new Error(kinds)
    const { fields } = CHANGES[one.kind]
    const got = readAll(fields, one, (_, message) => {
      throw new Error(message.replace(/ takes /, ` of ${one.kind}: `))
    })
    for (const [name, field] of Object.entries(fields)) if (field.needed && got[name] === undefined) throw new Error(`${name} for ${one.kind}: ${field.about}`)
    const strange = strict ? Object.keys(one).filter((key) => key !== 'kind' && !(key in fields) && one[key] !== undefined && one[key] !== null) : []
    if (strange.length) throw new Error(`no ${strange.join(', ')} for ${one.kind}: it has ${Object.keys(fields).join(', ')}`)
    return { kind: one.kind, ...got }
  })
}

// Forms are what a body can turn into, wholly or in part: { name: { value, modifiers } }, where modifiers move its points.
export const FORM = {
  value: { kind: 'factor', of: 0, min: -2, max: 2, about: 'how much of it there is at rest: 0 none, 1 all' },
  from: { kind: 'text', of: null, about: 'of a body out of a 3D file, which form of the file it is' },
}

export function readForms(value, strict) {
  if (!isPlain(value)) throw new Error('forms by their names, each { value, modifiers }')
  const all = Object.entries(value).map(([name, one]) => {
    if (!isPlain(one)) throw new Error(`forms by their names, each { value, modifiers }, and ${name} is none`)
    const { modifiers = [], ...rest } = one
    return [cleanName(name) || 'form', { ...readStrictly(FORM, rest), modifiers: readChanges(modifiers, strict) }]
  })
  if (all.length > MOST.forms) throw new Error(`${MOST.forms} forms at most`)
  return all.length ? Object.fromEntries(all) : undefined
}

export function readOrigin(value) {
  const what = `${Object.keys(SIDES).join(', ')}, or three numbers from -1 to 1`
  if (typeof value === 'string') {
    const words = value.toLowerCase().replace('centre', 'center').split(/[\s,-]+/).filter(Boolean)
    if (!words.length || words.some((word) => !SIDES[word])) throw new Error(what)
    if (words.length === 1) return words[0]
    return words.reduce((sum, word) => sum.map((n, k) => n || SIDES[word][k]), [0, 0, 0])
  }
  if (!Array.isArray(value) || value.length < 3 || value.some((n) => typeof n !== 'number' || Math.abs(n) > 1)) throw new Error(what)
  const same = Object.entries(SIDES).find(([, side]) => alike(side, value.slice(0, 3)))
  return same ? same[0] : value.slice(0, 3)
}

// ---- clips ---------------------------------------------------------------------------------------------------

export const TRACKS = { position: PLACE.position, rotation: PLACE.rotation, scale: PLACE.scale }

// trackOf is the field that a track moves: a place, a turn or a size, how much there is of a form, "form smile", or how much
// of what a bone does by itself, its reach and its aim. It is undefined where there is no such thing.
const FORMED = /^form (.+)$/
export const formOf = (field) => FORMED.exec(field)?.[1] ?? null
export const trackOf = (field) => TRACKS[field] ?? (Object.hasOwn(WEIGHTS, field) ? WEIGHTS[field] : formOf(field) ? FORM.value : undefined)

// atRest is what an object says itself of what a track moves.
export function atRest(object, field) {
  if (TRACKS[field]) return object[field] ?? TRACKS[field].of
  const own = formOf(field) ? object.forms?.[formOf(field)]?.value : object[field]?.weight
  return own ?? trackOf(field).of
}

// withRest are the fields that an object is given for that to be another value. What no track moves, such as its height, is
// a value like any other.
export function withRest(object, field, value) {
  const form = formOf(field)
  if (form) return { forms: { ...object.forms, [form]: { ...object.forms?.[form], value } } }
  if (Object.hasOwn(WEIGHTS, field)) return { [field]: { ...object[field], weight: value } }
  return { [field]: value }
}

// tracksIn are the fields that some tracks have, in the order in which they are told.
export const tracksIn = (tracks) => [...Object.keys(TRACKS), ...Object.keys(tracks).filter((field) => !TRACKS[field])].filter((field) => tracks[field])

export const REPLAY = ['loop', 'once', 'swing']
const NOTHING = 0.001 // the least size that a key has
export const MOVES = `${Object.keys(TRACKS).join(', ')}, forms, such as "form smile", and a bone's reach and aim`

// readClip reads a clip: { length, play, tracks: { object: { position: [[time, value, ease]] } } }. names are the
// objects there are: what moves another is left out.
export function readClip(raw, names, say) {
  const out = { length: 2, tracks: {} }
  const length = Number(raw.length)
  let last = 0
  for (const [name, tracks] of Object.entries(isPlain(raw.tracks) ? raw.tracks : {})) {
    if (!names.has(name)) {
      say('tracks', `it moves ${name}, and there is no object of that name`)
      continue
    }
    const of = {}
    for (const [field, keys] of Object.entries(isPlain(tracks) ? tracks : {})) {
      if (!trackOf(field)) {
        say(name, `${name}: only ${MOVES} can move, not ${field}`)
        continue
      }
      try {
        const list = readKeys(field, keys)
        if (list.length) of[field] = list
        last = Math.max(last, list[list.length - 1]?.[0] ?? 0)
      } catch (error) {
        say(name, `${name}'s ${field}: ${error.message}`)
      }
    }
    if (Object.keys(of).length) out.tracks[name] = of
  }
  out.length = Number.isFinite(length) && length > 0 ? Math.min(length, 3600) : last || 2
  if (REPLAY.includes(raw.play) && raw.play !== 'loop') out.play = raw.play
  else if (raw.loop === false) out.play = 'once'
  return out
}

// readKeys reads the keys of a track in the order of their times: [time, value], or [time, value, ease] where the
// movement to the next key is not the usual one. Also { time, value, ease } is taken.
export function readKeys(field, keys) {
  if (!Array.isArray(keys)) throw new Error('keys are a list, each [time, value]')
  if (keys.length > MOST.keys) throw new Error(`${MOST.keys} keys at most`)
  const at = new Map()
  for (const key of keys) {
    const [time, value, ease] = Array.isArray(key) ? key : isPlain(key) ? [key.time ?? key.t, key.value ?? key[field], key.ease] : []
    const t = Number(time)
    if (!Number.isFinite(t) || t < 0 || t > 3600) throw new Error('a key is [time in seconds, value]')
    // What grows out of nothing begins as next to nothing: a size of 0 has no way back.
    const some = (n) => (n === 0 ? NOTHING : n)
    const got = read(trackOf(field), field === 'scale' ? (Array.isArray(value) ? value.map(some) : some(value)) : value)
    if (ease !== undefined && ease !== null && !easeOk(ease)) throw new Error(`there is no ease ${JSON.stringify(ease)}: there are ${Object.keys(EASES).join(', ')}, or four numbers of a curve`)
    const time3 = Math.round(t * 1000) / 1000
    at.set(time3, ease && ease !== 'smooth' ? [time3, got, ease] : [time3, got])
  }
  return [...at.values()].sort((a, b) => a[0] - b[0])
}

export const easeOk = (ease) => (typeof ease === 'string' ? ease in EASES : Array.isArray(ease) && ease.length === 4 && ease.every((n) => typeof n === 'number' && Number.isFinite(n)) && ease[0] >= 0 && ease[0] <= 1 && ease[2] >= 0 && ease[2] <= 1)

// ---- finding -------------------------------------------------------------------------------------------------

// filesOf lists the files that a scene is made of: its 3D files, the pictures of its materials, and those that brushes press in.
export function filesOf(scene) {
  const out = new Set(Object.values(scene.materials).flatMap(filesIn))
  walk(scene, (object) => void [object.file, ...layersFiles(object.paint?.layers), ...saidIn(object, 'picture')].forEach((one) => out.add(one)))
  return [...out].filter((one) => typeof one === 'string')
}

// walk visits every object before those within it: visit(object, parent, depth). A visit that gives false goes no deeper.
export function walk(scene, visit) {
  const go = (list, parent, depth) => {
    for (const object of list) if (visit(object, parent, depth) !== false && object.children) go(object.children, object, depth + 1)
  }
  go(scene.objects, null, 0)
}

// countsIn says of each object within one whether it counts for the form of that by itself, as a light mesh takes it: what is hidden does
// not. A high-poly part does, whichever of the two shows, and its light version never does: so it stays the same when a part gets one.
export function countsIn(object) {
  const own = namesOf({ objects: [object] })
  return (one) => one.name === object.name || (!one.looksOf?.some((name) => own.has(name)) && Boolean(one.high || !one.hidden))
}

export function namesOf(scene) {
  const out = new Set()
  walk(scene, (object) => out.add(object.name))
  return out
}

// namesWhere are the names of the objects for which isIt says so, each before those in it.
export function namesWhere(scene, isIt) {
  const out = []
  walk(scene, (object) => void (isIt(object) && out.push(object.name)))
  return out
}

// find is the object of a name with the objects it lies in, from the outermost: { object, path }, or null.
export function find(scene, name) {
  const go = (list, path) => {
    for (const object of list) {
      if (object.name === name) return { object, path }
      const deeper = object.children && go(object.children, [...path, object])
      if (deeper) return deeper
    }
    return null
  }
  return go(scene.objects, [])
}

export const lookOf = (scene, name) => (name && scene.materials[name]) || null

export const EMPTY = { forge_model: VERSION, world: {}, materials: {}, objects: [], clips: {} }
