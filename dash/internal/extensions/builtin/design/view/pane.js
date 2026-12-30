// pane.js: the right pane with nothing picked: the board itself: what it is about, what the check found, what
// was done to it, and the way from here to a run.
import { rgba } from '../~kit/controls.js'
import { html, live, nothing, typing } from '../~kit/html.js'
import { componentsOf } from '../doc/components.js'
import * as css from '../doc/css.js'
import { folded, goesAlong, mendAll, titleOf, together } from '../doc/found.js'
import { goalOf } from '../doc/goal.js'
import { isStrict, looking, usersOf } from '../doc/health.js'
import { nameIn } from '../doc/home.js'
import { sheetsFor } from '../doc/links.js'
import { shownIn } from '../doc/modes.js'
import { notesOf } from '../doc/notes.js'
import { askedOnly, askOnly } from '../doc/only.js'
import { lasting } from '../doc/selector.js'
import { command } from './commands.js'
import { checkBoard, hasDark, reviewing } from './check.js'
import { edit } from './copies.js'
import { bitByBit } from './soon.js'
import { spareView } from './spare.js'
import { canMake, canUse, make, use } from './system.js'
import { deleted, row, versionsOf } from './versions.js'

const MOST = 40 // problems and steps shown
const FIRST = 6 // problems shown before somebody asks for all of them

const count = (n, one, more) => `${n} ${n === 1 ? one : more}`
const day = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric' })
const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const when = (at) => (Date.now() - at < 20 * 3600_000 ? hour : day).format(at)
const lamp = (found) => html`<fd-lamp state=${found.some((one) => one.grave) ? 'red' : found.length ? 'hollow-amber' : 'green'} label=${found.length ? `${found.length} to see to` : 'nothing to mend'}></fd-lamp>`
// foundBy are the things that the selector of a rule finds on a frame, whatever their state.
const foundBy = (view, selector) => {
  try {
    return view?.find(css.scopedSelector(lasting(selector).text)) ?? []
  } catch {
    return [] // one that this browser does not know
  }
}

// unseen are the components that have no frame on the board, as frames: the check looks at them, too.
const unseen = (board) => componentsOf(board).filter(({ name, file, system }) => !system && !board.frames.some((frame) => frame.file === file) && nameIn(file) === name).map(({ name, file }) => ({ id: `component:${name}`, title: name, file, width: 640, height: 480, own: name }))

export class Pane {
  constructor(studio) {
    this.studio = studio
    this.checked = new Map() // frame id -> {said, view, came, found, when}
    this.looked = null // the view of the frame that is looked at, what it was drawn from and what had come of it
    this.shown = new Set() // the lists that show every problem, not only the first: 'check', 'system'
    this.kept = null // what there is to say of the board's design system: {said, findings, score}
    this.asked = null // whether somebody said that the board is held to its system: {board, value}
    this.users = null // of a design system, the boards that use it: {board, list}
  }

  // look goes through the first frame that next names, as it is drawn, as its other scheme has it and, of a component, as each of
  // its variants, in bits (soon.js). Those are drawn where nobody sees them. Once no frame is left it looks at the design system.
  *look(board, next) {
    const frame = next()
    if (!frame) return yield* this.lookAtSystem(board)
    const [said, when] = [this.says(frame), Date.now()]
    const view = frame.own ? (this.apart ??= spareView()) : this.studio.canvas.viewOf(frame.id)
    if (!view) return
    view.isHeld = true
    const env = { width: frame.width, height: frame.height, ...shownIn(frame, this.studio) }
    if (frame.own) yield* view.drawing(board, frame.file, env)
    const { drawn, came } = view
    this.looked = { view, drawn, came }
    let found = []
    try {
      found = yield* reviewing(board, frame, view, (this.spare ??= spareView()))
    } catch (error) {
      reportError(error) // no more is said of this one until it changes, and the others have their turn
    }
    // One view shows all of these components, one after the other: a mend has its own drawn again.
    if (frame.own) found = found.map((one) => ({ ...one, own: frame.own, ...(one.mend && { mend: { ...one.mend, work: (draft, keys) => (view.draw(board, frame.file, env), one.mend.work(draft, keys)) } }) }))
    this.checked.set(frame.id, { said, view, came: frame.own ? view.came : came, found: this.sinceWhen(board, frame, found), when })
  }

