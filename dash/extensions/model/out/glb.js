// glb.js: a scene as a .glb file, which browsers, phones, game engines and modellers read: its objects with their
// names and groups, materials, lights, cameras, and every clip as an animation. Copies share one mesh. It is glTF 2.0,
// with these extensions where a material or a light needs them, all of the Khronos Group's own.
import { baked } from '../anim/clip.js'
import { filled } from '../doc/fields.js'
import { MAPS, MATERIAL, PLAIN, THROUGH, glowOf, linear } from '../doc/looks.js'
import { isBrought, isOff } from '../doc/pair.js'
import { saidIn } from '../doc/refs.js'
import { isBaked, stemOf } from '../doc/library.js'
import { CAMERA, LIGHT, find, kindOf } from '../doc/scene.js'
import { bodyIn, copiesOf, localOf, placed } from '../geo/build.js'
import { RAD, SAME, aimed, anglesOf, determinant, inverse, matrixOf, partsOf, product, round, turnOf } from '../geo/vec.js'
import { Skins, flipped, formsOf, holding } from './skins.js'

const FLOAT = 5126
const SHORT = 5123
const LONG = 5125
const FINER = 1 / 60 // seconds between two moments of a bone: what hangs on it goes far

// Pack collects what goes in the binary part, and the views and accessors that say where it is.
class Pack {
  constructor() {
    this.parts = []
    this.size = 0
    this.views = []
    this.accessors = []
  }

  bytes(data, target) {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    const at = this.size
    this.parts.push(bytes)
    this.size += bytes.length
    const over = this.size % 4
    if (over) {
      this.parts.push(new Uint8Array(4 - over))
      this.size += 4 - over
    }
    return this.views.push({ buffer: 0, byteOffset: at, byteLength: bytes.length, ...(target ? { target } : {}) }) - 1
  }

  accessor(data, type, { target, componentType = FLOAT, bounds = false } = {}) {
    const wide = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type]
    const one = { bufferView: this.bytes(data, target), componentType, count: data.length / wide, type }
    if (bounds) {
      one.min = Array.from({ length: wide }, (_, k) => data.reduce((least, n, i) => (i % wide === k ? Math.min(least, n) : least), Infinity))
      one.max = Array.from({ length: wide }, (_, k) => data.reduce((most, n, i) => (i % wide === k ? Math.max(most, n) : most), -Infinity))
    }
    return this.accessors.push(one) - 1
  }
}

// looksOf is what each run of a mesh is made of: { name, look }. An object's material goes over what a file brought, and
// what its changes put on some faces over that. What was dressed with its texture says it itself (paint/coats.js). Where its pictures
// were baked for another form than it has now they would lie anywhere on it: it is plain until it is baked again.
export function looksOf(scene, object, made, material) {
  if (made.worn) return made.worn
  const off = isOff(scene, object)
  const fits = (look) => !off || !MAPS.some((key) => typeof look[key] === 'string' && isBaked(look[key]))
  const said = made.looks && object.modifiers ? saidIn(object, 'material') : null
  return made.mesh.runs.map((run) => {
    const brought = made.looks?.[run.material]
    const dressed = brought ? said?.has(run.material) && scene.materials[run.material] : run.material
    // What was frozen has the material of its object, whatever that is (frozenOf).
    if (!dressed && brought && !object.material && !brought.own) return { name: run.material, look: brought }
    const name = dressed ? run.material : material
    const look = (name && scene.materials[name]) || PLAIN
    return { name: look === PLAIN ? null : name, look: fits(look) ? look : PLAIN }
  })
}

// told is a look as a text, to know it again: its pictures by their names.
const told = (look) => JSON.stringify(look, (key, value) => (key === 'three' ? undefined : value?.bytes ? value.name : value))
const bare = (list) => (list.length ? list : undefined)

// laidAs is how the pictures of a material lie as glTF says it, where the picture begins at the top and not at the foot.
function laidAs({ repeat: [across, up], offset: [x, y], turn }) {
  if (across === 1 && up === 1 && !x && !y && !turn) return undefined
  const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
  return { offset: [round(x + sin * up, 6), round(1 - cos * up - y, 6)], ...(turn ? { rotation: round(-turn * RAD, 6) } : {}), scale: [across, up] }
}
const isStill = (m) => m === SAME || m.every((n, i) => Math.abs(n - SAME[i]) < 1e-9)

