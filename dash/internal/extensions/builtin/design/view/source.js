// source.js: the code that a frame stands for, in its pane: the address it was taken from, the files that make it, how much of it
// is as in the app, and whether those files have changed since. The picture of the app can be laid over the frame.
import { html, live, nothing, render } from '../~kit/html.js'
import { nameIn } from '../doc/components.js'
import { ABOUT } from '../doc/landing.js'
import { movedOn, setSource, sourceOf } from '../doc/source.js'
import { share } from './from-app.js'

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// saidOf is what a board's frames say of the code, to know whether they say something else.
const saidOf = (board) => JSON.stringify(board.data.frames.map(({ id, source }) => [id, source?.commit, source?.files]))

// Code is what the page knows of it: about, what came of the captures by frame, and moved, a Map(frame id -> the files that changed).
export class Code {
  // again(frames) brings some in again (resync.js).
  constructor(studio, { again }) {
    this.studio = studio
    this.again = again
    this.moved = new Map()
    this.about = {}
    this.of = null
  }

  // look asks git once for a board, and again when the project is at another commit or a frame says other files. How a board came
  // is read each time.
  async look(isBack = false) {
    const { studio } = this
    const { board } = studio
    if (!board) {
      this.of = null
      return
    }
    const isNew = this.of !== board
    if (isNew) Object.assign(this, { of: board, moved: new Map(), about: {}, asked: null })
    if (!board.frames.some(({ source }) => source)) return
    const text = await board.readAside(ABOUT).catch(() => null)
    if (this.of !== board) return
    this.about = text ? (JSON.parse(text).frames ?? {}) : {}
    if (isNew || isBack || this.said !== saidOf(board)) await this.ask(board)
    if (this.of === board) studio.draw()
  }

  async ask(board) {
    const { own } = this.studio
    this.said = saidOf(board)
    try {
      const { stdout } = await own.act('head')
      const asked = stdout + this.said
      if (this.asked === asked) return
      this.asked = asked
      const moved = await movedOn(board, async (commit) => {
        const { stdout: names, code } = await own.act('changed', { commit })
        return code ? [] : names.split('\0').filter(Boolean)
      })
      if (this.of === board) this.moved = moved
    } catch {
      // Without git, or with no leave to ask it, nobody can say.
    }
  }

  // mark is the quiet word over a frame whose code has changed.
  mark = (frame) => (this.moved.has(frame.id) ? html`<button type="button" class="moved" aria-label=${`The code of ${frame.title} moved on: bring it in again`} data-tip="The code moved on. Bring it in again" @pointerdown=${(event) => event.stopPropagation()} @click=${() => this.again([frame.id])}><fd-icon name="git-commit-horizontal" size="12"></fd-icon></button>` : nothing)

  hasPicture = (frame) => !!this.about[frame.id]?.picture

