// built.js: the screens that a run built beside the frames that they were drawn as, on the run's page (pieces.js): a pair for each
// frame, and one pair held against each other: side by side, one over the other with an edge to pull, or what is another in both.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { keyFor, matched, saysPicture } from '../doc/built.js'
import { shownIn } from '../doc/modes.js'

const WAYS = [
  { value: 'beside', title: 'Side by side', icon: 'columns-2' },
  { value: 'over', title: 'One over the other', icon: 'layers' },
  { value: 'apart', title: 'What is another', icon: 'contrast' },
]
const called = (frame) => frame.title || frame.id
export const isScreen = ({ file }) => file.startsWith('frames/')

export class Built {
  // draw has the page drawn again, and attempt does something that may fail.
  constructor(forge, draw, attempt) {
    Object.assign(this, { forge, draw, attempt })
    this.run = null
    this.pictures = []
    this.chosen = {}
    this.kept = new Map() // the id of a picture -> {url}, once it was asked for
    this.of = null // the frame that is held against its screen, by its id
    this.isAlone = false // that is all there is to see: no other frames to go back to
    this.way = 'beside'
    this.edge = 50 // percent of the width that the drawn one shows of itself
  }

  get isAny() {
    return this.pictures.length > 0
  }

  // about has it be of a run, and of a board that this one builds.
  async about(run, board) {
    if (run !== this.run) {
      this.forget()
      if (this.run) this.forge.runs.follow({ run: this.run, on: false }).catch(() => {})
      if (this.run) this.of = null
      this.run = run
      if (run) this.forge.runs.follow({ run }).catch(() => {})
    }
    this.board = board
    await this.read()
  }

  // read asks for what the run has by now. A forge that has no pictures of it, or cannot say so, leaves the page as it is.
  async read() {
    const { run, board } = this
    if (!run || !board) return
    const [{ pictures }, { value }] = await Promise.all([this.forge.runs.pictures({ run }).catch(() => ({ pictures: [] })), this.forge.store.get(keyFor(board)).catch(() => ({}))])
    if (run !== this.run || board !== this.board) return
    // A picture that was taken anew has the id of the one before it.
    if (JSON.stringify(pictures) !== JSON.stringify(this.pictures)) this.forget()
    this.pictures = pictures ?? []
    this.chosen = value?.frames ?? {}
    this.draw()
  }

  forget() {
    for (const { url } of this.kept.values()) if (url) URL.revokeObjectURL(url)
    this.kept.clear()
    this.pictures = []
  }

  // urlOf is a picture for an <img>, '' until it is there.
  urlOf({ id }) {
    const had = this.kept.get(id)
    if (had) return had.url
    const one = { url: '' }
    this.kept.set(id, one)
    this.forge.runs.picture({ run: this.run, id }).then(
      ({ type, data }) => {
        if (this.kept.get(id) !== one) return
        one.url = URL.createObjectURL(new Blob([data], { type }))
        this.draw()
      },
      () => {}, // the run was put away: its place stays empty
    )
    return ''
  }

  // pairs gives each frame its picture.
  pairs = (board, frames) => matched(board, frames, this.pictures, this.chosen)

  show(frame) {
    this.of = frame && frame.id
    this.draw()
  }

  // pick offers the pictures of the run for a frame.
  pick(event, frame, picture) {
    const say = (id) => this.attempt(async () => {
      const place = keyFor(this.board)
      const next = ({ frames = {} } = {}) => ({ frames: { ...frames, [frame.id]: id } })
      this.chosen = next({ frames: this.chosen }).frames
      this.draw()
      await this.forge.store.update(place, (value) => next(value ?? {}))
    })
    return this.forge.menu(event, [...this.pictures.map((one) => ({ title: saysPicture(one), checked: one.id === picture?.id, run: () => say(one.id) })), null, { title: 'None of them', checked: !picture, run: () => say('') }])
  }

  // ---- what is drawn

  drawn = (board, frame) => html`<design-view style="aspect-ratio: ${frame.width} / ${frame.height}" .what=${{ board, file: frame.file, width: frame.width, height: frame.height, scheme: 'light', ...shownIn(frame) }}></design-view>`

  made(frame, picture) {
    const url = picture && this.urlOf(picture)
    if (!picture) return html`<span class="against-none">No picture</span>`
    return url ? html`<img src=${url} alt=${`${called(frame)}, as it was built`} />` : html`<span class="against-none" aria-busy="true"></span>`
  }

