// past.js: how a project came to be what it is. Some two dozen commits of its life, from the first to the last, are read
// (scan.js) and laid out once, for all that was ever there: so nothing changes its place from one stop to the next, and
// one sees what comes, what grows and what goes. Each stop is also a comparison, with the one before it.
import { baseOf } from '../read/resolve.js'
import { scan, stateOf } from '../read/scan.js'
import { Atlas } from './atlas.js'
import { changesOf } from './compare.js'
import { cyclesOf } from './cycles.js'
import { many, titleOf } from './names.js'
import { brokenRules } from './rules.js'

// How many stops there are: fewer where each takes long to read.
const STOPS = 24
const FEWEST = 8
const READ = 48_000 // files over all stops
const FIRST = 0.6 // of them are spread evenly; the others go where most happened
const MUCH = 0.04 // a step that changed less than this is not parted
const NOTHING = 0.004 // and one that changed less than this is no stop
const VAIN = 8 // how many may be read that turn out to be none

// A release goes by a number; other tags are asked only where a project has no such.
const RELEASE = /^v?\d+(\.\d+)+/i

// releasesOf names the commits that were released: Map(commit -> tag).
export function releasesOf(refs) {
  const tags = refs.filter((ref) => ref.kind === 'tag')
  const own = tags.some(({ name }) => RELEASE.test(name)) ? tags.filter(({ name }) => RELEASE.test(name)) : tags
  // Of two on one commit the shorter name says it.
  return new Map(own.sort((a, b) => b.name.length - a.name.length).map(({ commit, name }) => [commit, name]))
}

// near is the commit to stop at around a place of the line: a release that is not far, or the one that stands there.
function near(line, at, far, names) {
  const middle = Math.round(at)
  for (let off = 0; off <= far; off++) for (const i of [middle - off, middle + off]) if (names.has(line[i]?.commit)) return i
  return middle
}

// spread chooses some commits of a line, evenly from the first to the last: their places in it.
export function spread(line, count, names = new Map()) {
  const last = line.length - 1
  if (last < count) return line.map((_, i) => i)
  const step = last / (count - 1)
  const between = Array.from({ length: count - 2 }, (_, i) => near(line, (i + 1) * step, step * 0.4, names))
  return [...new Set([0, ...between, last])].sort((a, b) => a - b)
}

// gap is how much lies between two states: the files that came and went, and a little of those that changed or only
// moved, as a share of what there is. A file that goes by the same name elsewhere is one that moved.
export function gap(one, two) {
  const gone = new Map() // the name of a file that is no longer there -> how many went by it
  for (const path of one.files.keys()) if (!two.files.has(path)) gone.set(baseOf(path), (gone.get(baseOf(path)) ?? 0) + 1)
  let [came, changed] = [0, 0]
  for (const [path, { blob }] of two.files) {
    const was = one.files.get(path)
    const moved = !was && gone.get(baseOf(path))
    if (moved) gone.set(baseOf(path), moved - 1)
    if (moved || (was && was.blob !== blob)) changed++
    else if (!was) came++
  }
  const went = [...gone.values()].reduce((sum, n) => sum + n, 0)
  return (came + went + changed * 0.2) / (two.files.size + 40)
}

