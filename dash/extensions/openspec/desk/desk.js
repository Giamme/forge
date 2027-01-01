// desk.js: a project as the extension's pages see it: its changes and where each stands, what was said about them, its specs,
// its archive, forge's runs about them, and what git says. All of that is read here, and nothing of it is written here.
import { shared } from '../read/against.js'
import { changeOf } from '../read/change.js'
import { ofChange } from '../read/check.js'
import { sinceOf } from '../read/since.js'
import { deltaOf, specOf } from '../read/spec.js'
import { settingsOf, SPEC_DRIVEN, wayFor, wayOf } from '../read/ways.js'
import { Command } from './command.js'
import { Comments } from './comments.js'
import { Drafts } from './drafts.js'
import { each, Folder, FOLDER } from './folder.js'
import { Git } from './git.js'
import { Sent } from './sent.js'
import { standOf } from './stands.js'
import { Ties } from './ties.js'
import { dateIn, DAY } from './words.js'
import { workOn } from './work.js'
import { Writer } from './writer.js'

const PATIENCE = 700 // ms that the first picture waits at most for what the runs are about
const DELTA = /^specs\/(.+)\/spec\.md$/
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const countsOf = (faults) => ['error', 'blocks', 'warning'].map((level) => faults.filter((one) => one.level === level).length).join(' ')
const soft = (error) => {
  if (error.kind === 'cancelled') throw error
  return null
}

export class Desk {
  // draw is called whenever something here is another than before.
  constructor(forge, { draw = () => {} } = {}) {
    this.app = forge
    this.round = 0
    this.draw = () => {}
    this.clear(null, forge)
    this.draw = draw
  }

  clear(project, forge) {
    const git = new Git(forge)
    Object.assign(this, {
      project,
      forge,
      folder: new Folder(forge),
      git,
      comments: new Comments(forge, git),
      command: new Command(forge),
      ties: new Ties(),
      writer: new Writer(forge),
      sent: new Sent(forge),
      drafts: new Drafts(forge),
      missing: false, // the project has no openspec/
      changes: new Map(), // name -> the open ones, as changeOf has them, with {at, stamp, unread, texts}
      specs: new Map(), // id -> as specOf has them, with {id, path, stamp, at}
      past: [], // those of the archive, the newest first: {folder, name, at, files, specs}
      whole: true, // the archive's files are known, and not only its names
      ways: [SPEC_DRIVEN],
      settings: settingsOf(''), // what config.yaml says
      tree: null, // what git.look says, null where the project is no repository
      branches: new Map(),
      olds: new Map(), // folder -> {change, trouble, work}
      histories: new Map(), // id of a spec -> {stamp, list, work}
      works: new Map(), // name of a change -> {key, value, trouble, work}
      wrongs: new Map(), // name of a change -> {stamp, faults}
      sinces: new Map(), // name of a change -> {change, then, value}
      trouble: null,
      ready: false,
      looking: null,
      turn: 0, // another number at each look: the files of the code may be others too
      only: null, // the key of the run that the page is about, where it is about one
    })
    this.turned()
  }

  // turned forgets what follows from the rest, and has the page drawn.
  turned() {
    this.stands = new Map()
    this.byChange = null
    this.bySpec = null
    this.draw()
  }

  // begin takes up a project, and has the app tell of each change in its folder from here on: files.changed. forge is the
  // bridge for it, where somebody has that already. run is the key of the run that a page is about: then it does not wait
  // for what the others are about.
  async begin(project, { forge = project && !project.missing ? this.app.for(project) : this.app, run = null } = {}) {
    const mine = ++this.round
    this.clear(project, forge)
    if (!project || project.missing) return
    this.only = run
    forge.files.watch({ folder: FOLDER }).catch(() => {}) // the folder may come later
    await Promise.all([this.look(), this.lookAtRuns().catch(soft), this.ties.read(forge).catch(soft), this.writer.read().catch(soft), this.sent.read().catch(soft), this.drafts.read().catch(soft)])
    if (mine !== this.round) return
    await Promise.race([new Promise((sure, failed) => this.tie({ sure }).then(sure, failed)), wait(run ? PATIENCE * 4 : PATIENCE)])
    if (mine !== this.round) return
    this.ready = true
    this.turned()
  }

  // lend has it ask through another bridge for the same project from here on: that of a call which the app or an AI makes
  // ends with its answer.
  lend(forge) {
    for (const one of [this, this.folder, this.git, this.command, this.comments, this.writer, this.sent, this.drafts]) one.forge = forge
  }

