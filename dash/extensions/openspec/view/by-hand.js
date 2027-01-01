// by-hand.js: what a person does to change a file of a change by hand: a requirement in fields, what a new spec is for, a
// whole paper as text, or the box of a task. What they type is a draft (write/draft.js) until they save it, or let go of
// it. A save is one step, which is taken back like any other.
import { touches } from '../~kit/steps.js'
import { clip } from '../desk/words.js'
import { changeOf } from '../read/change.js'
import { isOf, ofChange } from '../read/check.js'
import { partsOf } from '../read/spec.js'
import { fits } from '../read/ways.js'
import { withoutRequirement } from '../write/delta.js'
import { calledIn, draftOf, newDraft, onto, paperDraft, purposeDraft } from '../write/draft.js'
import { spared } from '../write/lines.js'
import { ticked } from '../write/tick.js'
import { openAdding } from './adding.js'
import { depthsIn, fieldOf, headOver, hintIn, placeIn, wordsIn } from './caret.js'
import { focusOn } from './keys.js'
import { calledPaper } from './papers.js'
import { Turning } from './turning.js'
import { Typing } from './typing.js'

const YOU = 'You'
const TYPED = 2400 // letters of what somebody writes that go with a message
const LOW = 0.7 // how far down a form may begin, of the height of the page
const OVER = 46 // px over it for the name of its spec
const SPEC = /^specs\/(.+)\/spec\.md$/
const reading = () => document.getElementById('reading')
const formOn = () => document.getElementById('by-hand')
const keyOf = ({ change, kind, path, name }) => [change, path, kind === 'requirement' ? `requirement ${name ?? ''}` : kind].join('\n')
const named = (name) => `“${clip(name, 60)}”`

export class ByHand extends Turning {
  startOver() {
    super.startOver()
    this.typing = null // the form that is open (typing.js)
    this.saving = false
    this.letGoOf = null // {key, draft}: what was typed in the form that somebody cancelled last
    this.picked = null // {at, path}: the file that somebody picked in the panel beside the page
  }

  get canType() {
    return !this.readOnly && this.shown?.kind === 'change' && !!this.thing
  }
  // types is the form that is open, where it is about what shows now: a requirement, or a paper.
  get types() {
    const { typing, shown, tab } = this
    return typing && shown?.kind === 'change' && typing.what.change === shown.name && typing.tab === tab ? typing : null
  }
  // hasDraft says whether something was typed for a requirement, or for a paper, that is not saved.
  hasDraft = (path, { kind = 'requirement', name = null } = {}) => !!this.desk.drafts.of(keyOf({ change: this.shown?.name, kind, path, name }))
  // unsaved is all that was typed for the open change and not saved: [{kind, path, name}], without a name for what is new.
  get unsaved() {
    const start = `${this.shown?.name}\n`
    return [...this.desk.drafts.all.keys()].filter((key) => key.startsWith(start)).map((key) => {
      const [, path, what] = key.split('\n')
      const [, name] = /^requirement (.*)$/.exec(what) ?? []
      return { kind: name === undefined ? what : 'requirement', path, name: name || null }
    })
  }
  // newIn are the specs, by their files, in which somebody began a new requirement, and newPapers the files that somebody
  // began to write and that are not there yet.
  get newIn() {
    return this.unsaved.filter(({ kind, name }) => kind === 'requirement' && !name).map(({ path }) => path)
  }
  get newPapers() {
    const { typing, shown, thing } = this
    const open = typing?.what.change === shown.name ? [typing.what] : []
    return [...new Set([...this.unsaved, ...open].filter(({ kind, path }) => kind === 'paper' && !thing.texts.has(path)).map(({ path }) => path))]
  }

  // beginEmpty goes on with the first file of the new change as text.
  async beginEmpty(words, name) {
    const wrong = await super.beginEmpty(words, name)
    if (!wrong) this.edit({ kind: 'paper', path: this.tab }, { focus: false })
    return wrong
  }

  // ---- a form opens, and closes

