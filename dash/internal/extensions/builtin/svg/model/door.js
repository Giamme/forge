// door.js: what the studio's pages ask, in any window of the app, of the one that runs unseen, where the small model is
// (room.js). All that it draws is drawn there, one picture after the other, so the graphics card has the model once. The
// kit's background.js says how they talk; a picture goes as a file that the extension keeps for itself.
//   stands                                       whether the model can run there: {card, why}, and what it is at (now)
//   draw {id, picture, take, freedom, project}   draws a picture, a path among its own files; take is what the page knows of
//                                                the result. Answers the result's id once it is kept, or null
//   draw {id, freedom}                           goes on with a drawing that is not done: id is the result's `rest`
//   stop {id}                                    no more of it: what is there is the drawing
// Every page is told {now}: what it is at, as room.js says it, or null.
//
// While it draws there is a note of how far it is (notes.js). When its page ends, the next one goes on from there: as soon as
// it is asked again, and by itself where nobody asks and that was a moment ago. Later it makes a result of what is there.
import { answers } from '../~kit/background.js'
import { Takes } from '../doc/takes.js'
import { soon } from '../view/soon.js'
import { Notes, OWN } from './notes.js'
import { finished } from './text.js'
import { Told } from './wrong.js'

const OFTEN = 10_000 // ms between two notes of how far it is
const AGAIN = 5000 // ms until a page that still waits for a drawing has asked for it again
const MOMENT = 2 * 60_000 // ms: a page that ended less long ago was loaded again, or its window closed while another is
// open. A page that nobody sees may note it only once a minute, since the browser holds its timers back.
const TRIES = 2 // times in a row that a page may end under a drawing before the model goes on with it only at a press
const BROKE_OFF = ['stopped', 'failed', 'gone'] // what ended a drawing that the model can go on with

async function open(path) {
  const answer = await fetch(`${OWN}/${path}`)
  if (!answer.ok) throw new Error('The picture that was to be drawn is gone.')
  const bitmap = await createImageBitmap(await answer.blob())
  return { bitmap, width: bitmap.width, height: bitmap.height }
}

export class Door {
  // read makes a picture of one of the extension's own files: {bitmap, width, height}.
  constructor(bridge, room, { read = open, often = OFTEN, again = AGAIN } = {}) {
    Object.assign(this, { bridge, room, read, often })
    this.takes = new Takes(bridge)
    this.notes = new Notes(bridge.files)
    this.stops = new Map()
    this.waits = [] // results of a project that the app does not show now: {project, take, done, failed}
    this.tell = answers(bridge, { stands: () => this.stands(), draw: async (asked) => (await this.draw(asked))?.id ?? null, stop: ({ id }) => this.stops.get(id)?.abort() })
    bridge.on('project.changed', () => this.keep())
    this.takeUp(again)
  }

  async stands() {
    return { ...(await this.room.stands()), now: this.room.now }
  }

  // draw draws a picture, or goes on with one that it has a note of, and answers the result, or null.
  async draw({ id, freedom, ...asked }) {
    const stop = new AbortController()
    this.stops.set(id, stop)
    try {
      const before = await this.notes.read(id)
      const note = { ...asked, ...before, freedom }
      if (!note.picture) throw new Told('What there was of this drawing is gone. Draw it again.')
      note.tries = before && !('why' in before) ? (before.tries ?? 0) + 1 : 0 // nothing says what ended it: its page did
      delete note.why
      delete note.made
      this.notes.write(id, note)
      return await this.work(id, note, stop.signal)
    } finally {
      this.stops.delete(id)
    }
  }

  // work has the model draw what a note says, from where that is, and makes a result of it, also of what is there when it
  // fails.
  async work(id, note, signal) {
    const { take, freedom, said, seconds: before = 0 } = note
    const write = soon(() => 'why' in note || this.notes.write(id, note), this.often)
    const far = ({ seconds, ...so }) => {
      Object.assign(note, so, { seconds: before + seconds })
      write()
    }
    let wrong = null
    try {
      if (note.tries > TRIES) throw new Told('The page that draws ended at it more than once: this computer may have too little memory for the small model.')
      const picture = await this.read(note.picture)
      note.size = { width: picture.width, height: picture.height }
      const { why } = await this.room.draw(picture, { id, name: take.title, from: take.from, freedom, said, far, signal })
      picture.bitmap.close?.()
      note.why = why
    } catch (error) {
      note.why = 'failed'
      wrong = error
    }
    const made = await this.result(id, note)
    if (wrong) throw wrong
    return made
  }

  // result makes one of what a note says, once its project is the one before the person, and answers it, or null where
  // nothing is drawn yet. The model can go on with one that broke off: its note stays.
  async result(id, note) {
    const { take, project, freedom, said, text, seconds, size, why } = note
    const drawing = text && finished(text, size)
    if (!drawing) {
      this.notes.forget(id, note)
      return null
    }
    await this.notes.write(id, note) // the page may end before the project is there
    const rest = BROKE_OFF.includes(why)
    const made = await new Promise((done, failed) => {
      const more = { engine: 'model', settings: { freedom }, tokens: said.length, seconds, ...(why && { why }), ...(rest && { rest: id }) }
      this.waits.push({ project, take: { ...take, text: drawing, ...more, instead: id }, done, failed })
      this.keep()
    })
    if (rest) this.notes.write(id, { ...note, made: true })
    else this.notes.forget(id, note)
    return made
  }

  // keep puts what was drawn among the results of its project, once that is the one before the person.
  async keep() {
    if (!this.waits.length) return
    const project = await this.bridge.project.get().catch(() => null)
    const mine = this.waits.filter((one) => one.project === project?.id)
    this.waits = this.waits.filter((one) => !mine.includes(one))
    for (const { take, done, failed } of mine) await this.takes.add(take).then(([made]) => done(made), failed)
  }

  // takeUp is for the drawings whose page ended before they were among the results, and that nobody asks for again.
  async takeUp(again) {
    const left = await this.notes.left()
    const now = Date.now()
    await new Promise((then) => setTimeout(then, again))
    for (const { id, modified } of left) {
      const note = await this.notes.read(id)
      if (!note || note.made || this.stops.has(id)) continue
      if (now - modified < MOMENT && !('why' in note)) this.goOn(id, note)
      else this.leave(id, { why: 'gone', ...note }).catch(() => {}) // it stays for the next time
    }
    await this.notes.tidy()
  }

  // goOn has the model draw the rest by itself, and says where that is.
  async goOn(id, { take, freedom }) {
    try {
      const made = await this.draw({ id, freedom })
      if (!made || made.why === 'stopped') return
      await this.say(`${take.title} is drawn`, 'Its window went away in the middle, and the small model went on by itself. It waits under Results.', 'green')
    } catch (error) {
      await this.say(`${take.title} is not done`, error.message, 'red')
    }
  }

  // leave makes a result of what there is. What had ended, and only waited for its project, goes without a word.
  async leave(id, note) {
    if (!(await this.result(id, note)) || note.why !== 'gone') return
    await this.say(`${note.take.title} is not done`, 'Its window went away while the small model drew it. What there was waits under Results, and the model can go on from there.', 'amber')
  }

  say = (title, description, lamp) => this.bridge.ui.toast({ title, description, lamp }).catch(() => {})
}
