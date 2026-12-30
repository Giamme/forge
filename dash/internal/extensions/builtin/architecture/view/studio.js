// studio.js: what the page knows and does: the project, the state of it the map shows, the one that is compared with
// it, what is picked, and how the map is looked at. The parts of the page draw from it and call it.
import { changesOf, headline, placeOf } from '../map/compare.js'
import { nowIn } from '../map/crowds.js'
import { Felt, startsIn, startsOf } from '../map/felt.js'
import { doorOfThing, doorsOf } from '../map/found.js'
import { findingsOf } from '../map/health.js'
import { titleOf } from '../map/names.js'
import { enter, fileOf, pairsOf } from '../map/things.js'
import { placesIn } from '../read/plan.js'
import { Aside } from '../aside.js'
import { Desk } from '../desk.js'
import { SystemDesk } from '../system.js'
import { Fields } from './fields.js'
import { Film } from './film.js'
import { meantBy, specsBetween } from '../map/specs.js'
import { heightsOf, heightsOfFelt } from './heights.js'
import { learn } from './pictures.js'
import { Scene } from './scene.js'
import { Talks } from './talk.js'
import { againstOf, lensOf, lensOfFelt, marksOf, spotFor, spotOfFelt, spotOfParts, wrongOf } from './spot.js'

// groups: in a crowded folder those that have most to do with each other stand together. every: all roads show, not only
// the main ones where there are too many. solid: the map stands up. Then height is what the height of a part says
// (heights.js), and floors has each layer lie on one of its own.
const OPEN = 12 // how many files show what is in them at a time
const READ = 160 // files of a comparison that are read to name the functions that changed
const READING = 'Reading the project'
const FRESH = 500 // ms before it is worth a word that a project is read
const NEAR = 600 // files of a very large project that are read at a time where one looks closer
const AGAIN = 30_000 // ms after which a map that stays the same looks for new coverage reports
const VIEW = { tab: 'parts', tests: false, packages: false, lens: '', layers: false, groups: true, every: false, minimap: true, solid: false, height: 'lines', floors: true }

export class Studio {
  // paint draws the page, or with 'map' only what lies on the map
  constructor(forge, { readOnly = false, paint, view = {} }) {
    Object.assign(this, { forge, mute: readOnly, paint })
    this.aside = new Aside(forge.worker && (() => forge.worker('./worker.js', { name: 'reader' })))
    this.view = { ...VIEW, ...Object.fromEntries(Object.entries(view).filter(([key]) => key in VIEW)) }
    this.map = null
    this.system = null // the system whose map is shown in place of the project's own: {home, title, members, own}
    this.home = null // the comparison a run's page is about: one goes back to it where another page leaves one
    this.project = undefined // not known yet: null is none
    this.fresh = false // a project was opened this moment
    this.waits = new Set()
    this.fields = new Fields({ draw: () => this.draw(), fail: (error) => this.fail(error) })
    this.film = new Film(this) // how the project grew, while one looks at that
    this.talks = new Talks(this) // what is presented on the map
    this.clear()
  }

  // mute is an app that was started to look only: there is no chat then, and no run. readOnly is where nothing can be
  // written on the map, which goes for a system that another project keeps too.
  get readOnly() {
    return this.mute || !!this.desk?.locked
  }
  // title is what the map is of.
  get title() {
    return this.system ? (this.desk?.title ?? this.system.title) : (this.project?.name ?? '')
  }

  clear() {
    this.abort?.abort()
    clearTimeout(this.soon)
    this.film.clear()
    Object.assign(this, { desk: null, state: null, sketch: false, ref: 'now', compare: null, away: null, atlas: null, scene: null, history: null, problem: null, work: null, find: '', abort: null, shape: undefined, opened: [], ways: null, older: null, trailing: null, hinted: null, before: null, reached: null, listed: null, covered: null, said: null })
    this.letGo()
  }
  // letGo picks nothing.
  letGo() {
    Object.assign(this, { picked: [], road: null, change: null, finding: null, step: null, guest: null, aimed: null, requirement: null })
  }

  // ---- drawing, once for all who ask until the next frame

  draw(part = 'all') {
    this.waits.add(part)
    if (this.asked) return
    this.asked = requestAnimationFrame(() => this.now())
  }
  now() {
    cancelAnimationFrame(this.asked)
    this.asked = 0
    const all = this.waits.has('all') || !this.waits.size
    this.waits.clear()
    this.paint(all ? 'all' : 'map')
  }

  async attempt(work) {
    try {
      return await work()
    } catch (error) {
      this.fail(error)
      return undefined
    }
  }
  fail(error) {
    if (error?.kind === 'cancelled' || error?.name === 'AbortError') return
    console.error(error)
    this.forge.ui.toast({ title: String(error?.message ?? error).slice(0, 300), lamp: 'red' }).catch(() => {})
  }

  // ---- the project

  // open shows a project, or the system it belongs to. first hears when the map is there before its files were read.
  async open(project, { first, system = null } = {}) {
    this.clear()
    this.system = system
    this.first = first
    this.fields.fresh()
    this.project = project ?? null
    this.fresh = true
    this.soon = setTimeout(() => {
      this.fresh = false
      this.draw()
    }, FRESH)
    this.draw()
    if (!project || project.missing) return
    this.desk = system ? new SystemDesk(this.forge, { home: system.home, from: project, aside: this.aside }) : new Desk(this.forge.for(project), { aside: this.aside }) // whichever is picked meanwhile
    this.ref = this.desk.usual
    await this.start()
  }
  // start shows what the page is about: the project as it is now, or what its run changed.
  async start() {
    const { desk, home } = this
    if (!home) return this.load()
    this.problem = null
    try {
      await desk.open()
      await learn(desk.book.data)
      return await this.compareWith(home)
    } catch (error) {
      if (desk !== this.desk || error?.name === 'AbortError') return undefined
      // What another run did does not stay on the map under this one's name.
      Object.assign(this, { compare: null, atlas: null, scene: null, problem: problemOf(error) })
      this.letGo()
      return this.draw()
    }
  }

