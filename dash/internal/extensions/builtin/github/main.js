// The page of the GitHub extension: the project's pull requests, issues and milestones, and the one that is read.
// hub/ knows what gh says and how it hangs together, view/ draws it, ai/ and background.js answer the harnesses.
import { forge } from './~kit/forge-kit.js'
import { html, render } from './~kit/html.js'
import { Desk } from './hub/desk.js'
import { isTyped, told } from './hub/draft.js'
import { restOf } from './hub/gh.js'
import { bare } from './hub/hidden.js'
import { keptOf } from './hub/kept.js'
import { Looked } from './hub/looked.js'
import { Pictures } from './hub/pictures.js'
import { pullsOfRuns } from './hub/marks.js'
import { openThreads } from './hub/talk.js'
import { stateWord } from './hub/shapes.js'
import { Ticks } from './hub/ticks.js'
import { findingLine, issueFrom } from './hub/ties.js'
import { clip, firstLine } from './hub/words.js'
import { openHelp } from './view/help.js'
import { readingPane } from './view/item.js'
import { firstIn, isTyping, Place } from './view/keys.js'
import { listPane } from './view/list.js'
import { reviewBox } from './view/merge.js'
import { CHAT, Page, readingOf } from './view/page.js'
import { Picker } from './view/picker.js'
import { Press } from './view/press.js'
import { broken, nothingHere, strip } from './view/state.js'
import { Names } from './view/write.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
const OF_PANEL = { prs: 'pr', issues: 'issue' }
const kept = (await forge.state.get()).state ?? {}
const EVERY = { 'every minute': 60_000, 'every 5 minutes': 300_000 }

const desk = new Desk(forge, { readOnly: hello.read_only, draw: () => draw() })
const pictures = new Pictures(forge, desk, { on: hello.settings.pictures !== false })
const page = new Page({ forge, desk, pictures, picker: new Picker($('picker')), names: null, looked: new Looked(forge.store), ticks: new Ticks(forge.store), review: $('review-panel'), kept: kept.page, draw: (after) => draw(after), keep: () => keepSoon(), seen: () => visible })
page.names = new Names(page, $('names'))
page.help = openHelp

let visible = true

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
  const { repo, shown, trouble } = desk
  const whole = !!trouble && (!repo || trouble.kind === 'unpicked' || trouble.kind === 'folder')
  $('app').hidden = whole
  $('nothing').hidden = !whole
  render(whole ? nothingHere(page) : null, $('nothing'))
  render(whole ? null : strip(page), $('strip'))
  if (!whole) {
    drawPart(listPane, $('left'))
    drawPart(readingPane, $('pane'))
    page.near.watch(document.querySelector('.board > .files[data-many]'))
    const item = desk.item()
    if (page.reviewPanel.opened && item?.kind === 'pr') render(reviewBox(page, item), page.reviewPanel)
    // What is opened begins at its top.
    const at = shown ? `${shown.kind ?? shown.form} ${shown.number} ${desk.tab}` : 'home'
    if (at !== last) {
      for (const el of document.querySelectorAll('#pane, #reading, .board')) el.scrollTop = 0
      document.querySelector('.tabs > [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      if (last) arrive($('pane'))
    }
    place.mend(paneOf(), at !== last)
    last = at
    looks(item)
  }
  tell()
}

// arrive has what was opened come in softly. The app says how long, which is no time at all for who wants less motion.
const arrive = (el) => el.animate?.({ opacity: [0.35, 1] }, { duration: parseFloat(getComputedStyle(el).getPropertyValue('--fd-motion-base')) || 0, easing: 'ease-out' })

// looks notes what the person has before them, so that what happens to it later is news.
function looks(item) {
  if (!item) page.looked.leave()
  else if (visible && item.kind !== 'milestone' && desk.stateOf(item).whole && page.looked.look(item)) draw()
}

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

// keepPlace notes where the person is: the list that shows, the order of each, and what is open in which project.
function keepPlace() {
  const { picked: section, shown, tab, lists, project } = desk
  if (!project || project.missing) return
  const orders = Object.fromEntries(Object.entries(lists).map(([kind, { sort, group }]) => [kind, { sort, group }]))
  Object.assign(kept, { section, orders, at: { project: project.id, shown: shown?.form ? null : shown, tab } })
}

