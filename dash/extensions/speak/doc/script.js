// script.js: a script, which is a text in Markdown that anybody can read and write by hand, and git keeps:
//
//   ---
//   cast: Host = Kenzie, Guest = Owen
//   file: assets/voice/welcome.ogg
//   ---
//   # Welcome
//
//   Host: Welcome to the shop. Ask for a feature in plain words.
//
//   This is said by the host too.
//
//   [pause 1.5]
//
//   Guest: And who does the work?
//
//   ## The second part
//
//   <!-- nobody hears this -->
//
// A paragraph is a line that is spoken. A name before it, of a voice or of somebody in the cast, says who speaks from
// there on, and before any name it is the first of the cast; a row of a paragraph that begins with one is a line of its
// own. A heading of the second level names a part, a comment is a note, and neither is spoken.
import { VOICES, voiceOf } from '../engine/voices.js'

export const PAUSE = 0.4 // seconds between two lines that say nothing else
const FIRST = VOICES[0].name

let last = 0
const fresh = () => `l${++last}`

// Item: {id, kind: line | part | note, text, who, pause}. who and pause are a line's; pause is null for the usual one.
export const line = (text, who, pause = null) => ({ id: fresh(), kind: 'line', text, who, pause })
export const other = (kind, text) => ({ id: fresh(), kind, text })

// Script: {title, cast: {name: voice's name}, file: {to, each, captions}, extra: [lines of the head that are not ours], items}
export const empty = (title = '') => ({ title, cast: {}, file: {}, extra: [], items: [] })

export const lines = (script) => script.items.filter(({ kind }) => kind === 'line')

// voiceOfLine is the voice that speaks a line: that of its name in the cast, or the one that has the name itself.
export const voiceOfName = (script, name) => voiceOf(script.cast[name] ?? name) ?? VOICES[0]
export const spoken = (script, item) => ({ voice: voiceOfName(script, item.who).id, text: item.text })
export const pauseAfter = ({ pause }) => pause ?? PAUSE

// names are all that may stand before a line: the cast first, then the voices.
export const names = (script) => [...new Set([...Object.keys(script.cast), ...VOICES.map(({ name }) => name)])]

