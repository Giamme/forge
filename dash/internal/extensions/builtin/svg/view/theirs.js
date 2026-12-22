// theirs.js: what an AI does to the project's drawings while a person looks on (ai/desk.js says it on the bus). A line
// tells it. In the open drawing marks show where, in the gallery the drawings and results that are new or changed wear a
// sign for a while. What the person has marked, picked and in view stays as it is.
import { html, nothing } from '../~kit/html.js'
import { find } from '../doc/style.js'

const STAYS = 9000 // ms that the line and the signs are there

export class Theirs {
  constructor(studio) {
    this.studio = studio
    this.told = null // {by, title, paths, takes, keys}: what was done last
    this.turn = 0
  }

  async take({ project, by, title, marks = [], takes = [] }) {
    const { studio } = this
    if (project !== studio.project?.id || !studio.loaded) return
    await Promise.all([takes.length && studio.takes.load(), studio.reload()])
    const { doc, library } = studio
    const refs = marks.find((mark) => mark.path === doc?.path)?.refs ?? []
    const keys = refs.flatMap((ref) => (find(doc.drawing, ref) ?? []).slice(0, 1)).map((node) => node.key)
    this.turn += 1
    this.told = { by, title, takes, keys, paths: marks.map((mark) => mark.path).filter((path) => library.entry(path)) }
    studio.marks = keys.length ? [{ id: this.turn, keys, by }] : []
    studio.draw()
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.done(), STAYS)
  }

  // has says whether a drawing or a result of the gallery is one of them.
  has = (id) => !!this.told && (this.told.paths.includes(id) || this.told.takes.includes(id))

  done() {
    clearTimeout(this.timer)
    this.told = null
    this.studio.marks = []
    this.studio.draw()
  }

  line() {
    const { told, studio } = this
    if (!told) return nothing
    const more = this.more()
    return html`<div class="strip">
      <fd-icon name="sparkles" size="14"></fd-icon><span><b>${told.by}</b> ${told.title}</span>
      ${more ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(more.run)}>${more.title}</button>` : nothing}
      <button type="button" class="fd-tool" aria-label="Close" @click=${() => this.done()}><fd-icon name="x" size="14"></fd-icon></button>
    </div>`
  }

  // more brings what was done before the person, unless it is there: all of the open drawing.
  more() {
    const { studio, told } = this
    const { takes, keys, paths } = told
    const { doc } = studio
    if (takes.length) return { title: 'Show', run: () => studio.showTakes(takes) }
    if (keys.length) {
      return {
        title: 'Show',
        run() {
          studio.pick(keys)
          studio.canvas.fit({ picked: true })
        },
      }
    }
    if (!paths.length || paths.includes(doc?.path)) return null
    return doc && paths.length === 1 ? { title: 'Open', run: () => studio.open(paths[0]) } : { title: 'Show', run: () => studio.show(paths) }
  }
}
