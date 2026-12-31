// Design's page: the project's boards, and the one that is open on a canvas, between what is on it and what a
// person can say of the thing they picked. The board itself is doc/, what draws and changes it view/; the
// AI's tools are in background.js.
import { chord, isTyping, keysBack, undoes } from './~kit/controls.js'
import { forge } from './~kit/forge-kit.js'
import { html, live, nothing, render } from './~kit/html.js'
import { pictureOf, toBlob } from './~kit/picture.js'
import { shows } from './~kit/show.js'
import { cameLast } from './~kit/tabs.js'
import { FOLDER, slug, SYSTEM } from './doc/board.js'
import { nameOf, outerOf, refOf } from './doc/edit.js'
import { FONT } from './doc/fonts.js'
import { boardIn } from './doc/goal.js'
import { gridOf } from './doc/grid.js'
import { libraryOf } from './doc/library.js'
import { framesIn } from './doc/leaves.js'
import { SCREENS } from './doc/sizes.js'
import { Assets } from './view/assets.js'
import { Boards } from './view/boards.js'
import { openBuilt } from './view/built.js'
import { Book } from './view/book.js'
import { Canvas } from './view/canvas.js'
import { copy, paste, pictures } from './view/clipboard.js'
import { command, COMMANDS, press, remove, TOOLS } from './view/commands.js'
import { ofComponent } from './view/component.js'
import { bringFonts } from './view/fonts.js'
import { FromApp } from './view/from-app.js'
import { newFrame, placeAt } from './view/gestures.js'
import { openHelp } from './view/help.js'
import { Inspector } from './view/inspector.js'
import { Layers } from './view/layers.js'
import { entryOf, menuOf } from './view/menu.js'
import { Notes } from './view/notes.js'
import { hasOften, openOften } from './view/often.js'
import { Pane } from './view/pane.js'
import { bringPictures, placePictures, placeTheirs, swapPicture } from './view/pictures.js'
import { Play } from './view/play.js'
import { Again } from './view/resync.js'
import { soon } from './view/soon.js'
import { Code } from './view/source.js'
import { Studio } from './view/studio.js'
import { Swap } from './view/swap.js'
import { canMake, canUse, hasSystem, make, use } from './view/system.js'
import { aloneOf, openAlone } from './view/tab.js'
import { Theirs } from './view/theirs.js'
import { Tokens } from './view/tokens.js'
import { line as pastLine, said as saidWhen } from './view/versions.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
// Which board was open last, and how; the tab of one board begins as the page that opened it was set up.
const kept = { boards: {}, views: {}, ...hello.context?.look, ...(await forge.state.get()).state }

// ---- the parts of the page

const studio = new Studio(forge, { readOnly: hello.read_only, draw })
if (hello.document) studio.alone = aloneOf(studio, hello.document, (name, where) => toBoard(name, where))
let { visible = true } = hello
const waits = () => !!studio.alone && !visible // a page for one board looks at the files again once it is in front
const canvas = (studio.canvas = new Canvas(studio, $('canvas')))
const parts = Object.fromEntries(['app', 'head', 'strip', 'float'].map((id) => [id, $(id)])) // what is drawn here
const TABS = { layers: 'Layers', assets: 'Assets', tokens: 'Tokens', notes: 'Notes' }
const tabs = Object.fromEntries(Object.keys(TABS).map((id) => [id, $(id)]))
const layers = new Layers(studio, tabs.layers)
const notes = new Notes(studio, tabs.notes, $('thread'))
const lists = { layers, notes, assets: new Assets(studio, tabs.assets), tokens: new Tokens(studio, tabs.tokens) }
const pane = new Pane(studio)
const again = new Again(studio, { done: () => studio.attempt(() => code.look(true)) })
const code = new Code(studio, { again: again.open }) // what the frames stand for in the project
canvas.marksOf = code.mark
const inspector = new Inspector(studio, $('right'), { components: ofComponent(studio), board: () => pane.draw(), source: (frame) => code.part(inspector, frame) })
const swap = new Swap(studio)
const boards = new Boards(studio, $('nothing'), { open: (name) => openBoard(name), tab: (name) => ownTab(name), book: (name) => openBook(name), bring: (said) => fromApp.open(null, said) })
const fromApp = new FromApp(studio, { go: (name) => toBoard(name), often: () => studio.attempt(() => (code.look(true), openOften(studio, { quiet: true }))) })
const play = new Play(studio, $('play'), parts.app)
const book = new Book(studio, $('book'), parts.app, { pane, back: ({ name }) => (name ? openBoard(name) : toAll()), kept: () => keepSoon() })
const theirs = new Theirs(studio, { open: (name) => toBoard(name), wall: $('nothing') }) // what an AI does while a person looks on
const sides = [...document.querySelectorAll('fd-pane-key')] // the left pane's and the right one's

