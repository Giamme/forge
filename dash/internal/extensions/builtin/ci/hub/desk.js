// desk.js: what the page has before it: the project's repository, its branches, workflows and runs, and the one that is
// open. The view draws from it and asks it for more while it draws; it reads and changes GitHub through gh.js, and says
// when to draw again.
import { Gh, nowhere, troubleIn } from './gh.js'
import { causesOf, keep, keptOf } from './kept.js'
import { branchesOf, branchOf, newestFirst, passed } from './past.js'
import { readArtifacts, readAttempt, readBetween, readCaches, readFirst, readFlaky, readFlow, readFlows, readHeads, readJobs, readLocal, readLog, readNotes, readRepo, readRun, readRuns, readStep, readUnbegun, readWaits } from './read.js'
import { neverBegan } from './shapes.js'
import { runsHere } from './ties.js'
import { reasonOf } from './why.js'

const RARE = 5 * 60_000 // ms that the repository, its branches and its workflows are taken as they were read
const MARGIN = 60_000 // ms that this computer's clock and GitHub's may differ
const ROOM = 200 // things that stay read
const REMEMBERED = 60 // runs and branches that show at once the next time
const SOON = { soon: true }
const AGAIN = 8 // runs that passed only when tried again, whose first try is looked at
const LATE = new Error('a newer look began')
// soft lets a part be missing that the rest can do without, but not what stands in the way of everything.
const soft = (error) => {
  const trouble = troubleIn(error)
  if (trouble.whole) throw trouble
  return null
}

export class Desk {
  constructor(forge, { readOnly = false, draw = () => {}, remember = true } = {}) {
    Object.assign(this, { forge, readOnly, draw, remember, turn: 0, round: 0 })
    this.clear(null)
  }

  clear(project) {
    this.turn++ // what is still being read is about another project
    Object.assign(this, { project, gh: new Gh(this.forge), repo: null, me: null, trouble: null, busy: false, at: 0, total: 0, page: 1 })
    Object.assign(this, { heads: null, headsAt: 0, local: null, flows: null, own: [], causes: {}, followed: {} })
    Object.assign(this, { section: 'branches', shown: null, trail: [], tab: 'sum' })
    this.pool = new Map() // id -> run, as it was read last
    this.known = new Map() // key -> what was read of one thing: {value, busy, trouble}
    this.made = {} // lists made of the pool, until it changes
  }

  // on runs work for the project of this moment: when another one is picked meanwhile, what it brings is dropped.
  async on(work) {
    const { turn } = this
    try {
      const answer = await work()
      if (turn === this.turn) return answer
    } catch (error) {
      if (turn === this.turn) throw error
    }
    return new Promise(() => {})
  }

  // ---- runs, which many questions answer with

  // learn takes in runs that were read. What was read of one that went on since is read again when it shows.
  learn(runs) {
    for (const run of runs) {
      const before = this.pool.get(run.id)
      this.pool.set(run.id, run)
      if (before && (before.state !== run.state || before.attempt !== run.attempt)) this.stale(`run ${run.id} `)
    }
    this.made = {}
    return runs
  }

  // weed lets go of runs that somebody deleted: those that would be in the newest list by now and are not.
  weed(newest, total) {
    const there = new Set(newest.map(({ id }) => id))
    const oldest = newest.length < total ? Math.min(...newest.map(({ made }) => made)) : -Infinity
    for (const { id, made } of this.pool.values()) if (!there.has(id) && made > oldest && made < Date.now() - MARGIN) this.pool.delete(id)
    this.made = {}
  }

  get runs() {
    return (this.made.runs ??= newestFirst(this.pool.values()))
  }
  get branches() {
    return (this.made.branches ??= branchesOf(this.runs, this.heads, { main: this.repo?.base, here: this.local?.here }))
  }
  branch = (name) => this.branches.find((one) => one.name === name) ?? null
  flow = (id) => this.flows?.find((one) => one.id === id) ?? null
  run = (id) => this.pool.get(String(id)) ?? null
  ofFlow = (id) => this.runs.filter(({ flow }) => flow === id)
  put(part) {
    Object.assign(this, part)
    this.made = {}
  }

  // ---- what is read as it is needed