  // fresh begins a draft of something as its file is now. null: the change says nothing of it any more, nor does the spec.
  fresh({ change: own, kind, path, name, form }) {
    const change = this.desk.changes.get(own)
    if (!change) return null
    const ground = change.texts.get(path) ?? ''
    if (kind === 'paper') return paperDraft(ground, ground ? null : form)
    if (kind === 'purpose') return purposeDraft(ground)
    const id = SPEC.exec(path)[1]
    const spec = this.desk.spec(id)
    if (!name) return newDraft(ground, { isSpec: !spec && !ground.trim() })
    const delta = change.specs.find((one) => one.path === path)?.deltas.find((one) => one.name === name) ?? null
    const old = delta?.kind === 'added' ? null : (spec?.requirements.find((one) => one.name === (delta?.was ?? name)) ?? null)
    return delta || old ? draftOf(ground, delta, old) : null
  }

  // edit opens the form for something of the change that is open: {kind, path, name}. What was typed there before and not
  // saved is in it. The keyboard begins at the words that are marked, or at what stands at the top of the page.
  edit(what, { focus = true } = {}) {
    if (!this.canType) return
    const own = { change: this.shown.name, ...what }
    const key = keyOf(own)
    const isPaper = own.kind === 'paper'
    const tab = isPaper ? this.tabFor(own.path) : 'what'
    if (this.typing?.key === key) {
      if (this.tab !== tab) this.setTab(tab)
      return this.toField(isPaper ? 'text' : 'name')
    }
    const kept = this.keptFor(own)
    const draft = kept ?? this.fresh(own)
    if (!draft) return
    const start = this.startOf(draft, own, tab)
    this.unmark()
    this.stays(() => this.cardOf(own), () => {
      this.typing = new Typing({
        what: own, key, tab, start, draft: { began: Date.now(), ...draft }, isKept: !!kept,
        fresh: () => this.fresh(own), changed: () => this.wasTyped(), goTo: (...where) => this.toField(...where),
      })
      this.tab = tab
    })
    this.keep({ typing: own })
    if (focus) this.toForm()
  }
  // startOf is where one begins in a form: {id: of the field, at: [from, to], top: how high on the screen that stands}.
  startOf({ form, ground }, { kind, path, name }, tab) {
    const isPaper = kind === 'paper'
    const { spot } = this
    const words = spot?.file === path && (spot.requirement || null) === (name ?? null) ? wordsIn(form, spot.words) : null
    if (words) return { ...words, ...(isPaper && { top: getSelection().getRangeAt(0).getBoundingClientRect?.().top }) }
    if (isPaper) return { id: 'text', ...(ground && this.tab === tab ? placeIn(form.text, reading()) : { at: hintIn(form.text) }) }
    return { id: kind === 'purpose' ? 'text' : form.goes ? 'reason' : 'purpose' in form ? 'purpose' : 'name' }
  }
  // toForm gives the keyboard to the place in the form where one begins.
  toForm = () => this.toField(this.typing.start.id, this.typing.start.at, this.typing.start.top)
  // letGoOfNew is for what somebody began to write, a requirement or a file, and does not go on with.
  letGoOfNew({ kind, path }) {
    this.desk.drafts.drop(keyOf({ change: this.shown.name, kind, path, name: null }))
    if (kind === 'paper') this.tab = 'what'
    this.draw(() => focusOn(reading()))
  }
  // keptFor is the draft that was kept of something, or null. One that the file says by now, whoever wrote it there, is none.
  keptFor(what) {
    const { drafts, changes } = this.desk
    const key = keyOf(what)
    const draft = drafts.of(key)
    const now = changes.get(what.change)?.texts.get(what.path) ?? ''
    if (!draft || onto(draft, now).text !== now) return draft
    drafts.drop(key)
    return null
  }
  // tabFor is the tab of the open change that has one of its papers.
  tabFor = (path) => (this.thing.way.tracks && fits(this.thing.way.tracks, path) ? 'tasks' : path)
  // editAt does that for what the keyboard is at, or what stands at the top of the page.
  editAt() {
    if (!this.canType || this.types) return
    const { tab, thing } = this
    if (tab === 'tests') return
    if (tab !== 'what') return void this.edit({ kind: 'paper', path: tab === 'tasks' ? thing.tracks[0] : tab })
    const top = reading()?.getBoundingClientRect().top ?? 0
    const all = [...(reading()?.querySelectorAll('.req[data-said]') ?? [])]
    const own = document.activeElement?.closest?.('.req[data-said]') ?? all.find((el) => el.getBoundingClientRect().bottom > top + 40) ?? all.at(-1)
    if (own) this.edit({ kind: 'requirement', path: own.dataset.said, name: own.dataset.requirement })
  }
  // reopen has the form there again that was open when the page was closed, with what was typed in it.
  reopen() {
    const { typing: what } = this.kept
    if (!what || !this.canType || this.typing || what.change !== this.shown.name || !this.keptFor(what)) return
    const { tab } = this
    this.edit(what, { focus: false })
    if (this.typing && this.typing.tab !== tab) this.tab = tab
  }

