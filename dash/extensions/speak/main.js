// Speak's page: say something and hear it, write a script line after line, make sounds for the project of it, and have a
// document read aloud. The voices are engine/, what is written doc/, files sound/; what shows and changes them here is
// view/, and the AI's tools are in background.js.
import { chord, isTyping, pressOnce, steady } from './~kit/controls.js'
import { forge } from './~kit/forge-kit.js'
import { html, nothing, render } from './~kit/html.js'
import { isAloud } from './aloud/settings.js'
import { FOLDER, nameOf } from './doc/library.js'
import { copied, empty } from './doc/script.js'
import { spokenLines, titleOf } from './doc/text.js'
import { voiceById } from './engine/voices.js'
import { Aloud } from './view/aloud.js'
import { Home } from './view/home.js'
import { docMenu, lineMenu, pauseMenu, scriptMenu, soundMenu } from './view/menu.js'
import { Page } from './view/page.js'
import { Player } from './view/player.js'
import { Save } from './view/save.js'
import { Another, Saying } from './view/saying.js'
import { Shelf } from './view/shelf.js'
import { soon } from './view/soon.js'
import { Studio } from './view/studio.js'
import { Who } from './view/who.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
const kept = { ...(await forge.state.get()).state } // how the page was left

// ---- the parts of the page

const studio = new Studio(forge, { readOnly: hello.read_only, draw })
const [who, save, another] = [new Who(studio), new Save(studio), new Another(studio)]
// menu opens the app's menu, and says so when what was picked in it did not work.
const menu = (at, entries) => studio.attempt(() => forge.menu(at, entries))

const saveLines = (anchor, ids) => {
  const { doc, heard } = studio
  const some = ids ? heard.filter(({ id }) => ids.includes(id)) : heard
  save.open(anchor, { lines: some, title: some.length === 1 ? titleOf(some[0].text) : doc.script.title || nameOf(doc.path), file: ids ? null : doc.script.file })
}
const page = new Page(studio, $('script'), {
  menu: (at, id, word) => {
    const { picked, script } = studio
    const ids = picked.has(id) ? script.items.map((item) => item.id).filter((one) => picked.has(one)) : [id]
    const point = { x: at.clientX, y: at.clientY }
    menu(at, lineMenu(studio, ids, word?.text, { page, another: (text) => another.open(point, text, script.items.find((item) => item.id === id).who), save: (some) => saveLines(page.itemEl(ids[0]), some) }))
  },
  voice: (anchor, id) => who.open(anchor, studio.picked.has(id) ? [...studio.picked] : [id]),
  pause: (anchor, id) => menu(anchor, pauseMenu(studio, [id])),
})
const player = new Player(studio, $('player'), { save: (anchor) => saveLines(anchor) })
// listen reads a document of the project aloud, at once where the voices are here.
const listen = (path) =>
  studio.attempt(async () => {
    if ((await studio.read(path)) && studio.model.ready) studio.toggle()
  })
const home = new Home(studio, $('home'), {
  save: (anchor) => save.open(anchor, { lines: [studio.draftLine], title: titleOf(studio.draft.text) }),
  script: pressOnce(() =>
    studio.attempt(async () => {
      const { lines, cast } = spokenLines(studio.draft.text, { who: voiceById(studio.draft.voice).name })
      await studio.make({ ...empty(titleOf(studio.draft.text)), items: lines, cast })
      studio.draft.text = ''
      keepSoon()
    }),
  ),
  sound: (at, sound) => menu(at, soundMenu(studio, sound, { hear: (one) => home.hear(one) })),
  listen: (path) => listen(path),
  doc: (at, doc) => menu(at, docMenu(studio, doc, { listen })),
})
const fresh = pressOnce(() =>
  studio.attempt(async () => {
    if (!(await studio.make())) return
    studio.hands = { id: 'title', at: 0 }
    studio.draw()
  }),
)
const shelf = new Shelf(studio, $('left'), {
  fresh,
  home: () => {
    studio.go('home')
    studio.now()
    home.focus()
  },
  script: (at, entry) =>
    menu(at, scriptMenu(studio, entry, {
      rename: async (path) => {
        if (studio.doc?.path !== path) await studio.open(path)
        studio.hands = { id: 'title', at: 0 }
        studio.draw()
      },
    })),
})
const saying = new Saying(studio, $('words'))
const aloud = new Aloud(studio, $('aloud'))

