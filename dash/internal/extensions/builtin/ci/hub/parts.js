// parts.js: the log of a job from what GitHub gives of it. One that is longer than what the app takes of an answer is read
// in parts, for the store where GitHub keeps logs gives any bytes of one: whole up to a size, and past that its beginning
// and its end, with a hole between them that can be read on.
import { groupsOf, holeOf, linesOf, partsOf } from './log.js'

const PART = 4_000_000 // bytes that one answer brings, beside the headers above them
const BEFORE = 4096 // bytes of what is there that the second part begins with: where they end, its own begin
const WHOLE = 16_000_000 // bytes of a log that are read without being asked for
const LETTERS = /\^\[(?=\[[\d;]*[mK])/g // a colour's code, begun in letters

const bytesIn = (text) => new TextEncoder().encode(text).length
const afterRow = (text) => text.slice(text.indexOf('\n') + 1)
// halves are the rows of a text that ends within one: [the whole ones, the beginning of the last].
const halves = (text) => [text.slice(0, text.lastIndexOf('\n') + 1), text.slice(text.lastIndexOf('\n') + 1)]

// logOf is what is known of a log: {lines, parts, groups, hole}. head are its first lines; where that is not all,
// hole says what is missing after them (null: nobody knows how much), tail are the last ones, and failed is what the
// failed steps wrote, as gh has it, for those that lie in the hole: from 2.92 on it writes a terminal's codes in letters.
export function logOf(job, { head, hole, tail = [], failed = '' }) {
  if (hole === undefined) return { lines: head, parts: partsOf(head, job.steps), groups: groupsOf(head), hole: null, size: sizeOf(head) }
  const begin = [...head, holeOf(hole && hole.to - hole.from)]
  const lines = [...begin, ...tail]
  const parts = partsOf(lines, job.steps, head.length)
  const own = Map.groupBy(failed.replace(LETTERS, '\u001b').split('\n').filter(Boolean).map((row) => row.split('\t')), ([, step]) => step)
  for (const part of parts.toReversed()) {
    const rows = part.step.state.bad && (part.hidden || !tail.length) && own.get(part.step.name)
    if (!rows) continue
    const more = linesOf(rows.map(([, , ...rest]) => rest.join('\t').replace(/^\uFEFF/, '')).join('\n'))
    lines.splice(begin.length, 0, ...more)
    for (const other of parts) if (other.from !== null && other.from >= begin.length) Object.assign(other, { from: other.from + more.length, to: other.to + more.length })
    Object.assign(part, { from: begin.length, to: begin.length + more.length, hidden: false })
  }
  return { lines, parts, groups: groupsOf(lines), hole: { ...hole, head, tail, failed }, size: sizeOf(lines) }
}

// sizeOf is about how much of the memory lines take, in letters.
const sizeOf = (lines) => lines.reduce((sum, { raw }) => sum + raw.length + 60, 0)

// lacksFailed says that a step that failed is not among what was read.
export const lacksFailed = ({ parts, hole }) => !!hole && parts.some(({ step, hidden }) => step.state.bad && (hidden || !hole.tail.length))

// restOf reads what comes after the beginning of a log: {head, hole, tail} for logOf, or null where no parts are given.
// read(from, to) answers the bytes between: {text, total}.
export async function restOf(begun, read) {
  const [rows] = halves(begun)
  const from = Math.max(0, bytesIn(rows) - BEFORE)
  const next = await read(from, from + PART)
  if (!next) return null
  const { total } = next
  const last = rows.slice(rows.lastIndexOf('\n', rows.length - 2) + 1)
  const long = last.length >= BEFORE // the part begins within it
  const at = long ? -1 : next.text.lastIndexOf(last, BEFORE)
  if (at < 0 && !long) return null // the two do not meet
  const text = rows + (at < 0 ? afterRow(next.text) : next.text.slice(at + last.length))
  const got = Math.min(total, from + PART)
  if (total <= WHOLE) {
    const starts = Array.from({ length: Math.ceil((total - got) / PART) }, (_, i) => got + i * PART)
    const parts = await Promise.all(starts.map((one) => read(one, Math.min(total, one + PART))))
    if (parts.every(Boolean)) return { head: linesOf(text + parts.map((part) => part.text).join('')) }
  }
  const to = Math.max(got, total - PART)
  const end = await read(to, total)
  if (!end) return null
  const [whole, half] = halves(text)
  return { head: linesOf(whole), hole: { from: got, to, total, half, rest: end.text.slice(0, end.text.indexOf('\n') + 1) }, tail: linesOf(afterRow(end.text)) }
}

// readOn reads more of what is missing, from its beginning: what logOf takes.
export async function onOf({ hole }, read) {
  const { from, total, head, tail, failed } = hole
  const to = Math.min(hole.to, from + PART)
  const part = await read(from, to)
  if (!part) return null
  if (to === hole.to) return { head: [...head, ...linesOf(hole.half + part.text + hole.rest), ...tail] }
  const [whole, half] = halves(hole.half + part.text)
  return { head: [...head, ...linesOf(whole)], hole: { from: to, to: hole.to, total, half, rest: hole.rest }, tail, failed }
}
