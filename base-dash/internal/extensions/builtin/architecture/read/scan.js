// scan.js: a project as it stands at a commit, or in the working tree: its files, what each says, what the manifests
// say, and where every import leads. It is read through git, so any commit can be looked at while another is checked
// out, and only what was not read before. Of a very large project each folder has its share read (shares.js), and the
// other files are there by their names and sizes alone, until somebody looks closer.
import { breath } from './breath.js'
import { factsOf, isTest, isTheirs, languageOf } from './languages.js'
import { helpersOf } from './helpers.js'
import { isManifest, isPaper, manifestOf } from './manifests.js'
import { pagesOf } from './pages.js'
import { Finder, linksOf } from './resolve.js'
import { isShared, sharesOf } from './shares.js'
import { wiresOf } from './wires.js'
import { hash, key } from './keep.js'

// A file longer than this is data somebody named like code, and one of JavaScript is packed long before; a project of
// more files than are read at once is read in part, and one of more than have a place on the map is shown in part.
const MOST_SIZE = 2_000_000
const MOST_SCRIPT = 500_000
const MOST_FILES = 24_000
const MOST_NAMED = 120_000
const SKETCH = 1_500 // files to read, from which on the map shows by names alone until they are
const LINE = 32 // letters of a line, before one knows
const ENDS = ['', '.ts', '.js', '.tsx', '.mts', '.mjs']

// How deep a README may stand to be read: those of packages say what they are for, the rest is documentation.
const wanted = (path) => !isTheirs(path) && (languageOf(path) !== null || (isManifest(path) && (!isPaper(path) || path.split('/').length <= 6)))

const fits = ({ path, size }) => size <= (/\.[cm]?js$/.test(path) ? MOST_SCRIPT : MOST_SIZE)

// look is what a file says, by its text.
function look(path, text) {
  const manifest = isManifest(path) ? manifestOf(path, text) : null
  return { ...(languageOf(path) && { facts: factsOf(path, text) }), ...(manifest && { manifest }) }
}
// lookAll asks git for some contents, files: [{blob, size, paths}], and says what each of the paths says with it:
// say(blob, [what]), as they come.
export async function lookAll({ git, files, say, signal }) {
  const paths = new Map(files.map((one) => [one.blob, one.paths]))
  await git.blobs(files, (blob, text) => say(blob, paths.get(blob).map((path) => look(path, text))), { signal })
}

// read answers the facts of some files, from what is kept, or from git: work(done, all) hears how far it is. looks is
// who looks into them: this thread, or others (aside.js).
async function read({ git, keep, files, texts, looks = lookAll, work = () => {}, signal }) {
  const facts = new Map()
  const manifests = new Map()
  const doors = []
  const take = (path, said) => {
    if (said.manifest) manifests.set(path, said.manifest)
    if (said.facts && !said.facts.made) facts.set(path, said.facts)
    else if (said.facts?.made === 'door') doors.push([path, said.facts])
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
    await looks({
      git,
      files: [...missing].map(([blob, all]) => ({ blob, size: all[0].size, paths: all.map(({ path }) => path) })),
      say: (blob, all) => {
        missing.get(blob).forEach(({ path }, i) => {
          keep.set(key(blob, path), all[i])
          take(path, all[i])
        })
        have += all.length
        work(have, files.length)
      },
      signal,
    })
    keep.save()
  }
  // What a program wrote counts where it is the door to a client that is read.
  for (const [path, said] of doors) {
    const from = path.slice(0, path.lastIndexOf('/') + 1)
    if (said.uses.some(([, spec]) => /^\.\/[^/]+$/.test(spec) && ENDS.some((end) => facts.has(from + spec.slice(2).replace(/\.js$/, '') + end)))) facts.set(path, { ...said, made: false })
  }
  return { facts, manifests }
}

// planOf says which files of a project are read, and how long the lines of the others are taken to be. All states of a
// project go by one plan: so what differs between two of them is what was changed.
export function planOf(paths, { files = MOST_FILES, named = MOST_NAMED } = {}) {
  return { read: sharesOf(paths, files), named: sharesOf(paths, named), lines: null }
}

// scan reads the project at a commit; with now, as the working tree has it, on top of that commit.
//   aliases: what people said certain imports stand for
//   plan(paths): the plan for a project of those files
//   also: files that are read whatever the plan says
//   like: a commit whose files are here, for a clone that left others on its server (git.js, tree)
//   sketch(state): hears of all files by their names, when it takes a while to read them
//   looks: who looks into the files (read)
// It answers a state:
//   { commit, now, sign, files: Map(path -> {path, blob, size, test}), facts, manifests, links, outside, lost, wires,
//     unread, away, left }
// sign names what was read: two states with the same one are the same. unread is how many of the files are there by name
// only: their facts say so, and hold no more than about how many lines they have; away how many of these, as their
// contents are not in this clone. left is how many are not there at all.
export async function scan({ git, keep, commit, now = null, aliases = {}, plan = planOf, also = null, like = null, sketch = null, looks, work, signal }) {
  const all = new Map((await git.tree(commit, like)).map((file) => [file.path, file]))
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
  const small = asked.filter(fits)
  const how = plan(small.map(({ path }) => path))
  const must = ({ path }) => !!texts?.has(path) || !!also?.has(path)
  // What this clone left on its server is there by name, but for what imports go by, and what somebody looked at before.
  const absent = new Set(await afar(small, { keep, texts }))
  const first = [...absent].filter(({ path }) => also?.has(path) || !languageOf(path))
  if (first.length) await git.bring(commit, first).then(() => first.forEach((file) => absent.delete(file)), () => {})
  const [files, others] = [[], []]
  let left = asked.length - small.length
  for (const file of small) {
    if (!absent.has(file) && (must(file) || isShared(file.path, how.read))) files.push(file)
    else if (languageOf(file.path) && (must(file) || isShared(file.path, how.named))) others.push(file)
    else if (languageOf(file.path) || !absent.has(file)) left++
  }
  const paths = new Set(all.keys())
  if (sketch) {
    await keep.load()
    const late = files.filter((file) => !texts?.has(file.path) && !keep.get(key(file.blob, file.path)))
    if (late.length > SKETCH) sketch(stateOf({ commit, now, sign: `${sign} by name`, paths, all, facts: named([...files, ...others].filter(({ path }) => languageOf(path)), how, false), manifests: new Map(), left }))
  }
  const { facts, manifests } = await read({ git, keep, files, texts, looks, work, signal })
  how.lines ??= longOf(facts, all)
  for (const [path, said] of named(others, how)) facts.set(path, said)
  return bySteps({ commit, now, sign, paths, all, facts, manifests, aliases, left })
}

