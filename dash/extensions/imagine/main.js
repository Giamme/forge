// Imagine's page: words that become pictures, a wall of all that was made, one of them large, and the project's own
// pictures, which get lighter here. The engines are engine/, what was made library/, files for a project pictures/ and how
// things are drawn looks/; what shows and changes them here is view/. Pictures are drawn by background.js, on the page that
// runs unseen, and so are the AI's tools.
import { chord, isTyping } from './~kit/controls.js'
import { forge } from './~kit/forge-kit.js'
import { OWN } from './library/library.js'
import { fileName } from './library/names.js'
import { noteOnly } from './library/wanted.js'
import { fileOf, canvasOf, smallOf } from './pictures/canvas.js'
import { marked } from './pictures/mark.js'
import { Ask } from './view/ask.js'
import { By } from './view/by.js'
import { became, CHANGE } from './view/changed.js'
import { Facts } from './view/facts.js'
import { Left } from './view/left.js'
import { pictureMenu, placedMenu } from './view/menu.js'
import { One } from './view/one.js'
import { Several } from './view/several.js'
import { soon } from './view/soon.js'
import { Studio } from './view/studio.js'
import { canLighten, Wall } from './view/wall.js'

const $ = (id) => document.getElementById(id)
const app = $('app')
const hello = await forge.hello
const kept = { ...(await forge.state.get()).state } // how the page was left

// ---- the parts of the page

const studio = new Studio(forge, { readOnly: hello.read_only, draw })
const several = new Several(studio)
const by = new By(studio)

// menu opens the app's menu, and says so when what was picked in it did not work.
const menu = (at, entries) => studio.attempt(() => forge.menu(at, entries))
const whole = async ({ src }) => (await fetch(src)).blob()

// on is what can be done with a picture, wherever it shows.
const on = {
  copy: (item) =>
    studio.attempt(async () => {
      // The browser wants to have the file promised while the key is still pressed.
      const file = whole(item).then(async (blob) => (blob.type === 'image/png' ? blob : fileOf(await canvasOf({ blob }), 'png')))
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })])
      studio.say('Copied', item.title)
    }),
  save: (item) =>
    studio.attempt(async () => {
      const { drawing, width, height } = item
      const data = await marked(await whole(item), { width, height }, drawing.model)
      const { path } = await forge.ui.save({ name: `${fileName(drawing.words)}.png`, data })
      studio.say('Saved', path)
    }),
  use: (item) => {
    studio.use(item)
    studio.now()
    ask.focus()
  },
  keep: (items, at) => several.open(at ?? $('wall'), items, 'keep'),
  lighter: (items, at) => several.open(at ?? $('wall'), items.filter(canLighten), 'lighter'),
  placed: (event, path, item) => menu(event.currentTarget, placedMenu(studio, path, item)),
}
// more opens the menu of some pictures: where the pointer is, or at an element. What the menu opens stands there too.
const more = (event, items, el = event.type === 'contextmenu' ? null : event.currentTarget) => {
  const at = el ?? { x: event.clientX, y: event.clientY }
  return menu(at, pictureMenu(studio, items, { ...on, keep: (some) => on.keep(some, at), lighter: (some) => on.lighter(some, at) }))
}

const ask = new Ask(studio, $('ask'), {
  by: (anchor) => by.open(anchor),
  better: () => studio.attempt(() => forge.chat.open({ chat: 'director', text: `Draw this for me, and write it out so that it comes out well: ${studio.draft.words.trim()}` })),
})
const wall = new Wall(studio, $('wall'), {
  menu: more,
  keep: (anchor, items) => on.keep(items, anchor),
  lighter: (anchor, items) => on.lighter(items, anchor),
  draft: ({ words, width, height, seed }) => {
    Object.assign(studio.draft, { words, width, height, seed, look: null, shape: null, count: 1 })
    studio.now()
    ask.focus()
    $('all').scrollTo({ top: 0, behavior: 'smooth' })
  },
})
const one = new One(studio, $('one'), { menu: more })
const facts = new Facts(studio, $('right'), on)
const left = new Left(studio, $('left'), () => {
  // Where it lies over the pictures, it goes away once one has said which.
  const key = document.querySelector('fd-pane-key[for="left"]')
  if (key.over) key.set(false)
})

