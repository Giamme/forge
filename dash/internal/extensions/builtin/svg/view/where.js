// where.js: what a new drawing is to be: the folder it goes to, how large it is, and whether it is made one of the
// drawings that are there.
import { html, live, nothing } from '../~kit/html.js'
import { Draft, Drawing } from '../doc/drawing.js'
import { rescale, setView } from '../doc/edit.js'
import { joined, said } from '../doc/family.js'
import { boxOf } from '../doc/measure.js'

const OTHER = '\n' // no folder is called that
const SQUARES = [16, 20, 24, 32, 48, 64, 128, 256, 512]

// Where is what a person said of it, kept while they work on one drawing after the other.
export class Where {
  constructor(studio) {
    this.studio = studio
    this.to = null // the folder; null is the one that shows in the gallery
    this.size = 'own' // or tight, or a number of pixels
    this.joins = null // whether it is made one of those there; null: as it seems best
    this.apart = false // whether it is something that is hardly one of a set, such as a photo
    this.likely = false // whether it is one of the set unless somebody says no
  }

  // leave forgets the folder, when the page is for another project.
  leave() {
    this.to = null
  }

  get folder() {
    return this.to ?? this.studio.folder
  }

  get set() {
    return this.studio.library.set(this.folder)
  }

  // join says whether it is made one of the set: when somebody said so, or put it into that folder themselves.
  get join() {
    const { set, studio } = this
    return !!set && (this.joins ?? (!this.apart && set.shared.size !== undefined && (this.likely || this.to !== null || studio.shelf.kind === 'folder')))
  }

  // as is what fit goes by. It is another once it is known what the drawings of the folder share, which may be after the
  // new one is drawn.
  get as() {
    return this.join ? this.set : this.size
  }

  // fit makes a drawing's text what was said.
  fit(text) {
    const drawing = new Drawing(text)
    if (drawing.problem || !drawing.root) return text
    const draft = new Draft(drawing)
    if (this.join) joined(draft, this.set)
    else if (this.size === 'tight') {
      const box = boxOf(drawing, drawing.root, { ink: true })
      if (box?.width > 0 && box.height > 0) setView(draft, box)
    } else if (this.size !== 'own') rescale(draft, { width: this.size, height: this.size })
    return draft.drawing.text
  }

  // learn waits until it is known what the drawings of the folder share.
  learn = () => this.studio.library.learn(this.folder)

  // folders asks for the folder.
  folders(change) {
    const { studio } = this
    const { library } = studio
    const paths = [...new Set([this.folder, studio.home, ...library.folders.map((one) => one.path)])]
    const folders = [...paths.map((path) => ({ value: path, title: path || 'The project’s own folder' })), { value: OTHER, title: 'Another folder' }]
    const pick = async (value) => {
      if (value === OTHER) {
        const { value: name } = await studio.bridge.ui.prompt({ title: 'Another folder', label: 'The folder, from the project’s own', value: `${this.folder || studio.home}/`, confirm: 'Take it' })
        value = name?.trim().replace(/^\.?\/+|\/+$/g, '') || this.folder
      }
      this.to = value
      change()
    }
    return html`<fd-select label="Its folder" .options=${folders} .value=${live(this.folder)} @change=${({ detail }) => studio.attempt(() => pick(detail.value))}></fd-select>`
  }

  // view is the part of a pane that asks for it all; change is called after every answer. own says how large it is by
  // itself, to over the sizes what else it can be, and tight whether it can be cut.
  view(change, { own = 'As it is drawn', to = 'Scaled to', tight = true } = {}) {
    const { set } = this
    const sizes = [
      { value: 'own', title: own },
      ...(tight ? [{ value: 'tight', title: 'Cut to what is drawn' }] : []),
      ...SQUARES.map((size) => ({ value: `${size}`, title: `${size} × ${size}`, group: to })),
    ]
    return html`<section class="fd-section">
      <h3>Where it goes</h3>
      <div class="rows-of">
        ${this.folders(change)}
        ${set ? html`<fd-switch label="Make it one of the others there" ?checked=${live(this.join)} @change=${({ detail }) => ((this.joins = detail.value), change())}></fd-switch><p class="fd-caption">${said(set)}</p>` : nothing}
        ${this.join ? nothing : html`<fd-select label="Its size" .options=${sizes} .value=${live(`${this.size}`)} @change=${({ detail }) => ((this.size = /^\d+$/.test(detail.value) ? Number(detail.value) : detail.value), change())}></fd-select>`}
      </div>
    </section>`
  }
}
