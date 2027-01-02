// hand.js: a requirement in fields, as somebody changes it by hand, and its file with what the fields say by then. Each line of
// the file belongs to one of the fields, and only the lines of those that say something else are written anew, in the way in
// which the file has its others. All the rest stays as it is, to the byte.
import { linesOf } from '../read/paper.js'
import { partsOf } from '../read/spec.js'
import { eolOf, rawOf, whole } from './lines.js'

const span = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ---- a requirement as fields

// fieldsOf are the fields of a requirement: {name, text, cases: [{id, name, more, steps: [{id, word, text}]}], n}. more is what
// a scenario says before its first step. An id says which one of the file it is, and that of one that is new begins with
// another letter: n counts those.
export const fieldsOf = ({ name, text, scenarios }) => ({
  name,
  text,
  cases: scenarios.map((one, i) => ({ id: `s${i}`, name: one.name, more: one.more, steps: one.steps.map((step, j) => ({ id: `s${i}.${j}`, word: step.word, text: step.text })) })),
  n: 0,
})
// noFields are those of one that is still to be written, with a first scenario to fill.
export const noFields = () => withCase({ name: '', text: '', cases: [], n: 0 }).form

const says = (step) => !!step.text.trim()
// isCase says whether anything is in a scenario. One that is new and has nothing in it is not written.
export const isCase = ({ name, more, steps }) => !!name.trim() || !!more.trim() || steps.some(says)
const stepIn = ({ cases }, id) => cases.flatMap((one) => one.steps.map((step) => ({ one, step }))).find(({ step }) => step.id === id)

// What somebody does to them gives other fields, {form, id}: id is the field that they go on with.

export const withField = (form, id, more) => ({ ...form, cases: form.cases.map((one) => (one.id === id ? { ...one, ...more } : { ...one, steps: one.steps.map((step) => (step.id === id ? { ...step, ...more } : step)) })) })

// wordAfter is the word of a step that comes after another one: what the scenario lacks still, or one more of the same.
function wordAfter(steps, all) {
  const word = steps.at(-1)?.word
  const has = (one) => all.some((step) => step.word === one)
  if (!has('when') && (!word || word === 'given' || word === 'and')) return word === 'and' && !has('given') ? 'and' : 'when'
  return has('when') && !has('then') ? 'then' : 'and'
}
export function withStep(form, caseId, afterId = null) {
  const { steps } = form.cases.find(({ id }) => id === caseId)
  const at = afterId ? steps.findIndex(({ id }) => id === afterId) : steps.length - 1
  const step = { id: `n${form.n}`, word: wordAfter(steps.slice(0, at + 1), steps), text: '' }
  return { form: { ...withField(form, caseId, { steps: steps.toSpliced(at + 1, 0, step) }), n: form.n + 1 }, id: step.id }
}
export function withCase(form) {
  const { n } = form
  const steps = ['when', 'then'].map((word, i) => ({ id: `n${n + 1 + i}`, word, text: '' }))
  return { form: { ...form, cases: [...form.cases, { id: `n${n}`, name: '', more: '', steps }], n: n + 3 }, id: `n${n}` }
}

// without takes a step or a scenario out, and goes on with what stood before it, or after.
export function without(form, id) {
  const found = stepIn(form, id)
  const all = found ? found.one.steps : form.cases
  const at = all.findIndex((one) => one.id === id)
  const left = all.toSpliced(at, 1)
  return { form: found ? withField(form, found.one.id, { steps: left }) : { ...form, cases: left }, id: (left[at - 1] ?? left[at])?.id ?? (found ? found.one.id : 'text') }
}

// moved puts a step or a scenario before the one before it, or after the one after it.
export function moved(form, id, by) {
  const found = stepIn(form, id)
  const all = found ? found.one.steps : form.cases
  const at = all.findIndex((one) => one.id === id)
  if (!all[at + by]) return { form, id }
  const other = all.toSpliced(at, 1).toSpliced(at + by, 0, all[at])
  return { form: found ? withField(form, found.one.id, { steps: other }) : { ...form, cases: other }, id }
}
export const canMove = (form, id, by) => moved(form, id, by).form !== form