// everOf is a state that holds all that was there at some time, each file and each link as it was last.
export function everOf(states) {
  const out = { commit: '', now: false, files: new Map(), facts: new Map(), links: [], outside: new Map(), manifests: new Map(), wires: { calls: [], sent: [], systems: new Map() } }
  const seen = new Set()
  const news = (kind, { from, to }) => {
    const name = `${kind}\n${from}\n${to}`
    return !seen.has(name) && !!seen.add(name)
  }
  for (const state of states.toReversed()) {
    for (const [path, file] of state.files) {
      if (out.files.has(path)) continue
      out.files.set(path, file)
      out.facts.set(path, state.facts.get(path))
    }
    out.links.push(...state.links.filter((link) => news('', link)))
    for (const kind of ['calls', 'sent']) out.wires[kind].push(...state.wires[kind].filter((link) => news(kind, link)))
    for (const [id, one] of state.wires.systems) {
      const known = out.wires.systems.get(id)
      out.wires.systems.set(id, known ? { ...known, at: [...known.at, ...one.at] } : one)
    }
    for (const [id, one] of state.outside) {
      const known = out.outside.get(id)
      out.outside.set(id, known ? { ...known, at: [...known.at, ...one.at] } : one)
    }
  }
  // What was a file once and a folder later is the folder: the two can't stand in one place.
  for (const path of [...out.files.keys()]) {
    for (let cut = path.lastIndexOf('/'); cut > 0; cut = path.lastIndexOf('/', cut - 1)) if (out.files.delete(path.slice(0, cut))) out.facts.delete(path.slice(0, cut))
  }
  return out
}

export class Past {
  // git, keep: what the states are read with, and how: the rest of what scan.js takes. commit: where it ends.
  constructor({ git, keep, commit, ...how }) {
    Object.assign(this, { git, keep, commit, how })
    this.stops = [] // {at, commit, time, name, since, state}, from the first to the last; since: how many commits
    this.looked = [] // these, and those where nothing had happened
    this.ready = false
  }

  // plan finds the commits and chooses the first stops; size is how many files the project has now.
  async plan({ refs = [], size = 0 } = {}) {
    this.line = await this.git.commits(this.commit)
    this.names = releasesOf(refs)
    this.most = Math.min(this.line.length, Math.max(FEWEST, Math.min(STOPS, Math.round(READ / Math.max(1, size)))))
    // A young project shows each of its commits.
    const first = this.line.length <= this.most ? this.most : Math.max(2, Math.ceil(this.most * FIRST))
    this.looked = spread(this.line, first, this.names).map((at) => this.stopAt(at))
    this.choose()
  }
  stopAt(at) {
    const { commit, time } = this.line[at]
    return { at, commit, time, name: this.names.get(commit) ?? '', since: 0, state: null }
  }
  // choose leaves out the stops at which nothing had happened since the one before. Of two that are alike the release
  // stays.
  choose() {
    const out = []
    this.looked.sort((a, b) => a.at - b.at)
    for (const [i, stop] of this.looked.entries()) {
      const last = out.at(-1)
      const same = last?.state && stop.state && this.between(last, stop) < NOTHING
      if (!same) out.push(stop)
      else if (i === this.looked.length - 1 || (stop.name && !last.name)) out.length > 1 ? out.splice(-1, 1, stop) : out.push(stop)
    }
    // It begins with the first code there is.
    while (out.length > 1 && out[0].state && !out[0].state.files.size) out.shift()
    out.forEach((stop, i) => (stop.since = stop.at - (out[i - 1]?.at ?? -1)))
    this.stops = out
  }
  // between is how much lies between two stops.
  between(one, two) {
    const known = (two.from ??= new Map())
    if (!known.has(one)) known.set(one, gap(one.state, two.state))
    return known.get(one)
  }

  // read reads the stops, and parts the widest steps between them as long as there is much in one. What was read stays:
  // one may stop it, and go on later. news hears of each stop that is there.
  async read({ signal, work = () => {}, news = () => {} } = {}) {
    if (this.ready) return
    const { git, keep, how } = this
    const told = () => {
      work(this.stops.filter(({ state }) => state).length, this.most)
      news()
    }
    const read = async (stop) => {
      if (stop.state) return
      if (signal?.aborted) throw signal.reason
      const like = this.looked.find((one) => one.at > stop.at && one.state)?.commit
      stop.state = await scan({ ...how, git, keep, commit: stop.commit, like, signal })
      this.choose()
      told()
    }
    keep.held = true
    try {
      // From the last back to the first: what is there now is known, and of each one before it nearly all.
      for (const stop of this.looked.toReversed()) await read(stop)
      while (this.stops.length < this.most && this.looked.length < this.most + VAIN) {
        const at = this.widest()
        if (at === null) break
        const stop = this.stopAt(at)
        this.looked.push(stop)
        await read(stop)
      }
      this.ready = true
    } finally {
      keep.held = false
      keep.save()
    }
  }
  // widest is where the step with most in it is best parted: near its middle, at a release if there is one; null when
  // none is worth it.
  widest() {
    let best = null
    for (const [i, two] of this.looked.entries()) {
      const one = this.looked[i - 1]
      if (!one || two.at - one.at < 2) continue
      const wide = this.between(one, two)
      if (wide > MUCH && !(best?.wide >= wide)) best = { one, two, wide }
    }
    if (!best) return null
    const { one, two } = best
    return Math.min(two.at - 1, Math.max(one.at + 1, near(this.line, (one.at + two.at) / 2, (two.at - one.at) / 4, this.names)))
  }

