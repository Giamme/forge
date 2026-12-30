// The page of Architecture: the project as a map between the lists of what is on it and what is known of the thing one
// picked. What the map shows is read and kept by view/studio.js; the parts of the page stand in view/, the model in
// map/, the scanner in read/. The AI's tools are in background.js.
import { isTyping, undoes } from './~kit/controls.js'
import { forge } from './~kit/forge-kit.js'
import { html, nothing, render } from './~kit/html.js'
import { FOLDER, idFor } from './map/book.js'
import { THINGS } from './map/sorts.js'
import { fileOf } from './map/things.js'
import { nameOfEnd } from './map/told.js'
import { spelled } from './read/hidden.js'
import { aboutOf, openNow } from './view/about.js'
import { Arrivals } from './view/arrive.js'
import { Changes } from './view/changes.js'
import { Code } from './view/code.js'
import { chord, command, COMMANDS, press } from './view/commands.js'
import { drawnAt } from './view/dots.js'
import { Findings } from './view/findings.js'
import { nameOf } from './view/film.js'
import { Flows } from './view/flows.js'
import { Forms } from './view/forms.js'
import { startOf } from './view/goal.js'
import { give } from './view/hand.js'
import { openHelp } from './view/help.js'
import { Inspector } from './view/inspector.js'
import { MapView } from './view/map.js'
import { meet } from './view/meet.js'
import { menuOf, saves } from './view/menu.js'
import { legend, strip, tip, tools, wayOf } from './view/over.js'
import { Parts } from './view/parts.js'
import { save } from './view/save.js'
import { Small } from './view/small.js'
import { soon } from './view/soon.js'
import { Specs } from './view/specs.js'
import { Studio } from './view/studio.js'
import { Pins } from './view/talk.js'
import { Theirs } from './view/theirs.js'
import { SHARED, systemsOf } from './system.js'

const $ = (id) => document.getElementById(id)
const hello = await forge.hello
drawnAt(hello.theme)
const kept = { places: {}, ...(await forge.state.get()).state }
// On a run's page the map is about that run alone.
const scoped = hello.panel === 'run'

const studio = new Studio(forge, { readOnly: hello.read_only, paint, view: { ...kept.view, tab: scoped ? 'changes' : (kept.view?.tab ?? 'parts') } })
const map = (studio.map = new MapView($('map'), {
  look: () => studio.look(map.hover?.part ?? studio.pointed ?? null),
  pick: (part, how) => pick(part, how),
  road: (roads) => {
    // Where several run together it is the part they all lead to, or all come from.
    if (roads.length === 1) return studio.pickRoad(roads[0].from, roads[0].to)
    const to = new Set(roads.map((road) => road.to))
    return studio.pick([to.size === 1 ? roads[0].to : roads[0].from])
  },
  hover,
  leave: () => {
    lists.parts.mark(null)
    hush()
  },
  open: (part) => studio.attempt(() => studio.go(part)),
  near: (file) => studio.attempt(() => studio.enter([file], { by: file })),
  menu: (under, event) => studio.menu(under, event),
  lies,
  moved,
}))

// A map that stood up does so again, seen from where one looked last.
if (studio.view.solid) map.stand(kept.camera)

const TABS = scoped ? { changes: 'Changes', parts: 'Parts' } : { parts: 'Parts', changes: 'Changes', health: 'Health', flows: 'Flows', specs: 'Specs' }
const lists = { parts: new Parts(studio, $('parts')), changes: new Changes(studio, $('changes')), health: new Findings(studio, $('health')), flows: new Flows(studio, $('flows')), specs: new Specs(studio, $('specs')) }
const inspector = new Inspector(studio, $('right'))
const code = new Code(studio, $('code'))
const forms = new Forms(studio, $('form'))
const small = new Small(studio, $('small'))
const pins = new Pins(studio, $('pins'))
const arrivals = new Arrivals(studio, { scoped, find: (text) => lists.parts.look(text), say: (...what) => theirs.say(...what) })
const theirs = new Theirs(studio, { go: (context) => arrivals.show(context), fits: (context) => arrivals.fits(context), seen: (ask) => visible && forge.bus.send({ topic: 'seen', data: { ask } }) })
studio.talks.go = (context) => arrivals.show(context)
let visible = true
const sides = [...document.querySelectorAll('fd-pane-key')]