// afar are those of some files whose contents are neither in this clone, nor told by the disk or by what was kept.
async function afar(files, { keep, texts }) {
  const away = files.filter((file) => file.away && !texts?.has(file.path))
  if (away.length) await keep.load()
  return away.filter((file) => !keep.get(key(file.blob, file.path)))
}

// named are the facts of files that are there by name only: for good, or until they are read in a moment.
function named(files, { lines }, stays = true) {
  return new Map(files.map(({ path, size, away }) => [path, { lines: away ? 1 : Math.max(1, Math.round(size / (lines?.get(languageOf(path)) ?? lines?.get('') ?? LINE))), uses: [], says: [], names: [], offers: [], ...(stays && { unread: true }) }]))
}
// longOf is how long a line is in each language, and '' in all of them, by what was read.
function longOf(facts, all) {
  const sums = new Map([['', [0, 0]]])
  for (const [path, { lines }] of facts) {
    for (const one of ['', languageOf(path)]) {
      const sum = sums.get(one) ?? sums.set(one, [0, 0]).get(one)
      sum[0] += all.get(path)?.size ?? 0
      sum[1] += lines
    }
  }
  return new Map([...sums].filter(([, [size, lines]]) => size && lines).map(([one, [size, lines]]) => [one, size / lines]))
}

// more reads some files of a state that were there by name only, into the state itself: whoever holds it has more from
// then on. It answers whether there was something to read.
export async function more({ git, keep, state, paths, aliases = {}, looks, work, signal }) {
  const files = [...new Set(paths)].filter((path) => state.facts.get(path)?.unread).map((path) => state.all.get(path))
  if (!files.length) return false
  const absent = await afar(files, { keep })
  if (absent.length) await git.bring(state.commit, absent)
  const { facts, manifests } = await read({ git, keep, files, looks, work, signal })
  const all = new Map(state.own)
  // What a program wrote has no place on the map: that shows once it was read.
  for (const { path } of files) facts.has(path) ? all.set(path, facts.get(path)) : all.delete(path)
  Object.assign(state, await bySteps({ ...state, facts: all, manifests: new Map([...state.manifests, ...manifests]), aliases }), { deep: null, sum: undefined, nearIn: undefined })
  return true
}

// stateOf leads the imports of what was read to their files. It is a step of its own: other aliases need no new read.
export function stateOf(read) {
  const steps = making(read)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}
// bySteps does the same, and of a large project lets the page go on in between.
async function bySteps(read) {
  if (read.facts.size <= SKETCH) return stateOf(read)
  const steps = making(read)
  let step = steps.next()
  while (!step.done) {
    await breath()
    step = steps.next()
  }
  return step.value
}
// own are the facts as the files say them, without the addresses their names make.
function* making({ commit, now, sign, paths, all, facts, manifests: read, aliases = {}, left = 0 }) {
  yield
  // By their names, not in the order they were read: what a state says must not hang on what was kept of it before.
  const manifests = new Map([...read].sort(([a], [b]) => (a < b ? -1 : 1)))
  const finder = new Finder({ paths, facts, manifests, aliases })
  // One order for all, whatever order the answers came in.
  const order = [...facts.keys()].sort()
  const { links, outside, lost } = yield* linksOf(finder, order)
  yield
  // The addresses a framework makes of the names of files are added to what the files say themselves.
  const told = new Map(order.map((path) => [path, facts.get(path)]))
  for (const [path, offers] of pagesOf({ facts, finder })) told.set(path, { ...facts.get(path), offers: [...facts.get(path).offers, ...offers].sort((a, b) => a[0] - b[0]) })
  const helpers = helpersOf(order, links)
  const files = new Map(order.map((path) => [path, { path, blob: all.get(path)?.blob ?? '', size: all.get(path)?.size ?? 0, test: isTest(path) || helpers.has(path) }]))
  const late = order.filter((path) => told.get(path).unread)
  const [unread, away] = [late.length, late.filter((path) => all.get(path)?.away).length]
  yield
  const wires = wiresOf({ facts: told, manifests, finder, outside, helpers })
  yield
  return { commit, now: !!now, sign, files, facts: told, own: facts, manifests, links, outside, lost, wires, unread, away, left, paths, all }
}
