// ran.js: the coverage reports of a project on this computer, found, read and held against a version of it. A report does
// not say which contents its lines are of. So when one is first seen it is kept what each of its files held then, and a
// file that holds something else in the version one looks at is stale: what is told of its lines would be of others. So is
// one that the lines of the report can't be of: it changed before the report was first seen.
import { bareIn } from '../map/covered.js'
import { addedIn, chosen, covering, fits } from './coverage.js'
import { hash, Keep } from './keep.js'

const FRESH = 4000 // ms in which one question after the other goes by the same look for reports
const MOST = 24 // reports
const CHANGED = 160 // files of a comparison whose lines are looked at

export class Ran {
  constructor(desk) {
    this.desk = desk
    this.read = null // {when, sign, files, reports, marks}
    this.states = new WeakMap()
  }

  // of is which lines of a state ran: {files, stale, reports: [{path, files, strange, seen}], large}, null without a report.
  async of(state) {
    const read = await this.reports()
    if (!read || !state) return null
    const known = this.states.get(state)
    if (known?.read === read.sign) return known
    const [files, stale, ask] = [new Map(), new Set(), []]
    const markOf = ([path, { report }]) => read.marks.get(report)?.[path] ?? ''
    for (const entry of read.files) {
      const [path] = entry
      const mark = markOf(entry)
      const blob = state.all.get(path)?.blob
      if (!state.files.has(path)) continue
      // What was not committed is known by its text alone.
      if (blob && mark === blob.slice(0, 16)) files.set(...entry)
      else if (mark[0] === '~') ask.push(entry)
      else stale.add(path)
    }
    const texts = ask.length ? await this.desk.texts(state, ask.map(([path]) => path)) : new Map()
    for (const entry of ask) `~${hash(texts.get(entry[0]) ?? '')}` === markOf(entry) ? files.set(...entry) : stale.add(entry[0])
    const out = { read: read.sign, files, stale, reports: read.reports, large: read.large }
    this.states.set(state, out)
    return out
  }

  // again has the reports looked for anew: who asks once more may have run the tests a moment ago.
  again() {
    this.asked = null
  }
  reports() {
    if (this.asked && Date.now() - this.when < FRESH) return this.asked
    const asked = this.look()
    Object.assign(this, { asked, when: Date.now() })
    asked.catch(() => this.asked === asked && this.again())
    return asked
  }
  async look() {
    const { desk } = this
    const { git } = desk
    const paths = chosen(await git.reports()).slice(0, MOST)
    if (!paths.length) return (this.read = null)
    const [texts, large] = [[], []]
    await Promise.all(
      paths.map(async (path, i) => {
        try {
          texts[i] = { path, text: await git.report(path) }
        } catch (error) {
          if (error.kind !== 'too_large') throw error
          large.push(path)
        }
      }),
    )
    const all = texts.filter((one) => one?.text)
    const marked = all.map(({ path, text }) => ({ path, mark: hash(text) }))
    const sign = marked.map(({ path, mark }) => `${path} ${mark}`).join()
    if (this.read?.sign === sign) return this.read
    const { commit } = await desk.status()
    if (!commit) return null
    const now = await desk.state(commit, { now: true })
    const { root } = await desk.bridge.project.get()
    const { files, reports } = covering(new Set(now.files.keys()), all, root)
    const marks = new Map()
    this.keep ??= new Keep(desk.bridge, { name: 'coverage' })
    this.keep.bridge = desk.bridge
    await this.keep.load()
    for (const one of reports) {
      const { mark } = marked.find(({ path }) => path === one.path)
      let seen = this.keep.get(`seen ${one.path}`)
      if (seen?.mark !== mark) {
        const own = [...files].filter(([, { report }]) => report === one.path).map(([path]) => path)
        const texts = await desk.texts(now, own)
        const markOf = (path) => {
          const { lines } = files.get(path)
          const text = texts.get(path) ?? ''
          return lines && !fits(lines, text, path) ? '' : now.all.get(path)?.blob?.slice(0, 16) || `~${hash(text)}`
        }
        seen = { mark, when: Date.now(), files: Object.fromEntries(own.map((path) => [path, markOf(path)])) }
        this.keep.set(`seen ${one.path}`, seen)
        this.keep.save()
      }
      one.seen = seen.when
      marks.set(one.path, seen.files)
    }
    return (this.read = { sign, files, reports: reports.filter((one) => one.files), marks, large })
  }

  // bare are the lines that a comparison brings and no test ran (map/covered.js), null where that is not known.
  async bare(atlas, compare) {
    const covered = compare.plan ? null : await this.desk.covered(compare.after)
    return covered && bareIn(atlas, covered, await this.desk.added(atlas, compare, covered))
  }
}

// addedOf are the lines that each changed file of a comparison brings: Map(path -> [line]).
export async function addedOf(desk, atlas, compare, covered) {
  const out = new Map()
  const all = [...atlas.files.keys()].filter((path) => /new|changed/.test(atlas.get(path)?.was) && !atlas.isTest(path)).slice(0, CHANGED)
  await Promise.all(
    all.map(async (path) => {
      const { before, after } = atlas.files.get(path)
      const known = covered.files.get(after.path)?.lines
      // Of a file that no report tells of it is enough that it changed.
      if (!known) out.set(path, [])
      else if (!before) out.set(path, [...known.keys()])
      else out.set(path, addedIn(await desk.diffOf(compare, after.path, before.path)))
    }),
  )
  return out
}
