// commenting.js: what a person does to say something about a change. They mark words in it, with the mouse or the keys, and
// write in a card beside them; all that was said goes to the Writer together, who answers each. The list of it is a panel of
// its own at the right of the page (beside.js): that shows what this page tells it, and tells this page what is pressed there.
import { those } from '../read/comments.js'
import { forAnyone, forWriter } from '../desk/handing.js'
import { plural } from '../desk/words.js'
import { focusOn } from './keys.js'
import { spotIn, under, Walk } from './marking.js'
import { Marks } from './marks.js'
import { Writing } from './writing.js'

const CHAT = 'writer'
const NONE = { list: [], wrong: '' }
const reading = () => document.getElementById('reading')
// In a window under 900 px the app lays what it has beside this page over it, and this page is 840 px wide then at the most.
const isTight = () => innerWidth <= 840
const isSame = (a, b) => !!a && !!b && a.file === b.file && a.requirement === b.requirement && a.words === b.words && a.before === b.before

export class Commenting extends Writing {
  startOver() {
    super.startOver()
    this.at = null // number of the comment that somebody looks at
    this.spot = null // what is marked, where something can be said about it
    this.marks = new Marks()
    this.walk = null // while words are marked with the keys
    this.adding = false
    this.then = null // {name, texts, again}: how the files of a change were when its comments were put into words
  }

  // commented is the change that is open and that something can be said about, or null.
  get commented() {
    return this.shown?.kind === 'change' ? this.thing : null
  }
  get comments() {
    const change = this.commented
    return change ? this.desk.comments.of(change.name) : NONE
  }
  get canComment() {
    return !this.readOnly && !!this.commented && !this.comments.wrong
  }

  // card is the comment that is being written, where its words are on the page: {change, tab, spot, text}.
  get card() {
    const { card } = this.kept
    return card && this.canComment && card.change === this.commented.name && card.tab === this.tab && !card.away ? card : null
  }

  // ---- marking

  // sees takes note of what is marked now.
  sees() {
    const spot = this.canComment ? spotIn(reading()) : null
    if (isSame(spot, this.spot) || (!spot && !this.spot)) return
    this.spot = spot
    this.draw()
  }

  // mark is the key M: it begins to mark words, and with some marked already it has somebody say something about them.
  mark() {
    if (!this.canComment) return
    if (this.card) this.focus('comment')
    else if (this.spot ?? spotIn(reading())) this.comment()
    else this.beginWalk()
  }
  beginWalk() {
    const root = reading()
    const top = root.getBoundingClientRect().top
    const all = [...root.querySelectorAll('[data-said]')]
    const one = document.activeElement?.closest?.('[data-said]') ?? all.find((el) => el.getBoundingClientRect().bottom > top + 40) ?? all.at(-1)
    if (!one) return
    this.walk = new Walk(root)
    this.walk.begin(one)
    root.toggleAttribute('data-walks', true)
    root.focus({ preventScroll: true })
    this.aloud('Arrows go from word to word, with Shift they take more. Enter writes a comment, Escape ends it.')
  }
  // walks is a key while words are marked with the keys. It says whether that was for it.
  walks(event) {
    if (!this.walk || event.ctrlKey || event.metaKey || event.altKey) return false
    if (!reading()?.contains(event.target)) this.walk = null
    if (!this.walk) return false
    if (event.key === 'Enter' || event.key === 'Escape') {
      if (event.key === 'Enter') this.comment()
      else this.unmark()
      return true
    }
    if (!this.walk.go(event)) return false
    this.aloud(String(getSelection()).replace(/\s+/g, ' ').trim())
    return true
  }
  unmark() {
    this.walk = null
    getSelection().removeAllRanges()
    reading()?.removeAttribute('data-walks')
    this.sees()
  }
  // aloud has something read to who does not see the page.
  aloud(words) {
    const el = document.getElementById('aloud')
    if (el) el.textContent = words
  }

  // ---- a new one