let [went, top] = [0, 0]
function draw() {
  const { loaded, place } = studio
  const open = !!studio.item(studio.one)
  const all = $('all')
  if (went !== studio.went) {
    // What was opened over one place is nothing for the next.
    for (const { el } of [several, by]) el.close()
    if (open && !app.hasAttribute('data-one')) top = all.scrollTop
  }
  app.dataset.place = place
  app.toggleAttribute('data-alone', !loaded)
  const back = !open && app.hasAttribute('data-one')
  app.toggleAttribute('data-one', open)
  if (loaded) {
    ask.draw()
    by.draw()
    left.draw()
    facts.draw()
    if (open) one.draw()
    else wall.draw()
    several.draw()
  }
  if (went !== studio.went) {
    ;({ went } = studio)
    all.scrollTop = back ? top : open ? all.scrollTop : 0
    if (back) wall.list?.focus({ preventScroll: true })
    else if (open) one.view.focus({ preventScroll: true })
  }
  tell()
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

const fresh = () => {
  studio.go('made')
  studio.now()
  ask.focus()
}

function actions() {
  const { loaded, locked } = studio
  if (!loaded) return []
  const { undo, redo } = studio.canBack
  return [
    { id: 'undo', title: undo ? `Undo: ${undo.title}` : 'Undo', icon: 'undo', disabled: !undo || locked },
    { id: 'redo', title: redo ? `Redo: ${redo.title}` : 'Redo', icon: 'redo', disabled: !redo || locked },
    { id: 'new', title: 'New picture', icon: 'plus', label: 'New picture', disabled: locked },
  ]
}

// about is what goes to the Art director with the person's next message: the pictures they have before them.
function textOf({ key, drawing, file, change }) {
  const is = studio.one ? 'open' : 'picked'
  if (drawing) return `The picture ${key} is ${is} in Imagine, drawn from: ${drawing.sent.slice(0, 900)}`
  if (file) return `The project’s picture ${file.path} is ${is} in Imagine.`
  const { path, how, from, to } = change
  return `The picture ${path} is ${is} in Imagine, as a run changed it (${how}). Before: git show ${from}:${change.was ?? path}. After: git show ${to}:${path}. ${became(studio.changed, change)}`
}
const seen = () => (studio.one || studio.picked.size ? studio.chosen.slice(0, 4) : [])
async function about() {
  return Promise.all(
    seen().map(async ({ key, title, drawing, file, change, small }) => ({
      id: key,
      title,
      icon: 'image',
      text: textOf({ key, drawing, file, change }),
      // One that a run changed may not have been read yet, and there are kinds that the browser cannot draw.
      image: small && (await fetch(small).then((one) => one.blob()).then(async (blob) => smallOf(await canvasOf({ blob }), { width: 768, height: 768 })).catch(() => undefined)),
    })),
  )
}

// before is what the AI's tools take for "this": what the person has open, or what they picked. They know no picture that is
// in no file yet: of one that a run changed, they are told the project's own.
const known = (key) => (key?.startsWith(CHANGE) ? key.slice(CHANGE.length) : key)
const before = () => ({ open: known(studio.one), picked: [...studio.picked].slice(0, 50).map(known) })

const COMMANDS = {
  new: { title: 'New picture', when: () => !studio.locked, run: fresh },
  files: { title: 'Pictures of the project', when: () => studio.files, run: () => studio.go('files') },
  heavy: { title: 'Make heavy pictures lighter', when: () => studio.heavies.length, run: () => studio.go('files', { heavy: true }) },
}

const tell = soon(() => {
  const { loaded, orders, project } = studio
  const open = studio.item(studio.one)
  once('title', { title: open?.title ?? null, home: !!open, badge: orders.length || null }, forge.panel.set)
  once('actions', { actions: actions() }, forge.panel.actions)
  once('commands', { commands: loaded ? Object.entries(COMMANDS).filter(([, { when }]) => when()).map(([id, { title }]) => ({ id, title })) : [] }, forge.commands.set)
  once('chat', seen().map(({ key, small }) => [key, small]), async () => forge.chat.context({ chat: 'director', items: await about() }))
  if (loaded) once('picked', { ...before(), project: project?.id }, () => forge.store.set({ key: 'picked', scope: 'global', value: before() }))
  keepSoon()
}, 200)

const did = (id) =>
  studio.attempt(() => {
    if (id === 'undo' || id === 'redo') return studio.back(id === 'undo')
    if (id === 'home') return studio.close()
    return COMMANDS[id]?.when() && COMMANDS[id].run()
  })
forge.on('panel.action', ({ id }) => did(id))
forge.on('command.run', ({ id }) => did(id))

// ---- keys

const pickAll = () => {
  for (const { key } of studio.items) studio.picked.add(key)
  studio.draw()
}
// panes puts both panes away, or brings them back.
const panes = () => {
  const some = [...document.querySelectorAll('fd-pane-key')].filter((key) => key.offsetParent)
  const open = some.some((key) => key.open)
  for (const key of some) if (key.open === open) key.set(!open)
}
const KEYS = {
  'Ctrl \\': panes,
  'Ctrl Z': () => studio.back(),
  'Ctrl Shift Z': () => studio.back(false),
  'Ctrl Y': () => studio.back(false),
  N: fresh,
  S: () => studio.star(studio.chosen.filter(({ drawing }) => drawing)),
  K: () => {
    const some = studio.chosen.filter(({ drawing }) => drawing)
    if (some.length && studio.files && !studio.locked) on.keep(some, $('at') ?? wall.el)
  },
  Delete: () => studio.remove(studio.chosen),
  Backspace: () => studio.remove(studio.chosen),
  'Ctrl A': () => !studio.one && pickAll(),
  'Ctrl C': () => studio.chosen.length === 1 && getSelection().isCollapsed && on.copy(studio.chosen[0]),
}
document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || !studio.loaded || document.querySelector('fd-popover:popover-open') || isTyping(event.target)) return
  const keys = chord(event)
  // What a key or a link that has the focus does by itself stays its own.
  if (/^(Shift )?(Tab|Enter|Space| )$/.test(keys)) return
  if (keys === 'Escape' && !studio.one) {
    if (studio.picked.size) studio.picked.clear()
    else if (studio.place !== 'made') studio.go('made')
    studio.draw()
  } else if (studio.one && one.press(keys)) event.preventDefault()
  else if (KEYS[keys]) {
    event.preventDefault()
    studio.attempt(KEYS[keys])
  }
})

