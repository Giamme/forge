// The page of the CI extension: which branches pass, what runs now, why something failed, and the workflows. hub/ knows
// what gh says and what a log means, view/ draws it, ai/ and background.js answer the harnesses.
import { chord } from './~kit/controls.js'
import { forge } from './~kit/forge-kit.js'
import { html, render } from './~kit/html.js'
import { Desk } from './hub/desk.js'
import { restOf } from './hub/gh.js'
import { bare } from './hub/hidden.js'
import { calledOf } from './hub/past.js'
import { nameOf } from './hub/shapes.js'
import { branchesOf, workOf } from './hub/ties.js'
import { clip } from './hub/words.js'
import { saysNow } from './view/about.js'
import { branchPane } from './view/branch.js'
import { cachesPane } from './view/caches.js'
import { flowPane, TABS as FLOW_TABS } from './view/flow.js'
import { openHelp } from './view/help.js'
import { homePane } from './view/home.js'
import { firstIn, isTyping, Place } from './view/keys.js'
import { listPane, TITLES } from './view/list.js'
import { CHAT, Page, readingOf } from './view/page.js'
import { Picker } from './view/picker.js'
import { Press } from './view/press.js'
import { runPane, TABS as RUN_TABS } from './view/run.js'
import { Starter } from './view/start.js'
import { broken, nothingHere, strip } from './view/state.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
const kept = (await forge.state.get()).state ?? {}
const EVERY = { 'every minute': 60_000, 'every 5 minutes': 300_000 }
const [LIVELY, WATCHED] = [20_000, 9000] // while something runs: how often the list is read, and the run that is open
const onRun = hello.panel === 'runs' // the tab on the page of one of forge's runs, which is about that run's branch

const desk = new Desk(forge, { readOnly: hello.read_only, draw: () => draw() })
const page = new Page({ forge, desk, picker: new Picker($('picker')), kept: kept.page, draw: (after) => draw(after), keep: () => keepSoon() })
page.starter = new Starter(page, $('start'))
page.help = openHelp

// ---- drawing

const place = new Place()
// paneOf is where the keyboard goes when nothing is left of what had it: the list, or the field over it while nothing is in
// it; or what is read, or the first key beside it where it could not be read. It is null while that is on its way.
const paneOf = () => {
  if ($('left').contains(place.within)) return $('rows') ?? $('find')?.querySelector('input')
  return readingOf() ?? ($('pane').querySelector('.wait') ? null : firstIn($('pane')))
}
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

const PANES = { branch: ({ name }) => branchPane(page, name), run: () => runPane(page), flow: ({ id }) => flowPane(page, id), caches: () => cachesPane(page) }
const readingPane = () => (desk.shown && desk.repo ? PANES[desk.shown.kind](desk.shown) : homePane(page))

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
  const { repo, shown, trouble, tab } = desk
  const whole = !!trouble && (!repo || trouble.kind === 'unpicked' || trouble.kind === 'folder')
  $('app').hidden = whole
  $('nothing').hidden = !whole
  render(whole ? nothingHere(page) : null, $('nothing'))
  render(whole ? null : strip(page), $('strip'))
  if (!whole) {
    drawPart(listPane, $('left'))
    drawPart(readingPane, $('pane'))
    page.starter.draw()
    // What is opened begins at its top.
    const at = shown ? `${shown.kind} ${shown.id ?? shown.name ?? ''} ${shown.attempt ?? ''} ${tab}` : 'home'
    if (at !== last) {
      for (const el of document.querySelectorAll('#pane, #reading, .home, .alone')) el.scrollTop = 0
      document.querySelector('.tabs > [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      if (last) arrive($('pane'))
    }
    place.mend(paneOf(), at !== last)
    last = at
  }
  tell()
}

// arrive has what was opened come in softly. The app says how long, which is no time at all for who wants less motion.
const arrive = (el) => el.animate?.({ opacity: [0.35, 1] }, { duration: parseFloat(getComputedStyle(el).getPropertyValue('--fd-motion-base')) || 0, easing: 'ease-out' })

// ---- what the app shows of it: its tab, the keys in the page's header, the palette, what the chat is about

const said = {}
function once(what, value, send) {
  const text = JSON.stringify(value)
  if (said[what] === text) return
  said[what] = text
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
  const { section, shown, tab, project } = desk
  if (project) Object.assign(kept, { section, at: { project: project.id, shown, tab } })
}

const keepSoon = soon(() => {
  keepPlace()
  once('state', { state: { ...kept, page: page.kept } }, forge.state.set)
}, 400)

