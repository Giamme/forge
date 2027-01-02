// Model's page: the project's 3D models on a wall, and one of them open: the view with its handles, the objects and
// materials beside it, what is picked on the other side, and how it moves below. A model itself is doc/, its forms
// geo/, its movement anim/; what shows and changes them here is view/; the AI's tools are in background.js.
import { chord, isTyping, pressOnce } from './~kit/controls.js'
import { forge } from './~kit/forge-kit.js'
import { html, live, nothing, render } from './~kit/html.js'
import { shows } from './~kit/show.js'
import { cameLast } from './~kit/tabs.js'
import { rename as renameModel } from './doc/acts.js'
import { wordsOf } from './doc/library.js'
import { STARTERS, starterOf } from './starter/list.js'
import { Add } from './view/add.js'
import { Balls } from './view/balls.js'
import { Broken } from './view/broken.js'
import { Bar } from './view/bar.js'
import { carried, listed } from './view/carried.js'
import { takeCarried } from './view/carrying.js'
import { COMMANDS, command, copied, press, removePicked } from './view/commands.js'
import * as files from './view/files.js'
import { Flat } from './view/flat.js'
import { openHelp } from './view/help.js'
import { Inspector } from './view/inspector.js'
import { comesBack, openMenuOf } from './view/keyboard.js'
import { exportMenu, fileMenu, modelMenu, objectMenu, wallMenu } from './view/menu.js'
import { Outliner } from './view/outliner.js'
import { workLine } from './view/pairing.js'
import { ShelfPane } from './view/shelf-pane.js'
import { soon } from './view/soon.js'
import { pointed } from './view/spot.js'
import { Stage } from './view/stage.js'
import { Stock } from './view/stock.js'
import { Plays } from './view/plays.js'
import { Starters } from './view/starters.js'
import { Studio, YOU } from './view/studio.js'
import { openAlone, tabOf } from './view/tab.js'
import { Theirs } from './view/theirs.js'
import { Thumbs } from './view/thumbs.js'
import { Timeline } from './view/timeline.js'
import { Tray } from './view/tray.js'
import { openRun } from './view/versions.js'
import { viewFile } from './view/viewed.js'
import { WAY_COMMANDS } from './view/way-commands.js'
import { Ways } from './view/ways.js'
import { NO_WEBGL, Wall } from './view/wall.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
// How the page was left; and one that another page of Model opens, as that one is.
const kept = { ...hello.context?.look, ...(await forge.state.get()).state }

// ---- the parts of the page

const studio = new Studio(forge, { readOnly: hello.read_only, draw })
if (hello.document) studio.tab = tabOf(studio, hello.document)
const stage = new Stage(studio, $('view'))
stage.scale = hello.theme?.scale || 1
studio.stage = stage
const theirs = new Theirs(studio) // what an AI does while the page is open
studio.theirs = theirs
studio.ways = new Ways(studio) // how it is worked on: as objects, or one body by its mesh, a brush or paint
studio.flat = new Flat(studio, $('flat')) // and beside it, the texture of what is painted
const sides = [...document.querySelectorAll('fd-pane-key')]

const CHAT = 'modeller'
const send = (text) => forge.chat.send({ chat: CHAT, text })
const ask = (text) => studio.attempt(() => forge.chat.open({ chat: CHAT, ...(typeof text === 'string' ? { text } : {}) }))
studio.ask = ask
// rename puts the keys on the name of what is picked, or of the model. A pane that is away comes for it.
const rename = () => {
  const tree = paneOf() === 'objects' && studio.picked.length === 1
  sides.find((one) => one.getAttribute('for') === (tree ? 'left' : 'right')).open = true
  studio.now()
  return tree ? outliner.edit(studio.picked[0]) : $('right').querySelector('input.title')?.select()
}
const paste = (text) => files.paste(studio, text)
const at = (anchor) => anchor ?? { x: innerWidth / 2, y: innerHeight / 2 }
const menuHere = (anchor) => forge.menu(at(anchor), objectMenu(studio, { ask, rename, paste }))