  // ask reads something once: {value, busy, trouble}. The value stays until a newer answer is there, and the answer of
  // an earlier reading does not cover that of a later one.
  ask(key, work, { again = false } = {}) {
    let entry = this.known.get(key)
    if (!entry) {
      entry = { value: null, busy: false, trouble: null, old: true, round: 0 }
      this.known.set(key, entry)
      if (this.known.size > ROOM) this.known.delete([...this.known].find(([, { busy }]) => !busy)?.[0])
    }
    if (!this.repo || (!again && !entry.old)) return entry
    const round = ++entry.round
    Object.assign(entry, { old: false, busy: true })
    entry.work = this.on(work).then(
      (value) => entry.round === round && Object.assign(entry, { value, trouble: null }),
      (error) => entry.round === round && Object.assign(entry, { trouble: troubleIn(error) }),
    ).then(() => {
      if (entry.round !== round) return entry.work
      entry.busy = false
      this.draw()
      return entry
    })
    return entry
  }

  stale(beginning) {
    for (const [key, entry] of this.known) if (key.startsWith(beginning)) entry.old = true
  }

  // tryAgain has something that could not be read asked for once more.
  tryAgain(entry) {
    Object.assign(entry, { old: true, trouble: null })
    this.draw()
  }

  one = (id) => this.ask(`run ${id} self`, async () => this.learn([await readRun(this.gh, this.repo, String(id), SOON)])[0])
  // attempt is an earlier attempt of a run, or the run itself.
  attempt = (run, n) => (!n || n === run.attempt ? { value: run, busy: false, trouble: null } : this.ask(`attempt ${run.id} ${n}`, () => readAttempt(this.gh, this.repo, run.id, n, SOON)))
  jobs = (run, how) => this.ask(`run ${run.id} jobs ${run.attempt}`, () => readJobs(this.gh, this.repo, run, SOON), how)
  waits = (run) => this.ask(`run ${run.id} waits`, () => readWaits(this.gh, this.repo, run.id, SOON))
  artifacts = (run) => this.ask(`run ${run.id} artifacts`, () => readArtifacts(this.gh, this.repo, run.id))
  notes = (job) => this.ask(`notes ${job.id}`, () => readNotes(this.gh, this.repo, job.id))
  unbegun = (job) => this.ask(`unbegun ${job.id}`, () => readUnbegun(this.gh, this.repo, job, SOON))
  log = (job) => this.ask(`log ${job.id}`, () => readLog(this.gh, this.repo, job, SOON))
  step = (job, step) => this.ask(`step ${job.id} ${step.number}`, () => readStep(this.gh, this.repo, job, step, SOON))
  file = (path, ref) => this.ask(`file ${path} ${ref}`, () => readFlow(this.gh, this.repo, path, ref))
  between = (base, head) => this.ask(`between ${base} ${head}`, () => readBetween(this.gh, this.repo, base, head))
  caches = () => this.ask('caches', () => readCaches(this.gh, this.repo))
  first = (run, job) => this.ask(`first ${job.id}`, () => readFirst(this.gh, this.repo, run, job.name, SOON))
  // flaky are the jobs of a workflow that failed and then passed with the same code: [{name, runs}].
  flaky = (id) => {
    const again = this.ofFlow(id).filter((run) => passed(run) && run.attempt > 1).slice(0, AGAIN)
    return this.ask(`flaky ${id} ${again[0]?.id ?? ''}`, () => readFlaky(this.gh, this.repo, again))
  }

  // past reads the runs of a workflow or a branch, further back than the newest of all go: {total, page}.
  past(what, id, { more = false } = {}) {
    const key = `past ${what} ${id}`
    const before = this.known.get(key)?.value
    const page = more ? (before?.page ?? 0) + 1 : 1
    return this.ask(key, async () => {
      const { runs, total } = await readRuns(this.gh, this.repo, { [what]: id, page, ...SOON })
      this.learn(runs)
      return { total, page: Math.max(page, before?.page ?? 0), n: runs.length }
    }, { again: more })
  }

  // why is why a job failed: {value: {title, …, step, command}, log, busy, trouble}.
  why(job, entry = neverBegan(job) ? this.unbegun(job) : this.log(job)) {
    if (neverBegan(job)) return { value: entry.value, log: null, busy: entry.busy, trouble: entry.trouble, entry }
    if (entry.value) entry.why ??= reasonOf(job, entry.value)
    return { value: entry.value && entry.why, log: entry.value, busy: entry.busy, trouble: entry.trouble, entry }
  }