  // ---- what lies in the project

  // look reads anew what may have changed. Who asks while it reads gets one more look after it.
  look() {
    this.turn++
    if (this.looking) {
      this.again = true
      return this.looking
    }
    this.again = false
    const mine = this.round
    const over = () => {
      if (mine !== this.round) return undefined
      this.looking = null
      return this.again ? this.look() : undefined
    }
    this.looking = this.readAll(mine).then(over, (error) => {
      if (mine === this.round && error.kind !== 'cancelled') {
        this.trouble = error
        this.turned()
      }
      return over()
    })
    return this.looking
  }

  async readAll(mine) {
    const { folder, git } = this
    const there = async () => {
      const found = await folder.look()
      const files = found.missing ? [] : [...[...found.open.values()].flatMap(({ files, said }) => [...files.values(), ...(said ? [said] : [])]), ...found.specs.values(), ...found.schemas, ...[found.config].filter(Boolean)]
      await folder.read(files, (sizes) => git.here(sizes).catch((error) => soft(error) ?? new Map()))
      return found
    }
    const [found, tree, branches] = await Promise.all([there(), git.look().catch(soft), git.branches().catch(soft)])
    if (mine !== this.round) return
    Object.assign(this, { trouble: null, missing: found.missing, tree, branches: branches ?? new Map() })
    if ([...(found.open?.values() ?? [])].some(({ said }) => said)) await this.comments.who()
    if (mine !== this.round) return
    this.take(found.missing ? { open: new Map(), specs: new Map(), past: new Map(), schemas: [], config: null, whole: true } : found)
    this.turned()
  }

  // take makes changes and specs of what was read. One whose files are the same as before stays the very same.
  take({ open, specs, past, schemas, config, whole }) {
    const { folder } = this
    const own = schemas.map((path) => wayOf(folder.text(path) ?? '', path.split('/')[1])).filter(Boolean)
    this.settings = settingsOf(config && folder.text(config))
    const first = this.settings.way
    const ways = [...own.filter(({ name }) => name === first), ...(own.some(({ name }) => name === SPEC_DRIVEN.name) ? [] : [SPEC_DRIVEN]), ...own.filter(({ name }) => name !== first)]
    const isSame = JSON.stringify(ways) === JSON.stringify(this.ways)
    if (!isSame) this.ways = ways
    this.changes = new Map([...open].map(([name, { files, at }]) => {
      const was = this.changes.get(name)
      const stamp = folder.stampOf(files)
      if (isSame && was?.stamp === stamp) return [name, was]
      const { texts, unread } = folder.textsOf(files)
      const way = wayFor([...texts.keys()], this.ways)
      return [name, { ...changeOf(name, texts, way), way, at, stamp, unread, texts }]
    }))
    this.comments.take(new Map([...open].flatMap(([name, { said }]) => (said ? [[name, folder.texts.get(said)]] : []))))
    this.specs = new Map([...specs].map(([id, path]) => {
      const was = this.specs.get(id)
      const { stamp, text, trouble } = folder.texts.get(path) ?? {}
      return [id, was?.stamp === stamp ? was : { id, path, stamp, at: parseInt(stamp, 10) || 0, trouble, ...specOf(text ?? '') }]
    }).sort(([a], [b]) => (a < b ? -1 : 1)))
    this.past = [...past].map(([name, { files, at }]) => ({ folder: name, name: name.replace(/^\d{4}-\d\d-\d\d-/, ''), at: dateIn(name) || at, written: at, files, specs: [...files.keys()].flatMap((path) => DELTA.exec(path)?.[1] ?? []) }))
      .sort((a, b) => b.at - a.at || b.written - a.written || (a.folder < b.folder ? -1 : 1))
    this.whole = whole
    for (const old of this.olds.keys()) if (!past.has(old)) this.olds.delete(old)
  }

  spec = (id) => this.specs.get(id) ?? null

  // ---- forge's runs

  async lookAtRuns(runs) {
    const mine = this.round
    const list = runs ?? (await this.forge.runs.list()).runs
    if (mine !== this.round) return
    this.ties.take(list, this.project.root)
    this.turned()
  }

