// notes.js: the notes pinned on frames: a list of them, and the thread of one beside its pin, to answer, to
// close or to hand to the Designer.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { drop, notesOf, pin, reply, update } from '../doc/notes.js'
import { nameOf, refOf } from '../doc/edit.js'

const SAID = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto', style: 'short' })
function ago(at) {
  const by = (new Date(at) - Date.now()) / 1000
  if (!Number.isFinite(by)) return ''
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) if (Math.abs(by) >= size) return SAID.format(Math.round(by / size), unit)
  return 'now'
}

export class Notes {
  constructor(studio, el, popover) {
    this.studio = studio
    this.el = el
    this.popover = popover
    this.show = 'open'
    this.fresh = null // the note being written: {frame, x, y, item}
    this.words = '' // what is being written, for a new note or a reply
    this.me = null // {project, name}: what git calls the person there, '' where it does not say
    popover.addEventListener('close', () => {
      this.fresh = null
      this.words = ''
      studio.note = null
      studio.draw()
    })
  }

  get list() {
    return this.studio.board ? notesOf(this.studio.board) : []
  }

  // meet asks git what the person is called, once for a project, for their notes to say whose they are.
  meet() {
    const { studio } = this
    const project = studio.project?.id
    if (!project || this.me?.project === project) return
    const me = { project, name: '' }
    this.me = me
    studio.own.act('author').then(
      ({ code, stdout }) => {
        me.name = code ? '' : stdout.trim().slice(0, 80)
        if (this.me === me) studio.draw()
      },
      () => {}, // no git here: a note says nothing of who wrote it
    )
  }

  // who names the author of a note or a reply.
  who = ({ by, name }) => (by === 'ai' ? 'Designer' : !name || name === this.me?.name ? 'You' : name)

  numbered = () => this.list.map((note, i) => ({ ...note, n: i + 1, on: this.studio.board.frame(note.frame) }))

  draw() {
    const { studio } = this
    this.meet()
    const all = this.numbered()
    const list = all.filter((note) => (this.show === 'done' ? note.done : !note.done))
    const waiting = all.filter((note) => !note.done)
    render(
      html`<div class="find">
          <fd-segmented class="grows" label="Which notes" .options=${[{ value: 'open', title: `Open ${waiting.length || ''}`.trim() }, { value: 'done', title: 'Done' }]} .value=${live(this.show)} @change=${({ detail }) => ((this.show = detail.value), studio.draw())}></fd-segmented>
          <button type="button" class="fd-tool" aria-label="Pin a note" data-tip="Pin a note" data-keys="C" ?disabled=${studio.readOnly} @click=${() => ((studio.tool = 'note'), studio.draw())}><fd-icon name="message-square-plus" size="15"></fd-icon></button>
        </div>
        <div class="fd-scroll">
          ${list.length
            ? repeat(list, (note) => note.id, (note) => html`<button type="button" class="note-row" aria-pressed=${studio.note === note.id} @click=${() => this.go(note.id)}>
                <b class="pin" ?data-done=${!!note.done}>${note.n}</b>
                <span><span class="words">${note.text}</span><small>${note.on ? note.on.title || note.on.id : 'its frame is gone'} · ${this.who(note)}${note.at ? ` · ${ago(note.at)}` : ''}${note.replies?.length ? ` · ${note.replies.length === 1 ? 'a reply' : `${note.replies.length} replies`}` : ''}</small></span>
              </button>`)
            : html`<fd-empty heading=${this.show === 'done' ? 'Nothing is done yet' : 'No open notes'} description=${this.show === 'done' ? '' : 'Press C and click a spot of a frame to say what should change there.'}></fd-empty>`}
          ${waiting.length && this.show === 'open' && !studio.readOnly
            ? html`<div class="after"><button type="button" class="fd-key" data-tip=${waiting.length === 1 ? 'It sees to the open note' : `It sees to the ${waiting.length} open notes`} @click=${() => this.ask(waiting)}><fd-icon name="sparkles" size="14"></fd-icon>Ask the Designer</button></div>`
            : nothing}
        </div>`,
      this.el,
    )
  }

