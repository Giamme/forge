// caret.js: where the keyboard is in a form of by hand (form.js): at the words that somebody had marked, at the heading that
// stood at the top of the page, at what a new file asks for first, or where the way back changed something.
import { linesOf, paperOf } from '../read/paper.js'

// fieldOf is the id on the page of a field of the form.
export const fieldOf = (id) => `hand-${id}`

// fieldsIn are the texts in the fields of a form, by their ids.
function fieldsIn({ cases = [], ...own }) {
  const all = Object.entries(own).filter(([, text]) => typeof text === 'string')
  return new Map([...all, ...cases.flatMap((one) => [[one.id, one.name], [`${one.id}.more`, one.more], ...one.steps.map(({ id, text }) => [id, text])])])
}

// changedAt is the place after the letters that are others in a field of a form than in one before.
export function changedAt(id, before, after) {
  const [was, now] = [before, after].map((form) => fieldsIn(form).get(id) ?? '')
  const most = Math.min(was.length, now.length)
  let from = 0
  while (from < most && was[from] === now[from]) from++
  let end = 0
  while (end < most - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++
  return [now.length - end, now.length - end]
}

// wordsIn finds some words in the fields of a form: {id, at: [from, to]}, or null.
export function wordsIn(form, words) {
  const all = words?.trim().split(/\s+/).map((one) => one.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const found = all?.[0] && new RegExp(all.join('\\s+'))
  for (const [id, text] of found ? fieldsIn(form) : []) {
    const { 0: one, index } = found.exec(text) ?? []
    if (one) return { id, at: [index, index + one.length] }
  }
  return null
}

// hintIn is what a file that is new asks for first, between <!-- and -->, or else its beginning.
export function hintIn(text) {
  const { 0: hint = '', index = 0 } = /<!--[^]*?-->/.exec(text) ?? []
  return [index, index + hint.length]
}

// headIn is the beginning of the heading, in the text of a paper, under which the page stands that shows it. At its top that
// is what it still asks for, if there is such a thing.
const called = (words) => words.replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim()
export function headIn(text, root) {
  const top = root.getBoundingClientRect().top + 60
  const all = [...root.querySelectorAll('.paper :is(h1, h2, h3, h4, h5, h6), .tasks h3')]
  const own = all.findLastIndex((el) => el.getBoundingClientRect().top < top)
  if (own < 1) return hintIn(text)
  const is = (words) => called(words) === called(all[own].textContent)
  const nth = all.slice(0, own).filter((el) => is(el.textContent)).length
  const { line = 1 } = paperOf(text).heads.filter(({ title }) => is(title))[nth] ?? {}
  const at = linesOf(text).slice(0, line - 1).reduce((n, one) => n + one.length + 1, 0)
  return [at, at]
}