  // ---- one stop

  // before is what the stop before held; before the first there was nothing.
  before(i) {
    return i ? this.stops[i - 1].state : (this.nothing ??= stateOf({ commit: '', sign: '', paths: new Set(), all: new Map(), facts: new Map(), manifests: new Map() }))
  }
  // step is what lies between a stop and the one before it: which files moved, and how many lines came and went in each.
  step(i) {
    const [one, two] = [this.stops[i - 1], this.stops[i]]
    two.step ??= one ? this.git.changed(one.commit, two.commit).then(movesOf) : Promise.resolve({ moved: new Map(), sizes: new Map() })
    return two.step
  }

  // ever is the map of all that was there at some time; at that of one stop, with every part where it always stands. how
  // is what a map is made with: {book, tests, packages, name}.
  ever(how) {
    const same = this.made && ['book', 'tests', 'packages', 'name'].every((one) => this.made.how[one] === how[one])
    if (!same) this.made = { how, atlas: new Atlas({ ...how, after: (this.all ??= everOf(this.stops.map(({ state }) => state))) }), stops: new Map() }
    return this.made.atlas
  }
  async at(i, how) {
    const like = this.ever(how)
    const { stops } = this.made
    const { moved, sizes } = await this.step(i)
    if (!stops.has(i)) stops.set(i, new Atlas({ ...how, like, before: this.before(i), after: this.stops[i].state, moved, sizes }))
    return stops.get(i)
  }

  // ---- numbers over time

  // lines and files are those of a part at each stop.
  lines(id) {
    return this.over('lines', id, (state, path) => state.facts.get(path).lines)
  }
  files(id) {
    return this.over('files', id, () => 1)
  }
  // grew are the folders that came to hold the most more at a stop, or less, since the one before: [{id, by}] in lines.
  // Where much of that is one folder within, those within say more than the one around them.
  grew(i, atlas) {
    const ever = this.made.atlas
    const by = (id) => this.lines(id)[i] - this.lines(id)[i - 1]
    const folders = (id) => ever.get(id).parts.filter((one) => ever.get(one).kind === 'folder' && !ever.get(one).outside)
    const out = []
    const walk = (id) => {
      for (const child of folders(id)) {
        const [own, within] = [by(child), folders(child).map((one) => Math.abs(by(one)))]
        if (within.some((one) => one > Math.abs(own) * 0.4)) walk(child)
        else if (own && atlas.get(child)) out.push({ id: child, by: own })
      }
    }
    walk('')
    return out.sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, 24)
  }
  over(name, id, value) {
    const { atlas } = this.made
    return atlas.once(`${name} over time ${id}`, () => {
      const paths = atlas.under(id)
      return this.stops.map(({ state }) => paths.reduce((sum, path) => sum + (state.files.has(path) ? value(state, path) : 0), 0))
    })
  }
}

// movesOf is what git says of the files two commits differ in, as a map takes it.
export function movesOf(changed) {
  return { moved: new Map(changed.filter((file) => file.state === 'moved').map((file) => [file.from, file.path])), sizes: new Map(changed.map(({ path, more, less }) => [path, [more, less]])) }
}

