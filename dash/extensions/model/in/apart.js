// apart.js: a 3D file taken apart into objects. Every part that the file has a name for becomes one, in the groups of the
// file and turning about its own joint, its lights and cameras too, and the file's movements become clips of them. The
// bodies stay in the file: an object says which part of it is its own.
import { hexOf } from '../doc/fields.js'
import { update } from '../doc/edit.js'
import { baseOf, slugOf, titleOf } from '../doc/library.js'
import { CAMERA, EMPTY, LIGHT, MOST, cleanName, find, freshName, namesOf } from '../doc/scene.js'
import { take } from '../doc/take.js'
import { settled } from '../geo/build.js'
import { SAME, boxOf, boxSize, clamp, inverse, isNothing, matrixOf, partsOf as valuesOf, product, round, rounded, seatOf, turnOf } from '../geo/vec.js'
import { Box3, Vector3 } from '../vendor/three.js'
import { formsAs, jointsOf, tipOf } from './flesh.js'
import { PICTURES, isThing, namedIn, paintOf, partsOf } from './files.js'
import { LOOKED, MANY, clipsOf } from './moves.js'

// A light of a file shines along its -z, and ours down.
const DOWN = matrixOf([0, 0, 0], turnOf([90, 0, 0]), [1, 1, 1])

// treeOf are the parts of a file, or of one part of it, each with those that lie in it: { root, all }. A part is
// { node, part, up, inside, meshes, light, camera }: meshes are its own body, and the last two are there when it is one.
function treeOf(file, part) {
  const named = new Map(namedIn(file).map((one) => [one.node, one.name]))
  const top = part === null ? file.three : (file.parts ??= partsOf(file)).find((one) => one.name === part)?.node
  if (!top) throw new Error(`there is no part called ${part} in the file`)
  const root = { node: top, part, inside: [], meshes: [] }
  const all = []
  const look = (node, into) => {
    let own = into
    if (node !== top && named.has(node) && isSomething(node)) {
      own = { node, part: named.get(node), up: into, inside: [], meshes: [] }
      into.inside.push(own)
      all.push(own)
    }
    if (node.isMesh && node.geometry.attributes.position) own.meshes.push(node)
    if (node.isLight && !own.light) own.light = node
    if (node.isCamera && !own.camera) own.camera = node
    for (const child of node.children) look(child, own)
  }
  look(top, root)
  return { root, all }
}

// bends says whether a file has bones.
export function bends({ three }) {
  let has = false
  three?.traverse((node) => (has ||= Boolean(node.isBone)))
  return has
}

// splits says whether there is something to take apart in a file, or in a part of it: several things, or a movement.
export function splits(file, part = null) {
  file.splits ??= new Map()
  if (!file.splits.has(part)) {
    const { root, all } = treeOf(file, part)
    const things = [root, ...all].reduce((sum, one) => sum + Boolean(one.meshes.length) + Boolean(one.light) + Boolean(one.camera), 0)
    file.splits.set(part, things > 1 || all.some(({ node }) => node.isBone) || (part === null && file.clips.length > 0 && all.length > 0))
  }
  return file.splits.get(part)
}

