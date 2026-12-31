// changes.js: what changed in the architecture. First the list of what can be compared: what is not committed yet, the
// branch, forge's runs, the latest commits, each with what it does in a few words. Then one of them, said from the top.
import { html, nothing, ref, render } from '../~kit/html.js'
import { plain, runsHere, taskOf, titlesOf } from '../desk.js'
import { unmappedWords, wordsOf } from '../map/compare.js'
import { feltIn } from '../map/felt.js'
import { grouped, markdownOf, noteKey } from '../map/told.js'
import { baseOf } from '../read/resolve.js'
import { SHARED } from '../system.js'
import { toExplain } from './goal.js'
import { iconOfChange } from './icons.js'
import { pullOf, toNewPull, toPull } from './meet.js'
import { story } from './story.js'
import { ago, evidence, mendKey, partKey, plural, sentence, sizes, talkKey, within } from './words.js'

const MOST = { runs: 12, branches: 10, commits: 14, steps: 30 }

export class Changes {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.fresh()
    // What a branch does is worked out when its row comes in sight, one after the other.
    this.eye = new IntersectionObserver((seen) => {
      for (const { target, isIntersecting } of seen) {
        if (isIntersecting) this.wanted.add(target.dataset.id)
        else this.wanted.delete(target.dataset.id)
      }
      this.work()
    })
  }
  fresh() {
    this.list = null
    this.wanted = new Set()
    this.told = new Map() // id of a row to what the desk tells of it
    this.steps = null
    this.asked = null
  }

  draw() {
    const { studio } = this
    if (!studio.desk) return render(nothing, this.el)
    if (studio.film.on) return render(story(studio, (one) => this.change(one)), this.el)
    if (studio.compare) return render([this.away(), this.open()], this.el)
    if (!this.list && !this.asked) this.read()
    render([this.away(), this.choice()], this.el)
    return undefined
  }

  // away is a branch that was asked for and that this clone has not, or not all of: what is missing, and the key that
  // brings it.
  away() {
    const { studio } = this
    const { away, readOnly } = studio
    if (!away) return nothing
    const { older, title } = away
    return html`<div class="note away" role="status">
      <p><b>${title}</b> ${older ? 'has newer commits than this clone.' : 'is not in this clone yet.'} ${readOnly ? 'The app is open to look only, so it can’t be fetched here.' : `Fetch ${older ? 'them' : 'it'} to see what ${older ? 'they do' : 'it does'}.`}</p>
      <div class="keys">
        ${readOnly ? nothing : html`<button type="button" class="fd-key" data-size="small" data-variant="primary" ?disabled=${!!studio.work} @click=${() => studio.attempt(() => studio.fetchAway())}><fd-icon name="git-branch" size="14"></fd-icon>Fetch ${older ? 'them' : 'it'}</button>`}
        ${older ? html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => studio.letAway({ older })}>See what is here</button>` : nothing}
        <button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => studio.letAway()}>Not now</button>
      </div>
    </div>`
  }

  // ---- what can be compared

  // read gathers the list; again takes it anew, after something was committed or a run went on.
  read() {
    const { studio } = this
    const { desk } = studio
    this.asked = (async () => {
      if (studio.system) return this.readSystem()
      const [status, refs, runs] = await Promise.all([desk.status(), desk.refs({ fresh: true }), runsOf(studio)])
      // One's own branch is held against the one it began from; when that is where one works, the others still are.
      const [over, trunk] = [await desk.trunk(status.branch), await desk.trunk()]
      const history = status.commit ? await desk.git.history(status.commit, 0, MOST.commits) : []
      if (desk !== studio.desk) return
      const groups = []
      const now = []
      if (status.files.length) now.push({ id: `now ${Date.now()}`, title: 'Not committed yet', note: plural(status.files.length, 'file'), icon: 'pencil', spec: { from: status.commit, to: 'now', direct: true } })
      if (over && status.branch && status.commit !== over.commit) now.push({ id: `branch ${status.commit} ${over.commit}`, title: status.branch, note: `against ${over.name}`, icon: 'git-branch', spec: { from: over.name, to: status.branch, branch: status.branch, base: plain(over) } })
      groups.push({ title: 'Your work', rows: now })
      groups.push({ title: 'Runs', rows: runs.slice(0, MOST.runs).map((run) => ({ id: `run ${run.key} ${run.updated}`, title: run.goal || run.run_id, note: ago(run.updated ?? run.created), icon: 'rocket', lamp: lampOf(run), run })) })
      if (trunk) {
        // A branch that only a remote has is one of somebody else's.
        const own = new Set(refs.filter((one) => one.kind === 'branch').map((one) => one.name))
        const others = refs.filter((one) => (one.kind === 'branch' || (one.kind === 'remote' && !own.has(plain(one)))) && plain(one) !== status.branch && plain(one) !== plain(trunk) && one.commit !== trunk.commit && !one.name.startsWith('forge/')).slice(0, MOST.branches)
        groups.push({ title: 'Branches', rows: others.map((one) => ({ id: `branch ${one.commit} ${trunk.commit}`, title: plain(one), note: ago(one.time), icon: 'git-branch', spec: { from: trunk.name, to: one.name, called: [plain(trunk), plain(one)], branch: plain(one), base: plain(trunk) } })) })
      }
      groups.push({ title: 'Latest commits', rows: history.filter((one) => one.parent).map((one) => ({ id: `commit ${one.commit}`, title: one.about, note: ago(one.time), who: one.who, icon: 'git-commit-horizontal', spec: { from: one.parent, to: one.commit, direct: true } })) })
      this.list = groups.filter((group) => group.rows.length)
      this.refs = refs
    })()
      .catch((error) => {
        this.list = []
        studio.fail(error)
      })
      .finally(() => {
        this.asked = null
        studio.draw()
      })
  }
  // readSystem gathers what can be compared in a system: what the project one is in changes, and what of all of them is on
  // this computer only.
  async readSystem() {
    const { studio } = this
    const { desk, project } = studio
    const own = desk.memberOf(project)
    const groups = [{ title: 'All repositories', rows: [{ id: `here ${Date.now()}`, title: 'What is on this computer', note: 'against what is shared', icon: 'laptop', spec: { from: SHARED, to: 'now', called: ['shared', 'here'] } }] }]
    if (own) {
      const [status, refs, runs, trunk] = [await own.desk.status(), await own.desk.refs(), await runsOf(studio), await desk.sharedOf(own)]
      if (desk !== studio.desk) return
      const of = own.id
      const against = (to) => ({ of, from: SHARED, to, called: [trunk.name, to === 'now' ? 'now' : to] })
      const mine = []
      if (status.files.length || status.commit !== trunk.commit) mine.push({ id: `now ${of} ${Date.now()}`, title: status.branch || 'What is checked out', note: status.files.length ? `with ${plural(status.files.length, 'file')} not committed` : `against ${trunk.name}`, icon: 'pencil', spec: { ...against('now'), ...(status.branch && { branch: status.branch, base: trunk.name.replace(/^origin\//, '') }) } })
      groups.unshift({ title: `Your work in ${of}`, rows: mine })
      groups.push({ title: `Runs in ${of}`, rows: runs.slice(0, MOST.runs).map((run) => ({ id: `run ${run.key} ${run.updated} in ${of}`, title: run.goal || run.run_id, note: ago(run.updated ?? run.created), icon: 'rocket', lamp: lampOf(run), run })) })
      const branches = refs.filter((one) => one.kind === 'branch' || !refs.some((other) => other.kind === 'branch' && other.name === plain(one)))
      const others = branches.filter((one) => one.kind !== 'tag' && plain(one) !== status.branch && plain(one) !== plain({ kind: 'remote', name: trunk.name }) && one.commit !== trunk.commit && !one.name.startsWith('forge/')).slice(0, MOST.branches)
      groups.push({ title: `Branches of ${of}`, rows: others.map((one) => ({ id: `branch ${one.commit} ${trunk.commit} in ${of}`, title: plain(one), note: ago(one.time), icon: 'git-branch', spec: { ...against(one.name), branch: plain(one) } })) })
    }
    this.list = groups.filter((group) => group.rows.length)
  }
  again() {
    if (this.list && !this.asked) this.read()
  }

  // work has the rows in sight told, one at a time, with room between for the map.
  async work() {
    if (this.busy) return
    this.busy = true
    const { studio } = this
    try {
      for (;;) {
        const id = [...this.wanted].find((one) => !this.told.has(one))
        const row = id && this.rowOf(id)
        if (!row || studio.work) break
        this.told.set(id, null)
        const said = await this.tell(row).catch(() => ({ words: 'This could not be compared' }))
        this.told.set(id, said)
        studio.draw()
        await new Promise((resolve) => setTimeout(resolve, 30))
      }
    } finally {
      this.busy = false
    }
  }
  rowOf(id) {
    return [...(this.list ?? []).flatMap((group) => group.rows), ...(this.steps?.rows ?? [])].find((row) => row.id === id) ?? null
  }
  async tell(row) {
    const { desk } = this.studio
    const spec = await this.specOf(row)
    return spec ? desk.told(spec) : { words: 'Its commits are no longer here' }
  }
  // specOf is what a row compares; of a run it is asked for when it is needed.
  async specOf(row) {
    if (row.spec !== undefined) return row.spec
    const run = row.run.key
    row.spec = await this.studio.desk.pairFor({ run }).then(({ of, from, to, called, branch, base }) => ({ of, from, to, called, branch, base, run }), () => null)
    return row.spec
  }

  choose(row) {
    const { studio } = this
    return studio.attempt(async () => {
      const spec = await this.specOf(row)
      if (!spec) throw new Error('This run’s branch and commits are no longer in the repository')
      this.whole = studio.compare && row.step ? this.whole : null
      await studio.compareWith({ ...spec, id: row.id, title: row.title, icon: row.icon, note: row.note, ...(row.step && { step: true }) })
    })
  }

  row(row) {
    const said = this.told.get(row.id)
    return html`<li>
      <button type="button" class="row" data-id=${row.id} ?data-on=${this.studio.compare?.id === row.id} ${ref((el) => el && this.eye.observe(el))} @click=${() => this.choose(row)}>
        <span class="top">
          ${row.lamp ? html`<fd-lamp state=${row.lamp}></fd-lamp>` : html`<fd-icon name=${row.icon} size="14"></fd-icon>`}
          <b title=${row.title}>${row.title}</b>
          <small>${row.note}</small>
        </span>
        <span class="said" ?data-bad=${said?.bad > 0}>${said ? said.words : html`<i class="wait"></i>`}</span>
      </button>
    </li>`
  }

  choice() {
    const { list, studio } = this
    return html`<div class="fd-scroll list">
      <div class="lead">
        <p>${studio.system ? 'Pick what to compare. The map shows what it does to the other repositories.' : 'Pick what to compare. The map shows what it does to the architecture.'}</p>
        ${studio.system ? nothing : html`<div class="keys">
          <button type="button" class="fd-key" data-size="small" @click=${(event) => studio.ask('two', event.currentTarget)}><fd-icon name="git-compare" size="14"></fd-icon>Two versions</button>
          ${studio.home ? nothing : html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => studio.film.open())}><fd-icon name="history" size="14"></fd-icon>See how it grew</button>`}
        </div>`}
      </div>
      ${list
        ? list.length
          ? list.map((group) => html`<section><h3>${group.title}</h3><ul class="rows">${group.rows.map((row) => this.row(row))}</ul></section>`)
          : html`<fd-empty heading="Nothing to compare yet" description="After the second commit it shows here what each one does."></fd-empty>`
        : html`<p class="fd-caption pad">Looking what there is …</p>`}
    </div>`
  }

  // ---- one comparison

  open() {
    const { studio } = this
    const { compare, atlas } = studio
    const { changes = [] } = compare
    const felt = studio.felts.get('')
    const note = studio.book.notes[noteKey(compare)]
    const groups = grouped(changes)
    if (this.steps?.of !== stepsKey(compare)) this.readSteps()
    return html`<div class="fd-scroll list" @keydown=${(event) => this.down(event)}>
      <header class="about">
        <p class="fd-line">${studio.canLeave ? html`<button type="button" class="fd-tool" aria-label=${studio.home ? 'Back to what the run does' : 'Back to what can be compared'} data-tip="Back" data-keys="Escape" @click=${() => this.back()}><fd-icon name="arrow-left" size="15"></fd-icon></button>` : nothing}<b class="fd-grow" title=${compare.title}>${compare.title}</b>
          <button type="button" class="fd-tool" aria-label="More about this comparison" aria-haspopup="menu" @click=${(event) => this.more(event.currentTarget)}><fd-icon name="ellipsis" size="15"></fd-icon></button></p>
        <h2>${compare.headline}</h2>
        ${atlas.root.changed ? html`<p class="fd-caption">${plural(atlas.root.changed, 'file')} changed ${sizes(atlas.root)}</p>` : nothing}
        ${atlas.root.changed && !groups.length ? html`<p class="fd-caption">They have the same parts, and the same links between them.</p>` : nothing}
        ${atlas.unmapped.length ? html`<p class="fd-caption">${unmappedWords(atlas)}</p>` : nothing}
        ${felt?.doors.length ? html`<p class="fd-caption">${feltIn(felt)}</p>` : nothing}
        ${compare.bare?.lines ? html`<p class="fd-caption">No test ran ${plural(compare.bare.lines, 'changed line')} of ${compare.bare.told}.</p>` : nothing}
        ${note ? html`<div class="note"><fd-markdown .text=${note.text}></fd-markdown><small>Written by ${within(note.by)}</small></div>` : nothing}
        ${atlas.root.changed || atlas.unmapped.length ? html`<div class="keys">
          ${talkKey(studio, note ? 'Explain it again' : 'Explain it', toExplain(compare), { variant: '' })}
          <button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => this.copy()}><fd-icon name="copy" size="14"></fd-icon>Copy as text</button>
        </div>` : nothing}
      </header>
      ${groups.map(({ title, own }) => html`<section><h3>${title}</h3><ul class="rows">${own.map((one) => this.change(one))}</ul></section>`)}
      ${this.steps?.rows.length > 1 && !compare.step ? html`<section><h3>Step by step</h3><ul class="rows">${this.steps.rows.map((row) => this.row(row))}</ul></section>` : nothing}
    </div>`
  }

  change(one) {
    const { studio } = this
    const on = studio.change === one.id
    return html`<li class="item" ?data-on=${on}>
      <button type="button" class="row say" data-was=${one.tone || one.was} aria-expanded=${on} @click=${() => (on ? studio.pickChange(null, { show: false }) : studio.pickChange(one.id))}>
        <fd-icon name=${iconOfChange(one)} size="15"></fd-icon><span>${sentence(studio, one.say)}</span>
      </button>
      ${on ? html`<div class="more-of">${this.detail(one)}</div>` : nothing}
    </li>`
  }

  detail(one) {
    const { studio } = this
    const names = one.items ?? one.packages?.map(({ name, version, was, path }) => ({ text: was ? `${name} ${was} → ${version}` : `${name} ${version}`, path, line: 0 }))
    return html`
      ${one.kind === 'cycle' && one.was === 'new' ? html`<p>None of them can be understood, tested or moved without the others.</p>` : nothing}
      ${one.size ? html`<p>${one.size}</p>` : nothing}
      ${this.around(one)}
      ${one.broken?.rule?.why ? html`<p>${one.broken.rule.why}</p>` : nothing}
      ${one.moves ? html`<ul class="proof">${one.moves.slice(0, 20).map(([from, to]) => html`<li><button type="button" class="line" @click=${() => studio.pick([to], { show: true })}><span>${baseOf(to)}</span></button><small>from ${from}</small></li>`)}</ul>` : nothing}
      ${names ? html`<ul class="proof">${names.slice(0, 40).map((item) => html`<li><button type="button" class="line" title=${item.path} @click=${() => studio.peek({ path: item.path, line: item.line, side: item.side })}><span>${item.text}</span></button><small>${baseOf(item.path)}${item.line ? `:${item.line}` : ''}</small></li>`)}</ul>` : one.moves ? nothing : evidence(studio, one.at)}
      <div class="keys">
        ${talkKey(studio, 'Ask', `What does this change mean, and is it a good idea? “${wordsOf(studio.atlas, one.say)}”`)}
        ${one.tone === 'bad' ? mendKey(studio, 'Mend it with a run', wordsOf(studio.atlas, one.say), one) : nothing}
      </div>`
  }

  // around are the parts a new one leans on, and those that use it already.
  around({ uses = [], used = [] }) {
    const { studio } = this
    const list = (title, all, way) => (all.length ? html`<div class="around"><h4>${title}</h4>${all.slice(0, 6).map((id) => partKey(studio, id, { way }))}${all.length > 6 ? html`<small>and ${all.length - 6} more</small>` : nothing}</div>` : nothing)
    return html`${list('Uses', uses, 'uses')}${list('Used by', used, 'used')}`
  }

  // down moves through the sentences with the arrows.
  down(event) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step || !event.target.classList.contains('row')) return
    const keys = [...this.el.querySelectorAll('.row')]
    const next = keys[keys.indexOf(event.target) + step]
    if (!next) return
    event.preventDefault()
    next.focus()
  }

  back() {
    const { studio } = this
    const { step } = studio.compare
    // From one step of a branch back to the branch.
    if (step && this.whole) {
      const spec = this.whole
      this.whole = null
      return studio.attempt(() => studio.compareWith(spec))
    }
    studio.leaveCompare()
    return undefined
  }

  // ---- the commits of a branch, each compared with the one before

  readSteps() {
    const { studio } = this
    const { compare, desk } = studio
    const of = stepsKey(compare)
    if (compare.step) return
    this.steps = { of, rows: [] }
    this.whole = { ...specOnly(compare) }
    if (compare.now) return
    const named = compare.run ? desk.run(compare.run).then(titlesOf, () => new Map()) : new Map()
    Promise.all([desk.before(compare, MOST.steps), named])
      .then(([commits, titles]) => {
        if (this.steps?.of !== of) return
        const end = commits.findIndex((one) => one.commit === compare.one)
        const own = end < 0 ? [] : commits.slice(0, end)
        this.steps.rows = own.filter((one) => one.parent).map((one) => ({ id: `commit ${one.commit}`, title: titles.get(taskOf(one.about)) || titleOfCommit(one.about), note: ago(one.time), icon: 'git-commit-horizontal', step: true, spec: { of: compare.of, from: one.parent, to: one.commit, direct: true, run: compare.run, branch: compare.branch } }))
        studio.draw()
      })
      .catch(() => {})
  }

  // ---- what one can do with it

  more(at) {
    const { studio } = this
    const { compare, forge, meets } = studio
    const pull = meets.github && !studio.mute && pullOf(compare)
    const newPull = () => toNewPull(forge, pull, { title: compare.title, commits: this.steps?.rows.map((row) => row.title), body: this.text({ within: true }) })
    studio.forge.menu(at, [
      { title: 'Compare the other way round', icon: 'arrow-right-left', disabled: compare.now, run: () => studio.attempt(() => studio.compareWith({ ...specOnly(compare), from: compare.two, to: compare.one, direct: true, run: undefined, branch: undefined, called: compare.called?.toReversed() })) },
      { title: 'Compare with another version …', icon: 'git-compare', disabled: !!studio.system, run: () => studio.ask('two', at) },
      null,
      { title: 'Copy as text', icon: 'copy', run: () => this.copy() },
      { title: 'Save as Markdown', icon: 'download', run: () => studio.attempt(() => studio.save('changes')) },
      ...(pull ? [null, { title: pull.pull ? `Go to pull request #${pull.pull}` : 'Go to its pull request', icon: 'git-pull-request', run: () => studio.attempt(() => toPull(forge, pull, compare)) }] : []),
      ...(pull && !pull.pull ? [{ title: 'Start a pull request with this text …', icon: 'git-pull-request-create', run: () => studio.attempt(newPull) }] : []),
      ...(compare.run ? [null, { title: 'Go to the run', icon: 'rocket', run: () => studio.attempt(() => studio.forge.selection.pick({ run: compare.run, task: null })) }] : []),
    ])
  }
  text(how) {
    const { compare, atlas, book } = this.studio
    return markdownOf({ compare, atlas, book, felt: this.studio.felt, ...how })
  }
  copy() {
    return this.studio.copy(this.text())
  }
}

