// acts.js: what is done to a project's models as files: made, copied, renamed, thrown away, written out. Each is one
// step that can be taken back. `on` is { steps, library }, by who does it.
import { readScene } from './scene.js'
import { write } from './format.js'
import { FILE } from './doc.js'
import { at } from './steps.js'
import { slugOf, wordsOf } from './library.js'

const taken = (library, path) => library.model(path) !== null

// create puts a new model into the project and answers its folder. scene is one of doc/scene.js.
export async function create({ steps, library }, name, scene, by, title = `New model: ${name}`) {
  const path = library.freshPath(name)
  await steps.run({ title, by }, (work) => work.create(`${path}/${FILE}`, write({ ...scene, title: scene.title ?? wordsOf(path.slice(path.lastIndexOf('/') + 1)) })))
  await library.load()
  return path
}

export async function duplicate({ steps, library }, path, by) {
  const text = (await steps.bridge.files.read(at(`${path}/${FILE}`))).text
  const { scene } = readScene(text)
  const from = library.model(path)?.name ?? path
  return create({ steps, library }, `${from} copy`, { ...scene, title: `${scene.title ?? wordsOf(from)}, a copy` }, by, `Copy ${from}`)
}

// rename gives a model another name, and its folder with it. It answers the new folder.
export async function rename({ steps, library }, path, name, by) {
  const slug = slugOf(name)
  if (!slug) throw new Error('A name needs letters or numbers')
  const old = path.slice(path.lastIndexOf('/') + 1)
  if (slug === old) return path
  const to = `${path.slice(0, path.lastIndexOf('/'))}/${slug}`
  if (taken(library, to)) throw new Error(`there is a model called ${slug} already`)
  await steps.run({ title: `Rename ${old} to ${slug}`, by }, (work) => work.move(path, to))
  await library.load()
  return to
}

export async function remove({ steps, library }, paths, by) {
  const names = paths.map((path) => path.slice(path.lastIndexOf('/') + 1))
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
