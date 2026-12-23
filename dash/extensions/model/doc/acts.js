// acts.js: what is done to a project's models as files: made, copied, renamed, thrown away, written out. Each is one
// step that can be taken back. `on` is { steps, library }, by who does it.
import { diff } from '../~kit/patch.js'
import { readScene } from './scene.js'
import { write } from './format.js'
import { FILE } from './doc.js'
import { at } from './steps.js'
import { worded } from './edit.js'
import { slugOf } from './library.js'

const taken = (library, path) => library.model(path) !== null
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1)

// titled is a scene as the model in a folder keeps it: a title that only says what the folder is called is left out,
// since it would be wrong once the folder has another name.
export function titled(scene, path) {
  const name = nameOf(path)
  return scene.title && [name, name.replace(/-\d+$/, '')].includes(slugOf(scene.title)) ? worded(scene, { title: null }) : scene
}

// create puts a new model into the project and answers its folder. scene is one of doc/scene.js.
export async function create({ steps, library }, name, scene, by, title = `New model: ${name}`) {
  const path = library.freshPath(name)
  await steps.run({ title, by }, (work) => work.create(`${path}/${FILE}`, write(titled(scene, path))))
  await library.load()
  return path
}

// putText has a model's file say something else, also one that does not read, and rewrite has it say another scene.
export async function putText({ steps, library }, path, text, by, title) {
  const file = `${path}/${FILE}`
  await steps.run({ title, by }, async (work) => {
    const before = (await work.read(file)) ?? ''
    await work.put(file, text)
    work.notes.push({ path: file, hunks: diff(before, text) })
  })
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
  const to = library.freshPath(`${from} copy`)
  const { title } = titled(scene, path)
  const copy = moved(write(worded(scene, { title: title ? `${title}, a copy` : null })), path, to)
  const files = []
  for (const one of ownFiles(text, path)) {
    try {
      files.push([to + one.slice(path.length), await library.bytes(one)])
    } catch {
      // It is not there for the first one either.
    }
  }
  await steps.run({ title: `Copy ${from}`, by }, async (work) => {
    await work.create(`${to}/${FILE}`, copy)
    for (const [name, bytes] of files) await work.create(name, bytes)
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
  const to = `${path.slice(0, path.lastIndexOf('/'))}/${slug}`
  if (taken(library, to)) throw new Error(`there is a model called ${slug} already`)
  const exported = library.file(`${path}/${old}.glb`)
  await steps.run({ title: `Rename ${old} to ${slug}`, by }, async (work) => {
    await work.move(path, to)
    if (exported) await work.move(`${to}/${old}.glb`, `${to}/${slug}.glb`)
    const text = (await work.read(`${to}/${FILE}`)) ?? ''
    const now = moved(text, path, to)
    if (now === text) return
    await work.put(`${to}/${FILE}`, now)
    work.notes.push({ path: `${to}/${FILE}`, hunks: diff(text, now) })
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

// put writes a file beside a model, or anywhere the extension may write: bytes, or a text. One that is there is
// replaced, which is taken back as well.
export async function put({ steps, library }, path, content, by, title) {
  await steps.run({ title, by }, async (work) => {
    if (library.file(path)) await work.remove(path)
    await work.create(path, content)
  })
  await library.load()
  return path
}