// apart takes a file apart, or a part of it: { objects, materials, clips, count, left }. name is what a body is called that
// the file has no name for, and most how much its movements may be. With dress, what the parts are made of comes along as
// materials of the scene, as far as those can say it; material is what they are all made of instead. count says how many
// parts came of it. left are the things in it that Model has nothing for. into is the folder that the pictures of those
// materials go into: files are they, [path, bytes] each. Without a folder what has pictures stays in the file.
export function apart(file, path, { part = null, name = 'Body', most = MANY, dress = false, material, into = null } = {}) {
  file.three.updateMatrixWorld(true)
  const { root, all } = treeOf(file, part)
  const size = all.some(({ node }) => node.isBone) ? Math.max(...new Box3().setFromObject(file.three).getSize(new Vector3()).toArray(), 1e-6) : 1
  const bodies = new Set((file.parts ??= partsOf(file)).map((one) => one.name))

  // ---- each of them as an object

  const left = new Set()
  const used = new Set()
  const fresh = (wanted) => {
    const own = freshName(used, cleanName(wanted) || 'Part')
    used.add(own)
    return own
  }
  for (const one of all) one.name = fresh(one.part)
  // A body keeps the meshes it is made of until all is settled: see dressed.
  const insideOf = (one) => [...one.meshes, ...one.inside.flatMap(insideOf)]
  const body = (one, meshes = insideOf(one)) => ({ shape: 'file', file: path, ...(one.part === null ? {} : { part: one.part }), ...bending(one, meshes), meshes })
  // bending is what of a body its file bends: the bones it holds on to, where all of them come along, and its forms.
  const bending = (one, meshes) => {
    const { nodes } = jointsOf(meshes)
    const bones = nodes.map((node) => all.find((it) => it.node === node && !it.gone)?.name)
    const forms = formsAs(meshes)
    Object.assign(one, { own: meshes, forms })
    const comes = nodes.length > 0 && !bones.includes(undefined)
    if (nodes.length && !comes) left.add('bones and the skin on them')
    return { ...(comes ? { skin: { from: 'file', bones } } : {}), ...(forms ? { forms } : {}) }
  }
  // holds are the things that a part is itself: its body, a light, a camera.
  const holds = (one) => [
    ...(one.meshes.length ? [{ word: 'body', object: { ...body(one, one.meshes), ...(one.inside.length ? { alone: true } : {}) } }] : []),
    ...(one.light ? [{ word: 'light', object: lightOf(one.light), after: product(from(one.node, one.light), DOWN) }] : []),
    ...(one.camera ? [{ word: 'camera', object: { camera: true, fov: clamp(one.camera.fov ?? CAMERA.fov.of, CAMERA.fov.min, CAMERA.fov.max) }, after: from(one.node, one.camera) }] : []),
  ]
  // objectOf is a part as an object, or null for one that leans in the group it lies in, which nothing here tells.
  const objectOf = (one) => {
    const own = holds(one)
    if (own.length === 1 && !one.inside.length && !one.node.isBone) {
      one.after = own[0].after ?? SAME
      one.place = placeIn(one)
      return one.place && { name: one.name, ...own[0].object, ...one.place }
    }
    one.after = SAME
    one.place = placeIn(one)
    if (one.node.isBone) return bone(one)
    if (!one.place) return null
    const children = one.inside.map(objectOf)
    if (children.includes(null)) return whole(one)
    return { name: one.name, ...one.place, children: [...others(one, (word) => `${one.name} ${word}`), ...children] }
  }
  // bone is one with all that hangs on it. None is left out: where one leans in what it lies in, it stands as near to that as
  // a place, a turn and a size say it.
  const bone = (one) => {
    one.place ??= nearly(one)
    const children = one.inside.map((it) => {
      const own = objectOf(it)
      if (own) return own
      it.place ??= nearly(it)
      return whole(it)
    })
    return { name: one.name, bone: tipOf(one.node, size), ...one.place, children: [...others(one, (word) => `${one.name} ${word}`), ...children] }
  }
  // whole is a part that stays in one piece, with all that lies in it.
  const whole = (one) => {
    const gone = (it) => it.inside.forEach((each) => ((each.gone = true), gone(each)))
    gone(one)
    return { name: one.name, ...(bodies.has(one.part) ? body(one) : { children: [] }), ...one.place }
  }
  // What has no name of its own goes by that of the file.
  const others = (one, called) => holds(one).map((it) => {
    const own = fresh(called(it.word))
    if (it.word === 'body') one.body = own
    return { name: own, ...it.object, ...(it.after ? seatOf(it.after, 6) : {}) }
  })
  let objects = all.length < MOST.objects / 2 ? root.inside.map(objectOf) : [null]
  if (objects.includes(null) || !objects.length) {
    for (const one of all) one.gone = true
    used.clear()
    objects = [{ name: (root.body = fresh(name)), ...body(root) }]
  } else objects = [...others(root, (word) => (word === 'body' ? name : `${name} ${word}`)), ...objects]

  // ---- and what each is made of

  const materials = {}
  const paints = new Map() // a name in the file and what goes by it -> its name in the scene
  const files = new Map() // a picture of the file -> [path, bytes]
  const pathOf = (picture) => {
    if (!files.has(picture)) {
      const taken = new Set([...files.values()].map(([one]) => one))
      const own = `${into}/textures/${slugOf(picture.name) || 'picture'}`
      let to = `${own}.${PICTURES[picture.mime]}`
      for (let i = 2; taken.has(to); i++) to = `${own}-${i}.${PICTURES[picture.mime]}`
      files.set(picture, [to, picture.bytes])
    }
    return files.get(picture)[0]
  }
  const paintFor = (meshes) => {
    const paint = !material && dress && paintOf(file, meshes)
    if (!paint || (paint.pictures && !into)) return material
    const look = { ...paint.look, ...Object.fromEntries(Object.entries(paint.pictures ?? {}).map(([field, picture]) => [field, pathOf(picture)])) }
    const key = JSON.stringify([paint.name, look])
    if (!paints.has(key)) {
      const own = freshName(new Set(Object.keys(materials)), paint.name)
      paints.set(key, own)
      materials[own] = look
    }
    return paints.get(key)
  }
  const there = new Set(all.filter((one) => !one.gone).map((one) => one.name))
  const dressed = ({ meshes, children, ...object }) => {
    const own = meshes && paintFor(meshes)
    // Some of its bones may have gone in a part that stays in one piece.
    if (object.skin?.bones.some((bone) => !there.has(bone))) {
      delete object.skin
      left.add('bones and the skin on them')
    }
    return { ...object, ...(own ? { material: own } : {}), ...(children ? { children: children.map(dressed) } : {}) }
  }
  objects = objects.map(dressed)

  const parts = all.filter((one) => !one.gone)
  const bones = parts.filter(({ node }) => node.isBone).length
  const { clips, coarse } = clipsOf(file, parts, most, [root, ...parts])
  return { objects, materials, files: [...files.values()], clips, count: Math.max(1, parts.length - bones), bones, left: [...left, ...leftOf(root.node), ...file.left, ...(coarse ? ['the finer part of its movements'] : [])] }
}

