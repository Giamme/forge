// files.js: what comes into a model from outside, and what goes out of it: 3D files, drawings, pictures, a part that was
// copied; the model as a .glb, an .stl or a picture. And what is done to models on the wall.
import { html, nothing } from '../~kit/html.js'
import { NEW, create, duplicate, out, put as putFile, remove } from '../doc/acts.js'
import { copiesSay, listed } from '../ai/words.js'
import { baseOf, folderOf, placeOf, slugOf, titleOf, wordsOf } from '../doc/library.js'
import { ordered } from '../doc/edit.js'
import { EMPTY, readScene } from '../doc/scene.js'
import { take as takeIn } from '../doc/take.js'
import { glbOf, stlOf } from '../out/glb.js'
import { stampFor } from '../out/stamp.js'
import { modelFrom } from '../in/apart.js'
import { bodiesOf } from '../in/drawing.js'
import { KINDS, isThing } from '../in/files.js'
import { kindOfFile } from '../in/pack.js'
import { joined } from '../in/sets.js'
import { toBlob } from '../~kit/picture.js'
import { placed } from '../geo/build.js'
import { boxOf, boxSize } from '../geo/vec.js'
import { isPart } from './commands.js'
import { bakeAgain, game, oldIn } from './pairing.js'
import { MIMES, mimeOf, picturesOf } from './pictures.js'
import { newSize, standing } from './spot.js'
import { YOU } from './studio.js'

const LOTS = 40 * 1024 * 1024 // bytes of a file that is taken in
const MANY = 40 // things that are taken in at once

export const isModel = (name) => KINDS.includes(kindOfFile(name))
export const isPicture = (name) => kindOfFile(name) in MIMES
export const isDrawing = (name) => kindOfFile(name) === 'svg'

// ---- in

// seat puts an object where somebody points, or where the view looks, unless it says itself where it stands.
const seat = (studio, spot) => (object) => {
  const position = object.position ?? standing(studio, object, spot)
  return position.some(Boolean) ? ordered({ ...object, position }) : object
}

// take puts parts into the open model: objects as raw as a file has them, with the materials and movements they bring.
// With stays they lie where they lay; spot is where somebody points. What took a while to read says for which doc it
// was asked: nothing comes of it when the person has gone elsewhere since.
export function take(studio, parts, title, { stays = false, spot = null, doc = studio.doc } = {}) {
  if (doc !== studio.doc) return []
  const made = takeIn(doc.scene, parts, { seat: stays ? undefined : seat(studio, spot) })
  const names = made.objects.map((one) => one.name)
  studio.commit(made.scene, title, { pick: names })
  if (!stays) studio.stage.meet(names)
  return made.objects
}

// drawingIn makes bodies of an SVG.
export function drawingIn(studio, text, name = 'Drawing', how) {
  const height = newSize(studio)
  const made = bodiesOf(text, { height, depth: height * 0.08, bevel: height * 0.004, name })
  if (!made.objects.length) throw new Error('There is nothing in the drawing that can be given a thickness')
  return take(studio, made, `Add ${name}`, how)
}

// modelIn puts all of another model into the open one, as a group with its materials and movements.
const modelIn = (studio, { objects, materials, clips }, name, title, how) => take(studio, { objects: [{ name, children: objects }], materials, clips }, title, how)

// projectMenu offers the project's other models and its 3D files.
export function projectMenu(studio) {
  const { library, doc } = studio
  const models = library.models.filter((one) => one.path !== doc.folder)
  const line = (title, icon, work) => ({ title, icon, run: () => studio.attempt(work) })
  return [
    ...models.slice(0, 40).map((one) => line(wordsOf(one.name), 'box', async () => modelIn(studio, await library.scene(one), wordsOf(one.name), `Add ${wordsOf(one.name)}`, { doc }))),
    ...(models.length && library.others.length ? [null] : []),
    ...library.others.slice(0, 40).map(({ path }) => line(path, 'package', () => fileIn(studio, path))),
  ]
}

// paste takes in what was copied: a part of a model, a whole one, or a drawing.
export function paste(studio, text) {
  if (isPart(text)) {
    const { of, needs = [], ...part } = JSON.parse(text)
    const title = `Paste ${part.objects.length === 1 ? part.objects[0].name : `${part.objects.length} objects`}`
    // In another model a light body comes with its sculpt, which is not for the game there either.
    const more = of === studio.doc?.folder ? [] : needs.map((one) => ({ ...one, high: true, hidden: true }))
    return take(studio, { ...part, objects: [...part.objects, ...more] }, title, { stays: true })
  }
  if (/<svg[\s>]/.test(text)) return drawingIn(studio, text)
  if (text.trimStart().startsWith('{')) {
    const { scene } = readScene(text)
    return modelIn(studio, scene, scene.title ?? 'Model', `Paste ${scene.title ?? 'a model'}`)
  }
  throw new Error('What was copied is no part of a model and no drawing')
}