  // ---- the repository and its runs

  // begin takes up a project. ready is called once what was kept of it is there, before GitHub is asked.
  async begin(project, ready = () => {}) {
    this.clear(project ?? null)
    this.trouble = nowhere(project)
    this.draw()
    if (this.trouble) return
    await this.on(() => Promise.all([this.recall(), this.heard('causes'), this.heard('followed'), this.followRuns()]))
    ready()
    this.draw()
    await this.look()
  }

  // recall shows what the page had last time, while GitHub is asked.
  async recall() {
    if (!this.remember) return
    const last = await this.on(() => keptOf(this.forge.store, 'last'))
    if (!last?.repo) return
    this.learn(last.runs ?? [])
    this.put({ repo: last.repo, me: last.me, heads: last.heads ?? null, flows: last.flows ?? null, at: last.at })
  }

  // heard takes in what another page of the extension has kept: what was found out about jobs, the runs somebody follows.
  async heard(key) {
    this[key] = key === 'causes' ? await this.on(() => causesOf(this.forge.store)) : ((await this.on(() => keptOf(this.forge.store, key))) ?? {})
    this.draw()
  }

  keep() {
    if (!this.remember) return
    const { repo, me, flows, at } = this
    keep(this.forge.store, 'last', { repo, me, flows, at, runs: this.runs.slice(0, REMEMBERED), heads: this.heads?.slice(0, REMEMBERED) ?? null })
  }

  // look reads what is new: the runs each time, the rest now and then. What an earlier look had stays until then. When
  // another look begins meanwhile, only that one's answers count, and this one ends when it does.
  look() {
    if (nowhere(this.project)) return undefined
    const round = ++this.round
    this.busy = true
    this.draw()
    const on = async (ask) => {
      const [answer, wrong] = await this.on(ask).then((got) => [got, null], (error) => [null, error])
      if (round !== this.round) throw LATE
      if (wrong) throw wrong
      return answer
    }
    this.looking = this.readAll(on).then(() => null, (error) => error).then((error) => {
      if (round !== this.round) return this.looking
      Object.assign(this, error ? { trouble: troubleIn(error) } : { trouble: null, at: Date.now() }, { busy: false })
      if (!error) this.keep()
      return this.draw()
    })
    return this.looking
  }

  async readAll(on) {
    const before = this.repo
    const early = before && this.readRuns(before, on).catch((error) => error)
    const repo = await on(() => readRepo(this.gh, { age: RARE }))
    const other = !before || before.slug !== repo.slug || before.host !== repo.host
    if (before && other) {
      this.pool.clear()
      this.known.clear()
      this.put({ heads: null, flows: null })
    }
    this.put({ repo })
    const failed = other ? await this.readRuns(repo, on) : await early
    if (failed instanceof Error) throw failed
    await this.followRuns()
  }

  async readRuns(repo, on) {
    const part = async (ask, then) => {
      then(await on(ask))
      this.draw()
    }
    const heads = () => {
      const headsAt = Date.now()
      return part(() => readHeads(this.gh, repo, SOON).catch(soft), (read) => read && this.put({ me: read.me, heads: read.heads, headsAt }))
    }
    await Promise.all([
      part(() => readRuns(this.gh, repo, SOON), ({ runs, total }) => {
        this.learn(runs)
        this.weed(runs, total)
        this.total = total
      }),
      Date.now() - this.headsAt < RARE || heads(),
      part(() => readFlows(this.gh, repo, { age: RARE }).catch(soft), (flows) => flows && this.put({ flows })),
      part(() => readLocal(this.gh, { age: 30_000 }).catch(() => null), (local) => this.put({ local })), // a help, not a need
    ])
    // A run on a branch that is newer than the list of them: without it, the branch would count as gone.
    const names = new Set(this.heads?.map(({ name }) => name))
    if (this.runs.some(({ fork, made, branch }) => !fork && made > this.headsAt - MARGIN && !names.has(branch))) await heads()
  }

