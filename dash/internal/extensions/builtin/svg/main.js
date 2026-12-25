// SVG Studio's page: the project's drawings on a wall, one of them open on a canvas, and the ways to make a new one. A
// drawing itself is doc/, its geometry geo/, a picture turned into one trace/; what shows and changes them here is
// view/; the AI's tools are in background.js.
import { chord, isTyping, keysBack, steady, undoes } from './~kit/controls.js'
import { forge } from './~kit/forge-kit.js'
import { html, live, render } from './~kit/html.js'
import { shows } from './~kit/show.js'
import { cameLast } from './~kit/tabs.js'
import { nameOf } from './doc/library.js'
import { selectorOf } from './doc/names.js'
import { Bar, owed } from './view/bar.js'
import { Canvas } from './view/canvas.js'
import { Code } from './view/code.js'
import { COMMANDS, command, copy, paste, press, removePicked } from './view/commands.js'
import { Details } from './view/details.js'
import { Engines } from './view/engines.js'
import { bring, isDrawing, isPicture, pasted, Several, textOf } from './view/bring.js'
import { copyFiles, copyText, drop, openTake, remove } from './view/files.js'
import { askFresh } from './view/fresh.js'
import { Gallery, WAYS } from './view/gallery.js'
import { openHelp } from './view/help.js'
import { Inspector } from './view/inspector.js'
import { Layers } from './view/layers.js'
import './view/letters.js'
import { Make } from './view/make.js'
import { canvasMenu, drawingsMenu, exportMenu, findDesign, folderMenu, pictureMenu, takesMenu, wallMenu } from './view/menu.js'
import { Model } from './view/model.js'
import { Shelves } from './view/shelves.js'
import { soon } from './view/soon.js'
import { Studio } from './view/studio.js'
import { openAlone, tabOf } from './view/tab.js'
import { Theirs } from './view/theirs.js'
import { goBack, remembered } from './view/left.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
// How the page was left; and one that another page of the studio opens, as that one is.
const kept = { ...hello.context?.look, ...(await forge.state.get()).state }

// ---- the parts of the page

const studio = new Studio(forge, { readOnly: hello.read_only, draw })
if (hello.document) studio.tab = tabOf(studio, hello.document)
studio.model = new Model(studio)
studio.several = new Several(studio)
studio.engines = new Engines(studio, $('engines'), {
  trace: () => studio.attempt(() => making.open('picture')),
  words: () => studio.attempt(() => making.open('words')),
})
const theirs = new Theirs(studio) // what an AI does while the page is open
studio.theirs = theirs
const sides = [...document.querySelectorAll('fd-pane-key')] // the left pane's and the right one's

// rename puts the keys on the name of what is picked, or of the drawing. A pane that is away comes for it.
const retitle = () => {
  pane('right', true)
  studio.now()
  const input = $('right').querySelector('input.title')
  input?.focus()
  input?.select()
}
const rename = () => {
  if (studio.nodes.length !== 1 || studio.pane !== 'layers') return retitle()
  pane('left', true)
  return layers.edit(studio.picked[0])
}
const ask = () => studio.attempt(() => forge.chat.open({ chat: 'illustrator' }))
const markAll = () => gallery.wall.all()
const takesOf = (item) => (studio.marked.has(item.id) ? studio.takes.list.filter((take) => studio.marked.has(take.id)) : [item.take])
// work goes on with a result: among those that the AI drew, or with the picture that it was drawn from. Where that is gone
// the result itself is opened.
const work = (take) =>
  studio.attempt(() => {
    if (take.engine === 'ai') return making.open('words', take)
    const picture = studio.pictureOf(take)
    return picture ? making.open('picture', picture, take) : openTake(studio, take)
  })
// again has a result drawn anew; it comes in among those made from words.
const again = async (take, words) => {
  const { words: way } = making.ways
  way.must()
  if (studio.place !== 'make' || making.now !== way) await making.open('words')
  return way.again(take, words)
}
const trace = (picture) => studio.attempt(() => making.open('picture', picture))