  // part is the section of the pane, of a frame.
  part(inspector, frame) {
    const { studio } = this
    const { board, readOnly } = studio
    if (nameIn(frame.file)) return nothing
    const source = sourceOf(board, frame.id)
    const files = source?.files ?? []
    const about = this.about[frame.id] ?? {}
    const moved = this.moved.get(frame.id)
    const set = (title, fields) =>
      studio.attempt(async () => {
        await studio.act(title, (draft) => setSource(draft, frame.id, fields))
        this.look().catch(() => {})
      })
    const add = (event) => {
      const said = event.target.value.split(/[\s,]+/).filter(Boolean)
      event.target.value = ''
      if (said.length) set(`Say what makes ${frame.title}`, { files: [...files, ...said] })
    }
    return inspector.part('Its code', () => html`<div class="code">
      ${moved ? html`<p class="since"><fd-lamp state="amber" decorative></fd-lamp><span>The code moved on: ${moved.length === 1 ? moved[0].split('/').at(-1) : `${moved.length} files changed`}</span></p>` : nothing}
      ${source?.route || source?.url ? html`<p class="route"><b>${source.route || source.url}</b>${source.state ? html`<span>${source.state}</span>` : nothing}<small>${[source.at && `taken ${day.format(new Date(source.at))}`, typeof about.match === 'number' && `${share(about.match)} as in the app`].filter(Boolean).join(', ')}</small></p>` : nothing}
      ${files.map((path) => html`<div class="file"><button type="button" class="open" data-tip=${path} @click=${(event) => this.open(event.currentTarget, path)}><fd-icon name="file-code" size="13"></fd-icon><span>${path.split('/').slice(-2).join('/')}</span></button>
        ${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label=${`${path} does not make it`} data-tip="Take it off" @click=${() => set(`Take ${path.split('/').at(-1)} off ${frame.title}`, { files: files.filter((one) => one !== path) })}><fd-icon name="x" size="13"></fd-icon></button>`}</div>`)}
      ${readOnly ? nothing : html`<input class="add plain" aria-label="A file of the project that makes this frame" placeholder=${files.length ? 'Another file' : 'src/pages/Home.tsx'} autocomplete="off" spellcheck="false" @change=${add} />`}
      ${source?.url ? html`<div class="ways">
        ${this.hasPicture(frame) ? html`<button type="button" class="fd-key" data-size="small" @click=${() => compare(studio, frame, about.picture)}><fd-icon name="columns-2" size="13"></fd-icon>Compare with the app</button>` : nothing}
        ${readOnly ? nothing : html`<button type="button" class="fd-key" data-size="small" @click=${() => this.again([frame.id])}><fd-icon name="refresh-cw" size="13"></fd-icon>Bring in again</button>`}
      </div>` : nothing}
    </div>`, files.length || source ? {} : { shut: 'code' })
  }

  // open shows a file where the app has something that opens it, or else gives its path.
  open(at, path) {
    const { studio } = this
    return studio.attempt(async () => {
      const { openers } = await studio.bridge.ui.openers({ file: path }).catch(() => ({ openers: [] }))
      if (openers.length === 1) return studio.bridge.ui.open({ file: path, with: openers[0].id })
      return studio.bridge.menu(at, [...openers.map(({ id, title, icon }) => ({ title: `Open in ${title}`, icon, run: () => studio.attempt(() => studio.bridge.ui.open({ file: path, with: id })) })), { title: 'Copy its path', icon: 'copy', run: () => studio.canvas.oncopy(path) }])
    })
  }
}

// compare lays the picture of the app over a frame: a line that is drawn across parts the two, and Space shows the app whole.
export function compare(studio, frame, picture) {
  if (document.querySelector('dialog.ask')) return
  const { board } = studio
  const dialog = Object.assign(document.createElement('dialog'), { className: 'ask beside-app' })
  dialog.setAttribute('aria-label', `${frame.title} beside the app`)
  let at = 50
  let whole = false
  const show = () =>
    render(
      html`<form method="dialog" @submit=${(event) => event.preventDefault()}>
        <header><h2>${frame.title}</h2><span class="fd-caption">The app on the left, the board on the right. Hold Space for the app alone.</span><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <div class="both"><div class="over" style="aspect-ratio: ${frame.width} / ${frame.height}; --at: ${whole ? 100 : at}%">
          <design-view .what=${{ board, file: frame.file, width: frame.width, height: frame.height, scheme: 'light' }}></design-view>
          <img src=${board.address(picture)} alt="The screen as it was in the app" />
          <i aria-hidden="true"></i>
        </div></div>
        <input type="range" min="0" max="100" aria-label="How much of it is the app" .value=${live(String(at))} @input=${(event) => ((at = Number(event.target.value)), show())} />
      </form>`,
      dialog,
    )
  const hold = (is) => (event) => {
    if (event.key !== ' ' || event.target.closest('button')) return
    event.preventDefault()
    if (whole !== is) show((whole = is))
  }
  dialog.addEventListener('keydown', hold(true))
  dialog.addEventListener('keyup', hold(false))
  dialog.addEventListener('pointermove', (event) => {
    const box = event.buttons === 1 && event.target.closest('.over')?.getBoundingClientRect()
    if (box) show((at = Math.round(Math.min(100, Math.max(0, ((event.clientX - box.left) / box.width) * 100)))))
  })
  dialog.addEventListener('close', () => dialog.remove())
  show()
  document.body.append(dialog)
  dialog.showModal()
  dialog.querySelector('input[type="range"]').focus()
}