  // comment opens the card for a comment on what is marked. What was written there before, and put away with Escape, is in it.
  comment() {
    const spot = spotIn(reading()) ?? this.spot
    if (!spot || !this.canComment) return
    const text = this.kept.card?.change === this.commented.name ? this.kept.card.text : ''
    this.walk = null
    this.spot = null
    this.at = null
    getSelection().removeAllRanges()
    this.keep({ card: { change: this.commented.name, tab: this.tab, spot, text } })
    this.focus('comment')
  }
  writes(text) {
    Object.assign(this.kept.card, { text })
    this.save()
  }
  // putAway closes the card. Escape keeps what was written for the next one.
  putAway({ keep = false } = {}) {
    const { spot, text } = this.kept.card ?? {}
    this.keep({ card: keep && text?.trim() ? { ...this.kept.card, away: true } : null })
    this.draw(() => spot && this.toWords(spot))
  }
  // toWords gives the keyboard to the requirement that has some words, or to all that is read.
  toWords({ file, requirement }) {
    const own = [...(reading()?.querySelectorAll('.req') ?? [])].find(({ dataset }) => dataset.said === file && dataset.requirement === requirement)
    focusOn(own ?? reading())
  }

  async add() {
    const { card } = this
    if (!card?.text.trim() || this.adding) return
    this.adding = true
    try {
      this.at = await this.desk.comments.add(card.change, { ...card.spot, text: card.text })
      this.putAway()
      this.desk.turned()
      if (!isTight()) this.openList() // over the page it would be in the way of the next one
    } catch (error) {
      this.fail(error, 'The comment was not kept')
    } finally {
      this.adding = false
    }
  }

  // ---- those that are there

  // openList brings the list of them to the front, beside the page, at one of them.
  openList = (n = this.at) => {
    this.at = n
    this.draw()
    return this.forge.ui.open({ panel: 'comments' }).catch((error) => this.fail(error, 'The comments did not open'))
  }
  // letGo of the one that was looked at.
  letGo() {
    this.at = null
    this.draw()
  }

  // tabOf is the tab that has the words of one.
  tabOf = ({ file }) => (file.startsWith('specs/') ? 'what' : this.commented.tracks.includes(file) ? 'tasks' : file)
  // toComment brings the words of one into sight.
  toComment(n) {
    const one = this.desk.comments.one(this.commented.name, n)
    if (!one) return
    this.at = n
    if (!this.marks.found.has(n)) this.tab = this.tabOf(one)
    this.draw(() => {
      const own = this.marks.found.get(n)
      const el = own?.marks[0] ?? own?.pin ?? own?.el
      el?.scrollIntoView({ block: 'center' })
    })
  }

  // ---- to the Writer, or to somebody else

  // handed are those that go out now: what was not sent yet, or with again what waits for an answer.
  handed(change, { again = false } = {}) {
    return those(this.desk.comments.of(change.name).list, again ? 'sent' : 'open')
  }
  // written is what is said with them: {text, numbers, talk}. How the files are at that time is kept, for what comes of it:
  // with again it is the time at which they were sent first.
  written(change, { again = false, anyone = false } = {}) {
    const list = this.handed(change, { again })
    this.then = { name: change.name, texts: change.texts, again }
    const how = { spec: this.desk.spec, who: (one) => (this.desk.comments.isYours(one) ? 'I' : one.by) }
    return { text: (anyone ? forAnyone : forWriter)(change, list, how), numbers: list.map(({ n }) => n), talk: this.desk.writer.talkOf(change.name) }
  }
  async send(change, how) {
    const { text, numbers, talk } = this.written(change, how)
    if (!numbers.length) return
    try {
      await this.tellChat()
      await this.forge.chat.send({ chat: CHAT, text, talk, behind: true })
      this.openList(null)
      await this.wereSent(change, numbers, { toWriter: true })
    } catch (error) {
      this.fail(error, 'The Writer did not get them')
    }
  }
  async copyAll(change, how) {
    const { text, numbers } = this.written(change, { ...how, anyone: true })
    try {
      await this.forge.ui.copy({ text })
      await this.wereSent(change, numbers)
      this.forge.ui.toast({ title: `${plural(numbers.length, 'comment')} copied`, description: 'Paste them where your agent runs. It answers in the change’s folder, and the answers show here.', lamp: 'green' }).catch(() => {})
    } catch (error) {
      this.fail(error, 'They were not copied')
    }
  }
  // wereSent notes that some are with somebody now.
  async wereSent({ name }, numbers, { toWriter = false } = {}) {
    const { desk } = this
    const { then } = this
    if (toWriter) desk.writer.wasSent(name, () => desk.turned())
    await desk.comments.sent(name, numbers)
    if (then?.name === name && !(then.again && desk.sent.of(name))) await desk.sent.note(name, then.texts).catch(() => {}) // then nothing shows as another
    desk.turned()
  }

