// log.js: the log of a job. GitHub gives one text for the whole job, each line with its time; here it becomes lines,
// groups that fold, and which step wrote what. A line's number counts from the top of the job, for the page, the AI
// and a link alike.

import { inBytes } from './words.js'

const STAMP = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z) ?/
const MARK = /^##\[([a-z]+)\]/
const KINDS = { group: 'group', endgroup: 'end', error: 'error', warning: 'warning', notice: 'notice', debug: 'debug', command: 'command', section: 'section' }
// Colours and the other things a program tells a terminal.
// eslint-disable-next-line no-control-regex
const ESCAPES = /\u001b(?:\[[0-9;:?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\^_])/g

class Line {
  constructor(at, raw, kind) {
    Object.assign(this, { at, raw, kind })
  }
  // text is the line without its colours.
  get text() {
    return (this.bare ??= this.raw.includes('\u001b') ? this.raw.replace(ESCAPES, '') : this.raw)
  }
}

export function linesOf(log) {
  let at = null
  const rows = log.replace(/^\uFEFF/, '').split('\n')
  if (rows.at(-1) === '') rows.pop()
  return rows.map((row) => {
    const [stamp, iso] = STAMP.exec(row) ?? ['']
    if (iso) at = Date.parse(iso) || at
    let raw = row.slice(stamp.length).replace(/\r+$/, '')
    // A bar that a program draws over itself: what stood there last is what it said.
    if (raw.includes('\r')) raw = raw.split('\r').findLast(Boolean) ?? ''
    const [mark, word] = MARK.exec(raw) ?? []
    if (word in KINDS) return new Line(at, raw.slice(mark.length), KINDS[word])
    return raw.startsWith('[command]') ? new Line(at, raw.slice(9), 'command') : new Line(at, raw, '')
  })
}

// holeOf stands in place of lines that were not read, bytes of them, or null where nobody knows how many.
export const holeOf = (bytes) => new Line(null, `${bytes ? `${inBytes(bytes)} of the log are` : 'A part of the log is'} left out here`, 'hole')

// ---- which step wrote what

// How well a line opens a step: a step's own lines begin with "Run …" and what it was given, in a group; what cleans
// up after an action begins with its own words. 0 opens none.
function opens({ kind, text }, name) {
  if (kind === 'group' && text.startsWith('Run ')) return text === name ? 3 : 1
  if (kind) return 0
  if (text === 'Post job cleanup.') return name.startsWith('Post ') ? 2 : 1
  return /^(Cleaning up orphan processes|Evaluate and set job outputs)$/.test(text) ? (name === 'Complete job' ? 2 : 1) : 0
}
const ACTION = /^Run (?:[\w.-]+\/|\.{1,2}\/)\S+$/ // its own steps open the same way

// partsOf says which lines each step wrote: [{step, from, to}], from and to as places in lines, to not among them. A
// step that wrote nothing has none. GitHub knows when a step began to the second, so the line that opens it is looked
// for within that second. hole is the place among the lines where some are left out: of a step that lies in there
// nothing is known (hidden), and one that began in there has the first lines after it.
export function partsOf(lines, steps, hole = null) {
  const [before, after] = hole === null ? [] : [lines[hole - 1]?.at ?? 0, lines[hole + 1]?.at ?? Infinity]
  const beganIn = ({ from }) => hole !== null && from > before && from <= after
  const isHidden = (step) => beganIn(step) && (step.to ?? Infinity) <= after
  const ran = steps.filter((step) => step.from && !step.skipped && !isHidden(step))
  const marks = lines.flatMap((line, i) => (opens(line, '') ? [i] : []))
  const starts = new Map()
  let last = -1
  ran.forEach((step, k) => {
    if (!k) last = lines.length ? 0 : -1
    else {
      const later = marks.filter((i) => i > last && lines[i].at >= step.from)
      const near = later.filter((i) => lines[i].at < step.from + 1000)
      const all = near.length ? near : beganIn(step) ? [hole + 1] : later.slice(0, 1)
      const best = Math.max(0, ...all.map((i) => opens(lines[i], step.name)))
      const fit = all.filter((i) => opens(lines[i], step.name) === best)
      // The steps inside an action may begin in this same second: the last marks belong to the job's own then.
      const others = ran.slice(k + 1).filter(({ from }) => from === step.from).length
      const inside = ACTION.test(lines[last]?.text ?? '')
      last = fit[inside ? Math.max(0, fit.length - 1 - others) : 0] ?? lines.findIndex((line, i) => i > last && line.at >= step.from)
    }
    if (last < 0) last = Infinity
    if (last < lines.length) starts.set(step, last)
  })
  const begun = [...starts.values(), lines.length]
  let n = 0
  return steps.map((step) => (starts.has(step) ? { step, from: starts.get(step), to: begun[++n] } : { step, from: null, to: null, ...(!step.skipped && step.from && isHidden(step) && { hidden: true }) }))
}

// mainPart is where the reading of a log begins: the part of the step that failed (broke), or else of the last of the
// job's own.
export function mainPart(parts, broke = null) {
  const wrote = parts.filter(({ from }) => from !== null)
  return wrote.find(({ step }) => step.number === broke?.number) ?? wrote.findLast(({ step }) => !/^(?:Post |Complete job$|Set up job$)/.test(step.name)) ?? wrote[0] ?? null
}

// groupsOf are the groups among the lines: Map(first line -> the line after its last). They do not hold each other.
export function groupsOf(lines, from = 0, to = lines.length) {
  const groups = new Map()
  let open = null
  const shut = (i) => {
    if (open !== null && i > open + 1) groups.set(open, i)
    open = null
  }
  for (let i = from; i < to; i++) {
    const { kind } = lines[i]
    if (kind === 'group') {
      shut(i)
      open = i
    } else if (kind === 'end') shut(i + 1)
    else if (kind === 'hole') shut(i)
  }
  return groups // one that nobody ended is just a line
}

// commandOf is what a step ran: the lines of its script, as the step's first group shows them.
export function commandOf(lines, { from, to }) {
  if (from === null || lines[from].kind !== 'group') return ''
  const script = []
  for (let i = from + 1; i < to; i++) {
    const { kind, text } = lines[i]
    if (kind || /^shell: /.test(text)) return kind === 'end' ? '' : script.join('\n').trim() || lines[from].text.replace(/^Run /, '')
    script.push(text)
  }
  return ''
}

// ---- finding

// finderOf makes what is typed into a pattern: small letters find capitals too, and /…/ is a pattern of its own.
export function finderOf(words) {
  const text = words.trim()
  if (!text) return null
  const [, own, flags = ''] = /^\/(.+)\/(i?)$/.exec(text) ?? []
  try {
    return new RegExp(own ?? text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), `g${own ? flags : /\p{Lu}/u.test(text) ? '' : 'i'}`)
  } catch {
    return null // a pattern that is not finished yet
  }
}