  // during shows a piece of work over the map while it goes on; a second one takes the place of the first.
  async during(text, work) {
    this.abort?.abort()
    const abort = (this.abort = new AbortController())
    const mine = (this.work = { text, share: null })
    // Work of a moment is not worth a word.
    const slow = setTimeout(() => this.work === mine && this.draw(), 150)
    const step = (done, of) => {
      mine.share = of ? done / of : null
      if (this.work === mine) this.draw('map')
    }
    try {
      return await work({ signal: abort.signal, work: step })
    } finally {
      clearTimeout(slow)
      if (this.work === mine) this.work = null
      this.draw()
      // What came between the reading of the project is done: it goes on.
      if (!this.work && this.early && text !== READING) this.attempt(() => this.load())
    }
  }
  // early tells that the map shows the files by their names and sizes, while they are still read.
  get early() {
    return this.sketch && !this.compare && !this.film.on
  }

  // load reads the state the map shows, and what was written of it.
  async load(ref = this.ref) {
    const { desk } = this
    this.problem = null
    if (ref !== this.ref) this.film.forgo()
    try {
      await this.during(READING, async (how) => {
        await desk.open()
        this.aka = desk.sign
        await learn(desk.book.data)
        const { commit, now } = await desk.resolve(ref)
        if (!commit) throw Object.assign(new Error(''), { kind: 'empty' })
        // A large project shows at once, by the names of its files.
        const sketch = (state) => {
          if (desk !== this.desk || this.atlas) return
          Object.assign(this, { state, ref, compare: null, sketch: true })
          this.use()
          this.first?.()
        }
        const state = await desk.state(commit, { now, ...how, sketch })
        await this.ahead(desk, [state])
        how.signal.throwIfAborted()
        if (desk !== this.desk) return
        this.film.clear()
        Object.assign(this, { state, ref, compare: null, sketch: false })
        this.use()
      })
    } catch (error) {
      if (desk !== this.desk || error?.name === 'AbortError') return
      if (this.atlas) throw error
      this.problem = problemOf(error)
      this.draw()
      return
    }
    this.later()
  }

  // later reads what the page can do without at first.
  later() {
    const { desk } = this
    desk.history().then(
      (history) => {
        if (desk !== this.desk) return
        this.history = history
        this.draw()
      },
      () => {}, // the findings do without it
    )
    this.attempt(() => this.cover())
    this.attempt(() => this.specify())
  }

  // cover reads which lines the tests ran, of what the map shows, and in a comparison which of its new lines they did not.
  async cover() {
    const { desk, compare, atlas } = this
    if (this.home && !compare) return
    const of = compare?.after ?? this.state
    if (!of || compare?.plan) return
    this.looked = Date.now()
    const covered = await desk.covered(of).catch(() => null) // the map does without
    if (desk !== this.desk || of !== (this.compare?.after ?? this.state)) return
    this.covered = { of, covered }
    this.draw()
    if (!covered || !compare) return
    const bare = await desk.bare(atlas, compare).catch(() => null)
    if (compare !== this.compare || desk !== this.desk) return
    compare.bare = bare
    this.draw()
  }
  // ran is that of what the map shows now: undefined while it is not known, null where no report says it.
  get ran() {
    const { covered, compare, state } = this
    return covered?.of === (compare?.after ?? state) ? covered.covered : undefined
  }

  // specify reads what the project says it is to do, of what the map shows, and in a comparison what becomes of that.
  async specify() {
    const { desk, compare, atlas } = this
    if (this.home && !compare) return
    const of = compare?.after ?? this.state
    if (!of || compare?.plan) return
    const read = await desk.specs(of).catch(() => null) // the map does without
    if (desk !== this.desk || of !== (this.compare?.after ?? this.state)) return
    this.said = { of, read }
    if (!read && this.view.tab === 'specs') this.view = { ...this.view, tab: 'parts' }
    this.draw()
    if (!compare) return
    const before = await desk.specs(compare.before).catch(() => null)
    if (compare !== this.compare || desk !== this.desk) return
    compare.specs = specsBetween(atlas, before, read)
    this.draw()
  }
  // specced is {specs, joined} of what the map shows now: undefined while it is not known, null where nothing is specified.
  get specced() {
    const { said, compare, state } = this
    return said?.of === (compare?.after ?? state) ? said.read : undefined
  }

  // refresh looks whether something was written or committed since. It answers whether something was.
  async refresh({ said = false } = {}) {
    const { desk, compare } = this
    if (this.project?.missing) await this.forge.project.get() // the app looks for its folder again, and tells when it is back
    if (!desk || this.work) return false
    if (this.problem || !this.atlas) {
      await this.start()
      return true
    }
    const book = await desk.reread()
    await desk.refs({ fresh: true })
    if (said) desk.git.alone = false
    let same = !book
    // What was is over: only what people say of it is new.
    if (this.film.on) {
      if (book && this.film.shown) this.use()
      return !!book
    }
    if (compare) {
      // A run that goes on changes more.
      if (compare.run && !compare.step) Object.assign(compare, await desk.pairFor(compare).then(({ from, to }) => ({ from, to }), () => ({})))
      const both = await desk.between(compare)
      await this.ahead(desk, [both.before, both.after])
      if (desk !== this.desk || this.compare !== compare) return false
      if (both.before !== compare.before || both.after !== compare.after) {
        Object.assign(compare, both)
        same = false
      }
    } else {
      const { commit, now } = await desk.resolve(this.ref)
      const state = await desk.state(commit, { now })
      await this.ahead(desk, [state])
      if (desk !== this.desk || this.compare) return false
      if (state !== this.state) {
        Object.assign(this, { state, sketch: false })
        same = false
      }
    }
    if (!same) {
      this.use()
      this.later()
      if (compare) this.attempt(() => this.readChanged())
      // The tests may have run since, though no file is another one.
    } else if (said || Date.now() - this.looked > AGAIN) this.attempt(() => this.cover())
    if (said) this.note(same ? 'The map is up to date' : 'The map shows the files as they are now')
    return !same
  }