// ---- what the parts of the page ask of each other

Object.assign(studio, {
  pointed: null, // the part a list points at
  over: null, // the part the pointer is on, on the map
  meets: {}, // the app's other extensions that can go on from here
  record: null, // a flow that is being recorded
  // point marks a part on the map while the pointer is on its name in a list.
  point(id) {
    if (studio.pointed === id) return
    studio.pointed = id
    map.draw()
  },
  // go shows a part so that it fills the view, and what is in it: also a file's functions, and the code of one.
  async go(id) {
    // It may have gone from the project while its menu was open.
    if (!studio.atlas?.get(id)) return
    if (!studio.picked.includes(id)) studio.pick([id])
    if (studio.atlas.get(id).kind === 'file' && !studio.atlas.opens(id)) await studio.enter([id], { by: id })
    if (studio.atlas?.get(id)) map.fit(id)
  },
  // read opens the code itself, of a function where it begins.
  read(id) {
    const { kind, path, thing } = studio.atlas.get(id)
    return studio.peek({ path, ...(kind === 'thing' && { line: thing.line }) })
  },
  peek: (what) => studio.attempt(() => code.open(what)),
  along: () => studio.attempt(() => code.along()),
  // room has the map know what of it is free now.
  room: () => room({ fit: false }),
  // sight has the map show some parts in what is left of it, now that something else lies over it, or does no more.
  sight(ids) {
    room({ smooth: true })
    map.reveal(ids)
  },
  menu: (under, at) => studio.atlas && forge.menu(at, menuOf(studio, under)),
  ask: (what, anchor, more) => forms.open(what, anchor, more),
  save: (what) => save(studio, what),
  give: (what) => give(what, (one) => theirs.keep(one)),
  copy: (text) => studio.attempt(() => studio.give({ ready: 'The text is ready', key: 'Copy it', icon: 'copy', run: async () => {
    await forge.ui.copy({ text })
    studio.note('Copied', 'copy')
  } })),
  help: openHelp,
  seek() {
    studio.tab('parts')
    sides[0].set?.(true)
    studio.now()
    lists.parts.focus()
  },
  // tab goes to one of the lists, which may be shut.
  tab(tab) {
    if (!Object.hasOwn(TABS, tab)) return undefined
    if (!sides[0].open) sides[0].set?.(true)
    if (tab !== 'flows') lists.flows.stop()
    if (tab !== 'health') studio.finding = null
    if (tab !== 'specs') studio.requirement = null
    return studio.set({ tab })
  },
  // All that shows goes away; then what stands beside the map comes back, or what is picked over it.
  panes() {
    const open = sides.filter((key) => key.open)
    const beside = sides.filter((key) => !key.over)
    for (const key of open.length ? open : beside.length ? beside : sides.slice(1)) key.set(!open.length)
  },
  // byLayer stands the parts in their layers, where there are some.
  byLayer() {
    if (!studio.view.layers && !studio.book.layers.length) {
      studio.letGo()
      studio.draw()
      return forge.ui.toast({ title: 'This project has no layers yet', description: 'Make them in the pane on the right, or ask the Architect to propose some.' })
    }
    return studio.set({ layers: !studio.view.layers })
  },
  // turn has the map show a system the project belongs to, true for the first of them, or null for the project again.
  turn: (system) => studio.attempt(async () => {
    const found = system === true ? (await systemsOf(forge, studio.project))[0] : system
    if (system && !found) return studio.ask('system')
    await enter(studio.project, found)
    return undefined
  }),
  // note says something over the map for a moment.
  note: (title, icon = 'check') => theirs.say(title, icon),
  tell: (step, word) => step && studio.note(`${word}: ${step.title}`, word === 'Undone' ? 'undo' : 'redo'),
  nameIt() {
    sides[1].set?.(true)
    studio.now()
    $('right').querySelector('input.name')?.select()
  },

  // ---- rules, from what is on the map
  async forbid(from, to) {
    const { value } = await forge.ui.prompt({ title: `${studio.nameOf(from)} never uses ${studio.nameOf(to)}`, text: 'From now on the map shows where the code goes against this, and a run that does is marked.', label: 'Why', placeholder: 'So that it can be tested without', confirm: 'Make it a rule' })
    if (value === null) return
    const id = idFor(`${studio.nameOf(from)} without ${studio.nameOf(to)}`, studio.book.rules)
    await studio.say('Make a rule', [[['rules', id], { id, from: studio.atlas.homeOf(from), never: studio.atlas.homeOf(to), ...(value.trim() && { why: value.trim() }) }]])
  },
  async only(only, to) {
    const { value } = await forge.ui.prompt({ title: `Only ${studio.nameOf(only)} uses ${studio.nameOf(to)}`, text: 'From now on the map shows where other parts do.', label: 'Why', confirm: 'Make it a rule' })
    if (value === null) return
    const id = idFor(`only ${studio.nameOf(only)} ${studio.nameOf(to)}`, studio.book.rules)
    await studio.attempt(() => studio.say('Make a rule', [[['rules', id], { id, only: studio.atlas.homeOf(only), to: studio.atlas.homeOf(to), ...(value.trim() && { why: value.trim() }) }]]))
  },

  // ---- the AI, and runs
  talk: (text) => studio.attempt(() => forge.chat.open({ chat: 'architect', text: spelled(text) })),
  mend: (text, one) => studio.startRun({ text, one }),
  startRun: (about) => studio.attempt(() => forge.ui.start_run(startOf(studio, about))),

  // play goes on in the open flow, by some steps, or plays it, or has it rest.
  play({ by = 0 } = {}) {
    const { flows } = lists
    const { timer } = flows
    flows.stop(!by)
    if (by) flows.go(studio.step.step + by)
    else if (!timer) flows.play()
  },
  // escape lets go, the innermost thing first; it answers whether there was one.
  escape() {
    if (code.at) return code.close(), true
    if (studio.record) return (studio.record = null), studio.draw(), true
    if (theirs.told) return theirs.done(), true
    if (studio.talks.strayed) return studio.attempt(() => studio.talks.to(studio.talks.at)), true
    if (studio.step) return lists.flows.leave(), true
    if (studio.aimed) return studio.reach(studio.aimed), true
    if (studio.picked.length || studio.road || studio.change || studio.finding || studio.requirement) {
      studio.letGo()
      studio.draw()
      return true
    }
    return false
  },
})