export function find(lines, pattern) {
  if (!pattern) return []
  const found = []
  lines.forEach((line, i) => {
    pattern.lastIndex = 0
    if (line.kind !== 'end' && line.kind !== 'hole' && pattern.exec(line.text)?.[0]) found.push(i)
  })
  return found
}

// ---- the places in the code that a line names

const PLACE = /(?:^|[\s("'`=[@>])((?:\.{0,2}\/|[A-Za-z]:[\\/])?[\w@.+-]+(?:[\\/][\w@.+-]+)*\.[A-Za-z][A-Za-z0-9]{0,7})(?::(\d+)(?::(\d+))?|\((\d+),(\d+)\)|", line (\d+))/g
const HOME = /^(?:\/home\/runner\/work\/[^/]+\/[^/]+\/|\/Users\/runner\/work\/[^/]+\/[^/]+\/|[A-Za-z]:\/a\/[^/]+\/[^/]+\/|\/__w\/[^/]+\/[^/]+\/|\/github\/workspace\/|\.\/)/
const OUTSIDE = /(^|\/)(node_modules|site-packages|\.cargo|hostedtoolcache|toolcache)\/|^(node:|\/|[A-Za-z]:|\.\.)/

// placesOf are {path, line, col, from, to}: from and to are where the words stand in the line. The path is as the
// repository has it. What lies outside the repository, such as in node_modules, is left out.
export function placesOf(text) {
  const places = []
  for (const found of text.matchAll(PLACE)) {
    const [all, name, line, col, row, column, python] = found
    const path = name.replaceAll('\\', '/').replace(HOME, '')
    if (OUTSIDE.test(path)) continue
    const from = found.index + all.indexOf(name)
    places.push({ path, line: Number(line ?? row ?? python), col: Number(col ?? column) || null, from, to: found.index + all.length })
  }
  return places
}

// ---- colours

const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']
const HUES = ['red', 'yellow', 'green', 'cyan', 'blue', 'magenta']

// nearest names one of the terminal's sixteen for a colour given in numbers: the theme's own is easy to read.
function nearest(r, g, b) {
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)]
  if (most - least < 34) return most < 60 ? 'bright-black' : most < 150 ? 'bright-black' : most < 215 ? 'white' : 'bright-white'
  const hue = most === r ? ((g - b) / (most - least) + 6) % 6 : most === g ? (b - r) / (most - least) + 2 : (r - g) / (most - least) + 4
  return `${most > 215 && least > 60 ? 'bright-' : ''}${HUES[Math.round(hue) % 6]}`
}

