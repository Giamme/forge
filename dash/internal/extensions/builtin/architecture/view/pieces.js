// pieces.js: Architecture in the app's own pages: on a run what it does to the architecture, on a project its map and
// what is worth mending, and over a text box the parts of the project to attach. A press opens the map there, or puts
// the part on the message.
import '../~kit/controls.js'
import { forge } from '../~kit/forge-kit.js'
import { html, nothing, render, repeat } from '../~kit/html.js'
import { toBlob } from '../~kit/picture.js'
import { following } from '../~kit/run-files.js'
import { Aside } from '../aside.js'
import { Desk } from '../desk.js'
import { partWords } from '../map/words.js'
import { search } from '../map/find.js'
import { FOLDER } from '../map/book.js'
import { changesOf, headline, unmappedWords } from '../map/compare.js'
import { findingsOf } from '../map/health.js'
import { labelOf, many, titleOf } from '../map/names.js'
import { aroundOf, glanceOf, partsOf } from '../map/sketch.js'
import { dots, drawnAt } from './dots.js'
import { iconOfChange } from './icons.js'
import { still } from './picture.js'
import { learn, pictureOf, plainPictureOf } from './pictures.js'
import { soon } from './soon.js'

const HIGH = 320 // px a section may have
let most = 4 // sentences in a section, as many as it has room for
const THINGS = 8 // that a message takes, of which 4 may have a picture
const PICTURES = 4

const app = document.getElementById('app')
const hello = await forge.hello
drawnAt(hello.theme)
const slot = hello.piece?.slot
const picks = hello.piece?.kind === 'provider'
let context = hello.context ?? {}
let project = null
const aside = new Aside(() => forge.worker('./worker.js', { name: 'reader' }))
let desk = null // of the project
let shown = null // what the page shows, once it is read
let wrong = '' // why it could not be

const attempt = async (work) => {
  try {
    return await work()
  } catch (error) {
    if (error.kind !== 'cancelled') forge.ui.toast({ title: String(error.message).slice(0, 200), lamp: 'red' }).catch(() => {})
    return undefined
  }
}
const open = (panel, about) => attempt(() => forge.ui.open({ panel, context: about }))
const words = (atlas, say) => say.map((one) => (typeof one === 'string' ? one : one.part !== undefined ? html`<b>${titleOf(atlas, one.part)}</b>` : html`<code>${one.name ?? one.file}</code>`))

// ---- a picture as wide as the page

const wide = () => app.clientWidth || 260
const shot = ({ label, press, draw, sign, height }) => html`<button type="button" class="shot" aria-label=${label} style=${`height: ${height}px`} @click=${press}><canvas .how=${{ draw, sign, height }}></canvas></button>`
const coming = (height) => html`<div class="shot" aria-busy="true" style=${`height: ${height}px`}></div>`
let theme = 0

// paint draws the pictures once they stand in the page, and again only when they would be others.
function paint() {
  for (const canvas of app.querySelectorAll('canvas')) {
    const { draw: make, sign, height } = canvas.how
    const width = canvas.parentElement.clientWidth
    const now = `${sign} ${width} ${height} ${dots()} ${theme}`
    if (!width || canvas.is === now) continue
    canvas.is = now
    canvas.style.height = `${height}px`
    make(canvas, { size: { width, height }, scale: dots() })
  }
}

// ---- on a run: what it does

const follow = following(forge)
async function readRun() {
  const { run } = context
  await follow(run)
  const pair = run ? await desk.pairOf(context) : null
  if (!pair) return { kind: 'gone' }
  if (pair.from === pair.to) return { kind: 'same' }
  // Most of what is heard of a run at work is no commit.
  const sign = `${pair.from} ${pair.to} ${desk.book.text}`
  if (shown?.sign === sign) return shown
  const both = await desk.between({ ...pair, direct: true })
  const atlas = desk.atlas({ ...both, name: project.name })
  // It is kept too, for the marks in the lists.
  desk.told(pair).catch(() => {})
  return { kind: 'run', sign, atlas, changes: changesOf(atlas) }
}