function pick(part, { add }) {
  if (studio.record) return part !== null && lists.flows.take(part)
  // A change or finding stays open while one looks around in its picture.
  if (part === null) return studio.escape()
  return studio.pick([part], { add })
}

// ---- drawing

let step = ''
function paint(what) {
  const { atlas, view, compare } = studio
  const empty = !atlas?.root.parts.length
  $('app').toggleAttribute('data-empty', empty)
  share()
  if (studio.step && JSON.stringify(studio.step) !== step) map.play()
  step = JSON.stringify(studio.step)
  map.draw()
  render(strip(studio, { flows: lists.flows, theirs }), $('strip'))
  if (what === 'map' && !empty) return moved()
  render(missing(), $('nothing'))
  if (!empty) {
    render(head(), $('head'))
    for (const id of Object.keys(lists)) $(id).hidden = id !== view.tab
    lists[view.tab].draw()
    inspector.draw()
    render(tools(studio), $('float'))
    render(legend(studio, studio.look()), $('legend'))
    $('film').hidden = !studio.film.on
    render(studio.film.strip(), $('film'))
    code.draw()
    speak()
    $('map').setAttribute('aria-label', compare ? `The map: ${compare.title}. ${compare.headline}` : `The map of ${studio.title}: ${atlas.root.parts.length} parts`)
  }
  moved()
  tell()
  return undefined
}

