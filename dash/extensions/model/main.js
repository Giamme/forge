// Model's page: the project's 3D models on a wall, and one of them open: the view with its handles, the objects and
// materials beside it, what is picked on the other side, and how it moves below. A model itself is doc/, its forms
// geo/, its movement anim/; what shows and changes them here is view/; the AI's tools are in background.js.
import { chord, isTyping } from './~kit/controls.js'
import { forge } from './~kit/forge-kit.js'
import { html, live, nothing, render } from './~kit/html.js'
import { rename as renameModel } from './doc/acts.js'
import { wordsOf } from './doc/library.js'
import { STARTERS, starterOf } from './starter/list.js'
import { Add } from './view/add.js'
import { Balls } from './view/balls.js'
import { Bar } from './view/bar.js'
import { COMMANDS, command, copied, press, removePicked } from './view/commands.js'
import * as files from './view/files.js'
import { openHelp } from './view/help.js'
import { Inspector } from './view/inspector.js'
import { Materials, takeMaterials } from './view/materials.js'
import { exportMenu, fileMenu, modelMenu, objectMenu, wallMenu } from './view/menu.js'
import { Outliner } from './view/outliner.js'
import { soon } from './view/soon.js'
import { pointed } from './view/spot.js'
import { Stage } from './view/stage.js'
import { Studio, YOU } from './view/studio.js'
import { Theirs } from './view/theirs.js'
import { Thumbs } from './view/thumbs.js'
import { Timeline } from './view/timeline.js'
import { openRun } from './view/versions.js'
import { Wall } from './view/wall.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
const kept = { ...(await forge.state.get()).state } // how the page was left

// ---- the parts of the page

const studio = new Studio(forge, { readOnly: hello.read_only, draw })
const stage = new Stage(studio, $('view'))
studio.stage = stage
const theirs = new Theirs(studio, { seen: (ask) => visible && forge.bus.send({ topic: 'seen', data: { ask } }) })
let visible = true
studio.theirs = theirs
const sides = [...document.querySelectorAll('fd-pane-key')]

const CHAT = 'modeller'
const ask = (text) => studio.attempt(() => forge.chat.open({ chat: CHAT, ...(typeof text === 'string' ? { text } : {}) }))
const rename = () => (studio.pane === 'objects' && studio.picked.length === 1 ? outliner.edit(studio.picked[0]) : $('right').querySelector('input.title')?.select())
const paste = async () => files.paste(studio, await navigator.clipboard.readText())
const at = (anchor) => anchor ?? { x: innerWidth / 2, y: innerHeight / 2 }
const menuHere = (anchor) => forge.menu(at(anchor), objectMenu(studio, { ask, rename, paste }))

const balls = new Balls(stage, () => {
  studio.draw('panes')
  if (adding.opened) adding.draw()
})
const adding = new Add(studio, balls, { file: () => chooseFile() })
studio.openAdd = (anchor) => adding.open(anchor ?? middleOfView())
studio.openHelp = openHelp
const middleOfView = () => {
  const { left, top, width, height } = stage.el.getBoundingClientRect()
  const { x, y } = stage.hands?.at ?? { x: width / 2 - 120, y: height / 2 - 120 }
  return { x: left + x, y: top + y }
}

const bar = new Bar(studio, $('bar'), { add: (anchor) => adding.open(anchor), opened: () => adding.opened })
const outliner = new Outliner(studio, $('objects'), { menu: menuHere })
const inspector = new Inspector(studio, $('right'), balls, {
  more: (anchor) => (studio.picked.length || studio.doc.fixed ? menuHere(anchor) : forge.menu(anchor, modelMenu(studio, [studio.library.model(studio.doc.folder)].filter(Boolean), { rename: () => $('right').querySelector('input.title').select(), ask }).filter((one) => one?.title !== 'Open'))),
  rename: (name) => called(studio.doc.folder, name),
})
const materials = new Materials(studio, $('materials'), (look, size) => inspector.looks.ball(look, size))
const timeline = new Timeline(studio, $('time'))
stage.ontime = timeline.tick
// What is told about an AI's work stands over the timeline, however high that is.
new ResizeObserver(() => $('middle').style.setProperty('--below', `${$('time').offsetHeight}px`)).observe($('time'))
takeMaterials(studio)
if (stage.hands) stage.hands.onmenu = (point) => menuHere(point)

