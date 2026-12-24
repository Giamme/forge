// film.js: how the project grew, on the map: one goes from stop to stop of its life (map/past.js), or has it play. Each
// part stays where it is from the first stop to the last; it comes, grows and goes there. A strip at the foot of the map
// shows all stops at once, each as high as the project was large.
import { html, nothing } from '../~kit/html.js'
import { countsOf, storyOf } from '../map/past.js'
import { fileOf } from '../map/things.js'
import { heightsOfPast } from './heights.js'
import { Scene } from './scene.js'
import { day, number, plural } from './words.js'

const BEAT = 1500 // ms, how long a stop stays while it plays
const STILL = 900 // and after so long nothing moves any more
const FLIGHT = 800 // ms, in which the view goes out to what is new
// What git takes for a commit before the first: the tree with nothing in it.
const NOTHING = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const YEARS = 3 * 365 * 86400 // seconds: a longer life is told by its years, a shorter one by its months

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export class Film {
  constructor(studio) {
    this.studio = studio
    this.clear()
  }
  clear() {
    clearInterval(this.timer)
    clearTimeout(this.soon)
    // at: the stop on the map, -1 while they are read. told: what happened at each (storyOf, countsOf). pointed: the one
    // under the pointer. wide: all that changed there is listed. lost: what is picked and was not there then. back: how
    // one looked at the map before.
    Object.assign(this, { past: null, at: -1, timer: 0, soon: 0, told: [], pointed: null, wide: false, lost: null, back: null, like: null, wanted: null, reading: null, held: null, asked: null })
  }
  // forgo is for what somebody asks for while the film is about to open: that comes in its place.
  forgo() {
    this.asked = null
  }

  get on() {
    return !!this.past
  }
  get shown() {
    return this.at >= 0
  }
  get stop() {
    return this.past?.stops[this.at] ?? null
  }
  // first says that nothing was there before what the map shows.
  get first() {
    return this.at === 0
  }
  // ever is the map of all that was there at some time.
  get ever() {
    return this.past.ever(this.how)
  }
  // away is what is picked and not there at this stop, though it was or will be; what is switched off, such as a test, has
  // no life meanwhile.
  get away() {
    return (this.shown && this.lost?.find((id) => this.ever.get(id))) || null
  }
  // how is what a map is made with.
  get how() {
    const { desk, view, project } = this.studio
    return { book: desk.book.data, tests: view.tests, packages: view.packages, name: project.name }
  }

  // ---- going through it

  // open reads the project's life and shows it from its beginning; what was read once is there at once. at is a commit to
  // go to, true for the first: there it stays.
  async open({ at = null, play = !at && !still() } = {}) {
    const { studio } = this
    const { desk, map, view } = studio
    if (this.shown && at) return this.choose(this.stopAt(at))
    if (this.on || !studio.atlas || studio.home) return
    if (!studio.state) await studio.load()
    if (studio.early) return studio.note('The project is still read: how it grew can be looked at in a moment', 'info')
    const { commit } = studio.state
    const back = { opened: studio.opened, place: map.place, tab: view.tab, picked: studio.compare ? [] : studio.picked }
    studio.leaveCompare()
    const asked = (this.asked = {})
    const past = await desk.past(commit)
    if (desk !== studio.desk || this.asked !== asked) return
    if (past.line.length < 2) return studio.note('This copy of the project holds one commit, so nothing has grown yet', 'info')
    // What was asked for before it comes no more.
    studio.abort?.abort()
    Object.assign(this, { past, back })
    studio.letGo()
    studio.view = { ...studio.view, tab: 'changes' }
    studio.draw()
    try {
      if (!past.ready) {
        const read = studio.during('Reading how it grew', (how) => past.read({ ...how, news: () => studio.draw() }))
        this.reading = studio.abort
        await read
      }
    } catch (error) {
      if (this.past === past) this.close()
      throw error
    }
    if (this.past !== past) return
    studio.opened = []
    // What was picked is followed through its life. That is told of files: what is in one, or only stands together, has none.
    const mine = [...new Set(back.picked.map(fileOf))].filter((id) => this.ever.get(id))
    this.lost = mine.length ? mine : null
    await this.go(at ? this.stopAt(at) : play ? 0 : past.stops.length - 1)
    if (play && this.past === past) this.play()
  }
  // stopAt is the last stop that is not after a commit; one that is not of this life stands for its end.
  stopAt(commit) {
    const { line, stops } = this.past
    const place = commit === true ? 0 : line.findIndex((one) => one.commit === commit)
    return place < 0 ? stops.length - 1 : Math.max(0, stops.findLastIndex((stop) => stop.at <= place))
  }
  // leave goes back to the project as it is, and to where one was on it, or to another list of it; while it is still
  // read it reads no further.
  leave(tab = this.back?.tab) {
    if (this.on) this.back = { ...this.back, tab }
    if (this.shown) this.close()
    else this.reading?.abort()
  }
  close() {
    const { studio, back, shown } = this
    this.clear()
    studio.compare = null
    studio.letGo()
    studio.opened = back.opened
    studio.view = { ...studio.view, tab: back.tab }
    if (shown) {
      studio.use()
      studio.map.back(back.place)
    } else studio.draw()
  }

  // go shows a stop: what was there then, against the stop before.
  async go(i) {
    const { studio, past } = this
    if (!past?.ready) return
    const to = Math.min(past.stops.length - 1, Math.max(0, i))
    const wanted = (this.wanted = {})
    const atlas = await past.at(to, this.how)
    if (this.wanted !== wanted || past !== this.past) return
    const [one, two] = [past.stops[to - 1], past.stops[to]]
    const from = one?.commit ?? NOTHING
    if (to !== this.at) this.wide = false
    this.at = to
    this.told[to] ??= this.wordsOf(to, atlas)
    // What one follows stays picked over the stops at which it is not there.
    const mine = studio.picked.length ? studio.picked : (this.lost ?? [])
    this.lost = null
    studio.picked = mine
    studio.compare = { id: `past ${two.commit}`, title: nameOf(two), icon: 'history', show: 'both', only: false, direct: true, from, to: two.commit, one: from, two: two.commit, called: [one ? nameOf(one) : 'nothing', nameOf(two)], before: past.before(to), after: two.state }
    studio.settle(atlas, { time: 520 })
    if (mine.length && !studio.picked.length) this.lost = mine
    if (this.leads) this.follow()
    this.ahead(STILL)
  }
  // The view goes along with the project: near at the beginning, and further out the more there is. Whoever moves it, or
  // goes to a part, keeps it where they like; lead takes it up again.
  lead() {
    const { hands, sent } = this.studio.map
    if (this.on) this.held = { hands, sent }
  }
  get leads() {
    const { hands, sent } = this.studio.map
    return !this.held || (hands === this.held.hands && sent === this.held.sent)
  }
  follow() {
    const { map } = this.studio
    map.fit(this.there(), { time: FLIGHT })
    this.lead()
  }
  // there is what the view takes in at a stop: all parts there are by then, in the folder that holds all of them.
  there() {
    const { atlas } = this.studio
    const ever = this.like.scene.atlas
    const of = (id) => atlas.get(id).parts.filter((one) => atlas.get(one).was !== 'gone')
    let id = ''
    while (of(id).length === 1 && of(of(id)[0]).length > 1 && atlas.get(of(id)[0]).kind === 'folder') [id] = of(id)
    const now = of(id)
    return now.length === ever.get(id).parts.length || !now.length ? id : now
  }
  // choose goes to a stop and stays there.
  choose(i) {
    this.rest()
    return this.studio.attempt(() => this.go(i))
  }
  step(by) {
    return this.choose(this.at + by)
  }
  play() {
    const { past, studio } = this
    this.rest()
    const last = past.stops.length - 1
    if (this.at >= last) studio.attempt(() => this.go(0))
    this.timer = setInterval(() => {
      if (document.hidden) return
      if (this.at >= last) return void this.rest({ draw: true })
      studio.attempt(() => this.go(this.at + 1))
    }, BEAT)
    studio.draw()
  }
  rest({ draw = false } = {}) {
    clearInterval(this.timer)
    this.timer = 0
    if (draw) this.studio.draw()
    if (this.shown) this.ahead(STILL)
  }
  toggle() {
    if (this.timer) this.rest({ draw: true })
    else this.play()
  }

  // ahead works out what happened at the stops that were not shown yet, while nothing moves on the map: the next one
  // first; the others only while it rests, one after the other.
  ahead(wait = 40) {
    clearTimeout(this.soon)
    const { past, told, at } = this
    const { length } = past.stops
    const next = told[at + 1] || at + 1 >= length ? (this.timer ? -1 : past.stops.findIndex((_, i) => !told[i])) : at + 1
    if (next < 0) return
    this.soon = setTimeout(async () => {
      const atlas = await past.at(next, this.how).catch(() => null)
      if (past !== this.past || !atlas) return
      this.told[next] ??= this.wordsOf(next, atlas)
      this.studio.draw()
      this.ahead()
    }, wait)
  }
  wordsOf(i, atlas) {
    return { say: storyOf(this.past, i, atlas), ...countsOf(atlas) }
  }
  // more is how many circles and broken rules there are at a stop beyond those of the one before; null while one of the
  // two is not worked out.
  more(i) {
    const [was, now] = [i ? this.told[i - 1] : { circles: 0, broken: 0 }, this.told[i]]
    return was && now ? { circles: now.circles - was.circles, broken: now.broken - was.broken } : null
  }

  // showing brings the line of the stop on the map into sight, once for each stop.
  showing(el, i) {
    if (this.seen === i && !this.timer) return
    this.seen = i
    requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest', behavior: still() || !this.timer ? 'auto' : 'smooth' }))
  }

  // ---- what the map needs of it

  // scene is where all that was ever there stands: a stop's own scene has its places from there.
  scene({ layers, groups, shape, apart } = this.like) {
    const atlas = this.ever
    if (this.like?.of !== atlas || this.like.layers !== layers || this.like.groups !== groups || this.like.shape !== shape) this.like = { of: atlas, layers, groups, shape, scene: new Scene(atlas, { layers, groups, shape, apart }) }
    return this.like.scene
  }
  // heights are how large each part was then, against the largest there ever was beside it.
  get heights() {
    const { past, at, like } = this
    if (this.stood?.at !== at || this.stood.like !== like) this.stood = { at, like, heights: heightsOfPast(like.scene.atlas, at, (id) => past.lines(id)) }
    return this.stood.heights
  }

  // ---- the strip at the foot of the map

  strip() {
    const { studio, past } = this
    if (!past) return nothing
    const { stops, ready } = past
    const ever = ready ? this.ever : null
    const all = ready ? past.lines('') : stops.map(({ state }) => (state ? sizeOf(state) : 0))
    const most = Math.max(1, ...all)
    // Of the part that is picked one sees how much of all it was.
    const [picked, more] = studio.picked.length ? studio.picked : (this.lost ?? [])
    const own = ever && picked && !more && ever.get(picked) && !ever.get(picked).outside ? past.lines(picked) : null
    const at = this.pointed ?? this.at
    const stop = stops[at] ?? null
    return html`
      <button type="button" class="fd-key" aria-label=${this.timer ? 'Pause' : 'Play it'} data-tip=${this.timer ? 'Pause' : 'Play it'} data-keys="K" ?disabled=${!ready} @click=${() => this.toggle()}><fd-icon name=${this.timer ? 'pause' : 'play'} size="15"></fd-icon></button>
      <div class="reel" role="slider" tabindex="0" aria-label="A stop in its life" aria-valuemin="1" aria-valuemax=${stops.length} aria-valuenow=${this.at + 1} aria-valuetext=${this.shown ? `${nameOf(this.stop)}, ${plural(past.files('')[this.at], 'file')}` : 'Reading'} aria-disabled=${!ready}
        @pointerdown=${(event) => this.take(event)} @pointermove=${(event) => this.point(event)} @pointerleave=${() => this.point(null)} @keydown=${(event) => this.key(event)}>
        <div class="bars" ?data-own=${!!own}>${stops.map((one, i) => html`<i ?data-on=${i === this.at} ?data-was=${i < this.at} ?data-near=${i === this.pointed} ?data-wait=${!one.state} style=${`--h: ${(all[i] / most).toFixed(4)}; --p: ${own && all[i] ? (own[i] / all[i]).toFixed(4) : 0}`}></i>`)}</div>
        ${stops.map((_, i) => (this.more(i)?.circles > 0 || this.more(i)?.broken > 0 ? html`<b class="bad" style=${`left: ${((i + 0.5) / stops.length) * 100}%`}></b>` : nothing))}
        <div class="marks">${marksOf(stops).map(({ i, title }) => html`<span style=${`left: ${(i / stops.length) * 100}%`}>${title}</span>`)}</div>
      </div>
      <p class="when">${stop
        ? html`<b>${day(stop.time)}</b>${markOf(stops, at) ? html`<span>${markOf(stops, at)}</span>` : nothing}<small>${ready ? html`${plural(past.files('')[at], 'file')}, ${stop.state.away ? `${number(stop.state.away)} not read` : plural(all[at], 'line')}` : stop.state ? plural(stop.state.files.size, 'file') : nothing}</small>`
        : html`<b>${plural(past.line.length, 'commit')}</b><small>since ${day(past.line[0].time)}</small>`}</p>
      <div class="ends">
        <button type="button" class="fd-tool" aria-label="Compare it with now" data-tip="Compare it with now" ?disabled=${!this.shown || this.at === stops.length - 1} @click=${() => this.compare()}><fd-icon name="git-compare" size="15"></fd-icon></button>
        <button type="button" class="fd-tool" aria-label="Back to the project as it is" data-tip="Back to the project as it is" data-keys="Escape" @click=${() => this.leave()}><fd-icon name="x" size="15"></fd-icon></button>
      </div>`
  }
  // compare shows all that happened from the stop to now.
  compare() {
    const { studio, stop } = this
    const { ref } = studio
    return studio.attempt(() => studio.compareWith({ id: `since ${stop.commit}`, title: `Since ${nameOf(stop)}`, icon: 'history', from: stop.commit, to: ref, direct: true, called: [nameOf(stop), ref === 'now' ? 'now' : ref] }))
  }

  // placeOf is the stop under the pointer.
  placeOf(event) {
    const box = event.currentTarget.getBoundingClientRect()
    const { length } = this.past.stops
    return Math.min(length - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * length)))
  }
  // take goes to the stop that is pressed, and along with the pointer while it is down.
  take(event) {
    if (event.button !== 0 || !this.past.ready) return
    event.currentTarget.setPointerCapture(event.pointerId)
    this.rest()
    this.pull = event.pointerId
    this.scrub(this.placeOf(event))
    const el = event.currentTarget
    const end = () => {
      this.pull = null
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
    }
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }
  point(event) {
    const at = event && this.placeOf(event)
    if (this.pull && event) this.scrub(at)
    if (at === this.pointed) return
    this.pointed = at
    this.studio.draw()
  }
  scrub(at) {
    if (at !== this.at) this.studio.attempt(() => this.go(at))
  }
  key(event) {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5, Home: -Infinity, End: Infinity }[event.key]
    if (!by || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    this.studio.attempt(() => this.step(by))
  }
}