// share says which side pane goes away first where the map would have too little room: what one reads stays. Of a
// comparison that is what changed, on the left, else it is what is known of the picked part. One that is called for
// then lies over the map; where the two would leave next to nothing of it, the other is away meanwhile.
let shared = ''
function share() {
  const words = scoped || !!studio.compare
  const { wide, left, right, tight } = widths()
  const called = tight ? sides.find((key) => key.over && key.open) : null
  const now = [words, left, right, called?.getAttribute('for')].join(' ')
  if (now === shared) return
  shared = now
  // Among a run's other panels the map is seldom as large as on its own page.
  const least = scoped ? 560 : 400
  const rooms = words ? [least - right, least + left] : [least, least]
  sides.forEach((key, i) => key.setAttribute('room', called && key !== called ? Infinity : rooms[i]))
  for (const key of sides) key.fits(wide)
}
function widths() {
  const style = getComputedStyle($('app'))
  const wide = $('app').clientWidth
  const [left, right] = ['--left', '--right'].map((name) => parseFloat(style.getPropertyValue(name)))
  return { wide, left, right, tight: wide - left - right < 320 }
}

// room tells the map what lies over its edges: the way and the tools, the code, and the panes where there is little room.
function room({ smooth = false, fit = true } = {}) {
  const over = (key) => (key.over && key.open ? key.pane.offsetWidth : 0)
  // What is said there for a moment moves nothing.
  const low = $('code').offsetHeight + $('film').offsetHeight
  // Where little of the map is left, what only explains it makes way.
  const tight = $('map').clientHeight - low < 260
  $('middle').toggleAttribute('data-low', tight)
  const said = !tight && $('legend').offsetHeight ? $('map').getBoundingClientRect().bottom - $('legend').getBoundingClientRect().top : 0
  const top = studio.openStep ? 124 : studio.work || studio.record || (studio.compare && !studio.film.on) ? 88 : 42
  map.free = { top, bottom: Math.max(58 + low, said && said + 8), left: over(sides[0]), right: over(sides[1]), foot: Math.max(low, said) + 4 }
  if (fit) map.fits({ smooth })
}
// lies are the places of the map that something small lies over.
function lies() {
  const box = $('map').getBoundingClientRect()
  const some = $('middle').hasAttribute('data-low') ? [] : [$('legend'), $('small')]
  return [...$('strip').children, ...some].map((el) => el.getBoundingClientRect()).filter(({ width, height }) => width && height).map(({ x, y, width, height }) => ({ x: x - box.x, y: y - box.y, width, height }))
}
const watch = new ResizeObserver(() => room())
for (const id of ['left', 'right', 'code', 'film', 'strip', 'legend']) watch.observe($(id))

// moved follows the view as it moves: where one is, and what may be read now that one is there.
function moved() {
  if (!studio.atlas || !map.size.width) return
  small.draw()
  pins.draw(render)
  const { here } = map
  if (here !== studio.here || studio.scene !== studio.hereIn) {
    studio.here = here
    studio.hereIn = studio.scene
    render(wayOf(studio), $('way'))
  }
  lookSoon()
  keepSoon()
}
const lookSoon = soon(() => studio.atlas && studio.lookInto(map.openFolders()), 260)

// speak says to a screen reader what is picked.
let told = ''
function speak() {
  const { picked, atlas } = studio
  const words = picked
    .map((id) => {
      const part = atlas.get(id)
      const thing = part.kind === 'thing'
      const { uses, used } = thing ? studio.ties(id) : { uses: atlas.neighbours(id, 'from'), used: atlas.neighbours(id, 'to') }
      return `${studio.nameOf(id)}, ${thing ? THINGS[part.sort][0] : part.group ? `${part.parts.length} parts that stand together` : part.kind}. Uses ${uses.length}${used ? `, used by ${used.length}` : ''}${part.was ? `, ${part.was}` : ''}.`
    })
    .join(' ')
  if (words !== told) $('said').textContent = told = words
}

