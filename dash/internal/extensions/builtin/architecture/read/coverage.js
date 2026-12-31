// coverage.js: which lines the tests ran, by the reports that the project's own test tools leave behind: lcov, Istanbul
// (Jest, Vitest, nyc, c8), Cobertura and coverage.py, JaCoCo, Go's cover profile, Clover and SimpleCov. Nothing is run
// for it. A report is mostly a file that git ignores, and it is of the code as it was when the tests ran: a file that
// changed since says so, and its lines are not counted.
import { baseOf, dirOf, join } from './resolve.js'

// The names such reports go by, for the action that asks git for ignored ones too (forge-extension.json: reports).
const NAMES = /(?:^|\/)(?:lcov\.info|[\w.-]+\.lcov|coverage-final\.json|coverage-summary\.json|coverage\.json|\.resultset\.json|cobertura[\w.-]*\.xml|coverage[\w.-]*\.xml|clover\.xml|jacoco[\w.-]*\.xml|(?:c|cover|coverage)\.out|[\w.-]+\.coverprofile)$/i
export const isReport = (path) => NAMES.test(path) && !/(^|\/)node_modules\//.test(path)

// Of several in one folder, written by one tool at one time, the first of these is read.
const BEST = [/lcov/i, /coverage-final\.json$/i, /cobertura|coverage[\w.-]*\.xml$/i, /jacoco/i, /\.out$|\.coverprofile$/i, /\.resultset\.json$/i, /clover\.xml$/i, /coverage\.json$/i, /summary\.json$/i]
const rank = (path) => (BEST.findIndex((one) => one.test(baseOf(path))) + BEST.length + 1) % (BEST.length + 1)
export function chosen(paths) {
  const folders = Map.groupBy(paths.filter(isReport), dirOf)
  return [...folders.values()].map((all) => all.toSorted((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))[0]).sort()
}

// ---- the forms: each answers [{path, lines: Map(line -> whether it ran)}], or {path, covered, total} of a summary

const take = (lines, line, ran) => {
  if (line > 0) lines.set(line, ran || (lines.get(line) ?? false))
}

function lcov(text) {
  const out = []
  let one = null
  for (const row of text.split('\n')) {
    if (row.startsWith('SF:')) out.push((one = { path: row.slice(3).trim(), lines: new Map() }))
    else if (row.startsWith('DA:') && one) {
      const [line, hits] = row.slice(3).split(',')
      take(one.lines, Number(line), Number(hits) > 0)
    }
  }
  return out
}

const attribute = (tag, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? ''
const plainly = (text) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name])

function xml(text) {
  const out = new Map()
  const at = (path) => out.get(path) ?? out.set(path, { path, lines: new Map() }).get(path)
  if (/<report\b/.test(text) && /<sourcefile\b/.test(text)) {
    // JaCoCo: a line has the instructions that were missed and covered.
    for (const [, name, body] of text.matchAll(/<package\b[^>]*\bname="([^"]*)"[^>]*>([\s\S]*?)<\/package>/g)) {
      for (const [, file, rows] of body.matchAll(/<sourcefile\b[^>]*\bname="([^"]*)"[^>]*>([\s\S]*?)<\/sourcefile>/g)) {
        const { lines } = at(plainly(name ? `${name}/${file}` : file))
        for (const [tag] of rows.matchAll(/<line\b[^>]*>/g)) take(lines, Number(attribute(tag, 'nr')), Number(attribute(tag, 'ci')) > 0)
      }
    }
    return [...out.values()]
  }
  if (/<project\b/.test(text) && /<file\b/.test(text)) {
    // Clover
    for (const [, tag, body] of text.matchAll(/(<file\b[^>]*[^/])>([\s\S]*?)<\/file>/g)) {
      const { lines } = at(plainly(attribute(tag, 'path') || attribute(tag, 'name')))
      for (const [row] of body.matchAll(/<line\b[^>]*>/g)) if (attribute(row, 'type') !== 'method') take(lines, Number(attribute(row, 'num')), Number(attribute(row, 'count')) > 0)
    }
    return [...out.values()]
  }
  // Cobertura: what a class holds stands in the file it is in, below one of the sources.
  const sources = [...text.matchAll(/<source>([^<]*)<\/source>/g)].map(([, source]) => plainly(source.trim())).filter(Boolean)
  for (const [, tag, body] of text.matchAll(/(<class\b[^>]*[^/])>([\s\S]*?)<\/class>/g)) {
    const one = at(plainly(attribute(tag, 'filename')))
    one.under = sources
    for (const [row] of body.matchAll(/<line\b[^>]*>/g)) take(one.lines, Number(attribute(row, 'number')), Number(attribute(row, 'hits')) > 0)
  }
  return [...out.values()]
}

// Go tells of blocks, from line and column to line and column; the profile names a file by its package.
function profile(text) {
  const out = new Map()
  for (const row of text.split('\n')) {
    const [, path, from, to, count] = /^(.+):(\d+)\.\d+,(\d+)\.\d+ \d+ (\d+)\s*$/.exec(row) ?? []
    if (!path) continue
    const { lines } = out.get(path) ?? out.set(path, { path, lines: new Map() }).get(path)
    for (let line = Number(from); line <= Number(to); line++) take(lines, line, Number(count) > 0)
  }
  return [...out.values()]
}