  // use makes the map of what was read.
  use(how) {
    const { desk, state, compare, view, film } = this
    if (film.shown) return this.attempt(() => film.go(film.at))
    const what = { tests: view.tests, packages: view.packages, name: this.title }
    return this.settle(desk.atlas(compare ? { ...compare, ...what } : { after: state, ...what }), how)
  }
  // settle puts a map in the place of the one before. What was picked stays, as far as it is still there.
  settle(atlas, how = {}) {
    const { desk, compare, ways } = this
    const flow = this.atlas && this.openFlow
    this.atlas = atlas
    this.hinted = null
    const shut = this.unfold(how.by)
    // An open flow of the state before stays until it is worked out of this one.
    const late = flow?.found && this.found !== ways ? flow : null
    if (late) this.ways.late.set(late.id, late)
    this.lay()
    if (compare) {
      compare.changes = changesOf(this.atlas)
      compare.headline = headline(this.atlas, compare.changes)
      compare.wrong = wrongOf(compare.changes)
      if (!compare.changes.some((one) => one.id === this.change)) this.change = null
    }
    const lost = this.picked.filter((id) => shut.includes(fileOf(id)))
    this.picked = this.picked.filter((id) => this.atlas.get(id))
    if (this.road && !(this.atlas.get(this.road.from) && this.atlas.road(this.road.from, this.road.to))) this.road = null
    if (this.record) this.record = recordNow(this.record, this.atlas)
    const follow = () => {
      this.aim()
      if (late) this.attempt(() => this.again(late))
    }
    if (!shut.length) follow()
    this.map?.show(this.scene, how)
    this.draw()
    if (shut.length) this.attempt(async () => {
      await this.enter(shut, { pick: lost })
      if (desk === this.desk && this.atlas?.after === atlas.after) follow()
    })
    // An AI, or another hand on the map's file, may have chosen a picture that was never drawn here.
    learn(desk.book.data).then((news) => news && desk === this.desk && this.draw())
  }
  // arrange lays the same parts out again; by is the one that keeps its place on the screen.
  arrange(how) {
    this.lay()
    this.map?.show(this.scene, how)
    this.draw()
  }
  // lay finds each part its place.
  lay() {
    this.shape ??= this.map?.shape
    const { layers, groups, floors } = this.view
    const how = { layers, groups, shape: this.shape, apart: floors ? 1 : 0 }
    this.scene = new Scene(this.atlas, { ...how, like: this.film.shown ? this.film.scene(how) : null })
    // Of a crowded folder others may stand together now.
    const now = (id) => (id && nowIn(this.scene.atlas, id)) || null
    this.picked = [...new Set(this.picked.map((id) => (id === '' ? id : now(id))))].filter((id) => id !== null)
    if (this.road) this.road = roadNow(now(this.road.from), now(this.road.to))
  }

  // ---- what is in a file