// sceneOf is a file as a scene of its parts, to be looked at: { scene, count, left, box }. A file may reach below where a
// model has its ground: the scene's floor is where its own is. With dress, its materials are the scene's: see apart.
export async function sceneOf(shelf, path, { most = LOOKED, dress = false, into = null } = {}) {
  const file = await shelf.open(path)
  const { objects, materials, files, clips, count, left } = apart(file, path, { name: titleOf(path), most, dress, into })
  const { min, max } = new Box3().setFromObject(file.three, true)
  const box = { min: min.toArray(), max: max.toArray() }
  return { scene: { ...take(EMPTY, { objects, materials, clips }).scene, floor: isNothing(box) ? 0 : Math.min(0, box.min[1]) }, files, count, left, box }
}

// modelFrom is a file as the scene that a new model begins as: of a size that things have, and standing on the ground. into
// is the folder of that model, for the pictures of its materials: files are they.
export async function modelFrom(shelf, path, into = null) {
  const { scene: { floor, ...scene }, files, count, left, box } = await sceneOf(shelf, path, { most: MANY, dress: true, into }) // prettier-ignore
  const size = isNothing(box) ? 1 : Math.max(...boxSize(box))
  const k = isThing(size) ? 1 : Number((1 / size).toPrecision(6))
  const up = -floor > size * 0.002 ? round(-floor * k, 5) : 0
  if (k === 1 && !up) return { scene, files, count, left }
  // One thing is lifted and sized itself, unless a movement says where it is. Several are in a group for it.
  const [first, ...others] = scene.objects
  if (!others.length && !Object.values(scene.clips).some(({ tracks }) => tracks[first.name])) {
    const [x, y, z] = (first.position ?? [0, 0, 0]).map((n) => n * k)
    const sized = [first.scale ?? [1, 1, 1]].flat().map((n) => Number((n * k).toPrecision(6)))
    return { scene: { ...scene, objects: [{ ...first, position: rounded([x, y + up, z], 5), ...(k === 1 ? {} : { scale: sized.length === 1 ? sized[0] : sized }) }] }, files, count, left }
  }
  const name = freshName(namesOf(scene), cleanName(titleOf(path)) || 'Model')
  const whole = { name, ...(up ? { position: [0, up, 0] } : {}), ...(k === 1 ? {} : { scale: [k, k, k] }), children: scene.objects }
  return { scene: { ...scene, objects: [whole] }, files, count, left }
}