const keepSoon = soon(() => {
  keepPlace()
  once('state', { state: { ...kept, page: page.kept } }, forge.state.set)
}, 400)

const COMMANDS = {
  refresh: { title: 'Refresh', icon: 'refresh-cw', when: () => !!desk.project, run: () => desk.refresh() },
  issue: { title: 'New issue', icon: 'circle-dot', when: () => !!desk.repo?.issues && !desk.locked, run: () => page.open({ form: 'issue' }) },
  pull: { title: 'New pull request', icon: 'git-pull-request-create', when: () => !!desk.repo?.writes && !desk.locked, run: () => page.open({ form: 'pull' }) },
  milestone: { title: 'New milestone', icon: 'milestone', when: () => !!desk.repo?.writes && !desk.locked, run: () => page.open({ form: 'milestone' }) },
  home: { title: 'Show the overview', icon: 'layout-dashboard', when: () => !!desk.repo && !!desk.shown, run: () => page.open(null) },
  prs: { title: 'Show the pull requests', when: () => !!desk.repo, run: () => page.show('pr') },
  issues: { title: 'Show the issues', when: () => !!desk.repo?.issues, run: () => page.show('issue') },
  milestones: { title: 'Show the milestones', when: () => !!desk.repo, run: () => page.show('milestone') },
  changes: { title: 'Show the changes', when: () => desk.shown?.kind === 'pr', run: () => page.tab('changes') },
  checks: { title: 'Show the checks', when: () => desk.shown?.kind === 'pr', run: () => page.tab('checks') },
  browser: { title: 'Open it on GitHub', when: () => !!desk.repo, run: () => page.visit(desk.item()?.url ?? desk.repo.url) },
  chat: { title: 'Ask the maintainer', icon: 'bot', when: () => !!desk.project, run: () => page.ask('') },
}

const FORMS = { issue: 'New issue', pull: 'New pull request', milestone: 'New milestone' }
const tell = soon(() => {
  const item = desk.item()
  once('title', { title: item ? clip(item.kind === 'milestone' ? item.title : `#${item.number} ${item.title}`, 120) : (FORMS[desk.shown?.form] ?? null), home: !!desk.shown }, forge.panel.set)
  const key = (id, more) => ({ id, title: COMMANDS[id].title, icon: COMMANDS[id].icon, disabled: !COMMANDS[id].when(), ...more })
  const anew = ['issue', 'pull', 'milestone'].filter((id) => COMMANDS[id].when()).map((id) => key(id))
  once('actions', { actions: desk.repo ? [key('home', { on: !desk.shown, disabled: false }), key('chat', { label: 'Ask' }), ...(anew.length ? [{ id: 'new', title: 'New', icon: 'plus', label: 'New', primary: true, menu: anew }] : [])] : [] }, forge.panel.actions)
  once('commands', { commands: Object.entries(COMMANDS).filter(([, one]) => one.when()).map(([id, { title }]) => ({ id, title })) }, forge.commands.set)
  once('chat', { chat: CHAT, items: about(item).map((one) => ({ ...one, title: clip(bare(one.title), 200), text: bare(one.text) })) }, forge.chat.context)
  keepSoon()
}, 120)