const notLarger = (size, path) => {
  if (size > LOTS) throw new Error(`${baseOf(path)} is larger than ${LOTS / 1024 / 1024} MB`)
}

// arrived are files from outside as something is made of them: [{ path, read }], where those that belong together are one
// (in/sets.js). files are [{ path, file }], where a path leads through the folder that somebody took. Of a folder with a
// model in it only that is meant, and what no model names is left where it is.
async function arrived(studio, files) {
  const meant = ({ path }) => isModel(path) || isDrawing(path) || isPicture(path)
  const inFolder = ({ path }) => path.includes('/')
  const many = files.filter(({ path }) => isModel(path)).length
  if (many > MANY) throw new Error(`There are ${many} models in it: ${MANY} at most at once`)
  const all = files.map(({ path, file }) => ({
    path,
    read: async () => {
      notLarger(file.size, path)
      return new Uint8Array(await file.arrayBuffer())
    },
  }))
  const got = await joined(all, () => studio.bridge.worker('./in/worker.js', { name: 'files' }))
  const wrong = got.files.find((one) => !meant(one) && !inFolder(one))
  if (wrong) throw new Error(`${wrong.path} is no 3D file, drawing or picture: it takes .glb, .gltf, .obj, .svg, .png, .jpg and .webp`)
  const some = got.files.filter((one) => meant(one) && (!many || !inFolder(one) || isModel(one.path)))
  if (!some.length) throw new Error('There is no 3D file, drawing or picture in it')
  if (some.length > MANY) throw new Error(`There are ${some.length} drawings and pictures in it: ${MANY} at most at once`)
  if (got.left.length) studio.say('Not all of it came along', `Left out: ${listed(got.left)}.`)
  return some
}

// kept writes a file that came from outside beside a model, where its scene finds it.
async function kept(studio, doc, path, bytes) {
  const { library } = studio
  const [stem, kind] = [slugOf(titleOf(path)) || 'file', kindOfFile(path)]
  let to = `${doc.folder}/parts/${stem}.${kind}`
  for (let i = 2; library.now.has(to) || studio.kept?.has(to); i++) to = `${doc.folder}/parts/${stem}-${i}.${kind}`
  ;(studio.kept ??= new Set()).add(to)
  await studio.act((on) => putFile(on, [[to, bytes]], YOU, `Bring in ${baseOf(path)}`))
  return to
}

// pictureFor keeps a picture that came from outside beside the open model, and answers where: somebody lets go of it over
// a body that they paint.
export async function pictureFor(studio, files) {
  studio.must()
  const [{ path, read }] = await arrived(studio, files)
  if (!isPicture(path)) throw new Error(`${baseOf(path)} is no picture: it takes .png, .jpg and .webp`)
  const to = await kept(studio, studio.doc, path, await read())
  studio.images = [...new Set([...(studio.images ?? []), to])]
  return to
}

// fileIn puts a 3D file of the project into the open model, in one piece.
export async function fileIn(studio, path, { doc = studio.doc, name = titleOf(path), ...how } = {}) {
  // One that is no size for a thing gets one that fits.
  const fits = isThing(Math.max(...boxSize(boxOf((await studio.shelf.load(path)).positions))))
  const { left } = await studio.shelf.open(path)
  if (left.length) studio.say(`Not all of ${baseOf(path)} is there`, `Left out: ${listed(left)}.`)
  return take(studio, { objects: [{ name, shape: 'file', file: path, ...(fits ? {} : { size: newSize(studio) }) }] }, `Add ${name}`, { doc, ...how })
}

// bring takes in files from outside, one step for each: where somebody points, the second beside the first. files are as
// view/carried.js gives them.
export async function bring(studio, files, spot = null) {
  studio.must()
  const { doc } = studio
  await put(studio, doc, await arrived(studio, files), spot)
}

async function put(studio, doc, files, spot = null) {
  for (const [i, { path, read }] of files.entries()) {
    const how = { doc, spot: spot && i ? { at: spot.at, taken: true } : spot }
    const bytes = await read()
    notLarger(bytes.length, path)
    if (isModel(path)) await fileIn(studio, await kept(studio, doc, path, bytes), { ...how, name: titleOf(path) })
    else if (isDrawing(path)) drawingIn(studio, new TextDecoder().decode(bytes), titleOf(path), how)
    else await pictureIn(studio, path, bytes, how)
  }
}

