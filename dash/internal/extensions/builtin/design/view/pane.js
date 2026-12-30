// pane.js: the right pane with nothing picked: the board itself: what it is about, what the check found, what
// was done to it, and the way from here to a run.
import { html, nothing, typing } from '../~kit/html.js'
import { goalOf } from '../doc/goal.js'
import { componentsOf } from '../doc/components.js'
import { notesOf } from '../doc/notes.js'
import { command } from './commands.js'
import { canMake, canUse, make, use } from './system.js'
import { checkBoard, checking, checkingOther, hasDark } from './check.js'
import { bitByBit } from './soon.js'
import { spareView } from './spare.js'
import { deleted, row, versionsOf } from './versions.js'

const MOST = 40 // problems and steps shown

const count = (n, one, more) => `${n} ${n === 1 ? one : more}`
const day = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric' })
const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const when = (at) => (Date.now() - at < 20 * 3600_000 ? hour : day).format(at)

export class Pane {
  constructor(studio) {
    this.studio = studio
    this.checked = new Map() // frame id -> {said, view, came, found}
    this.looked = null // the view of the frame that is looked at, what it was drawn from and what had come of it
    this.shown = false // every problem, not only the first
  }

  // other is a frame as it is in the scheme that the canvas does not show, drawn where nobody sees it.
  other(frame) {
    const { board, scheme } = this.studio
    this.spare ??= spareView()
    this.spare.draw(board, frame.file, { width: frame.width, height: frame.height, scheme: scheme === 'dark' ? 'light' : 'dark' })
    return this.spare
  }

  // look goes through the first frame that next names, as it is drawn, in bits (soon.js).
  *look(board, next) {
    const frame = next()
    const said = this.says(frame)
    const view = this.studio.canvas.viewOf(frame.id)
    if (!view) return
    view.isHeld = true
    const { drawn, came } = view
    this.looked = { view, drawn, came }
    let found = []
    try {
      found = yield* checking(board, frame, view)
      if (hasDark(board)) found.push(...(yield* checkingOther(board, frame, this.other(frame))))
    } catch (error) {
      reportError(error) // no more is said of this one until it changes, and the others have their turn
    }
    this.checked.set(frame.id, { said, view, came, found })
  }

  // isDone says that a frame was looked at as it is, with all its pictures and typefaces that have come.
  isDone(frame) {
    const at = this.checked.get(frame.id)
    return !!at && at.said === this.says(frame) && at.came === at.view.came
  }

  // says is all that a frame shows itself by.
  says(frame) {
    const { board, scheme } = this.studio
    return [frame.file, frame.width, frame.height, scheme, board.text(frame.file), ...[...board.texts].filter(([path]) => path.endsWith('.css')).map(([, text]) => text), board.assets.length, board.frames.length].join('\u0000')
  }

  // check goes through the frames when there is nothing else to do, one at a time, and again through those
  // that changed.
  check() {
    const { studio, checked } = this
    const { board } = studio
    if (this.of !== board) {
      this.of = board
      checked.clear()
      this.callOff?.()
      this.rest()
    }
    for (const id of checked.keys()) if (!board.frame(id)) checked.delete(id)
    const next = () => board.frames.find((frame) => !this.isDone(frame))
    const isQuiet = () => studio.board === board && !studio.gesture && !board.over
    // It is asked for once, not anew with each drawing of the pane: while something moves it would never come. What changes
    // the frame while it is looked at has it looked at from the start.
    const isSame = ({ view, drawn, came }) => view.drawn === drawn && view.came === came
    const isWanted = () => isQuiet() && (this.looked ? isSame(this.looked) : !!next())
    if (!this.callOff && isQuiet() && next()) {
      this.callOff = bitByBit(this.look(board, next), () => {
        this.rest()
        if (studio.board && !studio.picked.length) studio.draw()
      }, isWanted)
    }
    return { left: board.frames.filter((frame) => !checked.has(frame.id)).length, found: [...checkBoard(board), ...board.frames.flatMap((frame) => checked.get(frame.id)?.found ?? [])].sort((a, b) => b.grave - a.grave) }
  }

  // rest is once no frame is looked at any more.
  rest() {
    if (this.looked) this.looked.view.isHeld = false
    this.callOff = this.looked = null
    this.spare?.stop()
  }