  // thread draws the open note, or the one being written, beside its pin.
  thread() {
    const { studio } = this
    const note = this.fresh ?? this.numbered().find((one) => one.id === studio.note)
    if (!note) return this.popover.close()
    this.meet()
    const { readOnly } = studio
    const act = (title, work) => () => studio.attempt(() => studio.act(title, work))
    const said = ({ by, name, at, text }) => html`<div class="said"><small><b>${this.who({ by, name })}</b> ${at ? ago(at) : ''}</small><p>${text}</p></div>`
    const field = html`<textarea
        class="note fd-words"
        rows="1"
        maxlength="2000"
        aria-label=${this.fresh ? 'What should change here' : 'Your reply'}
        placeholder=${this.fresh ? 'What should change here?' : 'Reply'}
        .value=${live(this.words)}
        @input=${(event) => ((this.words = event.target.value), this.thread())}
        @keydown=${(event) => {
          event.stopPropagation()
          if (event.key === 'Escape') this.popover.close()
          if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
          event.preventDefault()
          this.post()
        }}
      ></textarea>`
    render(
      html`${this.fresh
          ? nothing
          : html`<header>
              <b>Note ${note.n}</b><span class="fd-spacer"></span>
              <button type="button" class="fd-tool" aria-label=${note.done ? 'Open it again' : 'Mark it done'} data-tip=${note.done ? 'Open it again' : 'Mark it done'} aria-pressed=${!!note.done} ?disabled=${readOnly} @click=${act(note.done ? `Open note ${note.n} again` : `Note ${note.n} is done`, (draft) => update(draft, note.id, { done: note.done ? undefined : true }))}><fd-icon name="circle-check" size="15"></fd-icon></button>
              <button type="button" class="fd-tool" aria-label="Delete it" data-tip="Delete it" ?disabled=${readOnly} @click=${act(`Delete note ${note.n}`, (draft) => drop(draft, note.id))}><fd-icon name="trash" size="15"></fd-icon></button>
            </header>
            <div class="thread">${said(note)}${note.answer ? said({ by: 'ai', text: note.answer }) : nothing}${(note.replies ?? []).map(said)}</div>`}
        ${readOnly
          ? nothing
          : html`${field}
              <footer>
                ${this.fresh ? html`<small>${this.fresh.about}</small>` : html`<button type="button" class="fd-key" data-variant="ghost" data-size="small" @click=${() => this.ask([note])}><fd-icon name="sparkles" size="13"></fd-icon>Ask the Designer</button>`}
                <span class="fd-spacer"></span>
                <button type="button" class="fd-key" data-size="small" data-variant="primary" ?disabled=${!this.words.trim()} @click=${() => this.post()}>${this.fresh ? 'Pin it' : 'Reply'}</button>
              </footer>`}`,
      this.popover,
    )
    return undefined
  }

  spot(note) {
    const { canvas, board } = this.studio
    const frame = board.frame(note.frame)
    if (!frame) return null
    const box = canvas.el.getBoundingClientRect()
    const at = canvas.stage.view(frame.x + note.x, frame.y + note.y)
    return { x: box.left + at.x + 26, y: box.top + at.y - 30 }
  }

  // open shows the thread of a note beside its pin; go brings the pin into view first.
  open(id) {
    const { studio } = this
    this.fresh = null
    this.words = ''
    studio.note = id
    this.thread()
    const spot = this.spot(this.list.find((note) => note.id === id))
    if (spot) this.popover.open(spot, { side: 'right', gap: 0 })
    studio.draw()
  }

  go(id) {
    const { canvas, board } = this.studio
    const note = this.list.find((one) => one.id === id)
    const frame = board.frame(note.frame)
    if (frame) this.studio.toPage(this.studio.pageOfItem({ frame: frame.id }), { back: false })
    if (frame) canvas.stage.show({ x: frame.x + note.x - 60, y: frame.y + note.y - 60, width: 320, height: 220 }, { smooth: false })
    this.open(id)
  }

  // begin starts a note at a spot of a frame, on what stands there.
  begin({ frame, x, y, item }) {
    const page = this.studio.board.page(frame.file)
    const node = item?.key && page?.node(item.key)
    this.fresh = { frame: frame.id, x, y, about: node ? `On ${nameOf(page, node)}` : `On ${frame.title || frame.id}`, element: node ? refOf(page, node) : undefined }
    this.words = ''
    this.thread()
    this.popover.open(this.spot(this.fresh), { side: 'right', gap: 0 })
    this.popover.querySelector('textarea')?.focus()
  }

  post() {
    const { studio, fresh } = this
    const text = this.words.trim()
    const name = this.me?.name || undefined
    if (!text) return
    studio.attempt(() => {
      this.words = ''
      if (!fresh) {
        studio.act('Reply to a note', (draft) => reply(draft, studio.note, { by: 'person', name, text }))
        return this.thread()
      }
      this.fresh = null
      const { frame, x, y } = fresh
      studio.act('Pin a note', (draft) => pin(draft, { frame, x, y, text, name }))
      return this.popover.close()
    })
  }

  // ask hands notes to the Designer, in the person's name.
  ask(notes) {
    const { studio } = this
    const list = notes.map((note) => `- ${note.id}, on the frame ${note.frame} at ${Math.round(note.x)}, ${Math.round(note.y)}: ${note.text}${(note.replies ?? []).map((r) => `\n  ${this.who(r)}: ${r.text}`).join('')}`)
    this.popover.close()
    studio.attempt(() => studio.bridge.chat.send({ chat: 'designer', text: `Work through ${notes.length === 1 ? 'this note' : 'these notes'} on the board ${studio.board.name}: change the frames for them, then answer each and mark it done.\n${list.join('\n')}` }))
  }
}