function head() {
  const { mute, film, system } = studio
  const compare = film.on ? null : studio.compare
  const now = studio.ref === 'now'
  const label = system ? studio.title : now ? 'As it is now' : nameOfEnd(studio.ref, studio.ref)
  const branch = system ? (now ? 'on this computer' : 'as shared') : now ? (studio.desk.last?.branch ?? '') : ''
  const [from, to] = compare ? (compare.called ?? [nameOfEnd(compare.from, compare.one), compare.now ? 'now' : nameOfEnd(compare.to, compare.two)]) : []
  const { changes, findings } = { changes: compare?.changes?.filter((one) => one.weight >= 40).length ?? 0, findings: compare || film.on ? 0 : studio.findings.filter((one) => one.level === 'high').length }
  const count = { changes, health: findings }
  return html`<div class="fd-pane-head">
      <button type="button" class="switch" aria-haspopup="menu" title=${compare ? `${from} → ${to}` : nothing} @click=${(event) => versions(event.currentTarget)}>${compare
        ? html`<fd-icon name="git-compare" size="14"></fd-icon><b>${from}</b><fd-icon name="arrow-right" size="12"></fd-icon><span class="unseen"> to </span><b data-long>${to}</b>`
        : film.on
        ? html`<fd-icon name="history" size="14"></fd-icon><b data-long>${film.shown ? nameOf(film.stop) : 'How it grew'}</b>`
        : html`<fd-icon name=${system ? 'network' : now ? 'map' : 'git-branch'} size="14"></fd-icon><b ?data-long=${system || !now}>${label}</b>${branch ? html`<small>${branch}</small>` : nothing}`}<span class="unseen">, choose another version</span><fd-icon name="chevrons-up-down" size="13"></fd-icon></button>
      ${mute || studio.readOnly ? html`<fd-badge title=${studio.desk.locked || nothing}>look only</fd-badge>` : nothing}
    </div>
    <div class="tabs"><fd-segmented label="What to see of the project" .options=${Object.entries(TABS).filter(([value]) => value !== 'specs' || studio.specced).map(([value, title]) => ({ value, title: count[value] ? `${title} ${count[value]}` : title }))} .value=${studio.view.tab} @change=${({ detail }) => studio.tab(detail.value)}></fd-segmented></div>`
}

// versions offers what else the map can show: a branch, a tag, or any commit.
async function versions(at) {
  if (studio.system) return versionsOfAll(at)
  await studio.attempt(async () => {
    const systems = studio.home ? [] : await systemsOf(forge, studio.project).catch(() => []) // the map does without them
    const refs = await studio.desk.refs()
    const look = (ref) => () => studio.attempt(() => studio.load(ref))
    const rows = (kind, icon, most) => refs.filter((one) => one.kind === kind && !one.name.startsWith('forge/')).slice(0, most).map((one) => ({ title: one.name, icon, checked: studio.ref === one.name, run: look(one.name) }))
    const tags = rows('tag', 'tag', 40)
    const remote = rows('remote', 'cloud', 60)
    await forge.menu(at, [
      ...(studio.canLeave && !studio.film.on ? [{ title: studio.home ? 'What the run does' : 'Leave the comparison', icon: studio.home ? 'rocket' : 'x', run: () => studio.leaveCompare() }, null] : []),
      { title: 'As it is now, with what is not committed', icon: 'map', checked: studio.ref === 'now' && !studio.film.on, run: look('now') },
      ...(studio.home ? [] : [{ title: 'How it grew', icon: 'history', checked: studio.film.on, run: () => studio.attempt(() => studio.film.open()) }]),
      null,
      ...rows('branch', 'git-branch', 18),
      null,
      tags.length > 0 && { title: 'Tags', icon: 'tag', items: tags },
      remote.length > 0 && { title: 'Branches elsewhere', icon: 'cloud', items: remote },
      { title: 'Another commit …', icon: 'git-commit-horizontal', run: () => studio.attempt(async () => {
        const { value } = await forge.ui.prompt({ title: 'Show another version', label: 'Branch, tag or commit', confirm: 'Show it' })
        if (value?.trim()) {
          await studio.desk.resolve(value.trim())
          await look(value.trim())()
        }
      }) },
      ...(studio.home ? [] : [null, ...systems.map((one) => ({ title: `The system ${one.title}`, icon: 'network', run: () => studio.turn(one) })), ...(systems.some((one) => one.own) || studio.mute ? [] : [{ title: 'Make a system of several repositories …', icon: 'plus', run: () => studio.ask('system') }])]),
    ])
  })
  return undefined
}
// versionsOfAll does so for a system: its repositories as they are shared, or as they are here.
function versionsOfAll(at) {
  const { compare, project, readOnly } = studio
  const look = (ref) => () => studio.attempt(() => studio.load(ref))
  return forge.menu(at, [
    ...(compare ? [{ title: 'Leave the comparison', icon: 'x', run: () => studio.leaveCompare() }, null] : []),
    { title: 'As its repositories are shared', icon: 'cloud', checked: studio.ref === SHARED && !compare, run: look(SHARED) },
    { title: 'As they are on this computer', icon: 'laptop', checked: studio.ref === 'now' && !compare, run: look('now') },
    null,
    { title: 'Its repositories …', icon: 'network', disabled: readOnly, run: () => studio.ask('system') },
    { title: `Back to ${project.name}`, icon: 'arrow-left', run: () => studio.turn(null) },
  ])
}

