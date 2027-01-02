// textures.js: the looks of a model's bodies as pictures, on the places that each body has, for the program that they go to.
// Each has names, channels and a way that bumps look of its own. What that is comes from:
// - Unity: MaskMap has metalness in red, occlusion in green, the mask of a detail map in blue and smoothness in alpha,
//   docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.0/manual/Mask-Map-and-Detail-Map.html. URP's Lit
//   takes red as metalness and alpha as smoothness, and occlusion out of green, .../universal@14.0/manual/lit-shader.html.
// - Unreal: no sRGB for what is a mask, dev.epicgames.com/documentation/unreal-engine/texture-asset-editor-in-unreal-engine.
// - Bumps have green looking up in Unity and down in Unreal unless somebody says otherwise there,
//   experienceleague.adobe.com/en/docs/substance-3d-painter/using/getting-started/project-creation.
// - Godot: occlusion, roughness, metalness in red, green, blue, docs.godotengine.org/en/stable/classes/class_ormmaterial3d.html,
//   and green up, .../en/stable/tutorials/assets_pipeline/importing_images.html.
// - glTF: registry.khronos.org/glTF/specs/2.0/glTF-2.0.html, on materials: the same channels as in Godot, green up.
import { MATERIAL } from '../doc/looks.js'
import * as edit from '../doc/edit.js'
import { slugOf } from '../doc/library.js'
import { filesOf, find, kindOf, walk } from '../doc/scene.js'
import { saidIn } from '../doc/refs.js'
import { bodiesOf, textured } from '../paint/coats.js'
import { sizeFor } from '../paint/fields.js'
import { pngOf } from '../paint/png.js'
import { glbOf } from './glb.js'

const SMALL = 32 // spots across a picture that is the same everywhere
const words = (name) => (slugOf(name) || 'object').split('-')
const large = (name) => words(name).map((word) => word[0].toUpperCase() + word.slice(1)).join('')

// Each picture is { name, of, about }: of(spot) gives its four numbers from those of a spot, all from 0 to 255.
const colour = ({ r, g, b, a }) => [r, g, b, a]
const packed = ({ shade, rough, metal }) => [shade, rough, metal, 255]
const glow = ({ er, eg, eb }) => [er, eg, eb, 255]
const upward = ({ x, y, z }) => [x, y, z, 255]
const four = ([colours, bumps, surface, glows]) => ({ colour: colours, normal: bumps, surface, glow: glows })

