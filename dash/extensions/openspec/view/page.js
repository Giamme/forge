// page.js: what a person does on the page. The desk (desk/desk.js) has what the project says; here is what is open, folded
// and typed, and what each key does.
import { goalOf, goalOfTests } from '../desk/goal.js'
import { commitLine, switchLine } from '../desk/line.js'
import { clip, plural } from '../desk/words.js'
import { calledBy } from '../read/change.js'
import { isShut, listOf } from './list.js'

const SECTION = { change: 'changes', spec: 'specs', old: 'archive' }
const INSTALL = 'npm install -g @fission-ai/openspec@latest'
const keyOf = (one) => one && `${one.kind} ${one.name ?? one.id ?? one.folder}`

// readingOf is the part of the page that shows what is open, where the arrows scroll.
export const readingOf = () => document.querySelector('#reading, .alone')
// focusOn gives an element the keyboard after the person's own press. What an AI opens must not take it from them.
const focusOn = (el) => navigator.userActivation?.isActive !== false && el?.focus()

export class Page {
  // kept is what the page has from last time: what is folded, and whether a change shows as it will read.
  constructor({ forge, desk, kept, readOnly = false, draw, keep }) {
    Object.assign(this, { forge, desk, readOnly, kept: { folded: {}, after: false, ...kept }, draw, save: keep })
    this.turn = 0 // another number each time that the files of the code are to be looked at again
    this.hasMap = false // whether the Architecture page is there
    this.clear()
  }

  // clear forgets what was about the project before.
  clear() {
    this.section = 'changes'
    this.shown = null // {kind: change, name}, {kind: spec, id} or {kind: old, folder}
    this.tab = 'what'
    this.trail = []
    this.words = { changes: '', specs: '', archive: '' }
    this.wanted = null // the requirement that is to come into sight
    this.archiving = null // the change that OpenSpec archives now
    this.refused = null // {name, says, fix}: what it said when it would not
  }

  keep(part) {
    Object.assign(this.kept, part)
    this.save()
    this.draw()
  }
  focus(id) {
    this.draw(() => focusOn(document.getElementById(id)))
  }

  get counts() {
    const { ready, changes, specs, past } = this.desk
    return ready ? { changes: changes.size, specs: specs.size, archive: past.length } : {}
  }

  // ---- what is open

  isShown = (one) => keyOf(this.shown) === keyOf(one)
  // thing is what is open, as the desk has it, or null where it is gone.
  get thing() {
    const { desk, shown } = this
    return !shown ? null : ((shown.kind === 'change' ? desk.changes.get(shown.name) : shown.kind === 'spec' ? desk.specs.get(shown.id) : desk.past.find(({ folder }) => folder === shown.folder)) ?? null)
  }

  // settle sees to it that something is open once there is anything: a change that was archived goes on as one of the
  // archive, and in the place of what is gone comes the first of the list.
  settle() {
    const { desk } = this
    if (!desk.ready || this.thing) return
    const old = this.shown?.kind === 'change' && desk.past.find(({ name }) => name === this.shown.name)
    if (old) {
      this.shown = { kind: 'old', folder: old.folder }
      this.section = 'archive'
      return
    }
    const words = this.words[this.section]
    this.words[this.section] = ''
    this.shown = listOf(this)[0]?.items[0]?.one ?? null
    this.words[this.section] = words
    this.tab = 'what'
  }

  // open shows a change, a spec or one of the archive. requirement is the one of it that comes into sight.
  open(one, { tab = 'what', requirement = null, back = true, list = back } = {}) {
    if (!this.isShown(one)) {
      if (back && this.shown) this.trail = [...this.trail.slice(-40), { shown: this.shown, tab: this.tab, section: this.section }]
      this.shown = one
      this.tab = tab
      this.refused = null
    } else if (requirement) this.tab = tab
    if (list) this.section = SECTION[one.kind]
    this.wanted = requirement
    this.save()
    this.draw()
  }

  back() {
    const last = this.trail.pop()
    if (!last) return
    Object.assign(this, last)
    this.save()
    this.draw()
  }

