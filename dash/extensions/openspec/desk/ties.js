// ties.js: which change each of forge's runs is about. A run says so itself: its goal names the change, whoever wrote it,
// the page or a person. The list of runs has only the first line of a goal, so each run is looked at once, and what it said
// is kept with the project. One that goes on from another is about the same change.
import { each } from './folder.js'
import { runsIn } from './runs.js'

const NAMED = /openspec[\\/]+changes[\\/]+(?!archive[\\/])([A-Za-z0-9][\w.-]*)/g
const KEY = 'ties'
const MOST = 3000 // runs that are kept
const AT_ONCE = 4
const KEPT_EACH = 40 // runs: a page that closes before it has looked at all of them has most of it kept

// changeIn is the name of the change that a goal is about, '' where it is about none: the first whose folder it names, or
// one of names that stands in it as a word, as in "/opsx:apply add-discount-codes". A name of one word, such as "search",
// stands in many a goal that is about something else.
export function changeIn(goal, names = []) {
  const text = goal ?? ''
  for (const [, name] of text.matchAll(NAMED)) {
    const own = name.replace(/\.+$/, '')
    if (own && own !== 'archive') return own
  }
  const words = new Set(text.match(/(?<![\w/\\.-])[A-Za-z0-9]+(?:[-_.][A-Za-z0-9]+)+(?![\w/\\-])/g))
  return names.find((name) => words.has(name)) ?? ''
}

const plain = (text) => (text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export class Ties {
  constructor() {
    this.known = new Map() // run -> the name of its change, or ''
    this.runs = [] // of the project, the newest first
    this.byRun = new Map()
  }

  // take has the runs as they are now.
  take(all, root) {
    this.runs = runsIn(all, root)
    this.byRun = new Map(this.runs.map((run) => [run.key, run]))
  }

  // read has what an earlier look at the project's runs found.
  async read(forge) {
    const { value } = await forge.store.get({ key: KEY, scope: 'project' })
    for (const [run, name] of Object.entries(value ?? {})) if (!this.known.has(run)) this.known.set(run, name)
  }

  // nameOf is the change that a run is about, '' for none and undefined where nobody looked yet. A run that says nothing
  // itself is about what the one before it was.
  nameOf(run) {
    const seen = new Set()
    for (let one = run; one && !seen.has(one.key); one = this.byRun.get(one.after?.key)) {
      seen.add(one.key)
      const name = this.known.get(one.key)
      if (name !== '') return name
    }
    return ''
  }

  runsOf = (change) => this.runs.filter((run) => this.nameOf(run) === change)

  // look asks for the goals of runs that nobody has looked at. changes are the names of all changes, with the titles of the
  // open ones: {names, titles}. Those runs come first whose first line sounds like one, and sure hears once they are known;
  // of the others the newest are looked at. told hears each time that one was about a change.
  async look(forge, { names, titles }, { most = 200, told = () => {}, sure = () => {}, goes = () => true } = {}) {
    const called = new Set(titles.map(plain))
    const isLikely = ({ goal }) => called.has(plain(goal)) || /openspec|opsx|archive/i.test(goal ?? '') || !!changeIn(goal, names)
    const open = this.runs.filter(({ key }) => !this.known.has(key))
    const likely = open.filter(isLikely).slice(0, most)
    const others = open.filter((run) => !isLikely(run)).slice(0, most - likely.length)
    let found = {}
    const keep = () => {
      const now = found
      found = {}
      return this.keep(forge, now)
    }
    const ask = async (run) => {
      if (!goes()) return
      const name = await this.ask(forge, run, names)
      found[run.key] = name
      if (name) told()
      if (Object.keys(found).length >= KEPT_EACH) await keep()
    }
    await each(likely, ask, AT_ONCE)
    sure()
    await each(others, ask, AT_ONCE)
    await keep()
  }

  // lookAt finds out what one run is about with no look at the others: at itself, and at those that it goes on from.
  async lookAt(forge, run, names) {
    const found = {}
    for (let one = run; one && !(one.key in found); one = this.byRun.get(one.after?.key)) {
      found[one.key] = this.known.get(one.key) ?? (await this.ask(forge, one, names))
      if (found[one.key] !== '') break
    }
    await this.keep(forge, found)
  }

  // ask reads the goal of a run: the name of its change, '' for none, or undefined where the app has no such run now.
  async ask(forge, run, names) {
    const said = await forge.runs.get({ run: run.key }).catch(() => null)
    if (!said) return undefined
    const name = changeIn((said.run && typeof said.run === 'object' ? said.run : said).request ?? run.goal, names)
    this.known.set(run.key, name)
    return name
  }

  async keep(forge, found) {
    const own = Object.fromEntries(Object.entries(found).filter(([, name]) => name !== undefined))
    if (Object.keys(own).length) await forge.store.update({ key: KEY, scope: 'project' }, (was = {}) => Object.fromEntries(Object.entries({ ...was, ...own }).slice(-MOST)))
  }
}