const balls = new Balls(stage, () => {
  studio.draw('panes')
  if (adding.opened) adding.draw()
})
const adding = new Add(studio, balls, { file: () => choose(into), parts: () => parts(), project: (anchor) => forge.menu(anchor, files.projectMenu(studio)) })
studio.openAdd = (anchor) => adding.open(anchor ?? middleOfView())
studio.openHelp = openHelp
const middleOfView = () => {
  const { left, top, width, height } = stage.el.getBoundingClientRect()
  const { x, y } = stage.hands?.at ?? { x: width / 2 - 120, y: height / 2 - 120 }
  return { x: left + x, y: top + y }
}

const bar = new Bar(studio, $('bar'), { add: (anchor) => adding.open(anchor), opened: () => adding.opened })
const tray = new Tray(studio, $('tray'))
const outliner = new Outliner(studio, $('objects'), { menu: menuHere })
const inspector = new Inspector(studio, $('right'), balls, {
  more: (anchor) => (studio.picked.length || studio.doc.fixed ? menuHere(anchor) : forge.menu(anchor, modelMenu(studio, [studio.library.model(studio.doc.folder)].filter(Boolean), { rename, ask, open: true }))),
  rename: (name) => called(studio.doc.folder, name),
})
studio.stock = new Stock(studio) // what lies on the shelf
const materials = new ShelfPane(studio, $('materials'), (look, size, wanted) => inspector.looks.ball(look, size, wanted), balls)
// parts shows the parts of the shelf: a press puts one into the model, and one can be dragged onto a body.
function parts() {
  studio.pane = 'materials'
  materials.kind = 'parts'
  studio.ways.leave?.()
  studio.draw()
  $('materials').querySelector('.look')?.focus()
}
const timeline = new Timeline(studio, $('time'))
stage.ontime = timeline.tick
// What is told about an AI's work stands over the timeline, however high that is.
new ResizeObserver(() => $('middle').style.setProperty('--below', `${$('time').offsetHeight}px`)).observe($('time'))
// The compass stands below the tools of a way to work, however many rows they take.
new ResizeObserver(() => {
  studio.flat.tray = $('tray').offsetHeight
  $('views').style.setProperty('--tray', `${$('tray').offsetHeight}px`)
  studio.flat.fitTo()
}).observe($('tray'))
takeCarried(studio, $('right'))
if (stage.hands) stage.hands.onmenu = (point) => menuHere(point ?? middleOfView())
studio.flat.hands.onmenu = (point) => menuHere(point ?? middleOfView())

// called gives a model another name; the one that is open stays so (studio.follow).
const called = (path, name) => studio.act((on) => renameModel(on, path, name, YOU), (to) => [to])
async function askName(model) {
  const { value } = await forge.ui.prompt({ title: `Rename ${wordsOf(model.name)}`, label: 'Name', value: wordsOf(model.name), confirm: 'Rename' })
  if (value?.trim()) await called(model.path, value)
}

// ---- the wall

const thumbs = new Thumbs(studio, () => studio.draw())
const starters = new Starters(studio, { version: hello.extension?.version, picture: (scene) => thumbs.picture(scene), draw: () => studio.draw() })
const marked = () => [...studio.marked].map((path) => studio.library.model(path)).filter(Boolean)
const markAll = () => studio.mark(studio.library.models.map((one) => one.path))
const wall = new Wall(studio, $('wall'), thumbs, {
  starters: starters.list,
  starter: starterOf,
  fresh: (id) => studio.attempt(() => fresh(id)),
  ask: (words) => studio.attempt(() => send(words)),
  open: (model) => studio.attempt(() => studio.open(model.path)),
  file: (entry) => studio.attempt(() => viewFile(studio, entry.path)),
  apart: (path) => studio.attempt(() => openAlone(studio, path)),
  menu: (point, item) => {
    if (!studio.loaded) return undefined
    if (!item) return forge.menu(point, wallMenu(studio, { fresh: (id) => studio.attempt(() => fresh(id)), markAll }))
    return forge.menu(point, item.file ? modelMenu(studio, marked(), { rename: () => studio.attempt(() => askName(item)), ask }) : fileMenu(studio, item))
  },
})

