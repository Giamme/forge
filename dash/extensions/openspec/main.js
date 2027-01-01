// The page of the OpenSpec extension: the open changes and where each stands, the specs, and what was archived. read/ knows
// what the files say, desk/ what follows from them, from forge's runs and from git, and view/ draws it.
import { forge } from './~kit/forge-kit.js'
import { render } from './~kit/html.js'
import { Desk } from './desk/desk.js'
import { standText } from './desk/told.js'
import { clip } from './desk/words.js'
import { calledBy } from './read/change.js'
import { changePane } from './view/change.js'
import { openHelp } from './view/help.js'
import { Growing } from './view/growing.js'
import { firstIn, focusOn, isTyping, Place } from './view/keys.js'
import { listPane, SECTIONS } from './view/list.js'
import { News, soon } from './view/news.js'
import { oldPane } from './view/old.js'
import { Page, readingOf } from './view/page.js'
import { Press } from './view/press.js'
import { specPane } from './view/spec.js'
import { broken, nothingHere, nothingOpen, strip } from './view/state.js'
import { Telling } from './view/telling.js'
import { begunPane } from './view/writer.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
const kept = (await forge.state.get()).state ?? {}
const CALM = 600 // ms that the files of a change lie still before OpenSpec looks at it

const desk = new Desk(forge, { draw: () => draw() })
const page = new Page({ forge, desk, kept: kept.page, readOnly: hello.read_only, draw: (after) => draw(after), keep: () => keepSoon() })
page.help = openHelp
// While the page archives a change, it looks itself at what that wrote.
const news = new News(forge, desk, { mine: () => !!page.archiving })
const telling = new Telling(forge, page) // the panel beside it

// ---- drawing

const place = new Place()
// paneOf is where the keyboard goes when nothing is left of what had it: the list, or the field over it while nothing is in
// it; or what is read, or the first key beside it.
const paneOf = () => ($('left').contains(place.within) ? ($('rows') ?? $('find')?.querySelector('input')) : (readingOf() ?? firstIn($('pane'))))
addEventListener('focus', () => place.mend(paneOf()))

let drawing = false
let afters = []
const pressed = new Press()
// draw has the page drawn once, however many ask in one go, and not while the mouse is down on something; after is done
// when it stands.
function draw(after) {
  if (after) afters.push(after)
  if (drawing) return
  drawing = true
  pressed.over(() => {
    drawing = false
    const isOther = now()
    const all = afters
    afters = []
    // A field is as high as its words only right after it came onto the page (the kit's fd-words). And who loses the
    // keyboard gets it back only where nothing else has it by now: on its way there the page would scroll.
    queueMicrotask(() => {
      all.forEach((one) => one())
      place.mend(paneOf(), isOther)
    })
  })
}

const PANES = { change: changePane, begun: begunPane, spec: specPane, old: oldPane }
const growing = new Growing(page)
const readingPane = () => (page.thing ? PANES[page.shown.kind](page, page.thing) : nothingOpen(page))

// drawPart draws a part of the page. One that cannot be drawn says so in its place, and the rest goes on.
function drawPart(part, el) {
  try {
    render(part(page), el)
  } catch (error) {
    reportError(error)
    render(broken(page, error), el)
  }
}

