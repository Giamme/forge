// pieces.js: SVG Studio in the app's own pages, each time as pictures: the drawings that a run changed, on the run; a
// project's drawings, on the project; and those to attach to a message, over its text box. A press opens the studio there,
// or puts the drawing on the message.
import '../~kit/controls.js'
import { forge } from '../~kit/forge-kit.js'
import { html, nothing, render, repeat } from '../~kit/html.js'
import { toBlob } from '../~kit/picture.js'
import { following } from '../~kit/run-files.js'
import { headOf } from '../ai/words.js'
import { Drawing } from '../doc/drawing.js'
import { betterOn } from '../doc/inks.js'
import { Library, nameOf } from '../doc/library.js'
import { viewOf } from '../doc/measure.js'
import { changesOf, HOW, textsOf } from '../doc/run.js'
import './look.js'
import { drawn, sizeFor } from './picture.js'
import { soon } from './soon.js'
import { Marks, Wall } from './wall.js'
import { drawings, upper } from './words.js'

const MOST = 16 // pictures in a section
const ROOM = { height: 306, key: 35 } // px that a section has for them at most, and what the key for all of them takes
const CARD = { width: 84, pair: 136, height: 93, gap: 6 } // as pieces.css has them
const WIDE = 1.8 // how much wider than high a drawing is whose two looks stand one above the other
const PICTURES = 4 // that a message takes, of 8 things at most
const THINGS = 8
const LARGE = 512 // dots of the longer side of a picture for a message
const GROUNDS = { light: '#ffffff', dark: '#17191e' }

const app = document.getElementById('app')
const hello = await forge.hello
const slot = hello.piece?.slot
let context = hello.context ?? {}

// show brings the studio before the person. A drawing that has a tab of its own shows there; what a run changed of it is the
// studio's own page.
const show = (about) => forge.ui.open({ panel: 'studio', ...(about.file && !about.run && { document: about.file, tab: false }), context: about })
const attempt = async (work) => {
  try {
    await work()
  } catch (error) {
    if (error.kind !== 'cancelled') forge.ui.toast({ title: error.message, lamp: 'red' }).catch(() => {})
  }
}