studio.ongo = (name, where) => openBoard(name, where)
studio.onbook = (name, at) => openBook(name, at)
studio.onuncover = () => book.close()
if (!studio.alone) studio.onback = (name) => openBoard(name) // a tab looks for its own itself
Object.assign(canvas, {
  onmoved: () => keepSoon(),
  onmenu: (at) => studio.board && forge.menu(at, menuOf(studio, at)),
  onnote: (id) => notes.open(id),
  onpin: (spot) => notes.begin(spot),
  onpicture: (one) => swapPicture(studio, one),
  onswap: (anchor, items) => swap.open(anchor, items),
  onpictures: (files, event) => placePictures(studio, files, event),
  onrename: (one) => {
    show('layers')
    studio.now()
    layers.edit({ frame: one.frame.id, key: one.key })
  },
  oncopy: (text) => forge.ui.copy({ text }).then(() => forge.ui.toast({ title: 'Copied', lamp: 'green' })).catch((error) => studio.fail(error)),
  onplay: (frame) => (play.at ? play.close() : play.open(frame)),
  onexport: (one) => studio.attempt(() => save(one)),
  onrun: (frames) => pane.run(frames),
  onhelp: openHelp,
  // A list of the left pane comes up, for the words to look for to be typed.
  onfind: (tab) => {
    const [left] = sides
    if (!left.open) left.set(true)
    show(tab)
    studio.now()
    tabs[tab].querySelector('fd-search').focus()
  },
  // All that shows goes away; then what stands beside the canvas comes back, or what is picked over it.
  onpanes: () => {
    const open = sides.filter((key) => key.open)
    const beside = sides.filter((key) => !key.over)
    for (const key of open.length ? open : beside.length ? beside : sides.slice(1)) key.set(!open.length)
  },
})

// save gives the person a frame, or an element of one, as a picture of twice its size.
async function save(one) {
  const frame = one.frame ?? one
  const view = canvas.viewOf(frame.id)
  const shot = await pictureOf(view.view, { box: one.key ? view.ink(one.key) : null, scale: 2 })
  const name = slug(one.key ? nameOf(one.page, one.node) : frame.title || frame.id) || 'frame'
  await forge.ui.save({ name: `${name}.png`, data: await (await toBlob(shot)).arrayBuffer() })
}

function draw(part) {
  const { board } = studio
  parts.app.toggleAttribute('data-home', !board)
  canvas.draw()
  render(tools(), parts.float)
  if (part === 'canvas') return
  boards.draw()
  book.draw()
  if (board && !book.at) {
    render(head(), parts.head)
    for (const [id, el] of Object.entries(tabs)) el.hidden = id !== studio.tab
    if (!studio.gesture) lists[studio.tab].draw()
    inspector.draw()
    swap.draw()
    render(strip(), parts.strip)
    if (studio.note && notes.popover.opened) notes.thread()
  }
  play.draw()
  tell()
}

// ---- what stands around the canvas

function head() {
  const { board } = studio
  const open = notes.list.filter((note) => !note.done).length
  return html`<div class="fd-pane-head">
      <button type="button" class="switch" aria-haspopup="menu" aria-label=${`The board ${board.title}: open another`} @click=${(event) => switcher(event.currentTarget)}><b>${board.title}</b><fd-icon name="chevrons-up-down" size="14"></fd-icon></button>
    </div>
    <div class="tabs"><fd-segmented label="What to see of the board" .options=${Object.entries(TABS).map(([value, title]) => ({ value, title: value === 'notes' && open ? `${title} ${open}` : title }))} .value=${live(studio.tab)} @change=${({ detail }) => show(detail.value)}></fd-segmented></div>`
}

