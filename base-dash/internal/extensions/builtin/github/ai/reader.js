// reader.js: what an AI asks of GitHub, and what the pieces in the app's own panels ask, while nobody need have the
// page open. A project's answers are kept for a moment: an AI asks many small things in a row, and fifty rows of a
// list ask for the same.
import { readFailed } from '../hub/failed.js'
import { Gh, Trouble, troubleIn } from '../hub/gh.js'
import { keptOf } from '../hub/kept.js'
import { between, findChoices, findIn, laid, longer, readBranches, readChanges, readChecks, readChoices, readEarlier, readFile, readIssue, readKind, readList, readLocal, readLone, readMilestone, readMilestones, readMore, readParts, readPull, readRepo, readWaits } from '../hub/read.js'
import { unsettled } from '../hub/next.js'
import { runsHere } from '../hub/ties.js'

const YOUNG = 10_000 // ms a list is given again
const SLOW = 5 * 60_000 // the same for what seldom changes
const MOST_PARTS = 50 // of a conversation, a hundred comments each
const PACES = [1500, 3000] // ms until GitHub is asked again whether a pull request conflicts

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
    if (!this.kept.has(project.root)) this.kept.set(project.root, { answers: new Map(), trouble: null })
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

  async list(kind, { state = 'open', after, age = YOUNG } = {}) {
    return readList(this.gh, await this.repo(), kind, { state, after, age })
  }
  async find(words) {
    return findIn(this.gh, await this.repo(), words)
  }
  // waits is what waits for this person, looked for in all of the repository.
  async waits() {
    return readWaits(this.gh, await this.repo(), await this.me(), { age: YOUNG })
  }
  async me() {
    return (await this.list('pr', { age: SLOW })).me
  }
  async milestones() {
    return readMilestones(this.gh, await this.repo(), { age: YOUNG })
  }
  async milestone(number) {
    return readMilestone(this.gh, await this.repo(), number)
  }
  async choices() {
    return readChoices(this.gh, await this.repo(), { age: SLOW })
  }
  async findChoices(words) {
    return findChoices(this.gh, await this.repo(), words, { age: YOUNG })
  }

  // kindOf says whether a number is a pull request's or an issue's.
  async kindOf(number) {
    const repo = await this.repo()
    for (const kind of repo.issues ? ['pr', 'issue'] : ['pr']) if ((await this.list(kind)).items.some((one) => one.number === number)) return kind
    return repo.issues ? readKind(this.gh, repo, number, { age: SLOW }) : 'pr'
  }

  // whole is a pull request or an issue with all that was said and done. What cannot be read of what belongs to it (its
  // checks, the conversations on lines, what happened) is named in lacks.
  async whole(number, kind = null) {
    const [repo, is] = await Promise.all([this.repo(), kind ?? this.kindOf(number)])
    const parts = readParts(this.gh, repo, is, number)
    let item = await (is === 'pr' ? readPull : readIssue)(this.gh, repo, number)
    for (const ms of PACES) {
      if (!unsettled(item)) break
      await new Promise((done) => setTimeout(done, ms))
      item = await readPull(this.gh, repo, number)
    }
    for (let i = 0; i < MOST_PARTS && (item.before.comments || item.before.reviews); i++) item = longer(item, await readEarlier(this.gh, repo, item))
    for (const [name, part] of Object.entries(parts)) item = await part.then((got) => laid(item, name, got), (error) => laid(item, name, null, troubleIn(error)))
    return item
  }

  // pull is a pull request without what is read apart, for what only needs its branch and its commits.
  async pull(number) {
    return readPull(this.gh, await this.repo(), number, { age: YOUNG })
  }
  async checks(number) {
    return (await readChecks(this.gh, await this.repo(), number, { age: YOUNG })).checks
  }
  async threads(number) {
    return (await readMore(this.gh, await this.repo(), number, { age: YOUNG })).threads
  }
  async diff(number, sha = null) {
    return readChanges(this.gh, await this.repo(), { number, sha }, { age: sha ? SLOW : YOUNG })
  }
  async file(path, sha) {
    return readFile(this.gh, await this.repo(), path, sha)
  }
  async log(job) {
    return readFailed(this.gh, await this.repo(), job, { age: SLOW })
  }

  // branches are those of GitHub and of this computer. name is one that has to be among them if it is there: of many
  // GitHub gives a part.
  async branches(name = null) {
    const repo = await this.repo()
    const [read, local] = await Promise.allSettled([readBranches(this.gh, repo), readLocal(this.gh)])
    if (read.status === 'rejected') throw read.reason
    const { remote, part } = read.value
    const further = name && part && !remote.some((one) => one.name === name) ? (await this.findChoices(name.slice(0, 100))).branches.filter((one) => one.name === name) : []
    return { remote: [...remote, ...further], part, asked: new Set([name]), local: local.value ?? [] }
  }

  local() {
    return readLocal(this.gh, { age: YOUNG })
  }
  // filed is which issue each finding was filed as: the page keeps that when it opens one.
  async filed() {
    return (await keptOf(this.call.store, 'filed')) ?? {}
  }

  // between is what a branch has that the one it would go into lacks.
  async between(base, one, local) {
    return between(this.gh, await this.repo(), { base, one, local }, { age: YOUNG })
  }

  async runs() {
    try {
      return runsHere((await this.call.runs.list()).runs, this.project.root)
    } catch {
      return []
    }
  }
  // lone are the runs that finished without a pull request.
  async lone() {
    const [repo, open, runs] = await Promise.all([this.repo(), this.list('pr'), this.runs()])
    return (await readLone(this.gh, repo, runs, { open }, { age: SLOW })).runs
  }
}