  *lookAtSystem(board) {
    const said = this.saysSystem(board)
    let got = { findings: [], score: null }
    try {
      got = yield* looking(board, { strict: this.isHeld(board), work: rgba, users: this.users?.board === board ? this.users.list : [] })
    } catch (error) {
      reportError(error)
    }
    this.kept = { said, ...got }
  }
  saysSystem = (board) => `${board.name} ${board.turns} ${this.isHeld(board)} ${this.users?.board === board}`
  isHeld = (board) => isStrict(board, this.asked?.board === board ? this.asked.value : null)

  // sinceWhen says of what is newly found on a frame that a change on another frame made it, where that one shows the same page:
  // since is {title, by, frame}, the step and where it was made, null where nobody can tell any more.
  sinceWhen(board, frame, found) {
    const before = this.checked.get(frame.id)
    if (!before) return found
    const { list, at } = board.steps
    // The last one may still be on its way to the files.
    const step = [...list.slice(0, at), board.last?.step].filter(Boolean).findLast((one) => one.when >= before.when && one.files.some(({ path }) => path === frame.file))
    const look = step && this.studio.looks.get(step.id)
    // Where an AI made one, its marks say (theirs.js).
    const marks = step && step.by !== 'You' ? this.studio.marks.filter(({ by }) => by === step.by) : []
    const from = [...(look?.after ?? []), ...(look?.before ?? []), ...marks].map((item) => board.frame(item.frame)).find((one) => one?.file === frame.file)
    return found.map((one) => {
      const was = before.found.find(({ id }) => id === one.id)
      const since = was ? was.since : step && (from ? from.id !== frame.id : step.by !== 'You') ? { title: step.title, by: step.by, frame: from?.id ?? null } : null
      return since ? { ...one, since } : one
    })
  }

  // isDone says that a frame was looked at as it is, with all its pictures and typefaces that have come.
  isDone(frame) {
    const at = this.checked.get(frame.id)
    return !!at && at.said === this.says(frame) && at.came === at.view.came
  }

  // says is all that a frame shows itself by.
  says(frame) {
    const { board } = this.studio
    return [frame.file, frame.width, frame.height, JSON.stringify(shownIn(frame, this.studio)), board.text(frame.file), ...[...board.texts].filter(([path]) => path.endsWith('.css')).map(([, text]) => text), board.assets.length, board.frames.length].join('\u0000')
  }

  // check goes through the frames when there is nothing else to do, one at a time, and again through those
  // that changed.
  check() {
    const { studio, checked } = this
    const { board } = studio
    if (this.of !== board) {
      this.of = board
      checked.clear()
      this.kept = null
      this.callOff?.()
      this.rest()
      this.readAsked(board)
      if (board.isSystem) studio.attempt(() => this.readUsers(board))
    }
    const things = [...board.frames, ...unseen(board)]
    for (const id of checked.keys()) if (!things.some((frame) => frame.id === id)) checked.delete(id)
    const next = () => [...board.frames, ...unseen(board)].find((frame) => !this.isDone(frame)) ?? null
    const isLeft = () => !!next() || this.kept?.said !== this.saysSystem(board)
    const isQuiet = () => studio.board === board && !studio.gesture && !board.over
    // It is asked for once, not anew with each drawing of the pane: while something moves it would never come. What changes
    // the frame while it is looked at has it looked at from the start.
    const isSame = ({ view, drawn, came }) => view.drawn === drawn && view.came === came
    const isWanted = () => isQuiet() && (this.looked ? isSame(this.looked) : isLeft())
    if (!this.callOff && isQuiet() && isLeft()) {
      this.callOff = bitByBit(this.look(board, next), () => {
        this.rest()
        if (studio.board && !studio.picked.length) studio.draw()
      }, isWanted)
    }
    const found = together(folded([...this.ofBoard(board), ...things.flatMap((frame) => checked.get(frame.id)?.found ?? [])]))
    return { left: things.filter((frame) => !checked.has(frame.id)).length, found: found.sort((a, b) => !!b.since - !!a.since || b.grave - a.grave), kept: this.kept?.score ? this.kept : null }
  }

  // ofBoard is what there is to say of the board as a whole, until it is another.
  ofBoard(board) {
    const said = `${this.saysSystem(board)} ${board.assets.length} ${document.fonts?.size ?? 0} ${!!board.over}`
    if (this.whole?.board !== board || this.whole.said !== said) this.whole = { board, said, found: checkBoard(board, { isHeld: this.isHeld(board) }) }
    return this.whole.found
  }

  // rest is once no frame is looked at any more.
  rest() {
    if (this.looked) this.looked.view.isHeld = false
    this.callOff = this.looked = null
    this.spare?.stop()
  }