function show(tab) {
  studio.tab = tab
  studio.draw()
}

const cameFromApp = (board) => board.frames.some(({ source }) => source?.url)

function switcher(at) {
  const { board, readOnly, alone } = studio
  const names = (studio.boards ?? []).slice(0, 40)
  forge.menu(at, [
    ...names.map((one) => ({ title: one.title, icon: one.system ? 'blocks' : 'pen-tool', checked: one.name === board.name, disabled: !!one.broken, run: () => openBoard(one.name) })),
    null,
    { title: 'All boards', icon: 'layout-grid', run: toAll },
    { title: 'New board', icon: 'plus', disabled: readOnly, run: () => boards.ask() },
    { title: 'Bring in your app', icon: 'app-window', disabled: readOnly, run: () => fromApp.open() },
    null,
    ...(board.isSystem ? [] : [{ title: 'Bring in more screens of your app', icon: 'images', disabled: readOnly, run: () => fromApp.open(board) }]),
    ...(cameFromApp(board) ? [{ title: 'Bring the app’s screens in again', icon: 'refresh-cw', disabled: readOnly, run: () => again.open() }] : []),
    ...(hasOften(board) ? [{ title: 'See what comes back often', icon: 'copy-plus', disabled: readOnly, run: () => openOften(studio) }] : []),
    ...(board.isSystem ? [] : [null]),
    entryOf(studio, 'book'),
    ...(hasSystem(studio) && !board.isSystem ? [entryOf(studio, 'system')] : []),
    null,
    ...(canUse(studio) ? [{ title: 'Use the design system', icon: 'blocks', disabled: readOnly, run: () => studio.attempt(() => use(studio)) }, null] : []),
    ...(canMake(studio) ? [{ title: 'Make its look the design system', icon: 'blocks', disabled: readOnly, run: () => studio.attempt(() => make(studio)) }, null] : []),
    ...(alone ? [] : [{ title: 'Open this board in a new tab', icon: 'panel-top', run: () => ownTab(board.name) }]),
    { title: 'Rename this board', icon: 'pencil', disabled: readOnly, run: () => studio.attempt(() => boards.rename({ name: board.name, title: board.title })) },
    { title: 'Copy where it is', icon: 'link', run: () => canvas.oncopy(board.place) },
  ])
}

// strip says over the canvas what is wrong with the board, and what an AI just did to it.
function strip() {
  const { board } = studio
  if (studio.past) return pastLine(studio)
  if (board.problem) return html`<div class="strip" role="status"><fd-lamp state="red" decorative></fd-lamp><span>${board.problem}</span></div>`
  if (!studio.placed.length && !studio.areas.length && !theirs.told) {
    return html`<div class="begin">
      <h2>${board.frames.length ? 'Nothing on this page yet' : board.isSystem ? 'The design system has no components yet' : 'The first frame'}</h2>
      ${board.isSystem ? html`<p class="fd-caption">Move one here from a board, by its menu under Assets. Or draw it in a frame, and make it a component.</p>` : nothing}
      <div class="chips">${SCREENS.map((p) => html`<button type="button" class="chip" ?disabled=${studio.readOnly} @click=${() => studio.attempt(() => (newFrame(studio, { x: 0, y: 0, width: p.width, height: p.height, title: board.frames.length ? undefined : 'Home' }), canvas.fit()))}><fd-icon name=${p.icon} size="13"></fd-icon>${p.title}</button>`)}</div>
      <p class="fd-caption">Or press F and draw one.</p>
    </div>`
  }
  return theirs.line()
}

const tools = () => {
  if (!studio.board) return nothing
  const { readOnly } = studio
  return html`<div class="fd-float" role="toolbar" aria-label="Tools">
    ${TOOLS.filter((tool) => !readOnly || /^(move|hand)$/.test(tool.id)).map((tool) => html`<button type="button" class="fd-tool" aria-label=${tool.title} data-tip=${tool.title} data-keys=${tool.keys} aria-pressed=${studio.tool === tool.id} @click=${() => { studio.tool = tool.id; studio.draw() }}><fd-icon name=${tool.icon} size="17"></fd-icon></button>`)}
    <i class="split"></i>
    <button type="button" class="fd-tool zoom" aria-label=${`Zoom, now ${Math.round(canvas.stage.at.zoom * 100)}%`} @click=${(event) => zoom(event.currentTarget)}>${Math.round(canvas.stage.at.zoom * 100)}%</button>
  </div>`
}

