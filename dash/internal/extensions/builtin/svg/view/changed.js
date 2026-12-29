// changed.js: the drawings that a run of Forge changed, on the page that makes things: which they are at the left, how one
// was and how it is in the middle, and at the right what is other about it and what a person can do with it here.
import { html, nothing, repeat } from '../~kit/html.js'
import { following } from '../~kit/run-files.js'
import { check } from '../doc/check.js'
import { colorsOf } from '../doc/colors.js'
import { Drawing } from '../doc/drawing.js'
import { betterOn } from '../doc/inks.js'
import { folderOf, nameOf } from '../doc/library.js'
import { isShape, viewOf } from '../doc/measure.js'
import { changesOf, HOW, textsOf } from '../doc/run.js'
import { shows } from './colors.js'
import { Compared } from './compared.js'
import { both, grave, inSizes } from './looks.js'
import { COLORS, marksOf, SAME } from './marks.js'
import { exportMenu } from './menu.js'
import { soon } from './soon.js'
import { YOU } from './studio.js'
import { bytes, sizeWords } from './words.js'

const MODES = [
  { value: 'beside', title: 'Side by side' },
  { value: 'wipe', title: 'Slider' },
  { value: 'marks', title: 'Changes' },
  { value: 'after', title: 'After' },
]
const ALONE = { new: 'New: there was none before', gone: 'Gone: this is how it was', moved: 'Moved, and the same as before' }
const MARKS = { came: 'Added', went: 'Removed', other: 'Another colour' }
const DOTS = 7 // colours of a drawing that show
const CODE = 3000 // characters of each look that go to the Illustrator

const idOf = ({ from, was, path, to }) => `${from}:${was ?? ''} ${to}:${path}`
const unix = (text) => text.replace(/\r\n/g, '\n') // git may write the lines of a file as the computer ends them

export class Changed {
  constructor(studio) {
    this.studio = studio
    this.title = 'What a run changed'
    this.compared = new Compared(studio, MODES, 'beside')
    this.hears = following(studio.bridge) // of the run that shows
    this.clear()
  }

  clear() {
    this.about = null // {run, task}
    this.goal = ''
    this.list = null // what run.js lists; null until it is known
    this.path = null // of the one that shows
    this.wanted = null // the path of the one that somebody came for, until the list is there
    this.asked = this.heard = 0 // how often the list was asked for, and which of those the one that shows answers
    this.facts = new WeakMap() // one of the list → {before, after} as drawings, and by the scheme what is other to see
  }

  get one() {
    return this.list?.find((one) => one.path === this.path) ?? null
  }

  // tab is what the page's tab says.
  get tab() {
    return this.path && nameOf(this.path)
  }

  // begin shows what a run changed, or a task of it, and the drawing that somebody came for. Where the run changed no
  // such drawing it is opened as it is.
  async begin({ run, task = '', file = null } = {}) {
    const { studio } = this
    if (run !== this.about?.run || task !== this.about?.task) {
      this.clear()
      this.about = { run, task }
      studio.draw()
    }
    const { went } = studio
    this.wanted = file
    await this.hears(run)
    await this.load()
    if (went === studio.went && file && !this.list?.some((one) => one.path === file) && studio.library.entry(file)) await studio.open(file)
  }

  async load() {
    const { studio, about } = this
    const mine = ++this.asked
    const { goal, list } = await changesOf(studio.bridge, about)
    if (about !== this.about || mine < this.heard) return // another run was asked for meanwhile, or the same one again
    this.heard = mine
    // What was read stays, where it is the same still.
    const read = new Map((this.list ?? []).filter((one) => one.read).map((one) => [idOf(one), one]))
    this.goal = goal
    this.list = Object.keys(HOW).flatMap((how) => list.filter((one) => one.how === how)).map((one) => read.get(idOf(one)) ?? one)
    const there = [this.wanted, this.path].find((path) => this.list.some((one) => one.path === path))
    this.path = there ?? this.list[0]?.path ?? null
    this.wanted = null
    studio.draw()
    // The one that shows is read before the others.
    const missing = this.list.filter((one) => !one.read).sort((a, b) => (b === this.one) - (a === this.one))
    await textsOf(studio.bridge, missing, (one) => (one === this.one ? studio.draw() : this.drawSoon()))
    this.drawSoon()
  }