  // enter has files show their functions and types in place of their cards: what is in them is read first, and who uses
  // them is found right after, unless it is said not to. pick is what was picked in them before they were read again.
  async enter(paths, { by, pick, smooth, users = true } = {}) {
    const { desk } = this
    // Of what was one sees how large it was, and reads its code beside the map.
    if (this.film.on) return
    const some = paths.filter((path) => this.atlas?.parts.get(path)?.kind === 'file')
    if (!some.length) return
    await desk.insides(this.atlas, some)
    if (desk !== this.desk || !this.atlas) return
    this.opened = [...this.opened.filter((path) => !some.includes(path)), ...some].slice(-OPEN)
    this.unfold(by)
    if (pick?.length && !this.subject.length) this.picked = pick.filter((id) => this.atlas.get(id))
    this.arrange({ by, smooth })
    if (users) this.attempt(() => this.follow(some))
  }
  // follow finds the functions of the project that use what is in some opened files.
  async follow(paths) {
    const { desk } = this
    for (const path of paths) {
      const { atlas } = this
      await desk.insides(atlas, [path], { users: true })
      if (desk !== this.desk || atlas !== this.atlas) return
      if (!this.opened.includes(path)) continue
      this.unfold()
      this.arrange({ smooth: false })
    }
  }
  // askUsers does so for the files of what is picked, where nobody has yet.
  askUsers() {
    const { atlas, desk } = this
    const files = [...new Set(this.picked.filter((id) => atlas.get(id).kind === 'thing').map(fileOf))]
    const late = files.filter((path) => Object.values(desk.sides(atlas, path) ?? {}).some(({ one, deep }) => !deep.found.has(one.path)))
    if (late.length) this.attempt(() => atlas.once(`users ${late}`, () => this.follow(late)))
  }
  // unfold puts what is in the opened files on the map, and answers those that are not read yet. by is the part that keeps
  // its place on the screen when all is laid out anew.
  unfold(by) {
    const { atlas, desk } = this
    this.map?.keep(by)
    this.opened = this.opened.filter((path) => atlas.parts.get(path)?.kind === 'file')
    const known = desk.insidesNow(atlas, this.opened)
    enter(atlas, known)
    return this.opened.filter((path) => !known.has(path))
  }
  // ahead reads the opened files as another state has them, so that they stay open when it comes.
  async ahead(desk, states) {
    if (this.opened.length) await Promise.all(states.filter(Boolean).map((state) => desk.deep(state).read(this.opened.filter((path) => state.all.has(path)))))
  }
  // inside lists what is in a file (map/things.js: pairsOf), whether it is open or not; null while that is read.
  inside(path) {
    const { atlas, desk } = this
    const known = atlas.kept.get(`pairs ${path}`)
    if (known) return known
    const sides = atlas.files.has(path) ? desk.sides(atlas, path) : null
    if (sides) return atlas.once(`pairs ${path}`, () => pairsOf(sides, !!atlas.before))
    atlas.once(`asked ${path}`, () => desk.look(atlas, [path]).then(() => atlas === this.atlas && this.draw(), () => {}))
    return null
  }
  // ties are what a function, a class or a type uses, and what uses it (map/ties.js). Where its file is used by more than
  // are read, those that say its name are looked for, and then it is told anew.
  ties(id) {
    const { atlas, desk } = this
    const ties = atlas.once(`ties ${id}`, () => desk.ties(atlas, atlas.get(id)))
    if (ties.left) {
      atlas.once(`seek ${id}`, () =>
        this.attempt(async () => {
          await desk.seek(atlas, atlas.get(id))
          atlas.kept.delete(`ties ${id}`)
          if (atlas === this.atlas) this.draw()
        }),
      )
    }
    return ties
  }
  // into goes to something in a file, by its name there or by a line, so that its code can be read on the map. The file is
  // opened for it. Where the map has no such file its code is shown alone.
  async into(path, { id = '', line = 0 } = {}) {
    const { desk, atlas } = this
    const file = atlas.at(atlas.nowAt(path))
    if (file === null) return this.peek({ path, line })
    if (atlas.get(file).kind !== 'file') return this.pick([file], { show: true })
    if (!atlas.opens(file)) await this.enter([file], { by: file })
    if (desk !== this.desk || !this.atlas?.get(file)) return undefined
    const own = `${file}#${id || (line ? this.thingAt(file, line) : '')}`
    const to = this.atlas.get(own) ? own : file
    this.pick([to])
    return this.go(to)
  }
  // thingAt is what stands on a line of a file, by its name there.
  thingAt(file, line) {
    const { after, before } = this.desk.sides(this.atlas, file) ?? {}
    const { one, deep } = after ?? before ?? {}
    return one?.things[deep.thingAt(one, line)]?.id ?? ''
  }
  // readChanged reads the files a comparison changed, so that the lists can name what changed in them, and looks how far
  // that is felt.
  async readChanged() {
    const { desk, atlas, compare } = this
    const near = () => [compare.before, compare.after].map((state) => state.near?.length ?? 0).join()
    const had = near()
    await desk.look(atlas, [...atlas.files.keys()].filter((path) => atlas.get(path)?.was).slice(0, READ))
    if (compare !== this.compare || desk !== this.desk) return
    // With what a file holds comes what it uses of those beside it, without an import.
    if (near() === had) this.draw()
    else this.use()
    await this.feel()
  }
  // leave makes cards of opened files again.
  leave(paths) {
    const by = paths.length === 1 ? paths[0] : undefined
    this.opened = this.opened.filter((path) => !paths.includes(path))
    this.unfold(by)
    this.picked = this.picked.map((id) => (this.atlas.get(id) ? id : fileOf(id))).filter((id, i, all) => this.atlas.get(id) && all.indexOf(id) === i)
    this.arrange({ by })
  }
  // whole shows all of the project, laid out for the shape the window has now, from where one looks at first.
  whole() {
    const { shape } = this.map
    if (shape !== this.shape) {
      this.shape = shape
      this.arrange()
    }
    this.map.fit('')
    if (this.view.solid) this.map.rise(true)
    this.film.lead()
  }
  // set changes how the map is looked at.
  set(view) {
    const old = this.view
    this.view = { ...old, ...view }
    if (old.solid !== this.view.solid) this.map?.rise(this.view.solid)
    if (!this.atlas) return this.draw()
    if (old.tests !== this.view.tests || old.packages !== this.view.packages) return this.use()
    if (old.floors !== this.view.floors) this.map.spread(this.view.floors ? 1 : 0)
    if (old.groups !== this.view.groups) this.arrange()
    if (old.layers === this.view.layers) return this.draw()
    const led = this.film.shown && this.film.leads
    this.shape = this.map.shape
    this.arrange()
    return led ? this.film.follow() : this.map.fit('')
  }

  // states are those the map is made of.
  get states() {
    return this.compare ? [this.compare.before, this.compare.after] : [this.state]
  }
  // unread are the files among some that the map has by name only.
  unread(paths) {
    const { files } = this.atlas
    return paths.map((path) => files.get(path)).flatMap((file) => [file?.before, file?.after].filter((side) => side?.unread).map(({ path }) => path))
  }
  // lookInto reads what the open folders hold that was not read yet, and what the files in them use of each other where
  // no import says it.
  async lookInto(folders) {
    const { desk, compare, state, states } = this
    if (!desk || this.looking || this.work || this.film.on) return
    const parts = folders.map((folder) => this.atlas.get(folder))
    const late = state?.unread || compare ? this.unread(parts.flatMap((part) => part.parts)).filter((path) => states.every((one) => desk.within(one, path))).slice(0, NEAR) : []
    const wanted = states.map((one) => [one, parts.map(({ path }) => path).filter((path) => desk.wantsNear(one, path)).slice(0, 12)]).filter(([, some]) => some.length)
    if (!wanted.length && !late.length) return
    this.looking = true
    try {
      const read = late.length > 0 && (await desk.more(states, late))
      const news = (await Promise.all(wanted.map(([one, some]) => desk.near(one, some)))).some(Boolean) || read
      if (news && desk === this.desk && (compare ? compare === this.compare : state === this.state)) this.use()
    } catch {
      // The map does without them.
    } finally {
      this.looking = false
      this.draw('map')
    }
  }

  // readRest reads the files of a part that the map has by name only: with a word where that takes a while.
  async readRest(id) {
    const { desk, states } = this
    const late = this.unread(this.atlas.under(id))
    if (!late.length) return
    const read = (how) => desk.more(states, late, how)
    const news = await (late.length > NEAR ? this.during(`Reading the rest of ${this.nameOf(id)}`, read) : read())
    if (news && desk === this.desk && !this.film.on) this.use()
  }

  // ---- comparing