const zoom = (at) => forge.menu(at, [...['zoom-in', 'zoom-out', null, 'zoom-real', 'zoom-fit', 'zoom-picked', null].map((id) => id && entryOf(studio, id)), entryOf(studio, 'rulers', { checked: studio.rulers }), entryOf(studio, 'columns', { checked: studio.grids && studio.board.frames.some(gridOf) }), entryOf(studio, 'follow', { checked: studio.follows }), entryOf(studio, 'panes')])

// ---- what the app shows of it: its tab, the keys in the page's header, the palette, what the chat is about

const said = {}
// once hands something to the app when it is not what the app has.
function once(what, value, send) {
  const now = JSON.stringify(value)
  if (said[what] === now) return
  said[what] = now
  send(value).catch(() => {}) // the panel is closing
}

const KEYS = ['undo', 'redo', 'links', 'dark', 'play']
function actions() {
  const { board } = studio
  if (!board) return []
  if (book.at) return ['undo', 'redo'].map((id) => ({ id, title: command(id).title, icon: command(id).icon, disabled: studio.readOnly || !book.nextTurn(id === 'undo') }))
  return [
    ...KEYS.map((id) => {
      const { title, icon, when } = command(id)
      const on = { links: studio.links, dark: studio.scheme === 'dark', play: !!play.at }[id]
      return { id, title, icon, disabled: !when(studio) || (id === 'links' && !!play.at), ...(on !== undefined && { on }), ...(id === 'play' && { label: 'Play' }) }
    }),
    { id: 'run', title: 'Start a run from the board', icon: 'rocket', label: 'Start a run', disabled: studio.readOnly || !board.frames.length, primary: true },
  ]
}

const tell = soon(() => {
  const { board, alone } = studio
  once('title', { title: board?.title ?? null, home: !!board, dirty: studio.unsaved.size > 0, ...(alone && { document: alone.name }) }, forge.panel.set)
  once('actions', { actions: actions() }, forge.panel.actions)
  const more = studio.boards && !studio.readOnly ? [{ id: 'bring', title: board && !board.isSystem ? 'Bring in more screens of your app' : 'Bring in your app' }, ...(board && cameFromApp(board) ? [{ id: 'again', title: 'Bring the app’s screens in again' }] : [])] : []
  const can = book.at ? COMMANDS.filter(({ id }) => /^(undo|redo|dark)$/.test(id)) : board ? [...more, ...COMMANDS.filter((c) => c.icon && c.when(studio))].slice(0, 64) : studio.boards ? [...(studio.readOnly ? [] : [{ id: 'new', title: 'New board' }]), ...more, ...COMMANDS.filter((c) => c.id === 'system' && c.when(studio))] : []
  once('commands', { commands: can.map(({ id, title }) => ({ id, title })) }, forge.commands.set)
  // What is only shown, such as an icon that is pointed at, is not on the board.
  if (!board?.over) once('chat', { chat: 'designer', items: about() }, forge.chat.context)
  keep()
}, 200)