function json(text) {
  const said = JSON.parse(text)
  const out = []
  if (said === null || typeof said !== 'object') return out
  // coverage.py
  if (said.files && typeof said.files === 'object' && !Array.isArray(said.files)) {
    for (const [path, one] of Object.entries(said.files)) {
      const lines = new Map()
      for (const line of one.executed_lines ?? []) take(lines, line, true)
      for (const line of one.missing_lines ?? []) take(lines, line, false)
      out.push({ path, lines })
    }
    return out
  }
  for (const [path, one] of Object.entries(said)) {
    if (!one || typeof one !== 'object') continue
    if (one.statementMap && one.s) {
      // Istanbul: a line ran if a statement that begins on it did.
      const lines = new Map()
      for (const [id, { start }] of Object.entries(one.statementMap)) take(lines, start?.line, one.s[id] > 0)
      out.push({ path: one.path ?? path, lines })
    } else if (one.lines && typeof one.lines.total === 'number') {
      if (path !== 'total') out.push({ path, covered: one.lines.covered, total: one.lines.total })
    } else if (one.coverage) {
      // SimpleCov, for each suite: a line is null where there is nothing to run.
      for (const [file, rows] of Object.entries(one.coverage)) {
        const lines = new Map()
        for (const [i, hits] of (rows.lines ?? rows).entries()) if (typeof hits === 'number') take(lines, i + 1, hits > 0)
        out.push({ path: file, lines })
      }
    }
  }
  return out
}

// linesIn reads one report; what is no report, or is cut off, says nothing.
export function linesIn(path, text) {
  try {
    if (/\.json$/i.test(path)) return json(text)
    if (/\.xml$/i.test(path)) return xml(text)
    if (/^mode: /.test(text)) return profile(text)
    return lcov(text)
  } catch {
    return []
  }
}

// ---- whose lines they are

// placer finds the file of the project a report means: by the path as it is, by one from the report's folder or one over
// it, or else by the longest end of it that only one file has.
export function placer(files, report, root) {
  const ends = new Map()
  for (const path of files) ends.get(baseOf(path))?.push(path) ?? ends.set(baseOf(path), [path])
  const top = `${root.replaceAll('\\', '/').replace(/\/+$/, '')}/`
  return (said, under = []) => {
    const plain = said.replaceAll('\\', '/').replace(/^file:\/\//, '')
    for (const path of [plain, ...under.map((one) => `${one.replaceAll('\\', '/').replace(/\/+$/, '')}/${plain}`)]) {
      if (path.startsWith(top) && files.has(path.slice(top.length))) return path.slice(top.length)
      const relative = path.replace(/^(\.\/)+/, '')
      if (files.has(relative)) return relative
      for (let folder = dirOf(report); folder; folder = dirOf(folder)) {
        const there = join(folder, relative)
        if (files.has(there)) return there
      }
    }
    const steps = plain.split('/').filter(Boolean)
    let some = ends.get(steps.at(-1)) ?? []
    // The more of the path agrees, the surer; one name alone may be any file's.
    let best = null
    for (let n = 2; n <= steps.length && some.length; n++) {
      const end = steps.slice(-n).join('/')
      some = some.filter((path) => path === end || path.endsWith(`/${end}`))
      if (some.length === 1) best = some[0]
    }
    return some.length > 1 ? null : best
  }
}

// covering puts some reports together: {files: Map(path -> {lines, covered, total}), reports: [{path, files, strange}]},
// strange being how many of its files are none of the project's. What one test ran did run, whatever the others say.
export function covering(paths, reports, root) {
  const files = new Map()
  const out = []
  for (const { path: report, text } of reports) {
    const place = placer(paths, report, root)
    let [own, strange] = [0, 0]
    for (const { path: said, lines, under, covered = 0, total = 0 } of linesIn(report, text)) {
      const path = place(said, under)
      if (!path) {
        strange++
        continue
      }
      own++
      const one = files.get(path)
      if (!lines) one ?? files.set(path, { lines: null, covered, total, report })
      else if (one?.lines) for (const [line, ran] of lines) take(one.lines, line, ran)
      else files.set(path, { lines, report })
    }
    out.push({ path: report, files: own, strange })
  }
  for (const one of files.values()) if (one.lines) Object.assign(one, { covered: [...one.lines.values()].filter(Boolean).length, total: one.lines.size })
  return { files, reports: out }
}

// fits says whether the lines of a report can be those of a text. A report may be older than the file from the first time
// it is seen: then it tells of lines past the end, or of empty ones. Go tells of whole blocks, with the empty lines in
// them, and V8 of every line there is.
export function fits(lines, text, path = '') {
  const rows = text.replace(/\r?\n$/, '').split('\n')
  const last = Math.max(0, ...lines.keys())
  if (last > rows.length) return false
  if (/\.go$/.test(path)) return true
  if (last > 1 && lines.size === last) return rows.length - last <= 1
  return [...lines.keys()].every((line) => rows[line - 1].trim())
}

// addedIn are the lines that a change of a file brings, by their numbers in the newer version (git's own words).
export function addedIn(diff) {
  const out = []
  let line = 0
  for (const row of diff.split('\n')) {
    const head = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(row)
    if (head) line = Number(head[1])
    else if (line && row[0] === '+') out.push(line++)
    else if (line && row[0] !== '-' && row[0] !== '\\') line++
  }
  return out
}

// runsIn writes line numbers as ranges: [4, 5, 6, 9] is [[4, 6], [9, 9]].
export function runsIn(lines) {
  const out = []
  for (const line of lines.toSorted((a, b) => a - b)) out.at(-1)?.[1] === line - 1 ? (out.at(-1)[1] = line) : out.push([line, line])
  return out
}
