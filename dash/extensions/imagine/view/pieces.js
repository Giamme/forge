// pieces.js: Imagine in the app's own pages, each time as pictures: those that a run changed, on the run; a project's, on
// the project; and what was drawn here and the project's, to attach to a message, over its text box. A press opens Imagine
// there, or marks what goes with the message.
import '../~kit/controls.js'
import { forge } from '../~kit/forge-kit.js'
import { html, nothing, render, repeat } from '../~kit/html.js'
import { following } from '../~kit/run-files.js'
import { Library } from '../library/library.js'
import { titleOf } from '../library/names.js'
import { noteOnly } from '../library/wanted.js'
import { canvasOf, smallOf } from '../pictures/canvas.js'
import { nameOf, ofProduct, SHOWN } from '../pictures/project.js'
import { Changed } from '../pictures/run.js'
import { became } from './changed.js'
import { soon } from './soon.js'
import { bytes, dayOf, many } from './words.js'

const MOST = 16 // pictures in a section
const ROOM = { height: 306, key: 36, gap: 8 } // px that a section has for them at most, what the key for all of them takes, and the way between two
const CARD = { width: 120, height: 113 } // a card, as pieces.css has it
const CHANGED = { width: 120, height: 129 } // and one that says below its name what became of a picture
const SMALL = { width: 480, height: 192 } // dots of a picture of a run at most
const THINGS = 8 // that a message takes
const PICTURES = 4 // and of them with a picture
const LARGE = { width: 1024, height: 1024 } // dots of a picture for a message at most
const PART = 60 // cards that are drawn before one scrolls to the end of them

const app = document.getElementById('app')
const hello = await forge.hello
const slot = hello.piece?.slot
let context = hello.context ?? {}

const show = (about) => attempt(() => forge.ui.open({ panel: 'imagine', context: about }))
async function attempt(work) {
  try {
    await work()
  } catch (error) {
    if (error.kind !== 'cancelled') forge.ui.toast({ title: error.message, lamp: 'red' }).catch(() => {})
  }
}

// fitting is how many of n cards show: whole rows of them, and below them the key for all where there are more. A section
// that is higher would scroll inside a panel that scrolls itself.
function fitting(n, { width, height }) {
  const { gap, key } = ROOM
  const columns = Math.max(1, Math.floor((app.clientWidth + gap) / (width + gap)))
  const rows = (room) => Math.max(1, Math.min(Math.floor((room + gap) / (height + gap)), Math.floor(MOST / columns)))
  return n <= columns * rows(ROOM.height) ? n : columns * rows(ROOM.height - key)
}