  // whether somebody said that this board is held to its system.
  async readAsked(board) {
    const value = await askedOnly(this.studio.own ?? this.studio.bridge, board)
    this.asked = { board, value }
    if (value !== null && this.studio.board === board) this.studio.draw()
  }
  // readUsers opens the boards that use this design system, to say what of it none of them does.
  async readUsers(board) {
    this.users = { board, list: await usersOf(this.studio.own) }
    if (this.studio.board === board) this.studio.draw()
  }
  hold(board, value) {
    this.asked = { board, value }
    this.studio.draw()
    return askOnly(this.studio.own, board, value)
  }

  draw() {
    const { studio } = this
    const { board, readOnly } = studio
    if (!board) return nothing
    const { left, found: all, kept } = this.check()
    // A board that somebody has only just begun has done nothing wrong.
    const blank = all.length > 0 && all.every((one) => one.blank)
    const found = blank ? [] : all
    const notes = notesOf(board).filter((note) => !note.done).length
    const set = (name, title) => (event) => {
      const next = event.target.value.trim()
      if (name === 'name' && !next) event.target.value = board.title
      else if (next !== (board.data[name] ?? '')) studio.attempt(() => studio.act(title, (draft) => draft.set(null, { [name]: next || undefined })))
    }
    return html`
      <div class="fd-pane-head">
        <fd-icon name="pen-tool" size="15"></fd-icon>
        <h2><input class="title" aria-label="The board's name" maxlength="80" ?readonly=${readOnly} .value=${typing(board.title, board.name)} @change=${set('name', 'Rename the board')} /></h2>
      </div>
      <div class="fd-scroll">
        <section class="fd-section">
          <textarea class="note fd-words" rows="2" maxlength="2000" aria-label="What the board is about" placeholder="What it designs, and for whom. Your AI reads this first." ?readonly=${readOnly} .value=${typing(board.data.about, board.name)} @change=${set('about', 'Say what the board is about')}></textarea>
          <p class="fd-caption">${[...(board.isBare ? [] : [count(board.frames.length, 'frame', 'frames')]), count(componentsOf(board).length, 'component', 'components'), count(studio.tokens.list.length, 'token', 'tokens'), ...(notes ? [count(notes, 'open note', 'open notes')] : [])].join(', ')}</p>
          <div class="ways">
            <button type="button" class="fd-key" ?disabled=${readOnly || !board.frames.length} @click=${() => this.run()}><fd-icon name="rocket" size="14"></fd-icon>Start a run from it</button>
            <button type="button" class="fd-key" @click=${() => studio.attempt(() => studio.bridge.chat.open({ chat: 'designer' }))}><fd-icon name="sparkles" size="14"></fd-icon>Ask the Designer</button>
          </div>
        </section>
        <section class="fd-section">
          <h3>Check<span class="fd-spacer"></span>${left ? html`<small class="fd-caption">${left} to go</small>` : blank ? nothing : lamp(found)}</h3>
          ${found.length ? nothing : left ? nothing : html`<p class="fd-caption">${blank ? 'As you draw, it says here what sticks out, is hard to read or leads nowhere.' : `Nothing sticks out, is hard to read or leads nowhere${hasDark(board) ? ', in the light and in the dark' : ''}.`}</p>`}
          ${this.list('check', found)}
          ${found.length && !readOnly ? html`<div class="ways">${this.mendsAll(found)}<button type="button" class="fd-key" data-size="small" @click=${() => this.ask(found)}><fd-icon name="sparkles" size="13"></fd-icon>Have the Designer see to ${found.length === 1 ? 'it' : 'them'}</button></div>` : nothing}
        </section>
        ${this.system(board, blank ? null : kept)}
        ${this.history()}
      </div>
    `
  }

  // history is what was done, the last first, with the versions that were saved among it.
  history() {
    const { studio } = this
    const { list, at } = (studio.past?.now ?? studio.board).steps
    const versions = versionsOf(studio)
    if (!list.length && !versions.length && (studio.readOnly || !studio.board.frames.length)) return nothing
    const steps = list.slice(-MOST).map((step, i, shown) => ({ when: step.when, draw: () => this.step(step, list.length - shown.length + i + 1, at) }))
    const all = [...steps, ...versions.map((one) => ({ when: one.when, draw: () => row(studio, one) }))].sort((a, b) => a.when - b.when)
    return html`<section class="fd-section">
      <h3>What was done<span class="fd-spacer"></span>${['version', 'undo', 'redo'].map((id) => this.key(id))}</h3>
      ${deleted(studio)}
      ${all.length ? html`<ol class="steps">${all.map((one) => one.draw()).reverse()}</ol>` : html`<p class="fd-caption">Nothing yet. A version keeps the board as it is, under a name.</p>`}
    </section>`
  }