// about is what the person has before them, for the maintainer to read with their next message.
function about(item) {
  const { repo, shown, me } = desk
  if (!repo) return []
  const where = [{ id: 'repo', title: repo.slug, icon: 'folder-git-2', text: `The GitHub page shows the repository ${repo.slug}.${me ? ` The person is signed in as ${me}.` : ''}` }]
  if (shown?.form === 'issue' || shown?.form === 'pull') {
    const noun = shown.form === 'issue' ? 'issue' : 'pull request'
    return [...where, { id: 'form', title: `The new ${noun}`, icon: 'pencil', text: `The person is writing a new ${noun}, not sent yet.\n${told({ title: '', ...desk.drafts.get(shown.form) })}`.slice(0, 2500) }]
  }
  if (!item) return where
  if (item.kind === 'milestone') return [...where, { id: 'item', title: item.title, icon: 'milestone', text: `Before the person: the milestone ${item.number}, "${item.title}". ${item.done} of ${item.done + item.open} done.` }]
  const noun = item.kind === 'pr' ? 'pull request' : 'issue'
  const parts = [{ id: 'item', title: `#${item.number}`, icon: item.kind === 'pr' ? 'git-pull-request' : 'circle-dot', text: `Before the person: the ${noun} #${item.number}, "${item.title}", by ${item.author}. It is ${stateWord(item)}.${item.kind === 'pr' ? ` Its branch is ${item.head}, into ${item.base}. Conversations still open on its lines: ${openThreads(item).length}.` : ''}` }]
  if (page.file && desk.tab === 'changes') parts.push({ id: 'file', title: page.file.split('/').at(-1), icon: 'file-diff', text: `The person looks at the changes of ${page.file}.` })
  if (desk.hasDraft(item)) parts.push({ id: 'draft', title: 'What is not sent', icon: 'pencil', text: `Written here and not sent yet.\n${told(desk.draftOf(item))}`.slice(0, 2500) })
  return [...where, ...parts]
}

// whereNow is the same for an AI that asks for it: what is open, and the words the person picked in it.
function whereNow() {
  const parts = about(desk.item()).filter(({ id }) => id !== 'draft').map(({ text }) => text)
  const picked = String(getSelection()).trim()
  return [parts.join(' ') || 'The GitHub page is open, but shows no repository.', desk.repo && !desk.shown && 'They are at its overview.', picked && `They picked these words:\n${picked.slice(0, 2000)}`].filter(Boolean).join('\n')
}

// The app shows a key or an entry of the palette a moment longer than the page can do it.
const runs = (id) => COMMANDS[id]?.when() && COMMANDS[id].run()
forge.on('panel.action', ({ id, item }) => runs(item ?? id))
forge.on('command.run', ({ id }) => runs(id))

// ---- keys

const TABS = ['talk', 'changes', 'checks', 'commits']
const turn = (by) => {
  if (desk.shown?.kind !== 'pr') return
  page.tab(TABS[(TABS.indexOf(desk.tab) + by + TABS.length) % TABS.length])
}
const KEYS = {
  '/': () => $('find')?.querySelector('input').focus(),
  1: () => page.show('pr'),
  2: () => desk.repo?.issues && page.show('issue'),
  3: () => page.show('milestone'),
  j: () => page.step(1),
  k: () => page.step(-1),
  '[': () => turn(-1),
  ']': () => turn(1),
  t: () => desk.shown?.kind === 'pr' && desk.tab === 'changes' && page.pickFile(desk.changes(desk.item(), page.sha).files),
  n: () => page.turnTo(1),
  p: () => page.turnTo(-1),
  v: () => desk.shown?.kind === 'pr' && desk.tab === 'changes' && page.seeNext(),
  l: () => page.change('labels'),
  a: () => page.change('people'),
  m: () => page.change('milestone'),
  q: () => page.change('reviewers'),
  o: () => COMMANDS.browser.run(),
  r: () => desk.refresh(),
  c: () => COMMANDS.issue.when() && COMMANDS.issue.run(),
  h: () => page.open(null),
  '?': () => page.help(),
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || !desk.repo || document.querySelector('dialog[open]')) return
  if (event.altKey && event.key === 'ArrowLeft') {
    event.preventDefault()
    return page.back()
  }
  if (event.key === 'Escape' && document.querySelector('[data-writes]') && !isTyping(event.target) && !isTyped(page.writing)) return page.write(null)
  if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return undefined
  // Enter goes from the list to what is read, and Escape back.
  if (event.key === 'Escape' && $('pane').contains(event.target) && !page.panel) return page.focus('rows')
  const does = KEYS[event.key]
  if (!does) return undefined
  event.preventDefault()
  return does()
})
document.addEventListener('reference', (event) => page.followed(event))
document.addEventListener('picture', ({ detail }) => page.visit(detail.address))

