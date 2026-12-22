// suggest.js: new text for a line, as people propose it in a comment on it: GitHub's ```suggestion blocks.
import { parseDiff } from './diff.js'

const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)[^`]*$/

// partsOf cuts what was written at its suggestions: { text }, and { lines }, the lines that one puts there.
export function partsOf(body) {
  const parts = [{ text: [] }]
  let fence = null // the signs of the block a row is in
  for (const row of body.replace(/\r\n?/g, '\n').split('\n')) {
    const [, signs, name] = FENCE.exec(row) ?? []
    const last = parts.at(-1)
    const ends = !!fence && !name && !!signs?.startsWith(fence)
    if (!fence && name === 'suggestion') parts.push({ lines: [] })
    else if (last.lines && ends) parts.push({ text: [] })
    else (last.lines ?? last.text).push(row)
    if (ends) fence = null
    else fence ??= signs ?? null
  }
  return parts.map((part) => (part.lines ? part : { text: part.text.join('\n') })).filter(({ text, lines }) => lines || text.trim())
}

// suggestionOf is a block that proposes lines, for the person to change: its text, and where the lines are in it.
export function suggestionOf(lines) {
  const text = lines.join('\n')
  const longest = Math.max(2, ...(text.match(/`{3,}/g) ?? []).map(({ length }) => length))
  const signs = '`'.repeat(longest + 1)
  const head = `${signs}suggestion\n`
  return { text: `${head}${text}\n${signs}\n`, from: head.length, to: head.length + text.length }
}

// aboutOf are the lines a conversation is on: { path, from, lines }, from the piece of the diff that goes with it and
// ends at the last of them. lines is null when that piece does not hold them all.
export function aboutOf({ path, line, from, was, wasFrom, hunk }) {
  const to = line ?? was
  const first = (line === null ? wasFrom : from) ?? to
  const rows = parseDiff(`diff --git a/${path} b/${path}\n${hunk}`)[0]?.hunks[0]?.lines.filter(({ kind }) => kind !== '-') ?? []
  const count = to - first + 1
  return { path, from: first, lines: rows.length < count ? null : rows.slice(-count).map(({ text }) => text) }
}

// spotOf are the lines of a file of the changes that a comment is written on.
export function spotOf(file, { line, from = line }) {
  const rows = file.hunks.flatMap(({ lines }) => lines).filter((row) => row.kind !== '-' && row.new >= from && row.new <= line)
  return { path: file.path, from, lines: rows.map(({ text }) => text) }
}

// changeOf is a suggestion as the lines of a change that begins at line from: what stays at either end, what goes and
// what comes. was are the lines it is about; where they are not known, only what comes is there.
export function changeOf(was, lines, from) {
  const old = was ?? []
  const most = Math.min(old.length, lines.length)
  let head = 0
  while (head < most && old[head] === lines[head]) head++
  let tail = 0
  while (tail < most - head && old.at(-1 - tail) === lines.at(-1 - tail)) tail++
  const [oldEnd, newEnd] = [old.length - tail, lines.length - tail]
  const line = (kind, text, i, j) => ({ kind, text, old: i === null ? null : from + i, new: j === null ? null : from + j })
  return [
    ...old.slice(0, head).map((text, i) => line(' ', text, i, i)),
    ...old.slice(head, oldEnd).map((text, i) => line('-', text, head + i, null)),
    ...lines.slice(head, newEnd).map((text, i) => line('+', text, null, head + i)),
    ...old.slice(oldEnd).map((text, i) => line(' ', text, oldEnd + i, newEnd + i)),
  ]
}
