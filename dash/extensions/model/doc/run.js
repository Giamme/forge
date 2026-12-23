// run.js: the models that a run of Forge changed, as they were where it began and as they are where its work stands. Git
// says so, at any commit and without a checkout, by the actions of the manifest, which only read.
import { FILE } from './doc.js'
import { walk } from './scene.js'
import { FOLDER } from './steps.js'

const AT_ONCE = 3 // the app runs four of an extension's reads at once
const RETRIES = 40

// ask runs one of them, and once more when the extension's other pages took every place. null when git knows no such thing.
async function ask(bridge, name, fields) {
  for (let turn = 0; ; turn++) {
    try {
      const { stdout, code, truncated } = await bridge.act(name, fields)
      return code || truncated ? null : stdout
    } catch (error) {
      if (error.kind !== 'busy' || turn === RETRIES) throw error
      await new Promise((done) => setTimeout(done, 80 + Math.random() * 80))
    }
  }
}

// first is the commit of the first of some names that leads to one.
async function first(bridge, refs) {
  for (const ref of refs) {
    const commit = ref && (await ask(bridge, 'commit', { ref }))?.trim()
    if (commit) return commit
  }
  return null
}

// spanOf is the pair of commits, { goal, from, to }, between which a run changed the project. The branch of a run goes
// away once it is merged: then the commit that was accepted says it. to is null for a run that has nothing yet.
export async function spanOf(bridge, run) {
  const said = await bridge.runs.get({ run })
  const { goal = '', run_id: id, integration, final_review: review, base } = said.run && typeof said.run === 'object' ? said.run : said
  const from = await first(bridge, [integration?.base, review?.base, base])
  const to = from && (await first(bridge, [`forge/${id}-integration`, integration?.accepted, review?.integration, review?.tip]))
  return { goal: goal || id, from, to }
}

// What can have become of a model, as a page says it.
export const HOW = { changed: 'Changed', new: 'New', moved: 'Renamed', gone: 'Gone' }
const SIGNS = { A: 'new', C: 'new', D: 'gone', R: 'moved' }

// modelIn is the folder of a model whose scene lies at a path, or null for any other file.
const modelIn = (path) => (path.startsWith(`${FOLDER}/`) && path.endsWith(`/${FILE}`) && path.split('/').length === 3 ? path.slice(0, -FILE.length - 1) : null)

// changesIn lists the models that are others at the second commit: { path, was, how, from, to }. path is the model's
// folder; was is where it lay before, null for a new one; how is one of HOW. One that was renamed and changed is changed.
export async function changesIn(bridge, { from, to }) {
  const words = ((await ask(bridge, 'changed', { from, to })) ?? '').split('\0')
  const list = []
  for (let i = 0; i + 1 < words.length; ) {
    const sign = words[i]
    const two = /^[RC]/.test(sign)
    const [before, now] = [modelIn(words[i + 1]), modelIn(two ? words[i + 2] : words[i + 1])]
    i += two ? 3 : 2
    const how = /^R/.test(sign) && sign !== 'R100' ? 'changed' : (SIGNS[sign[0]] ?? 'changed')
    if (now) list.push({ path: now, was: how === 'new' ? null : (before ?? now), how: before ? how : 'new', from, to })
    else if (before && two) list.push({ path: before, was: before, how: 'gone', from, to })
  }
  return list
}

// changesOf are those of a run.
export async function changesOf(bridge, { run }) {
  const { goal, from, to } = await spanOf(bridge, run)
  return { goal, list: to && to !== from ? await changesIn(bridge, { from, to }) : [] }
}

// textsOf reads what some of them said before and say now: each gets { before, after }, null where there was or is none.
// came is told of each that is there.
export async function textsOf(bridge, list, came = () => {}) {
  const line = [...list]
  const at = (commit, path) => ask(bridge, 'scene', { at: `${commit}:${path}/${FILE}` })
  const next = async () => {
    for (let one = line.shift(); one; one = line.shift()) {
      const { path, was, how, from, to } = one
      const before = was === null ? null : await at(from, was)
      const after = how === 'gone' ? null : how === 'moved' ? before : await at(to, path)
      Object.assign(one, { before, after, read: true })
      came(one)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, next))
}

// committed is what the last commit has of a model's file, or null.
export async function committed(bridge, path) {
  const commit = await first(bridge, ['HEAD'])
  return commit && ask(bridge, 'scene', { at: `${commit}:${path}/${FILE}` })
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