// ---- the panes

const SLIM = 640 // px of the reading pane, below which lines stand in one column
new ResizeObserver(([{ contentRect }]) => {
  const slim = contentRect.width > 0 && contentRect.width < SLIM
  if (slim === !!page.slim) return
  page.slim = slim
  draw()
}).observe($('pane'))

const handle = document.querySelector('fd-handle')
handle.value = kept.left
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

// goTo opens what the page was opened for: {pr, tab, file, line, side}, {issue}, {milestone}, {number}, the pull request
// of a branch ({branch, base, goal}), a form with something in it ({newIssue: {…}}, {newPull: {…}}, {form}), or a row of
// the app's own: a run, a finding. A person who goes elsewhere while something is read for it stays there.
const goTo = (context) => lead(context).catch((error) => desk.fail(error, 'It did not open'))
async function lead(context) {
  if (!context || typeof context !== 'object') return undefined
  const number = (key) => (Number.isInteger(Number(context[key])) && Number(context[key]) > 0 ? Number(context[key]) : null)
  const [pr, issue, milestone, any, line] = ['pr', 'issue', 'milestone', 'number', 'line'].map(number)
  if (typeof context.finding === 'string' && context.finding) return ofFinding(context)
  if (typeof context.run === 'string' && context.run) return ofRun(context)
  if (pr) {
    const [one, file] = [{ kind: 'pr', number: pr }, typeof context.file === 'string' && context.file]
    await page.open(one, { tab: file ? 'changes' : TABS.includes(context.tab) ? context.tab : 'talk' })
    if (!desk.isShown(one)) return undefined
    if (file) page.toLine({ path: file, side: context.side === 'old' ? 'old' : 'new', line })
    if (context.review) page.whenThere('#review-key', (el) => page.openReview(el))
    return undefined
  }
  if (issue) return page.open({ kind: 'issue', number: issue })
  if (milestone) return page.open({ kind: 'milestone', number: milestone })
  if (any) return page.openNumber(any)
  if (typeof context.branch === 'string' && context.branch) return ofBranch(context)
  if (context.section in desk.lists) return page.show(context.section)
  if (Object.hasOwn(FORMS, context.form)) return page.open({ form: context.form })
  const [key, form] = [['newIssue', 'issue'], ['newPull', 'pull']].find(([name]) => context[name] && typeof context[name] === 'object') ?? []
  return key && page.begin(form, Object.fromEntries(Object.entries(context[key]).filter(([name, value]) => /^(title|body|branch|base)$/.test(name) && typeof value === 'string')))
}

// openPull opens the pull request of a run or of a branch. Where there is none, otherwise says what to do.
async function openPull(row, otherwise) {
  const { shown } = desk
  const [pull] = await pullsOfRuns({ calm: async () => desk.repo, list: (kind, { state = 'open' } = {}) => desk.page(kind, state) }, [row])
  if (desk.shown !== shown) return undefined
  return pull ? page.open(pull) : otherwise()
}

// ofRun opens the pull request with a run's work, or begins one. base is the branch the project was on, which may have
// one already.
const ofRun = ({ branch, base, goal }) => openPull({ branch, base }, () => branch && ofBranch({ branch, goal }))

// ofBranch opens the pull request of a branch, or begins one into base.
const ofBranch = ({ branch, base, goal }) =>
  openPull({ branch }, () => page.begin('pull', { branch, ...(typeof base === 'string' && base && { base }), title: clip(firstLine(String(goal ?? '')), 200), body: '' }))

