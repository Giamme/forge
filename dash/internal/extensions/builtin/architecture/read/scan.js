// scan.js: a project as it stands at a commit, or in the working tree: its files, what each says, what the manifests
// say, and where every import leads. It is read through git, so any commit can be looked at while another is checked
// out, and only what was not read before.
import { factsOf, isTest, isTheirs, languageOf } from './languages.js'
import { isManifest, isPaper, manifestOf } from './manifests.js'
import { pagesOf } from './pages.js'
import { Finder, linksOf } from './resolve.js'
import { wiresOf } from './wires.js'
import { hash, key } from './keep.js'

// A file longer than this is data somebody named like code; and a project of more files than this is read in part.
const MOST_SIZE = 500_000
const MOST_FILES = 24_000
const ENDS = ['', '.ts', '.js', '.tsx', '.mts', '.mjs']

// How deep a README may stand to be read: those of packages say what they are for, the rest is documentation.
const wanted = (path) => !isTheirs(path) && (languageOf(path) !== null || (isManifest(path) && (!isPaper(path) || path.split('/').length <= 6)))

// read answers the facts of some files, from what is kept, or from git: work(done, all) hears how far it is.
async function read({ git, keep, files, texts, work = () => {}, signal }) {
  const facts = new Map()
  const manifests = new Map()
  const doors = []
  const take = (path, said) => {
    if (said.manifest) manifests.set(path, said.manifest)
    if (said.facts && !said.facts.made) facts.set(path, said.facts)
    else if (said.facts?.made === 'door') doors.push([path, said.facts])
  }
  const look = (path, text) => {
    const manifest = isManifest(path) ? manifestOf(path, text) : null
    return { ...(languageOf(path) && { facts: factsOf(path, text) }), ...(manifest && { manifest }) }
  }
  await keep.load()
  const missing = new Map() // blob to the paths that hold it
  let have = 0
  for (const file of files) {
    if (texts?.has(file.path)) {
      take(file.path, look(file.path, texts.get(file.path)))
      have++
      continue
    }
    const kept = keep.get(key(file.blob, file.path))
    if (kept) {
      take(file.path, kept)
      have++
    } else missing.get(file.blob)?.push(file) ?? missing.set(file.blob, [file])
  }
  work(have, files.length)
  if (missing.size) {
    await git.blobs(
      [...missing.values()].map(([first]) => first),
      (blob, text) => {
        for (const { path } of missing.get(blob)) {
          const said = look(path, text)
          keep.set(key(blob, path), said)
          take(path, said)
        }
        have += missing.get(blob).length
        work(have, files.length)
      },
      { signal },
    )
    keep.save()
  }
  // What a program wrote counts where it is the door to a client that is read.
  for (const [path, said] of doors) {
    const from = path.slice(0, path.lastIndexOf('/') + 1)
    if (said.uses.some(([, spec]) => /^\.\/[^/]+$/.test(spec) && ENDS.some((end) => facts.has(from + spec.slice(2).replace(/\.js$/, '') + end)))) facts.set(path, { ...said, made: false })
  }
  return { facts, manifests }
}

// scan reads the project at a commit; with now, as the working tree has it, on top of that commit.
//   aliases: what people said certain imports stand for
// It answers a state:
//   { commit, now, sign, files: Map(path -> {path, blob, size, test}), facts, manifests, links, outside, lost, wires, left }
// sign names what was read: two states with the same one are the same.
export async function scan({ git, keep, commit, now = null, aliases = {}, work, signal }) {
  const all = new Map((await git.tree(commit)).map((file) => [file.path, file]))
  if (signal?.aborted) throw signal.reason
  let texts = null
  let sign = commit
  if (now) {
    for (const { path, state } of now.files) if (state === 'gone') all.delete(path)
    const changed = now.files.filter(({ path, state }) => state !== 'gone' && !path.endsWith('/') && wanted(path)).map(({ path }) => path)
    texts = changed.length ? await git.now(changed) : new Map()
    for (const { path, state } of now.files) if (state !== 'gone' && !path.endsWith('/')) all.set(path, { path, blob: '', size: texts.get(path)?.length ?? 0 })
    sign = hash(JSON.stringify([commit, now.files, [...texts].sort(([a], [b]) => (a < b ? -1 : 1))]))
  }
  const asked = [...all.values()].filter((file) => wanted(file.path))
  const small = asked.filter((file) => file.size <= MOST_SIZE)
  // Of a project that is too large the files nearest to the top are read, and its tests last.
  const rank = ({ path }) => (isTest(path) ? 1000 : 0) + path.split('/').length
  const files = small.length > MOST_FILES ? small.sort((a, b) => rank(a) - rank(b)).slice(0, MOST_FILES) : small
  const { facts, manifests } = await read({ git, keep, files, texts, work, signal })
  return stateOf({ commit, now, sign, paths: new Set(all.keys()), all, facts, manifests, aliases, left: asked.length - files.length })
}

// stateOf leads the imports of what was read to their files. It is a step of its own: other aliases need no new read.
export function stateOf({ commit, now, sign, paths, all, facts, manifests, aliases = {}, left = 0 }) {
  const finder = new Finder({ paths, facts, manifests, aliases })
  // One order for all, whatever order the answers came in.
  const order = [...facts.keys()].sort()
  const { links, outside, lost } = linksOf(finder, order)
  // The addresses a framework makes of the names of files are added to what the files say themselves.
  const told = new Map(facts)
  for (const [path, offers] of pagesOf({ facts, finder })) told.set(path, { ...facts.get(path), offers: [...facts.get(path).offers, ...offers].sort((a, b) => a[0] - b[0]) })
  const files = new Map(order.map((path) => [path, { path, blob: all.get(path)?.blob ?? '', size: all.get(path)?.size ?? 0, test: isTest(path) }]))
  return { commit, now: !!now, sign, files, facts: told, manifests, links, outside, lost, wires: wiresOf({ facts: told, manifests, finder }), left, paths, all }
}