// called gives a model another name; the one that is open stays so.
async function called(path, name) {
  const open = studio.doc?.folder === path
  const to = await studio.act((on) => renameModel(on, path, name, YOU))
  if (open) await studio.open(to)
  else studio.mark([to])
}
async function askName(model) {
  const { value } = await forge.ui.prompt({ title: `Rename ${wordsOf(model.name)}`, label: 'Name', value: wordsOf(model.name), confirm: 'Rename' })
  if (value?.trim()) await called(model.path, value)
}

// ---- the wall

const starters = STARTERS.map((one) => ({ ...one, src: null }))
const thumbs = new Thumbs(studio, () => studio.draw())
const marked = () => [...studio.marked].map((path) => studio.library.model(path)).filter(Boolean)
const markAll = () => studio.mark(studio.library.models.map((one) => one.path))
const wall = new Wall(studio, $('wall'), thumbs, {
  starters,
  fresh: (id) => studio.attempt(() => fresh(id)),
  ask: (words) => studio.attempt(() => forge.chat.send({ chat: CHAT, text: words })),
  open: (model) => studio.attempt(() => studio.open(model.path)),
  file: (entry) => studio.attempt(() => files.modelOf(studio, entry.path)),
  menu: (point, item) => {
    if (!studio.loaded) return undefined
    if (!item) return forge.menu(point, wallMenu(studio, { fresh: (id) => studio.attempt(() => fresh(id)), markAll }))
    return forge.menu(point, item.file ? modelMenu(studio, marked(), { rename: () => studio.attempt(() => askName(item)), ask }) : fileMenu(studio, item))
  },
})

// The starters are drawn like everything else, once the page has a moment.
async function drawStarters() {
  for (const one of starters) {
    if (one.src || studio.place !== 'wall') continue
    one.src = (await thumbs.picture(await starterOf(one.id)).catch(() => ({ src: null }))).src
    studio.draw()
  }
}

// fresh makes a new model: an empty one, a starter, or one of a file.
async function fresh(id) {
  if (id === 'file') return chooseFile()
  if (id === 'empty') return files.fresh(studio, 'Untitled')
  const { title } = STARTERS.find((one) => one.id === id)
  return files.fresh(studio, title, await starterOf(id))
}

function chooseFile() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.glb,.gltf,.obj,.svg,.png,.jpg,.jpeg,.webp', multiple: true })
  input.addEventListener('change', () => studio.attempt(() => taken([...input.files])))
  input.click()
}
const taken = (list, spot) => (studio.doc ? files.bring(studio, list, spot) : files.dropped(studio, list))

// ---- drawing it

const PANES = [{ value: 'objects', title: 'Objects' }, { value: 'materials', title: 'Materials' }]
const turn = (pane) => {
  studio.pane = pane
  studio.draw()
}

function tabs() {
  render(
    html`<button type="button" class="fd-tool" aria-label="All models" data-tip="All models" data-keys="Ctrl Backspace" @click=${() => studio.go('wall')}><fd-icon name="arrow-left" size="16"></fd-icon></button>
      <fd-segmented label="What to see of the model" .options=${PANES} .value=${live(studio.pane)} @change=${({ detail }) => turn(detail.value)}></fd-segmented>`,
    $('tabs'),
  )
}

function draw(part) {
  const place = studio.doc && studio.project && !studio.project.missing ? studio.place : 'wall'
  const app = $('app')
  app.dataset.place = place
  app.dataset.pane = studio.pane
  if (part === 'view' && place === 'edit') {
    // While a hand moves something, its numbers go along.
    if (studio.gesture) inspector.draw()
    return undefined
  }
  if (place === 'edit') {
    tabs()
    bar.draw()
    timeline.draw()
    inspector.draw()
    if (studio.pane === 'materials') materials.draw()
    else outliner.draw()
    if (part === 'all' && !studio.doc.problem) stage.wake()
  }
  render(place === 'edit' ? wrong() : nothing, $('wrong'))
  wall.draw()
  render([files.readyLine(studio), theirs.line()], $('told'))
  return tell()
}

