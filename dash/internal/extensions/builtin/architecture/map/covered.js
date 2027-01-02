// covered.js: what the tests ran, told of the parts of a map: how much of each, where the most is left out, and which of
// the lines that a change brings no test ran (read/coverage.js reads the reports).
import { runsIn } from '../read/coverage.js'
import { fileOf } from './things.js'

// shareOf is how much of a part's lines ran: {covered, total, files, known, stale}, files being those it holds, known those a
// report tells of, and stale those that changed since. Of a function it is its own lines.
export function shareOf(atlas, covered, id) {
  if (!covered) return null
  const part = atlas.get(id)
  if (!part || part.outside) return null
  if (part.kind === 'thing') {
    const one = covered.files.get(fileOf(id))
    if (!one?.lines) return null
    const own = [...one.lines].filter(([line]) => line >= part.thing.line && line <= part.thing.end)
    return { covered: own.filter(([, ran]) => ran).length, total: own.length, files: 1, known: 1, stale: 0 }
  }
  const all = (covered.shares ??= new Map())
  if (all.get('')?.of !== atlas) all.clear()
  all.get('') ?? all.set('', { of: atlas })
  const at = (one) => {
    const name = ` ${one}`
    if (!all.has(name)) all.set(name, make(one))
    return all.get(name)
  }
  const make = (one) => {
    const { kind, parts, path } = atlas.get(one)
    if (kind === 'file') {
      const own = covered.files.get(path)
      const test = atlas.isTest(path)
      return { covered: own?.covered ?? 0, total: own?.total ?? 0, files: test ? 0 : 1, known: own ? 1 : 0, stale: covered.stale.has(path) ? 1 : 0 }
    }
    const sum = { covered: 0, total: 0, files: 0, known: 0, stale: 0 }
    for (const child of parts) if (!atlas.get(child).outside) for (const [key, value] of Object.entries(at(child))) sum[key] += value
    return sum
  }
  return at(id)
}
export const percent = ({ covered, total }) => (total ? Math.floor((covered / total) * 100) : 0)

// barest are the files of a part with the most lines that no test ran: [{id, missed, covered, total}].
export function barest(atlas, covered, id = '') {
  return atlas
    .under(id)
    .filter((path) => covered.files.has(path) && atlas.at(path) === path)
    .map((path) => ({ id: path, ...shareOf(atlas, covered, path) }))
    .map((one) => ({ ...one, missed: one.total - one.covered }))
    .filter(({ missed }) => missed)
    .sort((a, b) => b.missed - a.missed)
}

// bareIn are the lines a comparison brings that no test ran: {files: [{path, lines, runs}], lines, told, unknown}. lines is
// how many of them, told of how many changed lines the reports know, unknown the changed files they say nothing of, or
// that changed after the tests ran.
export function bareIn(atlas, covered, added) {
  const out = { files: [], lines: 0, told: 0, unknown: [] }
  for (const [path, lines] of added) {
    if (atlas.isTest(path) || atlas.after?.files.get(path)?.test) continue
    const one = covered.files.get(path)
    if (!one?.lines) {
      out.unknown.push(path)
      continue
    }
    const known = lines.filter((line) => one.lines.has(line))
    const bare = known.filter((line) => !one.lines.get(line))
    out.told += known.length
    out.lines += bare.length
    if (bare.length) out.files.push({ path, lines: bare, runs: runsIn(bare) })
  }
  out.files.sort((a, b) => b.lines.length - a.lines.length)
  return out
}

export const rangeWords = (runs, most = 6) => `${runs.slice(0, most).map(([from, to]) => (from === to ? from : `${from}-${to}`)).join(', ')}${runs.length > most ? ` and ${runs.length - most} more` : ''}`
