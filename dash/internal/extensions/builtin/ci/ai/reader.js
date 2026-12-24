// reader.js: what an AI asks of GitHub Actions, and what the pieces in the app's own panels and the bell ask, while
// nobody need have the page open. A project's answers are kept for a moment: an AI asks many small things in a row, and
// fifty rows of a list ask for the same.
import { Gh, Trouble, troubleIn } from '../hub/gh.js'
import { isName } from '../hub/heads.js'
import { keptOf } from '../hub/kept.js'
import { merged, sinceOf } from '../hub/past.js'
import { readArtifacts, readAttempt, readBefore, readBetween, readEnvironments, readFirst, readFlaky, readFlow, readFlows, readHeads, readJob, readJobs, readLocal, readLog, readNamed, readRepo, readRun, readRunNotes, readRuns, readStep, readUnbegun, readWaits } from '../hub/read.js'
import { KINDS, neverBegan } from '../hub/shapes.js'
import { runsHere } from '../hub/ties.js'
import { inShort, reasonOf, together } from '../hub/why.js'

const YOUNG = 10_000 // ms that what goes on is given again
const SLOW = 5 * 60_000 // the same for what seldom changes
const LOGS = 6 // logs of a project that stay read
const NAMED = 48 // branches that are looked up by their names in one go

export class Readers {
  constructor() {
    this.kept = new Map() // a project's root -> what was read of it
  }

  // forget has everything read anew: something was changed.
  forget() {
    this.kept.clear()
  }

  // of is the reader for a call: the project it is about, which need not be the one on the screen.
  async of(call) {
    const project = await call.project.get()
    if (!project) throw new Trouble('unpicked', 'The app knows no project here')
    if (project.missing) throw new Trouble('folder', `The project’s folder is gone: ${project.root}`)
    if (!this.kept.has(project.root)) this.kept.set(project.root, { answers: new Map(), logs: new Map(), trouble: null, me: null })
    return new Reader(call, project, this.kept.get(project.root))
  }
}

class Reader {
  constructor(call, project, kept) {
    Object.assign(this, { call, project, kept, gh: new Gh(call) })
    this.gh.kept = kept.answers
  }

  repo() {
    this.known ??= readRepo(this.gh, { age: SLOW })
    return this.known
  }

  // calm reads the repository for something that asks by itself, again and again: one that could not be read is
  // left alone for a while.
  async calm(most = 2 * 60_000) {
    if (this.kept.trouble && Date.now() - this.kept.trouble < most) return null
    try {
      const repo = await this.repo()
      this.kept.trouble = null
      return repo
    } catch {
      this.kept.trouble = Date.now()
      return null
    }
  }

  // heads are the branches GitHub has: {me, heads}, a Heads. GitHub lists a hundred of them, so names are those that
  // have to be known wherever they stand.
  async heads(names = []) {
    const read = await readHeads(this.gh, await this.repo(), { names: [...new Set(names)].filter(isName).slice(0, NAMED), age: SLOW })
    this.kept.me = read.me
    return read
  }
  // head is one branch as it is this moment, or null.
  async head(name) {
    return isName(name) ? ((await readNamed(this.gh, await this.repo(), [name], { age: 0 }))[0] ?? null) : null
  }
  async me() {
    return this.kept.me ?? (await this.heads()).me
  }
  local() {
    return readLocal(this.gh, { age: YOUNG }).catch(() => null) // the page can do without
  }
  // own are forge's runs of the project.
  async own() {
    return this.call.runs.list().then(({ runs }) => runsHere(runs, this.project.root), () => [])
  }
  async causes() {
    return (await keptOf(this.call.store, 'causes')) ?? {}
  }

  // ---- runs

