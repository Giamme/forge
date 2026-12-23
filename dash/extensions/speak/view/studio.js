// studio.js: what the parts of the page share: the project's scripts and sounds, the script that is open, or the document
// that is read aloud, the voices, and what is heard. home.js, script.js, player.js and the others draw it.
import { Steps } from '../~kit/steps.js'
import { Doc } from '../doc/doc.js'
import { FOLDER, Library, nameOf } from '../doc/library.js'
import { empty, line, lines, pauseAfter, PAUSE, seconds, spoken } from '../doc/script.js'
import { listen } from '../doc/text.js'
import { Engine } from '../engine/engine.js'
import { Sounds } from '../engine/sounds.js'
import { VOICES, voiceById } from '../engine/voices.js'
import { Model } from './model.js'
import { soon } from './soon.js'
import { Speaker } from './speaker.js'
import { Tape } from './tape.js'

export const YOU = 'You'
const DRAFT = 'draft' // the id of what is written on the first page
const MARKED = 2400 // ms that what an AI changed is marked

export class Studio {
  constructor(bridge, { readOnly = false, draw = () => {}, engine = null, audio } = {}) {
    this.bridge = bridge
    this.locked = readOnly // whether the app lets nothing be changed
    this.paint = draw
    this.frame = 0
    this.project = undefined // {id, name, root}, or null when none is picked; undefined until the app said
    this.model = new Model(this)
    this.engine = engine ?? new Engine(bridge)
    const fail = (error) => this.fail(error)
    this.sounds = new Sounds(this.engine, { words: () => this.library?.words ?? {}, tell: () => this.came() })
    this.speaker = new Speaker(this.sounds, { tell: () => this.turned(), fail, audio })
    this.tape = new Tape({ tell: () => this.draw(), fail, audio })
    this.draft = { text: '', voice: VOICES[0].id } // what is written on the first page
    this.seen = [] // the lines that show, whose sounds are wanted
    this.went = 0 // how often the page has gone somewhere: what comes late leaves a person where they went since
    this.drawSoon = soon(() => this.draw(), 80)
    this.clear()
  }

  clear() {
    this.speaker.stop()
    this.tape.stop()
    this.library = null
    this.steps = null
    this.loaded = false
    this.place = 'home' // or script, words, aloud
    this.doc = null // the script that is open
    this.reading = null // or the document that is read aloud: {path, title, script}
    this.at = null // the id of the line that the hands are at
    this.marks = new Map() // the ids of lines that somebody else has just changed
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
    const [library, steps] = [new Library(this.bridge), new Steps(this.bridge, { folder: FOLDER })]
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
    this.want()
    this.draw()
  }

  // follow takes in what somebody else wrote in the open script, and marks it.
  async follow(doc) {
    const before = new Map(doc.script.items.map((item) => [item.id, JSON.stringify([item.text, item.who])]))
    const same = doc.text
    if (!(await doc.follow())) {
      if (doc !== this.doc) return
      this.go('home')
      if (doc !== this.stepping) this.say(`${nameOf(doc.path)} is not there any more`, undefined, 'amber')
      return
    }
    if (doc.text === same || doc !== this.doc) return
    this.mark(doc.script.items.filter((item) => before.get(item.id) !== JSON.stringify([item.text, item.who])).map(({ id }) => id))
  }

  mark(ids) {
    if (!ids.length) return
    const until = Date.now() + MARKED
    for (const id of ids) this.marks.set(id, until)
    setTimeout(() => {
      for (const [id, end] of this.marks) if (end <= Date.now()) this.marks.delete(id)
      this.draw()
    }, MARKED + 20)
  }

  // ---- places

  go(place) {
    this.went++
    if (place !== 'script') this.leave()
    this.place = place
    this.draw()
  }

  leave() {
    if (!this.script) return
    this.doc?.flush().catch((error) => this.fail(error))
    this.speaker.stop()
    Object.assign(this, { doc: null, reading: null, at: null, seen: [] })
    this.marks.clear()
  }

  // open shows a script, unless the person went somewhere else before it was read.
  async open(path) {
    const went = ++this.went
    const doc = await Doc.open(this.steps, path)
    if (went !== this.went) return doc
    this.leave()
    Object.assign(this, { doc, place: 'script' })
    this.draw()
    return doc
  }

  // read shows a document of the project to listen to.
  async read(path) {
    const went = ++this.went
    const { text } = await this.bridge.files.read({ folder: '.', path })
    if (went !== this.went) return
    this.listen(listen(text ?? '', { name: nameOf(path), who: voiceById(this.draft.voice).name, markdown: /\.md$/i.test(path) }), path)
  }

  listen(script, path = null) {
    this.leave()
    Object.assign(this, { reading: { path, script }, place: 'script' })
    this.draw()
  }