// PRESETS are the programs that the pictures can be for.
export const PRESETS = {
  unity: {
    label: 'Unity',
    about: 'for the Lit material of URP and HDRP',
    ...four([
      { name: (n) => `${large(n)}_BaseMap`, of: colour, about: 'Base Map: colour, and alpha' },
      { name: (n) => `${large(n)}_Normal`, of: upward, about: 'Normal Map: green looks up; its Texture Type is Normal map' },
      { name: (n) => `${large(n)}_MaskMap`, of: ({ shade, rough, metal }) => [metal, shade, 0, 255 - rough], about: 'Mask Map of HDRP, or Metallic Map and Occlusion Map of URP: metalness in red, occlusion in green, smoothness in alpha; sRGB off' },
      { name: (n) => `${large(n)}_Emission`, of: glow, about: 'Emission Map' },
    ]),
    use: 'Put the folder into Assets. Set Texture Type of the normal map to Normal map, and turn sRGB off for the mask map. In URP the mask map goes into both Metallic Map, with Smoothness from its alpha, and Occlusion Map.',
  },
  unreal: {
    label: 'Unreal',
    about: 'for a material with a packed ORM picture',
    ...four([
      { name: (n) => `T_${large(n)}_BaseColor`, of: colour, about: 'Base Color, and Opacity in alpha' },
      { name: (n) => `T_${large(n)}_Normal`, of: ({ x, y, z }) => [x, 255 - y, z, 255], about: 'Normal: green looks down, as Unreal takes it' },
      { name: (n) => `T_${large(n)}_ORM`, of: packed, about: 'Ambient Occlusion in red, Roughness in green, Metallic in blue; sRGB off' },
      { name: (n) => `T_${large(n)}_Emissive`, of: glow, about: 'Emissive Color' },
    ]),
    use: 'Import the pictures. The ORM one gets Compression Settings Masks with sRGB off; red, green and blue go into Ambient Occlusion, Roughness and Metallic. The normal map needs no Flip Green Channel.',
  },
  godot: {
    label: 'Godot',
    about: 'for an ORMMaterial3D',
    ...four([
      { name: (n) => `${words(n).join('_')}_albedo`, of: colour, about: 'Albedo > Texture: colour, and alpha' },
      { name: (n) => `${words(n).join('_')}_normal`, of: upward, about: 'Normal Map > Texture: green looks up, as Godot takes it' },
      { name: (n) => `${words(n).join('_')}_orm`, of: packed, about: 'ORM > Texture: occlusion in red, roughness in green, metalness in blue' },
      { name: (n) => `${words(n).join('_')}_emission`, of: glow, about: 'Emission > Texture' },
    ]),
    use: 'Put the folder into the project, and give the mesh an ORMMaterial3D with them. Turn on Normal Map and Emission where there is a picture for it.',
  },
  gltf: {
    label: 'glTF',
    about: 'for a material of glTF 2.0',
    ...four([
      { name: (n) => `${slugOf(n) || 'object'}_baseColor`, of: colour, about: 'baseColorTexture' },
      { name: (n) => `${slugOf(n) || 'object'}_normal`, of: upward, about: 'normalTexture: green looks up' },
      { name: (n) => `${slugOf(n) || 'object'}_occlusionRoughnessMetallic`, of: packed, about: 'occlusionTexture and metallicRoughnessTexture: occlusion in red, roughness in green, metalness in blue' },
      { name: (n) => `${slugOf(n) || 'object'}_emissive`, of: glow, about: 'emissiveTexture' },
    ]),
    use: 'The .glb has all of them in it already; by themselves they are for a .gltf, or for a program that reads its materials.',
  },
  web: {
    label: 'the web',
    about: 'for a MeshStandardMaterial of three.js, and at most 1024 wide unless size says more',
    most: 1024,
    ...four([
      { name: (n) => `${slugOf(n) || 'object'}-color`, of: colour, about: 'map, with colorSpace SRGBColorSpace' },
      { name: (n) => `${slugOf(n) || 'object'}-normal`, of: upward, about: 'normalMap' },
      { name: (n) => `${slugOf(n) || 'object'}-orm`, of: packed, about: 'aoMap, roughnessMap and metalnessMap, one picture for all three' },
      { name: (n) => `${slugOf(n) || 'object'}-emissive`, of: glow, about: 'emissiveMap, with colorSpace SRGBColorSpace' },
    ]),
    use: 'The .glb has all of them in it already, and GLTFLoader reads it. By themselves: a MeshStandardMaterial with roughness 1 and metalness 1, and flipY as it is.',
  },
}

// What of a material no picture has, and what it is where nothing says it.
const BESIDE = ['clearcoat', 'clearcoatRoughness', 'sheen', 'sheenRoughness', 'sheenColor', 'transmission', 'thickness', 'ior', 'iridescence', 'anisotropy', 'side']

