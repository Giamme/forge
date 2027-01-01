// page.js: what a person does on the page. The desk (hub/desk.js) has what GitHub says; here is what is folded,
// typed, picked and pressed, and what each key does.
import { html } from '../~kit/html.js'
import { Behind, pullLine } from '../hub/behind.js'
import { isFor, isTyped, reviewOf } from '../hub/draft.js'
import { readFailed } from '../hub/failed.js'
import { only } from '../hub/filter.js'
import { troubleIn } from '../hub/gh.js'
import { bare } from '../hub/hidden.js'
import { update } from '../hub/kept.js'
import { placed, rangeOf, saysOf } from '../hub/places.js'
import { readBranches, readFile, readKind, readLocal, readNewest, readPicture } from '../hub/read.js'
import { goalOf, titleOf, workOf } from '../hub/ties.js'
import { clip, listed, short } from '../hub/words.js'
import { delta } from './bits.js'
import { fileId, named, printOf } from './changes.js'
import { change } from './facts.js'
import { unfold } from './keys.js'
import { merge, ready } from './merge.js'
import { Near } from './near.js'
import { editId } from './talk.js'

// readingOf is the part of the page that shows what is open.
export const readingOf = () => document.querySelector('#reading, .home')

// focusOn gives an element the keyboard after the person's own press. What an AI opens must not take it from them.
const focusOn = (el) => navigator.userActivation?.isActive !== false && el?.focus()

// KEPT is what is kept of the fields that open only sometimes (see clear): those in which something was typed.
const typed = (field) => (isTyped(field) ? field : null)
const KEPT = {
  writing: typed,
  words: typed,
  editing: (all) => {
    const own = Object.entries(all ?? {}).filter(([, field]) => isTyped(field))
    return own.length ? Object.fromEntries(own) : null
  },
}

// asBlock is what a check wrote, as much of it as goes with a question or a goal.
const asBlock = (lines) => `\`\`\`\n${clip(lines.join('\n').replaceAll('```', "'''"), 7000)}\n\`\`\``

const PAUSE = 600 // ms after a letter before GitHub is asked for what is typed
const PATIENCE = 2000 // ms that a new run waits for GitHub to say which commit is its newest
const ROOM = 50 // logs, files and pictures that are kept of what was open before
export const CHAT = 'maintainer'

export class Page {
  // kept is what the page has from last time: what is folded, how the lines stand and so on.
  constructor({ forge, desk, pictures, picker, names, looked, ticks, review, kept, draw, keep, seen }) {
    Object.assign(this, { forge, desk, picker, names, looked, ticks, reviewPanel: review, kept: { folded: {}, shut: {}, beside: false, tree: true, ...kept }, draw, save: keep, flags: new Map(), logs: new Map(), between: new Map() })
    this.picture = pictures.of
    this.how = null // the way to merge that the person chose
    this.others = {} // other extensions that can show something of what is here: {ci, architecture}
    this.near = new Near(() => this.draw()) // the files of a change that are drawn
    this.behind = new Behind(() => this.draw(), (pull) => seen() && desk.isShown(pull)) // what of it is not here yet
    this.clear()
  }

  // clear forgets what was about the thing that was open: its title being typed (naming), and the fields that open only
  // sometimes. writing is the one on a line, editing those in place of a text that is there, by its id, and words the one
  // for the commit. The panels that are open about it are shut.
  clear() {
    for (const panel of [this.picker.el, this.reviewPanel]) panel.close()
    this.behind.forget()
    Object.assign(this, { writing: null, editing: {}, words: null, naming: null, look: null, sha: null, mark: null, picks: null, file: null })
    for (const kept of [this.logs, this.between]) for (const key of [...kept.keys()].slice(0, -ROOM)) kept.delete(key)
  }

  on = (id) => this.flags.get(id) === true
  flag(id, on, focus) {
    this.flags.set(id, on)
    this.draw()
    if (focus) this.focus(focus)
  }
  focus(id) {
    this.draw(() => focusOn(document.getElementById(id)))
  }
  // unfold is flag for the key that shows the rest of a list.
  unfold(event, id, on = true) {
    unfold(event, this.draw, () => this.flag(id, on))
  }
  // panel says whether one of the small panels is open.
  get panel() {
    return this.picker.el.opened || this.reviewPanel.opened
  }
  keep(part) {
    Object.assign(this.kept, part)
    this.save()
    this.draw()
  }

  // ---- the app's own doing