  // runs are the newest: of all, of a branch, of a workflow by its number (flow), or of what GitHub picks out (kind):
  // {runs, total}.
  async runs({ age = YOUNG, ...which } = {}) {
    return readRuns(this.gh, await this.repo(), { ...which, age })
  }
  // narrowed are the newest of one kind (KINDS of shapes.js, or null for any), of a person or of all: {runs, total}.
  async narrowed(kind, by = null) {
    const read = await Promise.all((KINDS[kind] ?? [null]).map((status) => this.runs({ kind: { ...(by && { actor: by }), ...(status && { status }) } })))
    return { runs: merged(...read.map(({ runs }) => runs)), total: read.reduce((sum, { total }) => sum + total, 0) }
  }
  // latest are the runs that say how the branches stand: the newest of all, and those of the main branch, of which there
  // may be few among the others: {runs, total}.
  async latest({ age = YOUNG } = {}) {
    const { runs, total } = await this.runs({ age })
    if (total <= runs.length) return { runs, total }
    const main = await this.runs({ branch: (await this.repo()).base, age })
    return { runs: merged(main.runs, runs), total }
  }
  async run(id, { age = YOUNG } = {}) {
    return readRun(this.gh, await this.repo(), String(id), { age })
  }
  async attempt(run, n) {
    if (!n || n === run.attempt) return run
    if (n > run.attempt) throw new Error(`Run ${run.id} has no attempt ${n}: ${run.attempt === 1 ? 'it ran once' : `there were ${run.attempt}`}`)
    return readAttempt(this.gh, await this.repo(), run.id, n, { age: SLOW })
  }
  async jobs(run) {
    return readJobs(this.gh, await this.repo(), run, { age: run.state.live ? YOUNG : SLOW })
  }
  async job(id) {
    return readJob(this.gh, await this.repo(), String(id), { age: YOUNG })
  }
  // notes are what the jobs of an attempt noted on lines of the code. newest says that it is the last attempt.
  async notes(run, jobs, newest) {
    return readRunNotes(this.gh, await this.repo(), run, jobs, { newest, age: SLOW })
  }
  async waits(run) {
    return readWaits(this.gh, await this.repo(), run.id, { age: YOUNG })
  }
  async artifacts(run) {
    return readArtifacts(this.gh, await this.repo(), run.id, { age: YOUNG })
  }

  // ---- logs, and why something failed

  // log is what a job of a run wrote, once it has ended. That of a job that was not run again is with its own attempt.
  log(job, run) {
    const { logs } = this.kept
    if (!logs.has(job.id)) {
      const read = this.readLog(job, run)
      logs.set(job.id, read)
      read.catch(() => logs.delete(job.id))
      if (logs.size > LOGS) logs.delete(logs.keys().next().value)
    }
    return logs.get(job.id)
  }
  async readLog(job, run) {
    const repo = await this.repo()
    try {
      return await readLog(this.gh, repo, job)
    } catch (error) {
      if (!job.kept || troubleIn(error).kind !== 'gone') throw error
      return readLog(this.gh, repo, await readFirst(this.gh, repo, run, job.name, { age: SLOW }))
    }
  }
  async step(job, step) {
    return readStep(this.gh, await this.repo(), job, step, { age: SLOW })
  }

  // why is why a job of a run failed, with its log where it has one.
  async why(job, run) {
    if (neverBegan(job)) return { why: await readUnbegun(this.gh, await this.repo(), job, { age: SLOW }), log: null }
    const log = await this.log(job, run)
    return { why: reasonOf(job, log), log }
  }
  // reasons are why jobs of a run failed, those that failed of the same put together: [{jobs, title, why, log, trouble}].
  async reasons(run, bad) {
    return together(await Promise.all(bad.map((job) => this.why(job, run).then((read) => ({ job, ...read }), (error) => ({ job, log: null, why: null, trouble: troubleIn(error) })))))
  }
  // reason is why a run failed, in a line: that of the first of its jobs that did. It is empty for a run without one.
  async reason(run) {
    const job = (await this.jobs(run)).find(({ state }) => state.bad)
    if (!job) return ''
    return inShort(job, await this.why(job, run).then(({ why }) => why, () => null))
  }

  // since is how a failed run stands among those of its workflow (past.js), with what was committed since it last passed.
  async since(run) {
    const repo = await this.repo()
    const { runs, total } = await this.runs({ flow: run.flow, age: SLOW })
    let since = sinceOf(run, runs, repo.base)
    if (runs.length >= total) since.whole = true
    // The last that passed may be further back than the newest of its workflow go.
    else if (!since.whole && run.branch) since = sinceOf(run, runs, repo.base, await readBefore(this.gh, repo, run, { age: SLOW }).catch(() => null))
    const between = since.green && !run.fork && since.green.sha !== run.sha ? await this.between(since.green.sha, run.sha).catch(() => null) : null
    return { ...since, between }
  }
  async between(base, head) {
    return readBetween(this.gh, await this.repo(), base, head, { age: SLOW })
  }

  // ---- workflows

  async flows() {
    return readFlows(this.gh, await this.repo(), { age: SLOW })
  }
  async file(path, ref) {
    return readFlow(this.gh, await this.repo(), path, ref, { age: SLOW })
  }
  async flaky(runs) {
    return readFlaky(this.gh, await this.repo(), runs)
  }
  async environments() {
    return readEnvironments(this.gh, await this.repo(), { age: SLOW })
  }
}
