// studio.js: what the parts of the page share: the project's scripts and sounds, the script that is open, or the document
// that is read aloud, the voices, and what is heard. home.js, page.js, player.js and the others draw it.
import { Steps } from '../~kit/steps.js'
import { Doc } from '../doc/doc.js'
import { fileName, FOLDER, free, Library, nameOf } from '../doc/library.js'
import { empty, line, lines, pauseAfter, seconds, spoken } from '../doc/script.js'
import { listen } from '../doc/text.js'
import { Engine } from '../engine/engine.js'
import { Sounds } from '../engine/sounds.js'
import { VOICES, voiceById } from '../engine/voices.js'
import { shown } from '../sound/job.js'
import { record } from '../sound/record.js'
import { Model } from './model.js'
import { rested, soon } from './soon.js'
import { Speaker } from './speaker.js'
import { Tape } from './tape.js'
import { changed } from './text.js'
import { bytes } from './words.js'

export const YOU = 'You'
const DRAFT = 'draft' // the id of what is written on the first page
const MARKED = 2400 // ms that what an AI changed is marked
const WRITES = 450 // ms after the last key that a line's sound is made
const SAID = 6000 // ms that the bar under a script says which file was made

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

export class Studio {
  constructor(bridge, { readOnly = false, draw = () => {}, engine = null } = {}) {
    this.bridge = bridge
    this.locked = readOnly // whether the app lets nothing be changed
    this.paint = draw
    this.frame = 0
    this.project = undefined // {id, name, root}, or null when none is picked; undefined until the app said
    this.model = new Model(this)
    this.engine = engine ?? new Engine(bridge)
    const fail = (error) => this.fail(error)
    this.sounds = new Sounds(this.engine, { words: () => this.library?.words ?? {}, tell: () => this.came() })
    this.speaker = new Speaker(this.sounds, { tell: () => this.turned(), fail })
    this.tape = new Tape({ tell: () => this.draw(), fail })
    this.draft = { text: '', voice: VOICES[0].id } // what is written on the first page
    this.saving = null // {path, share, stop}: files that are being made
    this.made = null // {name, size}: what was just made of the open script
    this.went = 0 // how often the page has gone somewhere: what comes late leaves a person where they went since
    this.busy = Promise.resolve() // what turn waits for
    this.drawSoon = soon(() => this.draw(), 80)
    this.wantSoon = rested(() => this.want(), WRITES)
    this.clear()
  }

  clear() {
    this.went++
    this.hush()
    this.library = null
    this.steps = null
    this.loaded = false
    this.place = 'home' // or script, words, aloud
    this.doc = null // the script that is open
    this.reading = null // or the document that is read aloud: {path, title, script}
    this.at = null // the id of the line that the hands are at
    this.hands = null // where they are to be once the page is drawn: {id, at}
    this.picked = new Set() // the ids of lines that are picked as a whole
    this.seen = [] // the lines that show, whose sounds are wanted
    this.marks = new Map() // the ids of lines that somebody else has just changed
    this.thrown = null // the sound that was deleted last: {path, trash}
    this.running = false // whether the agent of the chat is at work
  }

  // script is what the page of a script shows: an open one, or a document as one.
  get script() {
    return this.doc?.script ?? this.reading?.script ?? null
  }

  get readOnly() {
    return this.locked || !this.doc
  }