function ofRun() {
  if (!shown) return html`${coming(120)}<p class="lead quiet">Looking at what it changes …</p>`
  if (shown.kind === 'gone') return html`<p class="quiet">Its branch and its commits are no longer in the repository.</p>`
  if (shown.kind === 'same') return html`<p class="quiet">Nothing is committed for this run yet.</p>`
  const { atlas, changes, sign } = shown
  const parts = partsOf(atlas, changes)
  const height = Math.round(Math.min(128, Math.max(64, wide() * (parts.length < 3 ? 0.24 : 0.44))))
  const show = (about = {}) => open('run', { run: context.run, ...about })
  const told = changes.filter((one) => one.kind !== 'small').slice(0, most)
  const more = changes.length - told.length
  return html`
    ${parts.length > 1 ? shot({ label: 'See on the map what it changes', press: () => show(), draw: (canvas, how) => still(canvas, atlas, { ...how, only: parts }), sign, height }) : nothing}
    <p class="lead">${headline(atlas, changes)}</p>
    ${told.length ? html`<ul class="rows">${told.map((one) => html`<li><button type="button" class="row" data-was=${one.tone || one.was} @click=${() => show({ change: one.id })}><fd-icon name=${iconOfChange(one)} size="14"></fd-icon><span>${words(atlas, one.say)}</span></button></li>`)}</ul>` : html`<p class="quiet">${[atlas.root.changed && `${many(atlas.root.changed, 'file')} changed, with the same parts and the same links between them.`, unmappedWords(atlas)].filter(Boolean).join(' ')}</p>`}
    ${more > 0 && told.length ? html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => show()}>${many(more, 'more change')}</button>` : nothing}`
}

// ---- on a project: its map

async function readProject() {
  // A project nobody has looked at yet is read when somebody asks for its map, not because its page is open.
  if (!(await desk.mapped())) return { kind: 'new' }
  const { commit, now } = await desk.resolve('now')
  const atlas = desk.atlas({ after: await desk.state(commit, { now }), name: project.name })
  return { kind: 'project', sign: `${atlas.after.sign ?? commit} ${desk.book.text}`, atlas, found: findingsOf(atlas).filter((one) => one.level !== 'low') }
}

const highOf = () => (wide() < 620 ? 180 : 240)

function ofProject() {
  if (!shown) return html`<div class="beside">${coming(highOf())}</div>`
  if (shown.kind === 'new') return html`<p class="quiet">See how this project is built: its parts, what uses what, and what each run changes of it.</p><p style="margin-top: 8px"><button type="button" class="fd-key" data-size="small" @click=${() => open('map', {})}><fd-icon name="waypoints" size="14"></fd-icon>Draw its map</button></p>`
  const { atlas, found, sign } = shown
  const { root } = atlas
  if (!root.parts.length) return html`<p class="quiet">There is no code to map yet.</p>`
  const { layers, rules } = atlas.book
  const height = highOf()
  const parts = glanceOf(atlas)
  const pictured = parts.length > 1 // one box alone shows nothing
  const own = root.parts.filter((id) => !atlas.get(id).outside)
  const inParts = own.some((id) => atlas.get(id).kind !== 'file') ? ` in ${many(own.length, 'part')}` : ''
  return html`<div class=${pictured ? 'beside' : nothing}>
    ${pictured ? shot({ label: `Open the map of ${project.name}`, press: () => open('map', {}), draw: (canvas, how) => still(canvas, atlas, { ...how, only: parts }), sign, height }) : nothing}
    <div>
      <p class="lead">${many(root.files, 'file')}${inParts}</p>
      <p class="quiet">${[layers.length && many(layers.length, 'layer'), rules.length && many(rules.length, 'rule'), found.length ? `${many(found.length, 'thing')} worth mending` : layers.length || rules.length ? 'nothing that needs mending' : 'Nothing that needs mending'].filter(Boolean).join(' · ')}</p>
      <ul class="rows">${found.slice(0, most).map((one) => html`<li><button type="button" class="row" data-was=${one.level === 'high' ? 'bad' : ''} @click=${() => open('map', { found: one.id })}><fd-icon name=${one.kind === 'cycle' ? 'refresh-cw' : one.kind === 'rule' ? 'shield-alert' : 'activity'} size="14"></fd-icon><span>${words(atlas, one.say)}</span></button></li>`)}</ul>
    </div>
  </div>`
}

// ---- for a message: the parts of the project. Opened as a panel of its own, a press opens the map.

async function readParts() {
  const { commit, now } = await desk.resolve('now')
  if (!commit) return { kind: 'none' }
  const atlas = desk.atlas({ after: await desk.state(commit, { now, work: (done, of) => progress(done / of) }), name: project.name })
  return atlas.root.parts.length ? { kind: 'parts', atlas } : { kind: 'none' }
}
let share = null
const progress = (now) => {
  share = now
  draw()
}

let find = ''
let busy = false
const opened = new Set()
const chosen = new Set() // when more than one is to go

function toAttach() {
  if (!shown) return html`<div class="find"><p class="quiet">Reading the project …</p><fd-progress .value=${share} label="Reading the project"></fd-progress></div>`
  if (shown.kind === 'none') return html`<fd-empty heading="No code to map yet" description="Its parts can go with a message once there is some."></fd-empty>`
  const { atlas } = shown
  const rows = []
  if (find.trim()) for (const { id, note } of search(atlas, find, { parts: 60, names: 0 }).parts) rows.push({ id, title: titleOf(atlas, id), note, deep: 0 })
  else {
    const add = (id, deep) => {
      rows.push({ id, title: labelOf(atlas, id), note: '', deep, inner: atlas.get(id).parts.length > 0 })
      if (opened.has(id)) atlas.get(id).parts.forEach((child) => add(child, deep + 1))
    }
    atlas.root.parts.forEach((id) => add(id, 0))
  }
  return html`<div class="find"><fd-search placeholder="Find a part" .value=${find} @input=${({ detail }) => ((find = detail.value), draw())} @change=${() => rows[0] && take(rows[0].id)}></fd-search></div>
    <div class="fd-scroll" @keydown=${down}>
      ${repeat(rows, (row) => row.id, (row) => toPick(atlas, row))}
      ${rows.length ? nothing : html`<fd-empty heading="Nothing is called that"></fd-empty>`}
    </div>
    ${chosen.size ? html`<footer><button type="button" class="fd-key" data-variant="ghost" @click=${() => (chosen.clear(), draw())}>Clear</button><button type="button" class="fd-key" data-variant="primary" ?disabled=${busy} @click=${() => attach([...chosen])}>Attach ${many(chosen.size, 'part')}</button></footer>` : nothing}`
}

function toPick(atlas, { id, title, note, deep, inner }) {
  const on = chosen.has(id)
  return html`<div class="pick" ?data-on=${on} style=${`--deep: ${deep}`}>
    ${inner ? html`<button type="button" class="twist" tabindex="-1" aria-hidden="true" @click=${() => (opened.delete(id) || opened.add(id), draw())}><fd-icon name=${opened.has(id) ? 'chevron-down' : 'chevron-right'} size="12"></fd-icon></button>` : nothing}
    <button type="button" class="take" data-id=${id} title=${id} aria-label=${picks ? `Attach ${title}` : `Open ${title} on the map`} aria-expanded=${inner ? opened.has(id) : nothing} @click=${(event) => (picks && (chosen.size || event.ctrlKey || event.metaKey || event.shiftKey) ? toggle(id) : take(id))}>
      <fd-icon name=${pictureOf(atlas, id)} size="14"></fd-icon><span>${title}</span><small>${note}</small>
    </button>
    ${picks ? html`<button type="button" class="check" role="checkbox" aria-checked=${on} aria-label=${`Attach ${title} with others`} @click=${() => toggle(id)}><fd-icon name="check" size="12"></fd-icon></button>` : nothing}
  </div>`
}
const take = (id) => (picks ? attach([id]) : open('map', { part: id }))
function toggle(id) {
  if (!chosen.delete(id) && chosen.size < THINGS) chosen.add(id)
  draw()
}

// down moves through the rows, and opens and closes a folder, as a tree does.
function down(event) {
  const keys = [...app.querySelectorAll('[data-id]')]
  const at = keys.indexOf(event.target)
  if (at < 0) return
  const { id } = event.target.dataset
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') keys[at + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
  else if (event.key === 'ArrowRight' && shown.atlas.get(id).parts.length && !find) opened.add(id)
  else if (event.key === 'ArrowLeft' && opened.has(id)) opened.delete(id)
  else return
  event.preventDefault()
  draw()
}

// attach puts parts on the message, each with what is known of it and a picture of what is around it.
function attach(ids) {
  if (busy) return undefined
  busy = true
  draw()
  return attempt(async () => {
    try {
      const { atlas } = shown
      const items = []
      for (const [i, id] of ids.entries()) {
        const near = aroundOf(atlas, id)
        items.push({
          id: id.slice(0, 120),
          title: titleOf(atlas, id).slice(0, 80),
          icon: plainPictureOf(atlas, id),
          text: partWords(atlas, id, { most: 8, lines: 2 }).slice(0, Math.floor(7600 / ids.length)),
          ...(i < PICTURES && near.length > 1 && { image: await toBlob(still(document.createElement('canvas'), atlas, { only: near, size: { width: 900, height: 520 }, least: { width: 360, height: 240 }, scale: 1.5, ground: 'desk' })) }),
        })
      }
      await forge.pieces.pick({ items })
    } finally {
      busy = false
      draw()
    }
  })
}

// ---- the page

const PAGES = { 'run.sections': [ofRun, readRun], 'project.sections': [ofProject, readProject] }
const [view, read] = PAGES[slot] ?? [toAttach, readParts]

function draw() {
  most = 4
  do render(wrong ? html`<p class="quiet">${wrong}</p>` : view(), app)
  while (slot in PAGES && app.offsetHeight > HIGH - 14 && --most)
  paint()
}

// look reads it anew; of two at once the later one shows.
let turn = 0
let looking = null
const look = () => (looking = lookNow())
async function lookNow() {
  const mine = ++turn
  try {
    const now = await forge.project.get()
    if (now?.root !== project?.root) [desk, shown] = [new Desk(forge.for(now), { aside }), null]
    project = now
    if (!project || project.missing) throw new Error(project ? 'The project’s folder is not there.' : 'No project is picked.')
    await desk.open()
    await learn(desk.book.data)
    const said = await read()
    if (mine !== turn) return
    ;[shown, wrong] = [said, '']
  } catch (error) {
    // Where the page is left while it reads there is nobody to tell.
    if (mine !== turn || error.kind === 'cancelled') return
    console.error(error)
    wrong = String(error.message)
  }
  draw()
}

document.body.classList.toggle('fd-app', !(slot in PAGES))
if (slot in PAGES) {
  forge.panel.actions({ actions: [{ id: 'open', title: 'Open the map', icon: 'waypoints' }] })
  forge.on('panel.action', () => (slot === 'run.sections' ? open('run', { run: context.run }) : open('map', {})))
}
forge.on('context.changed', (now) => {
  if (now.context.run !== context.run) shown = null
  context = now.context
  draw()
  return look()
})
forge.on('project.changed', look)
forge.on('files.changed', soon(look, 300))
// A run at work is heard of every other second, and a large project may take longer to read: what is being read is shown
// first.
let waits = false
const lookOnce = soon(async () => {
  if (waits) return
  waits = true
  await looking
  waits = false
  look()
}, 300)
forge.on('runs.changed', lookOnce)
forge.on('theme.changed', (now) => {
  drawnAt(now)
  theme++
  draw()
})
let width = 0
new ResizeObserver(() => {
  if (width === (width = app.clientWidth)) return
  theme++
  draw()
}).observe(app)
draw()
await look()
await forge.files.watch({ folder: FOLDER }).catch(() => {}) // the folder comes with the first word that is written
