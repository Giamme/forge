// run.js: the drawings that a run of Forge changed, or one task of it: as they were where it began, and as they are where
// its work stands. Git says so, at any commit and without a checkout, by the actions of the manifest, which only read.
import { nameOf } from './library.js'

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

// spansOf are the pairs of commits, {from, to}, in which a drawing of a run is looked for: what the run brings together,
// and with a task, what that has in its own branch and nobody took yet. The branch of a run goes away once it is merged:
// then the commit that was accepted says it.
export async function spansOf(bridge, { run, task = '' }) {
  const said = await bridge.runs.get({ run })
  const { goal = '', run_id: id, integration, final_review: review, base } = said.run && typeof said.run === 'object' ? said.run : said
  const from = await first(bridge, [integration?.base, review?.base, base])
  const own = task && (await first(bridge, [`forge/${id}/${task}`]))
  const to = await first(bridge, [`forge/${id}-integration`, integration?.accepted, review?.integration, review?.tip])
  return { goal: goal || id, spans: from ? [to, own].filter(Boolean).map((one) => ({ from, to: one })) : [] }
}

// What can have become of a drawing, as a page says it.
export const HOW = { changed: 'Changed', new: 'New', moved: 'Moved', gone: 'Gone' }
const SIGNS = { A: 'new', C: 'new', D: 'gone', R: 'moved' }

// changesIn lists the drawings that are others at the second commit: {path, was, how}. was is where a drawing stood before,
// null for a new one; how is one of HOW.
export async function changesIn(bridge, { from, to }) {
  const words = ((await ask(bridge, 'changed', { from, to })) ?? '').split('\0')
  const list = []
  const add = (how, path, was = path) => list.push({ path, was: how === 'new' ? null : was, how, from, to })
  for (let i = 0; i + 1 < words.length; ) {
    const [sign, was] = [words[i], words[i + 1]]
    const two = /^[RC]/.test(sign)
    const path = two ? words[i + 2] : was
    i += two ? 3 : 2
    // Icons are much alike as texts: git takes one that came for another that went, unless one looks at their names.
    if (!/^R/.test(sign) || sign === 'R100') add(SIGNS[sign[0]] ?? 'changed', path, was)
    else if (nameOf(path) === nameOf(was)) add('changed', path, was)
    else {
      add('gone', was)
      add('new', path)
    }
  }
  return list
}

// changesOf are those of a run, and with a task its own.
export async function changesOf(bridge, about) {
  const { goal, spans } = await spansOf(bridge, about)
  const list = new Map()
  for (const span of spans) for (const one of await changesIn(bridge, span)) if (!list.has(one.path)) list.set(one.path, one)
  return { goal, list: [...list.values()] }
}

const textAt = (bridge, commit, path) => ask(bridge, 'drawing', { at: `${commit}:${path}` })

// textsOf reads what some of them said before and say now: each gets {before, after}, null where there was or is none.
// came is told of each that is there.
export async function textsOf(bridge, list, came = () => {}) {
  const line = [...list]
  const next = async () => {
    for (let one = line.shift(); one; one = line.shift()) {
      const { path, was, how, from, to } = one
      const before = was === null ? null : await textAt(bridge, from, was)
      const after = how === 'gone' ? null : how === 'moved' ? before : await textAt(bridge, to, path)
      Object.assign(one, { before, after, read: true })
      came(one)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, next))
}
