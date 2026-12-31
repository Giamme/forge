// pieces.js: Design in the app's own pages, each time as pictures: the frames a run builds, on the run, beside what it built of
// them once there are pictures of that (built.js); a project's boards, on the project; and the frames to attach to a message, over its
// text box. A press opens Design there, or puts the frame on the message.
import '../~kit/controls.js'
import { forge } from '../~kit/forge-kit.js'
import { html, nothing, render, repeat } from '../~kit/html.js'
import { boardShot, frameShot, lightBlob, loaded } from '../ai/look.js'
import { Board, boardsOf, FOLDER, SYSTEM } from '../doc/board.js'
import { aboutBoard, aboutFrame, boardIn } from '../doc/goal.js'
import { shownIn } from '../doc/modes.js'
import { Built, isScreen } from './built.js'
import { FrameView } from './frame.js'
import './preview.js'
import { Shelf } from './shelf.js'

const MOST = 16 // pictures in a section
const ROOM = { height: 306, key: 33 } // px that a section has for them at most, and what the key for all of them takes
const CARD = { width: 112, height: 113, gap: 8 } // as pieces.css has them
const PAIR = 232 // px that a frame and its screen take
const CUT = 2000 // characters of a goal the app gives: a longer one may name more frames than it shows
const PICTURES = 4 // that a message takes, of 8 things at most
const THINGS = 8

const app = document.getElementById('app')
const hello = await forge.hello
const slot = hello.piece?.slot
let context = hello.context ?? {}
let list = null // the project's boards, once they were read
let wrong = null // why they could not be
const shelf = new Shelf((name) => Board[slot === 'project.sections' ? 'peek' : 'open'](forge, name), draw)

const built = new Built(forge, draw, attempt)

// show brings Design before the person. A board that has a tab of its own shows there.
const show = (about) => forge.ui.open({ panel: 'design', ...(about.board && { document: about.board, tab: false }), context: about })
async function attempt(work) {
  try {
    await work()
  } catch (error) {
    if (error.kind !== 'cancelled') forge.ui.toast({ title: error.message, lamp: 'red' }).catch(() => {})
  }
}

// ---- a picture of a frame

// One that is longer than its card goes on below it, and a shorter one stands in the middle (pieces.css).
const picture = (board, frame) => html`<design-view style="aspect-ratio: ${frame.width} / ${frame.height}; width: ${frame.height > frame.width ? 48 : 100}%" .what=${{ board, file: frame.file, width: frame.width, height: frame.height, ...shownIn(frame) }}></design-view>`

const card = ({ face, title, note = '', label, press, on = false, more = nothing }) => html`<div class="fd-card" ?data-on=${on}>
  <button type="button" class="face" aria-label=${label} @click=${press}>${face ?? html`<fd-icon name="frame" size="20"></fd-icon>`}</button>
  ${more}
  <span class="fd-caption"><b>${title}</b>${note ? html`<small>${note}</small>` : nothing}</span>
</div>`

// coming holds the room of pictures that are being read.
const coming = (n) => html`<div class="shots" aria-busy="true">${Array.from({ length: Math.min(n, MOST) }, () => html`<div class="fd-card blank"></div>`)}</div>`

// fitting is how many of n pictures a section shows: whole rows of them, and below them the key for all where there are
// more. One that is higher would scroll inside a panel that scrolls itself.
function fitting(n, width = CARD.width) {
  const columns = Math.max(1, Math.floor((app.clientWidth + CARD.gap) / (width + CARD.gap)))
  const rows = (height) => Math.max(1, Math.min(Math.floor((height + CARD.gap) / (CARD.height + CARD.gap)), Math.floor(MOST / columns)))
  return n <= columns * rows(ROOM.height) ? n : columns * rows(ROOM.height - ROOM.key)
}

// ---- on a run: the frames its goal names, or the board's when it names no other

// framesOf are the frames that the run which the page is about builds, with their board: null for a run that names none.
function framesOf() {
  const asked = boardIn(context.goal)
  const one = asked && list.find(({ name }) => name === asked.board)
  if (!one) return null
  const board = shelf.get(one)
  const named = board && context.goal.length < CUT ? board.frames.filter((frame) => asked.files.includes(frame.file)) : []
  return { one, board, frames: named.length ? named : (board?.frames ?? []) }
}