// missing is what the page shows when there is no map: why, and what to do.
function missing() {
  const { project, problem, work, atlas } = studio
  const say = (icon, title, text, more = nothing) => html`<div class="say"><span class="say-icon"><fd-icon name=${icon} size="26"></fd-icon></span><fd-empty heading=${title} description=${text}></fd-empty>${more}</div>`
  const again = (title) => html`<button type="button" class="fd-key" @click=${() => studio.attempt(() => studio.refresh())}>${title}</button>`
  if (!project || project.missing) return nothing
  if (atlas) return atlas.root.parts.length ? nothing : say('waypoints', 'No code to map yet', 'The map reads JavaScript, TypeScript, Go, Python, Rust, Java, C#, Ruby, PHP and twenty more. It shows here with the first files.', again('Scan again'))
  if (problem) return say(problem.icon, problem.title, problem.text, again('Try again'))
  if (studio.fresh) return nothing
  return say(studio.system ? 'network' : 'waypoints', `Reading ${studio.title}`, studio.system ? 'Each of its repositories is read once. After that only what changed.' : 'The first time every file is read once. After that only what changed.', html`<fd-progress .value=${work?.share ?? null} label="Reading the project"></fd-progress>`)
}

// ---- the pointer on the map

let waits = 0
// hush takes the tip away, and the one that is about to come.
function hush() {
  clearTimeout(waits)
  $('tip').hidden = true
}
function hover(under, event, news) {
  const box = $('tip')
  if (news) {
    lists.parts.mark(under.part)
    clearTimeout(waits)
    const words = under.part !== null || under.roads.length ? tip(studio, under) : null
    if (!words) box.hidden = true
    else {
      const show = () => {
        render(words, box)
        box.hidden = false
        place()
      }
      // Once one shows, the next comes at once.
      if (box.hidden) waits = setTimeout(show, under.roads.length ? 120 : 420)
      else show()
    }
  }
  const { left, top } = $('map').getBoundingClientRect()
  spot = [event.clientX - left, event.clientY - top]
  if (!box.hidden) place()
}
let spot = [0, 0]
function place() {
  const box = $('tip')
  const { width, height } = map.size
  const [x, y] = spot
  const [w, h] = [box.offsetWidth, box.offsetHeight]
  box.style.transform = `translate(${Math.round(x + 16 + w > width - 8 ? Math.max(8, x - w - 12) : x + 16)}px, ${Math.round(y + 18 + h > height - 8 ? Math.max(8, y - h - 12) : y + 18)}px)`
}
for (const type of ['pointerdown', 'wheel']) $('map').addEventListener(type, hush, { capture: true, passive: true })

// ---- what the app shows of it: the tab, the keys in the header, the palette, what the chat is about

const said = {}
// once hands something to the app when it is not what the app has.
function once(what, value, send) {
  const now = JSON.stringify(value)
  if (said[what] === now) return
  said[what] = now
  send(value).catch(() => {}) // the panel is closing
}

function actions() {
  if (!studio.atlas) return []
  const key = (id, more) => {
    const { title, icon, when, on } = command(id)
    return { id, title, icon, disabled: !when(studio), ...(on && { on: !!on(studio) }), ...more }
  }
  return [
    key('undo'),
    key('redo'),
    key('compare', { label: 'Compare', title: 'Compare two versions' }),
    key('rescan'),
    { id: 'save', title: 'Take the map along', icon: 'download', menu: saves(studio).map(({ title, icon, disabled }, i) => ({ id: `save-${['png', 'svg', 'mermaid', 'text'][i]}`, title, icon, disabled })) },
    { id: 'run', title: 'Start a run on what is picked', icon: 'rocket', label: 'Start a run', disabled: studio.mute, primary: true },
  ]
}