const plays = new Plays($('wall'), { find: (el) => wall.moving(el), tools: () => (stage.problem || stage.lost ? null : thumbs.tools), ratio: () => stage.ratio })

// fresh makes a new model: an empty one, a starter, or one of a file.
const fresh = pressOnce(async (id) => {
  const { went } = studio
  if (id === 'file' || id === 'folder') return choose(alone, id === 'folder')
  if (id === 'empty') return files.fresh(studio, 'Untitled')
  const { title } = STARTERS.find((one) => one.id === id)
  return files.fresh(studio, title, await starterOf(id), went)
})

// What a person hands over comes into the open model, or each file becomes a model of its own.
let landed = null // where in the view something was let go of last
const into = async (list, spot) => {
  const { hand, way } = studio.ways
  if (!['paint', 'sculpt'].includes(way) || !landed || !/\.(png|jpe?g|webp)$/i.test(list[0]?.path ?? '')) return files.bring(studio, list, spot)
  const at = landed
  const file = await files.pictureFor(studio, list)
  return hand === studio.ways.hand ? hand.land(at, file) : undefined
}
const alone = (list) => files.dropped(studio, list)
// What is let go of over a model comes into it, and elsewhere, also over what only shows, it stands alone.
const inModel = () => !!studio.doc && !studio.doc.fixed
const takes = () => studio.loaded && !(inModel() ? studio.readOnly : studio.locked)

// takeIn has one of the two take files in. Where the folder that they lie in would do and they do not, a line over the view
// says so and offers to choose it.
const takeIn = (list, take, spot) =>
  studio.attempt(async () => {
    studio.wanted = null
    try {
      await take(await list, spot)
    } catch (error) {
      if (!error.folder) throw error
      studio.wanted = { why: error.message, went: studio.went, choose: () => choose(take, true, spot) }
      studio.draw()
    }
  })

// choose asks for files, or for a folder with all that is in it, and has them taken in.
function choose(take, folder = false, spot) {
  const input = Object.assign(document.createElement('input'), { type: 'file', ...(folder ? { webkitdirectory: true } : { accept: '.glb,.gltf,.bin,.obj,.mtl,.svg,.png,.jpg,.jpeg,.webp', multiple: true }) })
  input.addEventListener('change', () => takeIn(listed(input.files), take, spot))
  input.click()
}

// ---- drawing it

// While somebody paints or sculpts, the pane of materials has all that the brush can take.
const panes = () => [{ value: 'objects', title: 'Objects' }, { value: 'materials', title: 'Shelf' }]
// A 3D file that is only looked at has no materials of a scene: those of its parts stand in the pane beside it.
const paned = () => !studio.doc.fixed || Object.keys(studio.scene.materials).length > 0
// Whoever paints wants the shelf beside them, whatever pane they had before; each keeps its own.
const paneOf = () => (studio.ways.way === 'paint' ? studio.ways.set.paint.pane : studio.pane)
const turn = (pane) => {
  if (studio.ways.way === 'paint') return studio.ways.change({ pane }), studio.draw()
  studio.pane = pane
  return studio.draw()
}
// shows is that for whoever asks from elsewhere in the page: where the pane is away it comes.
studio.shows = (pane) => {
  sides.find((one) => one.getAttribute('for') === 'left').open = true
  turn(pane)
}

function tabs() {
  render(
    html`<button type="button" class="fd-tool" aria-label="All models" data-tip="All models" data-keys="Ctrl Backspace" @click=${() => studio.go('wall')}><fd-icon name="arrow-left" size="16"></fd-icon></button>
      ${paned() ? html`<fd-segmented label="What to see of the model" .options=${panes()} .value=${live(paneOf())} @change=${({ detail }) => turn(detail.value)}></fd-segmented>` : html`<h2>Its parts</h2>`}`,
    $('tabs'),
  )
}

