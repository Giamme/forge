// files.js: what comes into a model from outside, and what goes out of it: 3D files, drawings, pictures, a part that was
// copied; the model as a .glb, an .stl or a picture. And what is done to models on the wall.
import { html, nothing } from '../~kit/html.js'
import { create, duplicate, put as putFile, remove } from '../doc/acts.js'
import { baseOf, slugOf, stemOf, wordsOf } from '../doc/library.js'
import { EMPTY, namesOf, readObject, readScene } from '../doc/scene.js'
import { take as takeIn } from '../doc/take.js'
import { glbOf, stlOf } from '../out/glb.js'
import { stampOf } from '../out/stamp.js'
import { bodiesOf } from '../in/drawing.js'
import { KINDS, kindOfFile } from '../in/files.js'
import { toBlob } from '../~kit/picture.js'
import { boxOf, boxSize } from '../geo/vec.js'
import { isPart } from './commands.js'
import { MIMES, mimeOf, picturesOf } from './pictures.js'
import { YOU } from './studio.js'

const strict = (used) => ({ used, say: (where) => (_, message) => { throw new Error(`${where}: ${message}`) }, strict: false }) // prettier-ignore
const LOTS = 40 * 1024 * 1024 // bytes of a file that is taken in

export const isModel = (name) => KINDS.includes(kindOfFile(name))
export const isPicture = (name) => kindOfFile(name) in MIMES
export const isDrawing = (name) => kindOfFile(name) === 'svg'

// ---- in

// seat puts a new object where the view looks, unless it says where it stands.
function seat(studio) {
  const [x, , z] = studio.stage.middle()
  return (object) => (object.position ? object : { ...object, position: [x, 0, z] })
}

// take puts parts into the open model: objects as raw as a file has them, with the materials and movements they bring.
export function take(studio, parts, title, how = {}) {
  const made = takeIn(studio.doc.scene, parts, { where: how.where, seat: how.stays ? undefined : seat(studio) })
  studio.commit(made.scene, title, { pick: made.objects.map((one) => one.name) })
  return made.objects
}

// drawingIn makes bodies of an SVG.
export function drawingIn(studio, text, name = 'Drawing') {
  const made = bodiesOf(text, { height: studio.stage.step * 100, depth: studio.stage.step * 8, bevel: studio.stage.step * 0.4, name })
  if (!made.objects.length) throw new Error('There is nothing in the drawing that can be given a thickness')
  return take(studio, made, `Add ${name}`)
}

// paste takes in what was copied: a part of a model, a whole one, or a drawing.
export function paste(studio, text) {
  if (isPart(text)) {
    const part = JSON.parse(text)
    return take(studio, part, `Paste ${part.objects.length === 1 ? part.objects[0].name : `${part.objects.length} objects`}`, { stays: true })
  }
  if (/<svg[\s>]/.test(text)) return drawingIn(studio, text)
  if (text.trimStart().startsWith('{')) {
    const { scene } = readScene(text)
    return take(studio, { objects: [{ name: scene.title ?? 'Model', children: scene.objects }], materials: scene.materials, clips: scene.clips }, `Paste ${scene.title ?? 'a model'}`)
  }
  throw new Error('What was copied is no part of a model and no drawing')
}

const bytesOf = async (file) => {
  if (file.size > LOTS) throw new Error(`${file.name} is larger than ${LOTS / 1024 / 1024} MB`)
  return new Uint8Array(await file.arrayBuffer())
}

// kept writes a file that came from outside beside the open model, where its scene finds it.
async function kept(studio, name, bytes) {
  const { doc, library } = studio
  const [stem, kind] = [slugOf(stemOf(name)) || 'file', kindOfFile(name)]
  let path = `${doc.folder}/parts/${stem}.${kind}`
  for (let i = 2; library.file(path) || studio.kept?.has(path); i++) path = `${doc.folder}/parts/${stem}-${i}.${kind}`
  ;(studio.kept ??= new Set()).add(path)
  await studio.act((on) => putFile(on, path, bytes, YOU, `Bring in ${name}`))
  return path
}

// fileIn puts a 3D file of the project into the open model.
export async function fileIn(studio, path) {
  const size = Math.max(...boxSize(boxOf((await studio.shelf.load(path)).positions)))
  // Files come in every unit: what is no size for a thing gets one that fits the view.
  const fits = size > 0.005 && size < 200
  return take(studio, { objects: [{ name: wordsOf(stemOf(path)), shape: 'file', file: path, ...(fits ? {} : { size: Math.round(studio.stage.step * 1000) / 10 }) }] }, `Add ${baseOf(path)}`)
}

// bring takes in files from outside, one step for each.
export async function bring(studio, files) {
  for (const file of files) {
    if (isModel(file.name)) await fileIn(studio, await kept(studio, file.name, await bytesOf(file)))
    else if (isDrawing(file.name)) drawingIn(studio, await file.text(), wordsOf(stemOf(file.name)))
    else if (isPicture(file.name)) await pictureIn(studio, file)
    else throw new Error(`${file.name} is no 3D file, drawing or picture: it takes .glb, .gltf, .obj, .svg, .png, .jpg and .webp`)
  }
}