  // compareWith shows what one state does to another: {id, title, note, from, to, direct}, or what a run or one of its
  // tasks did: {id, run, task}.
  async compareWith(asked, { show = true } = {}) {
    const { desk } = this
    this.film.forgo()
    await this.during('Comparing', async (how) => {
      const spec = asked.from ? asked : { icon: 'rocket', ...(await desk.pairFor(asked)), ...asked }
      const both = await desk.between({ ...spec, ...how })
      await this.ahead(desk, [both.before, both.after])
      how.signal.throwIfAborted()
      if (desk !== this.desk) return
      this.film.clear()
      this.letGo()
      this.away = null
      this.compare = { show: 'both', only: false, ...spec, ...both }
      this.view = { ...this.view, tab: 'changes' }
      this.use()
    })
    if (!this.compare || desk !== this.desk) return
    if (show) this.map?.fit(this.compare.plan ? placesIn(this.atlas, this.compare.plan) : placeOf(this.atlas))
    this.attempt(() => this.readChanged())
    this.attempt(() => this.cover())
    this.attempt(() => this.specify())
  }
  // bring compares what a branch brings to another, such as a pull request (desk.pullPair). One this clone has not waits
  // beside the map until somebody has it fetched.
  async bring(asked) {
    const { desk } = this
    const { away, ...pair } = await desk.pullPair(asked)
    if (desk !== this.desk) return
    this.away = away ? { ...away, asked, title: pair.title, older: pair.to ? pair : null } : null
    if (!away) return this.compareWith(pair)
    this.view = { ...this.view, tab: 'changes' }
    this.draw()
  }
  async fetchAway() {
    const { desk, away } = this
    const commit = await this.during('Fetching', () => desk.git.fetch(away.remote, away.ref))
    if (commit && desk === this.desk) await this.bring({ ...away.asked, commit })
  }
  // letAway forgets it, or shows the older state of it that is here.
  letAway({ older } = {}) {
    this.away = null
    if (older) return this.attempt(() => this.compareWith(older))
    return this.draw()
  }
  // canLeave says whether there is something to go back from: not where nothing is shown yet, or the folder is gone.
  get canLeave() {
    return this.home ? !!this.atlas && this.compare?.id !== this.home.id : !!this.compare || this.film.on
  }
  leaveCompare() {
    if (!this.canLeave) return undefined
    if (this.film.on) return this.film.leave()
    if (this.home) return this.attempt(() => this.compareWith(this.home))
    this.compare = null
    this.letGo()
    return this.state && !this.sketch ? this.use() : this.load()
  }

  // ---- what is picked

  // pick takes parts: {add} joins them to those picked before, {show} goes where they can be seen.
  pick(ids, { add = false, show = false, tab } = {}) {
    const own = ids.filter((id) => this.atlas?.get(id))
    const before = this.picked
    this.letGo()
    if (add) this.picked = own.reduce((all, id) => (all.includes(id) ? all.filter((one) => one !== id) : [...all.filter((one) => !this.atlas.holds(one, id) && !this.atlas.holds(id, one)), id]), before)
    else this.picked = own
    if (tab) this.view = { ...this.view, tab }
    if (show) this.reveal()
    this.askUsers()
    // What is picked is read, if it was not yet: one wants to know what it uses.
    for (const id of this.picked) if (this.atlas.get(id).unread && this.atlas.get(id).files <= NEAR && !this.film.on) this.attempt(() => this.readRest(id))
    this.draw()
  }
  pickRoad(from, to, { show = false } = {}) {
    this.letGo()
    if (this.atlas.road(from, to)) this.road = { from, to }
    if (show) this.reveal()
    this.draw()
  }
  // pickChange and pickFinding take a line of the lists: the map shows its parts and links.
  pickChange(id, { show = true } = {}) {
    this.letGo()
    this.change = id
    if (show) this.reveal()
    this.draw()
  }
  pickFinding(id, { show = true } = {}) {
    this.letGo()
    this.finding = id
    if (show) this.reveal()
    this.draw()
  }
  // pickRequirement lights the code that answers to a requirement, or that a change proposal names.
  pickRequirement(id, { show = true } = {}) {
    this.letGo()
    this.requirement = id
    if (show) this.reveal()
    this.draw()
  }
  // pickStep goes to a step of a flow, from 0 on, or with -1 to all of it. The functions a step goes through show then:
  // their files are opened, those of all steps at once, so that the map is laid out only once.
  pickStep(flow, step) {
    if (this.step?.flow !== flow && !this.step) this.before = { opened: this.opened, place: this.map?.place, tab: this.view.tab, picked: this.picked, aimed: this.aimed }
    this.letGo()
    this.hinted = null
    this.step = { flow, step }
    this.draw()
    const files = this.stages
    if (!files.length) return this.arrive()
    return this.attempt(async () => {
      await this.enter(files, { users: false })
      if (this.step?.flow === flow && this.step.step === step) this.arrive()
    })
  }
  // arrive shows the step that is on, or all of the flow. The code that is open goes along.
  arrive() {
    const { atlas, openStep: step } = this
    const at = (path) => (path ? atlas.at(path) : null)
    this.room?.()
    this.along?.()
    if (step && at(step.to) !== null) this.map?.arrive(at(step.from), at(step.to))
    else if (this.openFlow && !step) this.map?.span(this.subject)
    else this.reveal()
  }
  // leaveFlow ends one, closes the files that were opened for it, and goes back to where one was before it.
  leaveFlow() {
    const { step, before, opened, map } = this
    const back = !!before?.place && !map?.left
    this.letGo()
    if (step && before) {
      if (before.opened.join('\n') !== opened.join('\n')) {
        this.opened = before.opened
        const shut = this.unfold()
        this.arrange()
        if (shut.length) this.attempt(() => this.enter(shut))
      }
      if (back) map?.back(before.place)
      // One goes on where one saw what the change reaches.
      if (before.felt) {
        Object.assign(this, { picked: before.picked.filter((id) => this.atlas.get(id)), aimed: before.aimed })
        this.view = { ...this.view, tab: before.tab }
        this.aim()
      }
    }
    this.draw()
  }
  // subject are the parts one looks at: what is picked, or what the open road, change, finding, step or flow is about.
  get subject() {
    const { road, picked, atlas } = this
    const [step, flow] = [this.openStep, this.openFlow]
    const of = (steps) => [...new Set(steps.flatMap(({ from, to }) => [from, to]).map((path) => path && atlas.at(path)))]
    // Of a whole flow the folders its files are in say where it goes.
    const homes = (ids) => [...new Set(ids.map((id) => (id && atlas.get(fileOf(id))?.kind === 'file' ? atlas.get(fileOf(id)).over || id : id)))]
    const some = road ? [road.from, road.to] : picked.length ? picked : step ? of([step]) : flow ? homes(of(flow.steps ?? [])) : (this.openOne?.parts ?? [])
    return some.filter((id) => id && atlas.get(id)).slice(0, flow ? 60 : 12)
  }
  reveal() {
    this.map?.reveal(this.subject)
  }