  // leaveForm closes the form. What was typed goes, and can come back while the page lives; with keep it stays for later.
  leaveForm({ keep = false } = {}) {
    const { typing } = this
    if (!typing || this.saving) return
    if (!keep) {
      if (typing.isTouched) this.letGoOf = { key: typing.key, draft: typing.draft }
      this.desk.drafts.drop(typing.key)
    } else this.desk.drafts.save().catch(() => {})
    this.closeForm()
  }
  closeForm() {
    const { what } = this.typing
    const field = what.kind === 'paper' ? document.getElementById(fieldOf('text')) : null
    const head = field && headOver(field, reading())
    this.stays(formOn, () => (this.typing = null))
    if (what.kind === 'paper' && this.tab !== 'what' && !this.thing?.texts.has(what.path) && !this.newPapers.includes(what.path)) this.tab = 'what'
    this.keep({ typing: null })
    this.draw(() => {
      const root = reading()
      focusOn(this.cardOf(what) ?? root.querySelector(`.kept[data-path="${CSS.escape(what.path)}"] .fd-key`) ?? root)
      const el = head?.find(root)
      if (el) root.scrollTop += el.getBoundingClientRect().top - head.top
    })
  }
  bringBack() {
    const { typing, letGoOf } = this
    this.letGoOf = null
    typing.has(letGoOf.draft.form, 'name')
  }
  // beginAnew lets go of what was typed, for the file as it is now.
  beginAnew() {
    const { typing } = this
    const draft = typing.fresh()
    this.desk.drafts.drop(typing.key)
    if (!draft) return this.closeForm()
    this.letGoOf = { key: typing.key, draft: typing.draft }
    typing.isKept = false
    typing.begins({ began: Date.now(), ...draft })
    this.toField(typing.what.kind === 'requirement' ? 'name' : 'text')
  }

  cardOf = ({ kind, path, name }) => [...(reading()?.querySelectorAll('.req') ?? [])].find(({ dataset }) => kind === 'requirement' && dataset.said === path && dataset.requirement === name) ?? null
  // stays has something be where it is on the screen, while does turns it into something else and what stands over it with it.
  // Where one would see nothing of its beginning, or little more than that, it stands at the top, under the name of its spec.
  stays(was, does) {
    const top = was()?.getBoundingClientRect().top
    const { what } = this.typing ?? {}
    does()
    this.draw(() => {
      const el = formOn() ?? (what && this.cardOf(what))
      if (!el) return
      const root = reading()
      const { top: from, height } = root.getBoundingClientRect()
      const at = () => el.getBoundingClientRect().top
      if (top !== undefined) root.scrollTop += at() - top
      if (at() < from || at() > from + height * LOW) root.scrollTop += at() - from - OVER
    })
  }
  // toField gives a field the keyboard. at is the place in it, [from, to], or else its end, and top how high on the screen
  // that place stands; without one the browser brings it into sight, as the field gets the keyboard.
  toField(id, at = null, top) {
    this.draw(() => {
      const el = document.getElementById(fieldOf(id))
      if (!el) return
      el.setSelectionRange(...(at ?? [el.value.length, el.value.length]))
      if (el === document.activeElement) {
        el.blur()
        el.focus()
      } else focusOn(el)
      if (top !== undefined) reading().scrollTop += el.getBoundingClientRect().top + depthsIn(el, [at[0]])[0] - top
    })
  }