const LONGEST = 40 // characters of a name
export const cleanName = (name) => name.replace(/[:=,\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LONGEST)
// tidyText is a line's text as a file can hold it: no empty row in it, which would end it.
export const tidyText = (text) => text.replace(/\r\n?/g, '\n').replace(/[^\S\n]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim()

// copied is what somebody takes along of some items: each that says something, with who says it, so that it comes into a
// script as it was.
export const copied = (items) => items.filter(({ text }) => tidyText(text)).map(({ text, who }) => `${who ? `${who}: ` : ''}${tidyText(text)}`).join('\n\n')

const HEAD = /^---\n([\s\S]*?)\n---(?:\n|$)/
const PAUSES = /^\[pause\s+(\d+(?:\.\d+)?)\s*(ms|s|seconds?)?\]$/i

// read makes a script of a text. cast are people whom it need not name in its head, who is who speaks until it says a name.
export function read(text, { cast = {}, who: first = null } = {}) {
  const script = { ...empty(), cast: { ...cast } }
  let body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  let title = '' // as other tools write it into the head: a heading in the text comes first
  const head = body.match(HEAD)
  if (head) {
    body = body.slice(head[0].length)
    for (const row of head[1].split('\n')) {
      const [, key, value] = row.match(/^(\w+):\s*(.*)$/) ?? []
      if (key === 'cast') Object.assign(script.cast, Object.fromEntries(value.split(',').map((one) => one.split('=').map((part) => part.trim())).filter(([name, voice]) => name && voice && voiceOf(voice)).map(([name, voice]) => [name, voiceOf(voice).name])))
      else if (key === 'file') script.file.to = value
      else if (key === 'files') script.file.each = value === 'each line'
      else if (key === 'captions') script.file.captions = value
      else if (key === 'title') title = value.trim().replace(/^(["'])(.*)\1$/, '$2')
      else if (row.trim()) script.extra.push(row)
    }
  }
  let who = first
  let now = null // the rows of the line that is being read
  const end = () => {
    const words = now?.join('\n').trim()
    if (words) script.items.push(line(words, who))
    now = null
  }
  for (let at = 0; at < body.length; ) {
    const [from, to] = [at, body.indexOf('\n', at)]
    const row = body.slice(from, to < 0 ? body.length : to)
    at = to < 0 ? body.length : to + 1
    const words = now ? row.trimEnd() : row.trim()
    if (words.startsWith('<!--')) {
      const open = body.indexOf('<!--', from)
      const close = body.indexOf('-->', open)
      if (close >= 0) {
        end()
        script.items.push(other('note', body.slice(open + 4, close).trim()))
        at = close + 3
        continue
      }
    }
    const [, pause, unit] = words.match(PAUSES) ?? []
    const said = saidBy(script, words)
    if (!words) end()
    else if (pause) {
      end()
      const before = script.items.findLast(({ kind }) => kind === 'line')
      if (before) before.pause = Math.min(60, Number(pause) / (unit === 'ms' ? 1000 : 1))
    } else if (/^#{1,6}\s/.test(words)) {
      end()
      const name = words.replace(/^#+\s+/, '')
      if (/^#\s/.test(words) && !script.title && !script.items.length) script.title = name
      else script.items.push(other('part', name))
    } else if (said) {
      end()
      who = said.who
      now = [unmasked(script, said.text)]
    } else if (now) now.push(unmasked(script, words))
    else {
      who ??= Object.keys(script.cast)[0] ?? FIRST
      now = [unmasked(script, words)]
    }
  }
  end()
  script.title ||= title
  return script
}

// saidBy finds the name that a row begins with, of somebody whom the script knows or of a voice: {who, text}. The name may
// stand in bold, as other programs write it.
export function saidBy(script, text) {
  const [, name, rest] = text.match(/^\**([^:*\n]{1,40})\**:\**(?:\s+|$)([\s\S]*)$/) ?? []
  const who = name && names(script).find((one) => one.toLowerCase() === name.trim().toLowerCase())
  return who ? { who, text: rest } : null
}

// A row of a line may begin as something else does: a backslash before it says that it is the line's. Before the first one
// so does the name of who says it.
const special = (row) => /^(\\|#{1,6}\s|<!--|---$|\[pause\s)/i.test(row)
const unmasked = (script, row) => (row[0] === '\\' && (special(row.slice(1)) || saidBy(script, row.slice(1))) ? row.slice(1) : row)
const masked = (script, text) => text.split('\n').map((row, i) => (special(row) || (i && saidBy(script, row)) ? `\\${row}` : row)).join('\n')

export function write(script) {
  const out = []
  let who = null
  for (const item of script.items) {
    if (item.kind === 'part') out.push(`## ${item.text.replace(/\s+/g, ' ').trim()}`)
    else if (item.kind === 'note') out.push(`<!-- ${item.text.replaceAll('-->', '—>').trim()} -->`)
    else {
      const text = tidyText(item.text)
      if (!text) continue
      out.push(`${item.who !== who || saidBy(script, text) ? `${item.who}: ` : ''}${masked(script, text)}`)
      who = item.who
      if (item.pause !== null && item.pause !== PAUSE) out.push(`[pause ${Number(item.pause.toFixed(2))}]`)
    }
  }
  if (script.title) out.unshift(`# ${script.title.replace(/\s+/g, ' ').trim()}`)
  const { cast, file, extra } = script
  const head = [
    ...(Object.keys(cast).length ? [`cast: ${Object.entries(cast).map(([name, voice]) => `${name} = ${voice}`).join(', ')}`] : []),
    ...(file.to ? [`file: ${file.to}`] : []),
    ...(file.each ? ['files: each line'] : []),
    ...(file.captions ? [`captions: ${file.captions}`] : []),
    ...extra,
  ]
  return `${head.length ? `---\n${head.join('\n')}\n---\n` : ''}${out.join('\n\n')}\n`
}

// follow is what a text says, with the items that were there already under the ids they had: what is picked or played
// stays so, also when somebody else changed the file.
export function follow(before, text) {
  const script = read(text)
  const begun = ({ kind, text: words }) => kind === 'line' && !words.trim()
  const were = before.items.filter((item) => !begun(item))
  const left = new Set(were)
  const inFile = (item) => (item.kind === 'line' ? tidyText(item.text) : item.text.trim())
  const same = (a, b) => a.kind === b.kind && inFile(a) === inFile(b) && a.who === b.who
  const keep = (item, was) => {
    left.delete(was)
    item.id = was.id
    // The space after the last word is in no file: whoever is writing there has it still.
    if (same(item, was)) item.text = was.text
  }
  const open = []
  let from = 0
  for (const item of script.items) {
    const at = were.findIndex((was, i) => i >= from && same(item, was))
    if (at >= 0) {
      keep(item, were[at])
      from = at + 1
    } else open.push(item)
  }
  // One that says the same somewhere else was moved.
  const others = open.filter((item) => {
    const was = were.find((one) => left.has(one) && same(item, one))
    if (was) keep(item, was)
    return !was
  })
  // What changed is the one that stood in its place, after the same neighbour.
  for (const item of others) {
    const i = script.items.indexOf(item)
    const above = script.items[i - 1]
    const next = were[were.findIndex(({ id }) => id === above?.id) + 1]
    if (next && left.has(next) && next.kind === item.kind) keep(item, next)
  }
  // A line with nothing in it yet is in no file: it stays where it was begun.
  before.items.forEach((was, i) => {
    if (!begun(was)) return
    const above = script.items.findIndex(({ id }) => id === before.items[i - 1]?.id)
    script.items.splice(above + 1, 0, was)
  })
  return script
}

// titled names the parts of a script for the ear and the eye: how many lines, and how long they take about.
const SPEED = 14.2 // characters a second, as the ten voices speak on average
export const seconds = (text) => Math.max(0.6, text.length / SPEED)
// A line that has no word yet is not spoken.
export const length = (script) =>
  lines(script)
    .filter(({ text }) => text.trim())
    .reduce((sum, item, i, all) => sum + seconds(item.text) + (i < all.length - 1 ? pauseAfter(item) : 0), 0)