// bakedOn makes one set of pictures of all that an object looks like, on places that its body brings: { scene, maps, look,
// bright, body, across, wide, unwrapped, several }: across is how many dots wide they are, and wide how many they would be if
// `most` allowed it. A body without such places gets an unwrap as its last change: scene has that then. ready(scene) has all of
// it seen before; make(body, scene, how) makes the pictures, where that is not of its own looks. occlusion is how dark hollows become, or
// null where that is for whoever has not darkened them yet: dark is what came of it.
export async function bakedOn(coats, builder, scene, name, { size, most = Infinity, occlusion = 0, ready, make }) {
  let next = scene
  for (let i = 0; ; i++) {
    await ready(next)
    const body = bodiesOf(next, builder).find((one) => one.object.name === name)
    if (!body?.made?.mesh.index.length) throw new Error(body?.made?.error ?? `${name} cannot be seen: it is hidden, or lies in a join`)
    const { object, made, over } = body
    // Where nobody says how wide they are as wide as its paint says and as what was baked onto it.
    const own = Math.max(object.paint?.size ?? 0, object.baked?.size ?? 0)
    const wide = size ?? (own || Math.max(1024, await coats.widest(object, made, over, next)))
    const across = sizeFor(size ?? Math.min(most, wide))
    const dark = occlusion ?? (coats.isShaded(object, made, over, next) ? 0 : 1)
    const got = make ? await make(body, next, { size: across, occlusion: dark }) : (!dark && (await coats.asItIs(object, made, over, next, across))) || (await coats.bake(object, made, over, next, { size: across, occlusion: dark }))
    if (!got.fresh) {
      const first = got.runs ? got.runs[0] : { look: got.shines ?? {}, coat: { under: {} } }
      const several = Boolean(got.runs) && new Set(got.runs.map(({ look }) => JSON.stringify(['clearcoat', 'sheen', 'transmission', 'iridescence', 'anisotropy'].map((key) => look[key] ?? 0)))).size > 1
      return { ...got, scene: next, body, dark, across, wide: sizeFor(wide), unwrapped: i > 0, several, look: textured({ ...first, own: true }, got.maps) }
    }
    const last = object.modifiers?.at(-1)
    const isLaid = i > 0 && last.kind === 'unwrap'
    if (isLaid && (last.strips || !got.strips)) throw new Error(`the faces of ${name} lie over one another however it is laid flat, so no picture fits on it: check says what is wrong with its mesh, and remesh makes it a new one`)
    // Its faces lie over one another on a picture, or leave most of it empty: it gets places of its own.
    const laid = { kind: 'unwrap', ...(got.strips ? { strips: true } : {}) }
    next = edit.change(next, name, { modifiers: isLaid ? object.modifiers.with(-1, laid) : [...(object.modifiers ?? []), laid] })
  }
}

// MAPS are the pictures of such a set as Model's own materials take them: a sheet, the field for it, and what its file is called.
export const MAPS = [['colour', 'map', 'colour'], ['normal', 'normalMap', 'bumps'], ['rough', 'roughnessMap', 'surface'], ['glow', 'emissiveMap', 'glow']]

// dressOf is the material that some changes leave all of a body in, as after it was baked before, or undefined.
export function dressOf(modifiers = []) {
  const last = modifiers.findLast((one) => saidIn({ modifiers: [one] }, 'material').size > 0)
  return last?.kind === 'dress' && (last.select === 'all' || last.select?.all) ? last.material : undefined
}

// dressedIn has an object made of one plain material alone, which takes what was baked: { scene, material, files }, files being
// [path, bytes], in folder. It is called what `wanted` says, or gets a number where another body wears one of that name: what is baked
// for one body is laid out for that one alone. No picture that something else of the scene names is written over either.
export async function dressedIn({ scene, body: { object, made }, look: { baked, clear, ...rest }, bright, name = object.name }, { material: wanted, folder, occlusion }) {
  const material = isWornBeside(scene, wanted, name) ? freeName(scene, wanted) : wanted
  const slug = slugFor(scene, material, slugOf(name) || 'object', folder)
  const files = []
  const its = { ...rest }
  if (clear && !its.cutout) its.cutout = 0.5
  for (const [slot, field, word] of MAPS) {
    if (!baked[slot]) continue
    its[field] = `${folder}/${slug}-${word}.png`
    await baked[slot].pack()
    files.push([its[field], baked[slot].bytes])
  }
  if (baked.rough) Object.assign(its, { metalnessMap: its.roughnessMap, ...(occlusion || baked.shade ? { occlusionMap: its.roughnessMap } : {}) })
  if (baked.colour) delete its.color
  if (baked.glow) delete its.emissive
  if (its.emissiveMap || its.emissive) its.emissiveIntensity = bright
  if (made.mesh.colours) its.colours = false // they are in the picture
  const plainly = Object.fromEntries(Object.entries(its).filter(([key, value]) => key in MATERIAL && value !== MATERIAL[key].of))
  const next = edit.made(scene, { name: material, ...plainly }).scene
  const several = object.shape === undefined || object.shape === 'file' || made.mesh.runs.some((run) => run.material) || saidIn({ ...object, material: undefined }, 'material').size > 0
  const { modifiers = [] } = find(next, name).object
  const dress = several ? { modifiers: dressedAll(scene, modifiers, material, folder) } : { material }
  return { scene: edit.change(next, name, { paint: null, ...dress }), material, files }
}

