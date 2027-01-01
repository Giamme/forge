// comments.js: the comments on the open changes, through the app: what the files in their folders have, and what somebody does
// with one. That is done to the file as it is by then, so that nothing is lost of what others wrote meanwhile: another
// window, an agent, or a person whose branch was just merged.
import { changed, commentOf, COMMENTS, commentsOf, stateOf } from '../read/comments.js'
import { FOLDER } from './folder.js'

const NONE = { list: [], wrong: '' }
const LONGEST = 1000 // letters of the words that one is on: of more it is on the first
const place = (name) => ({ folder: FOLDER, path: `changes/${name}/${COMMENTS}` })
// later is now, or a time that has to be over by then: the clock of another computer may be ahead of this one's.
const later = (at = 0) => new Date(Math.max(Date.now(), at)).toISOString()
const lastOf = ({ at, answers }) => answers.at(-1)?.at ?? at

export class Comments {
  constructor(forge, git) {
    Object.assign(this, { forge, git })
    this.all = new Map() // name of a change -> {text, list, wrong}
    this.you = null // the name that git has for the person, '' for none, null while nobody asked
  }

  of = (name) => this.all.get(name) ?? NONE
  one = (name, n) => this.of(name).list.find((comment) => comment.n === n) ?? null

  // take makes comments of what was read: Map(name of a change -> {text, trouble} of its file).
  take(files) {
    this.all = new Map([...files].map(([name, { text, trouble }]) => {
      const was = this.all.get(name)
      return [name, was && was.text === text ? was : { text, ...(trouble ? { list: [], wrong: trouble } : commentsOf(text)) }]
    }))
  }

  // who asks git once how the person is called: what they write stands under that name.
  async who() {
    this.you ??= await this.git.who().catch(() => '')
    return this.you
  }
  isYours = ({ by, agent }) => !agent && by === (this.you ?? '')

  // change has work change the comments of a change, as they stand in the file.
  async change(name, work) {
    const text = await this.forge.files.update(place(name), (there) => changed(there, work))
    if (typeof text === 'string') this.all.set(name, { text, ...commentsOf(text) })
  }
  // at has work change one of them, which has to be there, and those some of them, of which one may be gone by now.
  at = (name, n, work) =>
    this.change(name, (all) => {
      const one = all.find((other) => other?.n === n)
      if (!one) throw new Error(`There is no comment ${n} on this change any more.`)
      return work(one, commentOf(one))
    })
  those = (name, numbers, work) =>
    this.change(name, (all) => {
      const own = all.filter((one) => numbers.includes(one?.n))
      for (const one of own) work(one, commentOf(one))
      return own.length > 0
    })

  // ---- what the person does

  // add puts a new one there, and answers with its number.
  async add(name, { file, requirement, words = '', before, after, text }) {
    const by = await this.who()
    let n = 0
    await this.change(name, (all) => {
      n = all.reduce((most, one) => Math.max(most, Number.isSafeInteger(one?.n) ? one.n : 0), 0) + 1
      const cut = words.length > LONGEST
      all.push({
        n, file, ...(requirement && { requirement }),
        ...(words && { words: words.slice(0, LONGEST), before, after: cut ? words.slice(LONGEST, LONGEST + 60) : after }),
        by, at: later(), text: text.trim(),
      })
    })
    return n
  }
  // edit has one say something else, and say adds something under it. Both are to be handed on then.
  edit = (name, n, text) => this.at(name, n, (one, { sent }) => void Object.assign(one, { text: text.trim(), at: later(sent + 1) }))
  async say(name, n, text) {
    const by = await this.who()
    return this.at(name, n, (one, comment) => {
      one.answers = [...(one.answers ?? []), { by, at: later(Math.max(comment.sent, lastOf(comment)) + 1), text: text.trim() }]
      delete one.done
    })
  }

  // remove takes one away that nobody got to see yet, and the file with the last of them.
  async remove(name, n) {
    await this.change(name, (all) => {
      const at = all.findIndex((one) => one?.n === n)
      return at < 0 ? false : void all.splice(at, 1)
    })
    const { text, list } = this.of(name)
    if (list.length || !text) return
    const there = await this.forge.files.read(place(name)).catch(() => ({}))
    if (there.text !== text) return
    await this.forge.files.remove(place(name))
    this.all.delete(name)
  }

  // sent notes that some were handed on, close that they are done, and again that one is not.
  sent = (name, numbers) => this.those(name, numbers, (one, comment) => void (one.sent = later(lastOf(comment))))
  close = (name, numbers) => this.those(name, numbers, (one, comment) => stateOf(comment) !== 'done' && (one.done = later()))
  again = (name, n) => this.those(name, [n], (one) => delete one.done)

  // ---- what an agent does

  // answer puts an answer under one, by an agent that is called so.
  answer = (name, n, text, by) =>
    this.at(name, n, (one, comment) => void (one.answers = [...(one.answers ?? []), { by, agent: true, at: later(lastOf(comment)), text: text.trim() }]))
}
