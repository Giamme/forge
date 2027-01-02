// page.js: what a person does on the page. The desk (desk/desk.js) has what the project says; here is what is open, folded
// and typed, and what each key does.
import { goalOf } from '../desk/goal.js'
import { commitLine } from '../desk/line.js'
import { clip, plural } from '../desk/words.js'
import { calledBy } from '../read/change.js'
import { ByHand } from './by-hand.js'
import { focusOn } from './keys.js'
import { isShut, listOf } from './list.js'
import { first } from './writing.js'

const SECTION = { change: 'changes', begun: 'changes', spec: 'specs', old: 'archive' }
const keyOf = (one) => one && `${one.kind} ${one.name ?? one.id ?? one.folder ?? one.talk}`

// readingOf is the part of the page that shows what is open, where the arrows scroll.
export const readingOf = () => document.querySelector('#reading, .alone')

export class Page extends ByHand {
  // kept is what the page has from last time: what is folded, and whether a change shows as it will read.
  constructor({ forge, desk, kept, readOnly = false, draw, keep }) {
    super(forge)
    Object.assign(this, { desk, readOnly, kept: { folded: {}, after: false, ...kept }, draw, save: keep })
    this.hasMap = false // whether the Architecture page is there
    this.clear()
  }

  // clear forgets what was about the project before.
  clear() {
    this.section = 'changes'
    this.shown = null // {kind: change, name}, {kind: spec, id}, {kind: old, folder}, or {kind: begun, talk, words} for a change without a name
    this.tab = 'what'
    this.trail = []
    this.words = { changes: '', specs: '', archive: '' }
    this.wanted = null // the requirement that is to come into sight
    this.archiving = null // the change that OpenSpec archives now
    this.refused = null // {name, says, fix}: what it said when it would not
    this.marked = null // {text, of}: the words that are marked, and the requirement in which
    this.startOver()
  }

  keep(part) {
    Object.assign(this.kept, part)
    this.save()
    this.draw()
  }
  focus(id) {
    this.draw(() => focusOn(document.getElementById(id)))
  }
  // goOnAt gives the keyboard to what comes next after the person asked for something new: the key that does it, or the form
  // with its first file.
  goOnAt({ key }) {
    if (this.types) this.toForm()
    else this.draw(() => focusOn((key && document.getElementById('main-key')) || readingOf()))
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
    return !shown ? null : ((shown.kind === 'begun' ? shown : shown.kind === 'change' ? desk.changes.get(shown.name) : shown.kind === 'spec' ? desk.specs.get(shown.id) : desk.past.find(({ folder }) => folder === shown.folder)) ?? null)
  }