// wrong is what shows in the view's place of a model whose file does not read, or where there is no WebGL to draw it with.
function wrong() {
  const { problem } = studio.doc
  if (problem) {
    return html`<fd-empty heading="This model does not read" description=${`${studio.doc.path}: ${problem}`}>
      ${studio.canBack.undo && !studio.locked ? html`<button type="button" class="fd-key" data-variant="primary" @click=${() => studio.attempt(() => studio.back())}>Undo the last change</button>` : nothing}
      <button type="button" class="fd-key" @click=${() => studio.attempt(() => forge.chat.send({ chat: CHAT, text: `${studio.doc.path} does not read any more: ${problem}. Please mend it.` }))}>Ask your AI to mend it</button>
    </fd-empty>`
  }
  if (stage.problem) return html`<fd-empty heading="No 3D picture here" description="This browser has no WebGL. Turn its hardware acceleration on, or open forge in another one. The lists beside this and your AI work all the same."></fd-empty>`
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
    { id: 'new', title: 'New model', icon: 'plus', label: 'New model', primary: !doc, disabled: studio.locked, menu: [{ id: 'empty', title: 'Empty', icon: 'box' }, ...STARTERS.map(({ id, title }) => ({ id, title })), { separator: true }, { id: 'file', title: 'From a file', icon: 'folder-input' }] },
  ]
}

// about is what goes to the Modeller with the person's next message: what they have before them.
function about() {
  const { doc, objects } = studio
  if (!studio.loaded) return []
  if (!doc) return marked().slice(0, 6).map((one) => ({ id: one.path.slice(-120), title: wordsOf(one.name), icon: 'box', text: `Marked among the models: ${one.path}` }))
  const { told } = stage
  if (doc.fixed) return [{ id: 'version', title: `${wordsOf(doc.name)}, ${doc.side} the run`, icon: 'box', text: `They look at the model ${doc.one.path} as it was ${doc.side} the run “${doc.run.goal}”: ${doc.says}. The project's own file may be another.` }]
  return [
    { id: 'model', title: wordsOf(doc.name), icon: 'box', text: `The model ${doc.folder} is open in Model. They look at it from turn ${told.turn}, lift ${told.lift}${studio.clip ? `; the movement ${studio.clip} is open at ${studio.time.toFixed(2)} s` : ''}.` },
    ...objects.slice(0, 5).map((one) => ({ id: `object ${one.name}`.slice(0, 120), title: one.name, icon: 'square-mouse-pointer', text: `Picked in it: ${one.name}\n${copied(studio, [one.name]).slice(0, 900)}` })),
  ]
}

const tellChat = () => once('chat', { chat: CHAT, items: about() }, async (of) => answers((await forge.chat.context(of)).running))
const tell = soon(() => {
  const { doc } = studio
  once('title', { title: doc ? `${wordsOf(doc.name)}${doc.fixed ? `, ${doc.side} the run` : ''}` : null }, forge.panel.set)
  once('actions', { actions: actions() }, forge.panel.actions)
  const can = doc ? COMMANDS.filter((one) => one.icon && one.when(studio)).slice(0, 40) : studio.loaded && !studio.readOnly ? [{ id: 'new-empty', title: 'New model: empty' }, ...STARTERS.map(({ id, title }) => ({ id: `new-${id}`, title: `New model: ${title.toLowerCase()}` })), { id: 'new-file', title: 'New model from a file' }] : []
  once('commands', { commands: can.map(({ id, title }) => ({ id, title })) }, forge.commands.set)
  tellChat()
  keepSoon()
}, 200)

function answers(running) {
  if (studio.running === running) return
  studio.running = running
  studio.draw()
}

const did = (id, item) => {
  if (id === 'undo' || id === 'redo') return studio.attempt(() => studio.back(id === 'undo'))
  if (id === 'wall') return studio.go('wall')
  if (id === 'new') return studio.attempt(() => fresh(item ?? 'empty'))
  if (id.startsWith('new-')) return studio.attempt(() => fresh(id.slice(4)))
  if (id === 'export') return studio.doc && exportMenu(studio)[Number(item ?? 0)]?.run()
  const found = studio.doc && command(id)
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
  '/': () => $('wall').querySelector('fd-search input')?.focus(),
}
const IN_MODEL = {
  ...EVERYWHERE,
  'Ctrl Backspace': () => studio.go('wall'),
  'Ctrl E': () => !studio.readOnly && files.exportInto(studio),
  'Shift A': () => !studio.readOnly && studio.openAdd(),
  '?': openHelp,
}
// What a control that has the focus does by itself.
const THEIRS = /^(Shift )?(Tab|Enter|Escape| |Home|End|PageUp|PageDown|Arrow\w+)$/
const busy = () => !studio.loaded || !!document.querySelector('dialog[open]') || adding.opened

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || busy() || isTyping(event.target)) return undefined
  const keys = chord(event)
  const run = (work) => (event.preventDefault(), studio.attempt(work))
  if (studio.place !== 'edit') return ON_WALL[keys] ? run(ON_WALL[keys]) : undefined
  if (studio.doc.problem) return EVERYWHERE[keys] || keys === 'Ctrl Backspace' ? run(IN_MODEL[keys]) : undefined
  // While something follows the pointer all keys are for that.
  if (studio.gesture) return press(studio, event) && event.preventDefault()
  const here = event.target === stage.el || event.target === document.body
  if (!here && keys === 'Escape') return stage.focus()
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
document.addEventListener('paste', clipped((data) => (studio.readOnly ? undefined : data.files.length ? taken([...data.files]) : files.paste(studio, data.getData('text/plain')))))