const menuOf = (item) => {
  if (!item) return wallMenu(studio, { make, markAll })
  if (item.kind === 'take') return takesMenu(studio, takesOf(item), { work })
  if (item.kind === 'picture') return pictureMenu(studio, item.entry, { trace })
  return drawingsMenu(studio, studio.entries, { rename, ask })
}
const gallery = new Gallery(studio, $('gallery'), {
  make,
  trace,
  work,
  tab: (path) => studio.attempt(() => openAlone(studio, path)),
  taken: (files) => taken(files),
  menu: (at, item) => forge.menu(at, menuOf(item)),
})
const shelves = new Shelves(studio, $('shelves'), {
  files: (files, folder) => studio.attempt(() => bring(studio, files, folder)),
  engine: (id) => studio.engines.open(id),
  pack: () => make('pack'),
  menu: (at, folder) => forge.menu(at, folderMenu(studio, folder)),
})
const details = new Details(studio, $('right'), { trace, work, again, taken: (files) => taken(files), more: (at, entries) => forge.menu(at, drawingsMenu(studio, entries, { rename, ask })) })

// pane shows a side pane, or puts one away again that lies over the middle.
const pane = (side, show) => {
  const key = sides.find((one) => one.getAttribute('for') === side)
  if (show || key.over) key.open = show
}
const making = new Make(studio, { left: $('ways'), middle: $('make'), right: $('right') }, {
  pane,
  look: (item) => gallery.look(item),
  menu: (at, item) => forge.menu(at, menuOf(item)),
  open: (take) => studio.attempt(() => openTake(studio, take)),
  take: (take) => details.take(take),
  takes: (list) => details.someTakes(list),
  away: () => studio.attempt(away),
  tellChat: () => tellChat(),
})

// ---- the open drawing

const canvas = new Canvas(studio, $('canvas'))
studio.canvas = canvas
canvas.onmenu = (at) => forge.menu(at, canvasMenu(studio, { ask, rename, at }))
const layers = new Layers(studio, $('layers'))
const code = new Code(studio, $('code'))
const bar = new Bar(studio, $('float'), $('strip'))
const inspector = new Inspector(studio, $('right'), {
  rename: (name) => studio.renameFile(name),
  more: (at) => forge.menu(at, drawingsMenu(studio, [studio.library.entry(studio.doc.path)].filter(Boolean), { rename: retitle, ask, open: true })),
})
// A text whose parts are dressed each in their own way is written over in the pane.
studio.onpart = (at) => {
  pane('right', true)
  studio.now()
  const input = $('right').querySelector(`[data-part="${at}"]`)
  input?.focus()
  input?.select()
}
const PANES = [{ value: 'layers', title: 'Layers' }, { value: 'code', title: 'Code' }]
const widths = () => (studio.place === 'make' ? 'make' : studio.place === 'edit' && studio.pane === 'code' ? 'code' : 'left') // which width the left pane has

function turn(pane) {
  studio.pane = pane
  studio.now('all')
}
studio.openCode = (node) => {
  turn('code')
  if (node) code.write(node)
}
studio.openKeys = openHelp

function sheet() {
  $('sheet').dataset.pane = studio.pane
  render(
    html`<div class="fd-pane-head">
      <button type="button" class="fd-tool" aria-label="All drawings" data-tip="All drawings" data-keys="Ctrl Backspace" @click=${() => studio.go('gallery')}><fd-icon name="arrow-left" size="16"></fd-icon></button>
      <fd-segmented label="What to see of the drawing" .options=${PANES} .value=${live(studio.pane)} @change=${({ detail }) => turn(detail.value)}></fd-segmented>
    </div>`,
    $('tabs'),
  )
  if (studio.pane === 'code') code.draw()
  else layers.draw()
}

function draw(part) {
  const { place, project } = studio
  const at = project && !project.missing ? place : 'gallery'
  $('app').dataset.place = at
  $('app').toggleAttribute('data-alone', !studio.loaded || (!!studio.tab && at !== 'edit'))
  $('app').toggleAttribute('data-bare', at === 'engines' || (at === 'make' && !making.now.right()))
  if (part === 'canvas' && at === 'edit') {
    canvas.draw()
    bar.draw()
    if (studio.gesture) inspector.draw()
    return keepSoon()
  }
  widen()
  canvas.draw()
  bar.draw()
  if (at === 'edit') {
    sheet()
    inspector.draw()
  } else if (at === 'make') making.draw()
  else {
    if (at === 'engines') studio.engines.draw()
    else {
      gallery.draw()
      details.draw()
      render(studio.unwritten ? owed(studio.unwritten) : theirs.line(), $('told'))
    }
    shelves.draw()
  }
  return tell()
}