function ofRun() {
  const asked = framesOf()
  if (!asked) return nothing
  const { one, board, frames } = asked
  if (!board) return coming(fitting(one.frames))
  const all = (n) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => show({ board: board.name })}>All ${n} frames</button>`
  if (built.isAny) {
    const screens = frames.filter(isScreen)
    const larger = (frame) => html`<button type="button" class="fd-key" data-variant="ghost" data-size="icon" aria-label="See it larger" data-tip="See it larger" @click=${() => show({ board: board.name, frame: frame.id, run: context.run })}><fd-icon name="maximize-2" size="14"></fd-icon></button>${toDesign(board, frame)}`
    const most = fitting(screens.length, PAIR)
    return built.held(board, screens, larger) ?? html`${built.grid(board, screens.slice(0, most))}${screens.length > most ? all(screens.length) : nothing}`
  }
  const most = fitting(frames.length)
  return html`<div class="shots">${repeat(frames.slice(0, most), (frame) => frame.id, (frame) => card({ face: picture(board, frame), title: frame.title || frame.id, label: `Open ${frame.title || frame.id} in Design`, press: () => show({ board: board.name, frame: frame.id }) }))}</div>
    ${frames.length > most ? all(frames.length) : nothing}`
}
const toDesign = (board, frame) => html`<button type="button" class="fd-key" data-variant="ghost" data-size="icon" aria-label="Open it in Design" data-tip="Open it in Design" @click=${() => show({ board: board.name, frame: frame.id })}><fd-icon name="pen-tool" size="14"></fd-icon></button>`

// ---- on a project: its boards

function ofProject() {
  const most = fitting(list.length)
  return html`<div class="shots">${repeat(list.slice(0, most), (one) => one.name, (one) => {
      const board = shelf.get(one)
      const { start } = board ?? {}
      return card({ face: start && picture(board, start), title: one.title, note: `${one.frames}`, label: `Open ${one.title} in Design, ${one.frames === 1 ? 'one frame' : `${one.frames} frames`}`, press: () => show({ board: one.name }) })
    })}</div>
    ${list.length > most ? html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => show({ home: true })}>All ${list.length} boards</button>` : nothing}`
}

// ---- for a message: every frame of every board. Opened as a panel of its own, a press opens Design.

const picks = hello.piece?.kind === 'provider'
const idOf = (board, frame) => `${board.name}/${frame.id}`
const chosen = new Map() // id -> {board, frame}, when more than one is to go
let find = ''
let busy = false

const fits = (text) => text.toLowerCase().includes(find.toLowerCase())