// countsOf are the numbers one follows over the stops: how many files import how many others, the systems the project
// talks to, its circles, and its broken rules.
const WIRED = new Set(['call', 'sent', 'said', 'near'])
export function countsOf(atlas) {
  return atlas.once('counts', () => ({
    imports: atlas.links.filter((link) => link.after.length && !WIRED.has(link.kind) && atlas.files.has(link.to)).length,
    systems: atlas.outside().filter((one) => one.sort !== 'package' && one.was !== 'gone').length,
    circles: cyclesOf(atlas, 'after').length,
    broken: brokenRules(atlas, 'after').length,
  }))
}

// dayOf is the day of a time in seconds.
export const dayOf = (time) => new Date(time * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// lasting is how long a stretch of time is, in one word that fits: days, weeks, months or years.
export function lasting(seconds) {
  const days = Math.max(1, Math.round(seconds / 86400))
  if (days < 14) return many(days, 'day')
  if (days < 60) return many(Math.round(days / 7), 'week')
  if (days < 365 * 2) return many(Math.round(days / 30.44), 'month')
  return many(Math.round(days / 365.25), 'year')
}

// grownWords says in one line how the whole became larger or smaller: by its files, or by its lines where those are as
// many.
export function grownWords(past) {
  const time = lasting(past.stops.at(-1).time - past.stops[0].time)
  const [files, lines] = [past.files(''), past.lines('')].map((all) => [all[0], all.at(-1)])
  const by = ([from, to], one) => `From ${from.toLocaleString('en')} to ${many(to, one)} in ${time}`
  return files[0] !== files[1] ? by(files, 'file') : lines[0] !== lines[1] ? by(lines, 'line') : `As large as ${time} before`
}

// storyOf says in a few words what happened at a stop: the parts that moved, came and went, what the project talks to
// since then, who uses whom, and where nothing of that did, what grew the most: words, and {name}s that stand out.
export function storyOf(past, i, atlas) {
  const changes = changesOf(atlas)
  const of = (kind, was) => changes.filter((one) => one.kind === kind && one.was === was)
  const name = (id) => ({ name: titleOf(atlas, id) })
  const list = (ids) => ids.slice(0, 3).flatMap((id, n) => [...(n ? [n === ids.length - 1 ? ' and ' : ', '] : []), name(id)]).concat(ids.length > 3 ? [` and ${ids.length - 3} more`] : [])
  const parts = (was) => of('part', was).sort((a, b) => b.count - a.count).map((one) => one.parts[0])
  const say = []
  const add = (...words) => say.push(...(say.length ? ['. '] : []), ...words)
  const [came, gone, talks, links] = [parts('new'), parts('gone'), of('system', 'new').map((one) => one.system.id), of('link', 'new')]
  if (!i && !came.length) came.push(...atlas.root.parts.filter((id) => !atlas.get(id).outside))
  for (const one of changes.filter((change) => change.kind === 'moved' && change.from).sort((a, b) => b.count - a.count).slice(0, 2)) add({ name: one.from }, ' moved to ', name(one.parts[0]))
  if (came.length) add(i ? 'New: ' : 'It began with ', ...list(came))
  if (gone.length) add('Gone: ', ...list(gone))
  if (talks.length) add('Talks to ', ...list(talks))
  if (!say.length && links.length) add(name(links[0].road.from), ' uses ', name(links[0].road.to), ...(links.length > 1 ? [`, and ${many(links.length - 1, 'more link', 'more links')}`] : []))
  if (!say.length) {
    const [most] = atlas.root.parts.filter((id) => !atlas.get(id).outside).map((id) => ({ id, by: past.lines(id)[i] - (past.lines(id)[i - 1] ?? 0) })).sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
    if (most?.by) add(name(most.id), most.by > 0 ? ' grew by ' : ' shrank by ', many(Math.abs(most.by), 'line'))
    else add('Nothing on the map changed')
  }
  return say
}