  draw() {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0
      this.paint()
    })
  }

  now() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.paint()
  }

  // ---- the project

  async start(project) {
    this.clear()
    this.project = project
    this.draw()
    if (!project || project.missing) return
    const own = this.bridge.for(project) // what is still on its way when another one is picked goes to this one
    const [library, steps] = [new Library(own, { docs: true }), new Steps(own, { folder: FOLDER })]
    await Promise.all([library.load(), steps.load()])
    if (this.project !== project) return
    Object.assign(this, { library, steps, loaded: true })
    this.draw()
  }

  // reload takes in what changed in the project's files.
  async reload() {
    const { library, doc } = this
    if (!library) return
    await library.load()
    if (library !== this.library) return
    if (doc && doc === this.doc) await this.follow(doc)
    this.see(this.seen.map(({ id }) => id))
    this.draw()
  }

  // follow takes in what somebody else wrote in the open script, and marks it.
  async follow(doc) {
    const kept = ({ id, text, who, pause }) => [id, JSON.stringify([text.trim(), who, pause])]
    const before = new Map(doc.script.items.map(kept))
    const same = doc.text
    if (!(await doc.follow())) {
      if (doc !== this.doc) return
      this.go('home')
      if (doc !== this.stepping) this.say(`${nameOf(doc.path)} is not there any more`, undefined, 'amber')
      return
    }
    if (doc.text === same || doc !== this.doc) return
    if (doc !== this.stepping) this.mark(doc.script.items.filter((item) => before.get(item.id) !== kept(item)[1]).map(({ id }) => id))
    this.begun(doc)
  }

  mark(ids) {
    if (!ids.length) return
    const until = Date.now() + MARKED
    for (const id of ids) this.marks.set(id, until)
    wait(MARKED + 20).then(() => {
      for (const [id, end] of this.marks) if (end <= Date.now()) this.marks.delete(id)
      this.draw()
    })
  }

  // ---- places

  go(place) {
    this.went++
    this.leave()
    this.place = place
    this.draw()
  }

  hush() {
    this.speaker.stop()
    this.tape.stop()
  }

  leave() {
    this.doc?.flush().catch((error) => this.fail(error))
    this.hush()
    Object.assign(this, { doc: null, reading: null, at: null, hands: null, seen: [], made: null })
    this.picked.clear()
    this.marks.clear()
  }

  // open shows a script, unless the person went somewhere else before it was read.
  async open(path) {
    const went = ++this.went
    const doc = await Doc.open(this.steps, path, (error) => (error ? this.fail(error) : this.draw()))
    if (went !== this.went) return
    this.leave()
    this.begun(doc)
    Object.assign(this, { doc, place: 'script' })
    this.draw()
  }

  // begun gives a script with no line in it one to write in.
  begun({ script }) {
    if (!lines(script).length && !this.locked) script.items.push(line('', voiceById(this.draft.voice).name))
  }

  // read shows a document of the project, to listen to, unless the person went somewhere else before it was read. It says
  // whether it shows.
  async read(path) {
    const went = ++this.went
    const { text } = await this.bridge.files.read({ folder: '.', path })
    if (went !== this.went) return false
    this.listen(listen(text ?? '', { name: nameOf(path), who: voiceById(this.draft.voice).name, markdown: /\.md$/i.test(path) }), path)
    return true
  }

  listen(script, path = null) {
    this.go('script')
    this.reading = { path, script }
    this.draw()
  }

  // keep makes a script of the project of what is read aloud.
  async keep() {
    const { script } = this.reading
    const items = script.items
      .filter(({ kind, look }) => kind !== 'note' && look !== 'title')
      .map(({ look, added, ...item }) => (look === 'head' ? { id: item.id, kind: 'part', text: added ? item.text.slice(0, -1) : item.text } : item))
    return this.make({ ...script, items })
  }

  // make writes a new script and opens it, unless the person went somewhere else before it was written. It says whether
  // it is open.
  async make(script = empty('New script')) {
    this.must()
    const { library, steps } = this
    const went = ++this.went
    const path = await library.make(steps, script, YOU)
    await library.load()
    if (went === this.went) await this.open(path)
    this.draw()
    return this.doc?.path === path
  }

  // named has the file of the open script be called as the script is now, if it was so before: was is the name it had.
  async named(was) {
    const { doc, library } = this
    const to = fileName(doc.script.title)
    if (this.locked || !doc.script.title.trim() || nameOf(doc.path) === to || nameOf(doc.path).replace(/-\d+$/, '') !== fileName(was)) return
    const taken = new Set(library.scripts.map(({ path }) => path.toLowerCase()))
    const folder = doc.path.slice(0, doc.path.lastIndexOf('/') + 1)
    await doc.rename(free(`${folder}${to}.md`, (path) => taken.has(path.toLowerCase())), YOU)
    await library.load()
    this.draw()
  }

  async copy({ script }) {
    await this.make({ ...structuredClone(script), title: `${script.title || 'Script'} copy`, file: {} })
  }

  // turn has a press wait for the one before it: only then it is known what there is to delete, or to take back. Where
  // no project was read yet, or another one is picked by then, there is nothing to do.
  turn(work) {
    const { library } = this
    const mine = this.busy.then(() => (library && library === this.library ? work() : undefined))
    this.busy = mine.catch(() => {})
    return mine
  }

  remove = ({ path, title }) =>
    this.turn(async () => {
      this.must()
      if (!this.library.scripts.some((one) => one.path === path)) return
      if (this.doc?.path === path) this.go('home')
      await this.steps.run({ title: `Delete ${title}`, by: YOU }, (work) => work.remove(path))
      await this.reload()
      this.say(`${title} is deleted`, 'Undo brings it back.')
    })

  throwAway = ({ path, name }) =>
    this.turn(async () => {
      this.must()
      if (!this.library.sounds.some((one) => one.path === path)) return
      if (this.tape.id === path) this.tape.stop()
      const { trash } = await this.bridge.files.remove({ folder: '.', path })
      this.thrown = { path, name, trash }
      await this.reload()
      this.say(`${name} is deleted`, 'Undo brings it back.')
    })

  // ---- what is heard

  // heard are a script's lines as they are played: {id, voice, text, pause}. What is empty is not heard.
  get heard() {
    const { script } = this
    return script ? lines(script).filter(({ text }) => text.trim()).map((item) => ({ id: item.id, who: item.who, ...spoken(script, item), pause: pauseAfter(item) })) : []
  }

  // want says which sounds to make: those that are about to be heard first, then those of the lines that show.
  want() {
    if (this.model.ready) this.sounds.want([...this.speaker.ahead(), ...this.seen])
  }

  // see is told which lines show.
  see(ids) {
    const all = new Map(this.heard.map((one) => [one.id, one]))
    this.seen = ids.map((id) => all.get(id)).filter(Boolean)
    this.want()
  }

  // came is told that there is more of a sound.
  came() {
    this.speaker.came()
    this.drawSoon()
  }

  turned() {
    this.want()
    this.draw()
  }

  // play begins at a line of the open script, some seconds into it, and goes on to the end; or says only that one.
  play(id = this.at, { at = 0, only = false } = {}) {
    if (!this.model.ready) return
    this.tape.stop()
    const { heard } = this
    if (!heard.length) return
    const from = this.heardAt(id) ?? heard[0]
    this.speaker.play(() => this.heard, { id: from.id, at: from.id === id ? at : 0, until: only ? from.id : null })
  }

  // heardAt is the first line that is heard from a place on, which may be a part's name or an empty line.
  heardAt(id) {
    const { items } = this.script
    const i = items.findIndex((item) => item.id === id)
    if (i < 0) return null
    const all = new Map(this.heard.map((one) => [one.id, one]))
    return items.slice(i).map((item) => all.get(item.id)).find(Boolean) ?? null
  }

  toggle() {
    const { speaker } = this
    if (speaker.runs) speaker.pause()
    else if (speaker.state === 'paused') speaker.resume()
    else if (this.script) this.play()
    else this.playDraft()
  }

  // second is when in a line a letter is said, as far as its sound is there.
  second(id, at) {
    const one = this.heard.find((line) => line.id === id)
    for (const { from, marks } of (one && this.sounds.of(one)?.pieces) ?? []) for (const mark of marks) if (mark.end > at) return from + mark.from
    return 0
  }

  // step goes to the line before or after the one that is heard.
  step(by) {
    const { heard, speaker } = this
    const i = heard.findIndex(({ id }) => id === (speaker.place?.id ?? this.at))
    const to = heard[Math.max(0, Math.min(heard.length - 1, i + by))]
    if (to) this.play(to.id)
  }

  // seek goes to a second of the whole.
  seek(second) {
    const { timeline } = this
    const row = timeline.findLast(({ from }) => from <= second) ?? timeline[0]
    if (row) this.play(row.id, { at: Math.max(0, Math.min(second - row.from, row.seconds - 0.05)) })
  }

  get draftLine() {
    return { id: DRAFT, who: voiceById(this.draft.voice).name, voice: this.draft.voice, text: this.draft.text, pause: 0 }
  }

  playDraft() {
    if (!this.draft.text.trim() || !this.model.ready) return
    this.tape.stop()
    this.speaker.play(() => [this.draftLine])
  }

  // timeline is where each line is in the whole, in seconds: as long as its sound is, or as it is likely to be.
  get timeline() {
    const { heard } = this
    let from = 0
    return heard.map((one, i) => {
      const sound = this.sounds.of(one)
      const row = { id: one.id, from, seconds: sound?.done ? sound.seconds : Math.max(sound?.seconds ?? 0, seconds(one.text)), sound, pause: i < heard.length - 1 ? one.pause : 0 }
      from += row.seconds + row.pause
      return row
    })
  }

  // where is how far it is in the whole, in seconds.
  get where() {
    const { place } = this.speaker
    const row = place && this.timeline.find(({ id }) => id === place.id)
    return row ? row.from + Math.min(place.at, row.seconds) : 0
  }

  // ---- changes

  must() {
    if (this.locked) throw new Error('The app runs read-only: nothing can be changed')
    if (!this.loaded) throw new Error('Pick a project first: this is kept among its files')
  }

  // edit makes a change of the open script as one step. work may answer where the hands are then: {id, at}.
  edit(title, work, how) {
    this.must()
    let hands = null
    const saved = this.doc.change(title, (script) => void (hands = work(script)), { by: YOU, ...how })
    if (hands?.id) this.hands = hands
    this.see(this.seen.map(({ id }) => id))
    this.draw()
    saved.then(() => this.draw(), (error) => this.fail(error))
  }

  // type is an edit that goes on while somebody writes.
  type(title, join, work) {
    this.must()
    let hands = null
    this.doc.type(title, join, (script) => void (hands = work(script)))
    if (hands?.id) this.hands = hands
    const all = new Map(this.heard.map((one) => [one.id, one]))
    this.seen = this.seen.map(({ id }) => all.get(id)).filter(Boolean)
    this.wantSoon()
    this.draw()
  }

  get canBack() {
    if (this.locked || !this.loaded) return {}
    if (this.doc) return { undo: this.doc.undoes, redo: this.doc.redoes }
    if (this.thrown) return { undo: { title: `Delete ${this.thrown.name}` } }
    return { undo: this.steps.undoes(), redo: this.steps.redoes() }
  }

  // back takes the last step back, or does it again: that of the open script, or any where none is open. A press is for
  // the script it was made in, also when the person has opened another by its turn.
  back = (undo = true) => {
    const { doc } = this
    return this.turn(() => this.takeBack(undo, this.library.scripts.some(({ path }) => path === doc?.path) ? doc : this.doc))
  }

  async takeBack(undo, doc) {
    this.must()
    const { thrown } = this
    if (undo && !doc && thrown) {
      this.thrown = null
      await this.bridge.files.restore({ folder: '.', path: thrown.path, trash: thrown.trash })
      return this.reload()
    }
    this.stepping = doc // the person knows where its file went, if this takes it away
    const before = doc?.script.items
    try {
      await (doc ? doc[undo ? 'undo' : 'redo']() : this.steps[undo ? 'undo' : 'redo']())
    } finally {
      await this.reload()
      this.stepping = null
    }
    if (doc && doc === this.doc) this.toChange(before)
    return undefined
  }

  // toChange puts the hands where a step that was taken back changed something.
  toChange(before) {
    const { items } = this.doc.script
    const was = new Map(before.map((item, i) => [item.id, { ...item, after: before[i - 1]?.id }]))
    const other = items.find(({ id, text, who, pause }) => !was.has(id) || was.get(id).text !== text || was.get(id).who !== who || was.get(id).pause !== pause)
    const gone = before.findIndex(({ id }) => !items.some((item) => item.id === id))
    const moved = items.find(({ id }, i) => was.get(id)?.after !== items[i - 1]?.id)
    const to = other ?? (gone >= 0 ? items[Math.min(gone, items.length - 1)] : moved)
    if (!to) return
    const { from, text } = changed(was.get(to.id)?.text ?? '', to.text)
    this.hands = { id: to.id, at: other ? from + text.length : to.text.length }
    this.draw()
  }

  // save makes files of lines that are heard: how is as record.js takes it.
  async save(some, how) {
    this.must()
    if (this.saving) throw new Error('Another sound is being made: wait for it, or stop it')
    const stop = new AbortController()
    const mine = { path: how.path, share: 0, stop: () => stop.abort() }
    const { went } = this
    Object.assign(this, { saving: mine, made: null })
    this.draw()
    try {
      const made = await shown(this.bridge, `Making ${how.path.split('/').at(-1)}`, ({ on, signal }) => record(this.bridge.files, this.sounds, some, { ...how, on, signal }), {
        stop,
        on: (share) => {
          mine.share = share
          this.drawSoon()
        },
      })
      const size = made.reduce((n, one) => n + one.size, 0)
      const name = made.length > 1 ? `${made.length} sounds` : made[0].path.split('/').at(-1)
      await this.reload()
      // The bar under the script says so where the person looks, and the app where they went on.
      if (this.doc && went === this.went) this.sayMade({ name, size })
      else this.say(`${name} ${made.length > 1 ? 'are' : 'is'} in the project`, bytes(size))
      return made
    } finally {
      this.saving = null
      this.draw()
    }
  }

  sayMade(made) {
    this.made = made
    wait(SAID).then(() => {
      if (this.made !== made) return
      this.made = null
      this.draw()
    })
  }

  // attempt runs what a person asked for, and says what went wrong.
  async attempt(work) {
    try {
      return await work()
    } catch (error) {
      this.fail(error)
      return undefined
    }
  }

  // unwritten says why the file of a script did not get what was written in it, for as long as it does not have it.
  get unwritten() {
    return this.steps?.owing[0]?.owed.why ?? null
  }

  fail(error) {
    this.draw()
    // What a file did not get stands in a line of its own.
    if (error?.kind === 'cancelled' || this.steps?.owing.some((doc) => doc.owed.why === error)) return
    this.bridge.ui.toast({ title: error?.message ?? String(error), lamp: 'red' }).catch(() => {})
  }

  say = (title, description, lamp = 'green') => this.bridge.ui.toast({ title, description, lamp }).catch(() => {})
}
