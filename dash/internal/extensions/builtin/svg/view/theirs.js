// theirs.js: what an AI does to the project's drawings while a person looks on (ai/desk.js says it on the bus). A line
// tells it. In the open drawing marks show where, in the gallery the drawings and results that are new or changed wear a
// sign for a while. The view goes along to them, unless the person is at work here: what they have open, marked or
// looked for stays as it is. What an AI asks to have shown comes before them at once.
import { isWriting } from '../~kit/controls.js'
import { html, nothing } from '../~kit/html.js'
import { find } from '../doc/style.js'
import { command } from './commands.js'

const STAYS = 9000 // ms that the line and the signs are there
const HANDS = 4000 // ms after a person last did something in the page in which the view is theirs

export class Theirs {
  constructor(studio) {
    this.studio = studio
    this.told = null // {by, title, paths, takes, keys, icons}: what was done last
    this.turn = 0
    this.touched = -Infinity // when the person last did something in the page
    for (const type of ['pointerdown', 'wheel', 'keydown']) document.addEventListener(type, () => (this.touched = performance.now()), { capture: true, passive: true })
  }

  async take({ project, by, title, marks = [], takes = [], icons = null }) {
    const { studio } = this
    if (project !== studio.project?.id || !studio.loaded) return
    await Promise.all([takes.length && studio.takes.load(), studio.reload()])
    const { doc, library } = studio
    const refs = marks.find((mark) => mark.path === doc?.path)?.refs ?? []
    const keys = refs.flatMap((ref) => (find(doc.drawing, ref) ?? []).slice(0, 1)).map((node) => node.key)
    this.turn += 1
    this.told = { by, title, takes, keys, icons, paths: marks.map((mark) => mark.path).filter((path) => library.entry(path)) }
    studio.marks = keys.length ? [{ id: this.turn, keys, by }] : []
    if (studio.follows && !this.busy && performance.now() - this.touched > HANDS) this.go()
    this.stay()
  }

  // busy says that the person is in the middle of something.
  get busy() {
    const { gesture, editing } = this.studio
    return !!(gesture || editing || isWriting() || document.querySelector('dialog[open]'))
  }

  // show brings before the person what an AI wants them to see: a drawing, or a folder in the gallery.
  async show({ by, title, file, folder }) {
    const { studio } = this
    await studio.reload()
    if (!file) studio.lookIn(folder)
    else if (studio.place === 'edit' && studio.doc?.path === file) studio.canvas.fit()
    else await studio.open(file)
    this.told = { by, title, paths: [], takes: [], keys: [], icons: null }
    studio.marks = []
    this.stay()
  }

  // stay has the line and the signs be there for a while.
  stay() {
    this.studio.draw()
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.done(), STAYS)
  }

  // go brings what was done into view where the person is: the part of the open drawing that changed, or in the gallery
  // the drawings and results.
  go() {
    const { studio, told } = this
    const { takes, paths, keys } = told
    if (studio.place === 'edit') return keys.length && studio.canvas.show(keys)
    if (studio.tab || studio.place !== 'gallery' || studio.find || studio.filter) return undefined
    const here = takes.length ? studio.shelf.kind === 'takes' : paths.every((path) => studio.shows(path))
    if (here) studio.reveal = takes[0] ?? paths[0]
    else if (!studio.marked.size) (takes.length ? studio.showTakes : studio.show).call(studio, takes.length ? takes : paths, { mark: false })
    return undefined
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
    const { title, icon, run } = command('follow')
    return html`<div class="strip" role="status">
      <fd-icon name="sparkles" size="14"></fd-icon><span><b>${told.by}</b> ${told.title}</span>
      ${more ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(more.run)}>${more.title}</button>` : nothing}
      <button type="button" class="fd-tool" aria-label=${title} data-tip=${title} aria-pressed=${studio.follows} @click=${() => run(studio)}><fd-icon name=${icon} size="14"></fd-icon></button>
      <button type="button" class="fd-tool" aria-label="Close" @click=${() => this.done()}><fd-icon name="x" size="14"></fd-icon></button>
    </div>`
  }

  // more brings what was done before the person, unless it is there: all of the open drawing.
  more() {
    const { studio, told } = this
    const { takes, keys, paths, icons } = told
    const { doc } = studio
    if (icons) return { title: 'Show', run: () => studio.make('pack', { path: icons, anew: true }) }
    if (takes.length) return studio.place === 'gallery' && studio.shelf.kind === 'takes' ? null : { title: 'Show', run: () => studio.showTakes(takes) }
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