  draw() {
    const { studio } = this
    const { board, readOnly } = studio
    if (!board) return nothing
    const { left, found: all } = this.check()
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
        ${this.system()}
        <section class="fd-section">
          <h3>Check<span class="fd-spacer"></span>${left ? html`<small class="fd-caption">${left} to go</small>` : blank ? nothing : html`<fd-lamp state=${found.some((one) => one.grave) ? 'red' : found.length ? 'hollow-amber' : 'green'} label=${found.length ? `${found.length} to see to` : 'nothing to mend'}></fd-lamp>`}</h3>
          ${found.length ? found.slice(0, this.shown ? 200 : 6).map((one) => this.problem(one)) : left ? nothing : html`<p class="fd-caption">${blank ? 'As you draw, it says here what sticks out, is hard to read or leads nowhere.' : `Nothing sticks out, is hard to read or leads nowhere${hasDark(board) ? ', in the light and in the dark' : ''}.`}</p>`}
          ${found.length > 6 ? html`<button type="button" class="more" @click=${() => ((this.shown = !this.shown), studio.draw())}>${this.shown ? 'Fewer' : `${found.length - 6} more`}</button>` : nothing}
          ${found.length && !readOnly ? html`<div class="ways"><button type="button" class="fd-key" data-size="small" @click=${() => this.ask(found)}><fd-icon name="sparkles" size="13"></fd-icon>Have the Designer see to ${found.length === 1 ? 'it' : 'them'}</button></div>` : nothing}
        </section>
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

  // system says how the board and the project's design system stand to each other, and what can be done about it.
  system() {
    const { studio } = this
    const { board, readOnly } = studio
    const part = (words, key) => html`<section class="fd-section"><h3>Design system</h3><p class="fd-caption">${words}</p><div class="ways">${key}</div></section>`
    const key = (title, run) => html`<button type="button" class="fd-key" data-size="small" ?disabled=${readOnly} @click=${() => studio.attempt(run)}><fd-icon name="blocks" size="13"></fd-icon>${title}</button>`
    if (canUse(studio)) return part('The project has one, and this board does not use it.', key('Use the design system', () => use(studio)))
    if (canMake(studio) && !readOnly && (board.tokensPath || componentsOf(board).length)) return part('The project has none yet. This board’s tokens and components can be it, for every board to use.', key('Make its look the design system', () => make(studio)))
    if (!board.system) return nothing
    return part('This board uses the project’s: its tokens and components come from there, and what the board says otherwise is its own.', html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.onsystem()}><fd-icon name="blocks" size="13"></fd-icon>Open it</button>`)
  }

  key(id) {
    const { title, icon, keys, when: can, run } = command(id)
    return html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys} ?disabled=${!can(this.studio)} @click=${() => this.studio.attempt(() => run(this.studio))}><fd-icon name=${icon} size="15"></fd-icon></button>`
  }

  problem(one) {
    const { studio } = this
    const frame = one.frame && studio.board.frame(one.frame)
    const go = () => {
      if (one.tab) studio.tab = one.tab
      if (one.scheme) studio.scheme = one.scheme
      if (frame) studio.pick(one.keys.length ? one.keys.map((key) => ({ frame: frame.id, key })) : [{ frame: frame.id }], { show: true })
      else studio.draw()
    }
    const { mend } = one
    return html`<button type="button" class="problem" @click=${go}>
      <fd-lamp state=${one.grave ? 'red' : 'hollow-amber'} label=${one.grave ? 'to mend' : 'worth a look'}></fd-lamp>
      <span><b>${one.title}${one.keys.length > 1 ? html` <i>× ${one.keys.length}</i>` : nothing}</b>${frame ? html`<small>${[one.name, frame.title || frame.id].filter(Boolean).join(', on ')}</small>` : nothing}<small>${one.text}</small></span>
    </button>${mend && !studio.readOnly ? html`<button type="button" class="fd-key mend" data-size="small" @click=${() => studio.attempt(() => studio.act(mend.title, (draft) => mend.work(draft, one.keys)))}>${mend.title}</button>` : nothing}`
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
    const lines = found.slice(0, 60).map((one) => `- ${one.frame ? `${one.frame}: ` : ''}${one.title.toLowerCase()}${one.name ? ` (${one.name}${one.keys.length > 1 ? `, and ${one.keys.length - 1} like it` : ''})` : ''}. ${one.text}`)
    return studio.attempt(() => studio.bridge.chat.send({ chat: 'designer', text: `The check of the board ${board.name} found this. See to each, and run the check again until it is clean:\n${lines.join('\n')}` }))
  }
}
