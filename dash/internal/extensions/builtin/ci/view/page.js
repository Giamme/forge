// page.js: what a person does on the page. The desk (hub/desk.js) has what GitHub says; here is what is folded, typed,
// picked and pressed, and what each key does.
import { html } from '../~kit/html.js'
import { jobIn, linesOfJob } from '../hub/flows.js'
import { aboutLines, goalOf, goalOfFile, questionOf, questionOfFile } from '../hub/goals.js'
import { bare as plain } from '../hub/hidden.js'
import { dropCause } from '../hub/kept.js'
import { groupsOf } from '../hub/log.js'
import { branchOf, calledOf, passed, waitingOf, whereOf } from '../hub/past.js'
import { byNeed, nameOf, neverBegan, queueOf, workOn, worst } from '../hub/shapes.js'
import { runOf } from '../hub/ties.js'
import { inShort, together } from '../hub/why.js'
import { clip, fewOf, plural } from '../hub/words.js'
import { bare } from './bits.js'
import { unfold } from './keys.js'
import { foldedOf, listOf } from './list.js'

// readingOf is the part of the page that shows what is open, where the arrows scroll: with a log, the log itself.
export const readingOf = () => document.querySelector('.log-scroll, #reading[tabindex], .home')

// focusOn gives an element the keyboard after the person's own press. What an AI opens must not take it from them.
const focusOn = (el) => navigator.userActivation?.isActive !== false && el?.focus()

const DEEP = 6 // failed jobs of a run whose logs are read at once
const FEW = 12 // jobs of a run that stand one below the other as they are
const ROOM = 24 // jobs of one kind that show at once
const PAUSE = 300 // ms after a letter before GitHub is asked for branches with these words
const COPIED = 900_000 // letters that the app takes of a page in one go
const PLAIN = /^[\w][\w./+@-]*$/ // a branch that can stand in a line of any shell as it is
export const CHAT = 'mechanic'

export class Page {
  // kept is what the page has from last time: what is folded, and how a log shows.
  constructor({ forge, desk, picker, kept, draw, keep }) {
    Object.assign(this, { forge, desk, picker, kept: { folded: {}, wrap: true, times: false, ...kept }, draw, save: keep, flags: new Map(), places: new Map(), lives: new Map() })
    this.words = { branches: '', runs: '', flows: '' }
    this.sought = '' // the words that GitHub was asked for
    this.began = null // on the page of one of forge's runs: the branch it began on, where that is what shows
    Object.assign(this, { only: null, mine: false, github: false })
    this.clear()
  }

  // clear forgets what was about the project before, and shuts the panels that are open about it.
  clear() {
    for (const panel of [this.picker, this.starter]) panel?.el.close()
    this.flags.clear()
    this.places.clear()
    this.lives.clear()
    this.found = new Map() // failed job -> which of its finds shows
    this.wanted = new Set() // steps of jobs that still run, whose log was asked for
    this.log = { run: null, job: null, name: null, words: '', found: null, picked: null, go: null, jobs: '' }
    this.mark = null
  }

  on = (id) => this.flags.get(id) === true
  flag(id, on) {
    this.flags.set(id, on)
    this.draw()
  }
  focus(id) {
    this.draw(() => focusOn(document.getElementById(id)))
  }
  // unfold is flag for the key that shows the rest of a list.
  unfold(event, id, on = true) {
    unfold(event, this.draw, () => this.flag(id, on))
  }
  keep(part) {
    Object.assign(this.kept, part)
    this.save()
    this.draw()
  }

  // ---- the app's own doing

  visit(url) {
    this.forge.ui.openUrl({ url }).catch((error) => this.desk.fail(error, 'It did not open'))
  }
  copy(text) {
    this.forge.ui.copy({ text }).then(() => this.forge.ui.toast({ title: 'Copied', lamp: 'green' })).catch((error) => this.desk.fail(error, 'It was not copied'))
  }
  ask(text) {
    this.forge.chat.open({ chat: CHAT, ...(text && { text: plain(text) }) }).catch((error) => this.desk.fail(error, 'The chat did not open'))
  }
  showRun({ key }) {
    this.forge.selection.pick({ run: key }).then(() => this.forge.ui.open({ panel: 'selected-run' })).catch((error) => this.desk.fail(error))
  }
  inGitHub(number) {
    if (this.github) this.forge.ui.open({ extension: 'github', panel: 'github', context: { pr: number } }).catch((error) => this.desk.fail(error))
    else this.visit(`${this.desk.repo.url}/pull/${number}`)
  }
  act(action, fields, say) {
    return this.desk.act(action, fields, { say })
  }
  ownRun = (branch) => runOf(branch, this.desk.own)