  drawSoon = soon(() => this.studio.draw(), 120)

  // follow takes in what the run has done since.
  follow = soon(() => this.about && this.studio.place === 'make' && this.studio.attempt(() => this.load()), 800)

  turn(one, { focus = false } = {}) {
    this.path = one.path
    this.wanted = null
    this.studio.now('all')
    const row = document.querySelector('#ways [aria-current="true"]')
    if (focus) row?.focus()
    else row?.scrollIntoView({ block: 'nearest' })
  }

  // step goes to the one before or behind it.
  step(by, how) {
    const { list, one } = this
    const next = list?.[list.indexOf(one) + by]
    if (next) this.turn(next, how)
    return !!next
  }

  press(keys) {
    const by = { ArrowUp: -1, ArrowDown: 1 }[keys]
    if (by) return this.step(by)
    return this.compared.press(keys)
  }

  // ---- one of them

  // known is a drawing of the list as it was and as it is: {before, after}, null where there was or is none.
  known(one) {
    if (!this.facts.has(one)) {
      const [before, after] = [one.before, one.after].map((text) => (text === null ? null : new Drawing(text)))
      const now = after ?? before
      this.facts.set(one, { before, after, marks: {}, better: now && betterOn(now) })
    }
    return this.facts.get(one)
  }

  // marks are what there is to see of what is other, once it is known.
  marks(one) {
    const { studio } = this
    const { before, after, marks } = this.known(one)
    const { ground } = this.compared
    if (!before?.root || !after?.root || before.problem || after.problem) return null
    if (marks[ground] === undefined) {
      marks[ground] = null
      marksOf(before.text, after.text, ground).then((made) => ((marks[ground] = made), studio.draw()), () => {}) // a picture in it does not read
    }
    return marks[ground]
  }

  // stands says what the project's own file is: after or before, as the run has it; other; or none. undefined until it was read.
  stands(one) {
    const { library } = this.studio
    const entry = library.entry(one.path)
    if (!entry) return 'none'
    const { drawing } = library.one(entry)
    if (!drawing) {
      library.drawing(entry).then(() => this.studio.draw(), () => {})
      return undefined
    }
    const text = unix(drawing.text)
    return text === one.after ? 'after' : text === one.before ? 'before' : 'other'
  }

  // back gives the project the drawing as it was.
  back = (one) =>
    this.studio.attempt(async () => {
      const { studio } = this
      const name = nameOf(one.was)
      await studio.act((at) => studio.acts.put(at, [{ path: one.was, content: one.before }], { title: `Put ${name} back`, by: YOU }))
      studio.say(`${name} is back as it was`, 'Undo takes that back.')
    })

  // keep has what the run made wait among the results, to be worked on before the run is merged.
  keep = (one) =>
    this.studio.attempt(async () => {
      const { studio, goal } = this
      studio.must()
      await studio.takes.add({ text: one.after, title: nameOf(one.path), engine: 'run', by: 'a run', folder: folderOf(one.path), about: goal })
      studio.say('Kept', 'A copy waits under Results.')
      studio.draw()
    })

  // toChat is what goes to the Illustrator with the person's next message.
  get toChat() {
    const { one, goal } = this
    if (!one?.read) return []
    const code = (title, text) => (text === null ? `${title}: there was none.` : `${title}:\n${text.trim().slice(0, CODE)}`)
    return [{ id: 'changed', title: nameOf(one.path), icon: 'shapes', text: `${one.path} as a run changed it (${goal}).\n${code('Before', one.before)}\n${code('After', one.after)}` }]
  }

  // ---- which they are

  head() {
    const { studio, about } = this
    const show = async () => {
      await studio.bridge.selection.pick({ run: about.run })
      await studio.bridge.ui.open({ panel: 'selected-run' })
    }
    return html`<button type="button" class="fd-tool" aria-label="Show the run" data-tip="Show the run" ?disabled=${!about} @click=${() => studio.attempt(show)}><fd-icon name="route" size="16"></fd-icon></button>`
  }