const specOnly = ({ id, title, icon, note, of, from, to, direct, run, task, called, branch, base, pull }) => ({ id, title, icon, note, of, from, to, direct, run, task, called, branch, base, pull })
const stepsKey = ({ one, two, now }) => `${one} ${now ? 'now' : two}`
// A merge says which branch it took in: that is what the step is about.
const titleOfCommit = (about) => taskOf(about) || about

// ---- forge's runs of the project

async function runsOf({ forge, project }) {
  try {
    const { runs = [] } = await forge.runs.list()
    return runsHere(runs, project.root).sort((a, b) => (b.updated ?? b.created) - (a.updated ?? a.created))
  } catch {
    return [] // the page does without them
  }
}

const ASKS = ['NEEDS_INPUT', 'NEEDS_DECISION', 'EXTERNAL']
const BROKE = ['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT']
const IN = ['MERGED', 'PASS', 'NOCHANGES']

// lampOf is how a run stands, as the app's own lists have it: amber is for one at work now.
export function lampOf({ counts = {}, task_count: all = 0, at_work: works, approval }) {
  const some = (states) => states.reduce((n, state) => n + (counts[state] ?? 0), 0)
  if (works || counts.RUNNING) return 'amber'
  if (some(ASKS) || approval === 'waiting') return 'hollow-red'
  if (some(BROKE)) return 'red'
  return all && some(IN) >= all ? 'green' : 'hollow-amber'
}