const run = () => (desk.shown?.kind === 'run' ? desk.run(desk.shown.id) : null)
const flow = () => (desk.shown?.kind === 'flow' ? desk.flow(desk.shown.id) : null)
// shownAt is where GitHub shows what is open here.
function shownAt() {
  const { shown, repo } = desk
  if (shown?.kind === 'branch') return `${repo.url}/actions?query=${encodeURIComponent(`branch:${shown.name}`)}`
  if (shown?.kind === 'caches') return `${repo.url}/actions/caches`
  return run()?.url ?? (flow() && (flow().own ? `${repo.url}/actions/workflows/${flow().file}` : flow().url)) ?? `${repo.url}/actions`
}
const COMMANDS = {
  refresh: { title: 'Refresh', icon: 'refresh-cw', when: () => !!desk.project, does: () => desk.refresh() },
  start: { title: 'Start a workflow', icon: 'play', when: () => desk.may, does: () => page.startMenu($('left').querySelector('.fd-pane-head'), flow()) },
  home: { title: 'Show the overview', icon: 'layout-dashboard', when: () => !!desk.repo && !!desk.shown, does: () => page.open(null) },
  branches: { title: 'Show the branches', when: () => !!desk.repo, does: () => page.show('branches') },
  runs: { title: 'Show the runs', when: () => !!desk.repo, does: () => page.show('runs') },
  flows: { title: 'Show the workflows', when: () => !!desk.repo, does: () => page.show('flows') },
  here: { title: 'Show the checks of my branch', when: () => !!desk.repo && !!desk.local?.here, does: () => page.open({ kind: 'branch', name: desk.local.here }) },
  main: { title: 'Show the checks of the main branch', when: () => !!desk.repo, does: () => page.open({ kind: 'branch', name: desk.repo.base }) },
  log: { title: 'Show the log', when: () => !!run(), does: () => page.tab('log') },
  caches: { title: 'Show the caches', when: () => !!desk.repo, does: () => page.open({ kind: 'caches' }) },
  browser: { title: 'Open it on GitHub', when: () => !!desk.repo, does: () => page.visit(shownAt()) },
  chat: { title: 'Ask the Mechanic', icon: 'bot', when: () => !!desk.project, does: () => page.ask('') },
}

const tell = soon(() => {
  const { shown } = desk
  const bad = desk.branch(onRun ? itsBranch : desk.repo?.base)?.bad.length ?? 0
  const title = !shown || (onRun && isIts(shown)) ? null : shown.kind === 'branch' ? calledOf(shown.name) : shown.kind === 'caches' ? 'Caches' : run() ? nameOf(run()) : (flow()?.name ?? null)
  once('title', { title: title && clip(title, 40), home: !!title, badge: bad && !title ? String(bad) : null }, forge.panel.set)
  const key = (id, more) => ({ id, title: COMMANDS[id].title, icon: COMMANDS[id].icon, disabled: !COMMANDS[id].when(), ...more })
  once('actions', { actions: desk.repo ? [key('home', { on: !shown, disabled: false }), key('chat', { label: 'Ask' }), ...(desk.may ? [key('start', { label: 'Start' })] : [])] : [] }, forge.panel.actions)
  once('commands', { commands: Object.entries(COMMANDS).filter(([, one]) => one.when()).map(([id, one]) => ({ id, title: one.title })) }, forge.commands.set)
  once('chat', { chat: CHAT, items: saysNow(page).map((one) => ({ ...one, title: bare(one.title), text: bare(one.text) })) }, forge.chat.context)
  keepSoon()
}, 120)

// The app shows a key or an entry of the palette a moment longer than the page can do it.
const runs = (id) => COMMANDS[id]?.when() && COMMANDS[id].does()
forge.on('panel.action', ({ id, item }) => runs(item ?? id))
forge.on('command.run', ({ id }) => runs(id))

// ---- keys