  // keep makes a script of the project of what is read aloud.
  async keep() {
    this.must()
    const { script } = this.reading
    const items = script.items.map(({ look, ...item }) => (look === 'head' ? { id: item.id, kind: 'part', text: item.text.replace(/\.$/, '') } : item)).filter((item) => item.kind !== 'note')
    return this.make({ ...script, items: items.filter((item, i) => !(i === 0 && item.text.replace(/\.$/, '') === script.title)) })
  }

  // make writes a new script and opens it.
  async make(script = { ...empty('New script'), items: [] }) {
    this.must()
    const path = await this.library.make(this.steps, script, YOU)
    await this.library.load()
    await this.open(path)
    return path
  }

  // ---- what is heard

  // linesOf are a script's lines as they are played: {id, voice, text, pause}. What is empty is not heard.
  get heard() {
    const { script } = this
    return script ? lines(script).filter(({ text }) => text.trim()).map((item) => ({ id: item.id, ...spoken(script, item), pause: pauseAfter(item) })) : []
  }

  // want says which sounds to make: those that are about to be heard first, then those of the lines that show.
  want() {
    if (!this.model.ready || !this.loaded) return
    this.sounds.want([...this.speaker.ahead(), ...this.seen])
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

  // can says whether the voices can be heard now, and asks for them where they are not here yet.
  can() {
    if (this.model.ready) return true
    if (this.model.file?.state !== 'getting') this.model.get()
    return false
  }

  // play begins at a line of the open script, or where it was paused.
  play(id, { at = 0, only = false } = {}) {
    if (!this.can()) return
    this.tape.stop()
    const { heard } = this
    if (!heard.length) return
    const from = heard.find((one) => one.id === id) ?? this.after(id) ?? heard[0]
    this.speaker.play(() => this.heard, { id: from.id, at, until: only ? from.id : null })
  }

  // after is the first line that can be heard after one that cannot, such as a part's name.
  after(id) {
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
    else this.play(this.at)
  }

  // step goes to the line before or after the one that is heard.
  step(by) {
    const { heard, speaker } = this
    const i = heard.findIndex(({ id }) => id === (speaker.place?.id ?? this.at))
    const to = heard[Math.max(0, Math.min(heard.length - 1, i + by))]
    if (to) this.play(to.id)
  }

  get draftLine() {
    return { id: DRAFT, voice: this.draft.voice, text: this.draft.text, pause: 0 }
  }

  playDraft() {
    if (!this.draft.text.trim() || !this.can()) return
    this.tape.stop()
    this.speaker.play(() => [this.draftLine])
  }

  // length is how long the script takes: what is known of its sounds, and what is likely of the rest.
  get timeline() {
    let at = 0
    const { heard } = this
    return heard.map((one, i) => {
      const sound = this.sounds.of(one)
      const own = sound?.done ? sound.seconds : Math.max(sound?.seconds ?? 0, seconds(one.text))
      const row = { id: one.id, from: at, seconds: own, sound }
      at += own + (i < heard.length - 1 ? one.pause : 0)
      return row
    })
  }

  // ---- changes

  must() {
    if (this.locked) throw new Error('The app runs read-only: nothing can be changed')
    if (!this.loaded) throw new Error('No project is picked')
  }

  // edit makes a change of the open script as one step.
  edit(title, work, how) {
    this.must()
    const saved = this.doc.change(title, work, { by: YOU, ...how })
    this.changed(saved)
    return saved
  }

  // type is an edit that goes on while somebody writes.
  type(title, join, work) {
    this.must()
    this.doc.type(title, join, work)
    this.changed(null)
  }

  changed(saved) {
    this.see(this.seen.map(({ id }) => id))
    this.draw()
    saved?.then(() => this.draw(), (error) => this.fail(error))
  }

  get canBack() {
    const of = this.doc ?? { undoes: this.steps?.undoes(), redoes: this.steps?.redoes() }
    return { undo: of.undoes, redo: of.redoes }
  }

  // back takes the last step back, or does it again: that of the open script, or any where none is open.
  async back(undo = true) {
    this.must()
    const { doc } = this
    this.stepping = doc // the person knows where its file went, if this takes it away
    const step = doc ? await (undo ? doc.undo() : doc.redo()) : (await this.steps[undo ? 'undo' : 'redo']())?.step
    await this.reload()
    this.stepping = null
    this.draw()
    return step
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

  fail(error) {
    this.draw()
    if (error?.kind === 'cancelled') return
    this.bridge.ui.toast({ title: error?.message ?? String(error), lamp: 'red' }).catch(() => {})
  }

  say = (title, description, lamp = 'green') => this.bridge.ui.toast({ title, description, lamp }).catch(() => {})
}

// fresh is a line for a script that has none yet, by whoever spoke last.
export const freshLine = (script, who = lines(script).at(-1)?.who ?? VOICES[0].name) => line('', who)
export { PAUSE }
