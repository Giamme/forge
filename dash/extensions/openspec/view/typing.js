// typing.js: a form that somebody types in: its fields as they are by now, what a key does in one of them, and the way back.
// The browser's own way back knows one field at a time, and nothing of a step that was taken out: so a form has its own.
import { chord } from '../~kit/controls.js'
import { isTouched } from '../write/draft.js'
import { canMove, isCase as isSaid, moved, withBack, withCase, withField, without, withStep } from '../write/hand.js'
import { changedAt } from './caret.js'

const APART = 1200 // ms between two letters from which on they are two steps back
const WORD = /^\s*(given|when|then|and|but)\s$/i
const inLine = (text) => text.replace(/\s*\n\s*/g, ' ')

export class Typing {
  // what is {change, kind, path, name}, as the page opens it, key its name among the drafts, and start where the keyboard
  // begins, {id, at}. fresh() is the draft as its file begins one now. changed is called with each change, and goTo(id, at)
  // gives a field the keyboard.
  constructor({ what, key, tab, start, draft, isKept = false, fresh, changed, goTo }) {
    Object.assign(this, { what, key, tab, start, isKept, fresh, changed, goTo })
    this.begins(draft)
  }
  // begins it anew with a draft.
  begins(draft) {
    Object.assign(this, { draft, past: [], next: [], at: 0, made: null, lacks: '' })
  }

  get form() {
    return this.draft.form
  }
  get isTouched() {
    return isTouched(this.draft)
  }

  // ---- what somebody does to the fields

  // has gives it other fields. where is the field that the way back leads to, and isTyped says that letters were typed there.
  has(form, where, { isTyped = false } = {}) {
    if (form === this.form) return
    const last = this.past.at(-1)
    const goesOn = isTyped && last?.isTyped && last.where === where && !this.next.length && Date.now() - this.at < APART
    if (!goesOn) this.past.push({ form: this.form, where, isTyped })
    Object.assign(this, { at: Date.now(), next: [], lacks: '', draft: { ...this.draft, form } })
    this.changed()
  }
  // turnBack takes back the last thing that was done here, or with forth does it again. It says whether there was one.
  turnBack({ forth = false } = {}) {
    const [from, to] = forth ? [this.next, this.past] : [this.past, this.next]
    const last = from.pop()
    if (!last) return false
    const { form } = this
    to.push({ ...last, form })
    Object.assign(this, { at: 0, draft: { ...this.draft, form: last.form } })
    this.changed()
    this.goTo(last.where, changedAt(last.where, form, last.form))
    return true
  }

  caseOf = (id) => this.form.cases?.find((one) => one.id === id || one.steps.some((step) => step.id === id)) ?? null
  stepOf = (id) => this.caseOf(id)?.steps.find((step) => step.id === id) ?? null

  // type is for letters in a field. Who begins a step with its word, such as "then ", gives it that one.
  type(id, text) {
    const { form } = this
    const [own, more] = id.split(/\.(?=more$)/)
    const [, word] = (this.stepOf(id) && WORD.exec(text)) || []
    const has = word ? { word: word.toLowerCase(), text: '' } : more ? { more: text } : this.stepOf(id) ? { text } : { name: inLine(text) }
    this.has(Object.hasOwn(form, id) ? { ...form, [id]: id === 'name' ? inLine(text) : text } : withField(form, own, has), id, { isTyped: true })
  }
  say(id, word) {
    this.has(withField(this.form, id, { word }), id)
    this.goTo(id)
  }
  // goes says whether the spec is to lose it.
  goes(goes) {
    this.has({ ...this.form, goes }, goes ? 'reason' : 'name')
  }

  // does is what hand.js makes of the fields: the keyboard goes on with what that says.
  does({ form, id }, where) {
    this.has(form, where)
    this.goTo(id)
  }
  addStep = (caseId, after = null) => this.does(withStep(this.form, caseId, after), after ?? caseId)
  addCase = () => this.does(withCase(this.form), this.form.cases.at(-1)?.id ?? 'text')
  takeOut = (id) => this.does(without(this.form, id), id)
  canMove = (id, by) => canMove(this.form, id, by)
  move = (id, by) => this.does(moved(this.form, id, by), id)
  putBack(scenarios) {
    this.has(withBack(this.form, scenarios, this.draft.first), 'name')
  }

  // goOn is Enter in a field of one line: on to the next one that has nothing in it yet, or to one more step. In the last
  // step of a scenario, with nothing in it, that one is done: on to the next scenario.
  goOn(id) {
    if (id === 'name') return this.goTo('text')
    const { cases } = this.form
    const own = this.caseOf(id)
    if (own.id === id) return own.steps.length ? this.goTo(own.steps[0].id) : this.addStep(own.id)
    const at = own.steps.findIndex((step) => step.id === id)
    const [step, next] = own.steps.slice(at)
    if (next && (!next.text.trim() || !step.text.trim())) return this.goTo(next.id)
    if (step.text.trim() || own.steps.length === 1) return this.addStep(own.id, id)
    const { form } = without(this.form, id)
    const after = cases[cases.indexOf(own) + 1]
    return this.does(after ? { form, id: after.id } : withCase(form), id)
  }

  // press is a key in a field. It says whether it was for the form.
  press(event, id) {
    const { key, altKey, shiftKey } = event
    const isMod = event.ctrlKey || event.metaKey
    const turn = { 'Ctrl Z': 'back', 'Ctrl Shift Z': 'forth', 'Ctrl Y': 'forth' }[chord(event)]
    const step = this.stepOf(id)
    const isCase = this.caseOf(id)?.id === id
    if (turn) this.turnBack({ forth: turn === 'forth' })
    else if (altKey && !isMod && /^Arrow(?:Up|Down)$/.test(key) && (step || isCase)) this.move(id, key === 'ArrowUp' ? -1 : 1)
    else if (isMod || altKey || shiftKey) return false
    else if (key === 'Enter' && (step || isCase || id === 'name')) this.goOn(id)
    else if (key === 'Backspace' && (step ? !step.text : isCase && !isSaid(this.caseOf(id)))) this.takeOut(id)
    else return false
    return true
  }
}