function draw(part) {
  const place = studio.doc && studio.project && !studio.project.missing ? studio.place : 'wall'
  const app = $('app')
  app.dataset.place = place
  const pane = place === 'edit' && !paned() ? 'objects' : paneOf()
  app.dataset.pane = pane
  app.toggleAttribute('data-broken', place === 'edit' && !!studio.doc.problem)
  if (part === 'view' && place === 'edit') {
    // While a hand moves something, its numbers go along.
    if (studio.gesture) inspector.draw()
    return undefined
  }
  studio.ways.look()
  tray.draw()
  app.dataset.way = studio.ways.way
  $('views').dataset.sides = studio.ways.way === 'paint' ? studio.ways.set.paint.sides : 'body'
  studio.flat.look()
  if (place === 'edit') {
    tabs()
    bar.draw()
    timeline.draw()
    inspector.draw()
    if (pane === 'materials') materials.draw()
    else outliner.draw()
    if (part === 'all' && !studio.doc.problem) stage.see()
  }
  render(place === 'edit' ? wrong() : nothing, $('wrong'))
  wall.draw()
  plays.look()
  render([workLine(studio), files.readyLine(studio), files.oldLine(studio), files.folderLine(studio), theirs.line()], $('told'))
  return tell()
}

const broken = new Broken(studio, send)

// wrong is what shows in the view's place of a model whose file does not read, or where there is no WebGL to draw it with.
function wrong() {
  if (studio.doc.problem) return broken.page()
  if (stage.problem) return html`<fd-empty heading="No 3D picture here" description=${`${NO_WEBGL} The lists beside this and your AI work all the same.`}></fd-empty>`
  return nothing
}

// ---- what the app shows of it: its tab, the keys in the page's header, what the chat is about

const said = {}
// once hands something to the app when it is not what the app has.
function once(what, value, send) {
  const now = JSON.stringify(value)
  if (said[what] === now) return undefined
  said[what] = now
  return send(value).catch(() => {}) // the panel is closing
}

function actions() {
  const { loaded, doc } = studio
  if (!loaded) return []
  const { undo, redo } = studio.canBack
  const exports = doc && !doc.problem ? exportMenu(studio) : []
  return [
    ...(doc ? [{ id: 'wall', title: 'All models', icon: 'layout-grid' }] : []),
    { id: 'undo', title: 'Undo', icon: 'undo', disabled: !undo || studio.locked },
    { id: 'redo', title: 'Redo', icon: 'redo', disabled: !redo || studio.locked },
    ...(exports.length ? [{ id: 'export', title: 'Export the model', icon: 'share', label: 'Export', menu: exports.map((one, i) => (one ? { id: `${i}`, title: one.title, icon: one.icon, disabled: one.disabled } : { separator: true })) }] : []),
    { id: 'new', title: 'New model', icon: 'plus', label: 'New model', primary: !doc, disabled: studio.locked, menu: [{ id: 'empty', title: 'Empty', icon: 'box' }, ...STARTERS, { separator: true }, { id: 'file', title: 'From a file', icon: 'folder-input' }, { id: 'folder', title: 'From a folder', icon: 'folder' }] },
  ]
}

// about is what goes to the Modeller with the person's next message: what they have before them.
function about() {
  const { doc, objects } = studio
  if (!studio.loaded) return []
  if (!doc) return marked().slice(0, 6).map((one) => ({ id: one.path.slice(-120), title: wordsOf(one.name), icon: 'box', text: `Marked among the models: ${one.path}` }))
  const { told } = stage
  return [
    doc.fixed ? doc.about : { id: 'model', title: wordsOf(doc.name), icon: 'box', text: `The model ${doc.folder} is open in Model. They look at it from turn ${told.turn}, lift ${told.lift}${studio.clip ? `; the movement ${studio.clip} is open at ${studio.time.toFixed(2)} s` : ''}.` },
    ...layerPicked(),
    ...objects.slice(0, 5).map((one) => ({ id: `object ${one.name}`.slice(0, 120), title: one.name, icon: 'square-mouse-pointer', text: `Picked in it: ${one.name}\n${copied(studio, [one.name]).slice(0, 900)}` })),
  ]
}