  // addOne opens the dialog for one more requirement.
  addOne() {
    if (this.canType) openAdding(this, this.thing)
  }
  // unwritten are the papers that the open change does not have yet, and that somebody can write by hand.
  get unwritten() {
    const { thing } = this
    return this.canType ? thing.way.papers.filter(({ file }) => !/[*?]/.test(file) && !thing.texts.has(file) && !this.newPapers.includes(file)) : []
  }
  // write begins one of them, with what the project's own way of working has for it.
  async write(paper) {
    const { way } = this.thing
    this.edit({ kind: 'paper', path: paper.file, form: await this.formOf(way, paper) })
  }
  unwrittenMenu({ currentTarget }) {
    this.menu(currentTarget, this.unwritten.map((paper) => ({ title: calledPaper(paper.file), icon: 'file-text', run: () => this.write(paper) })))
  }
  // files are those of the open change, as its panel beside the page has them, and filePath the one that shows there: what
  // somebody picked there, until they go elsewhere, or the one that is open here.
  get files() {
    const { thing, newPapers, newIn, types } = this
    const [first, ...papers] = thing.papers
    const specs = [...thing.specs.map(({ path }) => path), ...newIn, ...(types?.what.kind === 'requirement' ? [types.what.path] : [])]
    return [...new Set([...(first ? [first] : []), ...specs, ...papers, ...newPapers, ...thing.tracks])]
  }
  get filePath() {
    const { picked, types, tab, thing, files } = this
    if (picked?.at === this.place && files.includes(picked.path)) return picked.path
    return types?.what.path ?? (tab === 'tasks' ? thing.tracks[0] : files.find((path) => path === tab)) ?? files.find((path) => SPEC.test(path)) ?? files[0] ?? null
  }
  get place() {
    return [this.shown?.name, this.tab, this.types?.key].join('\n')
  }
  pickFile(path) {
    this.picked = { at: this.place, path }
    this.draw()
  }
  // openFile brings the file itself to the front, beside the page.
  openFile = () => this.forge.ui.open({ panel: 'file' }).catch((error) => this.fail(error, 'The file did not open'))

  // ---- what comes of it

  wasTyped() {
    const { typing, desk } = this
    if (typing.isTouched) desk.drafts.put(typing.key, typing.draft)
    else desk.drafts.drop(typing.key)
    this.draw()
  }
  // keepsUp has a form in which nobody typed anything yet say what its file says by now.
  keepsUp() {
    const { typing, desk } = this
    if (!typing || typing.isTouched || this.saving) return
    const { change, path } = typing.what
    if ((desk.changes.get(change)?.texts.get(path) ?? '') === typing.draft.ground) return
    const draft = typing.fresh()
    if (draft) typing.begins({ began: Date.now(), ...draft })
    else this.typing = null
  }

  // comes is the file that comes of the open form, and what there is to say about it: {theirs, text, met, row, by, delta,
  // faults}. by is who wrote in the file meanwhile.
  get comes() {
    const { typing, desk } = this
    const { draft, what: { change: name, path }, made } = typing
    const change = desk.changes.get(name)
    if (made && ((made.draft === draft && made.change === change) || this.saving || !change)) return made
    const theirs = change.texts.get(path) ?? ''
    const one = onto(draft, theirs)
    const now = changeOf(name, new Map(one.text ? [[path, one.text]] : []), change.way)
    const delta = draft.kind === 'requirement' ? (now.specs[0]?.deltas.find((other) => other.name === calledIn(draft)) ?? null) : null
    const last = one.met && this.steps.undoes(touches(`changes/${name}/${path}`))
    return (typing.made = { ...one, draft, change, theirs, delta, by: last && last.by !== YOU && last.when > draft.began ? last.by : '', faults: delta ? ofChange(now, desk.spec).filter(isOf(delta)) : [] })
  }

  // typed is what somebody writes by hand now, in words for who is asked about it: {says, text}, or null.
  get typed() {
    const { types } = this
    if (!types?.isTouched) return null
    const { draft, what: { kind, path, name } } = types
    const at = `openspec/changes/${this.shown.name}/${path}`
    const one = kind === 'requirement' ? partsOf(this.comes.text).deltas.find((delta) => delta.name === calledIn(draft)) : null
    return { says: kind === 'paper' ? `write in ${at}` : `change ${kind === 'purpose' ? 'what the spec is for' : name ? `“${name}”` : 'a new requirement'} by hand, in ${at}`, text: kind === 'requirement' ? (one?.raw ?? '') : draft.form.text }
  }
  // about has it go along with a message to the Writer.
  get about() {
    const about = super.about
    const { typed } = this
    if (!typed?.text.trim()) return about
    return { ...about, items: [...about.items, { id: 'typed', title: 'What you write now', icon: 'pencil', text: `The person wants to ${typed.says}, and has not saved it. As they have it so far:\n${typed.text.slice(0, TYPED)}` }] }
  }

