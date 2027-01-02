// words.js: models as an AI reads them: a project's, the tree of one with where everything stands, its materials and
// movements, and what the format takes, out of the same lists that the page and the reader of files use.
import { ACTS } from '../anim/acts.js'
import { EASES } from '../anim/ease.js'
import { MOTIONS } from '../anim/motions.js'
import { FACES } from '../anim/ready.js'
import { alike } from '../doc/fields.js'
import { HIGH, LIGHTENED } from '../doc/high.js'
import { GROUPS, MATERIAL } from '../doc/looks.js'
import { BONE, SKIN } from '../rig/fields.js'
import { KINDS as SKELETONS, REGIONS } from '../rig/kinds.js'
import { CAMERA, FILE, FORM, JOIN, LIGHT, LIGHTS, LOOKS, PLACE, REPEAT, SIDES, WORLD, fieldsOf, kindOf, walk, aroundOf } from '../doc/scene.js'
import { usersOf } from '../doc/edit.js'
import { write } from '../doc/format.js'
import { around } from '../doc/json.js'
import { slugOf } from '../doc/library.js'
import { BRUSHES } from '../geo/brush.js'
import { CHANGES, GROUPS as KINDS } from '../geo/change.js'
import { JOINS } from '../geo/join.js'
import { PATTERNS } from '../geo/pattern.js'
import { ONTO } from '../geo/onto.js'
import { PARTS } from '../geo/parts.js'
import { DOES, FORMS, WHO } from '../geo/person.js'
import { FOLDS } from '../geo/person/folds.js'
import { MIDDLE, REGIONS as MARKED, SIDED } from '../geo/person/places.js'
import { CHOICES } from '../geo/select.js'
import { SHAPES } from '../geo/shapes.js'
import { LAYER, MASK, NAMED, PAINT, PAINTS } from '../paint/fields.js'
import { EMBLEMS, FRAMES } from '../paint/emblems.js'
import { SAYS } from '../paint/formula.js'
import { MASKS, PLACED } from '../paint/masks.js'
import { LAYERS } from '../paint/patterns.js'
import { parametersOf } from '../paint/smart.js'
import { rowsOf } from '../paint/stack.js'
import { TIP } from '../paint/tips.js'
import { FONTS } from '../paint/type.js'
import { boxSize, isNothing, round } from '../geo/vec.js'

const LONG = 90 // characters of a field's value in a line

export const clip = (text, most) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text)
export const quoted = (text, most = 60) => `"${clip(String(text).replace(/\s+/g, ' ').trim(), most)}"`
const UNREAD = 8 // things of a file that could not be read, of which it is told one by one

export const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
export const listed = (names, most = 12) => `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`
// copiesSay tells of the copies of a model's file that are left as they are, '' for none.
export const copiesSay = (paths) => (paths.length ? `${listed(paths)}, ${paths.length > 1 ? 'copies' : 'a copy'} that somebody made of it, ${paths.length > 1 ? 'stay as they were' : 'stays as it was'}.` : '')
// unreadSay is what could not be read of a model's file, a line for each: the model is there without it, and nothing in the picture says so.
export function unreadSay({ problems = [] }) {
  const more = problems.length - UNREAD
  return [...problems.slice(0, UNREAD).map(({ where, message }) => `Left out of ${where} when the file was read: ${message}`), ...(more > 0 ? [`… and ${more} more that were left out`] : [])]
}

// plain is a number as it is told, no longer than it has to be. What is smaller than a millimetre keeps two of its digits: a stroke on a
// body of 4 mm has no radius of 0 m.
export const plain = (n) => String(Math.abs(n) < 1e-3 && Math.abs(n) > 1e-6 ? Number(n.toPrecision(2)) : round(n, Math.abs(n) < 0.1 ? 4 : 3))
// point is a place. What a part of it has less than the others have digits is there by chance alone: a place in the middle is not a hair off it.
export const point = (p) => {
  const isSmall = p.every((n) => Math.abs(n) < 0.01)
  return `[${p.map((n) => round(n, isSmall ? 5 : Math.abs(n) < 0.1 ? 4 : 3)).join(', ')}]`
}
export const sizeSay = (size) => `${size.map(plain).join(' x ')} m`

// brokenSay is why the file of a model does not read, with the lines round the place where it stops.
export function brokenSay({ path, problem, fault, text }) {
  const lines = fault ? around(text, fault.at).map(({ n, text: line, here }) => `${here ? '>' : ' '} ${n}: ${line}`) : []
  return [`${path} does not read: ${problem}.`, ...lines, 'read with as file has its whole text. Mend the file, or have create write it anew with replace true.'].join('\n')
}

// boxSay is where something is in the scene: from where to where it goes on each axis.
export const boxSay = (box) => (isNothing(box) ? 'no body' : ['x', 'y', 'z'].map((axis, k) => `${axis} ${plain(box.min[k])} to ${plain(box.max[k])}`).join(', '))

const value = (of) => clip(typeof of === 'string' ? of : JSON.stringify(of), LONG)

// saidBy are the fields of an object that say more than what is so anyway.
const saidBy = (object, fields) => Object.keys(fields).filter((key) => object[key] !== undefined && !alike(object[key], fields[key].of)).map((key) => `${key} ${value(object[key])}`)