const tell = soon(() => {
  const { compare, atlas } = studio
  const title = studio.film.on ? 'How it grew' : compare ? compare.title.slice(0, 80) : null
  if (!scoped) once('title', { title, home: !!title }, forge.panel.set)
  once('actions', { actions: actions() }, forge.panel.actions)
  const can = atlas ? COMMANDS.filter((one) => one.icon && one.when(studio)).slice(0, 40) : []
  once('commands', { commands: can.map(({ id, title }) => ({ id, title })) }, forge.commands.set)
  once('chat', { chat: 'architect', items: aboutOf(studio) }, forge.chat.context)
  keepSoon()
  pickedSoon()
}, 200)

// What the person has before them is kept for the AI's tools too, which may be asked from a terminal: the page they look
// at says it.
const pickedSoon = soon(() => {
  const { project } = studio
  if (project && studio.atlas && visible) once(`picked ${project.id}`, { key: 'picked', scope: 'project', value: openNow(studio, map.here) }, forge.for(project).store.set)
}, 300)

const run = (id) => {
  if (id === 'run') return studio.startRun()
  if (id === 'home') return studio.leaveCompare()
  const found = command(id)
  return found?.when(studio) && studio.attempt(() => found.run(studio))
}
forge.on('panel.action', ({ id, item }) => run(item ?? id)) // item: what was chosen in a key's menu
forge.on('command.run', ({ id }) => run(id))

// ---- keys

// In the panes these keys are the control's that has the focus.
const THEIRS = /^(Shift )?(Tab|Enter| |Home|End|Page\w+|Arrow\w+|Backspace)$/

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || document.querySelector('dialog[open]') || $('form').opened) return
  if (isTyping(event.target) && !undoes(event)) {
    if (event.key === 'Escape' || (event.key === 'Enter' && event.target.tagName === 'INPUT' && !event.target.closest('fd-search'))) event.target.blur()
    return
  }
  const here = event.target === map.el || event.target === document.body
  if (!here && THEIRS.test(chord(event))) return
  if (press(studio, event)) event.preventDefault()
  else if (event.key === 'Escape') {
    if (!here) map.el.focus({ preventScroll: true })
    else studio.leaveCompare()
  }
})

// placeKey is what the place one was at goes by: that of a project, or of a system.
const placeKey = (project, system) => (system ? `system ${system.repo}` : project.id)

// ---- what the page keeps: how it was looked at, where one was in each project, and the panes

const keepSoon = soon(() => {
  const { project, view } = studio
  if (!project || !studio.atlas) return
  const own = placeKey(project, studio.system)
  if (!studio.compare) kept.places = Object.fromEntries([[own, map.anchor()], ...Object.entries(kept.places).filter(([id]) => id !== own)].slice(0, 30))
  if (view.solid && !map.camera.flat) kept.camera = { yaw: Number(map.camera.yaw.toFixed(3)), tilt: Number(map.camera.tilt.toFixed(3)) }
  once('state', { state: { ...kept, view } }, forge.state.set)
}, 600)
for (const id of ['left', 'right', 'code']) {
  const handle = document.querySelector(`fd-handle[for="${id}"]`)
  handle.value = kept[id]
  handle.addEventListener('change', ({ detail }) => {
    kept[id] = detail.value
    share()
    keepSoon()
  })
}
for (const key of sides) {
  key.toggleAttribute('closed', !!kept.away?.includes(key.getAttribute('for')))
  key.addEventListener('change', () => {
    const other = sides.find((one) => one !== key)
    if (key.open && other.open && other.over && widths().tight) other.open = false
    // The one that was away for the other's sake stands beside the map again.
    if (key.open && key.getAttribute('room') === 'Infinity') key.removeAttribute('closed')
    share()
    kept.away = sides.filter((one) => one.hasAttribute('closed')).map((one) => one.getAttribute('for'))
    keepSoon()
  })
}

// ---- which project, and what in it

// ended tells of the last run that went against the architecture, once, with a key that goes there (background.js).
const ended = () => studio.attempt(async () => {
  if (scoped || !visible || !studio.atlas) return
  const { store } = forge.for(studio.project)
  const { value } = await store.get({ key: 'ended', scope: 'project' })
  if (!value?.run) return
  await store.remove({ key: 'ended', scope: 'project' })
  if (studio.compare?.run !== value.run) theirs.offer(value.title, { run: value.run }, 'rocket')
})

