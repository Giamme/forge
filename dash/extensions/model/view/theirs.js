// theirs.js: what an AI does to the project's models while a person looks on (ai/desk.js says it on the bus). A line
// tells it, what it changed is marked in the view for a while, and the view goes along to it, unless the person is at
// work here: what they have open and picked stays as it is. What an AI asks to have shown comes before them at once.
import { isWriting } from '../~kit/controls.js'
import { html, nothing } from '../~kit/html.js'
import { find } from '../doc/scene.js'
import { command } from './commands.js'
import { viewFile } from './viewed.js'

const STAYS = 9000 // ms that the line and the marks are there
const HANDS = 4000 // ms after a person last did something in the page in which the view is theirs

export class Theirs {
  constructor(studio) {
    this.studio = studio
    this.told = null // { by, title, path, names, clip }: what was done last
    this.touched = -Infinity
    for (const type of ['pointerdown', 'wheel', 'keydown']) document.addEventListener(type, () => (this.touched = performance.now()), { capture: true, passive: true })
  }

  // busy says that the person is in the middle of something.
  get busy() {
    return !!(this.studio.gesture || this.studio.ways?.busy || isWriting() || document.querySelector('dialog[open]'))
  }

  async take({ project, by, title, path = null, names = [], clip = null, show = false, texture = null, map = null }) {
    const { studio } = this
    if (project !== studio.project?.id || !studio.loaded) return
    await studio.reload()
    this.told = { by, title, path, names, clip }
    const here = !!path && studio.doc?.folder === path
    studio.marks = here ? names.filter((name) => find(studio.scene, name)) : (studio.doc?.marks ?? [])
    if (show || (studio.follows && !this.busy && performance.now() - this.touched > HANDS)) await this.go()
    if (show && texture && studio.doc?.folder === path) this.texture(texture, map)
    this.stay()
  }

  // show brings before the person what an AI wants them to see: a model or a 3D file, with some of its objects picked, a
  // movement that plays, or from a side.
  async show({ by, title, path, names = [], clip = null, view = null, texture = null, map = null }) {
    const { studio } = this
    await studio.reload()
    if (studio.doc?.folder !== path && !(await (studio.library.model(path) ? studio.open(path) : viewFile(studio, path)))) return
    studio.marks = []
    studio.show({ objects: names, clip, view })
    if (texture) this.texture(texture, map)
    this.told = { by, title, path, names: [], clip: null } // it is there: nothing more to press for
    this.stay()
  }

  // texture opens the texture of a body at one of its layers, or its mask. A hand that is painting is not taken off its work.
  texture(what, map) {
    const { studio } = this
    if (this.busy || !find(studio.scene, what.object)) return
    studio.pick([what.object])
    studio.ways.go('paint')
    studio.showMap(map)
    studio.texturing.show(what)
  }

  // stay has the line and the marks be there for a while.
  stay() {
    this.studio.stage.changed('picked')
    this.studio.draw()
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.done(), STAYS)
  }

  // go brings what was done before the person, where that takes nothing from them.
  async go() {
    const { studio, told } = this
    const { path, names, clip } = told
    if (studio.doc?.folder === path && path) {
      if (clip && studio.scene.clips[clip]) {
        if (studio.clip !== clip) studio.showClip(clip)
        if (!studio.playing) studio.play(true)
        return
      }
      const there = names.filter((name) => studio.stage.world.nodes.has(name))
      if (there.length && !studio.stage.sees(there)) studio.stage.fit()
      return
    }
    // On the wall a model that is new or changed is opened, for the person to see how it comes to be.
    if (path && !studio.tab && studio.place === 'wall' && !studio.find && studio.library.model(path)) await studio.open(path)
  }

  done() {
    clearTimeout(this.timer)
    this.told = null
    this.studio.marks = this.studio.doc?.marks ?? []
    this.studio.stage.changed('picked')
    this.studio.draw()
  }

  line() {
    const { told, studio } = this
    if (!told) return nothing
    const more = this.more()
    const { title, icon, run } = command('follow')
    return html`<div class="strip">
      <fd-icon name="sparkles" size="14"></fd-icon><span><b>${told.by}</b> ${told.title}</span>
      ${more ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(more.run)}>${more.title}</button>` : nothing}
      <button type="button" class="fd-tool" aria-label=${title} data-tip=${title} aria-pressed=${studio.follows} @click=${() => run(studio)}><fd-icon name=${icon} size="14"></fd-icon></button>
      <button type="button" class="fd-tool" aria-label="Close" @click=${() => this.done()}><fd-icon name="x" size="14"></fd-icon></button>
    </div>`
  }

  // more brings what was done before the person, unless it is there.
  more() {
    const { studio, told } = this
    const { path, names, clip } = told
    if (!path || !studio.library.model(path)) return null
    if (studio.doc?.folder !== path) return { title: 'Open', run: () => studio.open(path) }
    if (clip && studio.scene.clips[clip]) return studio.playing && studio.clip === clip ? null : { title: 'Play', run: () => (studio.showClip(clip), studio.play(true)) }
    const there = names.filter((name) => find(studio.scene, name))
    return there.length ? { title: 'Show', run: () => (studio.pick(there), studio.stage.fit(there)) } : null
  }
}
