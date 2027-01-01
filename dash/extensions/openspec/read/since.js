// since.js: a change held against how it was at some time before: which of its requirements say something else since then,
// which came and which went, and what of its papers and its tasks is another.
import { against } from './against.js'
import { changeOf } from './change.js'
import { isNear, pairsOf, spaced } from './pairs.js'

const ALIKE = 0.5 // how much two requirements have in common at least for one to be the other under a new name
const bodyOf = ({ text, scenarios }) => spaced([text, ...scenarios.flatMap(({ name, more, steps }) => [name, more, ...steps.map((step) => `${step.word} ${step.text}`)])].join(' '))
const isSame = (a, b) => a.kind === b.kind && a.name === b.name && a.was === b.was && bodyOf(a) === bodyOf(b)

// rowsOf are the requirements of one spec: [{how, delta, old, scenarios}]. how is same, other, new or gone. Of another one,
// old is how it was, and scenarios say what became of each, as against() has them.
export function rowsOf(then, now) {
  const left = [...then]
  const take = (test) => {
    const at = left.findIndex(test)
    return at < 0 ? null : left.splice(at, 1)[0]
  }
  const named = now.map((delta) => ({ delta, was: take(({ name }) => name === delta.name) }))
  const rows = named.map(({ delta, was }) => {
    const old = was ?? take((one) => one.name === delta.was || (one.kind === delta.kind && isNear(bodyOf(one), bodyOf(delta), ALIKE)))
    if (!old) return { how: 'new', delta }
    if (isSame(old, delta)) return { how: 'same', delta }
    return { how: 'other', delta, ...against({ ...delta, kind: 'modified', was: old.name }, { requirements: [old] }) }
  })
  return [...rows, ...left.map((delta) => ({ how: 'gone', delta }))]
}

// tasksSince are the tasks under their headings, with what became of each: how as above, and was, what it said.
function tasksSince(then, now) {
  const left = [...then]
  const groups = now.map((group) => {
    const at = left.findIndex(({ title, path }) => title === group.title && path === group.path)
    const [old] = at < 0 ? [] : left.splice(at, 1)
    const tasks = pairsOf(old?.tasks ?? [], group.tasks).map(([was, one]) => (!one ? { ...was, how: 'gone' } : { ...one, how: !was ? 'new' : spaced(was.text) === spaced(one.text) ? 'same' : 'other', ...(was && { was: was.text }) }))
    return { ...group, tasks }
  })
  return [...groups, ...left.map((group) => ({ ...group, tasks: group.tasks.map((one) => ({ ...one, how: 'gone' })) }))]
}

// sinceOf holds a change against its files as they were, Map(path in its folder -> text):
//   {was, specs: [{spec, path, purpose, isNew, isGone, rows}], papers, tasks, isTasks, n}
// was is the change then. purpose is {before, after} where that is another. papers are the paths of those that say something
// else now, without the files of its tasks: isTasks says whether these do. n counts all that is another.
export function sinceOf(change, texts) {
  const was = { ...changeOf(change.name, texts, change.way), texts }
  const of = ({ specs }, path) => specs.find((one) => one.path === path)
  const paths = [...new Set([...change.specs, ...was.specs].map(({ path }) => path))]
  const specs = paths.map((path) => {
    const [then, now] = [of(was, path), of(change, path)]
    const [before, after] = [then?.purpose ?? '', now?.purpose ?? '']
    return { spec: (now ?? then).spec, path, isNew: !then, isGone: !now, purpose: spaced(before) === spaced(after) ? null : { before, after }, rows: rowsOf(then?.deltas ?? [], now?.deltas ?? []) }
  })
  const tracks = new Set([...change.tracks, ...was.tracks])
  const papers = [...new Set([...change.papers, ...was.papers])].filter((path) => !tracks.has(path) && spaced(change.texts.get(path) ?? '') !== spaced(texts.get(path) ?? ''))
  const tasks = tasksSince(was.tasks, change.tasks)
  const isTasks = tasks.some((group) => group.tasks.some(({ how }) => how !== 'same'))
  return { was, specs, papers, tasks, isTasks, n: specs.reduce((n, { rows, purpose }) => n + rows.filter(({ how }) => how !== 'same').length + (purpose ? 1 : 0), 0) + papers.length + (isTasks ? 1 : 0) }
}