// glbOf gives the bytes of the file. builder has to be ready (see build.js); pictures gives { bytes, mime } for the
// path of a material's picture, and where the builder has coats they have to be packed; title is what others call the scene, and stamp says of what it was made (stampFor). What
// is hidden is left out. bodies are the names of those that go into it alone, with the bones that bend them and what they lie in: all
// there is when it is left out.
export function glbOf(scene, builder, { pictures = new Map(), clips = Object.keys(scene.clips), title = scene.title, stamp, bodies = null } = {}) {
  const pack = new Pack()
  const doc = { nodes: [], meshes: [], materials: [], images: [], textures: [], samplers: [], cameras: [], lights: [], animations: [], skins: [] }
  const used = new Set()
  const made = { meshes: new Map(), materials: new Map(), images: new Map() }
  const nodesOf = new Map() // the nodes that move, by the name of their object

  // picture is how a material names one: a path, what a file brought, or a part of a texture. laid says how it lies, and word
  // what a part of a texture is called.
  const picture = (map, laid, word) => {
    const found = typeof map === 'object' ? map : pictures.get(map)
    if (!found) return undefined
    if (!found.bytes) throw new Error(`the texture ${found.name} is not packed yet`)
    if (!made.images.has(map)) {
      doc.samplers[0] ??= { magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }
      const source = doc.images.push({ name: typeof map === 'string' ? stemOf(map) : map.bytes && map.data ? word : map.name, mimeType: found.mime, bufferView: pack.bytes(found.bytes) }) - 1
      made.images.set(map, doc.textures.push({ sampler: 0, source }) - 1)
    }
    if (laid) used.add('KHR_texture_transform')
    return { index: made.images.get(map), ...(laid ? { extensions: { KHR_texture_transform: laid } } : {}) }
  }

  const material = ({ name, look, own }, { open, coloured: tinted }) => {
    const coloured = tinted && look.colours !== false
    const key = `${name ?? ''}|${told(look)}|${open}|${coloured}`
    if (made.materials.has(key)) return made.materials.get(key)
    const l = filled(MATERIAL, look)
    // What a file brought beside its colour, or was made for it: its bumps, its roughness, its shade and its glow.
    const { normal, rough, shade, glow: shine } = look.baked ?? look.maps ?? { normal: l.normalMap, rough: l.roughnessMap ?? l.metalnessMap, shade: l.occlusionMap, glow: l.emissiveMap }
    const colour = look.baked ? look.baked.colour : l.map
    const laid = laidAs(l)
    const word = (what) => `${name ?? 'Plain'} ${what}`
    const map = colour && picture(colour, laid, word('colour'))
    const bumps = normal && picture(normal, laid, word('bumps'))
    const extensions = {}
    const put = (extension, value) => {
      extensions[extension] = value
      used.add(extension)
    }
    const emissive = glowOf(look, l)
    const glow = emissive !== '#000000'
    const linearly = (hex) => linear(hex).map((n) => round(n, 6))
    if (glow && l.emissiveIntensity > 1) put('KHR_materials_emissive_strength', { emissiveStrength: l.emissiveIntensity })
    if (l.transmission) {
      put('KHR_materials_transmission', { transmissionFactor: l.transmission })
      const takes = l.attenuationDistance > 0 ? { attenuationDistance: l.attenuationDistance, attenuationColor: linearly(l.attenuationColor) } : {}
      if (l.thickness || l.dispersion) put('KHR_materials_volume', { thicknessFactor: l.thickness, ...takes })
      if (l.dispersion) put('KHR_materials_dispersion', { dispersion: l.dispersion })
    }
    if (l.ior !== 1.5) put('KHR_materials_ior', { ior: l.ior })
    if (l.clearcoat) put('KHR_materials_clearcoat', { clearcoatFactor: l.clearcoat, clearcoatRoughnessFactor: l.clearcoatRoughness })
    // What knows it lets some light through thin parts, such as ears; all others show the red that the texture has there.
    if (l.scattering) put('KHR_materials_diffuse_transmission', { diffuseTransmissionFactor: round(l.scattering * THROUGH, 4), diffuseTransmissionColorFactor: linear(l.scatterColor).map((n) => round(n, 5)) })
    if (l.sheen) put('KHR_materials_sheen', { sheenColorFactor: (l.sheenColor ? linear(l.sheenColor) : linear(l.color).map((n) => Math.min(1, n * 0.6 + 0.3))).map((n) => round(n * l.sheen, 5)), sheenRoughnessFactor: l.sheenRoughness })
    if (l.specularIntensity !== 1 || l.specularColor !== '#ffffff') put('KHR_materials_specular', { specularFactor: l.specularIntensity, specularColorFactor: linearly(l.specularColor) })
    if (l.iridescence) put('KHR_materials_iridescence', { iridescenceFactor: l.iridescence, iridescenceIor: 1.3, iridescenceThicknessMaximum: l.iridescenceThickness })
    if (l.anisotropy) put('KHR_materials_anisotropy', { anisotropyStrength: l.anisotropy, anisotropyRotation: round(l.anisotropyRotation * RAD, 6) })
    const at = doc.materials.push({
      name: name ?? 'Plain',
      pbrMetallicRoughness: { baseColorFactor: [...(coloured || (l.map && !look.color) ? [1, 1, 1] : linearly(l.color)), l.opacity], metallicFactor: l.metalness, roughnessFactor: l.roughness, ...(map ? { baseColorTexture: map } : {}), ...(rough ? { metallicRoughnessTexture: picture(rough, laid, word('surface')) } : {}) },
      ...(bumps ? { normalTexture: { ...bumps, ...(l.normalScale === 1 ? {} : { scale: l.normalScale }) } } : {}),
      ...(shade ? { occlusionTexture: picture(shade, laid, word('surface')) } : {}),
      ...(shine ? { emissiveTexture: picture(shine, laid, word('glow')) } : {}),
      ...(glow ? { emissiveFactor: linear(emissive).map((n) => round(n * Math.min(1, l.emissiveIntensity), 6)) } : {}),
      ...(l.cutout ? { alphaMode: 'MASK', alphaCutoff: l.cutout } : l.opacity < 1 || look.clear ? { alphaMode: 'BLEND' } : {}),
      ...((l.doubleSided ?? open) ? { doubleSided: true } : {}),
      ...(Object.keys(extensions).length ? { extensions } : {}),
      ...(own ? { extras: { own } } : {}),
    }) - 1 // prettier-ignore
    made.materials.set(key, at)
    return at
  }

  // hold says that it goes along with bones: { copy, flip }, which of its copies it is, and whether it stands in a mirror.
  const mesh = (object, given, over, hold = null) => {
    const of = hold?.flip ? flipped(given) : given
    const { mesh: m, open, key } = of
    if (!m.index.length) return undefined
    const looks = looksOf(scene, object, of, over)
    const forms = of.forms && Object.keys(of.forms).map((name) => object.forms[name]?.value ?? 0)
    const known = `${key}|${looks.map(({ name, look }) => name ?? told(look)).join('|')}|${hold ? hold.copy : ''}|${forms ?? ''}`
    if (made.meshes.has(known)) return made.meshes.get(known)
    const attributes = { POSITION: pack.accessor(m.positions, 'VEC3', { target: 34962, bounds: true }), NORMAL: pack.accessor(m.normals, 'VEC3', { target: 34962 }) }
    if (m.colours && looks.some(({ look }) => look.colours !== false)) attributes.COLOR_0 = pack.accessor(m.colours, 'VEC3', { target: 34962 })
    const { marks = {}, ...extras } = of.held ?? {}
    Object.values(marks).forEach((values, i) => (attributes[`_MARK_${i}`] = pack.accessor(values, 'SCALAR', { target: 34962 })))
    if (hold) Object.assign(attributes, holding(of, hold.copy, pack))
    const shapes = formsOf(object, of, pack)
    // Places on pictures, and the ways that bumps are told by, are only there for what asks for them.
    const held_ = new Map()
    const once = (key, work) => held_.get(key) ?? (held_.set(key, work()), held_.get(key))
    // A frozen body keeps the places that it was given: its pictures stay with the scene.
    const laid = of.held && m.uvs?.some((n) => n)
    const places = ({ look }) => {
      const bumps = look.baked?.normal || look.normalMap || look.maps?.normal || look.anisotropy
      return {
        ...(laid || bumps || look.maps || look.baked || MAPS.some((slot) => look[slot]) ? { TEXCOORD_0: once('places', () => pack.accessor(m.uvs.map((n, i) => (i % 2 ? 1 - n : n)), 'VEC2', { target: 34962 })) } : {}),
        ...(bumps ? { TANGENT: once('ways', () => pack.accessor(tangentsOf(m), 'VEC4', { target: 34962 })) } : {}),
      }
    }
    const small = m.positions.length / 3 < 65_535
    const primitives = m.runs.map(({ start, count }, i) => {
      const index = m.index.subarray(start, start + count)
      return { attributes: { ...attributes, ...places(looks[i]) }, indices: pack.accessor(small ? Uint16Array.from(index) : Uint32Array.from(index), 'SCALAR', { target: 34963, componentType: small ? SHORT : LONG }), material: material(looks[i], { open, coloured: Boolean(m.colours) }), ...(shapes ? { targets: shapes.targets } : {}) }
    })
    const says = { ...(of.held ? { ...extras, marks: Object.keys(marks) } : {}), ...(shapes ? { targetNames: shapes.names } : {}) }
    const at = doc.meshes.push({ name: object.name, primitives, ...(shapes ? { weights: shapes.weights } : {}), ...(Object.keys(says).length ? { extras: says } : {}) }) - 1
    made.meshes.set(known, at)
    return at
  }

  const light = (object) => {
    const l = filled(LIGHT, object)
    const type = { point: 'point', spot: 'spot', sun: 'directional' }[object.light]
    const half = (l.angle * Math.PI) / 360
    used.add('KHR_lights_punctual')
    return doc.lights.push({
      name: object.name,
      type,
      color: linear(l.color).map((n) => round(n, 6)),
      intensity: l.intensity,
      ...(l.distance && type !== 'directional' ? { range: l.distance } : {}),
      ...(type === 'spot' ? { spot: { innerConeAngle: round(half * (1 - l.soft), 6), outerConeAngle: round(Math.min(half, 1.5707), 6) } } : {}),
    }) - 1 // prettier-ignore
  }

  // What looks at something is turned to where that is at rest.
  const looking = new Map()
  if (hasLook(scene)) for (const { object, matrix, copy } of placed(scene, builder)) if (object.look) looking.set(`${object.name} ${copy}`, matrix)

  const add = (node) => doc.nodes.push(node) - 1
  const skins = new Skins(scene, builder)
  const bends = !bodies || bodies.some((name) => find(scene, name)?.object.skin)
  // path is which copy it is of all that it lies in.
  const go = (list, over, matrix, path = []) =>
    list
      .filter((object) => !object.hidden)
      .flatMap((said) => {
        const object = skins.at(said)
        const kind = kindOf(object)
        const own = object.material ?? over
        const copies = copiesOf(object)
        return copies.map(({ pre, post }, copy) => {
          const at = product(product(matrix, pre), localOf(object))
          const inner = isStill(post) ? at : product(at, post)
          const children = object.children && !object.join ? go(object.children, own, inner, [...path, [object.name, copy]]) : []
          const holds = {}
          const isIn = !bodies || bodies.includes(object.name)
          if (!isIn && !children.length && !(object.bone && bends)) return null
          const bare = isIn ? builder.of(object, scene) : null
          const of = bare && (builder.coats?.of(object, bare, own, scene) ?? bare)
          if (of?.skin && of.mesh.index.length) {
            skins.body({ object, made: of, copy, path, matrix: matrix16(inner), material: own })
            return null
          }
          if (of) {
            const index = mesh(object, of, own)
            if (index !== undefined) holds.mesh = index
          } else if (!isIn) {
            // It is only what they lie in.
          } else if (kind === 'light') {
            // A light of glTF shines along its -z, and ours down: a node within turns it.
            children.push(add({ name: `${object.name} light`, rotation: turnOf([-90, 0, 0]).map((n) => round(n, 7)), extensions: { KHR_lights_punctual: { light: light(object) } } }))
          } else if (kind === 'camera') {
            const { fov } = filled(CAMERA, object)
            holds.camera = doc.cameras.push({ name: object.name, type: 'perspective', perspective: { yfov: round((fov * Math.PI) / 180, 6), znear: 0.01, zfar: 1000 } }) - 1
          }
          let place = { position: object.position ?? [0, 0, 0], turn: turnOf(object.rotation ?? [0, 0, 0]), scale: object.scale ?? [1, 1, 1] }
          const turned = looking.get(`${object.name} ${copy}`)
          const back = turned && inverse(product(matrix, pre))
          if (back) place = partsOf(product(back, turned))
          const name = copy ? `${object.name} (${copy + 1})` : object.name
          const still = isStill(post)
          const within = still ? children : [add({ name: `${name} turned`, matrix: matrix16(post), ...holds, ...(children.length ? { children } : {}) })]
          const node = add({
            name,
            ...(place.position.some((n) => n) ? { translation: place.position } : {}),
            ...(place.turn.slice(0, 3).some((n) => Math.abs(n) > 1e-9) ? { rotation: place.turn.map((n) => round(n, 7)) } : {}),
            ...(place.scale.some((n) => n !== 1) ? { scale: place.scale } : {}),
            ...(still ? holds : {}),
            ...(within.length ? { children: within } : {}),
            ...(object.bone ? { extras: { bone: object.bone } } : {}), // where its tip is: for others a bone is only a place
          })
          nodesOf.set(object.name, [...(nodesOf.get(object.name) ?? []), node])
          if (of?.forms && holds.mesh !== undefined) skins.wear(object, still ? node : within[0])
          skins.bone(object, node, path)
          return isStill(pre) ? node : add({ name: `${name} place`, matrix: matrix16(pre), children: [node] })
        }).filter((node) => node !== null)
      })
  const roots = go(scene.objects, null, SAME)
  roots.push(...skins.nodes({ pack, doc, mesh, roots }))

  for (const name of clips) {
    const clip = scene.clips[name]
    const channels = []
    const samplers = []
    const moves = (nodes, path, moments, type) => {
      const times = Float32Array.from(moments.map(({ time }) => time))
      // Two moments that are the same number in the file are one.
      const kept = moments.filter((_, i) => !i || times[i] > times[i - 1])
      const sampler = samplers.push({
        input: pack.accessor(Float32Array.from(kept.map(({ time }) => time)), 'SCALAR', { bounds: true }),
        interpolation: 'LINEAR',
        output: pack.accessor(Float32Array.from(kept.flatMap(({ value }) => value)), type),
      }) - 1 // prettier-ignore
      for (const node of nodes) channels.push({ sampler, target: { node, path } })
    }
    const bent = clip ? skins.bent(clip) : new Map() // what bones do by themselves goes over their keys
    for (const [object, tracks] of Object.entries(clip?.tracks ?? {})) {
      const nodes = nodesOf.get(object)
      if (!nodes) continue
      for (const [field, keys] of Object.entries(tracks)) {
        const path = { position: 'translation', rotation: 'rotation', scale: 'scale' }[field]
        if (path && !(field === 'rotation' && bent.has(object))) moves(nodes, path, baked(clip, field, keys, skins.bones.has(object) ? FINER : undefined), field === 'rotation' ? 'VEC4' : 'VEC3')
      }
    }
    if (clip) for (const { node, path, type, moments } of skins.moves(clip, bent)) moves([node], path, moments, type)
    if (channels.length) doc.animations.push({ name, channels, samplers })
  }

  const json = {
    asset: { version: '2.0', generator: 'Model, an extension of Forge', extras: stamp },
    scene: 0,
    scenes: [{ ...(title ? { name: title } : {}), ...(roots.length ? { nodes: roots } : {}) }],
    nodes: bare(doc.nodes),
    meshes: bare(doc.meshes),
    materials: bare(doc.materials),
    textures: bare(doc.textures),
    images: bare(doc.images),
    samplers: bare(doc.samplers),
    cameras: bare(doc.cameras),
    animations: bare(doc.animations),
    skins: bare(doc.skins),
    accessors: bare(pack.accessors),
    bufferViews: bare(pack.views),
    buffers: pack.size ? [{ byteLength: pack.size }] : undefined,
    extensionsUsed: bare([...used].sort()),
    extensions: doc.lights.length ? { KHR_lights_punctual: { lights: doc.lights } } : undefined,
  }
  return bound(json, pack)
}