// pictureIn stands a picture up in the model, as a sheet with it on.
async function pictureIn(studio, path, bytes, how) {
  const image = await createImageBitmap(new Blob([bytes], { type: mimeOf(path) }))
  const map = await kept(studio, how.doc, path, bytes)
  const high = newSize(studio)
  const name = titleOf(path)
  const wide = Math.round(((high * image.width) / image.height) * 1e4) / 1e4
  take(studio, { objects: [{ name, shape: 'plane', size: [wide, high], rotation: [90, 0, 0], material: name }], materials: { [name]: { color: '#ffffff', roughness: 0.9, map } } }, `Add ${name}`, how)
}

// ---- new models

// fresh makes a new model of a scene, and opens it unless the person has gone elsewhere since they asked for it: went is
// where they were then.
export async function fresh(studio, name, scene = EMPTY, went = studio.went, files = []) {
  const path = await studio.act((on) => create(on, name, scene, YOU, undefined, files))
  if (went === studio.went) return studio.open(path)
  studio.say(`${wordsOf(baseOf(path))} is among the models now`)
  return null
}

// modelOf makes a model of a 3D file of the project: of its parts, with the movements it brings.
export async function modelOf(studio, path) {
  const { went } = studio
  const { scene, files } = await modelFrom(studio.shelf, path, NEW)
  return fresh(studio, titleOf(path), scene, went, files)
}

// dropped is what becomes of files that a person lets go of over the wall: each a model of its own.
export async function dropped(studio, files) {
  for (const one of await arrived(studio, files)) {
    const doc = await fresh(studio, titleOf(one.path))
    if (doc) await put(studio, doc, [one])
    if (!doc || doc !== studio.doc) return
    studio.stage.fit()
  }
}

export const copyModels = (studio, models) =>
  studio.act(async (on) => {
    const made = []
    for (const { path } of models) made.push(await duplicate(on, path, YOU))
    return made
  }, (made) => made)

// removeModels goes back to the wall first, so that a model which was open there does not seem to be taken away by somebody else.
export async function removeModels(studio, models) {
  if (!studio.tab && models.some(({ path }) => path === studio.doc?.folder)) studio.turnTo('wall')
  await studio.act((on) => remove(on, models.map((model) => model.path), YOU), () => [])
  studio.say(models.length === 1 ? `${wordsOf(models[0].name)} is gone` : `${models.length} models are gone`, 'Undo brings back what was there.')
}

// ---- out

// bytes is the open model as a file. What is high-poly stays out of it unless high says else, or has an .stl of it.
async function bytes(studio, kind, how = {}) {
  const { name, text, path, folder } = studio.doc
  const { scene } = game(studio.doc.scene, { ...how, instead: kind === 'stl' })
  // A file that is only looked at is what it is.
  if (kind === 'glb' && kindOfFile(path) === kind) return studio.library.bytes(path)
  const title = scene.title ?? wordsOf(name)
  await studio.builder.ready(scene)
  if (scene !== studio.doc.scene && !placed(scene, studio.builder).some(({ made }) => made?.mesh.index.length)) throw new Error('All of it is high-poly: make the light version first')
  if (kind === 'stl') return stlOf(scene, studio.builder, { title })
  await studio.coats.packed(scene)
  return glbOf(scene, studio.builder, { title, stamp: stampFor(text, folder), pictures: await picturesOf(scene, (path) => studio.library.bytes(path)) })
}

// intoProject writes a file that was made of a model where the project wants it, which may be several places. more is said
// with it.
export async function intoProject(studio, paths, data, more = '') {
  studio.must()
  const name = baseOf(paths[0])
  await studio.act((on) => out(on, paths, data, YOU))
  studio.say(paths.length > 1 ? `${name} is in the project, ${paths.length} times` : `${name} is in the project`, [`${paths.join(', ')}, ${sized(data.length)}`, more].filter(Boolean).join('. '))
  return paths
}

// exportInto writes the model's .glb where the project has it, and beside its scene the first time.
export async function exportInto(studio) {
  studio.must()
  const { library, doc: { folder: path, name } } = studio
  const paths = await intoProject(studio, library.goesTo({ path, name }), await bytes(studio, 'glb'), [copiesSay(library.copiesOf({ path })), game(studio.doc.scene).left].filter(Boolean).join(' '))
  await looksOld(studio, () => exportInto(studio))
  return paths
}