  left() {
    const { goal, list, one } = this
    if (!list) return html`<p class="fd-caption about" data-late>Looking up what it changed</p>`
    const groups = Object.entries(HOW).map(([how, title]) => ({ title, ones: list.filter((each) => each.how === how) }))
    return html`<p class="fd-caption about goal" title=${goal}>${goal}</p>
      <div class="changes" @keydown=${(event) => this.walk(event)}>
        ${groups.map(({ title, ones }) => (ones.length ? html`<section class="fd-section"><h3>${title}<span class="fd-spacer"></span><small class="n">${ones.length}</small></h3>
          <div class="shelf">${repeat(ones, (each) => each.path, (each) => this.row(each, each === one))}</div></section>` : nothing))}
      </div>`
  }

  row(one, on) {
    const ground = (one.read && this.known(one).better) || this.studio.ground
    const folder = folderOf(one.path) || 'The project’s own folder'
    return html`<button type="button" class="entry" aria-current=${on} title=${one.path} @click=${() => this.turn(one)}>
      <span class="ground" data-ground=${ground}>${one.read ? html`<svg-look .what=${{ text: one.after ?? one.before, scheme: ground }}></svg-look>` : nothing}</span>
      <span>${nameOf(one.path)}<small>${folder}</small></span>
    </button>`
  }