function toAttach() {
  if (!list.length) return html`<fd-empty heading="No design boards yet" description="A board holds a project's screens side by side. Its frames can go with a message."></fd-empty>`
  const shown = list
    .filter((one) => !one.broken)
    .map((one) => {
      const board = shelf.get(one)
      const frames = !board || fits(one.title) ? (board?.frames ?? null) : board.frames.filter((frame) => fits(frame.title || frame.id))
      return { one, board, frames }
    })
    .filter(({ frames }) => !find || frames?.length)
  return html`<div class="find"><fd-search placeholder="Find a frame" @input=${({ detail }) => ((find = detail.value), draw())}></fd-search></div>
    <div class="fd-scroll">
      ${repeat(shown, ({ one }) => one.name, ({ one, board, frames }) => html`<section aria-label=${one.title}>
        <header><h2>${one.title}</h2>${picks && board?.frames.length ? html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" ?disabled=${busy} @click=${() => attach([{ board }])}>Attach the board</button>` : nothing}</header>
        ${frames ? html`<div class="shots">${repeat(frames, (frame) => frame.id, (frame) => toPick(board, frame))}</div>` : coming(one.frames)}
      </section>`)}
      ${shown.length ? nothing : html`<fd-empty heading="No frame is called that"></fd-empty>`}
    </div>
    ${chosen.size ? html`<footer><button type="button" class="fd-key" data-variant="ghost" @click=${() => (chosen.clear(), draw())}>Clear</button><button type="button" class="fd-key" data-variant="primary" ?disabled=${busy} @click=${() => attach([...chosen.values()])}>Attach ${chosen.size === 1 ? 'one frame' : `${chosen.size} frames`}</button></footer>` : nothing}`
}

function toPick(board, frame) {
  const title = frame.title || frame.id
  const id = idOf(board, frame)
  const on = chosen.has(id)
  const toggle = () => {
    if (!chosen.delete(id) && chosen.size < THINGS) chosen.set(id, { board, frame })
    draw()
  }
  return card({
    face: picture(board, frame),
    title,
    on,
    label: picks ? `Attach ${title}` : `Open ${title} in Design`,
    press: (event) => {
      if (!picks) return show({ board: board.name, frame: frame.id })
      return chosen.size || event.ctrlKey || event.metaKey || event.shiftKey ? toggle() : attach([{ board, frame }])
    },
    more: picks ? html`<button type="button" class="check" role="checkbox" aria-checked=${on} aria-label=${`Attach ${title} with others`} @click=${toggle}><fd-icon name="check" size="12"></fd-icon></button>` : nothing,
  })
}

// Bench is where frames are drawn at their own size, out of sight, for a picture of them.
class Bench {
  constructor() {
    this.el = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'bench' }))
    this.views = []
  }

  async draw(board, frame) {
    const view = new FrameView(this.el.appendChild(document.createElement('div')))
    this.views.push(view)
    view.draw(board, frame.file, { width: frame.width, height: frame.height })
    await loaded(view)
    return view
  }

  clear() {
    for (const view of this.views) view.stop()
    this.el.remove()
  }
}

// attach puts frames, or a whole board, on the message: each with its picture, and where its files are.
function attach(ones) {
  if (busy) return undefined
  busy = true
  draw()
  return attempt(async () => {
    const bench = new Bench()
    try {
      const items = []
      for (const [i, { board, frame }] of ones.entries()) {
        const shot = i < PICTURES && (frame ? await frameShot(await bench.draw(board, frame)) : await boardShot(board.frames, (one) => bench.draw(board, one)))
        items.push({
          id: frame ? idOf(board, frame) : board.name,
          title: frame ? frame.title || frame.id : board.title,
          icon: frame ? 'frame' : 'pen-tool',
          text: frame ? aboutFrame(board, frame) : aboutBoard(board),
          ...(shot && { image: await lightBlob(shot) }),
        })
      }
      await forge.pieces.pick({ items })
    } finally {
      bench.clear()
      busy = false
      draw()
    }
  })
}

// ---- the page

const PAGES = { 'run.sections': ofRun, 'project.sections': ofProject }

function draw() {
  if (wrong) return render(html`<p class="fd-caption">${wrong}</p>`, app)
  return render(list ? (PAGES[slot] ?? toAttach)() : nothing, app)
}

async function read() {
  try {
    list = (await boardsOf(forge)).filter((one) => !one.system)
    wrong = null
    if (slot === 'run.sections') built.about(context.run ?? null, boardIn(context.goal)?.board ?? null)
  } catch (error) {
    wrong = error.message
  }
  draw()
}

document.body.classList.toggle('fd-app', !(slot in PAGES))
if (slot === 'project.sections' && !hello.read_only) {
  forge.panel.actions({ actions: [{ id: 'new', title: 'New board', icon: 'plus' }] })
  forge.on('panel.action', () => show({ home: true, fresh: true }))
}
forge.on('context.changed', (now) => {
  context = now.context ?? {}
  return read()
})
let again = 0
forge.on('runs.changed', ({ run }) => {
  if (!run || run !== built.run) return
  clearTimeout(again)
  again = setTimeout(() => built.read(), 500)
})
forge.on('project.changed', read)
let reading = 0
forge.on('files.changed', () => {
  clearTimeout(reading)
  reading = setTimeout(read, 300)
})
await read()
let width = app.clientWidth
new ResizeObserver(() => width !== app.clientWidth && ((width = app.clientWidth), draw())).observe(app)
await Promise.all([FOLDER, SYSTEM].map((folder) => forge.files.watch({ folder }).catch(() => {}))) // the project's folder is not there