  // tie finds out which change each run is about, of those nobody has looked at; sure hears once it knows those that sound
  // like one. A page that is about one run asks for that one alone.
  tie({ sure } = {}) {
    const mine = this.round
    const told = () => mine === this.round && this.turned()
    if (this.only) return this.whatFor(this.only).then(told, soft)
    return this.ties.look(this.forge, { names: this.names, titles: [...this.changes.values()].map(({ title }) => title) }, { told, sure, goes: () => mine === this.round }).catch(soft)
  }
  get names() {
    return [...this.changes.keys(), ...this.past.map(({ name }) => name)]
  }

  // about has the page turn to another run, and answers once it is known what that is about.
  about(run) {
    this.only = run
    return this.tie()
  }

  // whatFor finds out what one run is about with no look at the others, and answers as ofRun does.
  async whatFor(key) {
    const run = this.ties.byRun.get(key)
    if (run && this.ties.nameOf(run) === undefined) await this.ties.lookAt(this.forge, run, this.names)
    return this.ofRun(key)
  }

  // ofRun is the change that a run is about, wherever that is now: {run, name, change, old, trouble}. name is undefined
  // while nobody knows, and '' where it is about none; old is its place in the archive, and change null while that is read.
  // Of a change that is not here any more there is only what the run's own branch has. null: there is no such run.
  ofRun(key) {
    const run = this.ties.byRun.get(key)
    if (!run) return null
    const name = this.ties.nameOf(run)
    if (!name) return { run, name, change: null, old: null }
    const open = this.changes.get(name)
    if (open) return { run, name, change: open, old: null }
    const all = this.past.filter((one) => one.name === name)
    const old = all.findLast(({ at, written }) => Math.max(at + DAY, written) >= (run.created ?? 0) * 1000) ?? all[0] ?? null
    if (!old) return { run, name, change: { ...changeOf(name, new Map(), SPEC_DRIVEN), way: SPEC_DRIVEN, stamp: '', gone: true }, old }
    const { value, trouble } = this.old(old.folder)
    return { run, name, change: value, old, trouble }
  }

  // ran is for news of the runs: the branches that they work on have moved too.
  async ran(runs) {
    const mine = this.round
    const [branches] = await Promise.all([this.git.branches().catch(soft), this.lookAtRuns(runs)])
    if (mine !== this.round) return
    this.branches = branches ?? new Map()
    this.turned()
    await this.tie()
  }

  runsOf(name) {
    if (!this.byChange) {
      this.byChange = new Map()
      for (const run of this.ties.runs) {
        const about = this.ties.nameOf(run)
        if (about) this.byChange.set(about, [...(this.byChange.get(about) ?? []), run])
      }
    }
    return this.byChange.get(name) ?? []
  }

  // ---- what follows from it

  // stampOf says what a change's faults hang on: its own files, and the specs that it changes.
  stampOf = (change) => [change.stamp, ...change.specs.map(({ spec }) => `${spec} ${this.spec(spec)?.stamp ?? ''}`)].join('\n')

  // faults are what is wrong with a change, by OpenSpec's rules. Where OpenSpec itself was asked and finds others, its own
  // words count: a newer one can have other rules.
  faults(change) {
    const stamp = this.stampOf(change)
    if (this.wrongs.get(change.name)?.stamp !== stamp) this.wrongs.set(change.name, { stamp, faults: ofChange(change, this.spec) })
    const { faults } = this.wrongs.get(change.name)
    const said = this.command.of(change.name, stamp)?.faults
    return said && countsOf(said) !== countsOf(faults) ? said : faults
  }

  // stand is where an open change stands (stands.js).
  stand(change) {
    const { name } = change
    if (!this.stands.has(name)) this.stands.set(name, standOf(change, { runs: this.runsOf(name), branch: this.tree?.branch ?? null, faults: this.faults(change), writer: this.writer.on(name), comments: this.comments.of(name).list }))
    return this.stands.get(name)
  }

  // since holds a change against how it was when the comments on it were sent (read/since.js), with at, when that was. null:
  // none were sent, or nothing is another since then.
  since(change) {
    const then = this.sent.of(change.name)
    if (!then) return null
    const known = this.sinces.get(change.name)
    if (known?.change === change && known.then === then) return known.value
    const value = { at: then.at, ...sinceOf(change, then.texts) }
    this.sinces.set(change.name, { change, then, value: value.n ? value : null })
    return value.n ? value : null
  }

  // countOf are the tasks of a change, {all, done}, with those that its run ticked on a branch of its own.
  countOf(change) {
    const { run, at } = this.stand(change)
    const isAway = run && !run.landed && (at === 'build' || at === 'take')
    return (isAway && this.work(change, { run }).value?.change.count) || change.count
  }