// looksOld keeps what there is to say of light versions in a file that was just written which are not as they were baked any more, and
// how it is written once more.
async function looksOld(studio, again, how) {
  const { doc } = studio
  const old = await oldIn(studio, how)
  studio.old = old && studio.doc === doc ? { ...old, doc, scene: doc.scene, again } : null
  studio.draw()
}

// oldLine says so over the view, until somebody bakes them again, goes on with the model or closes it.
export function oldLine(studio) {
  const { old, doc } = studio
  if (!old || old.doc !== doc || old.scene !== doc.scene) return nothing
  const close = () => ((studio.old = null), studio.draw())
  const does = () => studio.attempt(async () => (close(), await bakeAgain(studio, old.pairs), await old.again()))
  return strip({ icon: 'alert', says: html`<b>The file is not up to date.</b> ${old.says}`, whole: true, key: 'Bake, and write it again', does, close })
}

// exportTo writes it where the person says, as beside the other models of a page or a game. From then on it goes there.
export async function exportTo(studio) {
  studio.must()
  const { bridge, library, doc } = studio
  const file = `${doc.name}.glb`
  const like = library.exports({ path: doc.folder }).find((one) => folderOf(one.path) !== doc.folder) ?? library.files.find((one) => one.kind === 'glb' && !one.path.startsWith(`${folderOf(doc.folder)}/`))
  const { value } = await bridge.ui.prompt({ title: 'Where does the project want it?', text: 'Say a folder, or a file with its name. From then on Model writes it there, each time that you export it.', label: 'Place in the project', value: like ? `${folderOf(like.path)}/${file}`.replace(/^\//, '') : file, confirm: 'Write it' })
  if (!value?.trim()) return null
  const path = placeOf(/\.glb\/?$/i.test(value.trim()) ? value : `${value}/${file}`)
  const there = library.file(path)
  if (there && library.madeOf(there)?.path !== doc.folder) {
    const { confirmed } = await bridge.ui.confirm({ title: `Write over ${baseOf(path)}?`, text: `${path} does not say that it was made of this model. Undo brings it back.`, confirm: 'Write over it' })
    if (!confirmed) return null
  }
  await intoProject(studio, [path], await bytes(studio, 'glb'), game(doc.scene).left)
  await looksOld(studio, () => exportInto(studio)) // it goes there from now on
  return [path]
}

// give saves a file among the person's downloads. The app lets a page do that for some seconds after a press: where the
// file took longer to make, a line over the view says that it is ready, and the press on its key saves it.
export async function give(studio, file) {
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
  return strip({ icon: 'download', says: html`<b>${ready.name}</b> is ready`, key: 'Save it', does: () => studio.attempt(() => give(studio, ready)), close: () => ((studio.ready = null), studio.draw()) })
}

// folderLine says why something did not come in that lies in a folder with others, and has the person choose that folder.
export function folderLine(studio) {
  const { wanted } = studio
  if (wanted?.went !== studio.went) return nothing
  const close = () => ((studio.wanted = null), studio.draw())
  return strip({ icon: 'folder-input', says: wanted.why, whole: true, key: 'Choose the folder', does: () => (close(), wanted.choose()), close })
}

// strip is a line over the view: what there is to know, a key for what can be done about it, and one that closes it. With
// whole it has as many lines as it takes to say all of it.
const strip = ({ icon, says, whole = false, key, does, close }) => html`<div class="strip" role="status" ?data-whole=${whole}>
  <fd-icon name=${icon} size="14"></fd-icon><span>${says}</span>
  <button type="button" class="fd-key" data-size="small" data-variant="primary" @click=${does}>${key}</button>
  <button type="button" class="fd-tool" aria-label="Close" @click=${close}><fd-icon name="x" size="14"></fd-icon></button>
</div>`

export async function save(studio, kind, how = {}) {
  const { doc } = studio
  const { left } = game(doc.scene, how)
  await give(studio, { name: `${doc.name}${how.high ? '-high' : ''}.${kind}`, data: await bytes(studio, kind, how) })
  if (left) studio.say(`Saved for the game`, `${left}.`)
  if (kind === 'glb') await looksOld(studio, () => save(studio, kind, how), how)
}

const LONG = 1920 // pixels of a picture's longer side
const DRAWN = 1200 // ms that drawing one may take

export async function savePicture(studio, how = {}) {
  const { stage, doc } = studio
  const canvas = await stage.picture({ width: Math.round(LONG * Math.min(1, stage.shape)), within: DRAWN, ...how })
  await give(studio, { name: `${doc.name}.png`, data: await toBlob(canvas, 'image/png') })
}

export const sized = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