  // closeAll says that the change is as it should be: all that was said about it is done.
  async closeAll(change) {
    const open = those(this.desk.comments.of(change.name).list, 'open', 'sent', 'answered').map(({ n }) => n)
    try {
      await this.close(change, open)
    } catch (error) {
      this.fail(error, 'The comments were not closed')
    }
    this.at = null
    this.desk.turned()
  }
  // close says of some that they are done. With the last of them it is of no use any more how the files were then.
  async close({ name }, numbers) {
    const { comments, sent } = this.desk
    await comments.close(name, numbers)
    if (!those(comments.of(name).list, 'open', 'sent', 'answered').length) await sent.forget(name).catch(() => {})
  }

  // fromList does what was pressed in the list of them, on the change that is open.
  async fromList(does, { n, text, again, numbers, toWriter }) {
    const { commented: change, desk: { comments } } = this
    const { name } = change
    if (does === 'show') return void this.toComment(n)
    if (does === 'write') return this.written(change, { again })
    if (this.readOnly) return undefined
    if (does === 'copy') return this.written(change, { again, anyone: true })
    await {
      sent: () => this.wereSent(change, numbers, { toWriter }),
      edit: () => comments.edit(name, n, text),
      say: () => comments.say(name, n, text),
      remove: () => comments.remove(name, n),
      close: () => this.close(change, [n]),
      reopen: () => comments.again(name, n),
    }[does]()
    this.desk.turned()
    return undefined
  }

  // ---- on the page

  // marked are the comments whose words have marks: those that are not done, and the one that is being written.
  get toMark() {
    const { card, at } = this
    const own = those(this.comments.list, 'open', 'sent', 'answered').map((one) => ({
      id: one.n, file: one.file, requirement: one.requirement, words: one.words, before: one.before, after: one.after, title: one.text.replace(/\s+/g, ' ').slice(0, 300),
      state: one.answers.at(-1)?.agent ? 'answered' : 'open', ...(one.n === at && { isAt: true }),
    }))
    return [...own, ...(card ? [{ ...card.spot, state: 'new' }] : [])]
  }

  // putMarks has the marks in what was drawn, and the card, or the key for a new comment, beside its words.
  putMarks() {
    const root = reading()
    if (!root) return
    root.toggleAttribute('data-walks', !!this.walk)
    const found = this.marks.show(root, this.toMark)
    const card = document.getElementById('comment-card')
    const key = document.getElementById('comment-key')
    if (card) {
      const own = found.get('')
      const boxes = own?.marks.flatMap((mark) => [...mark.getClientRects()])
      this.put(card, boxes?.length ? boxes : [...(own?.el.querySelector('h3') ?? own?.el ?? root.querySelector('.column')).getClientRects()].slice(0, 1))
    }
    if (key) {
      const marked = getSelection()
      if (marked.rangeCount && !marked.isCollapsed) this.put(key, marked.getRangeAt(0).getClientRects(), { end: true })
    }
  }
  put(el, boxes, how) {
    const at = under(reading(), boxes, { width: el.offsetWidth, height: el.offsetHeight, ...how })
    if (at) Object.assign(el.style, { left: `${Math.round(at.left)}px`, top: `${Math.round(at.top)}px` })
  }
}