// pictureIn stands a picture up in the model, as a sheet with it on.
async function pictureIn(studio, file) {
  const bytes = await bytesOf(file)
  const image = await createImageBitmap(new Blob([bytes], { type: mimeOf(file.name) }))
  const map = await kept(studio, file.name, bytes)
  const high = studio.stage.step * 100
  const name = wordsOf(stemOf(file.name))
  const wide = Math.round(((high * image.width) / image.height) * 1e4) / 1e4
  take(studio, { objects: [{ name, shape: 'plane', size: [wide, high], rotation: [90, 0, 0], position: [studio.stage.middle()[0], high / 2, studio.stage.middle()[2]], material: name }], materials: { [name]: { color: '#ffffff', roughness: 0.9, map } } }, `Add ${name}`)
}

// ---- new models

// fresh makes a new model of a scene and opens it.
export async function fresh(studio, name, scene = EMPTY) {
  const path = await studio.act((on) => create(on, name, scene, YOU))
  return studio.open(path)
}

// modelOf makes a model that has a 3D file of the project in it.
export async function modelOf(studio, path) {
  const name = wordsOf(stemOf(path))
  const object = readObject({ name, shape: 'file', file: path }, strict(namesOf(EMPTY)))
  return fresh(studio, name, { ...EMPTY, objects: [object] })
}

// dropped is what becomes of files that a person lets go of over the wall: each a model of its own.
export async function dropped(studio, files) {
  for (const file of files) {
    if (!isModel(file.name) && !isDrawing(file.name) && !isPicture(file.name)) throw new Error(`${file.name} is no 3D file, drawing or picture`)
    await fresh(studio, wordsOf(stemOf(file.name)))
    await bring(studio, [file])
    studio.stage.fit()
  }
}

export async function copyModels(studio, models) {
  const made = []
  for (const model of models) made.push(await studio.act((on) => duplicate(on, model.path, YOU)))
  studio.mark(made)
}

export async function removeModels(studio, models) {
  await studio.act((on) => remove(on, models.map((model) => model.path), YOU))
  studio.mark([])
  studio.say(models.length === 1 ? `${models[0].name} is gone` : `${models.length} models are gone`, 'Undo brings back what was there.')
}

// ---- out

async function bytes(studio, kind) {
  const { scene, name, text } = studio.doc
  const title = scene.title ?? wordsOf(name)
  await studio.builder.ready(scene)
  if (kind === 'stl') return stlOf(scene, studio.builder, { title })
  return glbOf(scene, studio.builder, { title, stamp: stampOf(text), pictures: await picturesOf(scene, (path) => studio.library.bytes(path)) })
}

// exportInto writes the model as a .glb beside its scene, for whatever uses it.
export async function exportInto(studio) {
  const { doc } = studio
  const path = `${doc.folder}/${doc.name}.glb`
  const made = await bytes(studio, 'glb')
  await studio.act((on) => putFile(on, path, made, YOU, `Export ${doc.name}.glb`))
  studio.say(`${doc.name}.glb is in the project`, `${path}, ${sized(made.length)}`)
  return path
}

// give saves a file among the person's downloads. The app lets a page do that for some seconds after a press: where the
// file took longer to make, a line over the view says that it is ready, and the press on its key saves it.
async function give(studio, file) {
  try {
    await studio.bridge.ui.save(file)
    studio.ready = null
  } catch (error) {
    if (error.kind !== 'permission') throw error
    studio.ready = file
  }
  studio.draw()
}

export function readyLine(studio) {
  const { ready } = studio
  if (!ready) return nothing
  const done = () => ((studio.ready = null), studio.draw())
  return html`<div class="strip" role="status">
    <fd-icon name="download" size="14"></fd-icon><span><b>${ready.name}</b> is ready</span>
    <button type="button" class="fd-key" data-size="small" data-variant="primary" @click=${() => studio.attempt(() => give(studio, ready))}>Save it</button>
    <button type="button" class="fd-tool" aria-label="Close" @click=${done}><fd-icon name="x" size="14"></fd-icon></button>
  </div>`
}

export async function save(studio, kind) {
  const { doc } = studio
  await give(studio, { name: `${doc.name}.${kind}`, data: await bytes(studio, kind) })
}

const LONG = 1920 // pixels of a picture's longer side
const DRAWN = 1200 // ms that drawing one may take

export async function savePicture(studio, how = {}) {
  const { stage, doc } = studio
  const canvas = await stage.picture({ width: Math.round(LONG * Math.min(1, stage.shape)), within: DRAWN, ...how })
  await give(studio, { name: `${doc.name}.png`, data: await toBlob(canvas, 'image/png') })
}

export const sized = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
