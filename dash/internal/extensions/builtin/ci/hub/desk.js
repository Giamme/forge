// desk.js: what the page has before it: the project's repository, its branches, workflows and runs, and the one that is
// open. The view draws from it and asks it for more while it draws; it reads and changes GitHub through gh.js, and says
// when to draw again.
import { Gh, nowhere, troubleIn } from './gh.js'
import { Heads, isName } from './heads.js'
import { causesOf, keep, keptOf, update } from './kept.js'
import { branchesOf, branchOf, newestFirst, passed, sinceOf } from './past.js'
import { findHeads, readArtifacts, readAttempt, readBefore, readBetween, readCaches, readEnvironments, readFirst, readFlaky, readFlow, readFlows, readHeads, readJobs, readLocal, readLog, readNamed, readOn, readRepo, readRun, readRunNotes, readRuns, readStep, readUnbegun, readWaits } from './read.js'
import { KINDS, neverBegan } from './shapes.js'
import { runsHere } from './ties.js'
import { reasonOf } from './why.js'
import { clip } from './words.js'

const RARE = 5 * 60_000 // ms that the repository, its branches and its workflows are taken as they were read
const OFTEN = 60_000 // ms that what waits or runs since long is
const MARGIN = 60_000 // ms that this computer's clock and GitHub's may differ
const ROOM = 200 // things that stay read
const [LOGS, SHOWN] = [60_000_000, 30_000] // letters of all logs that stay read, but for those that were drawn that many ms ago
const REMEMBERED = 60 // runs and branches that show at once the next time
const NAMED = 48 // branches that are looked up by their names in one go
const LEFT = 10 // runs that went on and that no list names any more, read one by one
const PAGE = 100 // runs that one answer brings
const SOON = { soon: true }
const LASTING = ['waiting', 'action_required', 'in_progress', 'queued'] // runs that may go on for longer than the newest go back
const AGAIN = 8 // runs that passed only when tried again, whose first try is looked at
const COMMIT = /^[0-9a-f]{40}$/
const LATE = new Error('a newer look began')
// soft lets a part be missing that the rest can do without, but not what stands in the way of everything.
const soft = (error) => {
  const trouble = troubleIn(error)
  if (trouble.whole) throw trouble
  return null
}

const unread = (error) => {
  soft(error)
  return troubleIn(error)
}

// isSame says that two of the things a person opens are one. Null is the overview.
const isSame = (one, other) => (one && other ? one.kind === other.kind && one.id === other.id && one.name === other.name : !one && !other)

export class Desk {
  constructor(forge, { readOnly = false, draw = () => {}, remember = true } = {}) {
    Object.assign(this, { forge, readOnly, draw, remember, turn: 0, round: 0 })
    this.clear(null)
  }

  clear(project) {
    this.turn++ // what is still being read is about another project
    Object.assign(this, { project, gh: new Gh(this.forge), repo: null, me: null, trouble: null, busy: false, at: 0, tried: 0, lasting: 0 })
    Object.assign(this, { heads: null, local: null, flows: null, noFlows: null, own: [], causes: {}, followed: {} })
    Object.assign(this, { section: 'branches', shown: null, trail: [], tab: 'sum' })
    this.pool = new Map() // id -> run, as it was read last
    this.far = new Map() // what runs were asked for -> how far back they are known: goes
    this.known = new Map() // key -> what was read of one thing: {value, busy, trouble}
    this.made = {} // lists made of the pool, until it changes
  }