let went = 0
function draw() {
  const { project, place } = studio
  // What was opened over one place is nothing for the next.
  if (went !== studio.went) for (const { el } of [who, save, another]) el.close()
  ;({ went } = studio)
  const app = $('app')
  app.dataset.place = place
  app.toggleAttribute('data-alone', !studio.loaded)
  if (place === 'script') page.draw()
  else if (place === 'words') saying.draw()
  else if (place === 'aloud') aloud.draw()
  else if (project !== undefined) home.draw()
  render(studio.unwritten ? html`<p class="wrong"><fd-lamp state="red" label="It failed"></fd-lamp>${studio.unwritten.message}. What you wrote is kept here, and tried again.</p>` : nothing, $('owed'))
  player.draw()
  shelf.draw()
  who.draw()
  save.draw()
  tell()
  if (studio.speaker.runs) follow()
}

// follow draws what moves for as long as something is heard.
let follows = 0
function follow() {
  follows ||= requestAnimationFrame(() => {
    follows = 0
    if (studio.place === 'script') page.tick()
    else if (studio.place === 'home') home.tick()
    player.tick()
    if (studio.speaker.runs) follow()
  })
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
  const { loaded, reading, locked } = studio
  if (!loaded) return []
  const { undo, redo } = studio.canBack
  return [
    { id: 'undo', title: undo ? `Undo: ${undo.title}` : 'Undo', icon: 'undo', disabled: !undo },
    { id: 'redo', title: redo ? `Redo: ${redo.title}` : 'Redo', icon: 'redo', disabled: !redo },
    ...(reading ? [{ id: 'keep', title: 'Keep it as a script', icon: 'file-plus', label: 'Keep as a script', disabled: locked }] : []),
    { id: 'new', title: 'New script', icon: 'plus', label: 'New script', disabled: locked },
  ]
}

// about is what goes to the Narrator with the person's next message: what they have before them.
function about() {
  const { doc, reading, picked } = studio
  if (reading) return reading.path ? [{ id: 'reading', title: nameOf(reading.path), icon: 'book-open', text: `${reading.path} is being read aloud in Speak.` }] : []
  if (!doc) return []
  const some = doc.script.items.flatMap((item, i) => (picked.has(item.id) ? [{ id: item.id, title: `Line ${i + 1}`, icon: 'text-cursor', text: `Picked: ${i + 1}. ${item.who ? `${item.who}: ` : ''}${item.text.slice(0, 600)}` }] : []))
  return [{ id: 'script', title: doc.script.title || nameOf(doc.path), icon: 'audio-lines', text: `The script ${FOLDER}/${doc.path} is open in Speak.` }, ...some.slice(0, 6)]
}

const COMMANDS = {
  play: { title: 'Play or pause', when: () => studio.model.ready && studio.heard.length, run: () => studio.toggle() },
  save: { title: 'Save the script as a sound', when: () => studio.doc && studio.model.ready && studio.heard.length, run: () => saveLines($('player')) },
  new: { title: 'New script', when: () => !studio.locked, run: fresh },
  say: { title: 'Say something', when: () => studio.place !== 'home', run: () => shelf.on.home() },
}

// before is what the AI's tools take for "this": what the person has open, and what they picked in it, by its number.
function before() {
  const { doc, reading, picked, script } = studio
  if (reading?.path) return { reading: reading.path }
  if (!doc) return null
  const at = picked.size ? null : studio.at
  return { script: doc.path, items: script.items.flatMap(({ id }, i) => (picked.has(id) || id === at ? [i + 1] : [])), ...(at && { at: true }) }
}

const tell = soon(() => {
  const { doc, reading, place, loaded } = studio
  once('title', { title: doc ? doc.script.title || nameOf(doc.path) : reading ? reading.script.title : ({ words: 'Pronunciations', aloud: 'Announcements' }[place] ?? null), home: place !== 'home', dirty: !!studio.unwritten }, forge.panel.set)
  once('actions', { actions: actions() }, forge.panel.actions)
  once('commands', { commands: loaded ? Object.entries(COMMANDS).filter(([, { when }]) => when()).map(([id, { title }]) => ({ id, title })) : [] }, forge.commands.set)
  once('chat', { chat: 'narrator', items: about() }, async (of) => {
    studio.running = (await forge.chat.context(of)).running
  })
  if (loaded) once('picked', before(), (value) => forge.store.set({ key: 'picked', scope: 'project', value }))
  keepSoon()
}, 200)

const did = (id) =>
  studio.attempt(() => {
    if (id === 'undo' || id === 'redo') return studio.back(id === 'undo')
    if (id === 'keep') return studio.keep()
    if (id === 'home') return shelf.on.home()
    return COMMANDS[id]?.when() && COMMANDS[id].run()
  })
forge.on('panel.action', ({ id }) => did(id))
forge.on('command.run', ({ id }) => did(id))

