import { Desk } from '../../../internal/extensions/builtin/architecture/desk.js'
import { Felt, startsOf } from '../../../internal/extensions/builtin/architecture/map/felt.js'
import { doorsOf, Found, titleOfDoor } from '../../../internal/extensions/builtin/architecture/map/found.js'
import { pairsOf } from '../../../internal/extensions/builtin/architecture/map/things.js'
import { factsOf, languageOf } from '../../../internal/extensions/builtin/architecture/read/languages.js'
import { isManifest, manifestOf } from '../../../internal/extensions/builtin/architecture/read/manifests.js'
import { stateOf } from '../../../internal/extensions/builtin/architecture/read/scan.js'
import { fakeBridge } from './fake-bridge.js'

// readProject reads a project written as {path: text}, with no git: the state that Architecture's scan answers.
export function readProject(files, { aliases, commit = 'c1' } = {}) {
  const facts = new Map()
  const manifests = new Map()
  const all = new Map()
  for (const [path, text] of Object.entries(files)) {
    all.set(path, { path, blob: `${text.length}:${text}`, size: text.length })
    const said = isManifest(path) ? manifestOf(path, text) : null
    if (said) manifests.set(path, said)
    const read = languageOf(path) ? factsOf(path, text) : null
    if (read && !read.made) facts.set(path, read)
  }
  return stateOf({ commit, now: null, sign: commit, paths: new Set(all.keys()), all, facts, manifests, aliases })
}

// linksIn writes the links of a state as one reads them: 'a.js -> b.js'.
export const linksIn = (state) => state.links.map(({ from, to }) => `${from} -> ${to}`).sort()

// deskOf is Architecture's desk for projects read that way: it takes their files from the state itself.
export async function deskOf() {
  const desk = new Desk(fakeBridge({}, { base64: true }).bridge)
  const textOf = ({ blob }) => blob.slice(blob.indexOf(':') + 1)
  desk.texts = async (state, paths) => new Map(paths.filter((path) => state.all.has(path)).map((path) => [path, textOf(state.all.get(path))]))
  await desk.open()
  return desk
}

// waysOf tells the walkthroughs of a project, {'Page /checkout': 'Checkout.vue > PayButton.vue'}, each step by its name
// and with what it reads and writes.
export async function waysOf(desk, files) {
  const atlas = desk.atlas({ after: readProject(files), name: 'shop' })
  const found = new Found(desk.deep(atlas.after))
  const told = ({ name, data }) => [name, ...(data ?? []).map((one) => (one.table ? `${one.verbs.join('+')} ${one.table}` : `asks ${one.system}`))].join(' ')
  const out = {}
  for (const door of doorsOf(atlas)) out[titleOfDoor(atlas, door)] = (await found.way(atlas, door)).steps.map(told).join(' > ')
  return out
}
// feltIn says in which pages and addresses one changed file is felt, and the way there.
export async function feltIn(desk, files, path, from, to) {
  const [before, after] = [readProject(files), readProject({ ...files, [path]: files[path].replace(from, to) }, { commit: 'c2' })]
  const atlas = desk.atlas({ before, after, moved: new Map(), sizes: new Map(), name: 'shop' })
  await desk.look(atlas, [...atlas.files.keys()].filter((one) => atlas.get(one)?.was))
  const felt = await new Felt(atlas, desk.deep(after), startsOf(atlas, (one) => pairsOf(desk.sides(atlas, one), true))).work(atlas)
  const out = {}
  for (const { id, door } of felt.doors) out[titleOfDoor(atlas, door)] = (await felt.flow(atlas, id)).steps.map(({ name }) => name).join(' > ')
  return out
}