  // may says whether the person can run, cancel, start and delete something here.
  get may() {
    return !this.readOnly && !!this.repo?.writes
  }
  // bound is why not, where the repository is the reason: {word, says}.
  get bound() {
    if (!this.repo || this.repo.writes) return null
    return this.repo.archived ? { word: 'Archived', says: 'The repository is archived: its workflows do not run any more.' } : { word: 'Read only', says: 'You may read this repository and not write to it, so its runs are only to look at.' }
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

  // goes notes how far back runs are known without a gap: all of them, those of a branch, of a workflow or of a kind. A
  // first page that does not reach what was known before begins anew.
  goes(what, runs, { total, page = 1 }) {
    const had = this.far.get(what)
    const end = page * PAGE >= total || !runs.length ? -Infinity : Math.min(...runs.map(({ made }) => made))
    const meets = page > 1 || (!!had && end <= had.newest)
    const newest = page > 1 ? (had?.newest ?? 0) : Math.max(0, ...runs.map(({ made }) => made))
    const now = { total, newest, from: meets ? Math.min(had?.from ?? Infinity, end) : end, page: page > 1 ? page : meets ? had.page : 1 }
    this.far.set(what, now)
    return now
  }
  // since is the time from which on runs are known, by any of the questions that would name them.
  since = (...what) => Math.min(...what.map((one) => this.far.get(one)?.from ?? Infinity))

  get runs() {
    return (this.made.runs ??= newestFirst(this.pool.values()))
  }
  // How a branch or a workflow stands is said by runs that are known without a gap. One that was opened by its number
  // may have many after it that were not read.
  get branches() {
    return (this.made.branches ??= branchesOf(this.runs.filter(({ made, branch }) => made >= this.since('all', `branch ${branch}`)), this.heads, { main: this.repo?.base, here: this.local?.here }))
  }
  branch = (name) => (this.made.byName ??= new Map(this.branches.map((one) => [one.name, one]))).get(name) ?? null
  flow = (id) => this.flows?.find((one) => one.id === id) ?? null
  run = (id) => this.pool.get(String(id)) ?? null
  ofFlow = (id) => (this.made.byFlow ??= Map.groupBy(this.runs.filter(({ made, flow }) => made >= this.since('all', `flow ${flow}`)), ({ flow }) => flow)).get(id) ?? []
  get deeper() {
    return this.since('all') > -Infinity
  }
  // unsure says that the main branch's own runs are still being read: among the newest of all there may be few of them.
  get unsure() {
    return this.busy && this.deeper && !this.far.has(`branch ${this.repo.base}`)
  }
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
      if (this.known.size > ROOM) this.known.delete([...this.known].filter(([, { busy }]) => !busy).sort(([, a], [, b]) => a.used - b.used)[0]?.[0])
    }
    entry.used = Date.now()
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

  // steady is ask for what GitHub may have otherwise by now. While that says the same (sign), it stays the same value:
  // a list that is open closes when it gets new options.
  steady = (key, work, sign) => this.ask(`now ${key}`, async () => {
    const [value, had] = [await work(), this.known.get(`now ${key}`)?.value]
    return had && sign(had) === sign(value) ? had : value
  })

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
  // notes are what the jobs of an attempt noted. jobs are all of them.
  notes = (run, jobs) => this.ask(`run ${run.id} notes ${run.attempt}`, () => readRunNotes(this.gh, this.repo, run, jobs, { newest: run.attempt === this.run(run.id)?.attempt }))
  unbegun = (job) => this.ask(`unbegun ${job.id}`, () => readUnbegun(this.gh, this.repo, job, SOON))
  log = (job) => this.ask(`log ${job.id}`, async () => this.room(await readLog(this.gh, this.repo, job, SOON)))
  // onward reads more of a log that was too long to be read whole.
  onward = (job) => {
    const { value } = this.log(job)
    return this.ask(`log ${job.id}`, async () => this.room(await readOn(this.gh, this.repo, job, value, SOON)), { again: true })
  }
  // room lets go of logs that were not drawn of late, once they take much of the memory.
  room(log) {
    const old = [...this.known].filter(([key, { value, used }]) => key.startsWith('log ') && value && used < Date.now() - SHOWN).sort(([, a], [, b]) => a.used - b.used)
    let all = log.size + [...this.known].reduce((sum, [key, { value }]) => sum + (key.startsWith('log ') ? (value?.size ?? 0) : 0), 0)
    for (const [key, { value }] of old) {
      if (all <= LOGS) break
      this.known.delete(key)
      all -= value.size
    }
    return log
  }
  step = (job, step) => this.ask(`step ${job.id} ${step.number}`, () => readStep(this.gh, this.repo, job, step, SOON))
  // file is a workflow's file, at a commit or on a branch, where it may change.
  file = (path, ref) => (COMMIT.test(ref) ? this.ask(`file ${path} ${ref}`, () => readFlow(this.gh, this.repo, path, ref)) : this.steady(`file ${path} ${ref}`, () => readFlow(this.gh, this.repo, path, ref), ({ text }) => text))
  between = (base, head) => this.ask(`between ${base} ${head}`, () => readBetween(this.gh, this.repo, base, head))
  caches = () => this.ask('caches', () => readCaches(this.gh, this.repo))
  environments = () => this.steady('environments', () => readEnvironments(this.gh, this.repo, SOON), JSON.stringify)
  first = (run, job) => this.ask(`first ${job.id}`, () => readFirst(this.gh, this.repo, run, job.name, SOON))
  // flaky are the jobs of a workflow that failed and then passed with the same code: [{name, runs}].
  flaky = (id) => {
    const again = this.ofFlow(id).filter((run) => passed(run) && run.attempt > 1).slice(0, AGAIN)
    return this.ask(`flaky ${id} ${again[0]?.id ?? ''}`, () => readFlaky(this.gh, this.repo, again))
  }

