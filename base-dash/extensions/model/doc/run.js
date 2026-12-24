// run.js: the models that a run of Forge changed, as they were where it began and as they are where its work stands (the
// kit's run-files.js, by the actions of the manifest).
import { bothOf, changesOf as changes, commitOf, read } from '../~kit/run-files.js'
import { FILE } from './doc.js'
import { walk } from './scene.js'
import { FOLDER } from './steps.js'

// What can have become of a model, as a page says it.
export const HOW = { changed: 'Changed', new: 'New', moved: 'Renamed', gone: 'Gone' }

// modelIn is the folder of a model whose scene lies at a path, or null for any other file.
const modelIn = (path) => (path?.startsWith(`${FOLDER}/`) && path.endsWith(`/${FILE}`) && path.split('/').length === 3 ? path.slice(0, -FILE.length - 1) : null)

// models are those that some files belong to: path is the model's folder, was the one that it lay in before.
const models = (files) =>
  files.flatMap(({ path, was, how }) => {
    const [now, before] = [modelIn(path), modelIn(was)]
    if (now) return { path: now, was: before, how: before ? how : 'new' }
    return before ? { path: before, was: before, how: 'gone' } : [] // it lies elsewhere now
  })

// changesOf are those of a run: {goal, list: [{path, was, how, from, to}]}, how being one of HOW.
export const changesOf = (bridge, about) => changes(bridge, about, models)

const sceneAt = (bridge) => (commit, path) => read(bridge, 'scene', { at: `${commit}:${path}/${FILE}` })

// textsOf reads what some of them said before and say now: each gets {before, after}, null where there was or is none.
export const textsOf = (bridge, list, came) => bothOf(list, sceneAt(bridge), came)

// committed is what the last commit has of a model's file, or null.
export async function committed(bridge, path) {
  const commit = await commitOf(bridge, ['HEAD'])
  return commit && sceneAt(bridge)(commit, path)
}

// apart says what is another between two maps: the names that came, that went, and that changed.
const apart = (was, is) => ({
  came: [...is.keys()].filter((name) => !was.has(name)),
  went: [...was.keys()].filter((name) => !is.has(name)),
  changed: [...is.keys()].filter((name) => was.has(name) && was.get(name) !== is.get(name)),
})
const texts = (map = {}) => new Map(Object.entries(map).map(([name, value]) => [name, JSON.stringify(value)]))

// differences are those between two versions of a model, either of which may be null: of its objects, its materials (looks)
// and its movements (clips), and whether the world around it is another. An object is told by what it has itself and by
// what it is in, not by its parts.
export function differences(before, after) {
  const objects = (scene) => {
    const out = new Map()
    if (scene) walk(scene, ({ children: _, ...own }, parent) => void out.set(own.name, JSON.stringify({ ...own, in: parent?.name ?? null })))
    return out
  }
  return {
    objects: apart(objects(before), objects(after)),
    looks: apart(texts(before?.materials), texts(after?.materials)),
    clips: apart(texts(before?.clips), texts(after?.clips)),
    world: JSON.stringify(before?.world ?? {}) !== JSON.stringify(after?.world ?? {}),
  }
}

// fieldsOf names the fields in which two versions of one thing differ.
export const fieldsOf = (before, after) => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => key !== 'children' && JSON.stringify(before[key]) !== JSON.stringify(after[key]))