  get openChange() {
    return this.compare?.changes?.find((one) => one.id === this.change) ?? null
  }
  get findings() {
    return this.atlas && !this.early ? findingsOf(this.atlas, this.history) : []
  }
  get openFinding() {
    return this.finding ? (this.findings.find((one) => one.id === this.finding) ?? null) : null
  }
  // openRequirement is what is picked under Specs, with the files that answer to it.
  get openRequirement() {
    const { requirement, specced, atlas } = this
    if (!requirement || !specced) return null
    const change = specced.specs.changes.find(({ id }) => `change ${id}` === requirement)
    const at = change ? (({ named, linked }) => [...named, ...linked].map((path) => ({ path })))(meantBy(change, specced.joined)) : (specced.joined.of.get(requirement) ?? [])
    return { id: requirement, at, parts: [...new Set(at.map(({ path }) => atlas.at(path)).filter((id) => id))], links: [] }
  }
  // openOne is the line of a list that is open: a change, a finding or a requirement.
  get openOne() {
    return this.openChange ?? this.openFinding ?? this.openRequirement
  }
  get openFlow() {
    if (!this.step) return null
    const { book, ways, step: { flow: id } } = this
    return book?.flows.find((flow) => flow.id === id) ?? ways?.known.get(id) ?? ways?.late.get(id) ?? null
  }
  get openStep() {
    return this.openFlow?.steps?.[this.step.step] ?? null
  }
  get openRoad() {
    return this.road ? this.atlas.road(this.road.from, this.road.to) : null
  }

  // ---- the flows the code itself tells of (map/found.js)

  // found works them out, of the state the map shows. The list has those of the state before until as many of this one are
  // there.
  get found() {
    const found = this.desk.found(this.atlas.after)
    if (found !== this.ways) {
      found.wanted = Math.max(found.wanted, this.ways?.wanted ?? 0)
      Object.assign(this, { ways: found, older: this.ways })
    }
    return found
  }
  // doorFor is where a way begins that somebody names: the address, the page, the command or the message that comes in, by
  // its id or its text, or a function, 'path#name'; null where there is none.
  async doorFor(named) {
    const { atlas, desk } = this
    const known = doorsOf(atlas).find((door) => door.id === named) ?? doorsOf(atlas).find((door) => door.text === named)
    if (known) return known
    const ref = named.replace(/^function /, '')
    const file = atlas.at(fileOf(ref))
    if (file === null || fileOf(ref) === ref || atlas.get(file).kind !== 'file') return null
    await desk.look(atlas, [file])
    const { one } = desk.sides(atlas, file)?.after ?? {}
    const thing = one?.things.find(({ id }) => id === ref.slice(fileOf(ref).length + 1))
    return thing ? doorOfThing({ path: one.path, thing }) : null
  }
  // trail follows the code from where something comes in, or from any function, and opens the way as a flow, all of it or
  // at one of its steps.
  async trail(door, step = -1) {
    const { desk, atlas } = this
    this.trailing = door
    this.draw()
    try {
      const flow = await this.found.way(atlas, door)
      if (desk !== this.desk || this.trailing !== door) return
      this.view = { ...this.view, tab: 'flows' }
      await this.pickStep(flow.id, Math.min(step, flow.steps.length - 1))
    } finally {
      if (this.trailing === door) this.trailing = null
      this.draw()
    }
  }
  // openFound opens one of the list, which may be older than what the map shows.
  async openFound(flow) {
    const door = await this.doorNow(flow)
    return door ? this.trail(door) : this.note(`${flow.title} is no longer in the project`, 'info')
  }
  // doorNow is where one begins now; what is answered in another file since is still the same address.
  async doorNow({ id, door: { kind, text } }) {
    return (await this.doorFor(id)) ?? (text && kind !== 'function' ? this.doorFor(text) : null)
  }
  // again works an open one out anew, when the project was read again. Who looks at it stays where they are, unless the
  // step they are at is no longer one.
  async again(old) {
    const { found, atlas } = this
    let flow
    if (old.felt) {
      // How far the change is felt is looked for first: feel() comes back here once that is known.
      const felt = this.felts.get(old.of)
      if (!felt && old.of && atlas.get(old.of)) return this.feel(old.of)
      if (felt ? !felt.done : !old.of) return undefined
      flow = felt?.doors.some(({ id }) => id === old.door.id) ? await this.wayOfFelt(felt, old.door.id) : null
    } else {
      const door = await this.doorNow(old)
      flow = door && (await found.way(atlas, door))
    }
    if (this.ways !== found || this.step?.flow !== old.id) return undefined
    if (!flow) {
      this.leaveFlow()
      return this.note(old.felt ? `${old.title} no longer leads to what changed` : `${old.title} is no longer in the project`, 'info')
    }
    found.known.set(flow.id, flow)
    const { step } = this.step
    const now = step < 0 ? -1 : flow.steps.findIndex(({ from, to }) => to === old.steps[step].to && from === old.steps[step].from)
    if (step >= 0 && now < 0) return this.pickStep(flow.id, Math.min(step, flow.steps.length - 1))
    this.step = { flow: flow.id, step: now }
    return this.draw()
  }
  // hint has the map show a flow while the pointer is on its name.
  hint(flow) {
    this.wanted = null
    if (this.hinted === flow) return
    this.hinted = flow
    this.map?.draw()
  }
  // stages are the files that a step of the open flow has to have open. Where one of them is not, all of the flow are
  // meant, as far as there is room.
  get stages() {
    const { atlas, openFlow: flow, openStep: step } = this
    if (!step) return []
    const files = (steps) => [...new Set(steps.flatMap(({ from, to }) => [from, to]).filter((ref) => ref && (flow.found || fileOf(ref) !== ref)).map((ref) => atlas.at(fileOf(ref))).filter((id) => id !== null && atlas.get(id).kind === 'file'))]
    const now = files([step])
    return now.every((id) => atlas.opens(id)) ? [] : [...new Set([...now, ...files(flow.steps)])].slice(0, OPEN).reverse()
  }

