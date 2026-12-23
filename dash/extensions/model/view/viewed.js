// viewed.js: a 3D file of the project as it is, to be looked at from all sides, with its parts in the list and its
// movements in the timeline. It opens as any model does; but nothing is written, until somebody makes a model of it.
import { html, nothing } from '../~kit/html.js'
import { listed } from '../ai/words.js'
import { write } from '../doc/format.js'
import { baseOf, stemOf } from '../doc/library.js'
import { walk } from '../doc/scene.js'
import { sceneOf } from '../in/apart.js'
import { modelOf, sized } from './files.js'
import { ago } from './wall.js'

const LISTED = 60 // materials in the pane
const LATE = 300 // ms after which a card says that its file is on its way

// A Viewed has what the page asks of a Doc (doc/doc.js), and nothing that changes one.
export class Viewed {
  // file is as the library lists it, made what in/apart.js makes of it.
  constructor(studio, file, made) {
    Object.assign(this, { studio, file, ...made, fixed: true, problems: [], problem: null, undoes: null, redoes: null, marks: [] })
  }

  // read is what there is to see of a file, and of which files it is made: { …, of }. Where it does not read, the error has
  // them too.
  static async read({ library, shelf }, path) {
    const { now } = library
    const of = () => library.which(shelf.partsOf(path), now)
    try {
      return { ...(await sceneOf(shelf, path)), of: of() }
    } catch (error) {
      throw Object.assign(error, { of: of() })
    }
  }

  // follow takes in the file as somebody else writes it; false says that it is not there any more, which a list that may
  // not be all does not tell. While it does not read, as one that is only half written, it stays here as it was.
  async follow() {
    const { library } = this.studio
    const file = library.file(this.file.path)
    this.changed = !!file && !library.same(this.of)
    if (!this.changed) return !!file || library.late
    this.file = file
    let made
    try {
      made = { ...(await Viewed.read(this.studio, file.path)), problems: [] }
    } catch (error) {
      made = { of: error.of, problems: [{ where: 'the file', message: `${error.message}. This is how it was before` }] }
    }
    if (this.file === file) Object.assign(this, made)
    return true
  }

  get folder() {
    return this.file.path
  }

  get path() {
    return this.file.path
  }

  get name() {
    return stemOf(this.file.path)
  }

  get shown() {
    return this.scene
  }

  get text() {
    const { floor: _, ...scene } = this.scene
    return write(scene)
  }

  show() {}
  undo = async () => null
  redo = async () => null

  // ---- what the page asks of a model that only shows (versions.js has the same)

  get title() {
    return baseOf(this.file.path)
  }

  get told() {
    return { place: 'file', file: this.file.path }
  }

  get about() {
    return { id: 'file', title: this.title, icon: 'box', text: `They look at the 3D file ${this.file.path} of the project. No model is made of it.` }
  }

  why = 'This is the file as it is: make a model of it to change something'

  strip(studio) {
    return html`<span class="run" title=${this.file.path}>${this.file.path}</span>
      ${studio.locked ? nothing : html`<button type="button" class="fd-key" data-size="small" data-variant="primary" data-tip="A model of its parts, to change them" @click=${() => studio.attempt(() => modelOf(studio, this.file.path))}>Make a model of it</button>`}`
  }

  // pane is what stands beside it while nothing is picked. facts are the model's own (about-scene.js), and ball draws a
  // material.
  pane(studio, facts, ball) {
    const { file, left } = this
    const looks = this.looks(studio)
    return {
      icon: 'package',
      title: this.title,
      body: html`<section class="fd-section"><h3>The file</h3><dl class="facts"><dt>On disk</dt><dd>${sized(file.size)}</dd><dt>Changed</dt><dd>${ago(file.modified)}</dd></dl></section>
        ${facts}
        ${looks.length
          ? html`<section class="fd-section"><h3>Materials</h3><ul class="changes">${looks.slice(0, LISTED).map(({ name, look, objects }) => html`<li><button type="button" data-tip="Pick what is made of it" @click=${() => studio.pick(objects)}>${ball(look, 18)}<b>${name}</b><span>${objects.length === 1 ? objects[0] : `${objects.length} parts`}</span></button></li>`)}</ul>${looks.length > LISTED ? html`<p class="quiet">And ${looks.length - LISTED} more</p>` : nothing}</section>`
          : nothing}
        ${left.length ? html`<section class="fd-section"><h3>Left out</h3><p>${listed(left)[0].toUpperCase()}${listed(left).slice(1)}. Model has nothing for them, or cannot read them.</p></section>` : nothing}`,
    }
  }

  // looks are the materials that its bodies bring, with the objects that are made of each: [{ name, look, objects }].
  looks(studio) {
    const out = new Map()
    walk(this.scene, (object) => {
      if (object.shape !== 'file') return
      for (const [name, look] of Object.entries(studio.builder.of(object, this.scene)?.looks ?? {})) {
        const key = look.three ?? name
        if (!out.has(key)) out.set(key, { name, look, objects: [] })
        out.get(key).objects.push(object.name)
      }
    })
    return [...out.values()]
  }
}

// viewFile shows a 3D file of the project, and answers as studio.enter does.
export async function viewFile(studio, path) {
  const went = ++studio.went
  const file = studio.library.file(path)
  if (!file) throw new Error(`${path} is not in the project’s folder`)
  // A large one takes a while: its card says that it is on its way.
  const say = (coming) => {
    studio.coming = coming
    studio.draw()
  }
  const late = setTimeout(() => say(path), LATE)
  try {
    const made = await Viewed.read(studio, path)
    return went === studio.went ? studio.enter(new Viewed(studio, file, made)) : null
  } finally {
    clearTimeout(late)
    if (studio.coming === path) say(null)
  }
}
