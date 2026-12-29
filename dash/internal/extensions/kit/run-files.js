// run-files.js: the files that a run of Forge changed, or one task of it: as they were where it began, and as they are
// where its work stands. Git says so, at any commit and without a checkout, by actions that the extension's manifest
// declares and that only read: commit, changed, and one of the extension's own that reads a file (docs/extensions.md,
// "What a run changed").
//
//   const { goal, list } = await changesOf(forge, { run })
//   await bothOf(list, (commit, path) => read(forge, 'recipe', { at: `${commit}:${path}` }))
//
// A picture or a sound is read by its name, which nameAt says, with weigh and blobAt:
//
//   const weights = await weigh(forge, list.map((one) => nameAt(one, 'after')))
//   const file = await blobAt(forge, 'sound', nameAt(list[0], 'after'), { type: 'audio/ogg', weights })

const AT_ONCE = 3 // the app runs four of an extension's reads at once
const RETRIES = 40
const MANY = 60 // names that git is asked for at once: 64 KB of them can go in
const MOST = 16 * 1024 * 1024 // bytes that the app hands over of a file
const LARGE_FILE = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\n[^]*^size (\d+)$/m // what Git LFS has in a file's place

// read runs a read of the manifest and answers what it prints: a text, or base64 where the options ask for that. null when
// git knows no such thing, or when it is more than the app hands over. It asks once more while the extension's other pages
// take every place.
export async function read(bridge, name, fields, options) {
  for (let turn = 0; ; turn++) {
    try {
      const { stdout, data, code, truncated } = await bridge.act(name, fields, options)
      return code || truncated ? null : (data ?? stdout)
    } catch (error) {
      if (error.kind !== 'busy' || turn === RETRIES) throw error
      await new Promise((done) => setTimeout(done, 80 + Math.random() * 80))
    }
  }
}

// following hears of one run after another, for a page that shows the run that is picked: each call lets go of the run
// before, for a frame hears of eight at most.
export function following(bridge) {
  let now = null
  let last = Promise.resolve()
  const turn = async (run) => {
    if (run === now) return
    if (now) await bridge.runs.follow({ run: now, on: false })
    now = null
    if (run) await bridge.runs.follow({ run })
    now = run
  }
  return (run) => (last = last.catch(() => {}).then(() => turn(run)))
}

// commitOf is the commit of the first of some names that leads to one, or null.
export async function commitOf(bridge, names) {
  for (const ref of names) {
    const commit = ref && (await read(bridge, 'commit', { ref }))?.trim()
    if (commit) return commit
  }
  return null
}

// spansOf are the pairs of commits, {from, to}, in which a file of a run is looked for: what the run brings together, and
// with a task, what that has in its own branch and nobody took yet. The branch of a run goes away once it is merged: then
// the commit that was accepted says it.
export async function spansOf(bridge, { run, task = '' }) {
  const said = await bridge.runs.get({ run })
  const { goal = '', run_id: id, integration, final_review: review, base } = said.run && typeof said.run === 'object' ? said.run : said
  const from = await commitOf(bridge, [integration?.base, review?.base, base])
  const own = from && task && (await commitOf(bridge, [`forge/${id}/${task}`]))
  const to = from && (await commitOf(bridge, [`forge/${id}-integration`, integration?.accepted, review?.integration, review?.tip]))
  return { goal: goal || id, spans: [to, own].filter((one) => one && one !== from).map((one) => ({ from, to: one })) }
}

const SIGNS = { A: 'new', C: 'new', D: 'gone', R: 'moved' }

// filesIn lists the files that are others at the second commit: {path, was, how}. was is where a file lay before, null for
// a new one; how is changed, new, moved or gone. One that moved and is not the same any more is changed.
export async function filesIn(bridge, { from, to }) {
  const words = ((await read(bridge, 'changed', { from, to })) ?? '').split('\0')
  const list = []
  for (let i = 0; i + 1 < words.length; ) {
    const [sign, was] = [words[i], words[i + 1]]
    const two = /^[RC]/.test(sign)
    const how = /^R/.test(sign) && sign !== 'R100' ? 'changed' : (SIGNS[sign[0]] ?? 'changed')
    list.push({ path: two ? words[i + 2] : was, was: how === 'new' ? null : was, how })
    i += two ? 3 : 2
  }
  return list
}

// changesOf are the files of a run, and with a task its own: {goal, list: [{path, was, how, from, to}]}, with the commits
// that each is of. as makes an extension's own things of what filesIn lists, for one that shows more or less than files.
export async function changesOf(bridge, about, as = (files) => files) {
  const { goal, spans } = await spansOf(bridge, about)
  const list = new Map()
  for (const span of spans) for (const one of as(await filesIn(bridge, span))) if (!list.has(one.path)) list.set(one.path, { ...one, ...span })
  return { goal, list: [...list.values()] }
}

// sameThings is an as for changesOf, for pictures, sounds and what else has a format: a file that went while one of the
// same name came with another ending is the same thing still, most often made lighter.
export function sameThings(files) {
  const bare = (path) => path.replace(/\.[^./]+$/, '')
  const went = new Map(files.filter(({ how }) => how === 'gone').map(({ path }) => [bare(path), path]))
  const list = files.map((one) => {
    const was = one.how === 'new' && went.get(bare(one.path))
    if (!was) return one
    went.delete(bare(one.path))
    return { ...one, was, how: 'changed' }
  })
  const left = new Set(went.values())
  return list.filter(({ how, path }) => how !== 'gone' || left.has(path))
}

// bothOf reads what some of them were and what they are: each gets {before, after}, null where there was or is none, and
// read. at(commit, path) reads one of them; came is told of each that is there.
export async function bothOf(list, at, came = () => {}) {
  const line = [...list]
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

// nameAt is what git calls one side of a file, before or after: `${commit}:${path}`. null where there is none.
export function nameAt({ from, was, to, path, how }, side) {
  if (side === 'before') return was && `${from}:${was}`
  return how === 'gone' ? null : `${to}:${path}`
}

// weigh finds out how many bytes files have as commits hold them, by the action weights, which gets their names one on a
// line. It puts them into weights, a Map by name, and asks for none that is in it already.
export async function weigh(bridge, names, weights = new Map()) {
  const left = [...new Set(names)].filter((name) => name && !name.includes('\n') && !weights.has(name))
  for (let at = 0; at < left.length; at += MANY) {
    const some = left.slice(at, at + MANY)
    const said = (await read(bridge, 'weights', { names: some.join('\n') }))?.split('\n') ?? []
    some.forEach((name, i) => /^\d+$/.test(said[i]) && weights.set(name, Number(said[i])))
  }
  return weights
}

// blobAt is a file as a commit holds it, by an action that reads one: a Blob of a type. Where there is nothing to have, the
// error, of the kind cannot, says why; of one that Git LFS keeps elsewhere, weights has the true weight then.
export async function blobAt(bridge, action, name, { type = '', weights = new Map() } = {}) {
  const cannot = (words) => Object.assign(new Error(words), { kind: 'cannot' })
  if (weights.get(name) > MOST) throw cannot('It is over 16 MB, too heavy to read here.')
  const data = await read(bridge, action, { at: name }, { base64: true })
  if (data === null) throw cannot('Git could not read it.')
  const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))
  const [, large] = (bytes.length < 1024 && LARGE_FILE.exec(new TextDecoder().decode(bytes))) || []
  if (!large) return new Blob([bytes], { type })
  weights.set(name, Number(large))
  throw cannot('Git LFS keeps it, outside of the repository.')
}
