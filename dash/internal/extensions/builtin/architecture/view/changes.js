// changes.js: what changed in the architecture. First the list of what can be compared: what is not committed yet, the
// branch, forge's runs, the latest commits, each with what it does in a few words. Then one of them, said from the top.
import { html, nothing, ref, render } from '../~kit/html.js'
import { wordsOf } from '../map/compare.js'
import { baseOf } from '../read/resolve.js'
import { ago, evidence, plural, sentence } from './words.js'

const MOST = { runs: 12, branches: 10, commits: 14, steps: 30 }

// The groups a comparison is read in, and what of it goes where.
const GROUPS = [
  { title: 'Look at these first', has: (one) => one.tone === 'bad' },
  { title: 'Parts and links', has: (one) => ['part', 'link', 'system', 'moved', 'cycle', 'rule'].includes(one.kind) },
  { title: 'What it answers, stores and needs', has: (one) => ['route', 'table', 'setting', 'package'].includes(one.kind) },
  { title: 'Inside the parts', has: () => true },
]
const ICONS = {
  rule: ['shield-alert', 'shield-check'],
  cycle: ['refresh-cw', 'refresh-cw'],
  system: ['plug-zap', 'unplug'],
  part: ['package-plus', 'package-minus'],
  link: ['link', 'unlink'],
  moved: ['folder-input'],
  route: ['globe', 'globe'],
  table: ['database', 'database'],
  package: ['package', 'package'],
  setting: ['settings', 'settings'],
  size: ['trending-up'],
  small: ['ellipsis', 'ellipsis'],
}
export const iconOfChange = ({ kind, was, tone }) => (kind === 'size' && tone === 'good' ? 'trending-down' : (ICONS[kind][was === 'gone' ? 1 : 0] ?? ICONS[kind][0]))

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
    if (studio.compare) return render(this.open(), this.el)
    if (!this.list && !this.asked) this.read()
    render(this.choice(), this.el)
    return undefined
  }

  // ---- what can be compared

  // read gathers the list; again takes it anew, after something was committed or a run went on.
  read() {
    const { studio } = this
    const { desk } = studio
    this.asked = (async () => {
      const [status, refs, runs] = await Promise.all([desk.status(), desk.refs({ fresh: true }), runsOf(studio)])
      const trunk = await desk.trunk(status.branch)
      const history = status.commit ? await desk.git.history(status.commit, 0, MOST.commits) : []
      if (desk !== studio.desk) return
      const groups = []
      const now = []
      if (status.files.length) now.push({ id: `now ${Date.now()}`, title: 'Not committed yet', note: plural(status.files.length, 'file'), icon: 'pencil', spec: { from: status.commit, to: 'now', direct: true } })
      if (trunk && status.branch && status.commit !== trunk.commit) now.push({ id: `branch ${status.commit} ${trunk.commit}`, title: status.branch, note: `against ${trunk.name}`, icon: 'git-branch', spec: { from: trunk.name, to: status.branch } })
      groups.push({ title: 'Your work', rows: now })
      groups.push({ title: 'Runs', rows: runs.slice(0, MOST.runs).map((run) => ({ id: `run ${run.key} ${run.updated}`, title: run.goal || run.run_id, note: ago(run.updated ?? run.created), icon: 'rocket', lamp: lampOf(run), run })) })
      if (trunk) {
        const others = refs.filter((one) => one.kind === 'branch' && one.name !== status.branch && one.name !== trunk.name && one.commit !== trunk.commit && !one.name.startsWith('forge/')).slice(0, MOST.branches)
        groups.push({ title: 'Branches', rows: others.map((one) => ({ id: `branch ${one.commit} ${trunk.commit}`, title: one.name, note: ago(one.time), icon: 'git-branch', spec: { from: trunk.name, to: one.name } })) })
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
    const { desk, forge } = this.studio
    const { run } = await forge.runs.get({ run: row.run.key }).then((said) => (said.run ? said : { run: said }))
    const pair = await desk.runPair(run)
    row.spec = pair && { ...pair, run: row.run.key }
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
        <p>Pick what to compare. The map shows what it does to the architecture.</p>
        <button type="button" class="fd-key" data-size="small" @click=${(event) => studio.ask('two', event.currentTarget)}><fd-icon name="git-compare" size="14"></fd-icon>Two versions</button>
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
    const note = studio.book.notes[noteKey(compare)]
    const left = new Set(changes)
    const groups = GROUPS.map(({ title, has }) => {
      const own = [...left].filter(has)
      own.forEach((one) => left.delete(one))
      return { title, own }
    }).filter(({ own }) => own.length)
    if (this.steps?.of !== stepsKey(compare)) this.readSteps()
    return html`<div class="fd-scroll list" @keydown=${(event) => this.down(event)}>
      <header class="about">
        <p class="fd-line"><button type="button" class="fd-tool" aria-label="Back to what can be compared" data-tip="Back" data-keys="Escape" @click=${() => this.back()}><fd-icon name="arrow-left" size="15"></fd-icon></button><b class="fd-grow" title=${compare.title}>${compare.title}</b>
          <button type="button" class="fd-tool" aria-label="More about this comparison" aria-haspopup="menu" @click=${(event) => this.more(event.currentTarget)}><fd-icon name="ellipsis" size="15"></fd-icon></button></p>
        <p class="ends"><code title=${compare.one}>${nameOfEnd(compare.from, compare.one)}</code><fd-icon name="arrow-right" size="12"></fd-icon><code title=${compare.now ? 'As it is on the disk' : compare.two}>${compare.now ? 'now' : nameOfEnd(compare.to, compare.two)}</code></p>
        <h2>${compare.headline}</h2>
        <p class="fd-caption">${plural(atlas.root.changed, 'file')} changed${atlas.root.more || atlas.root.less ? `, ${plural(atlas.root.more, 'line')} more in some and ${plural(atlas.root.less, 'line')} less in others` : ''}</p>
        ${note ? html`<div class="note"><fd-markdown .text=${note.text}></fd-markdown><small>Written by ${note.by || 'the Architect'}</small></div>` : nothing}
        <div class="keys">
          <button type="button" class="fd-key" data-size="small" @click=${() => studio.explain()}><fd-icon name="sparkles" size="14"></fd-icon>${note ? 'Explain it again' : 'Explain it'}</button>
          <button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => this.copy()}><fd-icon name="copy" size="14"></fd-icon>Copy as text</button>
        </div>
      </header>
      ${groups.length
        ? groups.map(({ title, own }) => html`<section><h3>${title}</h3><ul class="rows">${own.map((one) => this.change(one))}</ul></section>`)
        : html`<fd-empty heading="The architecture stays as it is" description=${atlas.root.changed ? 'The files changed only inside: the same parts, the same links between them.' : 'The two are the same.'}></fd-empty>`}
      ${this.steps?.rows.length > 1 && !compare.step ? html`<section><h3>Step by step</h3><ul class="rows">${this.steps.rows.map((row) => this.row(row))}</ul></section>` : nothing}
    </div>`
  }

  change(one) {
    const { studio } = this
    const on = studio.change === one.id
    return html`<li class="item" ?data-on=${on}>
      <button type="button" class="row say" data-was=${one.tone === 'bad' ? 'bad' : one.was} aria-expanded=${on} @click=${() => (on ? studio.pickChange(null, { show: false }) : studio.pickChange(one.id))}>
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
      ${one.broken?.rule?.why ? html`<p>${one.broken.rule.why}</p>` : nothing}
      ${one.moves ? html`<ul class="proof">${one.moves.slice(0, 20).map(([from, to]) => html`<li><button type="button" class="line" @click=${() => studio.pick([to], { show: true })}><span>${baseOf(to)}</span></button><small>from ${from}</small></li>`)}</ul>` : nothing}
      ${names ? html`<ul class="proof">${names.slice(0, 40).map((item) => html`<li><button type="button" class="line" title=${item.path} @click=${() => studio.peek({ path: item.path, line: item.line, side: item.side })}><span>${item.text}</span></button><small>${baseOf(item.path)}${item.line ? `:${item.line}` : ''}</small></li>`)}</ul>` : one.moves ? nothing : evidence(studio, one.at)}
      <div class="keys">
        <button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => studio.talk(`What does this change mean, and is it a good idea? “${wordsOf(studio.atlas, one.say)}”`)}><fd-icon name="sparkles" size="13"></fd-icon>Ask</button>
        ${one.tone === 'bad' ? html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => studio.mend(wordsOf(studio.atlas, one.say), one)}><fd-icon name="rocket" size="13"></fd-icon>Mend it with a run</button>` : nothing}
      </div>`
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
    desk.git
      .history(compare.two, 0, MOST.steps)
      .then((commits) => {
        if (this.steps?.of !== of) return
        const end = commits.findIndex((one) => one.commit === compare.one)
        const own = end < 0 ? [] : commits.slice(0, end)
        this.steps.rows = own.filter((one) => one.parent).map((one) => ({ id: `commit ${one.commit}`, title: titleOfCommit(one.about), note: ago(one.time), icon: 'git-commit-horizontal', step: true, spec: { from: one.parent, to: one.commit, direct: true } }))
        studio.draw()
      })
      .catch(() => {})
  }

  // ---- what one can do with it

  more(at) {
    const { studio } = this
    const { compare } = studio
    studio.forge.menu(at, [
      { title: 'Compare the other way round', icon: 'arrow-right-left', disabled: compare.now, run: () => studio.attempt(() => studio.compareWith({ ...specOnly(compare), from: compare.two, to: compare.one, direct: true })) },
      { title: 'Compare with another version …', icon: 'git-compare', run: () => studio.ask('two', at) },
      null,
      { title: 'Copy as text', icon: 'copy', run: () => this.copy() },
      { title: 'Save as Markdown', icon: 'download', run: () => studio.attempt(() => studio.save('changes')) },
      ...(compare.run ? [null, { title: 'Go to the run', icon: 'rocket', run: () => studio.attempt(() => studio.forge.selection.pick({ run: compare.run, task: null })) }] : []),
    ])
  }
  copy() {
    const { studio } = this
    return studio.attempt(async () => {
      await studio.forge.ui.copy({ text: markdownOf(studio) })
      await studio.forge.ui.toast({ title: 'Copied', lamp: 'green' })
    })
  }
}

const specOnly = ({ id, title, icon, note, from, to, direct, run }) => ({ id, title, icon, note, from, to, direct, run })
const stepsKey = ({ one, two, now }) => `${one} ${now ? 'now' : two}`
export const noteKey = ({ one, two, now }) => `${one.slice(0, 12)}..${now ? 'now' : two.slice(0, 12)}`
export const nameOfEnd = (ref, commit) => (/^[0-9a-f]{12,}$/.test(ref) ? commit.slice(0, 8) : ref)
// A merge says which branch it took in: that is what the step is about.
const titleOfCommit = (about) => /^Merge (?:remote-tracking )?(?:branch|pull request) '?([^' ]+)'?/.exec(about)?.[1]?.replace(/^forge\/[^/]+\//, '') ?? about

// markdownOf writes a comparison for a pull request, a message or a note.
export function markdownOf(studio) {
  const { compare, atlas, book } = studio
  const note = book.notes[noteKey(compare)]
  const left = new Set(compare.changes)
  const lines = [`## Architecture: ${compare.title}`, '', `**${compare.headline}.** From \`${nameOfEnd(compare.from, compare.one)}\` to \`${compare.now ? 'now' : nameOfEnd(compare.to, compare.two)}\`, ${plural(atlas.root.changed, 'file')} changed.`]
  if (note) lines.push('', note.text)
  for (const { title, has } of GROUPS) {
    const own = [...left].filter(has)
    own.forEach((one) => left.delete(one))
    if (!own.length) continue
    lines.push('', `### ${title}`, '')
    for (const one of own) {
      const at = [...new Set(one.at.filter(({ line }) => line > 0).map(({ path, line }) => `\`${path}:${line}\``))]
      lines.push(`- ${wordsOf(atlas, one.say)}${at.length ? ` (${at.slice(0, 3).join(', ')}${at.length > 3 ? `, and ${at.length - 3} more` : ''})` : ''}`)
    }
  }
  return `${lines.join('\n')}\n`
}

// ---- forge's runs of the project

async function runsOf({ forge, project }) {
  try {
    const { runs = [] } = await forge.runs.list()
    return runs.filter((run) => run.repo === project.root && !run.removed).sort((a, b) => (b.updated ?? b.created) - (a.updated ?? a.created))
  } catch {
    return [] // the page does without them
  }
}
export function lampOf({ counts = {} }) {
  if (counts.FAILED || counts.BLOCKED) return 'red'
  if (counts.RUNNING || counts.PENDING || counts.READY) return 'amber'
  return counts.MERGED ? 'green' : 'off'
}