// now draws it, and says whether something else is open than before.
let last = ''
function now() {
  page.settle()
  let isOther = false
  const whole = nothingHere(page)
  $('app').hidden = whole !== null
  $('nothing').hidden = whole === null
  render(whole, $('nothing'))
  render(whole === null ? strip(page) : null, $('strip'))
  if (whole === null) {
    drawPart(listPane, $('left'))
    growing.before()
    drawPart(readingPane, $('pane'))
    // What is opened begins at its top, or at the requirement that it was opened for.
    const { shown, tab } = page
    const at = shown ? `${shown.kind} ${shown.name ?? shown.id ?? shown.folder ?? shown.talk} ${tab}` : page.section
    isOther = at !== last && !page.isNamed
    if (isOther) {
      for (const el of document.querySelectorAll('#reading, #pane > .void')) el.scrollTop = 0
      document.querySelector('.tabs > [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      if (last) arrive($('pane'))
    }
    page.putMarks()
    last = at
    growing.after()
    toWanted()
    askSoon()
  }
  tell()
  return isOther
}

// arrive has what was opened come in softly. The app says how long, which is no time at all for who wants less motion.
const arrive = (el) => el.animate?.({ opacity: [0.35, 1] }, { duration: parseFloat(getComputedStyle(el).getPropertyValue('--fd-motion-base')) || 0, easing: 'ease-out' })

// toWanted brings the requirement into sight that somebody came for, once it stands on the page, and marks it a moment.
function toWanted() {
  const el = page.wanted && [...document.querySelectorAll('.req')].find(({ dataset }) => dataset.requirement === page.wanted)
  if (!el) return
  page.wanted = null
  el.scrollIntoView({ block: 'start' })
  el.toggleAttribute('data-found', true)
  setTimeout(() => el.removeAttribute('data-found'), 1600)
}

// ---- what OpenSpec says of the change that is open: asked once its files lie still, and only while somebody looks

let asks = 0
function askSoon() {
  const { shown, thing: change } = page
  clearTimeout(asks)
  if (!news.visible || shown?.kind !== 'change' || desk.command.missing || desk.command.of(change.name, desk.stampOf(change))) return
  asks = setTimeout(() => news.visible && desk.changes.get(change.name) === change && desk.ask(change), CALM)
}

// ---- what the app shows of it: its tab, the keys in the page's header, the palette, what the chat is about

const told = {}
function once(what, value, send) {
  const text = JSON.stringify(value)
  if (told[what] === text) return
  told[what] = text
  send(value).catch(() => {}) // the page is closing
}

// keepPlace notes where the person is: the list that shows, and what is open in which project.
function keepPlace() {
  const { section, shown, tab } = page
  if (desk.project && shown) Object.assign(kept, { section, at: { project: desk.project.id, shown, tab } })
}
const keepSoon = soon(() => {
  keepPlace()
  once('state', { state: { ...kept, page: page.kept } }, forge.state.set)
}, 400)

const open = () => (page.shown?.kind === 'change' ? page.thing : null)
const main = () => open() && page.mainKey(open())
const run = () => (page.shown?.kind === 'change' ? open() && desk.stand(open()).run : page.shown?.kind === 'old' ? page.thing && desk.runsOf(page.thing.name)[0] : null)
const COMMANDS = {
  new: { title: 'New change', icon: 'plus', when: () => desk.ready && !desk.missing && !page.readOnly, does: () => page.create() },
  undo: { title: () => `Undo: ${page.undoes.title}`, when: () => !page.readOnly && !!page.undoes, does: () => page.turnBack() },
  redo: { title: () => `Redo: ${page.redoes.title}`, when: () => !page.readOnly && !!page.redoes, does: () => page.turnBack({ forth: true }) },
  comment: { title: 'Say something about the marked words', when: () => !!page.spot, does: () => page.comment() },
  comments: { title: 'Show the comments', when: () => !!open(), does: () => page.openList(null) },
  hand: { title: 'Change it by hand', when: () => page.canType && !page.types && page.tab !== 'tests', does: () => page.editAt() },
  add: { title: 'Add a requirement', when: () => page.canType && !page.types, does: () => page.addOne() },
  file: { title: 'Show the file itself', when: () => !!open(), does: () => page.openFile() },
  refresh: { title: 'Read it again', icon: 'refresh-cw', when: () => !!desk.project, does: () => page.refresh() },
  changes: { title: 'Show the open changes', when: () => desk.ready && !desk.missing, does: () => page.show('changes') },
  specs: { title: 'Show the specs', when: () => desk.ready && !desk.missing, does: () => page.show('specs') },
  archive: { title: 'Show the archived changes', when: () => desk.ready && !desk.missing, does: () => page.show('archive') },
  next: { title: () => main()?.title, icon: () => main()?.icon, when: () => !!main() && !main().disabled, does: () => main().press() },
  run: { title: 'Open its run', when: () => !!run(), does: () => page.openRun(run()) },
  after: { title: () => ({ since: 'Show what is different since your comments', what: page.tab === 'what' ? 'Show what changes' : 'Show it as it is', after: 'Show how it will read' })[page.next], when: () => !!open() && page.ways.length > 1, does: () => page.turnTo(page.next) },
}
const wordOf = (value) => (typeof value === 'function' ? value() : value)

const tell = soon(() => {
  const { title } = page
  once('title', { title: title && clip(title, 40) }, forge.panel.set)
  if (desk.ready && page.canWrite) page.tellChat()
  if (desk.ready && news.visible) telling.tell()
  once('commands', { commands: Object.entries(COMMANDS).filter(([, one]) => one.when()).map(([id, { title: said }]) => ({ id, title: wordOf(said) })) }, forge.commands.set)
  keepSoon()
}, 120)

// The app shows an entry of the palette a moment longer than the page can do it.
forge.on('command.run', ({ id }) => COMMANDS[id]?.when() && COMMANDS[id].does())

// An AI asks what the person has before them, or brings something there (ai/screen.js). While they write, it does not.
forge.on('bus.message', async ({ topic, data }) => {
  if (data?.project !== desk.project?.id || !news.visible || !desk.ready) return
  if (topic === 'page') return telling.hear(data)
  const answer = (more) => forge.bus.send({ topic: 'here', data: { ask: data.ask, ...more } }).catch(() => {})
  if (topic === 'where') answer({ words: whereNow() })
  if (topic !== 'show') return
  const isBusy = document.hasFocus() && isTyping(document.activeElement)
  answer({ shown: !isBusy })
  if (!isBusy) goTo(data.what)
})

// whereNow is that in words: what is open, which of its requirements stands before them, and the words that they marked.
function whereNow() {
  const { shown, thing, section, tab } = page
  if (desk.missing) return 'The OpenSpec page is open, and the project has no specs yet.'
  if (!thing) return `The OpenSpec page is open at ${{ changes: 'the open changes', specs: 'the specs', archive: 'the archive' }[section]}, with nothing in it.`
  const what = { begun: () => `a new change that they asked for, and that has no name yet: ${thing.words.slice(0, 400)}`, change: () => `the change ${thing.name} (“${thing.title}”), in openspec/changes/${thing.name}: ${standText(desk.stand(thing))}`, spec: () => `the spec ${thing.id}, in openspec/specs/${thing.id}/spec.md`, old: () => `the archived change ${thing.name}, in openspec/changes/archive/${thing.folder}` }[shown.kind]()
  const top = readingOf()?.getBoundingClientRect().top ?? 0
  const [near] = tab === 'what' ? [...document.querySelectorAll('.req')].filter((el) => el.getBoundingClientRect().bottom > top + 40) : []
  const marked = String(getSelection()).trim()
  const { typed } = page
  return [
    `Before the person is ${what}`,
    tab !== 'what' && `They are at its ${tab}.`,
    near && !typed && `The requirement at the top of the page is “${near.dataset.requirement}”.`,
    typed && `They ${typed.says} now, and have not saved it. As they have it so far:\n${typed.text.slice(0, 6000)}`,
    marked && `They marked these words:\n${marked.slice(0, 3000)}`,
  ].filter(Boolean).join('\n')
}

// ---- keys

// inTurn goes to the next requirement, or to the one before, from the one that stands at the top or has the keyboard.
function inTurn(by) {
  const all = [...document.querySelectorAll('.req')]
  if (!all.length) return
  const top = readingOf().getBoundingClientRect().top
  const own = all.indexOf(document.activeElement?.closest('.req'))
  const at = own >= 0 ? own : by > 0 ? all.findLastIndex((el) => el.getBoundingClientRect().top < top + 8) : all.findIndex((el) => el.getBoundingClientRect().top >= top - 8)
  const one = all[Math.max(0, Math.min(all.length - 1, at + by))]
  one.scrollIntoView({ block: 'start' })
  one.focus({ preventScroll: true })
}
const KEYS = {
  '/': () => $('find')?.querySelector('input').focus(),
  1: () => page.show('changes'),
  2: () => page.show('specs'),
  3: () => page.show('archive'),
  j: () => page.step(1),
  k: () => page.step(-1),
  '[': () => page.turnTab(-1),
  ']': () => page.turnTab(1),
  n: () => inTurn(1),
  p: () => inTurn(-1),
  c: () => COMMANDS.after.when() && COMMANDS.after.does(),
  b: () => COMMANDS.next.when() && COMMANDS.next.does(),
  o: () => COMMANDS.run.when() && COMMANDS.run.does(),
  r: () => page.refresh(),
  w: () => COMMANDS.new.when() && COMMANDS.new.does(),
  m: () => page.mark(),
  e: () => page.editAt(),
  '?': () => page.help(),
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || !desk.ready || desk.missing || document.querySelector('dialog[open]')) return
  if (event.target.closest?.('#by-hand')) return // letters there are for a field
  if (event.altKey && event.key === 'ArrowLeft' && !isTyping(event.target)) {
    event.preventDefault()
    return page.back()
  }
  const isBack = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'z' && !isTyping(event.target)
  if (isBack) {
    event.preventDefault()
    const command = COMMANDS[event.shiftKey ? 'redo' : 'undo']
    return command.when() && command.does()
  }
  if (page.walks(event)) return event.preventDefault()
  if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return undefined
  // Enter goes from the list to what is read, and Escape back.
  if (event.key === 'Escape' && $('pane').contains(event.target)) return page.focus('rows')
  const does = KEYS[event.key]
  if (!does) return undefined
  event.preventDefault()
  return does()
})