  walk(event) {
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (!by || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    this.step(by, { focus: true })
  }

  // ---- how it was, and how it is

  middle() {
    const { studio, list, one } = this
    if (!list) return nothing
    if (!list.length) return html`<fd-empty heading="It changed no drawing" description="Every SVG that a run makes, changes or takes away shows here, before and after."></fd-empty>
      <div class="ways"><button type="button" class="fd-key" @click=${() => studio.go('gallery')}><fd-icon name="layout-grid" size="14"></fd-icon>All drawings</button></div>`
    const { before, after, how, read } = one
    const known = read ? this.known(one) : {}
    const now = known.after ?? known.before
    this.compared.under.take(known.better ?? null, idOf(one))
    const { width, height } = now?.root ? viewOf(now).size : { width: 24, height: 24 }
    const text = (said) => (typeof said === 'string' ? { text: said } : null)
    const marks = read ? this.marks(one) : null
    const what = { name: idOf(one) + read, before: text(before), after: text(after), marks: marks?.address, width, height }
    const only = how === 'changed' ? null : how === 'gone' ? 'before' : 'after'
    return this.compared.view(what, { only, alone: ALONE[how], over: !only && this.compared.mode === 'marks' && marks ? this.legend(marks) : nothing })
  }

  legend(marks) {
    const colors = COLORS[this.compared.ground]
    const kinds = Object.keys(MARKS).filter((kind) => marks[kind] >= SAME)
    return html`<div class="fd-float strip">${kinds.length ? kinds.map((kind) => html`<span class="fine"><i class="dot" style=${`background: ${colors[kind]}`}></i>${MARKS[kind]}</span>`) : 'It looks the same'}</div>`
  }

  // ---- what is other

  right() {
    const { studio, one } = this
    if (!one?.read) return null
    const { before, after } = this.known(one)
    const now = after ?? before
    const reads = now.root && !now.problem
    return html`<div class="fd-pane-head">
        <h2 title=${one.path}>${nameOf(one.path)}</h2>
        <button type="button" class="fd-tool" aria-label="Copy it as" data-tip="Copy it as" aria-haspopup="menu" ?disabled=${!reads} @click=${(event) => studio.bridge.menu(event.currentTarget, exportMenu(studio, now, one.path))}><fd-icon name="copy" size="15"></fd-icon></button>
      </div>
      <div class="fd-scroll">
        ${both((scheme) => ({ text: now.text, scheme }))}
        ${reads ? inSizes(now, this.compared.ground) : nothing}
        ${this.does(one)}
        <section class="fd-section">${this.table(before, after)}${this.seen(one)}</section>
        ${this.problems(one, before, after)}
      </div>`
  }

  // does is what a person can do with it here, by how the project's own file stands to the run's.
  does(one) {
    const { studio } = this
    const { locked, readOnly } = studio
    const stands = this.stands(one)
    const key = (icon, title, run, { first = false, disabled = false, tip = nothing } = {}) => html`<button type="button" class="fd-key" data-variant=${first ? 'primary' : nothing} data-tip=${tip} ?disabled=${disabled} @click=${run}><fd-icon name=${icon} size="14"></fd-icon>${title}</button>`
    const open = (title = readOnly ? 'Open' : 'Edit') => key('square-pen', title, () => studio.attempt(() => studio.open(one.path)), { first: true })
    const keep = (first) => key('bookmark', 'Keep a copy', () => this.keep(one), { first, disabled: locked, tip: 'Under Results, to work on it before the run is merged' })
    if (stands === undefined) return html`<div class="keys"></div>`
    if (one.how === 'gone') {
      return stands === 'none'
        ? html`<div class="keys">${key('undo', 'Bring it back', () => this.back(one), { first: true, disabled: locked })}</div>`
        : html`<div class="keys">${open()}</div>${this.fine('Your project still has it. Merging the run takes it away.')}`
    }
    if (stands === 'after') return html`<div class="keys">${open()}${one.how === 'changed' && one.was === one.path ? key('undo', 'Put the old one back', () => this.back(one), { disabled: locked }) : nothing}</div>`
    if (stands === 'other') return html`<div class="keys">${open('Open yours')}${keep(false)}</div>${this.fine('Your project’s file says something else by now.')}`
    return html`<div class="keys">${keep(true)}</div>${this.fine(stands === 'before' ? 'Your project still has the old one. Merging the run brings this one in.' : 'It is not in your project yet. Merging the run brings it in.')}`
  }

  fine = (words) => html`<p class="fine">${words}</p>`

  table(before, after) {
    const { one } = this
    const looks = [before, after].map((drawing) => {
      if (!drawing) return null
      const view = drawing.root ? viewOf(drawing) : null
      const colors = colorsOf(drawing)
      return {
        Size: view && sizeWords(view),
        Shapes: `${[...drawing.elements.values()].filter(isShape).length}`,
        File: bytes(new Blob([drawing.text]).size),
        Colours: colors.map(({ key }) => key).join(' '),
        colors,
      }
    })
    const dots = ({ colors }) => html`<span class="dots">${colors.slice(0, DOTS).map(({ key, value }) => html`<i class="dot" title=${value} style=${`background: ${shows(key)}`}></i>`)}${colors.length > DOTS ? html`<small>+${colors.length - DOTS}</small>` : nothing}</span>`
    const cell = (look, name) => (name === 'Colours' ? (look.colors.length ? dots(look) : 'None') : look[name])
    const rows = ['Size', 'Shapes', 'File', 'Colours']
    const [was, is] = looks
    const where = one.how === 'moved' || (one.was && one.was !== one.path) ? html`<p class="fd-caption">It was <span class="path">${one.was}</span></p>` : nothing
    if (!was || !is) return html`<dl class="facts">${rows.map((name) => html`<dt>${name}</dt><dd>${cell(was ?? is, name)}</dd>`)}</dl>`
    return html`<table class="was">
        <thead><tr><td></td><th scope="col">Before</th><th scope="col">After</th></tr></thead>
        <tbody>${rows.map((name) => html`<tr ?data-same=${was[name] === is[name]}><th scope="row">${name}</th><td>${cell(was, name)}</td><td>${cell(is, name)}</td></tr>`)}</tbody>
      </table>${where}`
  }

  // seen says how much of it looks other.
  seen(one) {
    if (one.how !== 'changed') return nothing
    const marks = this.marks(one)
    if (!marks) return nothing
    const share = marks.came + marks.went + marks.other
    const words = share < SAME ? 'It looks the same: only its code is different.' : `${share < 0.01 ? 'Less than 1' : Math.round(share * 100)} % of what is drawn looks different.`
    return html`<p class="fd-caption">${words}</p>`
  }

  // problems are what is wrong with it since the run, and what was before.
  problems(one, before, after) {
    if (!after) return nothing
    const [was, is] = [before, after].map((drawing) => (drawing ? check(drawing, { name: nameOf(one.path) }) : []))
    const same = ({ id, say }) => `${id} ${say.replace(/[\d.,]+/g, '#')}` // but for how many, or how much
    const only = (list, others) => list.filter((each) => !others.some((other) => same(other) === same(each)))
    const [fresh, mended] = [only(is, was), before ? only(was, is) : []]
    const list = (title, problems, lamp) => (problems.length ? html`<section class="fd-section"><h3>${title}</h3><ul class="problems">${problems.map((each) => html`<li>${lamp(each)}<div><p>${each.say}</p></div></li>`)}</ul></section>` : nothing)
    return html`${list(before ? 'New problems' : 'To look at', fresh, grave)}${list('No longer a problem', mended, () => html`<fd-lamp state="green" decorative></fd-lamp>`)}`
  }
}