// layerPicked is the layer of a texture, or its mask, that somebody has picked while they paint.
function layerPicked() {
  const { texturing, map } = studio
  const { told, layer } = texturing
  if (!told) return []
  const shown = map ? `\nOf the texture only its map ${map} is shown now.` : ''
  if (!layer) return [{ id: 'texture', title: `Texture of ${told.object}`, icon: 'paintbrush', text: `They work on the texture of ${told.object}${told.look ? `, on its material ${told.look}` : ''}.${shown}` }]
  const { strokes: _, layers: __, ...says } = layer
  return [{ id: 'layer', title: `${told.name}${told.mask ? ': its mask' : ''}`, icon: told.mask ? 'square-dashed' : 'layers', text: `They work on the texture of ${told.object}. Picked is ${told.mask ? 'the mask of ' : ''}layer ${told.layer}, ${told.name}, ${told.look ? `of its material ${told.look}` : 'of the paint on it'}: ${JSON.stringify(says).slice(0, 700)}${shown}` }]
}

const tellChat = () => once('chat', { chat: CHAT, items: about() }, async (of) => answers((await forge.chat.context(of)).running))
const tell = soon(() => {
  const { doc, tab } = studio
  once('title', { title: doc ? (doc.title ?? wordsOf(doc.name)) : null, home: !!doc, ...(tab && { document: tab.name }) }, forge.panel.set)
  once('actions', { actions: actions() }, forge.panel.actions)
  const can = doc ? offers().slice(0, 40) : studio.loaded && !studio.readOnly ? [{ id: 'new-empty', title: 'New model: empty' }, ...STARTERS.map(({ id, title }) => ({ id: `new-${id}`, title: `New model: ${title.toLowerCase()}` })), { id: 'new-file', title: 'New model from a file' }] : []
  once('commands', { commands: can.map(({ id, title }) => ({ id, title })) }, forge.commands.set)
  tellChat()
  keepSoon()
}, 200)

// offers are the commands that the app lists while a model is open: in another way to work those of that.
const offers = () => [...(studio.ways.on ? WAY_COMMANDS : []), ...COMMANDS.filter((one) => !studio.ways.on || one.view || one.time || one.goes)].filter((one) => one.icon && one.when(studio))

function answers(running) {
  if (studio.running === running) return
  studio.running = running
  studio.draw()
}

const did = (id, item) => {
  // What is asked for in the app's own bar comes in place of a dialog that is open here.
  const dialog = document.querySelector('dialog[open]')
  if (dialog) {
    dialog.addEventListener('close', () => did(id, item), { once: true })
    return dialog.close()
  }
  if (id === 'undo' || id === 'redo') return studio.attempt(() => studio.back(id === 'undo'))
  if (id === 'wall' || id === 'home') return studio.go('wall')
  if (id === 'new') return studio.attempt(() => fresh(item ?? 'empty'))
  if (id.startsWith('new-')) return studio.attempt(() => fresh(id.slice(4)))
  if (id === 'export') return studio.doc && exportMenu(studio)[Number(item ?? 0)]?.run()
  const found = studio.doc && (command(id) ?? WAY_COMMANDS.find((one) => one.id === id))
  return found?.when(studio) && studio.attempt(() => found.run(studio))
}
forge.on('panel.action', ({ id, item }) => did(id, item))
forge.on('command.run', ({ id }) => did(id))

// ---- keys, the clipboard and files from outside

