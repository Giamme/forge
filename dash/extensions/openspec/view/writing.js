// writing.js: what a person does to have a change written: a new one from their words, the chat with the Writer about one that
// is there, the questions that it asks, and the steps that take back what was written. The chat is the app's own, beside
// this page; which talk belongs to which change the desk knows (desk/writer.js).
import { Steps, touches } from '../~kit/steps.js'
import { outlined } from '../desk/told.js'
import { clip, plural } from '../desk/words.js'
import { calledBy } from '../read/change.js'
import { begun, isName, nameFrom, rulesFor } from '../write/paper.js'
import { App } from './app.js'
import { openNew } from './new.js'

const CHAT = 'writer'
const YOU = 'You'
const ITEM = 2400 // letters of what is open that go with a message: the Writer reads the rest itself
const MARKED = 1500
const LATE = 15 * 60_000 // ms after which a talk that begins is none of a new change's any more
const ASKED = 16 // questions that the chat takes
const SOON = 2500 // ms in which a talk begins when nothing is in its way

// first is the line by which the page calls a talk that has no change yet.
export const first = (words) => clip(words.trim().split('\n')[0].replace(/\s+/g, ' '), 80)

export class Writing extends App {
  // startOver is for another project: it has steps of its own.
  startOver() {
    this.steps = new Steps(this.desk.forge, { folder: 'openspec' })
    this.beginning = null // {words, at, shown, known, done} of a new change whose talk has not begun yet, with what was open then, and the talks that were known
    this.said = null // {talk, shown, there} since somebody spoke in the chat: what was open then, and the changes that the Writer can write to there while the page stays at that
    this.toldChat = ''
  }

  // ---- the chat

  get canWrite() {
    return !this.readOnly && !!this.forge.chat
  }
  chat = (what, fields) => this.forge.chat[what]({ chat: CHAT, ...fields }).catch((error) => this.fail(error, 'The chat did not open'))

  // talkTo opens the chat in the talk of a change, with words for the person to send where there are any.
  talkTo = ({ name }, text) => this.chat('open', { talk: this.desk.writer.talkOf(name), ...(text && { text }) })
  goOn = (change) => this.talkTo(change, `Go on with the change “${change.title}”: write what is still to come.`)
  mend = (change) => this.talkTo(change, `OpenSpec would refuse the change “${change.title}” as it is. Mend what is wrong, and tell me what you changed.`)
  answer = (ask) => this.chat('open', { talk: ask.talk })

  // isBeginning says that a new change was just asked for: what is open then has nothing to do with it.
  get isBeginning() {
    return !!this.beginning && this.beginning.shown === this.shown
  }

  // about is what the chat is told of this page: what goes along with a message, the talk of what is open, and what the
  // Writer waits for, in whichever talk. A change without a talk leaves somebody in the one that they just spoke in.
  get about() {
    const { desk, shown, isBeginning } = this
    const thing = isBeginning ? null : this.thing
    const { writer } = desk
    const items = []
    if (thing && shown.kind === 'change') items.push({ id: 'open', title: clip(thing.title, 60), icon: 'scroll-text', text: outlined(thing, desk.stand(thing), ITEM) })
    if (thing && shown.kind === 'spec') items.push({ id: 'open', title: thing.id, icon: 'book-open', text: `The spec ${thing.id}, in openspec/specs/${thing.id}/spec.md. Its requirements: ${thing.requirements.map(({ name }) => name).join('; ')}`.slice(0, ITEM) })
    if (thing && shown.kind === 'old') items.push({ id: 'open', title: clip(calledBy(thing.name), 60), icon: 'archive', text: `The archived change ${thing.name}, in openspec/changes/archive/${thing.folder}.` })
    if (thing && this.marked) items.push({ id: 'marked', title: `“${clip(this.marked.text.replace(/\s+/g, ' '), 40)}”`, icon: 'text-cursor', text: `The person marked these words${this.marked.of ? ` in “${this.marked.of}”` : ''}:\n${this.marked.text.slice(0, MARKED)}` })
    const asks = writer.asks.filter(({ done }) => !done).reverse().flatMap(({ talk, questions }) => questions.map(({ question, about, options }) => ({ talk, title: question, ...(about && { text: about }), options: options.map((one) => ({ title: one.title, ...(one.about && { text: one.about }) })) })))
    const here = this.said?.shown === shown ? this.said.talk : null
    const talk = isBeginning ? null : shown?.kind === 'change' ? (writer.talkOf(shown.name) ?? here) : shown?.kind === 'begun' ? shown.talk : undefined
    return { chat: CHAT, items, asks: asks.slice(0, ASKED), ...(talk !== undefined && { talk }) }
  }
  // tellChat tells it, unless it knows that already.
  tellChat() {
    const { about } = this
    const text = JSON.stringify(about)
    if (text !== this.toldChat) {
      this.toldChat = text
      this.telling = this.forge.chat.context(about).catch(() => {}) // the page is closing
    }
    return this.telling
  }

  // heard is for news of the chat, one after the other: the app can tell of a short turn that began and ended at once.
  heard(news) {
    const heard = (this.hearing ?? Promise.resolve()).then(() => this.hear(news))
    this.hearing = heard.catch(() => {}) // that is for who called
    return heard
  }
  // hear is for one of them. A talk that was not there when somebody asked for a new change is that of the change, and any
  // other is about what they have before them.
  async hear(news) {
    const { desk } = this
    const { writer } = desk
    const { talk, running } = news
    if (running) {
      const { beginning, isBeginning, shown } = this
      const isNew = !writer.changeOf(talk) && !writer.begun[talk]
      if (beginning && !beginning.known.has(talk) && Date.now() - beginning.at < LATE) {
        this.beginning = this.said = null
        if (isNew) await writer.begin(talk, beginning.words) // else it has written already
        if (isBeginning) this.open({ kind: 'begun', talk, words: beginning.words }, { list: true }) // else they went elsewhere since
        beginning.done()
      } else {
        this.said = { talk, shown, there: new Set(writer.isSure(talk) ? desk.changes.keys() : []) }
        if (isNew && shown?.kind === 'change' && this.thing && !writer.talkOf(shown.name)) await writer.tie(shown.name, talk, { sure: false })
      }
    }
    await writer.heard(news)
    desk.turned()
  }