// about is what the person has before them, for the Designer to read with their next message.
const FEW = 3 // things picked that are told one by one; more of them come as one
const MANY = 40 // of those, how many are named: a message has only so much room
function about() {
  const { board } = studio
  if (!board) return []
  const { items, standing, sections } = studio
  const which = board.isSystem ? `The project’s design system (${SYSTEM})` : `The board ${board.name} (${board.place})`
  const where = studio.past ? `An earlier version of the board ${board.name}, “${studio.past.version.title}” of ${saidWhen(studio.past.version.at)}, which can only be looked at,` : which
  const picked = [
    ...sections.map((one) => ({ id: `section ${one.id}`, title: one.title, icon: 'square-dashed', ref: `the section ${one.title}`, text: `It has the frames ${framesIn(board, one).map(({ id }) => id).join(', ') || 'none yet'}.` })),
    ...standing.map((frame) => ({ id: frame.id, title: frame.title || frame.id, icon: 'frame', ref: `the frame ${frame.id}`, text: `${frame.file}, ${frame.width} × ${frame.height}.` })),
    ...items.map(({ frame, page, node, key }) => ({ id: `${frame.id} ${key}`.slice(0, 120), title: nameOf(page, node), icon: 'square-mouse-pointer', ref: `${refOf(page, node)} in the frame ${frame.id} (${frame.file})`, node, page })),
  ]
  const saysOf = ({ node, page, text }) => text ?? outerOf(page, node).slice(0, 900)
  const [first] = picked
  const names = new Set(picked.map(({ title }) => title))
  return [
    { id: 'board', title: board.title, icon: 'pen-tool', text: `${where} is open in Design.${board.system ? ` It uses the project’s design system, ${SYSTEM}.` : ''}` },
    ...(book.at ? [{ id: 'page', ...book.says() }] : []),
    ...(picked.length > FEW
      ? [{ id: 'picked', title: names.size === 1 ? `${picked.length} × ${first.title}` : `${picked.length} things`, icon: first.icon, text: `Picked, ${picked.length} things${picked.length > MANY ? `, of which these are ${MANY}` : ''}:\n${picked.slice(0, MANY).map(({ ref }) => `- ${ref.slice(0, 160)}`).join('\n')}\nThe first of them:\n${saysOf(first)}` }]
      : picked.map((one) => ({ id: one.id, title: one.title, icon: one.icon, text: `Picked: ${one.ref}:\n${saysOf(one)}` }))),
  ]
}

// toAll goes to all boards, which are at the page without a document.
const toAll = () => (studio.alone ? studio.attempt(() => studio.alone.home()) : studio.close())

const run = (id) => {
  studio.editing?.end(true)
  if (id === 'home') return toAll()
  if (id === 'new') return boards.ask()
  if (id === 'bring') return fromApp.open(studio.board && !studio.board.isSystem ? studio.board : null)
  if (id === 'again') return again.open()
  if (id === 'run') return pane.run()
  if (book.at && /^(undo|redo)$/.test(id)) return studio.attempt(() => book.turn(id === 'undo'))
  const found = command(id)
  return found?.when(studio) && studio.attempt(() => found.run(studio))
}
forge.on('panel.action', ({ id }) => run(id))
forge.on('command.run', ({ id }) => run(id))

forge.on('bus.message', ({ topic, data }) => topic === 'done' && !waits() && studio.attempt(() => theirs.take(data)))
const mayShow = ({ project }) => project === studio.project?.id && !!studio.boards && !play.at && !book.at && !theirs.busy
shows(forge, hello, {
  has: (what) => mayShow(what) && studio.board?.name === what.board,
  takes: (what) => mayShow(what) && !studio.alone,
  show: (what) => studio.attempt(() => theirs.show(what)),
})
forge.on('store.changed', ({ key }) => {
  if (!studio.board || key !== studio.board.stepsKey.key) return
  studio.goOnSoon()
  studio.board.loadSteps().then(() => studio.draw(), () => {})
})

// ---- keys, the clipboard and files from outside

const busy = () => !studio.board || !!studio.editing || canvas.chosen.waits || !!play.at || !!book.at || !!document.querySelector('dialog[open]')
// In the panes these keys are the control's that has the focus.
const THEIRS = /^(Shift )?(Tab|Enter|Escape| |Home|End|Arrow\w+)$/

let matches = false // Shift went with the keys that paste: the browser's event does not say it
document.addEventListener('keydown', (event) => {
  matches = chord(event) === command('paste-match').keys
  if (event.defaultPrevented) return
  // While the prototype shows, a key that no control has is for it.
  if (play.at && event.target === document.body) return play.press(event)
  if (book.at && !play.at) return book.press(event)
  if (busy() || (isTyping(event.target) && !undoes(event) && chord(event) !== command('find').keys)) return
  const here = event.target === canvas.el || event.target === document.body
  if (!here && event.key === 'Escape') return canvas.el.focus({ preventScroll: true })
  if (!here && THEIRS.test(chord(event))) return undefined
  // A letter, a digit or Delete pressed in what is open over the page is not for the board.
  if (event.target.closest('fd-popover') && !/^Ctrl /.test(chord(event))) return undefined
  if (press(studio, event)) event.preventDefault()
  return undefined
})