// ofFinding opens the issue that a finding was filed as, or begins one that forge will know again.
async function ofFinding({ finding, title, severity, file }) {
  const filed = (await keptOf(forge.store, 'filed'))?.[finding]
  if (filed) return page.open({ kind: 'issue', number: filed })
  return page.begin('issue', { ...issueFrom({ title, severity, file }, (path, line) => `${desk.repo.url}/blob/${desk.repo.base}/${path}${line ? `#L${line}` : ''}`), finding, mark: findingLine(finding) })
}

let start = null // the reading of the project that is taken up
async function begin(project, context = null) {
  let place = null // where the person was in it last time
  let going = null
  // arrive opens what the page was opened for, or else that place, once: as soon as the repository is known, which may be
  // from last time, before GitHub has answered.
  const arrive = () => (going ??= !desk.repo ? null : context ? goTo(context) : place && !desk.shown ? page.open(place.shown, { back: false, tab: place.tab }) : null)
  if (project?.id !== desk.project?.id || !!project?.missing !== !!desk.project?.missing) {
    keepPlace()
    page.clear()
    page.flags.clear()
    if (project && kept.at?.project === project.id && kept.at.shown?.kind in desk.lists) place = kept.at
    const own = Promise.all([page.ticks.begin(project), page.looked.begin(project)])
    start = desk.begin(project, () => own.then(arrive))
    desk.section = OF_PANEL[hello.panel] ?? (kept.section in desk.lists ? kept.section : 'pr')
    for (const [kind, order] of Object.entries(kept.orders ?? {})) Object.assign(desk.lists[kind] ?? {}, order)
    await Promise.all([start, own])
  } else if (!desk.repo) await start
  await arrive()
}

forge.on('project.changed', (project) => begin(project))
forge.on('opened', async ({ context }) => begin(await forge.project.get(), context))
forge.on('settings.changed', ({ settings }) => {
  pictures.on = settings.pictures !== false
  every = settings.every
})
// What was written, ticked or looked at in another window of the page is so here too.
const HEARD = { drafts: () => desk.drafts.heard(), seen: () => page.ticks.heard().then(() => draw()), looked: () => page.looked.heard().then(() => draw()) }
forge.on('store.changed', ({ key }) => HEARD[key]?.())

// The background page asks for an AI what the person has before them, and shows them what it wrote. What they are
// typing stays where it is: they get a notice instead, with a key that opens the rest.
forge.on('bus.message', async ({ topic, data }) => {
  if (data?.project !== desk.project?.id || !visible || !desk.repo) return
  const answer = (more) => forge.bus.send({ topic: 'here', data: { ask: data.ask, ...more } }).catch(() => {})
  if (topic === 'where') answer({ words: whereNow() })
  else if (topic === 'show') {
    const busy = document.hasFocus() && isTyping(document.activeElement)
    answer({ shown: !busy })
    if (busy) return
    await desk.drafts.heard()
    await goTo(data)
  }
})

// ---- news, while somebody looks

let every = hello.settings.every
let behind = false // something was changed while nobody looked
const anew = () => {
  behind = !visible
  if (visible) desk.refresh()
}
const stale = () => every in EVERY && desk.project && !desk.busy && Date.now() - Math.max(desk.at, desk.tried) > Math.max(EVERY[every], restOf(desk.trouble))
const look = () => {
  if (!visible || !stale()) return
  desk.gh.forget()
  desk.look()
  if (desk.shown?.kind) desk.load(desk.shown, { again: true })
}
setInterval(look, 10_000)
addEventListener('online', () => visible && desk.trouble && desk.refresh())
forge.on('visible.changed', (now_) => {
  visible = now_.visible
  if (behind) anew()
  else look()
  if (visible) draw()
})
forge.on('runs.changed', () => desk.followRuns().catch(() => {}))
// Another tab, a run's page or an AI changed something. After its own change the page has read it again by itself.
forge.on('action.ended', ({ action, project }) => project === desk.project?.root && action !== desk.acting && anew())

draw()
// What of it another extension can show: a check in CI, a change on the Architecture map.
const meetOthers = () => {
  for (const [extension, panel] of [['ci', 'ci'], ['architecture', 'map']]) {
    forge.ui.openers({ extension, panel }).then(({ openers }) => {
      page.others[extension] = openers.length > 0
      draw()
    }, () => {})
  }
}
meetOthers()
forge.on('openers.changed', meetOthers)
forge.runs.follow({}).catch(() => {}) // runs.changed comes from here on
await begin(await forge.project.get(), hello.context)
Object.assign(window, { page, desk, html }) // for the pass that drives the app in a browser