  // goAlong opens what the Writer writes in the talk that somebody is in, where they had something else before them as they
  // spoke: a change that was not there then, or any that is, where the talk was about none before. Who is writing on the
  // page just then stays where they are.
  goAlong() {
    const { said, desk, shown } = this
    const name = said?.shown === shown ? desk.writer.changeOf(said?.talk) : null
    if (!name || name === shown?.name || said.there.has(name) || !desk.changes.has(name)) return
    if (this.types || this.card) return void said.there.add(name)
    this.said = null
    this.open({ kind: 'change', name })
  }

  // ---- a new change

  // create opens the dialog for a new change.
  create(words = '') {
    if (this.readOnly) return
    openNew(this, { words, nameOf: (text) => nameFrom(text, this.isTaken) })
  }
  isTaken = (name) => this.desk.changes.has(name) || this.desk.past.some((one) => one.name === name)

  // askFor has the Writer write one. It answers whether the words went out, once the talk began, or a moment later where
  // it does not: the words stand in the chat then, which says what is in the way.
  async askFor(words) {
    const begins = new Promise((done) => (this.beginning = { words, at: Date.now(), shown: this.shown, known: this.desk.writer.known, done }))
    try {
      await this.tellChat()
      await this.forge.chat.send({ chat: CHAT, text: words, talk: null })
      await Promise.race([begins, new Promise((done) => setTimeout(done, SOON))])
      return true
    } catch (error) {
      this.beginning = null
      this.fail(error, 'The Writer did not get it')
      return false
    }
  }

  // formOf is what a file of a change begins as: the template of the project's own way of working, where it has one.
  async formOf({ name }, paper) {
    const own = paper.form ? await this.desk.forge.files.read({ folder: 'openspec', path: `schemas/${name}/templates/${paper.form}` }).then(({ text }) => text, () => null) : null
    return rulesFor(paper, own).form
  }

  // beginEmpty makes a change to write by hand: its first file, as the project's own template has it, with the words of
  // the person where it asks why. What is wrong with the name it answers, or '' once the change is there.
  async beginEmpty(words, name) {
    if (!isName(name)) return 'A name has small letters and figures, with single dashes between them.'
    if (this.desk.changes.has(name)) return 'There is an open change with this name.'
    const { desk } = this
    const [way] = desk.ways
    const paper = way.papers.find(({ after, file }) => !after.length && !file.includes('*')) ?? { id: 'proposal', file: 'proposal.md' }
    const form = await this.formOf(way, paper)
    try {
      await this.steps.run({ title: `Begin “${calledBy(name)}”`, by: YOU }, (work) => work.create(`changes/${name}/${paper.file}`, begun(form, words)))
    } catch (error) {
      return error.message
    }
    await desk.writer.forget(name).catch(() => {}) // it begins all the same
    await desk.look()
    this.open({ kind: 'change', name }, { tab: paper.file, list: true })
    return ''
  }

  // ---- what was written, taken back

  ofShown = () => touches(`changes/${this.shown?.name}`)
  get undoes() {
    return this.shown?.kind === 'change' ? this.steps.undoes(this.ofShown()) : null
  }
  get redoes() {
    return this.shown?.kind === 'change' ? this.steps.redoes(this.ofShown()) : null
  }
  // turnBack takes back the last thing that was written in the change that is open, or with forth does it again.
  async turnBack({ forth = false } = {}) {
    const step = forth ? this.redoes : this.undoes
    if (!step || this.readOnly) return
    try {
      await this.steps[forth ? 'redo' : 'undo'](this.ofShown())
      await this.desk.look()
      this.forge.ui.toast({ title: `${forth ? 'Done again' : 'Taken back'}: ${clip(step.title, 120)}`, lamp: 'off' }).catch(() => {})
    } catch (error) {
      this.fail(error, forth ? 'It was not done again' : 'It was not taken back')
    }
    this.draw()
  }
  readSteps = () => this.steps.load().then(() => this.draw(), () => {})

  // ---- the questions of the Writer

  // askAnew has a question come back that was answered: what is said then counts in place of what was said before.
  async askAnew(change) {
    const ask = this.desk.writer.answeredOf(change.name)
    if (!ask) return
    await this.desk.writer.again(ask.id).catch((error) => this.fail(error))
    this.desk.turned()
    this.answer(ask)
  }
  async leave(ask) {
    await this.desk.writer.leave(ask.id).catch((error) => this.fail(error))
    this.desk.turned()
  }

  // writerEntries are the lines of a change's menu that have to do with it.
  writerEntries(change) {
    const { writer } = this.desk
    const asks = writer.asksOf(change.name)
    return [
      { title: writer.talkOf(change.name) ? 'Open its talk with the Writer' : 'Talk with the Writer about it', icon: 'sparkles', disabled: !this.canWrite, run: () => this.talkTo(change) },
      !asks.length && writer.answeredOf(change.name) && { title: 'Answer the last question anew', icon: 'message-circle', disabled: !this.canWrite, run: () => this.askAnew(change) },
      asks.length > 0 && { title: `Take ${asks.length === 1 ? 'the question' : `all ${plural(asks.length, 'question')}`} away`, icon: 'x', run: () => asks.forEach((ask) => this.leave(ask)) },
    ]
  }
}