// make begins a new drawing, one of the WAYS, or an app's icons: pack. with is what somebody said already: the words, the
// drawing, or what they pasted. The page of one drawing has nowhere to make others: that is at work on the studio's own.
async function make(way, with_) {
  if (way === 'empty') return studio.attempt(() => askFresh(studio))
  if (way === 'paste') {
    if (with_ !== undefined) return studio.attempt(() => pasted(studio, with_))
    return forge.menu({ x: innerWidth / 2, y: innerHeight / 2 }, [{ paste: true, run: (text) => make('paste', text) }])
  }
  if (studio.tab) return studio.attempt(() => studio.tab.home({ make: way, with: with_?.path ? { path: with_.path, anew: with_.anew } : with_ }))
  return studio.attempt(() => making.open(way, with_))
}
studio.make = make

// ---- what the app shows of it: its tab, the keys in the page's header, what the chat is about

const said = {}
// once hands something to the app when it is not what the app has.
function once(what, value, send) {
  const now = JSON.stringify(value)
  if (said[what] === now) return undefined
  said[what] = now
  return send(value).catch(() => {}) // the panel is closing
}

const exportsOf = () => exportMenu(studio, studio.doc.drawing, studio.doc.path)

function actions() {
  const { loaded, doc } = studio
  if (!loaded) return []
  const { undo, redo } = studio.canBack
  return [
    ...(studio.place === 'gallery' && !studio.tab ? [] : [{ id: 'gallery', title: 'All drawings', icon: 'layout-grid' }]),
    { id: 'undo', title: 'Undo', icon: 'undo', disabled: !undo || studio.locked },
    { id: 'redo', title: 'Redo', icon: 'redo', disabled: !redo || studio.locked },
    ...(doc ? [{ id: 'copy-as', title: 'Copy the drawing as', icon: 'copy', label: 'Copy as', disabled: !!doc.drawing.problem, menu: exportsOf().map((one, i) => (one ? { id: `${i}`, title: one.title, icon: one.icon } : { separator: true })) }] : []),
    { id: 'new', title: 'New drawing', icon: 'plus', label: 'New drawing', primary: !doc, disabled: studio.locked, menu: Object.entries(WAYS).map(([id, { title, icon, paste }]) => ({ id, ...(paste ? { paste } : { title, icon }) })) },
  ]
}

// about is what goes to the Illustrator with the person's next message: a picture that they want drawn, or what they have
// before them.
function about() {
  const { doc, entries } = studio
  const { along } = making.ways.words
  if (along) return [along]
  if (studio.place === 'make' && making.now.toChat) return making.now.toChat
  if (studio.loaded && !doc && ofTakes()) return takesMarked().slice(0, 6).map((take) => ({ id: take.id, title: take.title, icon: 'sparkles', text: `Marked among the results: “${take.title}”, id ${take.id}` }))
  if (!doc) return entries.slice(0, 6).map((entry) => ({ id: entry.path.slice(-120), title: entry.name, icon: 'shapes', text: `Marked in the gallery: ${entry.path}` }))
  return [
    { id: 'drawing', title: nameOf(doc.path), icon: 'shapes', text: `The drawing ${doc.path} is open in SVG Studio.` },
    ...studio.nodes.slice(0, 5).map((node) => ({ id: node.key, title: studio.called([node.key]), icon: 'square-mouse-pointer', text: `Picked in it: ${selectorOf(doc.drawing, node)}\n${doc.drawing.source(node).slice(0, 900)}` })),
  ]
}

const tellChat = () => once('chat', { chat: 'illustrator', items: about() }, async (of) => answers((await forge.chat.context(of)).running))
const tell = soon(() => {
  const { doc, tab } = studio
  const title = doc ? nameOf(doc.path) : ((studio.place === 'make' && making.now.tab) || null)
  once('title', { title, home: !!title, dirty: !!studio.unwritten, ...(tab && { document: tab.name }) }, forge.panel.set)
  once('actions', { actions: actions() }, forge.panel.actions)
  const fresh = () => [...Object.entries(WAYS).map(([id, { title }]) => ({ id: `new-${id}`, title: `New drawing: ${title.toLowerCase()}` })), { id: 'new-pack', title: 'Make an app’s icons' }]
  const can = doc ? COMMANDS.filter((one) => one.icon && one.when(studio)).slice(0, 64) : studio.loaded && !studio.readOnly ? fresh() : []
  once('commands', { commands: can.map(({ id, title }) => ({ id, title })) }, forge.commands.set)
  tellChat()
  keep()
}, 200)