  visit(url) {
    this.forge.ui.openUrl({ url }).catch((error) => this.desk.fail(error, 'It did not open'))
  }
  copy(text) {
    this.forge.ui.copy({ text }).then(() => this.forge.ui.toast({ title: 'Copied', lamp: 'green' })).catch((error) => this.desk.fail(error, 'It was not copied'))
  }
  ask(text) {
    this.forge.chat.open({ chat: CHAT, ...(text && { text: bare(text) }) }).catch((error) => this.desk.fail(error, 'The chat did not open'))
  }
  // startRun has a run begun with an issue as its goal. It starts from what is here, so the app is told of the newest
  // commit on GitHub, as far as that is known soon: it says so when that one is not here.
  startRun(issue) {
    const { gh, repo } = this.desk
    const newest = Promise.race([readNewest(gh, repo, { soon: 2 }), new Promise((resolve) => setTimeout(resolve, PATIENCE))]).catch(() => null)
    Promise.all([this.desk.all(issue), newest])
      .then(([whole, commit]) => this.forge.ui.startRun({ goal: goalOf(whole), commit: commit ?? undefined }))
      .catch((error) => this.desk.fail(error))
  }
  // bring has a branch of this computer brought up to date with GitHub's, in a terminal.
  bring(own) {
    this.forge.terminal.open({ line: pullLine(own), title: clip(`Bring ${own.name} up to date`, 80) }).catch((error) => this.desk.fail(error))
  }
  showRun({ key }) {
    this.forge.selection.pick({ run: key }).then(() => this.forge.ui.open({ panel: 'selected-run' })).catch((error) => this.desk.fail(error))
  }
  checkout({ number }) {
    this.forge.terminal.open({ line: `gh pr checkout ${number}`, title: `Check out #${number}` }).catch((error) => this.desk.fail(error))
  }
  inCI({ run, job }) {
    this.forge.ui.open({ extension: 'ci', panel: 'ci', context: { run, job } }).catch((error) => this.desk.fail(error))
  }
  // onMap shows what a pull request that is still open does to the project's architecture.
  hasMap = ({ kind, state }) => !!this.others.architecture && kind === 'pr' && (state === 'open' || state === 'draft')
  onMap({ head, base, sha, number, title }) {
    this.forge.ui.open({ extension: 'architecture', panel: 'map', context: { branch: head, base, commit: sha, pull: number, title } }).catch((error) => this.desk.fail(error))
  }

  act(action, fields, say) {
    return this.desk.act(action, fields, { say })
  }

  // ---- the list