  // story is how a run stands among those of its workflow, as sinceOf says it. Where what is known does not reach back to
  // the last that passed, what came before it on its branch is read (entry, or null), however long ago that was.
  story(run) {
    const runs = this.ofFlow(run.flow)
    const near = sinceOf(run, runs, this.repo.base)
    if (this.since('all', `flow ${run.flow}`) === -Infinity) near.whole = true
    if (near.whole || !run.branch) return { ...near, entry: null }
    const entry = this.ask(`run ${run.id} before`, async () => {
      const read = await readBefore(this.gh, this.repo, run, SOON)
      this.learn(read.runs)
      return read
    })
    return { ...sinceOf(run, runs, this.repo.base, entry.value), entry }
  }

  // past reads runs further back than the newest of all go: those of a branch, of a workflow, or (what is 'all') of any.
  // Its value is as goes answers it.
  past(what, id, { more = false } = {}) {
    const key = id ? `${what} ${id}` : what
    return this.ask(`past ${key}`, async () => {
      const page = more ? (this.far.get(key)?.page ?? 0) + 1 : 1
      const { runs, total } = await readRuns(this.gh, this.repo, { ...(id && { [what]: id }), page, ...SOON })
      this.learn(runs)
      return this.goes(key, runs, { total, page })
    }, { again: more })
  }

  // narrowed are the runs of a kind (one of KINDS, or null for any), of the person alone or of all, as GitHub picks them
  // out: {entry, from, total}, from as since says it. Where all runs were read there is nothing to ask.
  narrowed(kind, mine, { more = false } = {}) {
    if (!this.deeper || (mine && !this.me)) return { entry: null, from: this.since('all'), total: this.far.get('all')?.total ?? 0 }
    const parts = (KINDS[kind] ?? [null]).map((status) => ({ key: `kind ${status} ${mine}`, only: { ...(mine && { actor: this.me }), ...(status && { status }) } }))
    const entry = this.ask(`past kind ${kind} ${mine}`, async () => {
      await Promise.all(parts.filter(({ key }) => !more || this.since(key) > -Infinity).map(async ({ key, only }) => {
        const page = more ? (this.far.get(key)?.page ?? 0) + 1 : 1
        const { runs, total } = await readRuns(this.gh, this.repo, { kind: only, page, ...SOON })
        this.learn(runs)
        this.goes(key, runs, { total, page })
      }))
      return true
    }, { again: more })
    return { entry, from: Math.min(this.since('all'), Math.max(...parts.map(({ key }) => this.since(key)))), total: parts.reduce((sum, { key }) => sum + (this.far.get(key)?.total ?? 0), 0) }
  }

  // seek looks on GitHub for branches with some words in their names, where the list lacks some: null where it does not.
  seek(words) {
    const wanted = words.trim()
    if (!wanted || !this.heads || this.heads.whole) return null
    return this.ask(`seek ${wanted}`, async () => {
      this.put({ heads: this.heads.learn(await findHeads(this.gh, this.repo, wanted, SOON)) })
      return true
    })
  }

  // why is why a job failed: {value: {title, …, step, command}, log, busy, trouble}.
  why(job, entry = neverBegan(job) ? this.unbegun(job) : this.log(job)) {
    const { value, busy, trouble } = entry
    if (neverBegan(job)) return { value, log: null, busy, trouble, entry }
    if (value && entry.reason?.log !== value) entry.reason = { log: value, why: reasonOf(job, value) }
    return { value: value && entry.reason.why, log: value, busy, trouble: value ? null : trouble, entry }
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
    const { repo, me, runs = [], heads, flows = null, at, total = 0 } = last
    this.learn(runs)
    if (runs.length) this.far.set('all', { total, newest: runs[0].made, from: runs.length < total ? runs.at(-1).made : -Infinity, page: 1 })
    this.put({ repo, me, heads: heads ? new Heads({ list: heads }) : null, flows, at })
  }

