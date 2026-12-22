// SVG Studio's page: the project's drawings on a wall, one of them open on a canvas, and the ways to make a new one. A
// drawing itself is doc/, its geometry geo/, a picture turned into one trace/; what shows and changes them here is
// view/; the AI's tools are in background.js.
import { forge } from './~kit/forge-kit.js'
import { nameOf } from './doc/library.js'
import { Details } from './view/details.js'
import { Engines } from './view/engines.js'
import { bring, copyFiles, copyText, drop, empty, isDrawing, isPicture, pasted, remove } from './view/files.js'
import { Gallery, WAYS } from './view/gallery.js'
import { drawingsMenu, folderMenu, pictureMenu, takesMenu, wallMenu } from './view/menu.js'
import { Shelves } from './view/shelves.js'
import { soon } from './view/soon.js'
import { Studio } from './view/studio.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
const kept = { ...(await forge.state.get()).state } // how the page was left

// ---- the parts of the page

const studio = new Studio(forge, { readOnly: hello.read_only, settings: hello.settings, draw })
studio.engines = new Engines(studio)
const sides = [...document.querySelectorAll('fd-pane-key')] // the left pane's and the right one's

const rename = () => {
  const input = $('right').querySelector('input.title')
  input?.focus()
  input?.select()
}
const ask = () => studio.attempt(() => forge.chat.open({ chat: 'illustrator' }))
const markAll = () => studio.mark(gallery.items.map((item) => item.id))
const takesOf = (item) => (studio.marked.has(item.id) ? studio.takes.list.filter((take) => studio.marked.has(take.id)) : [item.take])
const work = () => {}
const trace = () => {}
const pack = () => {}

const menuOf = (item) => {
  if (!item) return wallMenu(studio, { make, markAll })
  if (item.kind === 'take') return takesMenu(studio, takesOf(item), { work })
  if (item.kind === 'picture') return pictureMenu(studio, item.entry, { trace })
  return drawingsMenu(studio, studio.entries, { rename, ask })
}
const gallery = new Gallery(studio, $('gallery'), { make, trace, work, menu: (at, item) => forge.menu(at, menuOf(item)) })
const shelves = new Shelves(studio, $('left'), {
  files: (files, folder) => studio.attempt(() => bring(studio, files, folder)),
  engine: () => {},
  menu: (at, folder) => forge.menu(at, folderMenu(studio, folder)),
})
const details = new Details(studio, $('right'), { trace, work, pack, more: (at, entries) => forge.menu(at, drawingsMenu(studio, entries, { rename, ask })) })

function draw(part) {
  const { place, project } = studio
  $('app').dataset.place = project && !project.missing ? place : 'gallery'
  $('app').toggleAttribute('data-alone', !studio.loaded)
  if (part === 'wall') return gallery.lay()
  gallery.draw()
  if (place !== 'edit') shelves.draw()
  details.draw()
  tell()
}

// make begins a new drawing, one of the WAYS.
async function make(way) {
  if (way === 'empty') return studio.attempt(() => empty(studio))
  if (way === 'paste') return studio.attempt(async () => pasted(studio, await navigator.clipboard.readText()))
  return undefined
}

// ---- what the app shows of it: its tab, the keys in the page's header, what the chat is about

const said = {}
// once hands something to the app when it is not what the app has.
function once(what, value, send) {
  const now = JSON.stringify(value)
  if (said[what] === now) return
  said[what] = now
  send(value).catch(() => {}) // the panel is closing
}

function actions() {
  const { loaded, readOnly } = studio
  if (!loaded) return []
  const { undo, redo } = studio.canBack
  return [
    { id: 'undo', title: 'Undo', icon: 'undo', disabled: !undo || readOnly },
    { id: 'redo', title: 'Redo', icon: 'redo', disabled: !redo || readOnly },
    { id: 'new', title: 'New drawing', icon: 'plus', label: 'New drawing', primary: true, disabled: readOnly, menu: Object.entries(WAYS).map(([id, { title, icon }]) => ({ id, title, icon })) },
  ]
}

const tell = soon(() => {
  const { doc } = studio
  once('title', { title: doc ? nameOf(doc.path) : null }, forge.panel.set)
  once('actions', { actions: actions() }, forge.panel.actions)
  once('chat', { chat: 'illustrator', items: studio.entries.slice(0, 6).map((entry) => ({ id: entry.path.slice(-120), title: entry.name, icon: 'shapes', text: `Marked: ${entry.path}` })) }, forge.chat.context)
  keepSoon()
}, 200)

const did = (id, item) => {
  if (id === 'undo' || id === 'redo') return studio.attempt(() => studio.back(id === 'undo'))
  if (id === 'new') return make(item ?? 'words')
  return undefined
}
forge.on('panel.action', ({ id, item }) => did(id, item))
forge.on('command.run', ({ id }) => did(id))

// ---- keys, the clipboard and files from outside

