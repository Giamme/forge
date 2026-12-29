// pieces.js: Speak in the app's own pages: the sounds of a project, and on a run those that it changed, as they are and as
// they were. A press lets one be heard where it stands. What is on the disk shows in Speak too, with all the others.
import '../~kit/controls.js'
import { forge } from '../~kit/forge-kit.js'
import { html, nothing, render, repeat } from '../~kit/html.js'
import { blobAt, changesOf, following, nameAt, sameThings, weigh } from '../~kit/run-files.js'
import { Library } from '../doc/library.js'
import { soon } from './soon.js'
import { Tape } from './tape.js'
import { bytes, clock, many } from './words.js'

const ROOM = { height: 306, key: 36 } // px that a section has for its rows at most, and what the key for all of them takes
const ROW = { height: 32, gap: 16, over: 16 } // a row, as pieces.css has it, and how much wider than the page they are
const TYPES = { ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4' }
const WORDS = 200 // bytes that hardly a sound has, and what Git LFS puts in the place of one
const HOW = ['changed', 'new', 'moved', 'gone'] // what can have become of a sound, in the order that they show

const app = document.getElementById('app')
const hello = await forge.hello
let context = hello.context ?? {}

const fileOf = (path) => path.split('/').at(-1)
const say = (title, description) => forge.ui.toast({ title, description, lamp: 'red' }).catch(() => {})
const show = (about) => forge.ui.open({ panel: 'speak', context: about }).catch((error) => error.kind !== 'cancelled' && say(error.message))

// ---- what is heard, one sound at a time

const tape = new Tape({ tell: () => draw(), fail: (error, id) => (error.kind === 'cannot' ? say(`${fileOf(id)} cannot be heard here`, error.message) : say(error.message)) })

let follows = 0
// follow moves the line under what is heard, for as long as it is.
function follow() {
  app.style.setProperty('--heard', tape.share)
  if (!tape.element) return
  follows ||= requestAnimationFrame(() => {
    follows = 0
    follow()
  })
}

// fitting is how many of n rows show, each so many px wide at least: as many as there is room for, or fewer and below them
// the key for all. A section that is higher would scroll inside a panel that scrolls itself.
function fitting(n, width) {
  const columns = Math.max(1, Math.floor((app.clientWidth + ROW.over + ROW.gap) / (width + ROW.gap)))
  const most = (room) => columns * Math.floor(room / ROW.height)
  return n <= most(ROOM.height) ? n : most(ROOM.height - ROOM.key)
}

// row is a sound: a key as wide as the row, by which it is heard, and what else there is to do with it. from is its address,
// or reads it (Tape); on says that it is heard, in one way or another.
const row = ({ id, from, name, fact, title, on = tape.id === id, gone = false }, more = nothing) => html`<li ?data-on=${on} ?data-gone=${gone}>
  <button type="button" class="hear" aria-label=${`${tape.id === id ? 'Stop' : 'Play'} ${name}${fact && `, ${fact}`}`} title=${title} @click=${() => tape.toggle(id, from)}>
    <fd-icon name=${tape.id === id ? 'pause' : 'play'} size="14"></fd-icon><b>${name}</b> <small>${fact}</small>
  </button>${more}
</li>`
const all = (n, press) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${press}>All ${many(n, 'sound')}</button>`

// ---- on a run: the sounds that it changed

const hears = following(forge)
const ofRun = {
  run: null,
  list: [],
  weights: new Map(), // what git calls a sound -> its bytes
  wrong: new Map(), // the same -> why there is nothing to hear of it
  whole: false, // whether every one shows: nowhere else are there the others

  async read() {
    const { run } = context
    if (run !== this.run) {
      Object.assign(this, { run, whole: false })
      tape.stop()
      await hears(run)
    }
    const { list } = await changesOf(forge, { run }, sameThings)
    const names = list.flatMap((one) => [nameAt(one, 'before'), nameAt(one, 'after')])
    await weigh(forge, names, this.weights)
    // One that Git LFS keeps elsewhere is a few words in its place, which say what it weighs.
    await Promise.all(names.filter((name) => this.weights.get(name) < WORDS).map((name) => this.bring(name).catch(() => {})))
    if (run === this.run) this.list = list.toSorted((a, b) => HOW.indexOf(a.how) - HOW.indexOf(b.how))
  },

  view() {
    const { list, whole } = this
    const most = whole ? list.length : fitting(list.length, 340)
    return html`<ul class="sounds" data-changed>${repeat(list.slice(0, most), ({ path }) => path, (one) => this.row(one))}</ul>
      ${list.length > most ? all(list.length, () => ((this.whole = true), draw())) : nothing}`
  },

  row(one) {
    const { path, was, how } = one
    const name = fileOf(path)
    const gone = how === 'gone'
    // The run may go on while one of them is heard: its commits are others then, and it is the same sound still.
    const [before, after] = ['before', 'after'].map((side) => ({ id: `${side}/${path}`, from: () => this.bring(nameAt(one, side)) }))
    const main = gone ? before : after
    const about = { ...main, name, fact: this.became(one), title: was && was !== path ? `${was} → ${path}` : path, gone, on: [before.id, after.id].includes(tape.id) }
    if (how !== 'changed') return row(about)
    return row(about, html`<button type="button" class="fd-tool" aria-label=${`Before: ${name} as it was`} aria-pressed=${tape.id === before.id} title=${was} @click=${() => tape.toggle(before.id, before.from)}>Before</button>`)
  },

  // became says in a line what has become of one: 43 KB → 28 KB, or New, 43 KB.
  became(one) {
    const [before, after] = ['before', 'after'].map((side) => this.weights.get(nameAt(one, side)))
    if (one.how === 'changed') return before === undefined || after === undefined ? 'Changed' : `${bytes(before)} → ${bytes(after)}`
    const weight = after ?? before
    return `${{ new: 'New', moved: 'Moved', gone: 'Gone' }[one.how]}${weight === undefined ? '' : `, ${bytes(weight)}`}`
  },

  // bring reads a sound as a commit holds it.
  async bring(name) {
    const { weights, wrong } = this
    try {
      if (wrong.has(name)) throw wrong.get(name)
      return await blobAt(forge, 'sound', name, { type: TYPES[name.split('.').at(-1).toLowerCase()], weights })
    } catch (error) {
      if (error.kind === 'cannot') wrong.set(name, error)
      throw error
    }
  },
}

// ---- on a project: its sounds, the newest first

const library = new Library(forge)
const lengths = new Map() // a file, with its time -> how many seconds it takes: null while that is read, NaN where the browser cannot

function lengthOf({ path, size, modified, href }) {
  const file = `${path} ${modified}`
  if (!lengths.has(file)) {
    lengths.set(file, null)
    const head = new Audio()
    head.onloadedmetadata = head.onerror = () => {
      lengths.set(file, head.duration)
      drawSoon()
    }
    Object.assign(head, { preload: 'metadata', src: href })
  }
  const seconds = lengths.get(file)
  if (seconds === null) return ''
  if (!Number.isFinite(seconds)) return bytes(size)
  return seconds < 1 ? `${Math.max(0.1, seconds).toFixed(1)} s` : clock(seconds)
}

const ofProject = {
  list: [],

  async read() {
    this.list = await library.listSounds()
  },

  view() {
    const { list } = this
    const most = fitting(list.length, 260)
    return html`<ul class="sounds">${repeat(list.slice(0, most), ({ path }) => path, (one) => this.row(one))}</ul>
      ${list.length > most ? all(list.length, () => show({ sounds: true })) : nothing}`
  },

  row(one) {
    const { path, name, href } = one
    return row(
      { id: path, from: href, name, fact: lengthOf(one), title: path },
      html`<button type="button" class="fd-tool show" aria-label=${`Show ${name} in Speak`} data-tip="Show in Speak" @click=${() => show({ sound: path })}><fd-icon name="audio-lines" size="14"></fd-icon></button>`,
    )
  },
}

// ---- the page

const page = hello.piece?.slot === 'run.sections' ? ofRun : ofProject
let wrong = null // why there is nothing to hear

function draw() {
  render(wrong ? html`<p class="fd-caption">${wrong}</p>` : page.list.length ? page.view() : nothing, app)
  follow()
}
const drawSoon = soon(draw, 60)

async function read() {
  try {
    await page.read()
    wrong = null
  } catch (error) {
    wrong = error.message
  }
  draw()
}
const again = soon(read, 300)

if (page === ofProject && !hello.read_only) {
  forge.panel.actions({ actions: [{ id: 'new', title: 'New script', icon: 'plus' }] })
  forge.on('panel.action', () => show({ new: true }))
}
forge.on('context.changed', (now) => {
  context = now.context
  return read()
})
forge.on('project.changed', () => {
  tape.stop()
  return read()
})
forge.on('files.changed', () => {
  again()
  forge.pieces.changed({ piece: 'sounds' }).catch(() => {}) // it shows nowhere by now
})
forge.on('runs.changed', again)
forge.on('page.left', () => tape.stop())
// What Forge says by itself waits for what is heard here.
forge.on('bus.message', ({ topic, data }) => topic === 'listens?' && tape.element && forge.bus.send({ topic: 'listens', data }).catch(() => {}))
await read()
let width = app.clientWidth
new ResizeObserver(() => width !== app.clientWidth && ((width = app.clientWidth), draw())).observe(app)
if (page === ofProject) await forge.files.watch({ folder: '.' }).catch(() => {}) // the project's folder is not there
