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

// ---- a paper, and the field with its text

// Both have the same headings. Whoever goes from the one to the other finds what they looked at in the same place on the
// screen, under the heading that it stands under here and there.
const EDGE = 60 // px from the top of the page, or its end: nothing that one reads is in them alone
const AWAY = 12 // px between the top of the page and a heading that stood over it
const called = (words) => words.replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim()
const topOf = (el) => el.getBoundingClientRect().top
const headsOn = (root) => [...root.querySelectorAll('.paper :is(h1, h2, h3, h4, h5, h6), .tasks h3')].map((el) => ({ el, title: called(el.textContent) }))
function headsOf(text) {
  let n = 0
  const begins = linesOf(text).map((line) => (n += line.length + 1) - line.length - 1)
  return paperOf(text).heads.map(({ line, title }) => ({ at: begins[line - 1], title: called(title) }))
}
// twin is the same heading among others: the one of that name that as many of them stand before.
function twin(own, all, others) {
  const same = ({ title }) => title === own.title
  return others.filter(same)[all.slice(0, all.indexOf(own)).filter(same).length] ?? null
}

// placeIn is where somebody begins in the text of a paper that root shows: {at: [from, to], top}, at the first heading in
// sight and as high on the screen, or at the one over all they see. At the top of the page that is what the paper still asks
// for, if there is such a thing.
export function placeIn(text, root) {
  const { top: from, bottom: to } = root.getBoundingClientRect()
  const all = headsOn(root)
  const n = all.findIndex(({ el }) => topOf(el) >= from)
  const shown = all[n] && topOf(all[n].el) < to - EDGE ? all[n] : all.at(n < 0 ? -1 : Math.max(0, n - 1))
  const own = root.scrollTop > EDGE && shown ? twin(shown, all, headsOf(text)) : null
  return own ? { at: [own.at, own.at], top: Math.max(from + AWAY, topOf(shown.el)) } : { at: hintIn(text) }
}

// headOver is the heading that somebody looks at in the field: the one over their caret, or where that is out of sight the
// one at the top of the page. top is how high it stands, and find has it in the paper. null: there is none.
export function headOver(field, root) {
  const all = headsOf(field.value)
  const { top: from, bottom: to } = root.getBoundingClientRect()
  const [caret, ...tops] = depthsIn(field, [field.selectionStart, ...all.map(({ at }) => at)]).map((depth) => topOf(field) + depth)
  const line = caret > from && caret < to ? caret : from + EDGE
  const own = all[Math.max(0, tops.findLastIndex((top) => top <= line))]
  return own ? { top: Math.max(from + AWAY, tops[all.indexOf(own)]), find: (paper) => twin(own, all, headsOn(paper))?.el ?? null } : null
}

// depthsIn says how far under the top of a field, in px, the lines stand that some places in its text are in. A field does
// not tell, so a copy of it does that is not seen.
const LIKE = ['fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'lineHeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'boxSizing', 'tabSize']
export function depthsIn(field, places) {
  const copy = document.createElement('div')
  const own = getComputedStyle(field)
  for (const name of LIKE) copy.style[name] = own[name]
  Object.assign(copy.style, { position: 'absolute', visibility: 'hidden', width: `${field.clientWidth}px`, whiteSpace: 'pre-wrap', overflowWrap: 'break-word' })
  const marks = new Map([...new Set(places)].sort((a, b) => a - b).map((at) => [at, document.createElement('span')]))
  let from = 0
  for (const [at, mark] of marks) {
    mark.textContent = '\u200b'
    copy.append(field.value.slice(from, at), mark)
    from = at
  }
  document.body.append(copy)
  const depths = places.map((at) => field.clientTop + marks.get(at).offsetTop)
  copy.remove()
  return depths
}