const isTyping = (el) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
const chord = (event) => `${event.ctrlKey || event.metaKey ? 'Ctrl ' : ''}${event.altKey ? 'Alt ' : ''}${event.shiftKey ? 'Shift ' : ''}${event.key.length === 1 ? event.key.toUpperCase() : event.key}`
const takesMarked = () => studio.takes.list.filter((take) => studio.marked.has(take.id))

// away deletes what is marked: files, which can be taken back, or results.
const away = () => {
  if (studio.readOnly) return undefined
  if (studio.shelf.kind === 'takes') return takesMarked().length ? drop(studio, takesMarked()) : undefined
  return studio.entries.length ? remove(studio, studio.entries) : undefined
}
const KEYS = {
  'Ctrl Z': () => studio.back(),
  'Ctrl Shift Z': () => studio.back(false),
  'Ctrl Y': () => studio.back(false),
  'Ctrl A': markAll,
  'Ctrl D': () => studio.entries.length && copyFiles(studio, studio.entries),
  F2: () => studio.entries.length === 1 && rename(),
  Delete: away,
  Backspace: away,
  Escape: () => studio.mark([]),
  D: () => gallery.turn(),
  '/': () => $('gallery').querySelector('fd-search input')?.focus(),
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || !studio.loaded || isTyping(event.target) || document.querySelector('dialog[open]')) return
  const does = studio.place === 'gallery' && KEYS[chord(event)]
  if (!does) return
  event.preventDefault()
  studio.attempt(does)
})

const clipped = (work) => (event) => {
  if (!studio.loaded || studio.place !== 'gallery' || isTyping(event.target)) return
  event.preventDefault()
  studio.attempt(() => work(event.clipboardData))
}
document.addEventListener('copy', clipped(() => (studio.shelf.kind === 'takes' ? takesMarked().length && forge.ui.copy({ text: takesMarked().map((take) => take.text.trim()).join('\n') }) : studio.entries.length && copyText(studio, studio.entries))))
document.addEventListener('paste', clipped((data) => {
  if (studio.readOnly) return undefined
  const files = [...data.files]
  return files.length ? taken(files) : pasted(studio, data.getData('text/plain'))
}))

// taken is what becomes of files that a person let go of over the page or pasted: a drawing goes to the folder that
// shows, a picture is drawn again.
function taken(files) {
  const picture = files.find(isPicture)
  if (picture && !files.some(isDrawing)) return trace(picture)
  return bring(studio, files)
}
const carries = (event) => event.dataTransfer?.types.includes('Files')
// A file let go of where nothing takes it would be opened in the page's place.
document.addEventListener('dragover', (event) => {
  if (!carries(event) || event.defaultPrevented) return
  event.preventDefault()
  event.dataTransfer.dropEffect = studio.loaded && !studio.readOnly ? 'copy' : 'none'
})
document.addEventListener('drop', (event) => {
  if (!carries(event) || event.defaultPrevented) return
  event.preventDefault()
  if (studio.loaded && !studio.readOnly) studio.attempt(() => taken([...event.dataTransfer.files]))
})

// ---- what the page keeps: how it was left

const keepSoon = soon(() => {
  const { size, sort, ground } = studio
  once('state', { state: { ...kept, size, sort, ground } }, forge.state.set)
}, 500)
for (const id of ['left', 'right']) {
  const handle = document.querySelector(`fd-handle[for="${id}"]`)
  if (kept[id]) handle.setAttribute('size', kept[id])
  handle.addEventListener('change', ({ detail }) => {
    kept[id] = detail.value
    keepSoon()
  })
}
for (const key of sides) {
  key.toggleAttribute('closed', !!kept.away?.includes(key.getAttribute('for')))
  key.addEventListener('change', () => {
    kept.away = sides.filter((one) => one.hasAttribute('closed')).map((one) => one.getAttribute('for'))
    keepSoon()
  })
}
Object.assign(studio, { size: kept.size ?? studio.size, sort: kept.sort ?? studio.sort, ground: kept.ground ?? (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') })

// ---- which project

async function begin(project, context = null) {
  if (project?.id !== studio.project?.id || studio.project === undefined) {
    await studio.start(project ?? null)
    if (project && !project.missing) await forge.files.watch({ folder: '.' })
  }
  if (context?.file) await studio.open(context.file)
}
forge.on('project.changed', (project) => studio.attempt(() => begin(project)))
forge.on('opened', ({ context }) => studio.attempt(async () => begin(await forge.project.get(), context)))
forge.on('files.changed', () => studio.attempt(() => studio.reload()))
forge.on('store.changed', ({ key }) => {
  const list = studio.loaded && { takes: studio.takes, steps: studio.steps }[key]
  if (list) list.load().then(() => studio.draw(), () => {}) // the panel is closing
})
studio.draw()
await studio.attempt(async () => begin(await forge.project.get(), hello.context))
Object.assign(window, { studio, gallery }) // for the pass that drives the app in a browser