  // settle sees to it that something is open once there is anything: a change that was archived goes on as one of the
  // archive, and in the place of what is gone comes the first of the list.
  settle() {
    const { desk } = this
    const named = this.shown?.kind === 'begun' && desk.writer.changeOf(this.shown.talk)
    this.isNamed = !!(desk.ready && named && desk.changes.has(named)) // the same one goes on under its name
    if (desk.ready) this.keepsUp()
    if (this.isNamed) this.shown = { kind: 'change', name: named }
    if (desk.ready) this.goAlong()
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

  // open shows a change, a spec or one of the archive. requirement is the one of it that comes into sight. What is open
  // already keeps its tab, unless somebody asks for another.
  open(one, { tab, requirement = null, back = true, list = back } = {}) {
    if (!this.isShown(one)) {
      if (back && this.shown) this.trail = [...this.trail.slice(-40), { shown: this.shown, tab: this.tab, section: this.section }]
      this.shown = one
      this.tab = tab ?? 'what'
      this.refused = null
      this.unfolded = new Set()
    } else if (tab || requirement) this.tab = tab ?? 'what'
    if (list) this.section = SECTION[one.kind]
    this.wanted = requirement
    if (requirement) this.unfolded.add(requirement)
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

  refresh = () => Promise.all([this.desk.look(), this.desk.ran().catch(() => {})])

  // ---- a change

  // build opens New run with the goal written from the change. What of it nobody committed yet is said there, by the app.
  build = (change) => this.startRun({ goal: goalOf(change, { command: !this.desk.command.missing }) })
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
  // archived is what an archive wrote and nobody committed yet: {names, wrote, files}, or null for nothing. names are the
  // changes, and wrote the files in the archive and the specs. files has those too that are gone with the folders that
  // the changes had before, for a commit takes all of it.
  get archived() {
    const { past, changes } = this.desk
    const put = this.leftOf((path) => path.startsWith('changes/archive/'))
    const folders = new Set(put.map((path) => path.split('/')[2]))
    const own = past.filter(({ folder }) => folders.has(folder))
    if (!own.length) return null
    const names = new Set(own.map(({ name }) => name))
    const specs = new Set(own.flatMap(({ specs: ids }) => ids.map((id) => `specs/${id}/spec.md`)))
    const wrote = [...put, ...this.leftOf((path) => specs.has(path))]
    const isGone = (name) => names.has(name) && !changes.has(name)
    return { names: [...names], wrote, files: [...wrote, ...this.leftOf((path) => /^changes\/(?!archive\/)/.test(path) && isGone(path.split('/')[1]))] }
  }
  commitArchived() {
    const { names, files } = this.archived
    return this.commit(files, names.length === 1 ? `Archive ${names[0]}` : `Archive ${plural(names.length, 'change')}`)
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
        if (this.isShown({ kind: 'change', name: change.name })) this.open({ kind: 'old', folder: to }, { back: false }) // else they went on meanwhile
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
      archive: () => ({ title: 'Archive it', icon: 'archive', main: true, disabled: off || missing || !!this.archiving, tip: missing ? 'It takes the openspec command, which is not on this computer' : 'OpenSpec writes its requirements into the specs. You see the command first', press: () => this.archive(change) }),
      reply: () => ({ title: 'Answer it', icon: 'message-circle', main: true, disabled: off, tip: 'Opens the chat, where the answers are', press: () => this.answer(this.desk.writer.asksOf(change.name)[0]) }),
      talk: () => ({ title: 'Open the chat', icon: 'sparkles', press: () => this.talkTo(change) }),
      send: () => (this.canWrite
        ? { title: `Send ${this.handed(change).length} to the Writer`, icon: 'send', main: true, tip: 'It changes the files, and answers each comment', press: () => this.send(change) }
        : { title: `Copy ${plural(this.handed(change).length, 'comment')}`, icon: 'copy', main: true, disabled: off, tip: 'With what an agent has to know to go through them', press: () => this.copyAll(change) }),
      again: () => ({ title: 'Show the comments', icon: 'message-square-text', press: () => this.openList(null) }),
      ready: () => ({ title: 'It is ready', icon: 'check', main: true, disabled: off, tip: 'All that was said about it is done. Then a run can build it', press: () => this.closeAll(change) }),
      write: () => ({ title: 'Go on with the Writer', icon: 'sparkles', main: true, disabled: !this.canWrite, tip: 'Opens the chat with the words for it. You send them', press: () => this.goOn(change) }),
      mend: () => ({ title: 'Have it mended', icon: 'sparkles', main: true, disabled: !this.canWrite, tip: 'Opens the chat with the words for it. You send them', press: () => this.mend(change) }),
    }[does]()
  }

  // workOf is how far the work on a change is, once there is any: that of its run, or what somebody did here.
  workOf(change) {
    const { run } = this.desk.stand(change)
    return run || change.count.done ? this.desk.work(change, { run }) : null
  }

  // ---- menus

  projectMenu(at) {
    this.menu(at, [
      { title: 'Read it again', icon: 'refresh-cw', keys: 'R', run: () => this.refresh() },
      { title: 'All projects', icon: 'folder', run: () => this.pickProject() },
      null,
      { title: 'What OpenSpec is', icon: 'external-link', run: () => this.visit('https://openspec.dev') },
      { title: 'Keyboard shortcuts', icon: 'keyboard', keys: '?', run: () => this.help() },
    ])
  }

  menuOf(event, { one, change, old, spec, talk }) {
    event.preventDefault()
    const own = change ? this.changeEntries(change) : old ? this.oldEntries(old) : spec ? this.specEntries(spec) : [{ title: 'Open the chat', icon: 'sparkles', run: () => this.chat('open', { talk: talk.talk }) }]
    this.menu(event, [{ title: 'Open', icon: 'arrow-right', run: () => this.open(one, { list: false }) }, null, ...own])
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
      ...this.writerEntries(change),
      desk.comments.of(change.name).list.length > 0 && { title: 'Its comments', icon: 'message-square-text', run: () => (this.open({ kind: 'change', name: change.name }, { list: false }), this.openList(null)) },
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
    return !thing ? null : shown.kind === 'begun' ? first(thing.words) : shown.kind === 'change' ? thing.title : shown.kind === 'spec' ? thing.id : (this.desk.olds.get(thing.folder)?.value?.title ?? calledBy(thing.name))
  }
}