// dressedAll are changes that leave all of a body in a material. One that did so for what was baked before does it for this one.
function dressedAll(scene, modifiers, material, folder) {
  const last = dressOf(modifiers)
  if (last === material) return modifiers
  const dress = { kind: 'dress', select: 'all', material }
  return isBaked(scene, last, folder) ? modifiers.with(modifiers.findLastIndex((one) => one.material === last), dress) : [...modifiers, dress]
}

// isBaked says whether a material has pictures that lie in a folder of the model.
export const isBaked = (scene, material, folder) => Object.values(scene.materials[material] ?? {}).some((one) => typeof one === 'string' && one.startsWith(`${folder}/`))

// isWornBeside says whether another object than the one of that name wears a material, on itself or on some of its faces.
export function isWornBeside(scene, material, name) {
  let is = false
  walk(scene, (object) => void (is ||= object.name !== name && saidIn(object, 'material').has(material)))
  return is
}

// slugFor is what the pictures of a material are called in front, so that none of them is one that something else in the scene names.
function slugFor(scene, material, slug, folder) {
  const { [material]: _, ...materials } = scene.materials
  const others = new Set(filesOf({ ...scene, materials }))
  const isTaken = (one) => MAPS.some(([, , word]) => others.has(`${folder}/${one}-${word}.png`))
  let free = slug
  for (let i = 2; isTaken(free); i++) free = `${slug}-${i}`
  return free
}

