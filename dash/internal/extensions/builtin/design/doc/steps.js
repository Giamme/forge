// steps.js: what was done to a board, to take it back, as the extension's store keeps it: {list, at, going}. Those of the
// list before at are done, the others were taken back and can be done again. isCut says that the oldest were forgotten.
//
// going are notes of the steps that are on their way to more than one file. A page that goes at that moment, with its window
// or with the whole computer, leaves some files with the step and others without, and what a copy of a component says then
// would count as its own words from there on. So the note is there before the first file is written, and goes once all of
// them are and the step is in the list. Whoever finds a note that nobody is at any more does the rest (Board.goOn).
import { diff, patch } from '../~kit/patch.js'

const QUIET = 2000 // ms without a sign of the page that writes a step, after which it is gone
const LONGEST = 300_000 // characters of a note: a longer one leaves the store no room for the steps

// stepsKey is where the store keeps the steps of a board.
export const stepsKey = (name) => ({ key: `steps:${name}`, scope: 'project' })

export const fresh = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export function stepsIn(value) {
  const [list, going] = [value?.list, value?.going].map((all) => (Array.isArray(all) ? all : []))
  return { list, at: Math.min(value?.at ?? list.length, list.length), going, ...(value?.isCut && { isCut: true }) }
}

// isDone says whether what a step did stands still, {id, when}. One that is not in the list was taken back and another came in its
// place, unless it may be one of the oldest that were forgotten.
export function isDone({ list, at, isCut }, { id, when }) {
  const i = list.findIndex((one) => one.id === id)
  if (i >= 0) return i < at
  return !list.length || (!!isCut && list[0].when > when)
}

// withoutStep has a step taken back. Where another page did something on top of it meanwhile, it cannot be done again.
export function withoutStep({ list, at }, step) {
  const i = list.findIndex((one) => one.id === step.id)
  if (i < 0 || i >= at) return { list, at }
  return i === at - 1 ? { list: list.with(i, step), at: i } : { list: list.toSpliced(i, 1), at: at - 1 }
}

// withStep has it done again: it is the last one done, whatever another page did meanwhile.
export function withStep({ list, at }, step) {
  const i = list.findIndex((one) => one.id === step.id)
  if (i >= 0 && i < at) return { list, at }
  return i === at ? { list: list.with(i, step), at: at + 1 } : { list: [...list.slice(0, at), step], at: at + 1 }
}

// withNew adds a step after the last one done; what was undone is gone with it. One that goes on with a step before it stands
// where that one did, and one that changed nothing in the end is not there.
export function withNew({ list, at }, step) {
  const done = list.slice(0, at)
  const i = done.findIndex((one) => one.id === step.id)
  const now = step.files.length ? [step] : []
  const next = i < 0 ? [...done, ...now] : done.toSpliced(i, 1, ...now)
  return { list: next, at: next.length }
}

// difference is what a step keeps of one file.
export function difference(path, old, now) {
  if (old === now) return null
  if (old === null) return { path, now }
  if (now === null) return { path, old }
  return { path, hunks: diff(old, now) }
}

// ---- the notes

// markOf is a short sign of a text, by which it is known again; null of no file.
function markOf(text) {
  if (text === null) return null
  let sum = 0
  for (let i = 0; i < text.length; i++) sum = Math.imul(sum ^ text.charCodeAt(i), 0x5bd1e995) + (sum >>> 15)
  return `${text.length} ${sum >>> 0}`
}

// noteOf is the note of a step, null where it needs none: {step, back, files, since}. back says whether it is taken back
// (true) or done again (false), null for one that is new. files are what is about to be written, as {path, was, before, now}:
// was is what the file says, and before what it said when the step began, another where it goes on with a step before it.
export function noteOf(step, back, files) {
  const own = files.filter(({ was, now }) => was !== now)
  if (own.length < 2) return null
  const note = {
    step,
    back,
    files: own.map(({ path, was, before, now }) => ({ path, marks: [markOf(was), markOf(now)], ...(was !== before && { what: difference(path, was, now) }) })),
    since: Date.now(),
  }
  return JSON.stringify(note).length > LONGEST ? null : note
}

// isLeft says that nobody is at a note any more: neither it nor one of its files is new. modified(path) is when a file was
// written last. A clock that is far off says nothing.
export function isLeft({ since, files }, modified) {
  const last = Math.max(since, ...files.map(({ path }) => modified(path)))
  return Math.abs(Date.now() - last) > QUIET
}

// restOf is what the files of a note are to say still, by their paths, or null where none of them has its part: the step did
// not get that far, or somebody took it back in another way, such as with git. textOf(path) is what a file says now.
export function restOf({ step, back, files }, textOf) {
  const rest = new Map()
  let isBegun = false
  for (const { path, marks, what } of files) {
    const { hunks, old = null, now = null } = what ?? step.files.find((file) => file.path === path)
    const isBack = !what && !!back
    const text = textOf(path)
    const at = marks.indexOf(markOf(text)) // 0 as before the step, 1 with it, -1 where somebody wrote in it since
    // There, what the step did to the text says whether it has it. One that came or went stays as they have it.
    const turned = (isBack) => (hunks && text !== null ? patch(text, hunks, isBack) : null)
    if (at === 1 || (at < 0 && turned(!isBack) !== null)) isBegun = true
    else if (!hunks && at === 0) rest.set(path, isBack ? old : now)
    else if (turned(isBack) !== null) rest.set(path, turned(isBack))
  }
  return isBegun ? rest : null
}

// without is the steps once the note of one is gone.
export const without = ({ going }, id) => ({ going: going.filter(({ step }) => step.id !== id) })

// ended is the steps once all is done that a note tells of. One that another page brought to its end meanwhile is there.
export function ended(steps, { step, back }) {
  const { going } = without(steps, step.id)
  if (going.length === steps.going.length) return steps
  return { ...(back === null ? withNew : back ? withoutStep : withStep)(steps, step), going }
}