// lineOf is an object in a line. at is where it stands: { box, pivot }.
export function lineOf(object, { box, pivot } = {}) {
  const kind = kindOf(object)
  const own = kind === 'join' ? saidBy(object, { blend: JOIN.blend, detail: JOIN.detail }) : saidBy(object, fieldsOf(object))
  const words = [kind === 'join' ? `join (${object.join})` : kind === 'group' ? 'group' : kind === 'light' ? `${object.light} light` : kind === 'camera' ? 'camera' : kind === 'bone' ? 'bone' : object.shape, ...own]
  if (object.material) words.push(`material ${object.material}`)
  words.push(...saidBy(object, PLACE))
  if (object.origin) words.push(`origin ${value(object.origin)}`)
  for (const field of ['modifiers', 'forms', 'skin', 'paint', 'mirror', 'repeat', 'look']) if (object[field] !== undefined) words.push(`${field} ${value(object[field])}`)
  if (object.high) words.push('high-poly')
  if (object.looksOf) words.push(`light version of ${listed(object.looksOf)}`)
  if (object.budget) words.push(`budget ${object.budget}`)
  if (object.hidden) words.push('hidden')
  if (object.locked) words.push('locked')
  const where = box && !isNothing(box) ? `in the scene ${boxSay(box)}` : ''
  const turns = pivot && ['group', 'bone', 'light', 'camera'].includes(kind) ? `${kind === 'group' || kind === 'bone' ? 'turns about' : 'stands at'} ${point(pivot)}` : ''
  return `${object.name}: ${words.join(', ')}${[where, turns].filter(Boolean).map((one) => `; ${one}`).join('')}${object.about ? ` (${clip(object.about, 120)})` : ''}`
}

// outline is a scene, or some objects of it, a line each, what lies in a group under it. where(name) says where one is.
export function outline(objects, where, { depth = 20, most = 300 } = {}) {
  const lines = []
  let left = 0
  const go = (object, deep) => {
    if (lines.length >= most) {
      left += 1
      return
    }
    lines.push(`${'  '.repeat(deep)}- ${lineOf(object, where(object.name))}`)
    if (!object.children?.length) return
    if (deep >= depth) lines.push(`${'  '.repeat(deep + 1)}… ${count(object.children.length, 'object')} in it`)
    else for (const child of object.children) go(child, deep + 1)
  }
  for (const object of objects) go(object, 0)
  if (left) lines.push(`… and ${left} more: read some by name, or less deep`)
  return lines
}

export const jsonOf = (objects) => objects.map((object) => write(object).trimEnd()).join(',\n')

// ---- a model as a whole

export const clipSay = (name, { length, play = 'loop', tracks }) =>
  `${name}: ${plain(length)} s, ${{ loop: 'over and over', once: 'once', swing: 'there and back' }[play]}; moves ${movedSay(Object.entries(tracks)) || 'nothing'}`
// Of a whole skeleton the names are enough.
const movedSay = (tracks) => (tracks.length > 8 ? `${count(tracks.length, 'object')}, with ${count(tracks.flatMap(([, fields]) => Object.values(fields)).reduce((sum, keys) => sum + keys.length, 0), 'key')}: ${listed(tracks.map(([object]) => object), 40)}` : tracks.map(([object, fields]) => `${object} (${Object.entries(fields).map(([field, keys]) => `${field}, ${count(keys.length, 'key')}`).join('; ')})`).join(', '))

// turnsSay are the parameters of something with what each is now.
export const turnsSay = (thing, material) => parametersOf(thing, material).map(({ name, value: now, wrong }) => `${name} ${wrong ? `(broken: ${wrong})` : value(now)}`).join(', ')

export const lookSay = (scene, name) => {
  const users = usersOf(scene, name)
  const { layers, parameters, ...look } = scene.materials[name]
  const words = [...saidBy(look, MATERIAL), ...(layers ? [count(rowsOf(layers).length, 'layer')] : []), ...(parameters ? [`turns ${turnsSay(scene.materials[name], MATERIAL)}`] : [])]
  return `${name}: ${words.join(', ') || 'plain'}; ${users.length ? `on ${listed(users, 8)}` : 'on nothing'}`
}

// broughtSay are the materials that 3D files bring, on whatever has none of the scene: a line each. looksOf(object) gives
// those of an object, by their names.
export function broughtSay(scene, looksOf) {
  const all = new Map()
  walk(scene, (object) => {
    if (object.shape !== 'file' || object.material) return
    for (const [name, look] of Object.entries(looksOf(object) ?? {})) {
      if (look.own) continue // it is frozen, and has that of its object
      const key = look.three ?? `${object.file} ${name}`
      if (!all.has(key)) all.set(key, { name, look, file: object.file, on: [] })
      all.get(key).on.push(object.name)
    }
  })
  return [...all.values()].map(({ name, look: { map, maps, ...look }, file, on }) => `${name} of ${file}: ${[...saidBy(look, MATERIAL), ...(map || maps ? ['with pictures of its own'] : [])].join(', ') || 'plain'}; on ${listed(on, 8)}`)
}

export const worldSay = (world) => `The world: ${Object.entries(aroundOf(world)).map(([key, one]) => `${key} ${one}`).join(', ')}`

// headOf is a model in a line. at is { box, triangles, high }: high are those of high-poly bodies, which are not among triangles.
export function headOf(name, scene, { box, triangles, high } = {}) {
  let objects = 0
  walk(scene, () => void objects++)
  const words = [count(objects, 'object')]
  if (box && !isNothing(box)) words.push(sizeSay(boxSize(box)), `${boxSay(box)}`)
  if (triangles || high) words.push(`${count(triangles, 'triangle')}${high ? `, and ${high} that are high-poly` : ''}`)
  const clips = Object.keys(scene.clips)
  if (clips.length) words.push(`${clips.length === 1 ? 'clip' : 'clips'} ${listed(clips)}`)
  return `${name}${scene.title && slugOf(scene.title) !== name ? ` ${quoted(scene.title)}` : ''}: ${words.join('; ')}`
}

// ---- what the format takes: the guide