  // ---- into the file

  // rewrite gives a file of a change what make has for it, as one step. make(text) answers '' for a file that has nothing to
  // say any more, and null to leave it as it is.
  rewrite({ change, path, title }, make) {
    return this.steps.run({ title, by: YOU }, async (work) => {
      const at = `changes/${change}/${path}`
      const there = await work.read(at)
      const text = make(there ?? '')
      if (text === null || text === (there ?? '')) return
      if (!text) await work.remove(at)
      else if (there === null) await work.create(at, text)
      else await work.write(at, text, there)
    })
  }

  async saveForm() {
    const { typing, comes } = this
    if (!typing || this.saving) return
    const { draft, what } = typing
    if (!typing.isTouched && (draft.ground || what.kind !== 'paper')) return this.leaveForm()
    if (draft.kind === 'requirement' && !draft.form.goes && !draft.form.name.trim()) {
      typing.lacks = 'name'
      return this.toField('name')
    }
    this.saving = true
    this.draw()
    try {
      let isNews = false
      await this.byOwnHand(() => this.rewrite({ ...what, title: this.titleOf(draft, what) }, (there) => {
        const { text, met } = onto(draft, there)
        // Somebody changed the same words a moment ago, and the person does not know of it yet.
        isNews = there !== comes.theirs && (met === 'over' || met === 'gone')
        return isNews ? null : text
      }))
      this.saving = false
      if (isNews) return this.draw()
      this.desk.drafts.drop(typing.key)
      if (this.typing === typing) this.closeAt({ ...what, name: draft.kind === 'requirement' ? calledIn(draft) : null })
    } catch (error) {
      this.fail(error, 'It was not saved')
    } finally {
      this.saving = false
      this.draw()
    }
  }
  // closeAt closes the form once it is saved: what it was about stands there, maybe under another name.
  closeAt(what) {
    this.typing.what = what
    this.closeForm()
    this.aloud('Saved')
  }
  titleOf({ of, form }, { kind, path }) {
    if (kind === 'paper') return `${this.thing?.texts.has(path) ? 'Change' : 'Write'} ${calledPaper(path)}`
    if (kind === 'purpose') return `Say what ${SPEC.exec(path)[1]} is for`
    return `${form.goes ? 'Remove' : of === null ? 'Add' : 'Change'} ${named(form.goes ? of : form.name.trim())}`
  }

  // drop takes a requirement out of the change that is open, which says nothing of it any more.
  async drop({ path, name }) {
    const { typing } = this
    const what = { change: this.shown.name, kind: 'requirement', path, name }
    try {
      this.saving = true // what is typed in the form is not held against a file that says nothing of it any more
      await this.byOwnHand(() => this.rewrite({ ...what, title: `Take ${named(name)} out of the change` }, (text) => {
        const left = withoutRequirement(text, name)
        return left && spared(text, left)
      }))
      this.saving = false
      this.desk.drafts.drop(keyOf(what))
      if (typing?.key !== keyOf(what)) return
      if (typing.isTouched) this.letGoOf = { key: typing.key, draft: typing.draft }
      this.closeForm()
    } catch (error) {
      this.fail(error, 'It was not taken out')
    } finally {
      this.saving = false
      this.draw()
    }
  }

  // tick says of a task that it is done, or that it is not.
  async tick(path, { n, text, done, line }) {
    if (!this.canType) return
    const title = `${done ? 'Untick' : 'Tick'} ${named([n, text].filter(Boolean).join(' '))}`
    try {
      await this.byOwnHand(() => this.rewrite({ change: this.shown.name, path, title }, (there) => ticked(there, { n, text, done, line })))
    } catch (error) {
      this.fail(error, 'The task was not ticked')
    }
  }
}