const EVERYWHERE = {
  'Ctrl Z': () => studio.back(),
  'Ctrl Shift Z': () => studio.back(false),
  'Ctrl Y': () => studio.back(false),
}
const away = () => (studio.readOnly || !marked().length ? undefined : files.removeModels(studio, marked()))
const ON_WALL = {
  ...EVERYWHERE,
  'Ctrl A': markAll,
  'Ctrl D': () => marked().length && !studio.readOnly && files.copyModels(studio, marked()),
  F2: () => marked().length === 1 && !studio.readOnly && askName(marked()[0]),
  Delete: away,
  Backspace: away,
  Escape: () => studio.mark([]),
  'Shift F10': () => openMenuOf(document.activeElement, $('wall').firstElementChild),
  '/': () => $('wall').querySelector('fd-search input')?.focus(),
}
// The tab of a model that is gone has no wall: nothing is marked or deleted there unseen.
const WITH_NONE = studio.tab ? EVERYWHERE : ON_WALL
const IN_MODEL = {
  ...EVERYWHERE,
  'Ctrl Backspace': () => studio.go('wall'),
  'Ctrl E': () => !studio.readOnly && files.exportInto(studio),
  'Shift A': () => !studio.readOnly && studio.openAdd(),
  '?': openHelp,
}
comesBack()
// What a control that has the focus does by itself.
const THEIRS = /^(Shift )?(Tab|Enter|Escape| |Home|End|PageUp|PageDown|Arrow\w+)$/
const busy = () => !studio.loaded || !!document.querySelector('dialog[open]') || adding.opened

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || busy() || isTyping(event.target)) return undefined
  const keys = chord(event)
  const run = (work) => (event.preventDefault(), studio.attempt(work))
  if (studio.place !== 'edit') return WITH_NONE[keys] ? run(WITH_NONE[keys]) : undefined
  if (studio.doc.problem) return EVERYWHERE[keys] || keys === 'Ctrl Backspace' ? run(IN_MODEL[keys]) : undefined
  // While something follows the pointer all keys are for that.
  if (studio.gesture) return press(studio, event) && event.preventDefault()
  const here = [stage.el, studio.flat.el, document.body].includes(event.target)
  if (!here && keys === 'Escape') return stage.focus()
  if (keys === 'Shift F10') return run(() => openMenuOf(event.target, stage.el))
  if (!here && THEIRS.test(keys)) return undefined
  if (keys === 'F2' && !studio.readOnly) return run(rename)
  if (IN_MODEL[keys]) return run(IN_MODEL[keys])
  if (press(studio, event)) event.preventDefault()
  return undefined
})

const clipped = (inModel) => (event) => {
  if (busy() || isTyping(event.target) || !studio.doc || studio.doc.problem) return
  event.preventDefault()
  studio.attempt(() => inModel(event.clipboardData))
}
document.addEventListener('copy', clipped(() => studio.picked.length && forge.ui.copy({ text: copied(studio) })))
document.addEventListener('cut', clipped(async () => {
  if (studio.readOnly || !studio.picked.length) return
  await forge.ui.copy({ text: copied(studio) })
  removePicked(studio)
}))
document.addEventListener('paste', clipped((data) => (studio.readOnly ? undefined : data.files.length ? takeIn(listed(data.files), inModel() ? into : alone) : files.paste(studio, data.getData('text/plain')))))

const carries = (event) => event.dataTransfer?.types.includes('Files')
// presses says whether what is carried is a picture for the hand that paints or sculpts: that comes onto the body.
const presses = ({ dataTransfer: { items } }) => ['paint', 'sculpt'].includes(studio.ways.way) && items.length > 0 && [...items].every(({ type }) => type.startsWith('image/'))
// lands is where files come down that are carried over the view: { at }, or null. A ring shows it, where they come to stand on something.
function lands(event) {
  const over = event.type !== 'dragleave' && studio.doc && !studio.doc.problem && !studio.readOnly && stage.el.contains(event.target)
  const { x, y } = stage.hands.place(event)
  const spot = over ? pointed(stage, x, y) : null
  const shown = event.type === 'drop' || presses(event) ? null : spot
  if (shown || stage.over.lands) stage.over.land(shown)
  return spot
}
// A file let go of where nothing takes it would be opened in the page's place.
document.addEventListener('dragover', (event) => {
  if (!carries(event) || event.defaultPrevented) return
  event.preventDefault()
  event.dataTransfer.dropEffect = takes() ? 'copy' : 'none'
  lands(event)
})
document.addEventListener('dragleave', (event) => event.relatedTarget === null && stage.over.lands && lands(event))
document.addEventListener('drop', (event) => {
  if (!carries(event) || event.defaultPrevented) return
  event.preventDefault()
  const spot = lands(event)
  landed = stage.el.contains(event.target) ? stage.hands.place(event) : null
  if (takes()) takeIn(carried(event.dataTransfer), inModel() ? into : alone, spot)
})

// ---- what the page keeps: how it was left