  // sharedBy are the other open changes that touch a requirement which this one touches too.
  sharedBy = (change) => shared(change, [...this.changes.values()])

  // ofSpec are the changes that touch a spec: {open, past}, the newest first.
  ofSpec(id) {
    if (!this.bySpec) {
      this.bySpec = new Map()
      const at = (spec) => this.bySpec.get(spec) ?? this.bySpec.set(spec, { open: [], past: [] }).get(spec)
      for (const change of this.changes.values()) for (const { spec } of change.specs) at(spec).open.push(change)
      for (const old of this.past) for (const spec of old.specs) at(spec).past.push(old)
    }
    return this.bySpec.get(id) ?? { open: [], past: [] }
  }
  openOn = (id) => this.ofSpec(id).open
  changedAt = (id) => this.ofSpec(id).past[0]?.at ?? 0

  // ask has OpenSpec itself look at a change that somebody opened.
  async ask(change) {
    const { command, round } = this
    if ((await command.ask(change.name, this.stampOf(change))) && round === this.round) this.turned()
  }

  // ---- what is read only once somebody wants to see it

  // kept is such a thing: {value, trouble, work}, read again once its key is another. What it was stays until then. What
  // went wrong is tried again with the next look, and what was called off once somebody asks for it again.
  kept(all, name, key, read) {
    const was = all.get(name)
    if (was?.key === key && !(was.trouble && was.turn !== this.turn)) return was
    const one = { key, turn: this.turn, value: was?.value ?? null, trouble: null }
    const mine = this.round
    all.set(name, one)
    const failed = (error) => {
      if (error.kind === 'cancelled') all.delete(name)
      else one.trouble = error
      return error.kind !== 'cancelled'
    }
    one.work = read().then((value) => ((one.value = value), true), failed).then((isNew) => isNew && mine === this.round && this.turned())
    return one
  }

  // old is a change of the archive, with its files.
  old(folder) {
    const one = this.past.find((other) => other.folder === folder)
    return one && this.kept(this.olds, folder, `${one.written}`, async () => {
      const files = this.whole ? one.files : await this.folder.old(folder)
      await this.folder.read(files.values())
      const { texts, unread } = this.folder.textsOf(files)
      return { ...changeOf(one.name, texts, wayFor([...texts.keys()], this.ways)), folder, at: one.at, unread, texts }
    })
  }

  // history are the changes of the archive that touched a spec, the newest first: [{folder, name, at, deltas}].
  history(id) {
    return this.kept(this.histories, id, this.past.map(({ folder }) => folder).join('\n'), async () => {
      if (!this.whole) await each(this.past, async (one) => (one.files = await this.folder.old(one.folder)))
      const all = this.past.filter(({ files }) => files.has(`specs/${id}/spec.md`))
      await this.folder.read(all.map(({ files }) => files.get(`specs/${id}/spec.md`)))
      return all.map(({ folder, name, at, files }) => ({ folder, name, at, deltas: deltaOf(this.folder.text(files.get(`specs/${id}/spec.md`)) ?? '').deltas }))
    })
  }

  // work is how far the work on a change is (work.js). One that landed, or that nobody gave to a run, is looked for in the
  // files here.
  work(change, { run = null } = {}) {
    const into = run?.landed
    const here = !run || change.folder || (!change.gone && !!into && !into.remote && (!into.branch || into.branch === this.tree?.branch))
    const tips = run && !here ? [...this.branches].filter(([name]) => name.startsWith(`forge/${run.run_id}`)).map(([, commit]) => commit).join(' ') : `here ${this.turn}`
    return this.kept(this.works, `${change.folder ?? change.name} ${run?.key ?? ''}`, `${run?.key} ${tips} ${change.stamp}`, () => workOn(this.git, change, { run, here, branches: this.branches, way: change.way }))
  }

  // tested says which test here carries the name of which scenario of a spec: {value: Map(name -> [{path, line}])}.
  tested(spec) {
    const names = [...new Set(spec.requirements.flatMap(({ scenarios }) => scenarios.map(({ name }) => name)))]
    return this.kept(this.works, `spec ${spec.id}`, `${spec.stamp} ${this.turn}`, () => this.git.testsAt(null, names))
  }

  // there says which of some files of the code are in the commit that is checked out: a Set, or null while that is read.
  there(paths) {
    const { commit = null } = this.tree ?? {}
    return this.kept(this.works, `there ${paths.join('\n')}`, commit ?? '', () => this.git.thereAre(commit, paths)).value
  }
}