// ---- what the page keeps: how it was left

const keepSoon = soon(() => once('state', { state: { ...kept, draft: studio.draft, sort: studio.sort } }, forge.state.set), 500)
if (kept.draft?.width) Object.assign(studio.draft, kept.draft, { seed: kept.draft.seed ?? null })
for (const side of ['left', 'right']) {
  const handle = document.querySelector(`fd-handle[for="${side}"]`)
  handle.value = kept[side]
  handle.addEventListener('change', ({ detail }) => {
    kept[side] = detail.value
    keepSoon()
  })
  const key = document.querySelector(`fd-pane-key[for="${side}"]`)
  key.toggleAttribute('closed', !!kept[`no_${side}`])
  key.addEventListener('change', () => {
    kept[`no_${side}`] = key.hasAttribute('closed')
    keepSoon()
  })
}

// ---- which project, and what comes from the app

async function begin(project, context = null) {
  // Another project, or this one once its folder is there, if it was not when the page began.
  if (project?.id !== studio.project?.id || studio.project === undefined || (studio.project?.missing && !project.missing)) await studio.start(project ?? null)
  if (context?.run && project) await studio.came(context)
  else if (context?.file) studio.open(context.file)
  else if (context?.picture) {
    await studio.reload(true)
    studio.open(context.picture)
  } else if (context?.words) {
    Object.assign(studio.draft, { words: String(context.words) })
    fresh()
  } else if (context?.new) fresh()
  else if (context?.place) studio.go(context.place)
}
forge.on('project.changed', (project) => studio.attempt(() => begin(project)))
forge.on('opened', ({ context }) => studio.attempt(async () => begin(await forge.project.get(), context)))
forge.on('files.changed', (what) => {
  if (noteOnly(what)) return
  const { folder } = what
  if (folder !== OWN) forge.pieces.changed({ piece: 'pictures' }).catch(() => {}) // it shows nowhere
  studio.attempt(() => studio.reload(folder === OWN))
})
forge.on('runs.changed', soon(() => studio.attempt(() => studio.follows()), 800))
forge.on('models.changed', ({ models }) => studio.model.took(models))
forge.on('local.changed', () => studio.attempt(() => studio.ask()))
forge.on('store.changed', ({ key }) => {
  if (key === 'steps') studio.files?.steps.load().then(() => studio.draw(), () => {}) // the panel is closing
  else if (key === 'looks' || key === 'look') studio.looks.load({ project: !!studio.there }).then(() => studio.draw(), () => {})
})

await Promise.all([studio.attempt(() => studio.model.load()), studio.attempt(async () => begin(await forge.project.get(), hello.context)), studio.attempt(() => studio.load())])
Object.assign(window, { studio, wall, one, ask }) // for the pass that drives the app in a browser
