import { Desk } from '../../../internal/extensions/builtin/architecture/desk.js'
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