// withBack has some scenarios in it again that were taken out of it, or that the spec has: [{name, more, steps}]. One that
// stood here at the beginning, in first, gets its place again.
export function withBack(form, scenarios, first) {
  let { cases, n } = form
  for (const { name, more, steps } of scenarios) {
    const at = first.cases.findIndex((one) => one.name === name && !cases.some(({ id }) => id === one.id))
    if (at >= 0) {
      const before = first.cases.slice(0, at).map(({ id }) => id)
      cases = cases.toSpliced(cases.findLastIndex(({ id }) => before.includes(id)) + 1, 0, first.cases[at])
    } else cases = [...cases, { id: `n${n++}`, name, more, steps: steps.map(({ word, text }) => ({ id: `n${n++}`, word, text })) }]
  }
  return { ...form, cases, n }
}

// ---- how a file has its steps

const STEP = /^(\s*(?:[-*+]\s+)?)(\*\*|__|)(given|when|then|and|but)(:?)(\*\*|__|)(:?)(\s*)/i
const USUAL = '- **WHEN** '
// stepHead is how a step begins, with its own word, in the way in which another one of the file does.
function stepHead(like, word) {
  const [, before, open, own, inside, close, after, space] = STEP.exec(like) ?? STEP.exec(USUAL)
  const said = own === own.toUpperCase() ? word.toUpperCase() : own[0] === own[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word
  return `${before}${open}${said}${inside}${close}${after}${space || ' '}`
}
// stepLines are the lines of a step. What goes on in further lines stands a little to the right, as far as the file has it.
function stepLines({ word, text }, like, more = '') {
  const pad = /^ {1,4}/.exec(more)?.[0] ?? '  '
  return text.trim().split('\n').map((line, i) => (i ? line && pad + line : stepHead(like, word) + line).trimEnd())
}

// stepLike is the line of the first step in a file, for new ones to go by, or the usual one.
export const stepLike = (text) => partsOf(text).deltas.flatMap(({ scenarios }) => scenarios).flatMap(({ steps }) => steps).map(({ line }) => linesOf(text)[line - 1])[0] ?? USUAL
// caseText is a scenario that the file does not have yet.
export const caseText = ({ name, more, steps }, like = USUAL) => [`#### Scenario: ${name.trim()}`, ...(more.trim() ? [more.trim(), ''] : []), ...steps.filter(says).flatMap((step) => stepLines(step, like))].join('\n')

// ---- the lines of a requirement

// partsIn are the parts of a requirement in its file, by the ids of its fields: Map(id -> {lines, gap}), with head and text for
// what is its own. lines are the numbers of its lines, and gap those of the empty ones after it. rest is what a scenario has
// after its steps that is in no field.
function partsIn(lines, { line: top, end: bottom, scenarios }) {
  const parts = new Map()
  const words = (from, to) => span(from, to).find((n) => lines[n - 1].trim())
  const put = (starts, end) => starts.filter(([, from]) => from).forEach(([id, from], i, all) => {
    const to = (all[i + 1]?.[1] ?? end + 1) - 1
    let last = to
    while (last > from && !lines[last - 1].trim()) last--
    parts.set(id, { lines: span(from, last), gap: span(last + 1, to) })
  })
  const before = (scenarios[0]?.line ?? bottom + 1) - 1
  put([['head', top], ['text', words(top + 1, before)]], before)
  scenarios.forEach(({ line, end, steps }, i) => {
    const more = words(line + 1, (steps[0]?.line ?? end + 1) - 1)
    const last = (scenarios[i + 1]?.line ?? bottom + 1) - 1
    put([[`s${i}`, line], [`s${i}.more`, more], ...steps.map((step, j) => [`s${i}.${j}`, step.line]), [`s${i}.rest`, words(end + 1, last)]], last)
  })
  return parts
}

// inRow has some parts one after the other, [{own, gap, usual}]. Each keeps the empty lines that stood after it, and what stood
// after the last of them, tail, stays at the end, whichever is the last one now.
const inRow = (parts, tail) => parts.flatMap(({ own, gap, usual = [] }, i) => [...own, ...(i === parts.length - 1 ? tail : (gap ?? usual))])

const named = (line, name) => `${/^\s*#+\s*(?:(?:Requirement|Scenario):\s*)?/i.exec(line)[0].trimEnd()} ${name.trim()}`

// written is the text of a file with one of its requirements as its fields are now. one is what the file says of it, with the
// lines on which it stands.
export function written(text, one, form) {
  const lines = linesOf(text)
  const parts = partsIn(lines, one)
  const was = fieldsOf(one)
  const raw = rawOf(text)
  const [like = stepLike(text)] = one.scenarios.flatMap(({ steps }) => steps).map(({ line }) => lines[line - 1])

  const caseOf = (own) => {
    const old = was.cases.find(({ id }) => id === own.id)
    if (!old) return { own: caseText(own, like).split('\n'), gap: null, usual: [''] }
    const [more, rest] = [`${own.id}.more`, `${own.id}.rest`]
    const ids = [own.id, more, ...old.steps.map(({ id }) => id), rest].filter((id) => parts.has(id))
    const gapOf = (id) => (id === ids.at(-1) ? null : (parts.get(id)?.gap ?? null))
    const near = old.steps.map(({ id }) => lines[parts.get(id).lines[0] - 1]).at(-1) ?? like
    const steps = own.steps.filter(says).map((step) => {
      const before = old.steps.find(({ id }) => id === step.id)
      const there = before && parts.get(step.id).lines
      return { own: isSame(before, step) ? there : stepLines(step, there ? lines[there[0] - 1] : near, there?.[1] && lines[there[1] - 1]), gap: gapOf(step.id) }
    })
    return {
      own: inRow([
        { own: old.name === own.name ? parts.get(own.id).lines : [named(lines[parts.get(own.id).lines[0] - 1], own.name)], gap: gapOf(own.id) },
        ...(own.more.trim() ? [{ own: old.more === own.more && parts.has(more) ? parts.get(more).lines : own.more.trim().split('\n'), gap: gapOf(more), usual: [''] }] : []),
        ...steps,
        ...(parts.has(rest) ? [{ own: parts.get(rest).lines, gap: null }] : []),
      ], []),
      gap: parts.get(ids.at(-1)).gap,
      usual: [''],
    }
  }

  const [head, body] = [parts.get('head'), parts.get('text')]
  const has = !!form.text.trim()
  const all = [
    { id: 'head', own: form.name === was.name ? head.lines : [named(lines[one.line - 1], form.name)], gap: body && !has && !head.gap.length ? body.gap : head.gap, usual: has ? [] : [''] },
    ...(has ? [{ id: 'text', own: body && form.text === was.text ? body.lines : form.text.trimEnd().split('\n'), gap: body?.gap ?? null, usual: [''] }] : []),
    ...form.cases.filter((own) => was.cases.some(({ id }) => id === own.id) || isCase(own)).map((own) => ({ id: own.id, ...caseOf(own) })),
  ]
  // What stood after the last one is what stands between this requirement and the next.
  const last = was.cases.at(-1)?.id ?? (body ? 'text' : 'head')
  const end = [...parts].findLast(([id]) => id === last || id.startsWith(`${last}.`))[1].gap
  // What is in no field stays, also where the scenario goes that it stood under.
  const lost = was.cases.filter(({ id }) => parts.has(`${id}.rest`) && !form.cases.some((own) => own.id === id)).map(({ id }) => ({ own: parts.get(`${id}.rest`).lines, gap: null, usual: [''] }))
  const block = inRow([...all.map((part) => (part.id === last ? { ...part, gap: null } : part)), ...lost], end)

  const eol = eolOf(text)
  const now = whole([...raw.slice(0, one.line - 1), ...block.map((line) => (typeof line === 'string' ? line + eol : (raw[line - 1] ?? ''))), ...raw.slice(one.end)].filter(Boolean), eol)
  return raw.length > one.end || /[\r\n]$/.test(text) ? now : now.replace(/(?:\r\n|\r|\n)$/, '')
}