// shot is a key with a picture and what it is. Of two pictures it shows one half each, as they are held against one another
// in Imagine. marked is only for one that a press marks.
const shot = ({ looks, name, fact, title, press, marked }) => html`<button type="button" class="shot" aria-pressed=${marked === undefined ? nothing : String(marked)} title=${title} @click=${press}>
  <span class="looks" ?data-half=${looks.length > 1}>${looks.map(({ src, wrong, gone = false }) => html`<span ?data-gone=${gone} title=${wrong ?? nothing}>${src ? html`<img src=${src} alt="" loading="lazy" decoding="async" draggable="false">` : wrong ? html`<fd-icon name="image-off" size="16"></fd-icon>` : nothing}</span>`)}</span>
  <span class="name"><b>${name}</b> <small>${fact}</small></span>
  ${marked === undefined ? nothing : html`<span class="check" aria-hidden="true"><fd-icon name="check" size="12"></fd-icon></span>`}
</button>`
const all = (n, press) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${press}>All ${many(n, 'picture')}</button>`

// ---- on a run: the pictures that it changed, as they were and as they are

const follow = following(forge)
const ofRun = {
  changed: null,

  async read() {
    const { run } = context
    if (run !== this.changed?.run) {
      this.changed?.close()
      this.changed = new Changed(forge, { run }, { came: drawSoon, most: SMALL })
      await follow(run)
    }
    const { changed } = this
    await changed.load()
    if (changed !== this.changed) return // the panel shows another run by now
    draw()
    await changed.look(changed.list.slice(0, MOST))
  },

  view() {
    const { list } = this.changed
    if (!list?.length) return nothing
    const most = fitting(list.length, CHANGED)
    return html`<div class="shots" data-changed>${repeat(list.slice(0, most), ({ path }) => path, (one) => this.shot(one))}</div>
      ${list.length > most ? all(list.length, () => show({ run: context.run })) : nothing}`
  },

  shot(one) {
    const { path, how, before, after } = one
    const looks = how === 'changed' ? [before, after] : [after ?? before]
    return shot({
      looks: looks.map((look) => ({ src: look?.small, wrong: look?.wrong, gone: how === 'gone' })),
      name: nameOf(path),
      fact: became(this.changed, one),
      title: path,
      press: () => show({ run: context.run, file: path }),
    })
  },
}

// ---- the project's pictures: those of the product first, and of them the newest

async function files() {
  const { entries } = await forge.files.list({ folder: '.', kinds: SHOWN })
  const [product, others] = [[], []]
  for (const one of entries.toSorted((a, b) => b.modified - a.modified || a.path.localeCompare(b.path))) (ofProduct(one.path) ? product : others).push(one)
  return [...product, ...others]
}
const card = ({ path, size, href }, more) => shot({ looks: [{ src: href }], name: nameOf(path), fact: bytes(size), title: path, ...more })

const ofProject = {
  list: [],

  async read() {
    this.list = await files()
  },

  view() {
    const { list } = this
    const most = fitting(list.length, CARD)
    return html`<div class="shots">${repeat(list.slice(0, most), ({ path }) => path, (one) => card(one, { press: () => show({ file: one.path }) }))}</div>
      ${list.length > most ? all(list.length, () => show({ place: 'files' })) : nothing}`
  },
}

// ---- for a message: what was drawn here, and the project's. Opened as a panel of its own, a press opens Imagine.

const picks = hello.piece?.kind === 'provider'
const library = new Library(forge)

const toAttach = {
  items: [], // {id, name, words, src, fact, title, of, group}
  marked: new Set(),
  find: '',
  most: PART,
  busy: false,

  async read() {
    const project = await forge.project.get()
    const [, theirs] = await Promise.all([library.load(), project && !project.missing ? files() : []])
    this.items = [
      ...library.pictures.map(({ ref, drawing, picture }) => ({ id: ref, group: 'Drawn here', name: titleOf(drawing.words, 80), words: drawing.words, src: `~own/${picture.small}`, fact: dayOf(drawing.at), title: titleOf(drawing.words, 200), drawing, picture })),
      ...theirs.map((file) => ({ id: file.path, group: project.name, name: nameOf(file.path), words: file.path, src: file.href, fact: bytes(file.size), title: file.path, file })),
    ]
    const there = new Set(this.items.map(({ id }) => id))
    for (const id of this.marked) if (!there.has(id)) this.marked.delete(id)
  },

  view() {
    const { items, marked, busy, most } = this
    if (!items.length) return html`<fd-empty heading="No pictures yet" description=${`What you draw in Imagine and the project’s pictures show here${picks ? ', to go with a message' : ''}.`}><button type="button" class="fd-key" @click=${() => show({ new: true })}>Draw one</button></fd-empty>`
    const words = this.find.toLowerCase().split(/\s+/).filter(Boolean)
    const found = items.filter((one) => words.every((word) => one.words.toLowerCase().includes(word)))
    const groups = Map.groupBy(found.slice(0, most), ({ group }) => group)
    const n = marked.size
    return html`${items.length > 6 ? html`<div class="find"><fd-search placeholder="Find a picture" @input=${({ detail }) => (Object.assign(this, { find: detail.value, most: PART }), draw())}></fd-search></div>` : nothing}
      ${found.length
        ? html`<div class="all" @scroll=${this.scrolls}>${[...groups].map(([name, some]) => html`<section aria-label=${name}><h2>${name}<small>${found.filter(({ group }) => group === name).length}</small></h2>
            <div class="shots">${repeat(some, ({ id }) => id, (one) => shot({ ...one, looks: [one], press: () => this.press(one), marked: picks ? marked.has(one.id) : undefined }))}</div></section>`)}</div>`
        : html`<fd-empty heading="No picture is called that"></fd-empty>`}
      ${n ? html`<footer><button type="button" class="fd-key" data-variant="ghost" @click=${() => (marked.clear(), draw())}>Clear</button><button type="button" class="fd-key" data-variant="primary" ?disabled=${busy} @click=${() => this.attach()}>${busy ? 'Attaches…' : `Attach ${many(n, 'picture')}`}</button></footer>` : nothing}`
  },

  // More are drawn once one comes near the end of them.
  scrolls: ({ target }) => {
    const { most, items } = toAttach
    if (most >= items.length || target.scrollTop + 2 * target.clientHeight < target.scrollHeight) return
    toAttach.most += PART
    draw()
  },

  press({ id, file }) {
    const { marked } = this
    if (!picks) return show(file ? { file: id } : { picture: id })
    if (!marked.delete(id) && marked.size < THINGS) marked.add(id)
    return draw()
  },

  // attach puts the marked ones on the message, each with what it is and the first of them as pictures.
  async attach() {
    if (this.busy) return
    this.busy = true
    draw()
    await attempt(async () => {
      const some = this.items.filter(({ id }) => this.marked.has(id))
      await forge.pieces.pick({ items: await Promise.all(some.map((one, i) => asItem(one, i < PICTURES))) })
      this.marked.clear()
    })
    this.busy = false
    draw()
  },
}

async function asItem({ id, name, src, file, drawing, picture }, pictured) {
  const about = {
    id: id.slice(-120),
    title: name,
    icon: 'image',
    text: file ? `The project’s picture ${file.path}, ${bytes(file.size)}.` : `The picture ${id} that Imagine drew from: ${titleOf(drawing.sent ?? drawing.words, 900)}`,
  }
  if (!pictured) return about
  // One that the browser cannot draw goes with its words alone.
  const image = await fetch(file ? src : `~own/${picture.path}`).then((one) => one.blob()).then(async (blob) => smallOf(await canvasOf({ blob }), LARGE)).catch(() => null)
  return image ? { ...about, image } : about
}

// ---- the page

const page = { 'run.sections': ofRun, 'project.sections': ofProject }[slot] ?? toAttach
let wrong = null // why there is nothing to see

const sorry = (words) => (page === toAttach ? html`<fd-empty heading="No pictures to show" description=${words}></fd-empty>` : html`<p class="fd-caption">${words}</p>`)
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
  forge.panel.actions({ actions: [{ id: 'new', title: 'New picture', icon: 'plus' }] })
  forge.on('panel.action', () => show({ new: true }))
}
forge.on('context.changed', (now) => {
  context = now.context
  return read()
})
forge.on('project.changed', () => {
  toAttach.marked.clear()
  return read()
})
forge.on('files.changed', (what) => {
  if (noteOnly(what)) return
  again()
  if (page === ofProject) forge.pieces.changed({ piece: 'pictures' }).catch(() => {}) // it shows nowhere by now
})
forge.on('runs.changed', again)
await read()
let width = app.clientWidth
new ResizeObserver(() => width !== app.clientWidth && ((width = app.clientWidth), draw())).observe(app)
if (page !== ofRun) await forge.files.watch({ folder: '.' }).catch(() => {}) // the project's folder is not there