  // pair is a card: what was drawn, and what was built.
  pair = (board, frame, picture) => html`<div class="fd-card">
    <button type="button" class="face two" aria-label=${`Compare ${called(frame)} with what was built`} @click=${() => this.show(frame)}><span>${this.drawn(board, frame)}</span><span>${this.made(frame, picture)}</span></button>
    <span class="fd-caption"><b>${called(frame)}</b><small>${picture ? 'drawn, built' : 'drawn'}</small></span>
  </div>`

  // held is one frame against its screen. frames are all that there are, and keys more that can be done with it.
  held(board, frames, keys = () => nothing) {
    const frame = frames.find(({ id }) => id === this.of)
    if (!frame) return null
    const picture = this.pairs(board, [frame]).get(frame.id)
    const { way } = this
    const at = frames.indexOf(frame)
    const step = (by, title, icon) => html`<button type="button" class="fd-key" data-variant="ghost" data-size="icon" aria-label=${title} data-tip=${title} ?disabled=${!frames[at + by]} @click=${() => this.show(frames[at + by])}><fd-icon name=${icon} size="14"></fd-icon></button>`
    const back = () => this.show(null)
    return html`<div class="against" @keydown=${(event) => event.key === 'Escape' && !this.isAlone && (event.preventDefault(), back())}>
      <header>
        ${this.isAlone ? nothing : html`<button type="button" class="fd-key" data-variant="ghost" data-size="icon" aria-label="All frames" data-tip="All frames" @click=${back}><fd-icon name="arrow-left" size="14"></fd-icon></button>`}
        <h2>${called(frame)}</h2>
        ${frames.length > 1 ? html`${step(-1, 'The one before', 'chevron-left')}${step(1, 'The next one', 'chevron-right')}` : nothing}
        ${keys(frame)}
      </header>
      <div class="against-ways">
        <fd-segmented label="How to compare them" ?disabled=${!picture} .options=${WAYS} .value=${live(way)} @change=${({ detail }) => ((this.way = detail.value), this.draw())}></fd-segmented>
        <button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${(event) => this.pick(event, frame, picture)}>${picture ? 'Another picture' : 'Pick its picture'}</button>
      </div>
      <div class="against-view" tabindex="0" role="group" aria-label="What was drawn and what was built">
        <div class="against-pair" data-way=${picture ? way : 'beside'} style=${`--edge: ${this.edge}%; --wide: ${frame.width}px`}>
          <figure><figcaption>Drawn</figcaption>${this.drawn(board, frame)}</figure>
          <figure><figcaption>Built</figcaption>${this.made(frame, picture)}</figure>
          ${picture && way === 'over' ? html`<input type="range" min="0" max="100" aria-label="How much shows of what was drawn" .value=${live(String(this.edge))} @input=${({ target }) => ((this.edge = Number(target.value)), this.draw())} /><i class="against-edge"></i>` : nothing}
        </div>
      </div>
      <p class="fd-caption">${picture ? (way === 'apart' ? 'What is black is the same in both.' : `${saysPicture(picture)}. ${picture.about}`) : 'No picture of the run is of this route in this size.'}</p>
    </div>`
  }

  grid = (board, frames) => {
    const pairs = this.pairs(board, frames)
    return html`<div class="shots pairs">${repeat(frames, ({ id }) => id, (frame) => this.pair(board, frame, pairs.get(frame.id)))}</div>`
  }
}

// openBuilt holds a frame of the open board against what a run built of it, over all of Design.
export async function openBuilt(studio, { run, frame }) {
  document.querySelector('dialog.built')?.close()
  const { bridge, board } = studio
  const dialog = Object.assign(document.createElement('dialog'), { className: 'built' })
  dialog.setAttribute('aria-label', 'What was drawn and what was built')
  const frames = board.frames.filter(isScreen)
  const close = () => html`<button type="button" class="fd-key" data-variant="ghost" data-size="icon" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="14"></fd-icon></button>`
  const built = new Built(bridge, () => dialog.isConnected && render(built.held(board, frames, close), dialog), (work) => studio.attempt(work))
  built.isAlone = true
  built.of = (frame ?? frames[0])?.id
  dialog.addEventListener('close', () => {
    dialog.remove()
    built.about(null, null)
  })
  document.body.append(dialog)
  dialog.showModal()
  await built.about(run, board.name)
}