async function begin(project, context = null) {
  if (project?.id !== studio.project?.id || (!studio.atlas && !studio.problem)) {
    await enter(project)
    if (!project || project.missing) return
  }
  await arrivals.show(context)
  ended()
}

// enter shows a project from the start, or a system it belongs to.
async function enter(project, system = null) {
  for (const list of [...Object.values(lists), inspector]) list.fresh()
  // Where one was the last time; the map may be there before its files were read, and stays where one goes then.
  const at = project && kept.places[placeKey(project, system)]
  let there = false
  const first = () => {
    there = true
    if (at && studio.atlas.get(at.id)) map.hold(at)
    else map.fit('', { smooth: false })
  }
  if (project?.id !== studio.project?.id) studio.talks.clear()
  await studio.open(project, { first, system })
  if (!project || project.missing) return
  if (!scoped) studio.attempt(() => studio.talks.read())
  forge.files.watch({ folder: FOLDER }).catch(() => {}) // the folder comes with the first word that is written
  if (studio.atlas && !studio.compare && !there) {
    room()
    // One may have been in a file, which is opened for that.
    const file = at && fileOf(at.id)
    if (file && studio.atlas.get(file)?.kind === 'file') await studio.enter([file], { smooth: false })
    first()
  }
}

// next has things done one after the other: what one asks for while a project is read waits until it is there. Another
// project does not wait for the one that is being read.
let line = Promise.resolve()
function next(work, project = studio.project) {
  if (project?.id !== studio.project?.id) studio.abort?.abort()
  return (line = line.then(() => studio.attempt(work)))
}

if (scoped) {
  let context = hello.context
  const about = async ({ run }) => {
    const project = await forge.project.get()
    if (!run) return
    if (studio.home?.run !== run) {
      studio.home = { id: `run ${run}`, run }
      if (studio.project?.id === project?.id && studio.desk) await studio.start()
    }
    const { run: same = run, ...more } = context ?? {}
    context = null
    await begin(project, same === run ? more : null)
  }
  const follow = (project) => next(async () => about(await forge.scope.get()), project)
  forge.on('scope.changed', () => follow())
  forge.on('project.changed', follow)
  forge.on('opened', (what) => {
    context = what.context
    return follow()
  })
  follow()
} else {
  forge.on('project.changed', (project) => next(() => begin(project), project))
  // What opens it may have picked another project just before.
  forge.on('opened', ({ context }) => next(async () => begin(await forge.project.get(), context)))
}
// What another page, an AI or an editor wrote shows at once: the file says it, or the steps, whichever is heard first.
const reread = () => studio.attempt(async () => {
  if (!studio.desk) return
  if ((await studio.desk.reread()) && studio.atlas) studio.system ? await studio.told(studio.desk) : studio.use()
  else studio.draw()
})
forge.on('files.changed', reread)
forge.on('store.changed', ({ key }) => (key === 'talks' ? studio.attempt(() => studio.talks.read()) : key === 'steps' || key === 'system steps' ? reread() : key === 'ended' && ended()))
forge.on('bus.message', ({ topic, data }) => topic === 'done' && studio.attempt(() => theirs.take(data)))
forge.on('theme.changed', (theme) => {
  drawnAt(theme)
  map.theme()
  studio.draw()
})
// The project goes on while the page is out of sight: it is looked at again when one comes back.
const again = soon(() => studio.attempt(async () => (await studio.refresh()) && lists.changes.again()), 400)
const others = async () => (studio.meets = await meet(forge))
others()
forge.on('visible.changed', (now) => {
  ;({ visible } = now)
  if (!visible) return
  others()
  ended()
  pickedSoon()
  if (studio.atlas || studio.problem) again()
})
forge.on('run.ended', again)
// A task that was merged is more to see of its run.
forge.on('task.status', ({ data }) => (studio.compare ?? studio.home)?.run === data.run && again())
studio.draw()
if (!scoped) next(async () => begin(await forge.project.get(), hello.context))
Object.assign(window, { studio, map, theirs }) // for the pass that drives the app in a browser