// texturesFor makes the pictures of some bodies of a scene for a program, and those bodies as a .glb where they have the
// places that the pictures go by: { files: [{ name, bytes, across, about, object }], use, notes }. The scene stays as it is. names are
// all bodies when left out. for is one of PRESETS; size is how wide the pictures are; pictures are those that the scene's own
// materials name (picturesOf in view/pictures.js); glb is what its file is called without .glb, and none is made without it. What was
// baked onto a body goes out as it is: its hollows are dark already, and get no darker where nobody says so.
export async function texturesFor(coats, builder, scene, names, { for: whom, size, occlusion = null, glb = null, title, pictures = new Map() }) {
  const preset = PRESETS[whom]
  if (!preset) throw new Error(`there is no preset ${whom}: it is for ${Object.keys(PRESETS).join(', ')}`)
  const ready = async (one) => {
    await builder.ready(one)
    await coats.ready(one)
    const [wrong] = coats.missing(one)
    if (wrong) throw new Error(`${wrong.name}: ${wrong.why}`)
  }
  await ready(scene)
  const all = bodiesOf(scene, builder).filter(({ object, made }) => made?.mesh.index.length && ['shape', 'join', 'file'].includes(kindOf(object))).map(({ object }) => object.name)
  const own = names?.length ? names : all
  if (!own.length) throw new Error('there is no body in it to make pictures of')
  const files = []
  const notes = []
  const taken = new Set()
  const its = new Map(pictures)
  let next = scene
  for (const name of own) {
    const { object, path } = find(scene, name) ?? {}
    if ([object, ...(path ?? [])].some((one) => one?.hidden)) throw new Error(`${name} is hidden in the model, and nothing hidden goes into a file: show it first, with hidden false`)
    if (!all.includes(name)) throw new Error(`${name} has no body of its own to make pictures of: ${all.length ? `there are ${all.slice(0, 12).join(', ')}` : 'there is none'}`)
    const done = await bakedOn(coats, builder, next, name, { size, most: preset.most, occlusion, ready })
    const { maps, look, bright, across, wide } = done
    if (wide > across) notes.push(`${name} has pictures of ${wide} by ${wide} in the model, and of ${across} here, as ${preset.label} is told to have none that are wider: size ${wide} has them whole.`)
    for (const slot of ['colour', 'normal', 'surface', 'glow']) {
      const { name: called, of, about } = preset[slot]
      const picture = await pictured(maps, slot, of, across)
      if (!picture) continue
      // Two bodies may be called alike but for what no file name has.
      let file = called(name)
      for (let i = 2; taken.has(file); i++) file = called(`${name} ${i}`)
      taken.add(file)
      files.push({ name: `${file}.png`, ...picture, about, object: name })
    }
    const beside = BESIDE.filter((key) => look[key] !== undefined && look[key] !== MATERIAL[key]?.of).map((key) => `${key} ${look[key]}`)
    if (bright !== undefined && bright !== 1 && (maps.glow || look.emissive)) beside.push(`its glow ${Number(bright.toFixed(2))} times as bright`)
    if (beside.length) notes.push(`${name}: what no picture has is for the material itself: ${beside.join(', ')}.`)
    if (done.several) notes.push(`${name} is made of materials that shine in several ways: what no picture has is that of the first.`)
    const worn = await dressedIn(done, { material: freeName(done.scene, `${name} ${preset.label}`), folder: `of ${name}`, occlusion: done.dark })
    for (const [path, data] of worn.files) its.set(path, { bytes: data, mime: 'image/png' })
    next = worn.scene
  }
  if (glb !== null) {
    await builder.ready(next)
    await coats.packed(next)
    // Those of some bodies are called after them, so that the next ones do not take their place.
    const some = all.some((name) => !own.includes(name)) ? own : null
    const called = some && [glb, ...some.slice(0, 3).map((name) => slugOf(name) || 'object'), ...(some.length > 3 ? [`and-${some.length - 3}-more`] : [])].join('-')
    files.push({ name: `${called ?? glb}.glb`, bytes: glbOf(next, builder, { title, pictures: its, ...(some ? { bodies: some } : {}) }), about: some ? `${some.length === 1 ? some[0] : `these ${some.length} bodies`} alone, with the places that the pictures go by` : 'the model, whose bodies have the places that the pictures go by', object: null })
  }
  return { files, use: preset.use, notes }
}

function freeName(scene, name) {
  let free = name
  for (let i = 2; scene.materials[free]; i++) free = `${name} ${i}`
  return free
}

// pictured is one of the pictures as a .png with how many dots wide it is, null where there is nothing to put on it: no bumps, or no glow. One that is the
// same everywhere is small.
async function pictured(maps, slot, of, size) {
  const { plain, colour: c, normal: n, rough: s, glow: e } = maps
  if (slot === 'normal' && !n) return null
  if (slot === 'glow' && !e && plain.glow.slice(0, 3).every((one) => one <= 0.004)) return null
  const own = { colour: c, normal: n, surface: s, glow: e }[slot]?.data
  const across = own ? size : SMALL
  const data = new Uint8Array(across * across * 4)
  const spot = { r: 0, g: 0, b: 0, a: 0, x: 0, y: 0, z: 0, shade: 0, rough: 0, metal: 0, er: 0, eg: 0, eb: 0 }
  const keys = { colour: ['r', 'g', 'b', 'a'], normal: ['x', 'y', 'z'], surface: ['shade', 'rough', 'metal'], glow: ['er', 'eg', 'eb'] }[slot]
  const same = { colour: plain.colour, surface: plain.rough, glow: plain.glow }[slot]
  for (let i = 0; i < data.length; i += 4) {
    for (let k = 0; k < keys.length; k++) spot[keys[k]] = own ? own[i + k] : Math.round((same[k] ?? 1) * 255)
    data.set(of(spot), i)
  }
  return { bytes: await pngOf(data, across), across }
}