// answers is told whether the agent of the chat is at work.
function answers(running) {
  if (studio.running === running) return
  studio.running = running
  making.ways.words.tell(running)
  studio.draw()
}

const did = (id, item, text) => {
  studio.editing?.end(true)
  if (id === 'undo' || id === 'redo') return studio.attempt(() => studio.back(id === 'undo'))
  if (id === 'gallery' || id === 'home') return studio.go('gallery')
  if (id === 'new') return make(item ?? 'words', text)
  if (id.startsWith('new-')) return make(id.slice(4))
  if (id === 'copy-as') return studio.doc && exportsOf()[Number(item ?? 0)]?.run()
  const found = studio.doc && command(id)
  return found?.when(studio) && studio.attempt(() => found.run(studio))
}
forge.on('panel.action', ({ id, item, text }) => did(id, item, text))
forge.on('command.run', ({ id }) => did(id))

// ---- keys, the clipboard and files from outside

const takesMarked = () => studio.takes.list.filter((take) => studio.marked.has(take.id))
// ofTakes says whether what can be marked are results.
const ofTakes = () => (studio.place === 'make' ? making.way === 'words' : studio.shelf.kind === 'takes')

// away deletes what is marked: files, which can be taken back, or results.
const away = () => {
  if (studio.readOnly) return undefined
  if (ofTakes()) return takesMarked().length ? drop(studio, takesMarked()) : undefined
  return studio.entries.length ? remove(studio, studio.entries) : undefined
}
const KEYS = {
  'Ctrl Z': () => studio.back(),
  'Ctrl Shift Z': () => studio.back(false),
  'Ctrl Y': () => studio.back(false),
}
const IN_GALLERY = {
  'Ctrl A': markAll,
  'Ctrl D': () => studio.entries.length && copyFiles(studio, studio.entries),
  F2: () => studio.entries.length === 1 && rename(),
  Delete: away,
  Backspace: away,
  Escape: () => studio.mark([]),
  D: () => studio.turn(),
  '/': () => $('gallery').querySelector('fd-search input')?.focus(),
}
const IN_MAKING = {
  'Ctrl Backspace': () => studio.go('gallery'),
  D: () => (making.now.compared ?? studio).turn(),
  'Shift C': () => studio.check(),
}
// What a control that has the focus does by itself.
const THEIRS = /^(Shift )?(Tab|Enter|Escape| |Home|End|Arrow\w+)$/
// uses says that a key is for what the event is at: a button's, or a field's.
const uses = ({ target }, keys) => (target.closest('a, button, summary') ? /^(Enter| )$/ : target.closest('input, select, [role="slider"]') ? /^(Shift )?(Home|End|Arrow\w+)$/ : /^$/).test(keys)
const busy = () => !studio.loaded || !!studio.editing || !!document.querySelector('dialog[open]')

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || busy() || (isTyping(event.target) && !undoes(event))) return undefined
  const keys = chord(event)
  const run = (work) => (event.preventDefault(), studio.attempt(work))
  // A step back that is held goes on until it is let go, and no further.
  if (KEYS[keys] && !(studio.place === 'edit' && canvas.pen.works)) return run(() => steady(event, KEYS[keys]))
  if (studio.place === 'gallery') return IN_GALLERY[keys] && !studio.tab ? run(IN_GALLERY[keys]) : undefined
  if (studio.place === 'make') {
    if (IN_MAKING[keys]) return run(IN_MAKING[keys])
    if (uses(event, keys)) return undefined
    return making.now.press(keys) && event.preventDefault()
  }
  if (studio.place !== 'edit') return undefined
  const here = event.target === canvas.el || event.target === document.body
  if (!here && event.key === 'Escape') return canvas.el.focus({ preventScroll: true })
  if (!here && THEIRS.test(keys)) return undefined
  if (keys === 'F2' && !studio.readOnly) return run(rename)
  if (press(studio, event)) event.preventDefault()
  return undefined
})
keysBack(canvas.el, [$('left'), $('right'), $('float')], { when: () => studio.place === 'edit' })
// With Alt held it shows how far what is picked is from the rest.
const measures = (event) => {
  const on = event.type === 'keydown' && event.key === 'Alt' ? true : event.type === 'keyup' && event.key === 'Alt' ? false : event.type === 'blur' ? false : canvas.alt
  if (on === canvas.alt || studio.place !== 'edit') return
  canvas.alt = on
  if (event.key === 'Alt') event.preventDefault() // it would open the browser's menu
  studio.draw('canvas')
}
for (const type of ['keydown', 'keyup', 'blur']) window.addEventListener(type, measures)

