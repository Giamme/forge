// studio.js: what the page knows and does: the project, the state of it the map shows, the one that is compared with
// it, what is picked, and how the map is looked at. The parts of the page draw from it and call it.
import { changesOf, headline } from '../map/compare.js'
import { findingsOf } from '../map/health.js'
import { titleOf } from '../map/names.js'
import { brokenRules } from '../map/rules.js'
import { Desk } from '../desk.js'
import { Scene } from './scene.js'
import { lensOf, spotOf, spotOfParts } from './spot.js'

const VIEW = { tab: 'parts', tests: false, packages: false, lens: '', layers: false, minimap: true }
const LEVEL = { low: 1, mid: 2, high: 3 }

export class Studio {
  // paint draws the page, or with 'map' only what lies on the map
  constructor(forge, { readOnly = false, paint, view = {} }) {
    Object.assign(this, { forge, readOnly, paint })
    this.view = { ...VIEW, ...Object.fromEntries(Object.entries(view).filter(([key]) => key in VIEW)) }
    this.map = null
    this.project = null
    this.waits = new Set()
    this.clear()
  }

  clear() {
    this.abort?.abort()
    Object.assign(this, { desk: null, state: null, ref: 'now', compare: null, atlas: null, scene: null, history: null, problem: null, work: null, find: '', abort: null, shape: undefined })
    this.letGo()
  }
  // letGo picks nothing.
  letGo() {
    Object.assign(this, { picked: [], road: null, change: null, finding: null, step: null, guest: null })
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

  async open(project) {
    this.clear()
    this.project = project ?? null
    this.draw()
    if (!project || project.missing) return
    this.desk = new Desk(this.forge)
    await this.load()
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
    }
  }

