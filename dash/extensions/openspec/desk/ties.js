// ties.js: which change each of forge's runs is about. A run says so itself: its goal names the change's folder, whoever
// wrote it, the page or a person. The list of runs has only the first line of a goal, so each run is looked at once, and
// what it said is kept with the project. One that goes on from another is about the same change.
import { runsIn } from './runs.js'

const NAMED = /openspec[\\/]+changes[\\/]+(?!archive[\\/])([A-Za-z0-9][\w.-]*)/g
const KEY = 'ties'
const MOST = 3000 // runs that are kept
const AT_ONCE = 4

// changeIn is the name of the change that a goal is about: the first that it names, '' where it names none.
export function changeIn(goal) {
  for (const [, name] of (goal ?? '').matchAll(NAMED)) {
    const own = name.replace(/\.+$/, '')
    if (own && own !== 'archive') return own
  }
  return ''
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

  // look asks for the goals of runs that nobody has looked at. Those come first whose first line sounds like a change;
  // of the others the newest are looked at. told hears each time that one was about a change.
  async look(forge, titles, { most = 200, told = () => {}, goes = () => true } = {}) {
    const names = new Set(titles.map(plain))
    const likely = ({ goal }) => names.has(plain(goal)) || /openspec|archive/i.test(goal ?? '')
    const open = this.runs.filter(({ key }) => !this.known.has(key))
    const list = [...open.filter(likely), ...open.filter((run) => !likely(run))].slice(0, most)
    const found = {}
    const one = async () => {
      for (let run = list.shift(); run && goes(); run = list.shift()) {
        const said = await forge.runs.get({ run: run.key }).catch(() => null)
        if (!said) continue
        found[run.key] = changeIn((said.run && typeof said.run === 'object' ? said.run : said).request ?? run.goal)
        this.known.set(run.key, found[run.key])
        if (found[run.key]) told()
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, one))
    if (!Object.keys(found).length) return
    await forge.store.update({ key: KEY, scope: 'project' }, (was = {}) => Object.fromEntries(Object.entries({ ...was, ...found }).slice(-MOST)))
  }
}
