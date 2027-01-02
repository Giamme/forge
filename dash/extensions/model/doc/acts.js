// acts.js: what is done to a project's models as files: made, copied, renamed, thrown away, written out. Each is one
// step that can be taken back. `on` is { steps, library }, by who does it.
import { readScene } from './scene.js'
import { write } from './format.js'
import { FILE } from './doc.js'
import { FOLDER, at } from './steps.js'
import { worded } from './edit.js'
import { baseOf, folderOf, slugOf } from './library.js'
import { restamped } from '../out/glb.js'
import { stampFor } from '../out/stamp.js'

const taken = (library, path) => library.model(path) !== null
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1)

// titled is a scene as the model in a folder keeps it: a title that only says what the folder is called is left out,
// since it would be wrong once the folder has another name.
export function titled(scene, path) {
  const name = nameOf(path)
  return scene.title && [name, name.replace(/-\d+$/, '')].includes(slugOf(scene.title)) ? worded(scene, { title: null }) : scene
}

// begin has a step make the file of a new model, and answers its folder. text(path) is what the file says in that folder.
async function begin(work, library, name, text) {
  const file = await work.create((taken) => `${library.freshPath(name, (path) => taken(`${path}/${FILE}`))}/${FILE}`, (file) => text(folderOf(file)))
  return folderOf(file)
}

// NEW stands for the folder of a model that has none yet, in the paths of files that go into it.
export const NEW = `${FOLDER}/…`

// create puts a new model into the project and answers its folder. scene is one of doc/scene.js; files are those that it is
// made of besides, [path, bytes] each, which it names as if they were in NEW.
export async function create({ steps, library }, name, scene, by, title = `New model: ${name}`, files = []) {
  let path
  await steps.run({ title, by }, async (work) => {
    path = await begin(work, library, name, (path) => moved(write(titled(scene, path)), NEW, path))
    for (const [file, bytes] of files) await work.create(path + file.slice(NEW.length), bytes)
  })
  await library.load()
  return path
}

// putText has a model's file say something else, also one that does not read, and rewrite has it say another scene.
export async function putText({ steps, library }, path, text, by, title) {
  await steps.run({ title, by }, (work) => work.write(`${path}/${FILE}`, text))
  await library.load()
}
export const rewrite = (on, path, scene, by, title) => putText(on, path, write(titled(scene, path)), by, title)

// Files that lie in a model's own folder are named in its scene by their path in the project. ownFiles are those, and
// moved is the scene's text once the folder has another name.
const ownFiles = (text, path) => [...new Set([...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, one]) => one).filter((one) => one.startsWith(`${path}/`)))]
const moved = (text, path, to) => text.replaceAll(`"${path}/`, `"${to}/`)

// duplicate makes a copy of a model, with the files that lie in its folder.
export async function duplicate({ steps, library }, path, by) {
  const text = (await steps.bridge.files.read(at(`${path}/${FILE}`))).text
  const { scene } = readScene(text)
  const from = library.model(path)?.name ?? path
  const { title } = titled(scene, path)
  const copy = write(worded(scene, { title: title ? `${title}, a copy` : null }))
  const files = []
  for (const one of ownFiles(text, path)) {
    try {
      files.push([one.slice(path.length), await library.bytes(one)])
    } catch {
      // It is not there for the first one either.
    }
  }
  let to
  await steps.run({ title: `Copy ${from}`, by }, async (work) => {
    to = await begin(work, library, `${from} copy`, (to) => moved(copy, path, to))
    for (const [name, bytes] of files) await work.create(to + name, bytes)
  })
  await library.load()
  return to
}

// rename gives a model another name, and its folder with it. It answers the new folder.
export async function rename({ steps, library }, path, name, by) {
  const slug = slugOf(name)
  if (!slug) throw new Error('A name needs letters or numbers')
  const old = nameOf(path)
  if (slug === old) return path
  const to = `${folderOf(path)}/${slug}`
  if (taken(library, to)) throw new Error(`there is a model called ${slug} already`)
  const beside = `${path}/${old}.glb`
  const exported = library.file(beside)
  // What it was written out as elsewhere stays there, and says of which model it is now.
  const elsewhere = []
  for (const one of library.exports({ path }).filter((one) => folderOf(one.path) !== path)) elsewhere.push({ one, bytes: await library.bytes(one.path) })
  await steps.run({ title: `Rename ${old} to ${slug}`, by }, async (work) => {
    await work.move(path, to)
    if (exported) await work.move(`${to}/${old}.glb`, `${to}/${slug}.glb`)
    const text = await work.read(`${to}/${FILE}`)
    const now = moved(text, path, to)
    await work.write(`${to}/${FILE}`, now)
    for (const { one, bytes } of elsewhere) {
      const stamp = library.isOlder(one, text) ? { of: to } : stampFor(now, to)
      const copied = library.stamps.of(one)?.at === beside && { at: `${to}/${slug}.glb` }
      await work.remove(one.path)
      await work.create(one.path, restamped(bytes, { ...stamp, ...copied }))
    }
  })
  await library.load()
  return to
}

export async function remove({ steps, library }, paths, by) {
  const names = paths.map(nameOf)
  await steps.run({ title: names.length === 1 ? `Delete ${names[0]}` : `Delete ${names.length} models`, by }, async (work) => {
    for (const path of paths) await work.remove(path)
  })
  await library.load()
}

// put writes a file beside a model, or anywhere the extension may write: bytes, or a text. files are [path, content] of
// each. One that is there is replaced, which is taken back as well. onto is a step that it is a part of: that one keeps its
// title, and one undo takes back both.
export async function put({ steps, library }, files, by, title, onto = null) {
  await steps.run({ title: onto?.title ?? title, by, id: () => onto?.id ?? null }, async (work) => {
    if (onto) work.notes.push(...onto.files)
    for (const [path, content] of files) {
      if (library.now.has(path)) await work.remove(path)
      await work.create(path, content)
    }
  })
  await library.load()
}

// out writes what was made of a model to each of some paths. A .glb says of itself where that is.
export function out(on, paths, bytes, by) {
  const of = (path) => (/\.glb$/i.test(path) ? restamped(bytes, { at: path }) : bytes)
  return put(on, paths.map((path) => [path, of(path)]), by, `Export ${baseOf(paths[0])}`)
}