const carries = (event) => event.dataTransfer?.types.includes('Files')
// lands is where files come down that are carried over the view: { at }, or null. A ring shows it.
function lands(event) {
  const over = event.type !== 'dragleave' && studio.doc && !studio.doc.problem && !studio.readOnly && stage.el.contains(event.target)
  const { x, y } = stage.hands.place(event)
  const spot = over ? pointed(stage, x, y) : null
  const shown = event.type === 'drop' ? null : spot
  if (shown || stage.over.lands) stage.over.land(shown)
  return spot
}
// A file let go of where nothing takes it would be opened in the page's place.
document.addEventListener('dragover', (event) => {
  if (!carries(event) || event.defaultPrevented) return
  event.preventDefault()
  event.dataTransfer.dropEffect = studio.loaded && !studio.readOnly ? 'copy' : 'none'
  lands(event)
})
document.addEventListener('dragleave', (event) => event.relatedTarget === null && stage.over.lands && lands(event))
document.addEventListener('drop', (event) => {
  if (!carries(event) || event.defaultPrevented) return
  event.preventDefault()
  const spot = lands(event)
  if (studio.loaded && !studio.readOnly) studio.attempt(() => taken([...event.dataTransfer.files], spot))
})

// ---- what the page keeps: how it was left

const KEPT = ['tool', 'mode', 'grid', 'snaps', 'own', 'pane', 'follows']
const keepSoon = soon(() => once('state', { state: { ...kept, ...Object.fromEntries(KEPT.map((name) => [name, studio[name]])) } }, forge.state.set), 500)
for (const side of ['left', 'right']) {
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
forge.on('theme.changed', () => {
  if (stage.painter) stage.dress()
  for (const one of starters) one.src = null
  studio.draw()
  drawStarters()
})

// ---- which project

async function begin(project, context = null) {
  if (project?.id !== studio.project?.id || studio.project === undefined) {
    await studio.start(project ?? null)
    if (studio.loaded) {
      await thumbs.begin()
      await Promise.all(['models', '.'].map((folder) => forge.files.watch({ folder })))
      studio.draw()
      drawStarters()
    }
  }
  if (!studio.loaded || !context) return
  if (context.run) await openRun(studio, context.run, context.model)
  else if (context.file) await openFile(context.file)
  else if (context.model) {
    await studio.open(context.model)
    studio.show(context)
  } else if (context.make) await fresh(context.make)
}

// openFile shows a file that the app opens with this extension: a model's own, or another 3D file as a new model.
async function openFile(path) {
  const model = studio.library.models.find((one) => path === one.file || path === `${one.path}/${one.name}.glb`)
  if (model) await studio.open(model.path)
  else await files.modelOf(studio, path)
}

forge.on('project.changed', (project) => studio.attempt(() => begin(project)))
forge.on('opened', ({ context }) => studio.attempt(async () => begin(await forge.project.get(), context)))
forge.on('files.changed', ({ paths = [] }) => {
  if (paths.some(files.isPicture)) {
    stage.pictures.forget()
    stage.update()
  }
  return studio.attempt(() => studio.reload())
})
forge.on('bus.message', ({ topic, data }) => topic === 'done' && studio.attempt(() => theirs.take(data)))
forge.on('chat.changed', ({ chat, running, project }) => chat === CHAT && project === studio.project?.root && answers(running))
forge.on('visible.changed', (now) => void ({ visible } = now))
forge.on('store.changed', ({ key }) => key === 'steps' && studio.loaded && studio.steps.load().then(() => studio.draw(), () => {}))
studio.draw()
await studio.attempt(async () => begin(await forge.project.get(), hello.context))
Object.assign(window, { model: { studio, stage, thumbs } }) // for the pass that drives the app in a browser