// amountSay is what the amount of a ready movement is, and what it is when nobody says.
const amountSay = ({ amount, unit, axis }) =>
  ({ metres: `amount in metres, ${amount} of its size when left out; along ${axis}`, degrees: `amount in degrees, ${amount} when left out; about ${axis}` })[unit] ?? `amount a ${unit}, ${amount} when left out`

const RULE = {
  length: 'metres', count: 'a whole number', angle: 'degrees', part: '0 to 1', factor: 'a number', flag: 'true or false', colour: 'a colour such as #d9a83a',
  text: 'a text', point: '[x, y, z] in metres', turn: '[x, y, z] in degrees', scale: 'one number or [x, y, z]', size: '[width, height, depth]', sheet: '[width, depth]',
  profile: '[[out, up], …]', points: '[[x, y, z], …]', paths: '[[[x, y, z], …], …]', faces: '[[0, 1, 2], …]', path: 'SVG path data or [[x, y], …]', lengths: 'metres, or a list', detail: 'low, normal, high or a number', backdrop: 'a word or a colour',
  offset: 'metres, below 0 the other way', select: 'a choice: see guide mesh', way: 'up, down, left, right, front, back, or [x, y, z]', object: 'the name of an object', spot: 'the name of an object, or [x, y, z] in the scene', names: 'a name, or a list', pair: 'a number, or two', targets: 'a field by its path, or a list',
  section: 'one of these names, or an outline of your own: SVG path data, or [[x, y], …]', span: 'metres, or [width, height, depth]', pieces: '{ a piece: a material, … }', seats: '[[x, y, z, rx, ry, rz], …]', spots: 'a place, or a list of them', counts: 'a whole number, or [across, up]',
} // prettier-ignore

const fieldSay = ([name, { kind, of, from, min, max, most, about, needed, item, fields, by, single }]) => {
  if (by) return `  ${name} (one { ${by}, … }${single ? '' : ' or a list of them'}${needed ? ', needed' : ''}): ${about}`
  if (kind === 'named') return [`  ${name} ({ a name: { ${Object.keys(item).join(', ')} }, … }): ${about}`, ...Object.entries(item).map((one) => `  ${fieldSay(one)}`)].join('\n')
  if (item || fields) return [`  ${name} (${item ? 'a list of ' : ''}{ ${Object.keys(item ?? fields).join(', ')} }${needed ? ', needed' : ''}): ${about}`, ...Object.entries(item ?? fields).map((one) => `  ${fieldSay(one)}`)].join('\n')
  if (kind === 'mix') return `  ${name} ({ a name: a number from ${min} to ${max}, … }, the names being in guide people): ${about}`
  const takes = from && kind !== 'section' ? `${from.join(' | ')}${kind === 'names' ? ', or a list' : ''}` : `${kind === 'turn' && single ? 'degrees, or [x, y, z] of them' : (kind === 'span' && most === 2 ? 'metres, or [width, height]' : (RULE[kind] ?? kind))}${min !== undefined || max !== undefined ? `, ${min !== undefined ? `from ${min}` : ''}${min !== undefined && max !== undefined ? ' ' : ''}${max !== undefined ? `to ${max}` : ''}` : ''}`
  return `  ${name} (${takes}${of === null || of === undefined ? (needed ? '; needed' : '') : `; when left out ${value(of)}`}): ${about}`
}
const partSay = ([name, { about, usual, tags = [], wears = {} }]) =>
  `  ${name} (${usual.map((n) => plain(n * 1000)).join(' x ')}): ${about}${tags.length ? `. pieces: ${tags.map((tag) => `${tag}${wears[tag] ? ` (${wears[tag]})` : ''}`).join(', ')}` : ''}`
const fieldsSay = (fields) => Object.entries(fields).map(fieldSay)
const namesSay = (of) => Object.entries(of).map(([name, { about }]) => `${name} (${about})`).join('; ')
const table = (of) => Object.entries(of).flatMap(([name, { about, fields = {} }]) => [`${name}: ${about}`, ...fieldsSay(fields)])

const changesOf = (group) => [`${KINDS[group]}:`, ...table(Object.fromEntries(Object.entries(CHANGES).filter(([, one]) => one.group === group)))]

// saidOnce is a list of names with what there is to say of each.
const saidOnce = (all) => Object.entries(all).map(([name, about]) => `${name}${about ? ` (${about})` : ''}`).join(', ') // prettier-ignore