keysBack(canvas.el, [$('left'), $('right'), parts.float])

const clipped = (work) => (event) => {
  if (busy() || isTyping(event.target)) return
  event.preventDefault()
  studio.attempt(() => work(event.clipboardData))
}
document.addEventListener('copy', clipped((data) => copy(studio, data)))
document.addEventListener('cut', clipped((data) => !studio.readOnly && copy(studio, data) && remove(studio)))
document.addEventListener('paste', clipped((data) => !studio.readOnly && paste(studio, data, null, { match: matches })))

$('canvas').addEventListener('dragover', (event) => {
  if (studio.readOnly || !event.dataTransfer.types.includes('Files')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'copy'
  const spot = placeAt(canvas, event)
  studio.gesture = { carries: true, into: spot?.into, line: spot?.line }
  studio.draw('canvas')
})
const left = () => {
  studio.gesture = null
  studio.draw()
}
$('canvas').addEventListener('dragleave', left)
// take keeps the files that were let go of: fonts for every page, pictures as place does it.
function take({ dataTransfer }, place) {
  const fonts = [...dataTransfer.files].filter((file) => FONT.test(file.name))
  const images = pictures(dataTransfer)
  if (fonts.length) {
    studio.attempt(async () => {
      const families = await bringFonts(studio, fonts)
      if (studio.tab !== 'assets') await forge.ui.toast({ title: `${families.join(' and ')} ${families.length > 1 ? 'are' : 'is'} on the board`, description: 'Every page can use it: set text in it under Typeface, or press it among the assets.', lamp: 'green' })
    })
  }
  if (images.length) studio.attempt(() => place(images))
  if (!fonts.length && !images.length) studio.fail(new Error('A board takes pictures and font files'))
}
$('canvas').addEventListener('drop', (event) => {
  event.preventDefault()
  left()
  if (!studio.readOnly) take(event, (files) => placePictures(studio, files, event))
})
// On the pane beside it they are kept for later.
$('left').addEventListener('dragover', (event) => {
  if (studio.readOnly || !studio.board || !event.dataTransfer.types.includes('Files')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'copy'
})
$('left').addEventListener('drop', (event) => {
  if (!event.dataTransfer.files.length) return
  event.preventDefault()
  studio.tab = 'assets'
  studio.draw()
  take(event, (files) => bringPictures(studio, files))
})

// ---- what the page keeps: the board that is open, where the person was on each, and the panes

let beginning = 0 // how many times begin is under way: until it is done, no board is open yet, not none
const keep = () => {
  const { board, project, tab, scheme, rulers, grids, follows } = studio
  if (!project || project.missing || beginning) return
  kept.boards[project.id] = board?.name ?? null
  kept.book = board && book.at ? { board: `${project.id}/${board.name}`, page: book.at, from: book.from } : null
  if (board) kept.picks = { board: `${project.id}/${board.name}`, items: studio.words().slice(0, 20).map(({ frame, element }) => ({ frame, element })) }
  if (board) kept.views = Object.fromEntries([[`${project.id}/${board.name}`, { ...canvas.stage.place, ...(studio.page && { page: studio.page }) }], ...Object.entries(kept.views).filter(([key]) => key !== `${project.id}/${board.name}`)].slice(0, 40))
  once('state', { state: { ...kept, tab, scheme, rulers, grids, follows } }, forge.state.set)
}
const keepSoon = soon(keep, 500)
// setUp is how the page is set up, for one that it opens in a tab. That of a board which is open here, or was, begins at the
// same place, with the same things picked.
studio.setUp = (name) => {
  keep()
  const { tab, scheme, rulers, grids, follows } = studio
  const { left, right, away, views, picks } = kept
  const key = `${studio.project.id}/${name}`
  return { left, right, away, tab, scheme, rulers, grids, follows, ...(views[key] && { views: { [key]: views[key] } }), ...(picks?.board === key && { picks }) }
}
// Who presses something of the app next leaves the page with the pointer, and the page may go with that press.
document.documentElement.addEventListener('pointerleave', keep)
for (const id of ['left', 'right']) {
  const handle = document.querySelector(`fd-handle[for="${id}"]`)
  handle.value = kept[id]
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
Object.assign(studio, { tab: kept.tab in TABS ? kept.tab : 'layers', scheme: kept.scheme === 'dark' ? 'dark' : 'light', rulers: kept.rulers === true, grids: kept.grids !== false, follows: kept.follows !== false })

// ---- which board

// toBoard shows a board, and a thing on it if one is named, beside what a run built of it if that is. In the tab of one board, any
// other opens in a tab too. page is a part of the page of all that it has, which opens over it then, and from is where the person
// came from.
async function toBoard(name, { frame: id = null, file = null, element = null, page = null, from = null, run = null } = {}) {
  const { alone } = studio
  if (alone && !alone.is(name)) {
    if (!alone.on.find(name)) await studio.list() // it was just made: its tab says what it is called
    return page ? openAlone(studio, name, { page }) : alone.other(name)
  }
  play.close()
  if (!page) book.close()
  let back = [] // what was picked when the page was left
  if (studio.board?.name !== name) {
    if (kept.picks?.board === `${studio.project.id}/${name}`) back = kept.picks.items
    if (!(await studio.open(name))) return undefined
    layers.fresh()
    studio.now()
    const place = kept.views[`${studio.project.id}/${name}`]
    if (place?.page) studio.toPage(place.page, { back: false })
    canvas.back(place)
    if (!page) canvas.el.focus({ preventScroll: true })
    code.look().catch(() => {}) // git may be slow, and nobody waits for that
  }
  if (page) return book.show(page, { from })
  const frame = studio.board.frame(id) ?? (file && studio.board.frames.find((one) => one.file === file))
  toThing(frame, element, back)
  if (run) studio.attempt(() => openBuilt(studio, { run, frame }))
  return grant()
}
// toThing picks an element on a frame of the open board and shows it, or without a frame what was picked before, back.
function toThing(frame, element, back) {
  const keyOf = (id, one) => (one && canvas.viewOf(id).find(one)[0]) || null
  if (frame) return studio.pick([{ frame: frame.id, key: keyOf(frame.id, element) }], { show: true })
  const there = back.filter((one) => studio.board.frame(one.frame) && (!one.element || keyOf(one.frame, one.element)))
  if (back.length) studio.pick(there.map((one) => ({ frame: one.frame, key: keyOf(one.frame, one.element) })))
  return undefined
}
const openBoard = (name, where) => studio.attempt(() => toBoard(name, where))
// openBook opens the page of all that a board has. The way back leads to where the person is now.
const openBook = (name, page = 'start') => {
  const { board } = studio
  const from = !board ? { name: null, title: 'All boards' } : board.name === name ? (book.at ? book.from : null) : { name: board.name, title: board.title }
  return openBoard(name, { page, from })
}

// ownTab opens a board in a tab of its own. Pictures that wait for the next one that is opened go along.
const ownTab = (name) =>
  studio.attempt(async () => {
    const put = wish?.project === studio.project?.id ? wish.paths : null
    await openAlone(studio, name, put && { put })
    if (put) wish = null
  })

// wish are pictures of the project that somebody wants on a board, {project, paths}: another page of the app sent them
// here. They go on the one that is open, or on the next that is opened.
let wish = null
async function grant() {
  if (!wish?.paths.length || wish.project !== studio.project?.id) return
  const { paths } = wish
  if (!studio.board) {
    await forge.ui.toast({ title: `Open the board that ${paths.length === 1 ? paths[0].split('/').at(-1) : `the ${paths.length} pictures`} should be on` })
    return
  }
  wish = null
  if (studio.readOnly) throw new Error('The app only reads here')
  const library = await libraryOf(forge)
  const found = paths.map((path) => library.pictures.find((one) => one.path === path)).filter(Boolean)
  if (!found.length) throw new Error(`${paths[0]} is not in the project`)
  await placeTheirs(studio, found)
  if (studio.picked[0]) canvas.show(studio.picked[0])
}

// asked is what the page was opened to show: {board}, with a frame or an element of it, and a {run} that built it; the board that a run's
// {goal} names; the project's boards ({home}), with the form of a new one ({fresh}); or pictures of the project that go on
// the open board ({put}, their paths).
function asked(context) {
  if (!context || !('goal' in context)) return context ?? {}
  const found = boardIn(context.goal)
  return found ? { board: found.board, file: found.files.length === 1 ? found.files[0] : null } : {}
}

async function begin(project, context = null) {
  const { alone } = studio
  const { board = null, home = false, fresh = false, put = null, ...where } = asked(context)
  const wanted = alone?.name ?? board
  if (Array.isArray(put)) wish = { project: project?.id, paths: put.filter((path) => typeof path === 'string').slice(0, 40) }
  if (project?.id === studio.project?.id && studio.boards && !wanted && !home) {
    if (fresh) boards.ask()
    return grant()
  }
  if (project?.id !== studio.project?.id) {
    studio.close()
    studio.boards = null
  }
  studio.project = project ?? null
  // The project may be told again before the board is there: it is the board of this project from now on.
  if (project && (wanted || home)) {
    kept.boards[project.id] = wanted ?? null
    studio.went++
  }
  const { went } = studio
  studio.draw()
  if (!project || project.missing) return
  let stayed // whether the person is still where they were once the boards are read
  let there // the board to open, of those there are
  beginning++
  // Where one is to open, the list of them does not show for a moment before it. The only one that there is opens too.
  studio.opening = kept.boards[project.id] !== null
  try {
    const list = await studio.list()
    await Promise.all([FOLDER, SYSTEM].map((folder) => forge.files.watch({ folder })))
    stayed = went === studio.went
    const own = list.filter((one) => !one.system)
    const name = project.id in kept.boards ? kept.boards[project.id] : own.length === 1 ? own[0].name : null
    there = list.find((one) => one.name === name)
    // The page of all that it has is open again where it was.
    const at = !Object.keys(where).length && kept.book?.board === `${project.id}/${alone?.name ?? name}` ? { page: kept.book.page, from: kept.book.from } : where
    if (stayed && alone) await alone.show(at) // or it says why there is nothing to see
    else if (stayed && there && !there.broken) await openBoard(name, at)
    else if (stayed && home) studio.close()
  } finally {
    if (!--beginning) studio.opening = false
    if (!studio.board) studio.draw()
  }
  keep() // at once: who goes on with a key leaves the page before it would be kept
  if (stayed) await grant()
  if (stayed && fresh) boards.ask()
  if (stayed && wanted && !there && !alone) throw new Error(`There is no board ${wanted}`)
}

forge.on('project.changed', (project) => studio.attempt(() => begin(project)))
// What opens it may have picked another project just before.
forge.on('opened', ({ context }) => studio.attempt(async () => begin(await forge.project.get(), context)))
const follow = () => studio.attempt(() => studio.follow().then(() => (studio.board ? play.draw() : play.close())))
const listSoon = soon(
  () =>
    studio.attempt(async () => {
      await studio.list()
      if (!studio.board && !beginning) await studio.alone?.show() // it may be there again
    }),
  300,
)
forge.on('openers.changed', () => studio.elsewhere.changed())
forge.on('files.changed', ({ folder, paths = [] }) => {
  if (waits()) return
  follow()
  studio.users.changed(folder, paths)
  // The list of boards is read again when one comes, goes or is renamed, and the design system too.
  const isOne = folder === SYSTEM ? /^board\.json$/ : /^[^/]+(\/board\.json)?$/
  if (!studio.board || paths.some((path) => isOne.test(path))) listSoon()
})
// Somebody may have gone on with the code meanwhile, in this window or in their editor.
let codeSeen = 0
const seeCode = () => {
  if (Date.now() - codeSeen < 15_000) return
  codeSeen = Date.now()
  code.look(true).catch(() => {})
}
window.addEventListener('focus', seeCode)
forge.on('visible.changed', (now) => {
  ;({ visible } = now)
  if (visible) seeCode()
  if (!visible || !studio.alone) return
  follow()
  listSoon()
})
cameLast(forge, hello, (last) => studio.here(last), 'picked')
studio.draw()
await studio.attempt(async () => begin(await forge.project.get(), hello.context))
Object.assign(window, { studio, theirs, openBoard }) // for the pass that drives the app in a browser