  // list are some findings, the first of them until somebody asks for all.
  list(name, found) {
    const { studio, shown } = this
    const isAll = shown.has(name)
    const turn = () => (isAll ? shown.delete(name) : shown.add(name), studio.draw())
    return html`${found.slice(0, isAll ? 200 : FIRST).map((one) => this.problem(one))}
      ${found.length > FIRST ? html`<button type="button" class="more all" aria-expanded=${isAll} @click=${turn}>${isAll ? 'Fewer' : `${found.length - FIRST} more`}</button>` : nothing}`
  }

  // mendsAll is the press that sees to all of some findings that can be mended without asking, as one step.
  mendsAll(found) {
    const { studio } = this
    const can = found.filter(goesAlong)
    if (can.length < 2) return nothing
    const work = async () => {
      let left = []
      await studio.act(titleOf(can), (draft) => ({ left } = mendAll(draft, can)), { isSized: true })
      if (left.length) studio.bridge.ui.toast({ title: `${count(left.length, 'thing', 'things')} could not be mended along with the others`, description: left[0].why, lamp: 'amber' }).catch(() => {})
    }
    return html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(work)}><fd-icon name="wand-sparkles" size="13"></fd-icon>Mend ${can.length === found.length ? 'all of these' : `${can.length} of these`}</button>`
  }

  // standing is how the board and the project's design system stand to each other, and what can be done about it: {words, key}; null
  // where there is nothing to say of it.
  standing() {
    const { studio } = this
    const { board, readOnly } = studio
    const key = (title, run) => html`<button type="button" class="fd-key" data-size="small" ?disabled=${readOnly} @click=${() => studio.attempt(run)}><fd-icon name="blocks" size="13"></fd-icon>${title}</button>`
    if (canUse(studio)) return { words: 'The project has one, and this board does not use it.', key: key('Use the design system', () => use(studio)) }
    if (canMake(studio) && !readOnly && (board.tokensPath || componentsOf(board).length)) return { words: 'The project has none yet. This board’s tokens and components can be it, for every board to use.', key: key('Make its look the design system', () => make(studio)) }
    if (!board.system) return null
    return {
      words: 'This board uses the project’s: its tokens and components come from there, and what the board says otherwise is its own.',
      key: html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.onsystem()}><fd-icon name="blocks" size="13"></fd-icon>Open it</button>`,
    }
  }

  // system is that, and how well the board goes by its design system (kept), once it was looked at.
  system(board, kept) {
    const { studio } = this
    const stands = this.standing()
    if (!stands && !kept) return nothing
    const { findings, score } = kept ?? { findings: [] }
    return html`<section class="fd-section">
      <h3>Design system<span class="fd-spacer"></span>${kept ? lamp(findings) : nothing}</h3>
      ${stands ? html`<p class="fd-caption">${stands.words}</p><div class="ways">${stands.key}</div>` : nothing}
      ${kept ? html`<p class="fd-caption"><b>${score.word}.</b> ${score.text}</p>` : nothing}
      ${this.list('system', findings)}
      ${studio.readOnly || !findings.some(goesAlong) ? nothing : html`<div class="ways">${this.mendsAll(findings)}</div>`}
      ${kept && !board.isSystem ? html`<fd-switch class="only" label="Our system only" data-tip="What the system does not have is named, here and to your AI" ?checked=${live(this.isHeld(board))} ?disabled=${studio.readOnly} @change=${({ detail }) => studio.attempt(() => this.hold(board, detail.value))}></fd-switch>` : nothing}
    </section>`
  }

  key(id) {
    const { title, icon, keys, when: can, run } = command(id)
    return html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys} ?disabled=${!can(this.studio)} @click=${() => this.studio.attempt(() => run(this.studio))}><fd-icon name=${icon} size="15"></fd-icon></button>`
  }

  // show brings what was found before the person: the thing itself, in the scheme, as the variant and in the state in which it is so.
  show(one) {
    const { studio } = this
    if (one.tab) studio.tab = one.tab
    if (one.scheme) studio.scheme = one.scheme
    this.pick(one)
    const name = one.own ?? one.part
    if (one.guise && name) studio.setGuise({ name, ...one.guise })
    if (one.state && one.state !== 'disabled') this.showState(one.state)
  }

  pick({ own, frame: id, keys, at }) {
    const { studio } = this
    const items = at?.length ? this.placesOf(at) : []
    if (own && !studio.readOnly) edit(studio, own)
    else if (items.length) studio.pick(items, { show: true })
    else if (studio.board.frame(id)) studio.pick((keys.length ? keys : [null]).map((key) => ({ frame: id, ...(key && { key }) })), { show: true })
    else studio.draw()
  }

  // showState has what is picked be in a state. A frame that was only just put on the board is drawn a moment later.
  showState(state) {
    const { studio } = this
    const { picked } = studio
    const show = () => studio.picked === picked && studio.items.every(({ view }) => view) && (studio.setState(state), true)
    if (!show()) setTimeout(() => studio.attempt(show), 60)
  }

  // placesOf are the things on the frames that are at some places of the files: {file, key, selector}.
  placesOf(at) {
    const { board, canvas } = this.studio
    const items = new Map()
    for (const { file, key, selector } of at) {
      for (const frame of board.frames) {
        const isIts = frame.file === file
        if (key ? !isIts : !selector || !(isIts || (file.endsWith('.css') && board.page(frame.file) && sheetsFor(board, frame.file).some(({ path }) => path === file)))) continue
        for (const one of key ? [key] : foundBy(canvas.viewOf(frame.id), selector)) items.set(`${frame.id} ${one}`, { frame: frame.id, key: one })
      }
    }
    return [...items.values()].slice(0, 200)
  }

  // whereIs calls what was found, and the frames that it is on. The frame of a component is called as it is.
  whereIs(one) {
    const frames = one.part ? [] : (one.frames ?? [one.frame]).map((id) => this.studio.board.frame(id)).filter(Boolean).map(({ id, title }) => title || id)
    const on = frames.length > 3 ? `${frames.slice(0, 2).join(', ')} and ${frames.length - 2} more` : frames.join(' and ')
    return [[one.own ?? (one.name || one.part), one.as].filter(Boolean).join(', '), on].filter(Boolean).join(', on ')
  }

  // whenIs says whose change made it.
  whenIs({ title, by, frame: id }) {
    const from = this.studio.board.frame(id)
    return `New since “${title}”${from ? ` on ${from.title || from.id}` : ''}${by === 'You' ? '' : `, by ${by}`}`
  }

  problem(one) {
    const { studio } = this
    const { mend, since, keys = [], n = keys.length } = one
    const where = this.whereIs(one)
    return html`<button type="button" class="problem" @click=${() => studio.attempt(() => this.show(one))}>
      <fd-lamp state=${one.grave ? 'red' : 'hollow-amber'} label=${one.grave ? 'to mend' : 'worth a look'}></fd-lamp>
      <span><b>${one.title}${n > 1 ? html` <i>× ${n}</i>` : nothing}</b>${where ? html`<small>${where}</small>` : nothing}<small>${one.text}</small>${since ? html`<small class="since">${this.whenIs(since)}</small>` : nothing}</span>
    </button>${mend && !studio.readOnly ? html`<button type="button" class="fd-key mend" data-size="small" @click=${() => studio.attempt(() => studio.act(mend.title, (draft) => mend.work(draft, keys)))}>${mend.title}</button>` : nothing}`
  }

  // step is one thing that was done: a press goes back to the board as it was after it.
  step(step, n, at) {
    const { studio } = this
    return html`<li>
      <button type="button" class="step" aria-current=${n === at ? 'step' : nothing} ?data-off=${n > at} ?disabled=${studio.readOnly || n === at} data-tip=${n === at ? nothing : n < at ? 'Go back to here' : 'Go on to here'} @click=${() => studio.attempt(() => studio.goTo(n))}>
        <fd-icon name=${step.by === 'You' ? 'user' : 'sparkles'} size="13"></fd-icon><span>${step.title}</span><small>${when(step.when)}</small>
      </button>
    </li>`
  }

  run(frames) {
    const { studio } = this
    return studio.attempt(() => studio.bridge.ui.startRun({ goal: goalOf(studio.board, frames) }))
  }

  // ask hands what the check found to the Designer.
  ask(found) {
    const { studio } = this
    const { board } = studio
    const lines = found.slice(0, 60).map((one) => `- ${one.frame ? `${one.frame}: ` : ''}${one.title.toLowerCase()}${one.name ? ` (${[one.name, one.as].filter(Boolean).join(', ')}${one.keys.length > 1 ? `, and ${one.keys.length - 1} like it` : ''})` : ''}. ${one.text} [${one.id}]`)
    return studio.attempt(() => studio.bridge.chat.send({ chat: 'designer', text: `The check of the board ${board.name} found this. See to each, with mend by its id where that does it, and run the check again until it is clean:\n${lines.join('\n')}` }))
  }
}