  // ---- how far a change is felt (map/felt.js)

  // felts are those worked out of the state the map shows: Map('' for the open comparison, or a part -> Felt).
  get felts() {
    const { compare } = this
    const deep = this.desk.deep(this.atlas.after)
    if (this.reached?.deep !== deep || this.reached.compare !== compare) this.reached = { deep, compare, all: new Map() }
    return this.reached.all
  }
  // feel works one out, of the comparison or of what a change of one part would reach; it grows while it is looked for.
  async feel(id = '') {
    const { desk, felts } = this
    if (id) await desk.look(this.atlas, [this.atlas.get(id).path])
    const { atlas } = this
    if (desk !== this.desk || felts !== this.felts || !atlas.get(id)) return
    const felt = new Felt(atlas, desk.deep(atlas.after), id ? { of: id, starts: this.startsAt(id) } : startsOf(atlas, (path) => this.inside(path)))
    felts.set(id, felt)
    const on = () => desk === this.desk && felts === this.felts && felts.get(id) === felt
    await felt.work(atlas, { on, news: () => on() && this.draw() })
    if (!on()) return
    if (this.radius === felt) this.spread()
    this.draw()
    const { openFlow: flow } = this
    if (flow?.felt && flow.of === id && !felt.flows.has(flow)) this.attempt(() => this.again(flow))
  }
  // aim has it worked out for the part one asked it of, where that is not done yet of this state.
  aim() {
    const { aimed } = this
    if (!aimed || this.felts.has(aimed)) return
    if (this.atlas.get(aimed)) this.attempt(() => this.feel(aimed))
    else this.aimed = null
  }
  startsAt(id) {
    const { path, thing } = this.atlas.get(id)
    const { one } = this.desk.sides(this.atlas, path)?.after ?? {}
    return startsIn(one, thing ? one?.things.find((own) => own.id === thing.id) : null)
  }
  // reach shows on the map how far the comparison is felt, or what a change of a part would reach; asked again it does
  // no more.
  reach(id = this.compare ? '' : this.picked[0]) {
    if (id === '') this.compare.reach = !this.compare.reach
    else this.aimed = this.aimed === id ? null : id
    this.aim()
    if (this.radius) this.spread()
    this.draw()
  }
  // felt is how far the open comparison is felt, once that is known.
  get felt() {
    const felt = this.compare && this.felts.get('')
    return felt?.done ? felt : null
  }
  // radius is what the map shows of it now.
  get radius() {
    if (!this.atlas) return null
    return this.felts.get(this.aimed ?? (this.compare?.reach ? '' : null)) ?? null
  }
  // spread shows all it comes to.
  spread() {
    const { atlas, radius } = this
    const files = [...radius.far.keys()].filter((id) => atlas.get(id)?.kind === 'file')
    this.map?.span([...new Set(files.map((id) => atlas.get(id).over || id))].slice(0, 60))
  }
  // openFelt goes the way from a place where somebody comes in down to what changed; hintFelt shows it on the map while
  // the pointer is on its name.
  async openFelt(felt, id) {
    const { found, desk } = this
    const flow = await this.wayOfFelt(felt, id)
    if (desk !== this.desk || found !== this.ways) return
    found.known.set(flow.id, flow)
    // What a run did has no list of flows beside it: there one goes from step to step over the map.
    await this.pickStep(flow.id, this.home ? 0 : -1)
    if (this.step?.flow !== flow.id) return
    this.before.felt = true
    if (!this.home) this.set({ tab: 'flows' })
  }
  async hintFelt(felt, id) {
    const wanted = (this.wanted = {})
    const flow = await this.wayOfFelt(felt, id)
    if (this.wanted === wanted) this.hint(flow)
  }
  // Where what answers there changed itself, the way is all that happens from there on.
  wayOfFelt(felt, id) {
    const { door, far } = felt.doors.find((one) => one.id === id)
    return far ? felt.flow(this.atlas, id) : this.found.way(this.atlas, door)
  }
  // wasOf says of a place in the code, 'path#name', whether the open comparison made it or changed it: 'new', 'changed'
  // or ''.
  wasOf(ref) {
    const { atlas, compare } = this
    const file = fileOf(ref)
    if (!compare || !atlas.files.has(file) || !atlas.get(file)?.was) return ''
    const was = this.inside(file)?.find(({ id }) => `${file}#${id}` === ref)?.was
    return was === 'new' || was === 'changed' ? was : ''
  }

  // ---- what the map lights

  get spot() {
    const { scene, picked, road, change, finding, requirement, step, guest, hinted, radius, aimed, specced } = this
    if (!scene) return null
    const name = JSON.stringify([picked, road, change, finding, requirement && [requirement, specced?.sign], step, guest, hinted?.id, radius && [radius.of, radius.nodes.size, radius.done, aimed]])
    const { history, lights } = this
    const flow = this.openFlow ?? hinted
    if (lights?.name !== name || lights.scene !== scene || lights.flow !== flow || lights.history !== history) this.lights = { name, scene, flow, history, spot: this.makeSpot() }
    return this.lights.spot
  }
  makeSpot() {
    const { radius } = this
    const other = this.road || this.picked.length || this.change || this.finding || this.requirement
    if (radius && !this.openFlow && !this.hinted && (this.aimed || !other)) return spotOfFelt(this.atlas, this.scene.atlas, radius)
    return spotFor(this.atlas, this.scene.atlas, { road: this.road, parts: this.picked, one: this.openOne, step: this.openStep, flow: this.openFlow ?? this.hinted })
  }

  // spotUnder is what a part joins that the pointer is on: the same for as long as it is.
  spotUnder(id) {
    const { atlas, scene, under } = this
    if (under?.id !== id || under.scene !== scene || under.atlas !== atlas) this.under = { id, scene, atlas, spot: spotOfParts(atlas, scene.atlas, [id], { dims: false }) }
    return this.under.spot
  }

