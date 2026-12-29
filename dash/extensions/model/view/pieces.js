// pieces.js: Model in the app's own pages, each time as pictures: the models that a run changed, on the run; a project's
// models, on the project; and those to attach to a message, over its text box. A press opens Model there, or puts the
// model on the message. What draws is large: it is read when a picture is wanted that is not kept yet.
import '../~kit/controls.js'
import { forge } from '../~kit/forge-kit.js'
import { html, nothing, render, repeat } from '../~kit/html.js'
import { toBlob } from '../~kit/picture.js'
import { following } from '../~kit/run-files.js'
import { count, headOf } from '../ai/words.js'
import { Library, wordsOf } from '../doc/library.js'
import { HOW, changesOf, textsOf } from '../doc/run.js'
import { readScene } from '../doc/scene.js'
import { Album, asImage, drawn, keyFor } from './album.js'
import { coloursOf } from './room.js'
import { soon } from './soon.js'

const MOST = 12 // pictures in a section
const THINGS = 8 // that a message takes
const PICTURES = 4 // and of them with a picture
const LARGE = { width: 1024, height: 768 } // a picture for a message
const PAIR = { width: 960, height: 330 } // one as wide as two of the usual ones (small.js)

const app = document.getElementById('app')
const hello = await forge.hello
const slot = hello.piece?.slot
let context = hello.context ?? {}

const library = new Library(forge, { exports: false })
// show brings Model before the person. A model that has a tab of its own shows there; what a run changed of it is Model's own
// page.
const show = (about) => forge.ui.open({ panel: 'studio', ...(about.model && !about.run && { document: about.model, tab: false }), context: about })
const attempt = async (work) => {
  try {
    await work()
  } catch (error) {
    if (error.kind !== 'cancelled') forge.ui.toast({ title: error.message, lamp: 'red' }).catch(() => {})
  }
}

// ---- the pictures

// Shots are pictures of scenes by an id, one drawn after the other. A key says what a kept one is of.
class Shots {
  constructor(album) {
    this.album = album
    this.known = new Map() // the id of each that was drawn here -> { key, of, src, wrong }
    this.wanted = new Map() // the id of each that is to be drawn -> its key
    this.line = Promise.resolve()
  }

  // of answers a picture, or the one before it until it is there; read gives { scene, problems }, as readScene does.
  of(id, key, read, size) {
    const made = this.known.get(id) ?? this.album.of(id)
    if (made?.key === key && library.same(made.of)) return made
    if (this.wanted.get(id) !== key) {
      this.wanted.set(id, key)
      this.line = this.line.then(() => this.take(id, key, read, size))
    }
    return made
  }

  async take(id, key, read, size) {
    if (this.wanted.get(id) !== key) return // it changed once more, and is drawn as it is by then
    const made = await drawn(key, { read, small: async (scene) => asImage(await (await brushes()).small(scene, size)), library, shelf: async () => (await brushes()).shelf })
    if (this.wanted.get(id) === key) this.wanted.delete(id)
    this.known.set(id, made)
    if (made.src) this.album.put(id, made)
    drawSoon()
  }
}

let brush = null // once a picture was wanted
let coming = null
const brushes = () => (coming ??= import('./small.js').then(({ Brush }) => (brush = new Brush(library, forge))))
library.heard = (paths) => brush?.forget(paths)
const ground = () => coloursOf(document.body).back

// face is one picture; one that cannot be drawn is a sign of what it is.
const face = (look, gone = false) => html`<span ?data-gone=${gone}>${look?.src ? html`<img src=${look.src} alt="" draggable="false" />` : look?.wrong ? html`<fd-icon name="box" size="18"></fd-icon>` : nothing}</span>`