// ---- the panes

const handle = document.querySelector('fd-handle')
if (kept.left) handle.value = kept.left
handle.addEventListener('change', ({ detail }) => {
  kept.left = detail.value
  keepSoon()
})
const paneKey = document.querySelector('fd-pane-key')
paneKey.toggleAttribute('closed', !!kept.away)
paneKey.addEventListener('change', () => {
  kept.away = paneKey.hasAttribute('closed')
  keepSoon()
})
document.addEventListener('keydown', (event) => {
  if (!event.ctrlKey || event.key !== '\\') return
  event.preventDefault()
  paneKey.set(!paneKey.open)
})
// Where the list lies over the page, it goes away once somebody has picked from it: that is what they want to read.
const putAway = () => {
  if (!paneKey.over) return
  paneKey.set(false)
  focusOn(readingOf())
}
$('left').addEventListener('click', ({ target }) => target.closest('#rows .row') && putAway())
$('left').addEventListener('keydown', ({ key, target }) => key === 'Enter' && target.id === 'rows' && putAway())

// ---- which project, and what of it

const isText = (value) => typeof value === 'string' && !!value

// goTo opens what the page was opened for: {change, tab, requirement}, {spec, requirement}, {old: folder}, {show: a list} or
// {run}, of which it shows the change. It answers whether there was something to open.
function goTo(context) {
  if (!context || typeof context !== 'object') return false
  const { change, spec, old, show, run: key, tab = 'what', requirement = null } = context
  const about = isText(key) && desk.ties.runs.find((one) => one.key === key)
  const name = isText(change) ? change : about ? desk.ties.nameOf(about) : null
  if (isText(spec) && desk.specs.has(spec)) page.open({ kind: 'spec', id: spec }, { requirement })
  else if (isText(old) && desk.past.some(({ folder }) => folder === old)) page.open({ kind: 'old', folder: old }, { tab, requirement })
  else if (name && desk.changes.has(name)) page.open({ kind: 'change', name }, { tab, requirement })
  else if (name && desk.past.some((one) => one.name === name)) page.open({ kind: 'old', folder: desk.past.find((one) => one.name === name).folder }, { tab, requirement })
  else if (show in SECTIONS) page.show(show)
  else {
    const what = name ?? (isText(spec) ? spec : isText(old) ? old : null)
    if (what) forge.ui.toast({ title: `${clip(calledBy(what), 120)} is not here any more`, lamp: 'off' }).catch(() => {})
    return false
  }
  return true
}