  // rawOf is where GitHub gives the whole log of a job as plain text, for a browser that is signed in there.
  rawOf = (run, job) => `${this.desk.repo.url}/commit/${run.sha}/checks/${job.id}/logs`

  // toCode opens a place in the code as it was when a run ran.
  toCode(run, { path, line }) {
    this.visit(`${this.desk.repo.url}/blob/${run.sha}/${path.split('/').map(encodeURIComponent).join('/')}${line ? `#L${line}` : ''}`)
  }
  stepAt(run, job, i) {
    const step = this.logOf(job).given?.parts.find(({ from, to }) => from !== null && i >= from && i < to)?.step
    return `${job.url}${step ? `#step:${step.number}:1` : ''}`
  }

  // switchTo types the line that brings the project to a branch; the person sends it. The semicolon is for Windows,
  // whose own PowerShell does not know &&.
  // Tags, branches that are gone and those of forks and of the merge queue are nothing a project can be on.
  canSwitch = (branch) => PLAIN.test(branch) && !queueOf(branch) && !this.desk.readOnly && !this.desk.heads?.lacks(branch)
  switchTo(branch) {
    if (this.canSwitch(branch)) this.forge.terminal.open({ line: `git fetch origin; git switch ${branch}`, title: clip(`Switch to ${branch}`, 80) }).catch((error) => this.desk.fail(error))
  }

  // ---- the list

  show(section) {
    this.desk.section = section
    this.save()
    this.draw()
  }
  type(text) {
    this.words[this.desk.section] = text
    clearTimeout(this.pause)
    if (!text.trim()) this.sought = ''
    else {
      this.pause = setTimeout(() => {
        this.sought = text.trim()
        this.draw()
      }, PAUSE)
    }
    this.draw()
  }
  // finding is a key in the field over the list: Down and Enter go into what was found, Escape leaves the field once it
  // is empty.
  finding(event) {
    if (event.isComposing || !['ArrowDown', 'Enter', 'Escape'].includes(event.key)) return
    event.preventDefault()
    if (event.key !== 'Escape') this.step(0)
    this.focus('rows')
  }
  narrow({ words, ...part }) {
    Object.assign(this, part)
    if (words !== undefined) this.type(words)
    else this.draw()
  }
  fold(id, shut) {
    this.keep({ folded: { ...this.kept.folded, [id]: shut } })
  }

  // isAt says that a row of the list is what shows, or holds it: a run that is open is on its branch, and of its workflow.
  isAt(one) {
    const { desk } = this
    if (desk.isShown(one)) return true
    const run = desk.shown?.kind === 'run' && desk.section !== 'runs' && desk.run(desk.shown.id)
    return !!run && (one.kind === 'branch' ? branchOf(run) === one.name : run.flow === one.id)
  }

  inOrder() {
    return listOf(this).filter((group) => !foldedOf(this, this.desk.section, group)).flatMap(({ items }) => items)
  }

  step(by) {
    const rows = this.inOrder()
    if (!rows.length) return
    const at = rows.findIndex(({ one }) => this.isAt(one))
    const to = by === Infinity ? rows.length - 1 : by === -Infinity ? 0 : at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + by))
    this.take(rows[to], { back: false })
    this.draw(() => document.getElementById(`row-${rows[to].id}`)?.scrollIntoView({ block: 'nearest' }))
  }

  // move is a key pressed in the list.
  move(event) {
    const by = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity, PageDown: 8, PageUp: -8 }[event.key]
    if (by) this.step(by)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const { section } = this.desk
      const group = listOf(this).find(({ items }) => items.some(({ one }) => this.isAt(one)))
      if (group?.title) this.fold(`${section} ${group.id}`, event.key === 'ArrowLeft')
    } else if (event.key === 'Enter') focusOn(readingOf())
    else return
    event.preventDefault()
  }

  // ---- what is open

  // take opens what a row of the list is about. One made of a link that was typed says itself where to go (goTo of
  // main.js).
  take({ one, to }, how) {
    if (to) this.goTo(to)
    else this.open(one, how)
  }

  open(one, { back = true, tab = 'sum', list = back } = {}) {
    if (one && !this.desk.isShown(one)) this.mark = null
    const same = this.desk.isShown(one)
    this.desk.open(one, { back, tab: same ? this.desk.tab : tab, list })
    this.save()
  }

  back() {
    const { shown } = this.desk
    this.desk.back()
    if (!this.desk.isShown(shown)) this.mark = null
    this.save()
  }

  // attempt shows one of the attempts of a run. The newest is the run itself, and what comes after it too.
  attempt({ id }, n) {
    const { desk } = this
    desk.open({ kind: 'run', id, ...(n !== desk.run(id)?.attempt && { attempt: n }) }, { back: false, tab: desk.tab, list: false })
    this.save()
  }

  tab(tab, { focus = false } = {}) {
    this.desk.tab = tab
    this.save()
    this.draw(() => {
      if (focus) focusOn(document.getElementById(`tab-${tab}`))
    })
  }
  alongTabs(event, tabs) {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    this.turn(by, tabs, { focus: true })
  }
  turn(by, tabs, how) {
    const at = tabs.findIndex(([id]) => id === this.desk.tab)
    this.tab(tabs[(at + by + tabs.length) % tabs.length][0], how)
  }

  // whenThere waits for an element that shows only once something was read.
  whenThere(selector, does, tries = 60) {
    const el = document.querySelector(selector)
    if (el) does(el)
    else if (tries) setTimeout(() => this.whenThere(selector, does, tries - 1), 100)
  }

  // ---- why something failed

  // reason is what stands beside a failed run in a list: {title, job, unbegun}. It is read when it is first asked for.
  reason(run) {
    const job = this.desk.jobs(run).value?.find(({ state }) => state.bad)
    if (!job) return null
    const { value } = this.desk.why(job)
    return { job, title: inShort(job, value), unbegun: !!value?.unbegun }
  }

  // reasons puts the failed jobs of a run together that failed of the same: {groups: [{jobs, title, why, log, busy,
  // trouble, entry}], reading, rest}. reading are the jobs whose logs are on their way, with those after them, so that
  // what is there stays where it is. rest are those whose logs are read only when the person asks for it.
  reasons(run, bad) {
    const read = (this.on(`whys ${run.id}`) ? bad : bad.slice(0, DEEP)).map((job) => {
      const { value: why, ...more } = this.desk.why(job)
      return { job, why, ...more }
    })
    const late = read.findIndex(({ why, trouble }) => !why && !trouble)
    const done = late < 0 ? read : read.slice(0, late)
    return { groups: together(done), reading: read.slice(done.length).map(({ job }) => job), rest: bad.slice(read.length) }
  }
  showFind(job, i) {
    this.found.set(job.id, i)
    this.draw()
  }

  // folds says that a run has so many jobs that those of one kind fold into a line.
  folds = (jobs) => jobs.length > FEW
  // family says what shows of the jobs of one kind: {shut, shown, more}. Those that failed stand open by themselves, and
  // so does the one that is picked (at).
  family(run, { name, jobs, bad }, at = null) {
    const id = `jobs ${run.id} ${name}`
    const shut = this.flags.has(id) ? !this.on(id) : !bad.length && !jobs.includes(at)
    if (shut) return { shut, shown: [], more: 0 }
    const room = this.on(`${id} all`) || jobs.length <= FEW ? jobs.length : bad.length ? Math.min(bad.length, ROOM) : ROOM
    const shown = byNeed(jobs).slice(0, room)
    return { shut, shown: !at || !jobs.includes(at) || shown.includes(at) ? shown : [at, ...shown], more: jobs.length - room }
  }
  foldFamily = (run, name, shut) => this.flag(`jobs ${run.id} ${name}`, !shut)
  wholeFamily = (event, run, name) => this.unfold(event, `jobs ${run.id} ${name} all`)

  // usualJobs is how long each job took in the last run of the workflow that passed.
  usualJobs(run) {
    const green = this.desk.ofFlow(run.flow).find((one) => passed(one) && one.attempt === 1 && one.id !== run.id)
    const jobs = green && this.desk.jobs(green).value
    return jobs ? new Map(jobs.filter(({ from, to }) => from && to).map(({ name, from, to }) => [name, to - from])) : undefined
  }

  askWhy(run, job, jobs = [job]) {
    const { value, log } = this.desk.why(job)
    this.ask(questionOf(run, jobs, value, log?.lines))
  }
  askFlaky(flow, name, runs) {
    this.ask(`The job "${name}" of the workflow ${flow.name} comes and goes: it failed and then passed with the same code, ${plural(runs.length, 'time')} of late (${runs.slice(0, 6).map((run) => `${nameOf(run)}, run ${run.id}`).join('; ')}). What makes it come and go, and what would make it steady?`)
  }

  // mend begins a run of forge with the failure as its goal.
  mend(run, jobs) {
    const { desk } = this
    const { value: why, log } = desk.why(jobs[0])
    const { green } = desk.story(run)
    const since = green && !run.fork ? desk.between(green.sha, run.sha).value : null
    const cause = jobs.map(({ id }) => desk.causes[id]).find(Boolean)
    this.startRun(run, goalOf(run, jobs, why, log?.lines, { cause, since, url: jobs[0].url }))
  }
  startRun(run, goal) {
    const { desk } = this
    this.forge.ui.startRun({ goal, ...workOn(run, { heads: desk.heads, newest: desk.branch(run.branch)?.runs[0] }) }).catch((error) => desk.fail(error))
  }

  // faultsOf are the mistakes in the file of a run that GitHub could not begin, as far as the file shows them.
  faultsOf = (run) => this.desk.file(run.path, run.sha).value?.faults ?? []
  askFile = (run) => this.ask(questionOfFile(run, this.faultsOf(run)))
  mendFile = (run) => this.startRun(run, goalOfFile(run, this.faultsOf(run)))
  toFault(line) {
    this.tab('file')
    if (line) this.toFileLine(line)
  }
  toFileLine(line) {
    this.whenThere('.code-line[data-mark]', (el) => el.parentElement.children[line - 1]?.scrollIntoView({ block: 'center' }))
  }

  // failedOf are the jobs that a question or a new run would be about: the one whose log shows, if that failed, or those
  // that failed of the first reason.
  failedOf(run) {
    const bad = (this.desk.jobs(run).value ?? []).filter(({ state }) => state.bad)
    if (!bad.length) return []
    const own = this.desk.tab === 'log' ? this.jobOf(this.desk.jobs(run).value) : null
    return own?.state.bad ? [own] : (this.reasons(run, bad).groups[0]?.jobs ?? bad.slice(0, 1))
  }
  // askNow and mendNow are the keys for what is open.
  askNow() {
    const run = this.desk.shown?.kind === 'run' && this.desk.shownRun().run
    const jobs = run ? this.failedOf(run) : []
    if (jobs.length) this.askWhy(run, jobs[0], jobs)
    else if (run && run.state.word === 'could not start') this.askFile(run)
    else this.ask('')
  }
  mendNow() {
    const run = this.desk.shown?.kind === 'run' && !this.desk.readOnly && this.desk.shownRun().run
    const jobs = run ? this.failedOf(run).filter((job) => !neverBegan(job)) : []
    if (jobs.length) this.mend(run, jobs)
    else if (run && run.state.word === 'could not start') this.mendFile(run)
  }
  async dropCause(job) {
    await dropCause(this.forge.store, job.id)
    await this.desk.heard('causes')
  }

  // ---- what waits for somebody

  // heldWith are the runs that wait to be let in together with one: those that the same commit began.
  heldWith = (run) => waitingOf(this.desk.runs).find(({ runs }) => runs.some(({ id }) => id === run.id))?.runs ?? [run]
  // toChange shows what a run would try: its pull request where that is known, or its commit.
  toChange(run) {
    const number = run.pulls[0] ?? this.desk.branch(branchOf(run))?.head?.pull?.number
    if (number) this.inGitHub(number)
    else this.visit(`${this.desk.repo.url}/commit/${run.sha}`)
  }

  // letIn lets runs begin that a newcomer's change waits with. The app asks for each of them, and no is no for the rest.
  async letIn(runs) {
    const { host, slug } = this.desk.repo
    for (const run of runs) if ((await this.act('let-in', { host, repo: slug, run: run.id }, `${nameOf(run)} may begin`)) === null) return
  }

  // answer says yes or no for the environments a run waits for.
  async answer(run, gates, yes) {
    const { desk, forge } = this
    const { host, slug } = desk.repo
    const names = fewOf(gates.map(({ name }) => name))
    let comment = 'Approved'
    if (!yes) {
      const { value } = await forge.ui.prompt({ title: clip(`Refuse it for ${names}`, 200), label: 'Why, for the others', value: '', confirm: 'Refuse' }).catch(() => ({ value: null }))
      if (value === null || value === undefined) return null
      comment = value.trim() || 'Refused'
    }
    return this.act('review-wait', { host, repo: slug, run: run.id, answer: JSON.stringify({ environment_ids: gates.map(({ id }) => id), state: yes ? 'approved' : 'rejected', comment }) }, yes ? `It goes on to ${names}` : `It does not go to ${names}`)
  }

  async follow(run) {
    if (await this.desk.follow(run)) this.desk.tell('The bell says when it has ended', { description: nameOf(run) })
  }

  // ---- the log

  get view() {
    return document.querySelector('ci-log')
  }

  // jobOf is the job whose log shows: the one that was picked, by its name in another attempt of the same run, where it
  // has another number, or else the first that failed, or that runs.
  jobOf(jobs) {
    const { run, job, name } = this.log
    return jobs.find(({ id }) => id === job) ?? jobs.find((one) => one.run === run && one.name === name) ?? jobs.find(({ state }) => state.bad) ?? jobs.find(({ state }) => state.lamp === 'amber') ?? jobs[0]
  }

  // toLog shows the log of a job, at a step or a line of it.
  toLog(run, job, { step, line, to } = {}) {
    const { desk } = this
    if (!desk.isShown({ kind: 'run', id: run.id })) this.open({ kind: 'run', id: run.id }, { tab: 'log' })
    if (this.log.job !== job.id) Object.assign(this.log, { picked: null, found: null })
    Object.assign(this.log, { run: run.id, job: job.id, name: job.name, go: line || step ? { step, line, to } : null })
    if (job.state.live && step) this.wanted.add(`${job.id} ${step}`)
    this.tab('log')
  }

  // logOf is what there is of the log of a job: {given} for <ci-log>, {entry} while it is read or could not be, or
  // {waits: [words, more]} where there is none.
  logOf(job) {
    const { desk, kept, log } = this
    const { state } = job
    if (state.word === 'left out') return { waits: ['This job was left out', 'Its condition was not met, or a job it waits for did not pass.'] }
    if (!job.from) return { waits: state.live ? ['It has not begun yet', `It is ${state.word}.`] : ['It never began', 'It ended before a machine took it.'] }
    const show = { key: job.id, job, wrap: kept.wrap !== false, times: !!kept.times, words: log.words, go: log.go, finds: undefined, memory: this.places, missing: null, reading: false, wrong: null, toCode: (place) => this.toCode(desk.run(desk.shown.id), place), copy: (text) => this.copy(text) }
    if (state.live) return { given: { ...show, ...this.liveLog(job) } }
    let [own, entry] = [job, desk.log(job)]
    // The log of a job that was not run again is with the attempt it ran in.
    if (job.kept && entry.trouble?.kind === 'gone') {
      const first = desk.first(desk.run(desk.shown.id), job)
      if (!first.value) return { entry: first }
      own = first.value
      entry = desk.log(own)
    }
    const { value, trouble, busy } = entry
    if (!value) return { entry }
    const { lines, parts, groups, hole } = value
    const wrong = trouble && (trouble.whole ? trouble.message : trouble.detail)
    return { entry, given: { ...show, lines, parts, groups, missing: hole, reading: busy, wrong, onward: () => desk.onward(own), finds: state.bad ? desk.why(job, entry).value.finds : undefined } }
  }

  // liveLog is the log of a job that still runs, as far as its steps have ended: GitHub gives the whole log only when it
  // is done, so each step is read on its own once somebody opens it.
  liveLog(job) {
    const { desk } = this
    const read = job.steps.map((step) => ({ step, entry: this.wanted.has(`${job.id} ${step.number}`) && !step.state.live && !step.skipped ? desk.step(job, step) : null }))
    const sign = read.map(({ step, entry }) => `${step.number}${step.state.lamp}${entry ? (entry.value ? 'v' : entry.trouble ? 't' : 'b') : ''}`).join()
    const known = this.lives.get(job.id)
    if (known?.sign === sign) return known.value
    const lines = []
    const parts = read.map(({ step, entry }) => {
      if (!entry?.value) return { step, from: null, to: null }
      const from = lines.length
      lines.push(...entry.value)
      return { step, from, to: lines.length }
    })
    const numbers = (test) => new Set(read.filter(({ entry }) => entry && test(entry)).map(({ step }) => step.number))
    const value = { live: true, lines, parts, groups: groupsOf(lines), asked: numbers((entry) => !entry.value && !entry.trouble), refused: numbers((entry) => entry.trouble), want: (step) => this.want(job, step) }
    this.lives.set(job.id, { sign, value })
    return value
  }
  findJob(words) {
    this.log.jobs = words
    this.draw()
  }
  want(job, step) {
    this.wanted.add(`${job.id} ${step.number}`)
    this.draw()
  }

  pickJob(anchor, run) {
    const jobs = this.desk.jobs(run).value ?? []
    const { id } = this.jobOf(jobs)
    this.picker.open(anchor, { title: 'The job', options: byNeed(jobs).map((job) => ({ id: job.id, words: job.name, shows: html`${bare(job.state)}<b>${job.name}</b>` })), picked: id, align: 'start', done: (one) => this.toLog(run, jobs.find((job) => job.id === one)) })
  }

  seek(words) {
    this.log.words = words
    this.draw()
  }
  // seeking is a key in the field that finds: Enter goes on to the next, Escape leaves the field once it is empty.
  seeking(event) {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    if (event.key === 'Enter') this.nextHit(event.shiftKey ? -1 : 1)
    else this.view?.pane.focus({ preventScroll: true })
  }
  nextHit(by) {
    this.view?.next(by)
  }
  hits(job, { n, at }) {
    const { found } = this.log
    if (found?.n === n && found.at === at) return
    this.log.found = { n, at }
    this.draw()
  }
  foldAll() {
    const { view } = this
    view?.foldAll(!view.anyOpen)
  }

  picked(job, picked) {
    this.log.picked = picked
    this.draw()
  }
  pickNone() {
    this.view?.choose(null)
  }
  copyLines() {
    this.copy(this.view.textOf(this.log.picked))
  }
  askAbout(run, job) {
    this.ask(aboutLines(run, job, this.log.picked, this.view.lines))
  }
  textOf = (lines) => lines.filter(({ kind }) => kind !== 'end').map(({ text }) => text).join('\n')
  saveLog(run, job, lines) {
    const name = `${run.name}-${run.n}-${job.name}`.replace(/[^\w.-]+/g, '-').replace(/^\.+/, '').toLowerCase()
    this.forge.ui.save({ name: `${name.slice(0, 110)}.log`, data: new Blob([this.textOf(lines)], { type: 'text/plain' }) }).catch((error) => this.desk.fail(error, 'It was not saved'))
  }

  // ---- a workflow

  // jobStates says how a job of the file went in the newest run that ended on the main branch.
  jobStates(flow, runs) {
    const { desk } = this
    const done = runs.filter(({ state }) => !state.live)
    const run = done.find((one) => branchOf(one) === desk.repo.base) ?? done[0]
    const jobs = run ? (desk.jobs(run).value ?? []) : []
    const own = desk.file(flow.path, desk.repo.base).value?.jobs ?? []
    const byId = Map.groupBy(jobs, ({ name }) => jobIn(own, name)?.id)
    return ({ id }) => (byId.has(id) ? worst(byId.get(id).map(({ state }) => state)) : null)
  }
  toJobInFile(flow, job) {
    this.mark = linesOfJob(this.desk.file(flow.path, this.desk.repo.base).value?.text ?? '', job.id)
    this.tab('file')
    this.whenThere('.code-line[data-mark]', (el) => el.scrollIntoView({ block: 'center' }))
  }

  // ---- menus

  // menu is a menu of the app, which stands there while the page goes on. What is picked in it once another project is
  // here is about nothing any more: a number would mean another one's.
  menu(at, items) {
    const { turn } = this.desk
    const own = (list) => list.map((one) => one && { ...one, ...(one.run && { run: () => (turn === this.desk.turn ? one.run() : undefined) }), ...(one.items && { items: own(one.items) }) })
    this.forge.menu(at, own(items))
  }

  repoMenu(at) {
    const { desk } = this
    const { repo } = desk
    this.menu(at, [
      { title: 'Overview', icon: 'layout-dashboard', checked: !desk.shown, disabled: !repo, run: () => this.open(null) },
      { title: 'Caches', icon: 'database', checked: desk.shown?.kind === 'caches', disabled: !repo, run: () => this.open({ kind: 'caches' }) },
      null,
      { title: 'Open on GitHub', icon: 'external-link', disabled: !repo, run: () => this.visit(`${repo.url}/actions`) },
      { title: 'Refresh', icon: 'refresh-cw', keys: 'R', run: () => desk.refresh() },
      null,
      { title: 'Keyboard shortcuts', icon: 'keyboard', keys: '?', run: () => this.help() },
    ])
  }

  menuOf(event, { branch, run, flow }) {
    event.preventDefault()
    if (branch) this.branchMenu(event, branch.name)
    else if (run) this.runMenu(event, run)
    else this.flowMenu(event, flow)
  }

  again = (run) => {
    const act = (action, title, name, say) => ({ title, icon: name, run: () => this.act(action, { run: run.id }, say) })
    return [
      run.state.bad || run.state.word === 'cancelled' ? act('rerun-failed', 'The jobs that failed', 'rotate-ccw', `${nameOf(run)} tries the failed jobs again`) : false,
      act('rerun', 'All jobs', 'refresh-cw', `${nameOf(run)} runs again`),
      run.state.bad ? act('rerun-failed-debug', 'The jobs that failed, with a longer log', 'list', `${nameOf(run)} tries the failed jobs again`) : false,
    ].filter(Boolean)
  }
  againMenu(at, run) {
    this.menu(at, this.again(run))
  }

  runMenu(at, run) {
    at.preventDefault?.()
    const { desk } = this
    const { host, slug } = desk.repo
    const { live, bad } = run.state
    const failed = bad && this.desk.jobs(run).value?.filter(({ state }) => state.bad)
    const mendable = failed && failed.filter((job) => !neverBegan(job))
    const unstarted = run.state.word === 'could not start'
    this.menu(at, [
      desk.isShown({ kind: 'run', id: run.id }) ? false : { title: 'Open it', icon: 'arrow-right', run: () => this.open({ kind: 'run', id: run.id }) },
      { title: 'Open on GitHub', icon: 'external-link', run: () => this.visit(run.url) },
      { title: 'Copy the link', icon: 'link', run: () => this.copy(run.url) },
      null,
      run.branch ? { title: `Show ${queueOf(run.branch) ? '' : 'the branch '}${clip(whereOf(run), 40)}`, icon: 'git-branch', run: () => this.open({ kind: 'branch', name: branchOf(run) }) } : false,
      { title: `Show the workflow ${clip(run.name, 40)}`, icon: 'workflow', run: () => this.open({ kind: 'flow', id: run.flow }) },
      null,
      { title: 'Ask the Mechanic about it', icon: 'bot', run: () => (failed?.length ? this.askWhy(run, failed[0], failed) : unstarted ? this.askFile(run) : this.ask(`Look at ${nameOf(run)} on ${whereOf(run)} (run ${run.id}): how did it go, and is there something to do?`)) },
      (mendable?.length || unstarted) && !desk.readOnly ? { title: 'Mend it in a run', icon: 'rocket', run: () => (unstarted ? this.mendFile(run) : this.mend(run, mendable)) } : false,
      live || desk.may ? null : false,
      live ? { title: desk.followed[run.id] ? 'Do not tell me when it ends' : 'Tell me when it ends', icon: desk.followed[run.id] ? 'bell-off' : 'bell', run: () => this.follow(run) } : false,
      ...(!desk.may
        ? []
        : live
          ? [
              { title: 'Cancel', icon: 'circle-x', run: () => this.act('cancel', { run: run.id }, `${nameOf(run)} is being cancelled`) },
              { title: 'Cancel without waiting for its steps', icon: 'circle-x', danger: true, run: () => this.act('cancel-force', { host, repo: slug, run: run.id }, `${nameOf(run)} is cancelled`) },
            ]
          : [
              run.held ? { title: 'Let it in', icon: 'check', run: () => this.letIn([run]) } : { title: 'Run again', icon: 'rotate-ccw', items: this.again(run) },
              { title: 'Delete it with its logs', icon: 'trash', danger: true, run: () => this.remove(run) },
            ]),
    ])
  }
  async remove(run) {
    const { host, slug } = this.desk.repo
    if ((await this.act('delete', { host, repo: slug, run: run.id }, `${nameOf(run)} is deleted`)) === null) return
    this.desk.lose(run)
  }

  branchMenu(at, name) {
    const { desk } = this
    const pull = desk.branch(name)?.head?.pull
    this.menu(at, [
      desk.isShown({ kind: 'branch', name }) ? false : { title: 'Open it', icon: 'arrow-right', run: () => this.open({ kind: 'branch', name }) },
      { title: 'Open on GitHub', icon: 'external-link', run: () => this.visit(`${desk.repo.url}/actions?query=${encodeURIComponent(`branch:${name}`)}`) },
      { title: 'Copy its name', icon: 'copy', run: () => this.copy(name) },
      desk.heads?.get(name) ? { title: 'Show its code on GitHub', icon: 'file-code', run: () => this.visit(`${desk.repo.url}/tree/${name.split('/').map(encodeURIComponent).join('/')}`) } : false,
      pull ? { title: `Show pull request #${pull.number}`, icon: 'git-pull-request', run: () => this.inGitHub(pull.number) } : false,
      null,
      { title: 'Ask the Mechanic about it', icon: 'bot', run: () => this.ask(`How do the checks of ${queueOf(name) ? '' : 'the branch '}${calledOf(name)} stand, and what is there to do?`) },
      this.canSwitch(name) && desk.local?.here !== name ? { title: 'Switch to it in a terminal', icon: 'terminal', run: () => this.switchTo(name) } : false,
    ])
  }

  // mayRerun says whether a single job of an attempt can be run again: GitHub takes those of the last one, once it ended.
  mayRerun = (run) => this.desk.may && !run.state.live && this.desk.run(run.id)?.attempt === run.attempt

  jobMenu(at, run, job) {
    at.preventDefault?.()
    const { desk } = this
    const may = this.mayRerun(run)
    this.menu(at, [
      { title: 'Show its log', icon: 'text-search', run: () => this.toLog(run, job) },
      { title: 'Open on GitHub', icon: 'external-link', run: () => this.visit(job.url) },
      { title: 'Copy the link', icon: 'link', run: () => this.copy(job.url) },
      job.state.bad || may ? null : false,
      job.state.bad ? { title: 'Ask why it failed', icon: 'bot', run: () => this.askWhy(run, job) } : false,
      job.state.bad && !neverBegan(job) && !desk.readOnly ? { title: 'Mend it in a run', icon: 'rocket', run: () => this.mend(run, [job]) } : false,
      may ? { title: 'Run it again', icon: 'rotate-ccw', run: () => this.act('rerun-job', { job: job.id }, `${job.name} runs again`) } : false,
    ])
  }

  logMenu(at, run, job, given) {
    const long = !!given && given.lines.reduce((sum, { raw }) => sum + raw.length + 1, 0) > COPIED
    const whole = !given?.missing
    const may = this.mayRerun(run)
    this.menu(at, [
      { title: 'Where it went wrong next', icon: 'circle-x', keys: 'N', disabled: !given, run: () => this.view?.toWrong(1) },
      { title: 'The first line', icon: 'arrow-up', disabled: !given, run: () => this.view?.toEnd(-1) },
      { title: 'The last line', icon: 'arrow-down', disabled: !given, run: () => this.view?.toEnd(1) },
      null,
      whole && !long ? { title: 'Copy all of it', icon: 'copy', disabled: !given, run: () => this.copy(this.textOf(given.lines)) } : false,
      { title: whole ? 'Save it as a file' : 'Save what was read as a file', icon: 'download', disabled: !given, run: () => this.saveLog(run, job, given.lines) },
      job.state.live || !job.from ? false : { title: 'Open all of it in the browser', icon: 'file-text', run: () => this.visit(this.rawOf(run, job)) },
      { title: 'Open the job on GitHub', icon: 'external-link', run: () => this.visit(job.url) },
      job.state.bad || may ? null : false,
      job.state.bad ? { title: 'Ask why it failed', icon: 'bot', run: () => this.askWhy(run, job) } : false,
      may ? { title: 'Run this job again', icon: 'rotate-ccw', run: () => this.act('rerun-job', { job: job.id }, `${job.name} runs again`) } : false,
    ])
  }

  flowMenu(at, flow) {
    const { desk } = this
    this.menu(at, [
      desk.isShown({ kind: 'flow', id: flow.id }) ? false : { title: 'Open it', icon: 'arrow-right', run: () => this.open({ kind: 'flow', id: flow.id }) },
      { title: 'Open on GitHub', icon: 'external-link', run: () => this.visit(flow.own ? `${desk.repo.url}/actions/workflows/${flow.file}` : flow.url) },
      { title: 'Copy the path of its file', icon: 'copy', run: () => this.copy(flow.path) },
      null,
      { title: 'Ask the Mechanic about it', icon: 'bot', run: () => this.ask(`Read the workflow ${flow.name} (${flow.path}): what does it do, what makes it slow, and is something wrong in it?`) },
      flow.own && desk.may ? (flow.on ? { title: 'Turn it off', icon: 'circle-pause', run: () => this.act('disable', { workflow: flow.id }, `${flow.name} is off`) } : { title: 'Turn it on', icon: 'play', run: () => this.act('enable', { workflow: flow.id }, `${flow.name} is on again`) }) : false,
    ])
  }

  startMenu(at, flow) {
    this.starter.open(at, flow)
  }
}