// unpack makes a group of an object that stands for a file, with the file's parts in it: { scene, names, clips, looks,
// files, left }. into is the folder of the model: see apart. The movements that come along go on in the scene's clips of the same names. looks are the materials that are new
// in the scene: an object that had one of its own gives that to its parts instead.
export async function unpack(shelf, scene, name, into = null) {
  const { shape: _, file, part = null, alone, size, origin, ...rest } = find(scene, name).object
  const open = await shelf.open(file)
  if (alone || !splits(open, part)) throw new Error(`${part ?? baseOf(file)} is all one piece: there are no parts in it to take apart`)
  const got = apart(open, file, { part, name, dress: true, material: rest.material, into })
  let { objects } = got
  if (size || origin) {
    // It was made as large as somebody said, and set on a side of it: so are its parts, together.
    const { positions } = await shelf.load(file, part)
    const k = size ? size / (Math.max(...boxSize(boxOf(positions))) || 1) : 1
    const { shift } = settled({ positions: positions.map((n) => n * k) }, origin)
    objects = [{ name: `${name} parts`, position: rounded(shift, 6), scale: round(k, 6), children: objects }]
  }
  const { materials, files, clips, left } = got
  const made = take(update(scene, name, () => ({ ...rest, children: [] })), { objects, materials, clips }, { where: { into: name } })
  const looks = Object.keys(made.scene.materials).filter((one) => !scene.materials[one])
  return { scene: made.scene, names: made.objects.map((one) => one.name), clips: Object.keys(clips), looks, files, left }
}

const isSomething = (node) => {
  let is = false
  node.traverse((one) => void (is ||= Boolean((one.isMesh && one.geometry.attributes.position) || one.isLight || one.isCamera || one.isBone)))
  return is
}

function lightOf(light) {
  const kind = light.isSpotLight ? 'spot' : light.isDirectionalLight ? 'sun' : 'point'
  return {
    light: kind,
    color: hexOf(light.color.getHex()),
    intensity: clamp(light.intensity, 0, LIGHT.intensity.max),
    ...(light.distance ? { distance: light.distance } : {}),
    ...(kind === 'spot' ? { angle: clamp((light.angle * 360) / Math.PI, LIGHT.angle.min, LIGHT.angle.max), soft: clamp(light.penumbra, 0, 1) } : {}),
  }
}

// leftOf says what of a file is left out.
function leftOf(top) {
  const left = new Set()
  top.traverse((one) => {
    if (one.isPoints || one.isLine) left.add('points and lines')
  })
  return [...left]
}

// ---- where a part is -----------------------------------------------------------------------------------------

// from is the way from a node to one that lies in it.
const from = (node, to) => product(inverse(node.matrixWorld.elements) ?? SAME, to.matrixWorld.elements)

// placeIn is where a part is now in the one that it lies in, or null where no place, turn and size say it.
function placeIn(one) {
  const back = inverse(one.up.node.matrixWorld.elements)
  if (!back) return null
  const matrix = product(product(back, one.node.matrixWorld.elements), one.after)
  const { position, turn, scale } = valuesOf(matrix)
  const again = matrixOf(position, turn, scale)
  const large = Math.max(...scale.map(Math.abs))
  return large && again.every((n, i) => Math.abs(n - matrix[i]) < large * 1e-3) ? seatOf(matrix, 6) : null
}

const nearly = (one) => seatOf(product(product(inverse(one.up.node.matrixWorld.elements) ?? SAME, one.node.matrixWorld.elements), one.after ?? SAME), 6)