// shot is a key with a picture. It is called what it shows; label says more where the picture alone does, and title what
// a press does.
const shot = ({ looks, name, note = '', label, title = name, press, marked }) => html`<button type="button" class="shot" aria-label=${label ?? nothing} aria-pressed=${marked ?? nothing} title=${title} @click=${press}>
  <span class="looks">${looks}</span>
  <span class="name"><b>${name}</b>${note ? html` <small>${note}</small>` : nothing}</span>
  ${marked === undefined ? nothing : html`<span class="check" aria-hidden="true"><fd-icon name="check" size="12"></fd-icon></span>`}
</button>`
const all = (n, press) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${press}>All ${n} models</button>`

// ---- on a run: the models that it changed, as they were and as they are

const versions = new Shots(new Album(forge, 'versions', { most: 32 }))

const follow = following(forge)
const ofRun = {
  run: null,
  list: null,

  begin: () => versions.album.begin(),

  async read() {
    const { run } = context
    if (run !== this.run) {
      Object.assign(this, { run, list: null })
      await follow(run)
    }
    const { list } = await changesOf(forge, { run })
    if (run !== this.run) return // the panel shows another by now
    this.list = Object.keys(HOW).flatMap((how) => list.filter((one) => one.how === how))
  },

  view() {
    const { list } = this
    if (!list?.length) return nothing
    return html`<div class="shots" data-pairs>${repeat(list.slice(0, MOST), (one) => one.path, (one) => this.shot(one))}</div>
      ${list.length > MOST ? all(list.length, () => this.press(list[0])) : nothing}`
  },

  press: ({ path }) => show({ run: context.run, model: path }),

  // side is the picture of a model as one of the two commits has it: that never changes, so it is drawn once.
  side(one, which) {
    const id = which === 'before' ? `${one.from}:${one.was}` : `${one.to}:${one.path}`
    const read = async () => {
      if (!one.read) await textsOf(forge, [one])
      return readScene(one[which])
    }
    return versions.of(id, `${id} ${ground()}`, read, one.how === 'changed' ? undefined : PAIR)
  },

  shot(one) {
    const { path, how } = one
    const name = wordsOf(path.slice(path.lastIndexOf('/') + 1))
    return shot({
      looks: how === 'changed' ? [face(this.side(one, 'before')), face(this.side(one, 'after'))] : face(this.side(one, how === 'gone' ? 'before' : 'after'), how === 'gone'),
      name,
      note: how === 'changed' ? '' : HOW[how],
      label: how === 'changed' ? `${name} ${HOW[how]}` : undefined,
      title: `Look at ${name} in Model`,
      press: () => attempt(() => this.press(one)),
    })
  },
}

// ---- on a project: its models, those that changed last. The wall in Model takes the pictures from here, and gives its own.

const thumbs = new Shots(new Album(forge, 'thumbs'))
const faceOf = (model) => face(thumbs.of(model.path, keyFor(model, ground()), () => library.whole(model)))

const ofProject = {
  begin: () => thumbs.album.begin(),
  read: () => library.load(),

  view() {
    const { models } = library
    return html`<div class="shots">${repeat(models.slice(0, MOST), (one) => one.path, (one) => shot({ looks: faceOf(one), name: wordsOf(one.name), title: `Open ${wordsOf(one.name)} in Model`, press: () => attempt(() => show({ model: one.path })) }))}</div>
      ${models.length > MOST ? all(models.length, () => attempt(() => show({}))) : nothing}`
  },
}

// ---- for a message: every model. Opened as a panel of its own, a press opens Model.

const picks = hello.piece?.kind === 'provider'
const marked = new Set()
let find = ''
let busy = false

const toAttach = {
  begin: () => thumbs.album.begin(),
  read: () => library.load(),

  view() {
    const { models } = library
    if (!models.length) return html`<fd-empty heading="No models yet" description=${picks ? 'The project’s 3D models show here, to go with a message.' : 'The project’s 3D models show here.'}></fd-empty>`
    const words = find.toLowerCase().split(/\s+/).filter(Boolean)
    const shown = models.filter((one) => words.every((word) => `${one.name} ${wordsOf(one.name).toLowerCase()}`.includes(word)))
    const press = (one) => () => {
      if (!picks) return attempt(() => show({ model: one.path }))
      if (!marked.delete(one.path) && marked.size < THINGS) marked.add(one.path)
      return draw()
    }
    const n = marked.size
    return html`${models.length > 6 ? html`<div class="find"><fd-search placeholder="Find a model" @input=${({ detail }) => ((find = detail.value), draw())}></fd-search></div>` : nothing}
      ${shown.length
        ? html`<div class="shots" role="group" aria-label="The project’s models">${repeat(shown, (one) => one.path, (one) => shot({ looks: faceOf(one), name: wordsOf(one.name), title: picks ? undefined : `Open ${wordsOf(one.name)} in Model`, press: press(one), marked: picks ? marked.has(one.path) : undefined }))}</div>`
        : html`<fd-empty heading="No model is called that"></fd-empty>`}
      ${picks && n ? html`<footer><button type="button" class="fd-key" data-variant="ghost" @click=${() => (marked.clear(), draw())}>Clear</button><button type="button" class="fd-key" data-variant="primary" ?disabled=${busy} @click=${attach}>Attach ${count(n, 'model')}</button></footer>` : nothing}`
  },
}

// attach puts the marked models on the message, each with what it is and the first of them as pictures.
async function attach() {
  if (busy) return
  busy = true
  draw()
  await attempt(async () => {
    const models = [...marked].map((path) => library.model(path)).filter(Boolean)
    const items = []
    for (const model of models) items.push(await asItem(model, items.length < PICTURES))
    await forge.pieces.pick({ items })
    marked.clear()
  })
  busy = false
  draw()
}

async function asItem(model, pictured) {
  const about = { id: model.path.slice(-120), title: wordsOf(model.name), icon: 'box' }
  let scene
  try {
    scene = await library.scene(model)
  } catch (error) {
    return { ...about, text: `The 3D model ${model.file}, whose file does not read: ${error.message}` }
  }
  const text = `The 3D model ${model.file}. ${headOf(model.name, scene)}.`
  if (!pictured) return { ...about, text }
  // Where there is nothing to draw it with, its words go alone.
  const picture = await brushes().then((one) => one.small(scene, LARGE)).catch(() => null)
  return { ...about, text, ...(picture ? { image: await toBlob(picture.canvas, 'image/png') } : {}) }
}

// ---- the page

const page = { 'run.sections': ofRun, 'project.sections': ofProject }[slot] ?? toAttach
let wrong = null // why there is nothing to see

const sorry = (words) => (page === toAttach ? html`<fd-empty heading="No models to show" description=${words}></fd-empty>` : html`<p class="fd-caption">${words}</p>`)
const draw = () => render(wrong ? sorry(wrong) : page.view(), app)
const drawSoon = soon(draw, 60)

async function read() {
  try {
    wrong = null
    await page.read()
  } catch (error) {
    wrong = error.message
  }
  draw()
}
const again = soon(read, 300)

document.body.classList.toggle('fd-app', page === toAttach)
if (page === ofProject && !hello.read_only) {
  forge.panel.actions({ actions: [{ id: 'new', title: 'New model', icon: 'plus' }] })
  forge.on('panel.action', () => attempt(() => show({ make: 'empty' })))
}
forge.on('context.changed', (now) => {
  context = now.context
  return read()
})
forge.on('project.changed', async () => {
  marked.clear()
  await page.begin()
  return read()
})
for (const event of ['files.changed', 'runs.changed']) forge.on(event, again)
forge.on('theme.changed', draw)
await page.begin()
await read()
if (page !== ofRun) await Promise.all(['models', '.'].map((folder) => forge.files.watch({ folder }).catch(() => {}))) // the project has none yet