  show(section) {
    this.desk.section = section
    this.draw()
    this.desk.need()
    this.save()
  }
  // state, type and order change the list before the person, or the one that a menu was opened about.
  state(state, section = this.desk.section) {
    Object.assign(this.desk.lists[section], { state })
    this.draw()
    this.desk.need()
  }
  // type narrows the list by what is typed. A list that was read in part does not know all that fits: GitHub's search is
  // asked too, once the person pauses, unless a term has no value yet or names are offered for it.
  type(text, section = this.desk.section) {
    const { desk } = this
    const list = desk.lists[section]
    list.text = text
    this.draw()
    clearTimeout(this.finder)
    if (list[list.state]?.next && !list.query.repo && text.trim().length > 1 && !/[a-z]:"?$/i.test(text)) this.finder = setTimeout(() => list === desk.lists[desk.section] && !this.names.isOpen && desk.find(), PAUSE)
  }
  // found is Enter in the field over the list: a number opens what has it, of other words GitHub's search is asked.
  found() {
    const { desk } = this
    const { query } = desk.lists[desk.section]
    clearTimeout(this.finder)
    if (desk.away()) return
    if (desk.section !== 'milestone' && only(query) !== null) this.openNumber(query.number, null, { tab: query.tab })
    else desk.find()
  }
  order(part, section = this.desk.section) {
    Object.assign(this.desk.lists[section], part)
    this.save()
    this.draw()
  }
  fold(id) {
    this.kept.folded[id] = !this.kept.folded[id]
    this.keep({})
  }
  shut(id) {
    this.kept.shut[id] = !this.kept.shut[id]
    this.keep({})
  }

  // rows is the list as it stands: {groups, count}, each group with whether it is shut and its rows, {id, item, group}.
  // An issue is in the group of each of its labels, so what a row is called is its own.
  rows() {
    const { desk, kept } = this
    const { groups, count } = desk.rows()
    const met = new Set()
    const idOf = ({ kind, number }, i) => {
      const id = `row-${kind}-${number}`
      return met.has(id) ? `${id}-${i}` : met.add(id) && id
    }
    return { count, groups: groups.map((group, i) => ({ ...group, shut: !!group.title && !!kept.folded[`${desk.section} ${group.id}`], rows: group.items.map((item) => ({ id: idOf(item, i), item, group: group.id })) })) }
  }

  // inOrder are the rows that show, from the top down, and at says which of them is open: of two with the same issue the
  // one it was opened from.
  inOrder = ({ groups } = this.rows()) => groups.flatMap(({ shut, rows }) => (shut ? [] : rows))
  at(rows) {
    const open = rows.filter(({ item }) => this.desk.isShown(item))
    return rows.indexOf(open.find(({ group }) => group === this.group) ?? open[0])
  }

  take({ item, group }, how) {
    this.group = group
    return this.open(item, how)
  }

  step(by) {
    const rows = this.inOrder()
    if (!rows.length) return
    const at = this.at(rows)
    const to = by === Infinity ? rows.length - 1 : by === -Infinity ? 0 : at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + by))
    this.take(rows[to], { back: false })
    this.draw(() => document.getElementById(rows[to].id)?.scrollIntoView({ block: 'nearest' }))
  }

  // finding is a key in the field over the list: Down goes into what was found, Escape leaves the field once it is empty.
  // While names are offered beside it, the keys are for those.
  finding(event) {
    if (this.names.pressed(event)) return
    if (event.key !== 'ArrowDown' && (event.key !== 'Escape' || event.target.value)) return
    event.preventDefault()
    if (event.key === 'ArrowDown') this.step(0)
    this.focus('rows')
  }

  // move is a key pressed in the list.
  move(event) {
    const by = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity, PageDown: 8, PageUp: -8 }[event.key]
    if (by) this.step(by)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const has = this.rows().groups.filter(({ title, items }) => title && items.some((one) => this.desk.isShown(one)))
      const group = has.find(({ id }) => id === this.group) ?? has[0]
      if (!group) return
      if (group.shut !== (event.key === 'ArrowLeft')) this.fold(`${this.desk.section} ${group.id}`)
    } else if (event.key === 'Enter') focusOn(readingOf())
    else return
    event.preventDefault()
  }

  // ---- what is open

  // open shows one of them, a form, or with null the overview.
  open(item, { back = true, tab, list = back } = {}) {
    const { desk } = this
    const one = item && (item.form ? { form: item.form, number: item.number } : { kind: item.kind, number: item.number })
    const other = !desk.isShown(one)
    if (other) this.clear()
    this.save()
    const done = desk.open(one, { back, tab: tab ?? (other ? 'talk' : desk.tab), list: !!one?.kind && list })
    if (other && one) this.resume()
    if (one?.form) this.focus('title')
    return done
  }

  // back opens what was open before.
  back() {
    const last = this.desk.trail.pop() ?? null
    return this.open(last, { back: false, tab: last?.tab, list: true })
  }

  // instead opens what a form made or changed: the way back leads to where the form was opened from.
  instead(one) {
    const { trail } = this.desk
    if (trail.at(-1)?.kind === one.kind && trail.at(-1).number === one.number) trail.pop()
    return this.open(one, { back: false })
  }

  // resume opens the fields again in which something was typed about what is open, and not sent.
  resume() {
    const { writing, editing, words } = this.desk.draftOf()
    Object.assign(this, { writing: writing ?? null, editing: editing ?? {}, words: words ?? null })
  }

  // hold changes one of those fields, or closes it. What is typed there is kept until it is sent or given up. on is what
  // it is about: by the time that GitHub has it, something else may be open.
  hold(part, on = this.desk.shown) {
    const { desk } = this
    if (desk.isShown(on)) Object.assign(this, { look: null, ...part })
    desk.drafts.set(String(on.number), Object.fromEntries(Object.entries(KEPT).flatMap(([name, kept]) => (name in part ? [[name, kept(part[name])]] : []))))
  }

  // openNumber opens an issue or a pull request by its number; where nothing says which it is, gh does, and a person who
  // went elsewhere meanwhile stays there.
  async openNumber(number, kind = null, { tab } = {}) {
    const { desk } = this
    const { shown } = desk
    const known = kind ?? ['pr', 'issue'].find((one) => desk.item({ kind: one, number })?.kind === one)
    const open = (is) => this.open({ kind: is, number }, { tab: is === 'pr' ? tab : undefined })
    if (known) return open(known)
    try {
      const is = await desk.on(() => readKind(desk.gh, desk.repo, number, { soon: true }))
      return desk.shown === shown ? open(is) : undefined
    } catch (error) {
      return desk.fail(error, `#${number} did not open`)
    }
  }

  tab(tab, { focus = false } = {}) {
    this.desk.tab = tab
    this.save()
    this.draw(() => {
      if (focus) focusOn(document.getElementById(`tab-${tab}`))
    })
  }

  // commit shows what one commit changes, or all of them together again.
  commit(sha) {
    Object.assign(this, { sha, file: null, mark: null })
    this.tab('changes')
  }

  name(item) {
    this.naming = item && { kind: item.kind, number: item.number, text: item.title }
    this.draw(() => item && document.querySelector('.top .name')?.select())
  }
  // edit opens the field in place of a text that is there, changes what stands in it, or closes it: {text, was}, or null.
  edit(id, field, on = this.desk.shown) {
    const { [id]: open, ...others } = (this.desk.isShown(on) ? this : this.desk.draftOf(on)).editing ?? {}
    this.hold({ editing: field ? { ...others, [id]: field } : others }, on)
    this.draw(() => field && !open && focusOn(document.getElementById(editId(id))))
  }

  // change opens the picker for the labels, the people, the reviewers or the milestone of what is open.
  change(what) {
    const item = this.desk.item()
    const at = document.querySelector('.top .pill')
    if (at && item.kind !== 'milestone') change(this, item, what, at)
  }

  // toMerge merges what is ready for it, and shows what holds the rest back.
  toMerge(pull) {
    if (ready(this, pull)) return merge(this, pull)
    this.desk.tab = 'talk'
    this.draw(() => {
      const box = document.querySelector('#merge > .stand')
      box?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      box?.focus({ preventScroll: true })
    })
    return undefined
  }
  // toThread leads to a conversation on the lines, where it stands in the talk.
  toThread({ id }) {
    const fold = document.getElementById(`thread-${id}`)?.querySelector('.fold')
    fold?.scrollIntoView({ block: 'center' })
    fold?.focus({ preventScroll: true })
  }
  choose(part) {
    Object.assign(this, part)
    this.draw()
  }
  // reword opens the fields for the commit, changes what stands in them, or closes them: {title, body, was}, or null.
  reword(words, on = this.desk.shown) {
    const opens = words && !this.words
    this.hold({ words }, on)
    if (opens) this.focus('reword')
    else this.draw()
  }

  // quote puts a text into the answer that is being written.
  quote(item, text) {
    const { text: there = '' } = this.desk.draftOf(item)
    this.desk.drafts.set(String(item.number), { text: `${there.trim() ? `${there.trim()}\n\n` : ''}${text}` })
    this.desk.tab = 'talk'
    this.draw(() => {
      const field = document.getElementById('comment')
      field?.scrollIntoView({ block: 'center' })
      focusOn(field)
      field?.setSelectionRange(field.value.length, field.value.length)
    })
  }

  // ---- the review

  openReview(anchor) {
    this.reviewPanel.open(anchor, { align: 'end' })
    this.draw(() => focusOn(document.getElementById('review')))
  }
  closeReview() {
    this.reviewPanel.close()
  }

  // review sends one. It is about the commit that the person read: what the author pushed since is not approved with it.
  async review(pull, { verdict, text, lines }) {
    const { desk } = this
    const { sha } = pull
    const at = { host: desk.repo.host, repo: desk.repo.slug, number: String(pull.number) }
    const diff = lines.length ? desk.changes(pull) : null
    await diff?.work
    if (diff?.trouble) {
      desk.fail(diff.trouble, 'The review was not sent: its lines could not be read')
      return null
    }
    const plain = !diff && { APPROVE: 'pr-approve', REQUEST_CHANGES: 'pr-refuse' }[verdict]
    const done = plain
      ? await this.act(plain, { ...at, sha, body: text.trim() }, 'The review is sent')
      : await this.act('pr-review', { ...at, review: reviewOf({ text, lines: lines.map((one) => placed(diff.files, one)) }, { sha, verdict }) }, 'The review is sent')
    if (done !== null) await desk.drafts.drop(at.number, { review: null, lines: [] })
    return done
  }

  // ---- the changes

  seenOf = ({ number }) => this.ticks.of(number)
  see(pull, file, on) {
    this.ticks.tick(pull.number, file.path, on ? printOf(file) : null)
    this.flags.delete(`file ${pull.number} ${file.path}`) // it folds when it was seen, and opens when it was not
    this.draw()
  }

  // whereIs is a comment on lines as it stands in the changes now, once they are read.
  whereIs(one) {
    const { files } = this.desk.changes(this.desk.item())
    return files ? placed(files, one) : one
  }

  // write opens the field for a comment on a line, or closes it: then the line has the keyboard again. With stays the
  // keyboard stays where it is.
  write(writing, { stays = false } = {}) {
    const { path, side, line } = writing ?? (this.writing ? this.whereIs(this.writing) : {})
    this.hold({ writing, picks: null })
    this.draw(() => {
      if (stays) return
      focusOn(writing ? document.getElementById('line') : [...(document.getElementById(fileId(path))?.querySelectorAll(`.no > button[data-side="${side}"]`) ?? [])].find((el) => el.textContent === String(line)))
    })
  }

  // writeOn opens it on lines of a file. What was typed on others goes into the review first.
  writeOn(file, { side, line, from = line }) {
    this.addLine()
    this.write({ path: file.path, side, line, from, says: saysOf(file, { side, line, from }), text: '' })
  }

  // rewrite opens it for a comment that waits in the review, which stays there until the new words are.
  rewrite({ path, side, line, from, says, body }) {
    this.addLine()
    this.write({ path, side, line, from, says, text: body, was: body })
  }

  // addLine puts what is typed on a line into the review, where it waits until that is sent.
  addLine() {
    const { desk, writing } = this
    if (!writing?.text.trim() || !isTyped(writing)) return
    const { path, side, line, from, says, text } = writing
    const lines = desk.draftOf().lines ?? []
    const at = lines.findIndex((one) => isFor(writing, one))
    const own = { path, side, line, from, says, body: text.trim() }
    desk.drafts.set(String(desk.shown.number), { lines: at < 0 ? [...lines, own] : lines.map((one, i) => (i === at ? own : one)) })
  }

  // stand gives the number of a line the keyboard. With Shift the lines from where it began are taken: a comment goes on
  // all of them then.
  stand(to, from = null) {
    const path = to.closest('.file').id.slice(fileId('').length)
    const [line, began] = [Number(to.textContent), from && (this.picks?.began ?? Number(from.textContent))]
    this.picks = from && line !== began ? { path, side: to.dataset.side, began, from: Math.min(began, line), to: Math.max(began, line) } : null
    this.file = path
    this.draw(() => to.focus())
  }

  // pick follows the pointer over the numbers of the lines, so that a comment can be on several of them.
  pick(event, file, side, line) {
    if (event.button !== 0) return
    event.preventDefault()
    const last = this.writing && this.whereIs(this.writing)
    if (event.shiftKey && last?.path === file.path && last.side === side && !last.lost) {
      const { line: end, from: top = end } = last
      const { from, to } = rangeOf(file, side, line < top ? end : top, line)
      const { text, was } = this.writing
      return this.write({ path: file.path, side, line: to, from, says: saysOf(file, { side, line: to, from }), text, was })
    }
    const range = (to) => ({ path: file.path, side, ...rangeOf(file, side, line, to) })
    this.picks = range(line)
    const lines = event.target.closest('.lines')
    const at = (one) => {
      const key = document.elementFromPoint(one.clientX, one.clientY)?.closest('.no button')
      return key && lines.contains(key) && key.dataset.side === side ? Number(key.textContent) : null
    }
    const moved = (one) => {
      const to = at(one)
      if (to === null || (to === this.picks?.from && to === this.picks?.to)) return
      this.picks = range(to)
      this.draw()
    }
    const ended = () => {
      document.removeEventListener('pointermove', moved)
      const { from, to } = this.picks ?? range(line)
      this.writeOn(file, { side, line: to, from })
    }
    document.addEventListener('pointermove', moved)
    document.addEventListener('pointerup', ended, { once: true })
    return undefined
  }

  toFile(path, then = () => document.getElementById(fileId(path))?.scrollIntoView({ block: 'start' })) {
    this.file = path
    this.flags.set(`file ${this.desk.shown.number} ${path}`, true)
    this.draw(then)
  }

  // atFile is the file the person looks at: the one they went to while it is in view, else the first that is. -1 is none.
  atFile(files) {
    const box = document.querySelector('.board > .files')?.getBoundingClientRect()
    if (!box) return -1
    const inView = (el) => {
      const { top, bottom } = el.getBoundingClientRect()
      return bottom > box.top + 40 && top < box.bottom
    }
    const own = files.findIndex(({ id }) => id === fileId(this.file))
    return own >= 0 && inView(files[own]) ? own : this.file || box.top > files[0].getBoundingClientRect().top + 40 ? files.findIndex(inView) : -1
  }

  // turnTo goes to the next file or the one before, and to its first line, from where the arrows go on.
  turnTo(by) {
    const files = [...document.querySelectorAll('.file')]
    if (files.length) this.standAt(files[Math.max(0, Math.min(files.length - 1, this.atFile(files) + by))].id.slice(fileId('').length))
  }
  standAt(path) {
    this.toFile(path, () => {
      const file = document.getElementById(fileId(path))
      file.scrollIntoView({ block: 'start' })
      file.querySelector('.no > button')?.focus({ preventScroll: true })
    })
  }

  // seeNext marks the file the person looks at as seen, and goes on to the next one that they did not see.
  seeNext() {
    const pull = this.desk.item()
    const { files } = this.desk.changes(pull, this.sha)
    if (!files?.length || this.sha) return
    const at = Math.max(0, this.atFile([...document.querySelectorAll('.file')]))
    this.see(pull, files[at], true)
    const seen = this.seenOf(pull)
    const next = [...files.slice(at + 1), ...files.slice(0, at)].find((file) => seen[file.path] !== printOf(file))
    if (next) this.standAt(next.path)
    else this.forge.ui.toast({ title: 'You have seen every file', lamp: 'green' }).catch(() => {})
  }

  // foldAll folds every file of the changes, or opens them.
  foldAll({ number }, files, shut) {
    for (const { path } of files) this.flags.set(`file ${number} ${path}`, !shut)
    this.draw()
  }

  // pickFile goes to a file of the changes by a part of its name.
  pickFile(files) {
    const anchor = document.getElementById('go-file')
    if (!anchor || !files?.length) return
    const options = files.map((file) => ({ id: file.path, words: file.path, shows: html`<span class="path">${named(file.path)}</span>${delta(file.plus, file.minus)}` }))
    this.picker.open(anchor, { title: 'Go to a file', options, picked: this.file ? [this.file] : [], wide: true, done: (path) => this.toFile(path ?? this.file) })
  }

  // toLine shows the line of a conversation among the changes.
  toLine({ path, side, line }) {
    this.sha = null
    this.mark = line ? { path, side, line } : null
    this.desk.tab = 'changes'
    this.toFile(path, line ? () => this.whenThere('.lines [data-mark]', (el) => el.scrollIntoView({ block: 'center' })) : undefined)
  }

  // whenThere waits for an element that shows only once something was read.
  whenThere(selector, does, tries = 40) {
    const el = document.querySelector(selector)
    if (el) does(el)
    else if (tries) setTimeout(() => this.whenThere(selector, does, tries - 1), 100)
  }

  // pictureAt is a picture of the repository as a commit has it: {src, size, wide, high}, or {trouble}. It is empty
  // while it is read.
  pictureAt(path, sha) {
    const { desk } = this
    const id = `picture ${sha} ${path}`
    if (!this.between.has(id)) {
      const entry = {}
      this.between.set(id, entry)
      desk.on(() => readPicture(desk.gh, desk.repo, path, sha)).then((read) => Object.assign(entry, read), (error) => (entry.trouble = troubleIn(error).message)).finally(() => this.draw())
    }
    return this.between.get(id)
  }

  // showBetween reads a file as it is on the branch, and shows more of the lines a diff leaves out: at is the
  // line before a hunk, or end.
  async showBetween(pull, file, at, n) {
    const { desk } = this
    const id = `${pull.sha} ${file.path}`
    const entry = this.between.get(id) ?? { lines: null, open: {}, busy: false }
    this.between.set(id, entry)
    entry.open = { ...entry.open, [at]: n }
    if (!entry.lines) {
      entry.busy = true
      this.draw()
      try {
        entry.lines = (await desk.on(() => readFile(desk.gh, desk.repo, file.path, pull.sha))).split('\n')
        if (entry.lines.at(-1) === '') entry.lines.pop()
      } catch (error) {
        this.between.delete(id)
        desk.fail(error, 'The lines could not be read')
      }
      entry.busy = false
    }
    this.between.set(id, { ...entry })
    this.draw()
  }

  // ---- checks

  // logOf is what a check wrote that failed: {step, lines, told, gist, trouble}, with no lines while it is read.
  logOf(check, again = false) {
    const { desk } = this
    const known = this.logs.get(check.job)
    if (known && !again && !(known.trouble && known.tries < desk.tries)) return known
    const log = { lines: null, trouble: null, tries: desk.tries }
    this.logs.set(check.job, log)
    desk.on(() => readFailed(desk.gh, desk.repo, check.job, { soon: true })).then((read) => Object.assign(log, read), (error) => (log.trouble = troubleIn(error))).finally(() => this.draw())
    return log
  }

  // alike says which other checks are known to have failed of the same.
  alike(pull, check, { gist }) {
    const others = pull.checks.filter(({ job }) => gist && job && job !== check.job && this.logs.get(job)?.gist === gist)
    return others.length ? ` ${listed(others.slice(0, 5).map(({ name }) => `"${name}"`))} failed of the same.` : ''
  }

  askWhy(pull, check, log) {
    this.ask(`The check "${check.name}" of #${pull.number} (${pull.title}) failed${log.step ? ` in "${log.step}"` : ''}.${this.alike(pull, check, log)} Why, and what would mend it?\n\n${asBlock(log.told.slice(0, 40))}`)
  }

  mend(pull, check, log) {
    const goal = [`Mend the check "${check.name}" of pull request #${pull.number} (${pull.title})`, `It is on the branch ${pull.head}.${this.alike(pull, check, log)} It failed${log.step ? ` in "${log.step}"` : ''}:`, asBlock(log.told), `The pull request: ${pull.url}`].join('\n\n')
    this.forge.ui.startRun({ goal: bare(goal), ...(!pull.fork && { branch: pull.head, commit: pull.sha }) }).catch((error) => this.desk.fail(error))
  }

  // ---- forms

  // branches are those a pull request can be made of, read when a form first needs them: {remote, part, asked, local,
  // busy, trouble}. asked are those GitHub was asked for by their name, as it gave only a part.
  branches(again = false) {
    const { desk } = this
    if (this.known?.turn === desk.turn && !again) return this.known
    const known = { ...(this.known?.turn === desk.turn && this.known), turn: desk.turn, asked: new Set(), busy: true, trouble: null }
    this.known = known
    const read = (work, what) => desk.on(work).then((all) => Object.assign(known, all), (error) => (known.trouble ??= `${what} could not be read: ${troubleIn(error).message}`))
    Promise.all([
      read(() => readBranches(desk.gh, desk.repo, { soon: true }), 'The branches on GitHub'),
      read(async () => ({ local: await readLocal(desk.gh, { soon: true }) }), 'The branches of this computer'),
    ]).finally(() => {
      known.busy = false
      this.draw()
      this.picker.renew()
    })
    return known
  }

  // moreBranches looks for branches by a part of their name, and keeps them among those that are known.
  async moreBranches(words) {
    const { desk, known } = this
    const { branches } = await desk.findChoices(words.slice(0, 100))
    const had = new Set(known.remote.map(({ name }) => name))
    known.remote.push(...branches.filter(({ name }) => !had.has(name)))
    return branches
  }

  // finds has the picker look for branches, as its options, where there are more than were read.
  finds = (option) => (this.known.part ? async (words) => (await this.moreBranches(words)).map(option) : null)

  // seek is whether GitHub is being asked for one branch by its name, which it is once a reading.
  seek(name) {
    const { known } = this
    if (known.busy || known.trouble || !known.part || known.asked.has(name) || known.remote.some((one) => one.name === name)) return false
    if (known.seeking !== name) {
      known.seeking = name
      this.moreBranches(name)
        .then(() => known.asked.add(name), (error) => (known.trouble = `GitHub could not be asked for ${name}: ${troubleIn(error).message}`))
        .finally(() => this.draw())
    }
    return true
  }

  // begin opens a form with something in it. What the person began there themselves goes only if they say so.
  async begin(form, draft) {
    const { desk } = this
    const { title = '', body = '', by, finding } = desk.drafts.get(form)
    const same = finding ? finding === draft.finding : !!draft.branch && desk.drafts.get(form).branch === draft.branch
    if (!same && !by && (title.trim() || body.trim())) {
      const yes = await this.sure({ title: form === 'issue' ? 'Write over the issue you began?' : 'Write over the pull request you began?', text: `"${title.trim() || body.trim().slice(0, 80)}" was not sent yet.`, confirm: 'Write over it', cancel: 'Keep it' })
      if (!yes) return this.open({ form })
    }
    if (!same) desk.drafts.set(form, { title: '', body: '', branch: '', base: undefined, labels: [], people: [], milestone: null, by: null, finding: null, mark: null, ...draft })
    // The repository's own form for a pull request, once it was read.
    if (form === 'pull' && !draft.body) {
      desk.choose().then(({ pullForms: [own] }) => {
        if (own && !desk.drafts.get('pull').body?.trim()) desk.drafts.set('pull', { body: own.body })
        this.draw()
      }, () => {})
    }
    return this.open({ form })
  }

  // fromRun begins a pull request with the work of a run.
  fromRun(run) {
    this.begin('pull', { branch: workOf(run), title: titleOf(run) })
  }

  async discard(form) {
    if (!(await this.sure({ title: 'Discard it?', text: 'What is written in it is gone then.', confirm: 'Discard', danger: true }))) return
    await this.desk.drafts.drop(form)
    this.back()
  }

  // sure asks the person in a dialog of the app. Where it cannot be asked, it is no.
  sure = (about) => this.desk.on(() => this.forge.ui.confirm(about).then(({ confirmed }) => confirmed, () => false))

  // made opens what a form just made: gh writes its address.
  async made(form, wrote, draft) {
    const { desk, forge } = this
    const number = Number(/\/(?:issues|pull)\/(\d+)\s*$/.exec(wrote)?.[1])
    await desk.drafts.drop(form)
    if (!number) return this.back()
    if (draft.finding) {
      await update(forge.store, 'filed', (all) => ({ ...all, [draft.finding]: number })).catch(() => {})
      forge.pieces.changed({}).catch(() => {})
    }
    forge.ui.toast({ title: `#${number} is open`, lamp: 'green' }).catch(() => {})
    return this.instead({ kind: form === 'pull' ? 'pr' : 'issue', number })
  }

  // ---- menus

  // menu is a menu of the app, which stands there while the page goes on. What is picked in it once another project is
  // here is about nothing any more: a number would mean another one's.
  menu(at, items) {
    const { turn } = this.desk
    const own = (list) => list.map((one) => one && { ...one, ...(one.run && { run: () => (turn === this.desk.turn ? one.run() : undefined) }), ...(one.items && { items: own(one.items) }) })
    this.forge.menu(at, own(items))
  }

  repoMenu(at) {
    const { desk } = this
    const { repo } = desk
    this.menu(at, [
      { title: 'Overview', icon: 'layout-dashboard', checked: !desk.shown, disabled: !repo, run: () => this.open(null) },
      null,
      { title: 'Open on GitHub', icon: 'external-link', disabled: !repo, run: () => this.visit(repo.url) },
      { title: 'Copy the link', icon: 'link', disabled: !repo, run: () => this.copy(repo.url) },
      { title: 'Refresh', icon: 'refresh-cw', keys: 'R', run: () => desk.refresh() },
      null,
      { title: 'Keyboard shortcuts', icon: 'keyboard', keys: '?', run: () => this.help() },
    ])
  }

  newMenu(at) {
    const { repo } = this.desk
    this.menu(at, [
      repo.issues && { title: 'New issue', icon: 'circle-dot', keys: 'C', run: () => this.open({ form: 'issue' }) },
      repo.writes && { title: 'New pull request', icon: 'git-pull-request-create', run: () => this.open({ form: 'pull' }) },
      repo.writes && { title: 'New milestone', icon: 'milestone', run: () => this.open({ form: 'milestone' }) },
    ])
  }

  itemMenu(at, item) {
    const { desk } = this
    const { repo } = desk
    const { number } = item
    const may = !desk.locked && (item.can?.write || item.mine || repo.helps)
    const live = item.state === 'open' || item.state === 'draft'
    const links = [
      { title: 'Open on GitHub', icon: 'external-link', run: () => this.visit(item.url) },
      { title: 'Copy the link', icon: 'link', run: () => this.copy(item.url) },
    ]
    if (item.kind === 'milestone') return this.menu(at, links)
    return this.menu(at, [
      ...links,
      { title: `Copy "#${number} ${clip(item.title, 40)}"`, icon: 'copy', run: () => this.copy(`#${number} ${item.title}`) },
      item.kind === 'pr' ? { title: `Copy the branch ${clip(item.head, 40)}`, icon: 'git-branch', run: () => this.copy(item.head) } : false,
      null,
      { title: 'Ask the maintainer about it', icon: 'bot', run: () => this.ask(`Look at #${number} (${item.title}): what is it about, and what does it wait for?`) },
      this.hasMap(item) ? { title: 'What it does to the architecture', icon: 'waypoints', run: () => this.onMap(item) } : false,
      desk.readOnly ? false : item.kind === 'pr' ? { title: 'Check it out in a terminal', icon: 'terminal', run: () => this.checkout(item) } : live && { title: 'Start a run on it', icon: 'rocket', run: () => this.startRun(item) },
      ...(may ? [null, ...this.changesOf(item, at)] : []),
    ])
  }

  // changesOf are the entries that change something of a pull request or an issue on GitHub.
  changesOf(item, at) {
    const { desk } = this
    const number = String(item.number)
    const live = item.state === 'open' || item.state === 'draft'
    const title = { title: 'Edit the title', icon: 'pencil', run: () => this.open(item, { back: !desk.isShown(item) }) && this.name(item) }
    const reopen = !live && item.state !== 'merged' && { title: 'Reopen', icon: 'circle-dot', run: () => this.act('reopen', { noun: item.kind, number }, `#${number} is open again`) }
    if (item.kind === 'issue') {
      const close = (reason, said) => () => this.act('issue-close', { number, reason, comment: '' }, `#${number} is ${said}`)
      return [
        title,
        desk.repo.writes && { title: item.pinned ? 'Unpin it' : 'Pin it', icon: item.pinned ? 'pin-off' : 'pin', run: () => this.act('issue-pin', { pin: item.pinned ? 'unpin' : 'pin', number }, item.pinned ? 'It is no longer pinned' : 'It is pinned') },
        live ? { title: 'Close', icon: 'circle-check', items: [{ title: 'As done', icon: 'circle-check', run: close('completed', 'done') }, { title: 'As not planned', icon: 'circle-slash', run: close('not planned', 'closed') }] } : reopen,
      ]
    }
    return [
      title,
      live && { title: 'Change the branch it goes into', icon: 'git-branch', run: () => this.rebase(item, at) },
      live && (item.state === 'draft' ? { title: 'Ready for review', icon: 'git-pull-request', run: () => this.act('pr-ready', { number }, `#${number} is ready for review`) } : { title: 'Make it a draft', icon: 'git-pull-request-draft', run: () => this.act('pr-draft', { number }, `#${number} is a draft`) }),
      live ? { title: 'Close', icon: 'git-pull-request-closed', run: () => this.act('pr-close', { number, comment: '' }, `#${number} is closed`) } : reopen,
    ]
  }

  // rebase asks for another branch a pull request goes into.
  rebase(pull) {
    this.branches()
    const { host, slug: repo } = this.desk.repo
    const anchor = document.querySelector('.top .branch') ?? document.body
    const option = ({ name }) => ({ id: name, words: name, shows: html`<b>${name}</b>` })
    const offer = () => {
      const { remote = [], busy, trouble } = this.known
      return { options: remote.filter(({ name }) => name !== pull.head).map(option), empty: busy ? 'Reading the branches' : trouble ?? 'There is no other branch', find: this.finds(option) }
    }
    this.picker.open(anchor, { title: 'The branch it goes into', offer, picked: [pull.base], done: (base) => base && this.act('pr-base', { host, repo, number: String(pull.number), base }, `#${pull.number} goes into ${base}`) })
  }

  // ---- what a text names

  link = (address) => (address.startsWith('#') || !this.desk.repo ? null : `${this.desk.repo.url}/blob/${this.desk.item()?.sha ?? this.desk.repo.base}/${address.replace(/^\.?\//, '')}`)

  // reference says what @ada, #12, a commit's number or a bare address stands for, for <fd-markdown>.
  reference = ({ kind, login, number, repo, sha, address }) => {
    const { desk } = this
    const { repo: own } = desk
    if (!own) return null
    const base = `https://${own.host}`
    if (kind === 'person') return { href: `${base}/${login}` }
    if (kind === 'commit') {
      const known = desk.item()?.commits?.find((one) => one.sha.startsWith(sha))
      return known ? { href: `${own.url}/commit/${known.sha}`, text: short(known.sha), title: known.title, ref: { kind, sha: known.sha } } : null
    }
    if (kind === 'issue') {
      if (repo && repo.toLowerCase() !== own.slug.toLowerCase()) return { href: `${base}/${repo}/issues/${number}`, ref: { kind: 'elsewhere' } }
      const known = this.named(number)
      return { href: `${own.url}/issues/${number}`, title: known?.title, ref: { kind, number } }
    }
    const [, slug, part, which, rest] = /^https?:\/\/[^/]+\/([\w.-]+\/[\w.-]+)\/(issues|pull|commit)\/([0-9a-f]+)([/?#].*)?$/.exec(address) ?? []
    if (!slug || new URL(address).hostname !== own.host) return null
    const here = slug.toLowerCase() === own.slug.toLowerCase()
    if (part === 'commit') return { href: address, text: `${here ? '' : `${slug}@`}${short(which)}`, ref: { kind: 'elsewhere' } }
    return { href: address, text: `${here ? '' : slug}#${which}${rest?.startsWith('#') ? ' (a comment)' : ''}`, title: here ? this.named(Number(which))?.title : undefined, ref: here ? { kind: 'issue', number: Number(which) } : { kind: 'elsewhere' } }
  }

  named = (number) => ['issue', 'pr'].map((kind) => this.desk.row({ kind, number })).find(Boolean)

  // followed is a press on such a name: what the page can show itself, it does.
  followed(event) {
    const { kind, number, sha } = event.detail
    if (kind === 'issue') this.openNumber(number)
    else if (kind === 'commit' && this.desk.shown?.kind === 'pr') this.commit(sha)
    else return
    event.preventDefault()
  }
}