const clipped = (inGallery, inDrawing) => (event) => {
  if (busy() || isTyping(event.target) || (studio.place === 'make' && event.type !== 'paste' && !ofTakes())) return
  event.preventDefault()
  studio.attempt(() => (studio.place === 'edit' ? inDrawing : inGallery)(event.clipboardData))
}
document.addEventListener('copy', clipped(
  () => (ofTakes() ? takesMarked().length && forge.ui.copy({ text: takesMarked().map((take) => take.text.trim()).join('\n') }) : studio.entries.length && copyText(studio, studio.entries)),
  () => copy(studio),
))
document.addEventListener('cut', clipped(() => {}, async () => {
  if (studio.readOnly || !studio.nodes.length) return
  await copy(studio)
  removePicked(studio)
}))
document.addEventListener('paste', clipped(
  (data) => {
    if (studio.readOnly) return undefined
    const files = [...data.files]
    return files.length ? taken(files) : pasted(studio, data.getData('text/plain'))
  },
  (data) => (studio.readOnly ? undefined : data.files.length ? taken([...data.files]) : paste(studio, data.getData('text/plain'))),
))

// taken is what becomes of files that a person let go of over the page, pasted or picked: drawings go to the folder that
// shows, a picture is drawn again, and several of them are at once.
async function taken(files) {
  const mine = files.filter(isDrawing)
  const pictures = files.filter(isPicture)
  if (!mine.length && pictures.length) return pictures.length > 1 || studio.tab ? studio.several.draw(pictures) : trace(pictures[0])
  if (!studio.doc || !mine.length) return bring(studio, files)
  // Over an open drawing they go into that.
  for (const one of mine) await paste(studio, await textOf(one))
  return undefined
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
  if (!studio.loaded || studio.readOnly) return
  const files = [...event.dataTransfer.files]
  // What a page in a frame gets of a folder is its name.
  const folder = [...event.dataTransfer.items].some((item) => item.webkitGetAsEntry?.()?.isDirectory)
  if (folder && !files.some((file) => isDrawing(file) || isPicture(file))) return void studio.fail(new Error('A folder cannot be let go of here: bring it in with “A folder”, in the pane on the right'))
  studio.attempt(() => taken(files))
})

// ---- what the page keeps: how it was left