// nameOf is what a stop is called: its release, or the day.
export const nameOf = ({ name, time }) => name || day(time)
// markOf is what stands beside its day: the release, or the hour where the day alone would not tell two from each other.
export function markOf(stops, i) {
  const { name, time } = stops[i]
  if (name) return name
  const same = [stops[i - 1], stops[i + 1]].some((other) => other && day(other.time) === day(time))
  return same ? new Date(time * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''
}
const sizeOf = (state) => (state.sum ??= [...state.files].reduce((sum, [path, { test }]) => sum + (test ? 0 : state.facts.get(path).lines), 0))

// marksOf are the words under the stops: each month where it begins, or each year of a long life, as far apart as they
// have room.
function marksOf(stops) {
  const long = stops.at(-1).time - stops[0].time > YEARS
  const last = new Date(stops.at(-1).time * 1000).getFullYear()
  const out = []
  let was = ''
  const room = Math.max(2, Math.ceil(stops.length / 8))
  for (const [i, { time }] of stops.entries()) {
    const date = new Date(time * 1000)
    const year = date.getFullYear()
    const title = long ? String(year) : date.toLocaleDateString('en-GB', { month: 'short', ...(year !== last && { year: 'numeric' }) })
    if (title === was) continue
    was = title
    // The next one stands there where this one begins too near to the end of the one before.
    if (!out.length || i - out.at(-1).i >= room) out.push({ i, title })
  }
  return out
}