// begin takes up the project of the app, and goes where the page was opened for.
let start = null // the reading of the project that is taken up
async function begin(project, context = null) {
  if (project?.id !== desk.project?.id || !!project?.missing !== !!desk.project?.missing) {
    keepPlace()
    start = desk.begin(project).then(page.readSteps)
    page.clear()
    page.section = kept.section in SECTIONS ? kept.section : 'changes'
    if (project && !context && kept.at?.project === project.id && kept.at.shown?.kind in PANES) Object.assign(page, { shown: kept.at.shown, tab: kept.at.tab ?? 'what' })
  }
  await start
  if (context && desk.project?.id === project?.id) goTo(context)
  else page.reopen()
  draw()
}

forge.on('project.changed', (project) => begin(project))
forge.on('opened', async ({ context }) => begin(await forge.project.get(), context))

// ---- what the Writer is at, and what was written: the background page and other windows add to it

forge.on('store.changed', async ({ key }) => {
  if (key === 'writer') await desk.writer.read().then(() => desk.turned(), () => {})
  if (key === 'steps') await page.readSteps()
  if (key === 'sent') await desk.sent.read().then(() => desk.turned(), () => {})
  if (key === 'drafts') await desk.drafts.read().then(draw, () => {})
})
forge.on('chat.changed', async (news) => {
  if (news.project !== desk.project?.root) return
  await start
  await page.heard(news)
})
// The words that are marked in what is read go along with a message, and somebody can say something about them. That is for
// once the mouse is up.
let isDown = false
const seeMarked = soon(() => {
  if (isDown) return
  const marked = getSelection()
  const text = marked.isCollapsed ? '' : String(marked).trim()
  const inIt = text && $('reading')?.contains(marked.anchorNode)
  page.marked = inIt ? { text, of: marked.anchorNode.parentElement?.closest('.req')?.dataset.requirement ?? '' } : null
  page.sees()
  tell()
}, 120)
document.addEventListener('selectionchange', seeMarked)
addEventListener('pointerdown', ({ button }) => {
  isDown = button === 0
  page.walk = null
}, { capture: true })
for (const up of ['pointerup', 'pointercancel', 'blur']) {
  addEventListener(up, () => {
    isDown = false
    seeMarked()
  }, { capture: true })
}
// A press on a comment, or on its words, shows it in the list; one beside it lets go of it.
document.addEventListener('click', ({ target }) => {
  const on = target.closest?.('.pin, mark[data-n]')
  if (on && (on.matches('.pin') || getSelection().isCollapsed)) page.openList(Number(on.dataset.n ?? on.textContent))
  else if (page.at !== null && $('reading')?.contains(target) && !on) page.letGo()
})

// How long a run works grows while somebody looks.
setInterval(() => news.visible && [...desk.changes.values()].some((change) => desk.stand(change).word === 'Being built') && desk.turned(), 5000)

draw()
const meetMap = () =>
  forge.ui.openers({ extension: 'architecture', panel: 'map' }).then(({ openers }) => {
    page.hasMap = openers.length > 0
    draw()
  }, () => {})
meetMap()
forge.on('openers.changed', meetMap)
await begin(await forge.project.get(), hello.context)
Object.assign(window, { page, desk }) // for the pass that drives the app in a browser