  // look is how the map is painted now.
  look(hover = null) {
    const { atlas, scene, view, compare, radius, film } = this
    if (!atlas) return {}
    const mode = film.shown ? 'past' : compare ? 'changes' : view.tab === 'health' ? 'health' : ''
    const lit = this.spot ?? (hover !== null && hover !== '' && atlas.get(hover) ? this.spotUnder(hover) : null)
    const road = this.openRoad ? scene.atlas.meet(this.openRoad.links[0]) : null
    const flow = this.openFlow ?? this.hinted
    // Of a step the part it leads to is the one that is looked at.
    const [to] = this.openStep ? [atlas.at(this.openStep.to)] : []
    return {
      mode,
      // A film is of the whole: there a folder shows what is in it from further away.
      near: film.shown ? 0.6 : 1,
      lit,
      picked: [...this.picked, ...(to ? [to] : [])].flatMap((id) => scene.atlas.standing(id)),
      road: road && { over: road.over, id: `${road.from}\n${road.to}` },
      show: compare?.show,
      only: compare?.only,
      every: view.every,
      wrong: compare?.wrong,
      lens: radius ? this.tintOf(radius) : compare ? null : this.lens,
      ...(mode === 'health' ? this.marks : scene.layers && !compare && { bad: this.against }),
      heights: !this.map.standing ? null : radius ? (radius.heights ??= heightsOfFelt(radius)) : this.heights,
      flow: flow?.steps ? { flow, step: this.step?.step >= 0 ? this.step.step : null } : null,
    }
  }
  // lens is what the parts are tinted by, worked out again when that is another, or the theme is.
  get lens() {
    const { atlas, view, history, map, ran: covered } = this
    const { made } = this
    if (made?.atlas === atlas && made.name === view.lens && made.history === history && made.colours === map.colours && made.covered === covered) return made.lens
    this.made = { atlas, name: view.lens, history, covered, colours: map.colours, lens: lensOf(atlas, view.lens, { colours: map.colours, history, covered }) }
    return this.made.lens
  }

  tintOf(felt) {
    const { colours } = this.map
    if (this.tinted?.felt !== felt || this.tinted.colours !== colours || this.tinted.far !== felt.far) this.tinted = { felt, colours, far: felt.far, lens: lensOfFelt(felt, { colours }) }
    return this.tinted.lens
  }

  // heights are how high the parts stand: in a comparison by how much of them changed.
  get heights() {
    const { history, view, compare, film } = this
    if (film.shown) return film.heights
    const { atlas } = this.scene
    const name = compare ? 'changes' : view.height
    const { stood } = this
    if (stood?.atlas !== atlas || stood.name !== name || stood.history !== history) this.stood = { atlas, name, history, heights: heightsOf(atlas, name, { history }) }
    return this.stood.heights
  }

  get marks() {
    const { atlas } = this.scene
    return atlas.once(`marks ${!!this.history}`, () => marksOf(atlas, this.findings))
  }
  get against() {
    return this.atlas.once('against', () => againstOf(this.atlas))
  }

  // ---- what is written of the project

  get book() {
    return this.desk?.book.data ?? null
  }
  // say writes to the project's map file, as one step that can be undone: edits as book.js has them.
  async say(title, edits) {
    if (this.readOnly) throw new Error(this.desk?.locked || 'The app was started to look only: nothing can be written')
    const { desk } = this
    if (await desk.book.change({ title, edits })) await this.told(desk)
  }
  async undo() {
    const { desk } = this
    const step = await desk.book.undo()
    if (step) await this.told(desk)
    return step
  }
  async redo() {
    const { desk } = this
    const step = await desk.book.redo()
    if (step) await this.told(desk)
    return step
  }
  async told(desk) {
    if (desk !== this.desk || !this.atlas) return
    // Other names for imports lead them elsewhere, and a system may have other repositories.
    const aka = desk.sign
    if (this.system && this.aka !== undefined && this.aka !== aka) {
      this.aka = aka
      this.compare = null
      return this.load()
    }
    if (this.aka !== undefined && this.aka !== aka) {
      if (this.compare) for (const side of ['before', 'after']) this.compare[side] = desk.aliased(this.compare[side])
      if (this.state) this.state = desk.aliased(this.state)
    }
    this.aka = aka
    this.use()
    this.attempt(() => this.specify())
  }

  nameOf(id) {
    return titleOf(this.atlas, id)
  }
}

const roadNow = (from, to) => (from !== null && to !== null && from !== to ? { from, to } : null)
// recordNow is a flow that somebody records, on another map: without the steps to what is not on it.
function recordNow({ flow, last, steps }, atlas) {
  const left = steps.map(({ from, to }) => roadNow(atlas.at(from), atlas.at(to))).filter(Boolean)
  return { flow, last: atlas.at(last) ?? left.at(-1)?.to ?? null, steps: left }
}

// problemOf says why there is no map, and what to do about it.
function problemOf(error) {
  if (error?.kind === 'gone') return { icon: 'git-branch', title: 'The commits of this run are not here', text: 'Its branch was deleted, and git has cleaned up after it, or it ran in another copy of the project.' }
  if (error?.kind === 'early') return { icon: 'rocket', title: 'Nothing is committed yet', text: 'What this run does to the architecture shows here with the first task that is merged.' }
  if (error?.kind === 'none') return { icon: 'git-branch', title: 'This folder is not a git repository', text: 'The map reads a project through git, so that it can show any branch or commit. Make it one with git init and a first commit.' }
  if (error?.kind === 'foreign') return { icon: 'lock', title: 'git does not read this folder', text: error.message, mend: true }
  if (error?.kind === 'empty') return { icon: 'git-commit-horizontal', title: 'Nothing is committed yet', text: 'The map reads the project through git. It shows here after the first commit.' }
  if (error?.kind === 'unavailable' && /git/.test(error.message)) return { icon: 'git-branch', title: 'git was not found', text: 'The map reads a project through git. Install it, then scan again.', mend: true }
  return { icon: 'warning', title: 'The project could not be read', text: String(error?.message ?? error), mend: true }
}