const KEPT = ['size', 'iconSize', 'many', 'by', 'sort', 'pane', 'grid', 'keylines', 'snaps', 'checker', 'follows']
const themes = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') // the ground that goes with the app
let beginning = 0 // how many times begin is under way: until it is done, nobody is anywhere yet
studio.setUp = () => ({ ...kept, ...Object.fromEntries(KEPT.map((name) => [name, studio[name]])), ground: studio.ground === themes() ? null : studio.ground, at: undefined })
const keep = () => {
  if (studio.loaded && !beginning) kept.at = remembered(kept.at, studio)
  once('state', { state: { ...studio.setUp(), at: kept.at } }, forge.state.set)
}
const keepSoon = soon(keep, 500)
// Who presses something of the app next leaves the page with the pointer, and the page may go with that press.
document.documentElement.addEventListener('pointerleave', keep)
const handles = { left: document.querySelector('fd-handle[for="left"]'), right: document.querySelector('fd-handle[for="right"]') }
const WIDTHS = { left: 228, make: 268, code: 400 } // of the left pane at first
// widen gives the left pane the width it was given for what it shows: code needs more of it than names.
let shown = null
function widen() {
  if (shown === widths()) return
  shown = widths()
  handles.left.setAttribute('size', WIDTHS[shown])
  handles.left.value = kept[shown]
}
handles.right.value = kept.right
for (const [id, handle] of Object.entries(handles)) {
  handle.addEventListener('change', ({ detail }) => {
    kept[id === 'left' ? widths() : id] = detail.value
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
studio.ground = kept.ground ?? themes()
let theme = themes()
forge.on('theme.changed', () => {
  // Unless a person put the drawings on the other one.
  if (studio.ground === theme) studio.ground = themes()
  theme = themes()
  studio.draw()
})
for (const name of KEPT) if (kept[name] !== undefined) studio[name] = kept[name]

// ---- which project

// fromTab brings into view what the page of one drawing leaves to this one: files or results that it has just made, or all.
async function fromTab({ files, takes }) {
  studio.go('gallery')
  if (!studio.loaded || !(files || takes)) return
  await Promise.all([studio.reload(), studio.takes.load()])
  if (takes) studio.showTakes(takes)
  else studio.show(files.filter((path) => studio.library.entry(path)))
}

async function begin(project, context = null) {
  beginning++
  try {
    // Another project, or this one once its folder is there, if it was not when the page began.
    const fresh = project?.id !== studio.project?.id || studio.project === undefined || (studio.project?.missing && !project.missing)
    if (fresh) {
      await studio.start(project ?? null)
      if (project && !project.missing) await forge.files.watch({ folder: '.' })
    }
    if (studio.tab) {
      if (fresh && studio.loaded) await goBack(studio, kept.at?.[project.id])
    } else if (context?.run && studio.loaded) await making.open('run', context)
    else if (context?.file) await studio.open(context.file)
    else if (context?.make && studio.loaded) await make(context.make, context.with)
    else if (context?.home || context?.files || context?.takes) await fromTab(context)
    else if (context?.folder !== undefined && studio.loaded) studio.lookIn(context.folder)
    else if (fresh && studio.loaded) await goBack(studio, kept.at?.[project.id])
  } finally {
    beginning--
  }
  // Kept at once, on a canvas that is drawn: who goes on with a key leaves the page before it would be kept.
  studio.now()
  keep()
}
forge.on('project.changed', (project) => studio.attempt(() => begin(project)))
forge.on('opened', ({ context }) => studio.attempt(async () => begin(await forge.project.get(), context)))
// A page for one drawing that waits behind another tab looks at the files again once it is in front.
let { visible = true } = hello
const waits = () => !!studio.tab && !visible
forge.on('files.changed', () => waits() || studio.attempt(() => studio.reload()))
forge.on('visible.changed', (now) => {
  ;({ visible } = now)
  if (visible) studio.attempt(() => studio.reload())
})
cameLast(forge, hello, (last) => studio.here(last), 'picked')
forge.on('openers.changed', () => findDesign(studio)) // the user turned an extension on or off
forge.on('bus.message', ({ topic, data }) => topic === 'done' && !waits() && studio.attempt(() => theirs.take(data)))
const mayShow = ({ project }) => project === studio.project?.id && studio.loaded && !theirs.busy
shows(forge, hello, {
  has: (what) => mayShow(what) && studio.place === 'edit' && studio.doc?.path === what.file,
  takes: (what) => mayShow(what) && !studio.tab,
  show: (what) => studio.attempt(() => theirs.show(what)),
})
forge.on('models.changed', ({ models }) => studio.model.took(models))
forge.on('chat.changed', ({ chat, running, project }) => chat === 'illustrator' && project === studio.project?.root && answers(running))
forge.on('runs.changed', () => making.ways.run.follow())
forge.on('store.changed', ({ key }) => {
  const list = studio.loaded && { takes: studio.takes, asks: studio.asks, steps: studio.steps, home: studio.library, pack: making.ways.pack }[key]
  if (list) list.load().then(() => studio.draw(), () => {}) // the panel is closing
})
studio.draw()
findDesign(studio)
await studio.attempt(async () => begin(await forge.project.get(), hello.context))
Object.assign(window, { studio, gallery, making }) // for the pass that drives the app in a browser
studio.attempt(() => studio.model.load()) // the page that has it may start later than this one
