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
// While it draws there is a note of how far it is (notes.js). When its page ends, the next one goes on from there as soon as
// it is asked again, and makes a result of what is there when nobody asks.
import { answers } from '../~kit/background.js'
import { Takes } from '../doc/takes.js'
import { soon } from '../view/soon.js'
import { Notes, OWN } from './notes.js'
import { finished } from './text.js'
import { Told } from './wrong.js'

const OFTEN = 10_000 // ms between two notes of how far it is
const AGAIN = 5000 // ms until a page that still waits for a drawing has asked for it again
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
    this.tell = answers(bridge, { stands: () => this.stands(), draw: (asked) => this.draw(asked), stop: ({ id }) => this.stops.get(id)?.abort() })
    bridge.on('project.changed', () => this.keep())
    this.takeUp(again)
  }

  async stands() {
    return { ...(await this.room.stands()), now: this.room.now }
  }

  async draw({ id, freedom, ...asked }) {
    const stop = new AbortController()
    this.stops.set(id, stop)
    try {
      const note = { ...asked, ...(await this.notes.read(id)), freedom }
      if (!note.picture) throw new Told('What there was of this drawing is gone. Draw it again.')
      delete note.why
      delete note.made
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

  // result makes one of what a note says, once its project is the one before the person, and answers its id, or null where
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
    for (const { take, done, failed } of mine) await this.takes.add(take).then(([made]) => done(made.id), failed)
  }

  // takeUp makes results of the drawings whose page ended before they were among them, and that nobody asks for again.
  async takeUp(again) {
    const ids = await this.notes.ids()
    await new Promise((then) => setTimeout(then, again))
    for (const id of ids) {
      const note = await this.notes.read(id)
      if (note && !note.made && !this.stops.has(id)) this.leftOver(id, { why: 'gone', ...note }).catch(() => {}) // it stays for the next time
    }
    await this.notes.tidy()
  }

  async leftOver(id, note) {
    if (!(await this.result(id, note)) || note.why !== 'gone') return
    const description = 'Its window went away while the small model drew it. What there was waits under Results, and the model can go on from there.'
    await this.bridge.ui.toast({ title: `${note.take.title} is not done`, description, lamp: 'amber' })
  }
}