  // more reads the runs before the oldest that were read.
  more = () =>
    this.ask('older', async () => {
      const { runs, total } = await readRuns(this.gh, this.repo, { page: this.page + 1, ...SOON })
      this.learn(runs)
      Object.assign(this, { page: this.page + 1, total })
      return { n: runs.length }
    }, { again: true })
  get deeper() {
    return this.total > this.page * 100
  }

  // lose forgets a run that was deleted.
  lose(run) {
    this.pool.delete(run.id)
    this.made = {}
    if (this.isShown({ kind: 'run', id: run.id })) this.back()
    else this.draw()
  }

  // followRuns reads forge's own runs of the project.
  async followRuns() {
    this.own = await this.on(() => this.forge.runs.list().then(({ runs }) => runsHere(runs, this.project?.root), () => []))
    this.draw()
  }

  // watch reads again how far the open run is, while it is going on.
  watch() {
    const run = this.shown?.kind === 'run' && this.run(this.shown.id)
    if (!run?.state.live || this.known.get(`run ${run.id} self`)?.busy) return
    this.ask(`run ${run.id} self`, async () => this.learn([await readRun(this.gh, this.repo, run.id, SOON)])[0], { again: true })
    if (!this.shown.attempt || this.shown.attempt === run.attempt) this.jobs(run, { again: true })
  }

  // refresh reads all that shows again. For a project whose folder is gone it has the app look for that again.
  async refresh() {
    if (nowhere(this.project)) return void (await this.forge.project.get())
    this.gh.forget()
    this.headsAt = 0
    for (const key of ['run ', 'past ', 'caches']) this.stale(key)
    for (const [key, { trouble }] of this.known) if (trouble) this.known.delete(key)
    await this.look()
  }

  // ---- what is open

  // open shows a branch ({kind: 'branch', name}), a run ({kind: 'run', id, attempt}) or a workflow ({kind: 'flow', id});
  // null is the overview. For a run, job and line say where in its log.
  open(one, { tab = 'sum', back = true, list = true } = {}) {
    if (back && this.shown && !this.isShown(one)) this.trail = [...this.trail, { ...this.shown, tab: this.tab }].slice(-20)
    this.shown = one
    this.tab = tab
    if (list && one) this.section = one.kind === 'flow' ? 'flows' : one.kind === 'branch' ? 'branches' : this.section
    this.draw()
  }

  isShown(one) {
    const { shown } = this
    return !!one && !!shown && one.kind === shown.kind && one.id === shown.id && one.name === shown.name
  }

  back() {
    const last = this.trail.pop()
    this.open(last ?? null, { tab: last?.tab, back: false })
  }

  // shownRun is the attempt of the run that is open: {run, entry}. run is null until it was read.
  shownRun() {
    const { id, attempt } = this.shown
    const newest = this.run(id)
    if (!newest) return { run: null, newest: null, entry: this.one(id) }
    const entry = this.attempt(newest, attempt)
    return { run: entry.value, newest, entry }
  }

  // ---- changing

  // act runs an action that changes something, which the app shows and asks about. say is what is told when it is done.
  // The answer is what gh wrote, or null when it did not happen.
  async act(action, fields, { say } = {}) {
    this.acting = action
    try {
      const wrote = await this.gh.change(action, fields)
      if (wrote === null) return null
      if (say) this.forge.ui.toast({ title: say, lamp: 'green' }).catch(() => {})
      this.anew()
      return wrote
    } catch (error) {
      this.fail(error)
      return null
    } finally {
      this.acting = null
    }
  }

  // anew reads all again after something was changed. GitHub takes a moment until its own answers show it.
  anew() {
    const { turn } = this
    for (const ms of [0, 2500, 7000]) setTimeout(() => turn === this.turn && this.refresh(), ms)
  }

  fail(error, title = 'It did not work') {
    const trouble = troubleIn(error)
    this.forge.ui.toast({ title: trouble.whole ? trouble.message : title, description: trouble.whole ? trouble.help : trouble.detail, lamp: 'red' }).catch(() => {})
  }

  // follow has the bell say when a run has ended, or no longer.
  async follow(run) {
    const { [run.id]: had, ...rest } = this.followed
    this.followed = had ? rest : { ...rest, [run.id]: { name: run.name, n: run.n, branch: branchOf(run), at: Date.now() } }
    this.draw()
    await keep(this.forge.store, 'followed', this.followed)
  }
}