// frozenOf is the body of an object with all that is done to it, in its own place, as a .glb that the object can stand for
// from then on: { bytes, dressed }. What its file had to bend it goes along: the bones it holds on to, and those forms, and also the
// forms in which it goes along with another body. It keeps its marks and the names of its faces. Faces that have a material of the
// scene for themselves are named after it (dressedAs), and dressed says which materials those are; all others go on having that of the
// object. The pictures of all of them stay with the scene.
export function frozenOf(scene, name, made) {
  const { object } = find(scene, name)
  const { mesh } = made
  const { marks = {}, tags, crease } = bodyIn(made)
  const dressed = []
  const worn = looksOf(scene, object, made, object.material).map((one, i) => {
    const run = mesh.runs[i].material
    if (made.looks?.[run] === one.look) return one
    if (one.name && one.name !== object.material) dressed.push([one.name, mesh.runs[i]])
    return { name: `${one.name ?? 'Plain'} of ${name}`, look: Object.fromEntries(Object.entries(one.look).filter(([key]) => !MAPS.includes(key) && !['layers', 'from', 'parameters'].includes(key))), own: true }
  })
  // Faces by their names, as from which triangle on how many have it.
  const named = Object.fromEntries(dressed.map(([material, { start, count }]) => [dressedAs(material), [[start / 3, count / 3]]]))
  for (const [t, f] of tags && mesh.faces ? mesh.faces.entries() : []) {
    for (const tag of tags[f] ?? []) {
      const ranges = (named[tag] ??= [])
      if (ranges.length && ranges.at(-1)[0] + ranges.at(-1)[1] === t) ranges.at(-1)[1]++
      else ranges.push([t, 1])
    }
  }
  const held = { marks: mesh.from ? Object.fromEntries(Object.entries(marks).map(([mark, values]) => [mark, Float32Array.from(mesh.from, (p) => values[p])])) : {}, tags: named, quads: quadsIn(bodyIn(made), mesh), triangles: mesh.index.length / 3, crease }
  const forms = Object.keys(made.forms ?? {}).filter((form) => isBrought(object.forms[form]))
  const skin = object.skin?.from === 'file' ? made.skin : null
  const whole = { mesh, open: made.open, key: name, worn, held, ...(skin ? { skin } : {}), ...(forms.length ? { forms: Object.fromEntries(forms.map((form) => [form, made.forms[form]])) } : {}) }
  const body = { name, shape: 'file', ...(skin ? { skin: { from: 'file', bones: skin.bones } } : {}), ...(forms.length ? { forms: Object.fromEntries(forms.map((form) => [form, { value: object.forms[form].value ?? 0 }])) } : {}) }
  // The bones stand where they were as the body was bound to them.
  const bones = skin?.bones.map((bone, i) => {
    const { position, turn, scale } = partsOf(inverse(skin.binds[i]) ?? SAME)
    return { name: bone, bone: [0, 1, 0], position, rotation: anglesOf(turn), scale }
  })
  return { bytes: glbOf({ materials: scene.materials, clips: {}, objects: [...(bones ?? []), body] }, { of: (one) => (one === body || one.name === name ? whole : null) }), dressed: dressed.map(([material]) => material) }
}