  setTab(tab, { focus = false } = {}) {
    this.tab = tab
    this.save()
    this.draw(() => focus && focusOn(document.querySelector('.tabs > [aria-selected="true"]')))
  }
  turnTab(by, how) {
    const all = [...document.querySelectorAll('.tabs > [role="tab"]')].map(({ dataset }) => dataset.tab)
    const at = all.indexOf(this.tab)
    if (all.length) this.setTab(all[(Math.max(0, at) + by + all.length) % all.length], how)
  }
  alongTabs(event) {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    this.turnTab(by, { focus: true })
  }

  // ---- the list

  show(section) {
    this.section = section
    this.save()
    this.draw()
  }
  type(text) {
    this.words[this.section] = text
    this.draw()
  }
  // finding is a key in the field over the list: Down and Enter go into what was found, Escape leaves the field once it
  // is empty.
  finding(event) {
    if (event.isComposing || !['ArrowDown', 'Enter', 'Escape'].includes(event.key)) return
    event.preventDefault()
    if (event.key !== 'Escape') this.step(0)
    this.focus('rows')
  }
  fold(id, shut) {
    this.keep({ folded: { ...this.kept.folded, [id]: shut } })
  }
  inOrder = () => listOf(this).filter((group) => !isShut(this, group)).flatMap(({ items }) => items)