// ---- keys and the clipboard

const KEYS = {
  'Ctrl Z': () => studio.back(),
  'Ctrl Shift Z': () => studio.back(false),
  'Ctrl Y': () => studio.back(false),
}
const THEIRS = /^(Shift )?(Tab|Enter| )$/ // what a key or a link that has the focus does by itself
document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || document.querySelector('fd-popover:popover-open')) return
  const keys = chord(event)
  if (KEYS[keys] && (studio.doc || !isTyping(event.target)) && studio.loaded) {
    event.preventDefault()
    studio.attempt(() => steady(event, KEYS[keys]))
  } else if (!isTyping(event.target) && !(event.target.closest('button, a, [role="slider"]') && (THEIRS.test(keys) || /^Arrow/.test(keys)))) {
    if (studio.place === 'script' ? page.key(keys) : keys === ' ' && studio.place === 'home' && (home.play(), true)) event.preventDefault()
  }
})
const picked = () => (studio.doc && !isTyping(document.activeElement) ? studio.doc.script.items.filter(({ id }) => studio.picked.has(id)) : [])
for (const type of ['copy', 'cut']) {
  document.addEventListener(type, (event) => {
    const some = picked()
    const words = copied(some)
    if (!(words || (some.length && type === 'cut')) || !getSelection().isCollapsed) return
    event.preventDefault()
    if (words) event.clipboardData.setData('text/plain', words) // a line that says nothing leaves what was there
    if (type === 'cut' && !studio.readOnly) page.remove(some.map(({ id }) => id))
  })
}

// ---- what the page keeps: how it was left

const keepSoon = soon(() => once('state', { state: { ...kept, draft: { ...studio.draft, text: studio.draft.text.slice(0, 20_000) }, rate: studio.speaker.rate } }, forge.state.set), 500)
studio.keepSoon = keepSoon
if (kept.draft && voiceById(kept.draft.voice)) studio.draft = kept.draft
studio.speaker.rate = kept.rate ?? 1
const handle = document.querySelector('fd-handle')
handle.value = kept.left
handle.addEventListener('change', ({ detail }) => {
  kept.left = detail.value
  keepSoon()
})
const side = document.querySelector('fd-pane-key')
side.toggleAttribute('closed', !!kept.away)
side.addEventListener('change', () => {
  kept.away = side.hasAttribute('closed')
  keepSoon()
})

// ---- which project

async function begin(project, context = null) {
  // Another project, or this one once its folder is there, if it was not when the page began.
  if (project?.id !== studio.project?.id || studio.project === undefined || (studio.project?.missing && !project.missing)) {
    await studio.start(project ?? null)
    if (project && !project.missing) await forge.files.watch({ folder: '.' })
  }
  if (!studio.loaded) return
  if (context?.file?.startsWith(`${FOLDER}/`) && /\.md$/i.test(context.file)) await studio.open(context.file.slice(FOLDER.length + 1))
  else if (context?.file && /\.(md|txt)$/i.test(context.file)) await studio.read(context.file)
  else if (context?.script) await studio.open(context.script)
  else if (context?.new && !studio.locked) await fresh()
  else if (context?.sound || context?.sounds) {
    studio.go('home')
    studio.now()
    home.show(context.sound)
  }
  else if (context?.text) {
    Object.assign(studio.draft, { text: String(context.text), voice: voiceById(context.voice)?.id ?? studio.draft.voice })
    studio.go('home')
  }
}
forge.on('project.changed', (project) => studio.attempt(() => begin(project)))
forge.on('opened', ({ context }) => studio.attempt(async () => begin(await forge.project.get(), context)))
forge.on('files.changed', () => studio.attempt(() => studio.reload()))
forge.on('models.changed', ({ models }) => studio.model.took(models))
forge.on('chat.changed', ({ chat, running }) => {
  if (chat === 'narrator') studio.running = running
})
forge.on('page.left', () => studio.hush())
// What Forge says by itself waits for what is heard here.
forge.on('bus.message', ({ topic, data }) => topic === 'listens?' && (studio.speaker.runs || studio.tape.element) && forge.bus.send({ topic: 'listens', data }).catch(() => {}))
forge.on('store.changed', (change) => {
  if (isAloud(change)) aloud.load()
  else if (change.key === 'steps' && studio.loaded) studio.steps.load().then(() => studio.draw(), () => {}) // the panel is closing
})

await Promise.all([studio.attempt(async () => begin(await forge.project.get(), hello.context)), studio.attempt(() => studio.model.load()), studio.attempt(() => aloud.load())])
Object.assign(window, { studio, page, home, player }) // for the pass that drives the app in a browser