const inLog = () => desk.shown?.kind === 'run' && desk.tab === 'log'
const turn = (by) => desk.shown && ['run', 'flow'].includes(desk.shown.kind) && page.turn(by, desk.shown.kind === 'run' ? RUN_TABS : FLOW_TABS)
// inTurn goes to the next place where a log went wrong, or to the next reason a run failed for.
function inTurn(by) {
  if (inLog()) return page.view?.toWrong(by)
  const all = [...document.querySelectorAll('.whys > .why')]
  const at = all.indexOf(document.activeElement?.closest('.why'))
  const one = all[Math.max(0, Math.min(all.length - 1, at + by))]
  one?.scrollIntoView({ block: 'nearest' })
  return one?.querySelector('footer button')?.focus({ preventScroll: true })
}
const KEYS = {
  '/': () => (inLog() ? $('find-in-log') : $('find'))?.querySelector('input').focus(),
  1: () => page.show('branches'),
  2: () => page.show('runs'),
  3: () => page.show('flows'),
  j: () => page.step(1),
  k: () => page.step(-1),
  '[': () => turn(-1),
  ']': () => turn(1),
  l: () => run() && page.tab('log'),
  a: () => page.askNow(),
  m: () => page.mendNow(),
  o: () => page.visit(shownAt()),
  n: () => inTurn(1),
  p: () => inTurn(-1),
  f: () => inLog() && page.foldAll(),
  r: () => desk.refresh(),
  h: () => page.open(null),
  '?': () => page.help(),
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || !desk.repo || document.querySelector('dialog[open]')) return
  if (event.altKey && event.key === 'ArrowLeft') {
    event.preventDefault()
    return page.back()
  }
  // A log is drawn where it is in sight: only its own search finds the rest.
  if (chord(event) === 'Ctrl F' && inLog()) {
    event.preventDefault()
    return KEYS['/']()
  }
  if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return undefined
  // Enter goes from the list to what is read, and Escape back.
  if (event.key === 'Escape' && $('pane').contains(event.target) && !page.picker.el.opened) return page.focus('rows')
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
paneKey.toggleAttribute('closed', kept.away ?? onRun)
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

const isNumber = (value) => /^\d{1,20}$/.test(String(value ?? ''))

page.goTo = (context) => goTo(context).catch((error) => desk.fail(error))

// goTo opens what the page was opened for: {run, attempt, job, step, line}, {branch}, {workflow}, or a row of the app's
// own: one of forge's runs, {run, branch, base, goal}. It answers whether there was something to open.
async function goTo(context) {
  if (!context || typeof context !== 'object') return false
  const { run: id, attempt, job, step, line, to, branch, workflow, tab } = context
  if (isNumber(job)) return toJob(id, Number(attempt) || undefined, String(job), { step: Number(step) || undefined, line: Number(line) || undefined, to: Number(to) || undefined })
  if (isNumber(id)) page.open({ kind: 'run', id: String(id) }, { tab: tab ?? 'sum' })
  else if (typeof id === 'string' && id) return ofForge(context)
  else if (typeof branch === 'string' && branch) page.open({ kind: 'branch', name: branch })
  else if (workflow) {
    const own = desk.flows?.find((one) => one.id === String(workflow) || one.file === workflow || one.name === workflow)
    page.open(own ? { kind: 'flow', id: own.id } : null)
    if (!own) page.show('flows')
  } else return false
  return true
}

// toJob shows a job of a run in its log, or its run's summary when no line is given. A person who went elsewhere while
// that was read is left there.
async function toJob(id, attempt, job, where) {
  if (!isNumber(id)) return false
  const there = { kind: 'run', id: String(id) }
  page.open(there)
  if (!desk.run(id)) await desk.one(String(id)).work
  const newest = desk.run(id)
  if (!newest || !desk.isShown(there)) return true // the page says why it could not be read
  if (attempt && attempt !== newest.attempt) page.attempt(newest, attempt)
  const entry = desk.attempt(newest, attempt)
  await entry.work
  const jobs = entry.value && desk.jobs(entry.value)
  await jobs?.work
  const found = jobs?.value?.find((one) => one.id === job)
  if (found && desk.isShown(there)) page.toLog(entry.value, found, where)
  return true
}

// branchOfRun is the branch the checks of one of forge's runs are of: that of its own work, or the one the project was
// on. The main branch is the last to be taken, for it is everybody's.
function branchOfRun({ run: key, branch, base }) {
  const own = desk.own.find((one) => one.key === key)
  const names = branchesOf({ work: branch || (own && workOf(own)), base: base ?? own?.repo_branch }, desk.repo.base)
  return names.find((one) => desk.branch(one)?.runs.length) ?? (own?.repo_branch === desk.repo.base ? desk.repo.base : names.at(-1))
}

// ofForge opens the checks of one of forge's runs.
function ofForge(run) {
  const name = branchOfRun(run)
  if (name) page.open({ kind: 'branch', name })
  return !!name
}

// ofItsRun has the tab on a run's page show the checks of that run, unless the person has gone on from there.
let itsBranch = null
const isIts = (shown) => shown?.kind === 'branch' && shown.name === itsBranch
async function ofItsRun() {
  const { run } = await forge.scope.get()
  const name = run && desk.repo && branchOfRun({ run })
  if (!name || (desk.shown && !isIts(desk.shown))) return
  itsBranch = name
  page.began = name === workOf(desk.own.find(({ key }) => key === run) ?? {}) ? null : name
  page.open({ kind: 'branch', name }, { back: false })
}

