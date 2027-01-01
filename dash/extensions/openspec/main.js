// The page of the OpenSpec extension: the open changes and where each stands, the specs, and what was archived. read/ knows
// what the files say, desk/ what follows from them, from forge's runs and from git, and view/ draws it.
import { forge } from './~kit/forge-kit.js'
import { render } from './~kit/html.js'
import { Desk } from './desk/desk.js'
import { clip } from './desk/words.js'
import { calledBy } from './read/change.js'
import { changePane } from './view/change.js'
import { openHelp } from './view/help.js'
import { firstIn, isTyping, Place } from './view/keys.js'
import { listPane, SECTIONS } from './view/list.js'
import { oldPane } from './view/old.js'
import { Page, readingOf } from './view/page.js'
import { Press } from './view/press.js'
import { specPane } from './view/spec.js'
import { broken, nothingHere, nothingOpen, strip } from './view/state.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
const kept = (await forge.state.get()).state ?? {}
const GIT = 20_000 // ms between two looks at git: nothing says that somebody committed, or went to another branch
const CALM = 600 // ms that the files of a change lie still before OpenSpec looks at it

const desk = new Desk(forge, { draw: () => draw() })
const page = new Page({ forge, desk, kept: kept.page, readOnly: hello.read_only, draw: (after) => draw(after), keep: () => keepSoon() })
page.help = openHelp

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
    now()
    const all = afters
    afters = []
    for (const one of all) one()
  })
}

const PANES = { change: changePane, spec: specPane, old: oldPane }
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

let last = ''
function now() {
  page.settle()
  const whole = nothingHere(page)
  $('app').hidden = whole !== null
  $('nothing').hidden = whole === null
  render(whole, $('nothing'))
  render(whole === null ? strip(page) : null, $('strip'))
  if (whole === null) {
    drawPart(listPane, $('left'))
    drawPart(readingPane, $('pane'))
    // What is opened begins at its top, or at the requirement that it was opened for.
    const { shown, tab } = page
    const at = shown ? `${shown.kind} ${shown.name ?? shown.id ?? shown.folder} ${tab}` : page.section
    if (at !== last) {
      for (const el of document.querySelectorAll('#reading, #pane > .void')) el.scrollTop = 0
      document.querySelector('.tabs > [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      if (last) arrive($('pane'))
    }
    place.mend(paneOf(), at !== last)
    last = at
    toWanted()
    askSoon()
  }
  tell()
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

let visible = true
let asks = 0
function askSoon() {
  const { shown, thing: change } = page
  clearTimeout(asks)
  if (!visible || shown?.kind !== 'change' || desk.command.missing || desk.command.of(change.name, desk.stampOf(change))) return
  asks = setTimeout(() => visible && desk.changes.get(change.name) === change && desk.ask(change), CALM)
}

// ---- what the app shows of it: its tab, the keys in the page's header, the palette, what the chat is about

const told = {}
function once(what, value, send) {
  const text = JSON.stringify(value)
  if (told[what] === text) return
  told[what] = text
  send(value).catch(() => {}) // the page is closing
}

const soon = (work, ms) => {
  let timer = 0
  return () => {
    timer ||= setTimeout(() => {
      timer = 0
      work()
    }, ms)
  }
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
  refresh: { title: 'Read it again', icon: 'refresh-cw', when: () => !!desk.project, does: () => page.refresh() },
  changes: { title: 'Show the open changes', when: () => desk.ready && !desk.missing, does: () => page.show('changes') },
  specs: { title: 'Show the specs', when: () => desk.ready && !desk.missing, does: () => page.show('specs') },
  archive: { title: 'Show the archived changes', when: () => desk.ready && !desk.missing, does: () => page.show('archive') },
  next: { title: () => main()?.title, icon: () => main()?.icon, when: () => !!main() && !main().disabled, does: () => main().press() },
  run: { title: 'Open its run', when: () => !!run(), does: () => page.openRun(run()) },
  after: { title: () => (page.kept.after ? 'Show what changes' : 'Show how it will read'), when: () => !!open(), does: () => page.keep({ after: !page.kept.after }) },
}
const wordOf = (value) => (typeof value === 'function' ? value() : value)

const tell = soon(() => {
  const waits = [...desk.changes.values()].filter((change) => desk.stand(change).group === 'waits').length
  const title = page.title
  once('title', { title: title && clip(title, 40), badge: waits ? String(waits) : null }, forge.panel.set)
  once('commands', { commands: Object.entries(COMMANDS).filter(([, one]) => one.when()).map(([id, { title: said }]) => ({ id, title: wordOf(said) })) }, forge.commands.set)
  keepSoon()
}, 120)

// The app shows an entry of the palette a moment longer than the page can do it.
forge.on('command.run', ({ id }) => COMMANDS[id]?.when() && COMMANDS[id].does())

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
  '?': () => page.help(),
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || !desk.ready || desk.missing || document.querySelector('dialog[open]')) return
  if (event.altKey && event.key === 'ArrowLeft') {
    event.preventDefault()
    return page.back()
  }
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
    page.clear()
    start = desk.begin(project)
    page.section = kept.section in SECTIONS ? kept.section : 'changes'
    if (project && !context && kept.at?.project === project.id && kept.at.shown?.kind in PANES) Object.assign(page, { shown: kept.at.shown, tab: kept.at.tab ?? 'what' })
  }
  await start
  if (context && desk.project?.id === project?.id) goTo(context)
  draw()
}

forge.on('project.changed', (project) => begin(project))
forge.on('opened', async ({ context }) => begin(await forge.project.get(), context))

// ---- news, while somebody looks

let behind = false // something was changed while nobody looked
let looked = Date.now()
const anew = () => {
  behind = !visible
  if (!visible || !desk.project || desk.project.missing) return null
  looked = Date.now()
  page.turn++
  return desk.look()
}
const look = () => visible && document.visibilityState !== 'hidden' && Date.now() - looked > GIT && anew()
setInterval(look, 4000)
addEventListener('focus', () => Date.now() - looked > 2000 && anew())
// How long a run works grows while somebody looks.
setInterval(() => visible && [...desk.changes.values()].some((change) => desk.stand(change).word === 'Being built') && desk.turned(), 5000)
forge.on('visible.changed', (is) => {
  visible = is.visible
  if (behind) anew()
  else look()
})
const filesSoon = soon(anew, 150)
forge.on('files.changed', filesSoon)
forge.on('runs.changed', ({ runs }) => desk.project && !desk.project.missing && desk.ran(runs).catch(() => {}))
forge.on('action.ended', ({ project, action, extension }) => project === desk.project?.root && !(action === 'archive' && !extension && page.archiving) && filesSoon())

draw()
const meetMap = () =>
  forge.ui.openers({ extension: 'architecture', panel: 'map' }).then(({ openers }) => {
    page.hasMap = openers.length > 0
    draw()
  }, () => {})
meetMap()
forge.on('openers.changed', meetMap)
forge.files.watch({ folder: 'openspec' }).catch(() => {}) // files.changed comes from here on
forge.runs.follow({}).catch(() => {}) // and runs.changed
await begin(await forge.project.get(), hello.context)
Object.assign(window, { page, desk }) // for the pass that drives the app in a browser