// quadsIn are the triangles of which each two are one face of four corners: [[from which on, how many], …], as a file has only
// triangles. With that the body has its faces again when it is read, and not twice as many.
function quadsIn({ faces }, { faces: own }) {
  const out = []
  for (let t = 0; own && t + 1 < own.length; t++) {
    if (own[t] !== own[t + 1] || faces[own[t]].length !== 4) continue
    const last = out.at(-1)
    if (last && last[0] + last[1] === t) last[1] += 2
    else out.push([t, 2])
    t++
  }
  return out
}

export const dressedAs = (material) => `made of ${material}`

// restamped is a .glb of ours that says other things of itself, as stamp has them.
export function restamped(bytes, stamp) {
  const end = 20 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true)
  const { asset, ...json } = JSON.parse(new TextDecoder().decode(bytes.subarray(20, end)))
  const pack = bytes.subarray(end + 8) // behind the eight bytes that say how long it is, and what
  return bound({ asset: { ...asset, extras: { ...asset.extras, ...stamp } }, ...json }, { size: pack.length, parts: [pack] })
}

// tangentsOf are the ways to the right of the picture at each corner of a mesh, four numbers each, the last of which says
// whether its up is the other way round: what bumps are told by, the same in every program that reads the file.
function tangentsOf({ positions: p, normals, uvs, index }) {
  const count = p.length / 3
  const right = new Float64Array(count * 3)
  const hands = new Float64Array(count)
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]]
    const [du, dv] = [uvs[b * 2] - uvs[a * 2], uvs[b * 2 + 1] - uvs[a * 2 + 1]]
    const [eu, ev] = [uvs[c * 2] - uvs[a * 2], uvs[c * 2 + 1] - uvs[a * 2 + 1]]
    const det = du * ev - eu * dv
    if (!det) continue
    const area = Math.sign(det)
    for (const j of [a, b, c]) {
      hands[j] += det
      for (let k = 0; k < 3; k++) right[j * 3 + k] += ((p[b * 3 + k] - p[a * 3 + k]) * ev - (p[c * 3 + k] - p[a * 3 + k]) * dv) * area
    }
  }
  const out = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    const n = [normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]]
    let t = [right[i * 3], right[i * 3 + 1], right[i * 3 + 2]]
    const along = t[0] * n[0] + t[1] * n[1] + t[2] * n[2]
    t = t.map((one, k) => one - n[k] * along)
    // One without places has any way across.
    if (Math.hypot(...t) < 1e-12) t = Math.abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]
    const long = Math.hypot(...t) || 1
    out.set([...t.map((one) => one / long), hands[i] < 0 ? -1 : 1], i * 4)
  }
  return out
}