const KEPT = ['tool', 'mode', 'grid', 'snaps', 'own', 'pane', 'follows', 'hold']
studio.setUp = () => ({ ...kept, ...Object.fromEntries(KEPT.map((name) => [name, studio[name]])) })
const keepSoon = soon(() => once('state', { state: studio.setUp() }, forge.state.set), 500)
for (const side of ['left', 'right', 'flat']) {
  const handle = document.querySelector(`fd-handle[for="${side}"]`)
  handle.value = kept[side]
  handle.addEventListener('change', ({ detail }) => {
    kept[side] = detail.value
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
for (const name of KEPT) if (kept[name] !== undefined) studio[name] = kept[name]
forge.on('theme.changed', (theme) => {
  stage.scale = theme?.scale || 1
  if (stage.painter) stage.dress()
  studio.draw()
  if (!studio.tab) starters.begin()
})

// ---- which project

const watched = () => Promise.all(['models', '.'].map((folder) => forge.files.watch({ folder })))

async function onWall() {
  await thumbs.begin()
  await watched()
  studio.draw()
  // The card makes its programs while one still looks at the wall: then the first model opens at once.
  starters.begin().then(() => stage.warm())
}

async function inTab() {
  await watched()
  await studio.tab.show()
}

// context is what the page is opened with, by the app, by a piece of our own, or as somebody else wishes: from is then
// <extension>/<page>, and nothing is made because of it.
async function begin(project, context = null, from = '') {
  // Another project, or this one once its folder is there, if it was not when the page began.
  if (project?.id !== studio.project?.id || studio.project === undefined || (studio.project?.missing && !project.missing)) {
    await studio.start(project ?? null)
    if (studio.loaded) await (studio.tab ? inTab() : onWall())
  }
  if (!studio.loaded || !context) return
  if (studio.tab) return void studio.show(context)
  const { file, run, model, make, home } = context
  if (home) studio.go('wall')
  else if (file || run || model) {
    const doc = await (file ? openFile(context) : run ? openRun(studio, run, model) : studio.open(model))
    if (doc) studio.show(context)
  } else if (make && !from.includes('/')) await fresh(make)
}

// openFile shows a file that the app opens with this extension: the model that it was made of, as a run left it where the
// file was looked at in one; or the file itself.
function openFile({ file, run }) {
  const model = studio.library.models.find((one) => file === one.file || file === `${one.path}/${one.name}.glb`)
  if (!model) return viewFile(studio, file)
  return run ? openRun(studio, run, model.path) : studio.open(model.path)
}

forge.on('project.changed', (project) => studio.attempt(() => begin(project)))
forge.on('opened', ({ context, from }) => studio.attempt(async () => begin(await forge.project.get(), context, from)))
forge.on('files.changed', ({ folder, paths = [] }) => {
  const all = folder === '.' ? paths : paths.map((path) => `${folder}/${path}`)
  studio.attempt(() => studio.reload(all))
  if (studio.loaded) studio.attempt(() => studio.stock.heard(all))
  if (studio.loaded) studio.attempt(() => studio.heard(all))
})
forge.on('bus.message', ({ topic, data }) => topic === 'done' && studio.attempt(() => theirs.take(data)))
const mayShow = ({ project }) => project === studio.project?.id && studio.loaded && !theirs.busy
shows(forge, hello, {
  has: (what) => mayShow(what) && studio.doc?.folder === what.path,
  takes: (what) => mayShow(what) && !studio.tab,
  show: (what) => studio.attempt(() => theirs.show(what)),
})
forge.on('chat.changed', ({ chat, running, project }) => chat === CHAT && project === studio.project?.root && answers(running))
cameLast(forge, hello, (last) => studio.here(last), 'picked')
forge.on('store.changed', ({ key }) => {
  if (key === 'steps' && studio.loaded) studio.steps.load().then(() => studio.draw(), () => {})
  if (key.startsWith('shelf/')) studio.attempt(() => studio.stock.load())
})
studio.draw()
await studio.attempt(async () => begin(await forge.project.get(), hello.context, hello.from))
Object.assign(window, { model: { studio, stage, thumbs } }) // for the pass that drives the app in a browser