  // take opens a row, and with it the requirement by which it was found.
  take({ one, hit }, { back = true } = {}) {
    this.open(one, { back, requirement: hit?.name ?? null, list: false })
  }
  step(by) {
    const rows = this.inOrder()
    if (!rows.length) return
    const at = rows.findIndex(({ one }) => this.isShown(one))
    const to = by === Infinity ? rows.length - 1 : by === -Infinity ? 0 : at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + by))
    this.take(rows[to], { back: false })
    this.draw(() => document.getElementById(`row-${rows[to].id}`)?.scrollIntoView({ block: 'nearest' }))
  }
  // move is a key pressed in the list.
  move(event) {
    const by = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity, PageDown: 8, PageUp: -8 }[event.key]
    if (by) this.step(by)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const group = listOf(this).find(({ items }) => items.some(({ one }) => this.isShown(one)))
      if (group?.title) this.fold(`${this.section} ${group.id}`, event.key === 'ArrowLeft')
    } else if (event.key === 'Enter') focusOn(readingOf())
    else return
    event.preventDefault()
  }

  // ---- what the app does for it

  fail = (error, title = 'That did not work') => error.kind !== 'cancelled' && this.forge.ui.toast({ title, description: error.message, lamp: 'red' }).catch(() => {})
  copy = (text, title = 'Copied') => this.forge.ui.copy({ text }).then(() => this.forge.ui.toast({ title, lamp: 'green' })).catch((error) => this.fail(error, 'It was not copied'))
  typeIn = (line, title) => this.forge.terminal.open({ line, title: clip(title, 80) }).catch((error) => this.fail(error, 'The terminal did not open'))
  openTerminals = () => this.forge.ui.open({ panel: 'terminals' }).catch((error) => this.fail(error))
  openRun = ({ key }, panel = 'selected-run') => this.forge.selection.pick({ run: key }).then(() => this.forge.ui.open({ panel })).catch((error) => this.fail(error, 'The run did not open'))
  openMap = (context) => this.forge.ui.open({ extension: 'architecture', panel: 'map', context }).catch((error) => this.fail(error, 'The map did not open'))
  visit = (url) => this.forge.ui.openUrl({ url }).catch((error) => this.fail(error, 'It did not open'))
  setUp = () => this.typeIn('openspec init', 'Set up OpenSpec')
  install = () => this.typeIn(INSTALL, 'Install OpenSpec')
  switchTo = (branch) => this.typeIn(switchLine(branch), `Switch to ${branch}`)
  pull = () => this.typeIn('git pull', 'Bring it up to date')

  refresh() {
    this.turn++
    return Promise.all([this.desk.look(), this.desk.ran().catch(() => {})])
  }

  // ---- a change

  // build opens New run with the goal written from the change. What of it nobody committed yet is said there, by the app.
  build(change) {
    return this.forge.ui.startRun({ goal: goalOf(change, { command: !this.desk.command.missing }) }).catch((error) => this.fail(error, 'New run did not open'))
  }

  // askForTests opens New run with the goal to write the tests that some scenarios lack. Where the work is on the branch of
  // its run, the new one goes on from there.
  askForTests(change, rows, { run, at }) {
    return this.forge.ui.startRun({ goal: goalOfTests(change, rows), ...(at === 'take' && !run.landed && { after: run.key }) }).catch((error) => this.fail(error, 'New run did not open'))
  }
  // askAgain has OpenSpec's command tried once more, for somebody who has just installed it.
  askAgain() {
    this.desk.command.missing = false
    this.draw()
    return this.thing && this.shown.kind === 'change' ? this.desk.ask(this.thing) : null
  }

  // leftOf are the files of openspec/ that nobody committed yet, of those that a test takes.
  leftOf = (test) => [...(this.desk.tree?.left ?? [])].filter(test)
  leftOfChange = ({ name }) => this.leftOf((path) => path.startsWith(`changes/${name}/`))
  commit(left, message) {
    return this.typeIn(commitLine(left, message), 'Commit')
  }
  // archived are the files that an archive wrote and nobody committed yet, or none. A spec that somebody changed by hand
  // is not among them.
  get archived() {
    const old = this.leftOf((path) => path.startsWith('changes/archive/'))
    if (!old.length) return []
    const gone = new Set(old.map((path) => /^changes\/archive\/(?:\d{4}-\d\d-\d\d-)?([^/]+)/.exec(path)?.[1]))
    return this.leftOf((path) => path.startsWith('changes/archive/') || path.startsWith('specs/') || gone.has(/^changes\/([^/]+)/.exec(path)?.[1]))
  }
  commitArchived() {
    const names = [...new Set(this.archived.flatMap((path) => /^changes\/archive\/(?:\d{4}-\d\d-\d\d-)?([^/]+)/.exec(path)?.[1] ?? []))]
    return this.commit(this.archived, names.length === 1 ? `Archive ${names[0]}` : `Archive ${plural(names.length, 'change')}`)
  }

  // archive has OpenSpec write a change into the specs and put its folder away, once the person said yes to the app.
  async archive(change) {
    if (this.archiving || this.readOnly) return
    this.archiving = change.name
    this.refused = null
    this.draw()
    try {
      const { to, refused, fix } = await this.desk.command.archive(change.name)
      if (refused) this.refused = { name: change.name, says: refused, fix }
      if (to) {
        await this.desk.look()
        this.open({ kind: 'old', folder: to }, { back: false, list: true })
        this.forge.ui.toast({ title: `Archived ${clip(change.title, 120)}`, lamp: 'green' }).catch(() => {})
      }
    } catch (error) {
      if (error.kind !== 'unavailable') this.fail(error, 'It was not archived')
    } finally {
      this.archiving = null
      this.draw()
    }
  }

  // mainKey is what one press does about where a change stands: {title, icon, press, main, tip, disabled}.
  mainKey(change) {
    const { key: does, run, into } = this.desk.stand(change)
    const { missing } = this.desk.command
    const off = this.readOnly
    return {
      build: () => ({ title: 'Build it', icon: 'hammer', main: true, disabled: off, tip: 'Opens New run with the goal written. Nothing starts before you say so', press: () => this.build(change) }),
      follow: () => ({ title: 'Open its run', icon: 'activity', press: () => this.openRun(run) }),
      plan: () => ({ title: 'Read the plan', icon: 'list-checks', main: true, press: () => this.openRun(run) }),
      answer: () => ({ title: 'Answer it', icon: 'message-circle', main: true, press: () => this.openRun(run) }),
      see: () => ({ title: 'See what happened', icon: 'activity', main: true, press: () => this.openRun(run) }),
      take: () => ({ title: 'Take it in', icon: 'git-merge', main: true, tip: 'Opens its run, where you read what it did and take it in', press: () => this.openRun(run) }),
      pull: () => ({ title: 'Bring it here', icon: 'arrow-down', main: true, disabled: off, tip: 'Types git pull in a terminal', press: () => this.pull() }),
      switch: () => ({ title: `Switch to ${clip(into, 24)}`, icon: 'git-branch', main: true, disabled: off, tip: 'Types the line in a terminal: archiving writes files, so it belongs to that branch', press: () => this.switchTo(into) }),
      archive: () => ({ title: this.archiving === change.name ? 'Archiving' : 'Archive it', icon: 'archive', main: true, disabled: off || missing || !!this.archiving, tip: missing ? 'It takes the openspec command, which is not on this computer' : 'OpenSpec writes its requirements into the specs. You see the command first', press: () => this.archive(change) }),
      write: () => null,
    }[does]()
  }

  // workOf is how far the work on a change is, once there is any: that of its run, or what somebody did here.
  workOf(change) {
    const { run } = this.desk.stand(change)
    return run || change.count.done ? this.desk.work(change, { run, turn: this.turn }) : null
  }

  // ---- menus

  projectMenu(at) {
    this.forge.menu(at, [
      { title: 'Read it again', icon: 'refresh-cw', keys: 'R', run: () => this.refresh() },
      { title: 'All projects', icon: 'folder', run: () => this.forge.ui.open({ panel: 'projects' }).catch((error) => this.fail(error)) },
      null,
      { title: 'What OpenSpec is', icon: 'external-link', run: () => this.visit('https://openspec.dev') },
      { title: 'Keyboard shortcuts', icon: 'keyboard', keys: '?', run: () => this.help() },
    ])
  }

  menuOf(event, { one, change, old, spec }) {
    event.preventDefault()
    this.forge.menu(event, [{ title: 'Open', icon: 'arrow-right', run: () => this.open(one, { list: false }) }, null, ...(change ? this.changeEntries(change) : old ? this.oldEntries(old) : this.specEntries(spec))])
  }

  changeEntries(change) {
    const { desk } = this
    const runs = desk.runsOf(change.name)
    const main = this.mainKey(change)
    const does = desk.stand(change).key
    const left = this.leftOfChange(change)
    return [
      main && { title: main.title, icon: main.icon, disabled: main.disabled, run: main.press },
      does !== 'build' && { title: runs.length ? 'Build it again' : 'Build it as it is', icon: 'hammer', disabled: this.readOnly, run: () => this.build(change) },
      does !== 'archive' && { title: 'Archive it all the same', icon: 'archive', disabled: this.readOnly || desk.command.missing || !!this.archiving, run: () => this.archive(change) },
      runs.length > 1 && { title: 'Its runs', icon: 'activity', items: runs.slice(0, 20).map((run) => ({ title: clip(run.goal ?? run.run_id, 60), run: () => this.openRun(run) })) },
      left.length > 0 && { title: 'Commit its files', icon: 'git-commit-horizontal', disabled: this.readOnly, run: () => this.commit(left, `Plan: ${change.title}`) },
      null,
      { title: 'Copy the goal of its run', icon: 'copy', run: () => this.copy(goalOf(change, { command: !desk.command.missing })) },
      { title: 'Copy its name', icon: 'copy', run: () => this.copy(change.name) },
      { title: 'Copy the path of its folder', icon: 'copy', run: () => this.copy(`openspec/changes/${change.name}`) },
    ]
  }
  oldEntries = ({ name, folder }) => [
    { title: 'Copy its name', icon: 'copy', run: () => this.copy(name) },
    { title: 'Copy the path of its folder', icon: 'copy', run: () => this.copy(`openspec/changes/archive/${folder}`) },
  ]
  specEntries = ({ id }) => [
    this.hasMap && { title: 'See it on the map', icon: 'waypoints', run: () => this.openMap({ tab: 'specs' }) },
    { title: 'Copy its name', icon: 'copy', run: () => this.copy(id) },
    { title: 'Copy the path of its file', icon: 'copy', run: () => this.copy(`openspec/specs/${id}/spec.md`) },
  ]

  // nameOf is how the page calls what is open.
  get title() {
    const { shown, thing } = this
    return !thing ? null : shown.kind === 'change' ? thing.title : shown.kind === 'spec' ? thing.id : (this.desk.olds.get(thing.folder)?.value?.title ?? calledBy(thing.name))
  }
}