  // load reads the state the map shows, and what was written of it.
  async load(ref = this.ref) {
    const { desk } = this
    this.problem = null
    try {
      await this.during('Reading the project', async (how) => {
        await desk.open()
        const { commit, now } = await desk.resolve(ref)
        if (!commit) throw Object.assign(new Error(''), { kind: 'empty' })
        const state = await desk.state(commit, { now, ...how })
        if (desk !== this.desk) return
        Object.assign(this, { state, ref })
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
  }

  // refresh looks whether something was written or committed since. It answers whether something was.
  async refresh({ said = false } = {}) {
    const { desk, compare } = this
    if (!desk || this.work) return false
    if (this.problem || !this.atlas) {
      await this.load()
      return true
    }
    const book = await desk.book.read()
    await desk.refs({ fresh: true })
    let same = !book
    if (compare) {
      if (compare.moves !== false) {
        const both = await desk.between(compare)
        if (desk !== this.desk || this.compare !== compare) return false
        if (both.before !== compare.before || both.after !== compare.after) {
          Object.assign(compare, both)
          same = false
        }
      }
    } else {
      const { commit, now } = await desk.resolve(this.ref)
      const state = await desk.state(commit, { now })
      if (desk !== this.desk || this.compare) return false
      if (state !== this.state) {
        this.state = state
        same = false
      }
    }
    if (!same) {
      this.use()
      this.later()
    }
    if (said) await this.forge.ui.toast({ title: same ? 'The map is up to date' : 'The map follows the project again', lamp: 'green' })
    return !same
  }

  // use makes the map of what was read. What was picked stays, as far as it is still there.
  use({ smooth = true } = {}) {
    const { desk, state, compare, view } = this
    const what = { tests: view.tests, packages: view.packages, name: this.project.name }
    this.atlas = desk.atlas(compare ? { ...compare, ...what } : { after: state, ...what })
    if (compare) {
      compare.changes = changesOf(this.atlas)
      compare.headline = headline(this.atlas, compare.changes)
      if (!compare.changes.some((one) => one.id === this.change)) this.change = null
    }
    this.picked = this.picked.filter((id) => this.atlas.get(id))
    if (this.road && !this.atlas.road(this.road.from, this.road.to)) this.road = null
    this.arrange({ smooth })
  }
  // arrange lays the same parts out again.
  arrange({ smooth = true } = {}) {
    this.shape ??= this.map?.shape
    this.scene = new Scene(this.atlas, { layers: this.view.layers, shape: this.shape })
    this.map?.show(this.scene, { smooth })
    this.draw()
  }
  // whole shows all of the project, laid out for the shape the window has now.
  whole() {
    const { shape } = this.map
    if (shape !== this.shape) {
      this.shape = shape
      this.arrange()
    }
    this.map.fit('')
  }
  // set changes how the map is looked at.
  set(view) {
    const old = this.view
    this.view = { ...old, ...view }
    if (!this.atlas) return this.draw()
    if (old.tests !== this.view.tests || old.packages !== this.view.packages) return this.use()
    if (old.layers !== this.view.layers) {
      this.shape = this.map.shape
      this.arrange()
      return this.map.fit('')
    }
    return this.draw()
  }

  // lookInto reads what the files of the open folders use of each other, where no import says it.
  async lookInto(folders) {
    const { desk, compare, state } = this
    if (!desk || this.looking || this.work) return
    const states = compare ? [compare.before, compare.after] : [state]
    const wanted = folders.flatMap((folder) => states.filter((one) => desk.wantsNear(one, this.atlas.get(folder).path)).map((one) => [one, this.atlas.get(folder).path]))
    if (!wanted.length) return
    this.looking = true
    try {
      let news = false
      for (const [one, folder] of wanted.slice(0, 12)) news = (await desk.near(one, folder)) || news
      if (news && desk === this.desk && (compare ? compare === this.compare : state === this.state)) this.use()
    } catch {
      // The map does without them.
    } finally {
      this.looking = false
      this.draw('map')
    }
  }

  // ---- comparing

  // compareWith shows what one state does to another: {id, title, note, kind, from, to, direct, run}.
  async compareWith(spec, { show = true } = {}) {
    const { desk } = this
    await this.during('Comparing', async (how) => {
      const both = await desk.between({ ...spec, ...how })
      if (desk !== this.desk) return
      this.letGo()
      this.compare = { show: 'both', only: false, ...spec, ...both }
      this.view = { ...this.view, tab: 'changes' }
      this.use()
    })
    if (show && this.compare && desk === this.desk) this.map?.fit(this.changedFolder())
  }
  // changedFolder is the smallest folder that holds all that changed.
  changedFolder() {
    const { atlas } = this
    let at = ''
    for (;;) {
      const some = atlas.get(at).parts.filter((id) => atlas.get(id).was)
      if (some.length !== 1 || atlas.get(some[0]).kind !== 'folder' || !atlas.get(some[0]).parts.length) return at
      at = some[0]
    }
  }
  leaveCompare() {
    if (!this.compare) return
    this.compare = null
    this.letGo()
    if (this.state) this.use()
    else this.load()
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
  pickStep(flow, step) {
    this.letGo()
    this.step = { flow, step }
    this.reveal()
    this.draw()
  }
  // subject are the parts one looks at: what is picked, or what the open road, change, finding or step is about.
  get subject() {
    const { road, picked, atlas } = this
    const step = this.openStep
    const some = road ? [road.from, road.to] : picked.length ? picked : step ? [step.from, step.to].map((path) => path && atlas.at(path)) : ((this.openChange ?? this.openFinding)?.parts ?? [])
    return some.filter((id) => id && atlas.get(id)).slice(0, 12)
  }
  reveal() {
    this.map?.reveal(this.subject)
  }

  get openChange() {
    return this.compare?.changes?.find((one) => one.id === this.change) ?? null
  }
  get findings() {
    return this.atlas ? findingsOf(this.atlas, this.history) : []
  }
  get openFinding() {
    return this.finding ? (this.findings.find((one) => one.id === this.finding) ?? null) : null
  }
  get openFlow() {
    return this.step ? (this.book?.flows.find((flow) => flow.id === this.step.flow) ?? null) : null
  }
  get openStep() {
    return this.openFlow?.steps[this.step.step] ?? null
  }
  get openRoad() {
    return this.road ? this.atlas.road(this.road.from, this.road.to) : null
  }

  // ---- what the map lights

  get spot() {
    const { scene, picked, road, change, finding, step, guest } = this
    if (!scene) return null
    const name = JSON.stringify([picked, road, change, finding, step, guest])
    if (this.lights?.name !== name || this.lights.scene !== scene || this.lights.history !== this.history) this.lights = { name, scene, history: this.history, spot: this.makeSpot() }
    return this.lights.spot
  }
  makeSpot() {
    const { atlas, picked } = this
    const shown = this.scene.atlas
    const known = (id) => id !== null && id !== undefined && atlas.get(id)
    if (this.road) {
      const { from, to } = this.road
      return spotOf(shown, { parts: [from, to], uses: atlas.between(from, to) })
    }
    if (picked.length && !(picked.length === 1 && picked[0] === '')) return spotOfParts(atlas, shown, picked)
    const one = this.openChange ?? this.openFinding
    if (one) return spotOf(shown, { parts: one.parts.filter(known), uses: one.links ?? [] })
    // A step of a flow has its own line on the map, so the roads stay as they are.
    if (this.openStep) return spotOf(shown, { parts: [this.openStep.from, this.openStep.to].map((path) => (path ? atlas.at(path) : null)).filter(known) })
    return null
  }

  // look is how the map is painted now.
  look(hover = null) {
    const { atlas, scene, view, compare } = this
    if (!atlas) return {}
    const mode = compare ? 'changes' : view.tab === 'health' ? 'health' : ''
    const lit = this.spot ?? (hover !== null && hover !== '' && atlas.get(hover) ? spotOfParts(atlas, scene.atlas, [hover], { dims: false }) : null)
    const road = this.openRoad ? scene.atlas.meet(this.openRoad.links[0]) : null
    return {
      mode,
      lit,
      picked: this.picked.flatMap((id) => scene.atlas.standing(id)),
      road: road && { over: road.over, id: `${road.from}\n${road.to}` },
      show: compare?.show,
      only: compare?.only,
      lens: compare ? null : this.lens,
      ...(mode === 'health' ? this.marks : scene.layers && !compare && { bad: this.against }),
      flow: this.step ? { flow: this.openFlow, step: this.step.step } : null,
    }
  }
  // lens is what the parts are tinted by, worked out again when that is another, or the theme is.
  get lens() {
    const { atlas, view, history, map } = this
    const { made } = this
    if (made?.atlas === atlas && made.name === view.lens && made.history === history && made.colours === map.colours) return made.lens
    this.made = { atlas, name: view.lens, history, colours: map.colours, lens: lensOf(atlas, view.lens, { colours: map.colours, history }) }
    return this.made.lens
  }

  // marks says on which parts something is found, and how grave: on the part itself, and what is grave also on all
  // that hold it; and which roads.
  get marks() {
    const { history } = this
    const { atlas } = this.scene
    return atlas.once(`marks ${!!history}`, () => {
      const marks = new Map()
      const bad = new Set()
      const put = (id, level) => LEVEL[level] > (LEVEL[marks.get(id)] ?? 0) && marks.set(id, level)
      const against = (link) => bad.add(roadOf(atlas, link))
      for (const one of this.findings) {
        for (const id of one.parts.flatMap((part) => atlas.standing(part))) {
          put(id, one.level)
          if (one.level === 'high') for (const over of atlas.chain(id).slice(1)) put(over, one.level)
        }
        for (const road of one.cut ?? []) road.links.forEach(against)
        if (one.kind === 'rule') one.links.forEach(against)
      }
      return { marks, bad }
    })
  }
  // against are the roads that lead from a layer up to one over it.
  get against() {
    const { atlas } = this.scene
    return atlas.once('against', () => new Set(brokenRules(this.atlas).filter((one) => one.layers).flatMap((one) => one.links.map(({ link }) => roadOf(atlas, link)))))
  }

  // ---- what is written of the project

  get book() {
    return this.desk?.book.data ?? null
  }
  // say writes to the project's map file, as one step that can be undone: edits as book.js has them.
  async say(title, edits) {
    if (this.readOnly) throw new Error('The app was started to look only: nothing can be written')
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
    // Other names for imports lead them elsewhere.
    const aka = JSON.stringify(desk.book.data.aliases)
    if (this.aka !== undefined && this.aka !== aka) {
      if (this.compare) for (const side of ['before', 'after']) this.compare[side] = desk.aliased(this.compare[side])
      if (this.state) this.state = desk.aliased(this.state)
    }
    this.aka = aka
    this.use()
  }

  nameOf(id) {
    return titleOf(this.atlas, id)
  }
}

// roadOf names the road on which a link goes where its two ends part.
function roadOf(atlas, link) {
  const { from, to } = atlas.meet(link)
  return `${from}\n${to}`
}

// problemOf says why there is no map, and what to do about it.
function problemOf(error) {
  if (error?.kind === 'none') return { icon: 'git-branch', title: 'This project is not a git repository', text: 'The map reads a project through git, so that it can show any branch or commit. Make it one with git init and a first commit.' }
  if (error?.kind === 'empty') return { icon: 'git-commit-horizontal', title: 'Nothing is committed yet', text: 'The map reads the project through git. It shows here after the first commit.' }
  if (error?.kind === 'unavailable' && /git/.test(error.message)) return { icon: 'git-branch', title: 'git was not found', text: 'The map reads a project through git. Install it, then scan again.', mend: true }
  return { icon: 'warning', title: 'The project could not be read', text: String(error?.message ?? error), mend: true }
}