export const TOPICS = {
  objects: () => [
    'Metres; x to the right, y up, z to the front, towards who looks at it. The ground is y = 0. Angles in degrees.',
    'An object is JSON: { "name", and "shape" | "light" | "camera": true | nothing for a group, its fields, "position", "rotation", "scale", "material", "children": […] }. Names are unique in a model.',
    'What lies in children is placed from its group: it moves and turns with it. A joint is a group whose own place is the pivot: put the group at the joint, and in it what hangs there.',
    'A shape stands around its own middle. Only what is made of points stands where those are: a lathe, an extrude (its depth goes both ways from z 0), a tube and a mesh. origin puts another point of its box at its position: "bottom" has it stand there.',
    'For every object:',
    ...fieldsSay(PLACE),
    ...fieldsSay(LOOKS),
    ...fieldsSay(HIGH),
    `  origin (${Object.keys(SIDES).join(' | ')}, two of them such as "bottom left", or three numbers from -1 to 1): the point of its box that its position is about, and that it turns about`,
    '  mirror ("x" | "y" | "z", or a list of them): it is there a second time, mirrored across the middle of its group. Both are one object: a change is of both.',
    '  repeat ({ count, offset, turn, grow } for a row, { count, around, angle } for a ring, { places } for any, or a list of them): live copies.',
    ...fieldsSay(REPEAT).map((line) => `  ${line}`),
    '  onto ({ object, side, pattern, … }), in create and add only: sets it on the surface of another, once or many times, turned as the surface is: no place has to be reckoned. guide parts has it.',
    '  look (the name of an object, or [x, y, z]): a camera looks at it, a light shines on it, all else turns its front to it',
    '  modifiers ([{ kind, … }], one after the other): what is done to a shape. guide modifiers lists them.',
    'A body with few faces that stands for a high-poly one in a game says so; the tool light writes all of it, and guide game has the whole way:',
    ...fieldsSay({ looksOf: LIGHTENED.looksOf, budget: LIGHTENED.budget }),
    `  baked: ${LIGHTENED.baked.about}`,
  ],
  shapes: () => ['The shapes and their own fields, all in metres. Every one also takes what guide objects says.', ...table(SHAPES), 'file: a .glb, .gltf or .obj of the project as it is, in one piece. bring with apart, or ungroup later, makes a group of its parts, which are objects like all others then. Their materials come along as those of the scene, with their pictures as files in the folder of the model, but for one with more to it than a material here can say: that stays in the file, and a part shows it for as long as it has none of the scene.', ...fieldsSay(FILE)],
  parts: () => [
    'Ready parts, as one buys them: { "shape": "toggle latch", "size": 0.05, "material": "steel" }. They are made in real metres with round edges, screws and threads, and each has a light body too (detail low). Its back lies at its position, its front looks to +z, its top is up; what goes into the wall behind it goes to -z.',
    'size is its width in metres, or [width, height, depth]; with the width alone the rest follows, but what is long gets longer and no thicker. Say one wherever the thing is not the size that stands here, in millimetres. pieces gives some of it another material, by the names after "pieces": { "pieces": { "grip": "rubber" } }; what is in brackets there it has by itself. count and open are for what says so.',
    ...[...new Set(Object.values(PARTS).map(({ group }) => group))].flatMap((group) => [`${group}:`, ...Object.entries(PARTS).filter(([, one]) => one.group === group).map(partSay)]),
    'onto has an object of create or add stand on the surface of another, and the tool attach does it to one that is there: { "name": "Lid bolts", "shape": "hex bolt", "size": 0.008, "material": "steel", "onto": { "object": "Lid", "side": "top", "pattern": "edges", "inset": 0.015, "spacing": 0.08 } }. All of them are one object, whose copies stand where its repeat says; what it stands on may be made in the same call, before it. It takes:',
    ...fieldsSay(ONTO),
    'What a body runs round or along is a sweep: a frame of steel angle, a seal, a strap, a hose (guide shapes). What belongs on the eight corners of a box: a corner guard with { "side": "front back", "pattern": "corners" }. A part that is not here: build it once as a group with its back at z 0, and set that.',
  ],
  marks: () => [
    'What is written on a thing, as paint on its body: { "kind": "text" | "label" | "decal", "at": [x, y, z], … } for the tool paint. Real things have many of them: what it is called, a number, a data plate with small print, a warning, which side is up, a barcode, a maker.',
    ...table(Object.fromEntries(['text', 'label', 'decal'].map((kind) => [kind, PAINTS[kind]]))),
    `Fonts: ${namesSay(FONTS)}.`,
    `Signs: ${namesSay(EMBLEMS)}.`,
    `Frames of signs: ${namesSay(FRAMES)}.`,
    'On a material whose paint chips off (the worn ones), the tool paint lays them right on that paint ("on": "Paint"): a letter is gone where the paint is, and scratches and dirt go over it. That is what makes them part of the thing.',
    'They are as fine as the texture of the body: with 1,024 on a body of 1 m a pixel is about 2 mm, so capitals of 3 cm are sharp and small print is a grey line, as it is on a photo. What has to be read from near gets a thin plate of its own (the part name plate, or a box 0.5 mm thick, set on with onto), and a texture of 512 for that alone.',
    'Stamped, cast and engraved words are text with height: -0.0008 is punched in, 0.001 is cast on. Letters that stand out as a body of their own are the shape text.',
  ],
  joins: () => [
    'A group with "join" is one body made of what lies in it. Its children stay: change one, and it is joined anew. The tool group makes one of objects that are there.',
    ...table(JOINS),
    ...fieldsSay(JOIN),
    'Cut: the first child is what is cut, all others are taken away from it. Have them reach a little past its surface, or a thin skin stays. A child with a material gives it to the cut. A join with a material of its own is all of that.',
    'With blend the parts melt into one another: limbs into a body, a spout into a pot. Several materials then run from one colour into the other.',
  ],
  modifiers: () => [
    'modifiers is a list; each works on what the one before left, along the shape\'s own axes. A shape, a join and a file take them. guide mesh has those that work on faces, edges and points, guide sculpt the brushes.',
    ...changesOf('whole'),
    ...changesOf('remesh'),
    ...changesOf('unwrap'),
  ],
  mesh: () => [
    'What works on parts of a body stands in its modifiers with all else, and the tool mesh adds to them. Places are told in the body\'s own place, before its origin, position, rotation and scale; the tools mesh, sculpt and probe also take and tell them in the scene.',
    'Each op works on what the one before left. Numbers of faces and points change with every cut, so choose by where things look and lie, by { "tag": "new" }, or by a name that tag gave. A limb: inset a face, circle and extrude { "tag": "new" } with a smaller size, bend or through. A panel: inset with each and a depth below 0, then bevel { "tag": "new", "outline": true }. A mug\'s handle: loopcut the wall into rows, then bridge two of its faces with bow 1. A soft form: a rough cage of four-cornered faces, hold or two loopcuts near what stays crisp, then subdivide. A symmetrical one: work on one half, then mirror.',
    ...changesOf('mesh'),
    'A choice says which faces, edges or points: { "facing": "up" }, { "near": [0, 1, 0], "radius": 0.1 }, a name for a tag, or "all". What it says holds all at once:',
    ...Object.entries(CHOICES).map(([name, { takes, about }]) => `  ${name} (${takes}): ${about}`),
    'forms are what a body can turn into: { "smile": { "value": 0, "modifiers": […] } }, where modifiers only move its points. change keeps what you do not say of one, so { "forms": { "smile": { "value": 1 } } } shows it, and null takes one away. A clip moves how much there is of one: "form smile": [[0, 0], [1, 1]].',
    ...fieldsSay(FORM),
  ],
  sculpt: () => [
    'Strokes push and pull the surface of a body as fingers do clay. The tool sculpt takes them, and looks at what came of them. The shortest one is { "brush": "draw", "at": [0, 0.2, 0.1], "radius": 0.05 }: its height goes by its radius. One that goes along has a "path" of places.',
    'The brushes:',
    ...Object.entries(BRUSHES).map(([name, { about }]) => `  ${name}: ${about}`),
    'stamp presses a picture of the project in, and pattern and the modifier displace take one with file in the place of a pattern. Light goes out by the height and dark stays, or goes in where the ground is grey; what is clear is left alone. A .png of 16 bits is best, one of 8 bits is evened out, .jpg and .webp work as well. A print lies on the surface as a sticker, so nothing is smeared over a round form; the longer side of the picture is as wide as twice the radius. It stands upright, turn turns it, a path has one print after the other. The mesh gets as fine under it as the picture needs: many small prints make it heavy, so for pores and scars strewn all over paint a layer with height instead, and press only what stands out.',
    'keep says what a stroke leaves alone: with keep 0.02 it shapes the form beneath, and all that is smaller than 2 cm, pores, folds, a scar, stays on top of it, as high as it was and turned with it. So a nose can still be moved once the skin is done. Where the form is drawn out its detail is too: the further a grab goes for its radius, the longer a round bolt becomes. It goes with every brush that shapes a form, on any mesh, and adds no points. A brush should be wider than keep. The tool shows with without how the body is when that detail is left out.',
    'The patterns, of the brush pattern and of the modifier displace:',
    ...Object.entries(PATTERNS).map(([name, { about }]) => `  ${name}: ${about}`),
    'How to go about it: begin with a body that has about the form, a ball or a soft join of a few. Have remesh give it an even mesh, with edges a quarter as long as the narrowest brush, or say detail with a stroke, which makes the mesh finer under it alone. First the large forms with wide strokes (grab, draw, clay), then smaller ones and creases, each some three times as narrow as before, stamps and patterns last. To change a large form after that, say keep. Look after every few strokes. Take the last ones back rather than mend them with more. smooth between the steps, with the width of what it is to even out. mirror does both sides at once.',
    'Places are told in the body\'s own place, as its modifiers have them; the tool sculpt takes them as they are in the scene, unless it is told places "body". They need not be on the surface, only nearer to it than the radius. mirror goes by the body\'s own axes.',
    ...changesOf('sculpt'),
  ],
  people: () => [
    'Something living begins with the shape person, and not with a ball: a head, a bust, a figure, a hand or a foot with real anatomy, lids with a thickness, ears with a rim and a hollow, rows of faces that go round the eyes and the mouth, and a place for a texture. It goes from any human being to a creature that was one. Its front looks to +z, and its left is x above 0: who looks at its face has its left ear on the right of the picture, and the view right shows its left side.',
    'A whole one is three objects and a material each: { "name": "Head", "shape": "person", "age": 70, "detail": 3, "material": "old skin" }, { "name": "Eyes", "shape": "eyes", "of": "Head", "iris": "#6f8a5a" } and, where its mouth is open, { "name": "Teeth", "shape": "teeth", "of": "Head" }. Eyes and teeth find their place behind its lids and lips by themselves, also where the head moves, and need no position. Where the gums show through thin cheeks ("cheeks full" far below 0) or beside a mouth drawn wide, give the teeth a `wide` of 0.8. Behind thin lips the rows go back by themselves; a `position` does nothing to them. Where check says that gums stick out through a lip, give fuller lips, or less grin and sneer. The eyes have wet rims along the lids, whose colour is `rims`. The skins colour the inside of the mouth by themselves.',
    'Give it a character before you touch a brush: five to fifteen forms, some of them strong, a face that does something, folds, moles. A head with all its forms at 0 is nobody. What makes a creature is far from human and goes together: two or three forms that say who it is go on to 3 or 4, and the others stay within 1.5. Where all of them are strong, cheeks, nose and lips swell into one another like dough, and skin goes through skin, which shows as black holes: check names those places. To change some of them later, say only those to change: form, face and folds keep what you do not name, and null takes one away. What shows from a distance first are the outline, the ears, the nose, the chin and the eyes; then the folds; then the skin.',
    `form, how much there is of each, from -1 to 1 within what people have, and up to 4 where it is to be no human being: ${saidOnce(FORMS)}`,
    `face, what it does, from 0 to 1, several at once: ${saidOnce(DOES)}`,
    `folds, how deep they are, from 0 to 2.5: ${saidOnce(Object.fromEntries(Object.entries(FOLDS).map(([name, { about }]) => [name, about])))}. Those that you do not name are as its age and its face have them. They need detail 2, and 3 from near. Somebody old, or a creature, has most of them at 1.2 to 2, and never all alike: two deep ones that one sees from across the room, the rest shallower. Skin in life has lines in groups: make more of them by hand beside those that are there, five to eight close together over the brows, three or four under an eye and beside the mouth, each of another length and depth, with crease strokes as wide as 0.002 to 0.004.`,
    `descent, in parts: ${Object.keys(WHO).join(', ')}.`,
    `Places have names, which the tools take instead of [x, y, z]: sculpt and brush ("at": "left brow", "path": ["left inner brow", "left brow", "left outer brow"]), look (at), probe (at), attach and onto (at), place (to), and near in a choice of mesh. With several persons say "left brow of Head". In the middle: ${Object.keys(MIDDLE).join(', ')}. With left or right before them: eye, ${Object.keys(SIDED).join(', ')}. A part has those that are on it.`,
    `Regions are marks on it, which a mask takes ({ "by": "mark", "name": "ears" }) and a brush too (mask): ${saidOnce(Object.fromEntries(Object.entries(MARKED).map(([name, { about }]) => [name, about])))}.`,
    'Skins are ready materials with such masks: human skin, dark skin, old skin, green skin, grey skin. The tool texture turns their knobs, { "base": "green skin", "turn": { "Skin": "#8f9657", "Ruddy": 0.8 } }: Skin, Blood, Round the eyes, Lips and Moles are colours, and Ruddy, Spots, Coarse and Shine numbers from 0 to 1. So every other colour is a skin. Skin is how it looks in full light, and that is light, also of a creature: below about #707848 it shines more than it is lit, and looks like wet rubber. A head that is shown by itself gets its pores from its light version: say size: 4096 there, in light, and leave the skin of the sculpt as it is, where that much takes minutes and shows no better. Its wrinkles, grain, spots and dark hollows are in it: do not paint patches of a second colour over a face, which look like camouflage and hide its forms. Red, brown or grey belongs to ears, nose, lids and lips alone. Skin that is green or grey stays calm: what is red shows through where it is thin, and not in patches all over. Light goes into them (scattering), so ears, nose and lids glow where a light is behind them.',
    'A figure wears a plain suit, the piece "suit", with a material of its own. Dress it with objects over that: a cloak from a sheet with cloth, plates with attach. rig gives it bones.',
    'Leave out hair, fur, brows and whiskers: thin tubes look like wire. What is bald is so on purpose, with folds and spots on its scalp.',
    'Then work on it by hand: sculpt with keep shapes the large form and leaves the folds on it, clay and crease deepen what you want to see: the fold from the wing of the nose past the corner of the mouth, the cheek that the smile lifts against the lower lid, the hollow under the cheek bone. Where a cheek bone hangs over the cheek, go round it, or the stroke pushes skin through it. Then paint adds scars, dirt and paint. Each stroke with keep takes some seconds on a head of detail 2, and four times as long with 3: do the large forms with 2 and set 3 at the end, and say no more than about ten such strokes in a call. Where a call runs out of its time the work may be done all the same: look before you say it again. Say strokes for one side with mirror "x", and give each side something of its own at the end: uneven already has them differ a little. The rim of a cut or a notch becomes flesh with the sculpt brush smooth along it, { "brush": "smooth", "detail": 0.0012, "through": true }, and not with the changes finer and smooth, which tear it. A tusk or horn needs a swelling of skin about its foot, or it looks stuck on.',
    'For a game: light makes the version with few faces as for everything else, and it keeps the rows of faces round eyes and mouth. Eyes and teeth stay objects of their own, so that they can move. Their colours lie on their points, so the eyes of detail 0 have a blurred iris: take it only for somebody who is never seen from near.',
    'A tested one, in one call of add: { "objects": [{ "name": "Count", "shape": "person", "age": 52, "feminine": 0.2, "detail": 3, "weight": -0.8, "material": "grey skin", "form": { "ears pointed": 1, "ears large": 0.6, "nose hooked": 1, "nose long": 0.7, "cheek bones": 1, "cheeks full": -1, "chin pointed": 0.8, "brows slanted": 0.8, "brow ridge": 0.5, "eyes forward": -0.6, "forehead tall": 0.7 }, "face": { "sneer": 0.5, "lips apart": 0.6, "brows down": 0.4 }, "folds": { "smile": 1.2, "forehead": 0.5 } }, { "name": "Eyes of Count", "shape": "eyes", "of": "Count", "iris": "#b3261e", "veins": 0.8 }, { "name": "Teeth of Count", "shape": "teeth", "of": "Count", "pointed": 0.8 }] }, and world with { "light": "dark" }.',
    ...fieldsSay(SHAPES.person.fields),
    'eyes:',
    ...fieldsSay(SHAPES.eyes.fields),
    'teeth:',
    ...fieldsSay(SHAPES.teeth.fields),
  ],
  flow: () => [
    'A sculpt of a million faces becomes a body for a game by a light mesh over it. The tool flow makes one: { "object": "Head high", "faces": 3000, "mirror": "x", "lines": […] }. It is a body of its own, { "shape": "mesh", "modifiers": [{ "kind": "flow", "over": "Head high", … }] }, and is made anew when the sculpt is another. Without over the change flow gives a body itself such a mesh. guide modifiers has its fields.',
    'By itself it has long rows of faces with four corners along the form, small ones where the form is small. Lines say what it cannot know: where something will bend, open or shut, and what belongs together. Say few, and only such:',
    '  a head that speaks: about each eye a closed path along the rim of its lids, and a second one a little further out. Where the lids are cut open, probe tells that rim: { "object", "select": { "tag": what the cut was named, "outline": true }, "as": "edges" }. Of an eye that is shut, or one with the skin, { "round": the eye, "radius", "rings": 3 }. Then a path round the lips, closed or from the middle to the middle with mirror, with a second one a face further out, a path from beside the nose round the mouth to the chin, and { "ring" } round the neck',
    '  a body that moves: { "ring" } at each joint, and one on each side of it a face or two away: elbow, knee, wrist, ankle, neck, waist. Three rings let it bend without a kink. At a shoulder and a hip a closed path as an armhole and a leg of trunks have it',
    '  a machine: { "sharp": 40 } keeps its edges, also those of a sculpt that came from a file; paths where two panels meet',
    'Places need only be near the surface: probe says where an eye or a wrist is. Two lines need room for a face between them, or both cannot be followed: fewer lines, or more faces. Of the same on both sides say one, with mirror.',
    'How many faces, in triangles: a thing in the hand of a player 2000 to 10000, a figure of a crowd 3000 to 8000, a hero 15000 to 60000, of which a third to half is its head and hands (dense). One face is two triangles. Begin with fewer than you think; what is finer than a face goes into the bumps on its picture.',
    'Look at the answer: points with three or five edges belong on flat and still places, and not on a joint, an eyelid or a lip. Where one lies badly draw a line through that place, or move a ring a little. Where the sculpt lies too far off, dense there, or a line along the form that it misses.',
    'By hand it goes with the tool mesh: lay puts a quad, a strip, a ring or a patch on the sculpt and joins it to what is there, and with alone it begins a mesh; move, slide and relax with "on": the sculpt have points stay on it. extrude with "what": "edges", an open rim and "on" lets the next row of faces go on from there, which is how one band goes round another with as many faces. Say mirror with a piece of lay, with that extrude and with relax, and the other side is the same to the last bit, with what lies in the middle at 0: lay and pull only one side then. relax may come as often as you like: open rims keep their form, their points only spread along them. A mouth or an eye that is cut out: delete those faces of the light body, and lay others. Say which by where they lie, { "near": [x, y, z], "radius": … } or several of those in any, and not by their numbers: a mesh along lines is made anew with each line and each change of the sculpt, and its numbers are others then. To lay all of it, begin with { "shape": "mesh", "points": [], "faces": [] }. A person does the same in the page, with Draw the edge flow… and Lay faces, and it is the same text: what is there may be theirs, so add to it.',
    'After it: unwrap, and what the sculpt looks like baked onto it.',
  ],
  bones: () => [
    'A bone is a group with a tip: { "name": "Upper arm", "bone": [0, -0.3, 0], "position": […], "children": [ the next bone ] }. It turns about its own place, and a clip moves it as any other object. What lies in it goes along as it is; a body with a skin bends with its bones, wherever it lies itself.',
    'The tool rig makes all of this. It finds the joints by the form of the body, which stands upright and looks to +z of its group, arms off the trunk and legs apart; arms 30 to 60 degrees out are best. Give a body that bends enough points at its joints: remesh or subdivide comes before the skin, and the limbs melt into the trunk with a join or blend.',
    'Ready skeletons, whose bones all stand unturned at rest: about x, below 0 brings what hangs down to the front and above 0 to the back (a knee bends by + about x); about y turns to the side; about z, + raises a left arm and - a right one.',
    ...Object.entries(SKELETONS).map(([name, { about, bones }]) => `  ${name} (${about}): ${bones.filter(([one]) => !one.startsWith('Right')).map(([one]) => one).join(', ')}${bones.some(([one]) => one.startsWith('Right')) ? '; Right as Left' : ''}`),
    '  with fingers: "Left thumb 1" to 3, index, middle, ring, little. A tail is Tail 1, Tail 2 and on.',
    'The names are those of the humanoids of Unity, Godot and VRM, in words, so that what maps names there finds them as a rule. What another program made works as well: motion knows the names of Mixamo, Unreal and Rigify.',
    'What a bone does by itself, after what a clip says of it:',
    ...fieldsSay(BONE),
    'skin, on a body:',
    ...fieldsSay(SKIN),
    'When a part goes along with the wrong bone: look at it with rig { "show": bone }; strength for the whole of a bone, adjust for a place, rigid for a helmet or teeth, without for a bone that is to hold nothing.',
  ],
  materials: () => [
    'An object\'s material is a name of the scene, a ready one, a colour, or a look of its own: { "name", "color", "roughness", … }, also from another: { "base": "oak", "color": "#8a5a33" }. One with none has that of its group. That of a join is on all of it, whatever its parts have.',
    ...fieldsSay(MATERIAL),
    'Ready ones:',
    ...Object.entries(GROUPS).map(([group, names]) => `  ${group}: ${names.join(', ')}`),
    'Bare metal has metalness 1 and shows what is around it. Glass has transmission 1 and a thickness.',
  ],
  textures: () => [
    'A material has a texture when it has layers: a list from the lowest up, each { "kind", … } with the fields of its kind and those that every layer takes. The tool texture makes one, best from a ready material with base. Patterns run through the body in its own place, all lengths in metres as of the real thing: no seams, nothing to unwrap. scale on the material makes all of them larger or smaller at once: 0.1 for a toy.',
    'Every layer takes:',
    ...fieldsSay(NAMED),
    ...fieldsSay(LAYER),
    'The kinds of layers:',
    ...table(LAYERS),
    'A mask says where a layer is: { "by", … }, or a list of them that work together. Every one takes:',
    ...fieldsSay(MASK),
    ...table(MASKS),
    'What a formula can say, as a layer or as a mask { "by": "formula", "formula": "smooth(0.5, 0.7, noise(x*6, y*2, z*6)) * (1 - hollow)" }:',
    ...SAYS.map((one) => `  ${one}`),
    'Layers that belong together are a group: { "kind": "group", "name": "Rust", "layers": […] }, with one mask, opacity and blend for all of them. Give layers names: a parameter, a mask that is painted for one body and the tools find them by these.',
    'parameters say what somebody turns of a material, of a group or of a mask from the shelf: { "Wear": { "about": "how far the paint is gone", "sets": { "at": "Paint/mask/1/from", "low": 0.9, "high": 0.2 } } }. at is a field of the material ("roughness"), or the name of a layer and its field ("Rust/opacity"), or the number of one of its masks and its field; of a mask on the shelf "mask/1/from". low and high are what 0 and 1 stand for; without them it takes what the field takes. A list turns several at once. guide smart says how a good one is made.',
    'Worn paint, for one: bare metal on the material (color, metalness 1), over it a fill in the colour of the paint with metalness 0 and { "by": "edges", "invert": true, "ragged": 0.7 }, then rust with { "by": "relief", "invert": true }, dirt with { "by": "hollows" }.',
    `Paint is on one body, over its material: "paint": { "layers": […], "size" } on the object, which the tool paint adds to. It takes all of these layers, also with "select" (a choice of faces: guide mesh), and besides, with places in the body's own place:`,
    ...table(Object.fromEntries(['strokes', 'clone', 'smudge', 'blur', 'sharpen', 'stroke'].map((kind) => [kind, PAINTS[kind]]))),
    'Words, numbers, labels, signs and pictures in one place are kinds of it too: text, label and decal. guide marks has them.',
    'A tip of a stroke is the name of a form, or:',
    ...fieldsSay(TIP),
    'and masks by:',
    ...table(Object.fromEntries(['strokes', 'select', 'near', 'stroke'].map((by) => [by, PLACED[by]]))),
    'A material is on many bodies. What is painted on one of its layers for one body alone stands with that body, as "masks" beside its "layers":',
    fieldSay(['masks', PAINT.masks]),
    'The texture of the largest body that has a material is as many pixels wide as its size says, 1024 when left out, and smaller bodies get as many to a metre: what is finer than one of them does not show. Small things alone never get more than twice as many to a metre as the main body would: paint with a size of its own gives one of them more. Say 2048 on the material of the main body when it is to be seen from near, and let the others be: each material at 2048 is painted for minutes. For a ground or a wall say tile: one square of so many metres that goes on into itself; masks by the form of the body do not work with it.',
    'Pictures of the project go on a body by its own places for them: map, normalMap, roughnessMap, metalnessMap, occlusionMap, emissiveMap, heightMap, opacityMap of the material, with repeat, offset and turn. Shapes have such places; the change unwrap gives any body good ones. A layer of the kind picture needs none.',
    'Export writes every texture into the .glb. With for, export and bake write them as pictures for Unity, Unreal, Godot, glTF or the web; bake without it as pictures of the project, which a plain material of the model uses then.',
  ],
  world: () => ['The light all around, the ground and what is behind.', ...fieldsSay(WORLD), 'A lamp of the scene shows its pool of light with ground "floor", and strength about 0.4.', 'light "dark" alone is enough for a picture to show: it brings the concrete and its wall along, and what is round, worn or of metal looks best in it. A light says how others see the model in the app and in pictures; a .glb goes without it.'],
  lights: () => [
    'A light is an object: { "light": "point" | "spot" | "sun" }. A spot and a sun shine down (along -y) until they are turned, or look at something.',
    ...table(LIGHTS),
    ...fieldsSay(LIGHT),
    'A light inside a body lights nothing beyond it, unless that glows or is clear: give a bulb a material with emissive.',
  ],
  cameras: () => ['{ "camera": true, "position", "look": the name of what it looks at }. It looks along its -z. look and export take its name as a view. A close view with blur 0.3 to 0.5 looks as a camera takes it: what is off its focus is soft.', ...fieldsSay(CAMERA)],
  movement: () => [
    'A clip is { length, play, tracks: { object: { position | rotation | scale | "form smile" | reach | aim: [[time, value, ease], …] } } }: the value at a time in seconds, in the object\'s group, as its own field has it. play is loop, once or swing (there and back).',
    'Between keys it runs smoothly. An ease says how it goes from its key to the next:',
    ...Object.entries(EASES).map(([name, one]) => `  ${name}: ${one.about ?? one.label ?? ''}`.trimEnd()),
    '  or the four numbers of a curve, as CSS has them: [0.3, 0, 0.2, 1]',
    'What turns has to be a group that stands at the joint, or a shape whose origin is there. A loop ends as it began. A full turn goes to 360, linear.',
    'Ready movements, for the tool motion:',
    ...Object.entries(MOTIONS).map(([name, one]) => `  ${name}: ${one.about}; ${amountSay(one)}, ${one.count} in the length`),
    'Of a skeleton, about as large as it is; amount 1 is as usual:',
    ...Object.entries(ACTS).map(([name, { about, takes }]) => `  ${name}: ${about}${takes.length ? `; takes ${takes.join(', ')}` : ''}`),
    ...Object.entries(FACES).map(([name, { about }]) => `  ${name}: ${about}`),
    'One goes over another with the same clip and bones: walk, then wave with bones ["right arm"], or talk. bones takes names and these words:',
    `  ${Object.keys(REGIONS).join(', ')}`,
    'Whoever walks stays in its place, as games want it, and the answer says how fast the ground goes by. travel has it go ahead.',
    'Poses, for the tool animate: poses [[0, { "Left upper arm": { "by": [0, 0, 80] }, "Left lower arm": { "by": [-40, 0, 0] } }], [0.5, …]]. by is a turn from how the bone stands at rest, against the bone it hangs on. A bone that a pose does not say goes on to the next pose that says it; null is how it stands at rest. To close a loop, copy [{ "from": 0, "to": its length }].',
  ],
}