  // heard takes in what another page of the extension has kept: what was found out about jobs, the runs somebody follows.
  async heard(key) {
    this[key] = key === 'causes' ? await this.on(() => causesOf(this.forge.store)) : ((await this.on(() => keptOf(this.forge.store, key))) ?? {})
    this.draw()
  }

  keep() {
    if (!this.remember) return
    const { repo, me, flows, at, heads } = this
    const from = this.since('all')
    const runs = this.runs.filter(({ made }) => made >= from).slice(0, REMEMBERED)
    const names = new Set([repo.base, this.local?.here, ...runs.map(({ branch }) => branch), ...(heads?.by.keys() ?? [])])
    keep(this.forge.store, 'last', { repo, me, flows, at, runs, total: this.far.get('all')?.total ?? runs.length, heads: heads && [...names].map(heads.get).filter(Boolean).slice(0, REMEMBERED) })
  }

  // look reads what is new: the runs each time, the rest now and then. What an earlier look had stays until then. When
  // another look begins meanwhile, only that one's answers count, and this one ends when it does.
  look() {
    if (nowhere(this.project)) return undefined
    const round = ++this.round
    this.busy = true
    this.tried = Date.now()
    this.draw()
    const on = async (ask) => {
      const [answer, wrong] = await this.on(ask).then((got) => [got, null], (error) => [null, error])
      if (round !== this.round) throw LATE
      if (wrong) throw wrong
      return answer
    }
    this.looking = this.readAll(on).then(() => null, (error) => error).then((error) => {
      if (round !== this.round) return this.looking
      if (!error && this.trouble) this.afresh()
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
      for (const all of [this.pool, this.known, this.far]) all.clear()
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
    const main = () => part(() => readRuns(this.gh, repo, { branch: repo.base, ...SOON }).catch(soft), (read) => read && this.goes(`branch ${repo.base}`, this.learn(read.runs), read))
    const many = () => (this.far.get('all')?.total ?? 0) > PAGE
    const known = many()
    let newest = []
    await Promise.all([
      part(() => readRuns(this.gh, repo, SOON), ({ runs, total }) => {
        newest = runs
        this.learn(runs)
        this.weed(runs, total)
        this.goes('all', runs, { total })
      }).then(() => !known && many() && main()),
      known && main(),
      Date.now() - (this.heads?.at ?? 0) < RARE || part(() => readHeads(this.gh, repo, { names: this.heads ? this.names(repo).slice(0, NAMED) : [], ...SOON }).catch(soft), (read) => {
        if (!read) return
        for (const beginning of ['seek ', 'now ']) this.stale(beginning)
        this.put(read)
      }),
      part(() => readFlows(this.gh, repo, { age: RARE }).then((flows) => ({ flows, noFlows: null }), (error) => ({ noFlows: unread(error) })), (read) => this.put(read)), // noFlows is why they could not be read
      part(() => readLocal(this.gh, { age: 30_000 }).catch(() => null), (local) => this.put({ local })), // a help, not a need
    ])
    await Promise.all([this.lookUp(repo, on), this.far.get('all').total > newest.length && Date.now() - this.lasting > OFTEN && this.readLasting(repo, on, newest)])
  }

  // names are the branches that should be known: the one that is open, the main one, those that runs name, and the
  // person's own.
  names(repo) {
    const { local, shown } = this
    const own = (local?.branches ?? []).filter(({ upstream }) => upstream).map(({ name }) => name)
    return [shown?.kind === 'branch' ? shown.name : null, repo.base, local?.here, ...this.runs.filter(({ fork }) => !fork).map(({ branch }) => branch), ...own].filter(isName)
  }

  // lookUp asks for the branches that the list lacks: one may lie past the first hundred, or be newer than the list.
  // Without it such a branch would count as gone.
  async lookUp(repo, on) {
    const { heads } = this
    if (!heads) return
    const young = new Set(this.runs.filter(({ made }) => made > heads.at - MARGIN).map(({ branch }) => branch))
    const names = heads.unasked(this.names(repo), (name) => young.has(name)).slice(0, NAMED)
    if (!names.length) return
    const found = await on(() => readNamed(this.gh, repo, names, SOON).catch(soft))
    this.put({ heads: heads.learn(found ?? [], names, !!found) })
    this.draw()
  }

  // readLasting reads what waits or runs for longer than the newest runs go back. What went on when it was read last
  // and is in no answer any more has ended since, or is gone.
  async readLasting(repo, on, newest) {
    const read = await on(() => Promise.all(LASTING.map((status) => readRuns(this.gh, repo, { kind: { status } }).catch(soft))))
    if (read.includes(null)) return
    this.lasting = Date.now()
    const there = new Map([...read.flatMap(({ runs }) => runs), ...newest].map((run) => [run.id, run]))
    this.learn([...there.values()])
    const left = this.runs.filter(({ id, state, held }) => (state.live || held) && !there.has(id)).slice(0, LEFT)
    const now = await on(() => Promise.all(left.map(({ id }) => readRun(this.gh, repo, id).catch((error) => (troubleIn(error).kind === 'gone' ? { id, gone: true } : soft(error))))))
    for (const { id } of now.filter((run) => run?.gone)) this.pool.delete(id)
    this.learn(now.filter((run) => run && !run.gone))
    this.draw()
  }

  // lose forgets a run that was deleted, on the way back too.
  lose(run) {
    const gone = { kind: 'run', id: run.id }
    this.pool.delete(run.id)
    this.made = {}
    this.trail = this.trail.filter((one) => !isSame(one, gone)).filter((one, i, all) => !i || !isSame(one, all[i - 1]))
    if (this.isShown(gone)) this.back()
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
    if (this.heads) this.heads.at = 0
    this.lasting = 0
    for (const beginning of ['run ', 'past ', 'caches', 'now ']) this.stale(beginning)
    this.afresh()
    await this.look()
  }

  // afresh has what could not be read asked for again.
  afresh() {
    for (const [key, { trouble }] of this.known) if (trouble) this.known.delete(key)
  }

  // ---- what is open

  // open shows a branch ({kind: 'branch', name}), a run ({kind: 'run', id, attempt}) or a workflow ({kind: 'flow', id});
  // null is the overview. For a run, job and line say where in its log.
  open(one, { tab = 'sum', back = true, list = true } = {}) {
    if (back && !this.isShown(one)) this.trail = [...this.trail, this.shown && { ...this.shown, tab: this.tab }].slice(-20)
    this.shown = one
    this.tab = tab
    if (list && one) this.section = one.kind === 'flow' ? 'flows' : one.kind === 'branch' ? 'branches' : this.section
    this.draw()
  }

  isShown = (one) => isSame(one, this.shown)

  back() {
    const last = this.trail.pop() ?? null
    if (last && this.isShown(last) && this.trail.length) return this.back()
    return this.open(last, { tab: last?.tab, back: false })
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
      if (say) this.tell(say, { lamp: 'green' })
      this.anew()
      return wrote
    } catch (error) {
      this.fail(error)
      this.anew() // what GitHub refused is mostly not as the page shows it any more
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

  // fail tells what went wrong. The calls of a page that somebody leaves end with it, as when a run is started from it:
  // nothing went wrong there.
  fail(error, title = 'It did not work') {
    if (error?.kind === 'cancelled') return
    const { title: what, description } = troubleIn(error).told(title)
    this.tell(what, { description, lamp: 'red' })
  }

  // tell puts a notice before the person. The app refuses one that is longer than it takes, and nobody would see it.
  tell(title, { description, lamp } = {}) {
    this.forge.ui.toast({ title: clip(title, 200), ...(description && { description: clip(description, 400) }), ...(lamp && { lamp }) }).catch(() => {})
  }

  // follow has the bell say when a run has ended, or no longer. It answers whether the bell will. Another page, or the
  // bell itself, may have changed meanwhile what is followed.
  async follow(run) {
    const { turn } = this
    const wanted = !this.followed[run.id]
    const one = { name: run.name, n: run.n, branch: branchOf(run), at: Date.now() }
    const next = ({ [run.id]: _had, ...rest }) => (wanted ? { ...rest, [run.id]: one } : rest)
    this.followed = next(this.followed)
    this.draw()
    try {
      this.followed = await this.on(() => update(this.forge.store, 'followed', (all) => (turn === this.turn ? next(all) : undefined)))
      this.draw()
      return wanted
    } catch (error) {
      this.fail(error, 'The bell could not be told')
      await this.heard('followed')
      return false
    }
  }
}