// groundFor is the ground that more of a drawing is seen on, or the app's own.
const better = new WeakMap()
function groundFor(drawing) {
  if (drawing && !better.has(drawing)) better.set(drawing, betterOn(drawing))
  return (drawing && better.get(drawing)) ?? (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
}

// fitting is how many of n pictures show: whole rows of them, and below them the key for all where there are more. A
// section that is higher would scroll inside a panel that scrolls itself.
function fitting(n, width = CARD.width) {
  const columns = Math.max(1, Math.floor((app.clientWidth + CARD.gap) / (width + CARD.gap)))
  const rows = (height) => Math.max(1, Math.min(Math.floor((height + CARD.gap) / (CARD.height + CARD.gap)), Math.floor(MOST / columns)))
  return n <= columns * rows(ROOM.height) ? n : columns * rows(ROOM.height - ROOM.key)
}

// shot is a drawing to press: its looks, one or two, and its name under them. Its path is what the pointer reads.
const shot = ({ looks, ground, wide = false, name, note = '', path, label, press }) => html`<button type="button" class="shot" aria-label=${label} title=${path} @click=${press}>
  <span class="looks" ?data-wide=${wide}>${looks.map(({ what, gone }) => html`<span class="ground" data-ground=${ground} ?data-gone=${gone}>${what ? html`<svg-look .what=${{ ...what, scheme: ground }}></svg-look>` : nothing}</span>`)}</span>
  <span class="name"><b>${name}</b> ${note ? html`<small>${note}</small>` : nothing}</span>
</button>`
const all = (n, press) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${press}>All ${n} drawings</button>`

// ---- on a run: the drawings that it changed, as they were and as they are

const follow = following(forge)
const ofRun = {
  run: null,
  list: null,

  async read() {
    const { run } = context
    if (run !== this.run) {
      Object.assign(this, { run, list: null })
      await follow(run)
    }
    const { list } = await changesOf(forge, { run })
    if (run !== this.run) return // the panel shows another by now
    const read = new Map((this.list ?? []).map((one) => [`${one.from} ${one.to} ${one.path}`, one]))
    this.list = Object.keys(HOW).flatMap((how) => list.filter((one) => one.how === how)).map((one) => read.get(`${one.from} ${one.to} ${one.path}`) ?? one)
    draw()
    await textsOf(forge, this.list.slice(0, MOST).filter((one) => !one.read), drawSoon)
  },

  view() {
    const { list } = this
    if (!list?.length) return nothing
    const most = fitting(list.length, CARD.pair)
    return html`<div class="shots" data-pairs>${repeat(list.slice(0, most), (one) => one.path, (one) => this.shot(one))}</div>
      ${list.length > most ? all(list.length, () => this.press(list[0])) : nothing}`
  },

  press: ({ path }) => show({ run: context.run, file: path }),

  // drawing is one of the list as it is by now, read once.
  drawings: new WeakMap(),
  drawing(one, text) {
    if (this.drawings.get(one)?.text !== text) this.drawings.set(one, new Drawing(text))
    return this.drawings.get(one)
  },

  shot(one) {
    const { path, how, before, after } = one
    const text = (said) => (typeof said === 'string' ? { text: said } : null)
    const last = after ?? before
    const drawing = last ? this.drawing(one, last) : null
    const { width, height } = drawing?.root ? viewOf(drawing).size : { width: 1, height: 1 }
    return shot({
      looks: how === 'changed' ? [{ what: text(before) }, { what: text(after) }] : [{ what: text(last), gone: how === 'gone' }],
      ground: groundFor(drawing),
      wide: how === 'changed' && width > height * WIDE,
      name: nameOf(path),
      note: how === 'changed' ? '' : HOW[how],
      path,
      label: `${nameOf(path)}, ${HOW[how].toLowerCase()}: compare in SVG Studio`,
      press: () => this.press(one),
    })
  },
}

// ---- on a project: its drawings, those that changed last

const library = new Library(forge)

// known is an entry as a drawing, once it was read; the page is drawn again then.
function known(entry) {
  const { drawing } = library.one(entry)
  if (!drawing) library.drawing(entry).then(drawSoon, () => {}) // it went meanwhile
  return drawing
}

const ofProject = {
  read: () => library.load(),

  view() {
    const last = [...library.entries].sort((a, b) => b.modified - a.modified || (a.path < b.path ? -1 : 1))
    const most = fitting(last.length)
    // Where two have one name, who cannot see them hears the folder too.
    const called = ({ name, folder, path }) => (folder && last.some((one) => one.name === name && one.path !== path) ? `${name} of ${folder}` : name)
    return html`<div class="shots">${repeat(last.slice(0, most), (entry) => entry.path, (entry) => shot({ looks: [{ what: { library, entry } }], ground: groundFor(known(entry)), name: entry.name, path: entry.path, label: `Open ${called(entry)} in SVG Studio`, press: () => show({ file: entry.path }) }))}</div>
      ${last.length > most ? all(last.length, () => show({ folder: '' })) : nothing}`
  },
}

// ---- for a message: every drawing. Opened as a panel of its own, a press opens the studio.

const picks = hello.piece?.kind === 'provider'
let find = ''
let busy = false

const marks = new Marks(() => draw())
const toggle = (item) => {
  const next = new Set(marks.marked)
  if (!next.delete(item.id) && next.size < THINGS) next.add(item.id)
  marks.mark(next, item.id)
}
const wall = new Wall(app, marks, {
  items: () => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean)
    return library.entries.filter((entry) => words.every((word) => entry.path.toLowerCase().includes(word))).sort((a, b) => (a.folder === b.folder ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.folder < b.folder ? -1 : 1)).map((entry) => ({ id: entry.path, name: entry.name, entry }))
  },
  size: () => 72,
  look: ({ id, name, entry }) => {
    const scheme = groundFor(known(entry))
    const check = html`<span class="check" aria-hidden="true" @pointerdown=${(event) => event.stopPropagation()} @click=${(event) => (event.stopPropagation(), toggle({ id }))}><fd-icon name="check" size="12"></fd-icon></span>`
    return { on: scheme, ground: html`<svg-look .what=${{ library, entry, scheme }}></svg-look>${picks ? check : nothing}`, name, label: name }
  },
  press: (item) => (marks.marked.size && picks ? toggle(item) : take([item])),
  open: () => take(chosen()),
  menu: () => {},
  groupOf: ({ entry }) => entry.folder,
  head: (folder, n) => html`<span><b>${folder || 'The project’s own folder'}</b><small>${n}</small></span>`,
  empty: () => html`<fd-empty heading="No drawing is called that"></fd-empty>`,
})
const chosen = () => wall.shown.filter((item) => marks.marked.has(item.id)).slice(0, THINGS)

const toAttach = {
  read: () => library.load(),

  view() {
    if (!library.entries.length) return html`<fd-empty heading="No drawings yet" description="Every SVG in the project’s files shows here, to go with a message."></fd-empty>`
    const n = marks.marked.size
    return html`<div class="find"><fd-search placeholder="Find a drawing" @input=${({ detail }) => ((find = detail.value), draw(), wall.top())}></fd-search></div>
      ${wall.view({ label: 'The project’s drawings', ground: groundFor() })}
      ${picks && n ? html`<footer><button type="button" class="fd-key" data-variant="ghost" @click=${() => marks.mark([])}>Clear</button><button type="button" class="fd-key" data-variant="primary" ?disabled=${busy} @click=${() => take(chosen())}>Attach ${drawings(n)}</button></footer>` : nothing}`
  },

  drawn: () => library.entries.length && wall.lay(),
}

// take puts drawings on the message, each with what it is and the first of them as pictures; or opens one.
function take(items) {
  if (busy || !items.length) return undefined
  if (!picks) return show({ file: items[0].entry.path })
  busy = true
  draw()
  return attempt(async () => {
    try {
      await forge.pieces.pick({ items: await Promise.all(items.map((item, i) => asItem(item, i < PICTURES))) })
    } finally {
      busy = false
      draw()
    }
  })
}

async function asItem({ id, name, entry }, pictured) {
  const drawing = await library.drawing(entry)
  const about = { id: id.slice(-120), title: name, icon: 'shapes' }
  if (!drawing.root || drawing.problem) return { ...about, text: `The drawing ${entry.path}, whose code does not read.` }
  const text = `The drawing ${headOf(entry.path, drawing)}.`
  if (!pictured) return { ...about, text }
  const scheme = betterOn(drawing) ?? 'light'
  const picture = await drawn(drawing, { ...sizeFor(drawing, LARGE), scheme, ground: GROUNDS[scheme] })
  return { ...about, text, image: await toBlob(picture, 'image/png') }
}

// ---- the page

const page = { 'run.sections': ofRun, 'project.sections': ofProject }[slot] ?? toAttach
let wrong = null // why there is nothing to see

const sorry = (words) =>
  page === toAttach ? html`<fd-empty heading="No drawings to show" description="${upper(words)}."></fd-empty>` : html`<p class="fd-caption">${words}</p>`
function draw() {
  render(wrong ? sorry(wrong) : page.view(), app)
  if (!wrong) page.drawn?.()
}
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
  forge.panel.actions({ actions: [{ id: 'new', title: 'New drawing', icon: 'plus' }] })
  forge.on('panel.action', () => show({ make: 'words' }))
}
forge.on('context.changed', (now) => {
  context = now.context
  return read()
})
forge.on('project.changed', read)
forge.on('files.changed', again)
forge.on('runs.changed', again)
forge.on('theme.changed', draw)
await read()
let width = app.clientWidth
new ResizeObserver(() => width !== app.clientWidth && ((width = app.clientWidth), draw())).observe(app)
if (page !== ofRun) await forge.files.watch({ folder: '.' }).catch(() => {}) // the project's folder is not there
