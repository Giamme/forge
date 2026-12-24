// failed.js: what a check wrote when it failed. It is read from the log of its own job, which GitHub has as soon as that
// job is done: `gh run view --log-failed` waits for all of the run, and takes the logs of its every job.
import { Trouble } from './gh.js'

const MOST = 500_000 // bytes of a log, which is all of nearly every one
const END = 2_000_000 // bytes of the end of one that is longer
const LONG = 1000 // letters of a line
const NEAR = 80 // lines of the end, where most programs say what went wrong

const COLOURS = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*m`, 'g') // a program's colours, as a terminal reads them
const STAMP = /^\uFEFF?(\d{4}-\d\d-\d\dT[\d:.]+Z) ?/
const WORDS = { error: 'Error: ', warning: 'Warning: ' } // what a line says of itself

// readFailed is what the step that failed wrote, up to where it did: {step, lines, told, gist}. told are the lines that say
// what went wrong, gist is the same without what differs from one machine to the next, or null where no line says it.
export async function readFailed(gh, repo, job, options) {
  const at = { host: repo.host, repo: repo.slug, job }
  const read = (from, to) => gh.read('check-log', { ...at, from: String(from), to: String(to - 1) }, { raw: true, ...options }).then(bytesOf)
  const end = async () => {
    const first = await read(0, MOST)
    return first.total > MOST ? read(Math.max(0, first.total - END), first.total) : first
  }
  const [log, { steps = [] }] = await Promise.all([
    end().catch((error) => {
      if (/HTTP 416/.test(error.detail)) return { text: '' } // it has no bytes at all
      throw error
    }),
    gh.read('check-job', at, options).catch(() => ({})),
  ])
  if (log.cut) throw new Trouble('large', 'It is larger than the app takes at once')
  const { step, lines } = stepIn(rowsOf(log.text), steps)
  const from = wrongAt(lines)
  const told = toldIn(lines, 60)
  return { step, lines, told, gist: from < 0 ? null : gistOf(told) }
}

// bytesOf are the bytes that were asked for, and how many there are in all. gh writes GitHub's headers above them.
function bytesOf({ text, cut }) {
  const end = /\r?\n\r?\n/.exec(text)
  const total = Number(/^content-range: bytes \d+-\d+\/(\d+)/im.exec(text.slice(0, end?.index ?? 0))?.[1])
  return { text: end ? text.slice(end.index + end[0].length) : '', total, cut }
}

const rowsOf = (text) => {
  let at = null
  return text.trimEnd().split('\n').map((row) => {
    const [stamp, iso] = STAMP.exec(row) ?? ['']
    if (iso) at = Date.parse(iso) || at
    return { at, text: row.slice(stamp.length).replace(COLOURS, '').replace(/\r+$/, '') }
  })
}

// stepIn finds the step that failed, and what it wrote up to its last error: what follows is the runner tidying up.
function stepIn(rows, steps) {
  const bad = steps.find(({ conclusion }) => conclusion === 'failure') ?? steps.find(({ conclusion }) => /cancelled|timed_out/.test(conclusion))
  const [from, to] = [Date.parse(bad?.started_at), Date.parse(bad?.completed_at) + 1000] // GitHub tells times to the second
  const own = rows.filter(({ at }) => at >= from && at < to)
  const all = own.length ? own : rows // no step is known, or its lines lie before what was read
  const last = all.findLastIndex(({ text }) => text.startsWith('##[error]'))
  const some = last < 0 ? all : all.slice(0, last + 1)
  // Above its lines a step says what it runs and with what.
  const head = some.findLastIndex(({ text }) => text.startsWith('##[group]Run '))
  const begin = head < 0 ? 0 : some.findIndex(({ text }, i) => i >= head && text === '##[endgroup]') + 1
  const lines = some.slice(begin).filter(({ text }) => text !== '##[endgroup]').map(({ text }) => text.replace(/^(?:##)?\[(\w+)\]/, (mark, word) => (mark.startsWith('##') ? (WORDS[word] ?? '') : word === 'command' ? '' : mark)))
  while (lines.length && !lines[0].trim()) lines.shift()
  return { step: bad?.name ?? some[head]?.text.slice('##[group]'.length) ?? '', lines }
}

// How the common programs begin what they say of what went wrong, wherever in a log it stands: Playwright, Jest, Go,
// pytest, unittest, Vitest, Rust and TypeScript.
const BEGINS = /^\s*(?:\d+\) \[|● .+ › |--- FAIL: |=+ FAILURES =+|(?:FAIL|ERROR): \w+ \(|⎯+ ?Failed |error(?:\[E\d+\])?: |Traceback \(most)|\berror TS\d+: /
// What any program may write of it near its end, and what it writes of what is well, which may have the same words.
const WRONG = /^\s*FAIL\b|\b(?:errors?|failed|failures?|fatal|panic(?:ked)?)\b|[✗✘×]/i
const WELL = /^\s*(?:[✓✔√]|ok\b|PASS\b).*|\b(?:0|no) (?:errors?|failed|failures?)\b|^Error: Process completed with exit code \d+/gi
const HEADING = /FAILURES =+|⎯+ ?Failed / // over what it says of each test
const PATH = /^\s*[\w.@-]*[/\\][\w.@/\\-]+$/

// wrongAt is the place of the first line that says what went wrong, or of the file above it where that stands on a line of
// its own; -1 where none says it.
export function wrongAt(lines) {
  const near = Math.max(0, lines.length - NEAR)
  let at = lines.findIndex((line) => BEGINS.test(line))
  if (at < 0) at = lines.findIndex((line, i) => i >= near && WRONG.test(line.replace(WELL, '')))
  if (at >= 0 && HEADING.test(lines[at])) return Math.max(at, lines.findIndex((line, i) => i > at && line.trim()))
  return at > 0 && PATH.test(lines[at - 1]) ? at - 1 : at
}

// toldIn are as many lines as there is room for from there on, or the last ones where none says it.
export function toldIn(lines, most) {
  const at = wrongAt(lines)
  return (at < 0 ? lines.slice(-most) : lines.slice(at, at + most)).map((line) => (line.length > LONG ? `${line.slice(0, LONG)} … and ${(line.length - LONG).toLocaleString('en')} letters more` : line))
}

const PLACES = /(?:\/home\/runner\/work|\/Users\/runner\/work|[A-Z]:\/a)\/[^/\s]+\/[^/\s]+\//g // where a machine keeps the code
const TIMES = /\b\d+(?:\.\d+)?\s?(?:ms|s|m|min)\b/g
export const gistOf = (told) => told.join('\n').replaceAll('\\', '/').replace(PLACES, '').replace(TIMES, '')