function byNumber(n) {
  if (n < 8) return NAMES[n]
  if (n < 16) return `bright-${NAMES[n - 8]}`
  if (n >= 232) return nearest(...Array(3).fill(8 + (n - 232) * 10))
  const part = (by) => [0, 95, 135, 175, 215, 255][Math.floor((n - 16) / by) % 6]
  return nearest(part(36), part(6), part(1))
}

// paint cuts a line into pieces of one look: [[text, {fg, bg, bold, dim, slant, under}]], as far as its first letters (most) go.
export function paint(raw, most = Infinity) {
  if (!raw.includes('\u001b')) return raw ? [[raw.slice(0, most), null]] : []
  const pieces = []
  let look = {}
  let at = 0
  let left = most
  const put = (text) => {
    if (!text || left <= 0) return
    const plain = Object.values(look).every((one) => !one)
    pieces.push([text.slice(0, left), plain ? null : { ...look }])
    left -= text.length
  }
  for (const found of raw.matchAll(ESCAPES)) {
    if (left <= 0) return pieces
    put(raw.slice(at, found.index))
    at = found.index + found[0].length
    // eslint-disable-next-line no-control-regex
    const [, codes] = /^\u001b\[([0-9;:]*)m$/.exec(found[0]) ?? []
    if (codes !== undefined) look = lookOf(look, codes.split(/[;:]/).map(Number))
  }
  put(raw.slice(at))
  return pieces
}

function lookOf(before, codes) {
  let look = { ...before }
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i]
    if (code === 0) look = {}
    else if (code === 1) look.bold = true
    else if (code === 2) look.dim = true
    else if (code === 3) look.slant = true
    else if (code === 4) look.under = true
    else if (code === 7) [look.fg, look.bg] = [look.bg ?? 'black', look.fg ?? 'white']
    else if (code === 22) look.bold = look.dim = false
    else if (code === 23) look.slant = false
    else if (code === 24) look.under = false
    else if (code === 39) look.fg = null
    else if (code === 49) look.bg = null
    else if (code === 38 || code === 48) {
      const key = code === 38 ? 'fg' : 'bg'
      if (codes[i + 1] === 5) [look[key], i] = [byNumber(codes[i + 2] ?? 7), i + 2]
      else if (codes[i + 1] === 2) [look[key], i] = [nearest(codes[i + 2] ?? 0, codes[i + 3] ?? 0, codes[i + 4] ?? 0), i + 4]
    } else if (code >= 30 && code <= 37) look.fg = NAMES[code - 30]
    else if (code >= 40 && code <= 47) look.bg = NAMES[code - 40]
    else if (code >= 90 && code <= 97) look.fg = `bright-${NAMES[code - 90]}`
    else if (code >= 100 && code <= 107) look.bg = `bright-${NAMES[code - 100]}`
  }
  return look
}