const matrix16 = (m) => m.map((n) => round(n, 7))
const hasLook = (scene) => JSON.stringify(scene.objects).includes('"look":')

// bound puts the two parts of a .glb behind one another, as the format has them.
function bound(json, pack) {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const wide = Math.ceil(text.length / 4) * 4
  const total = 12 + 8 + wide + (pack.size ? 8 + pack.size : 0)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  const words = [0x46546c67, 2, total, wide, 0x4e4f534a]
  words.forEach((word, i) => view.setUint32(i * 4, word, true))
  out.fill(0x20, 20, 20 + wide)
  out.set(text, 20)
  if (pack.size) {
    let at = 20 + wide
    view.setUint32(at, pack.size, true)
    view.setUint32(at + 4, 0x004e4942, true)
    at += 8
    for (const part of pack.parts) {
      out.set(part, at)
      at += part.length
    }
  }
  return out
}

// ---- for a printer -------------------------------------------------------------------------------------------

// stlOf is all solid parts of a scene as one binary .stl, as printers' programs read it: in millimetres, with z up.
export function stlOf(scene, builder, { title = scene.title ?? '' } = {}) {
  const parts = placed(scene, builder).filter(({ made }) => made?.mesh.index.length)
  const count = parts.reduce((sum, { made }) => sum + made.mesh.index.length / 3, 0)
  const out = new DataView(new ArrayBuffer(84 + count * 50))
  new Uint8Array(out.buffer).set(new TextEncoder().encode(`Model ${title}`.replace(/[^\x20-\x7e]/g, '').slice(0, 78)))
  out.setUint32(80, count, true)
  let at = 84
  const up = matrixOf([0, 0, 0], turnOf([90, 0, 0]), [1000, 1000, 1000])
  for (const { matrix, made } of parts) {
    const { positions: p, index } = made.mesh
    const m = product(up, matrix)
    // A mirrored part has its corners the other way round.
    const flip = determinant(m) < 0
    for (let i = 0; i < index.length; i += 3) {
      const corners = (flip ? [0, 2, 1] : [0, 1, 2]).map((k) => index[i + k] * 3).map((j) => aimed(m, [p[j], p[j + 1], p[j + 2]]).map((n, k) => n + m[12 + k]))
      const [a, b, c] = corners
      const [u, v] = [b.map((n, k) => n - a[k]), c.map((n, k) => n - a[k])]
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const size = Math.hypot(...n) || 1
      for (const value of [...n.map((one) => one / size), ...a, ...b, ...c]) {
        out.setFloat32(at, value, true)
        at += 4
      }
      at += 2
    }
  }
  return new Uint8Array(out.buffer)
}