// begin takes up the project of the app, and goes where the page was opened for. Where the repository is not known yet, or
// the workflow that was asked for, it goes there once it is.
let start = null // the reading of the project that is taken up
async function begin(project, context = null) {
  const isKnown = () => !!desk.repo && !(context?.workflow && !desk.flows)
  const arrive = () => (!desk.repo ? null : context ? page.goTo(context) : onRun ? ofItsRun() : null)
  if (project?.id !== desk.project?.id || !!project?.missing !== !!desk.project?.missing) {
    keepPlace()
    page.clear()
    itsBranch = null
    let arrived = false // by what was kept, before GitHub has answered
    start = desk.begin(project, () => {
      arrived = isKnown()
      if (arrived) arrive()
    })
    desk.section = hello.panel === 'workflows' ? 'flows' : kept.section in TITLES ? kept.section : 'branches'
    if (project && !context && !onRun && kept.at?.project === project.id && kept.at.shown?.kind in PANES) desk.open(kept.at.shown, { tab: kept.at.tab, back: false, list: false })
    await start
    if (arrived && !onRun) return
  } else if (!isKnown()) await start
  await arrive()
}

forge.on('project.changed', (project) => begin(project))
if (onRun) {
  forge.on('scope.changed', () => {
    desk.trail = []
    desk.open(null, { back: false })
    return ofItsRun()
  })
}
forge.on('opened', async ({ context }) => begin(await forge.project.get(), context))
forge.on('settings.changed', ({ settings }) => (every = settings.every))
forge.on('store.changed', ({ key }) => (key === 'causes' || key === 'followed') && desk.heard(key))

// The background page asks for an AI what the person has before them, and shows them what it points at. What they are
// typing stays where it is: they get a notice instead, with a key that opens the rest.
forge.on('bus.message', async ({ topic, data }) => {
  if (data?.project !== desk.project?.id || !visible || !desk.repo) return
  const answer = (more) => forge.bus.send({ topic: 'here', data: { ask: data.ask, ...more } }).catch(() => {})
  if (topic === 'where') answer({ words: whereNow() })
  else if (topic === 'show') {
    const busy = document.hasFocus() && isTyping(document.activeElement)
    answer({ shown: !busy })
    if (!busy) await goTo(data)
  }
})

// whereNow is what the person has before them, for an AI that asks: what is open, and the words or lines they picked.
function whereNow() {
  const parts = saysNow(page).map(({ text }) => text)
  const marked = String(getSelection()).trim()
  return [parts.join('\n') || 'The CI page is open, but shows no repository.', desk.repo && !desk.shown && 'They are at its overview.', marked && `They marked these words:\n${marked.slice(0, 3000)}`].filter(Boolean).join('\n')
}

// ---- news, while somebody looks

let every = hello.settings.every
let visible = true
let behind = false // something was changed while nobody looked
const anew = () => {
  behind = !visible
  if (visible) desk.anew()
}
const lively = () => desk.runs.some(({ state }) => state.live)
let watched = 0
const look = () => {
  if (!visible || !(every in EVERY) || !desk.project || !desk.repo) return
  if (desk.shown?.kind === 'run' && !desk.trouble && Date.now() - watched > WATCHED) {
    watched = Date.now()
    desk.watch()
  }
  if (desk.busy || Date.now() - Math.max(desk.at, desk.tried) < Math.max(lively() ? LIVELY : EVERY[every], restOf(desk.trouble))) return
  desk.look()
}
setInterval(look, 3000)
addEventListener('online', () => visible && desk.trouble && desk.refresh())
// The bars of what runs grow while somebody looks.
setInterval(() => visible && lively() && draw(), 5000)
forge.on('visible.changed', (is) => {
  visible = is.visible
  if (behind) anew()
  else look()
})
forge.on('runs.changed', () => desk.followRuns().catch(() => {}))
// Another tab, a run's page or an AI changed something. After its own change the page has read it again by itself.
forge.on('action.ended', ({ action, project }) => project === desk.project?.root && action !== desk.acting && anew())

draw()
const meetGitHub = () =>
  forge.ui.openers({ extension: 'github', panel: 'github' }).then(({ openers }) => {
    page.github = openers.length > 0
    draw()
  }, () => {})
meetGitHub()
forge.on('openers.changed', meetGitHub)
forge.runs.follow({}).catch(() => {}) // runs.changed comes from here on
await begin(await forge.project.get(), hello.context)
Object.assign(window, { page, desk, html }) // for the pass that drives the app in a browser
