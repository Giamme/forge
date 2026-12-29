// why.js: why a step failed, read from what it wrote. It knows how the usual tools say that something is wrong; of all
// others it takes the lines that GitHub marks as errors. again is whether the same code may pass when it is tried
// again: 'may', 'no', or null where the log does not say.
import { commandOf, placesOf } from './log.js'
import { brokeAt } from './shapes.js'
import { clip, plural } from './words.js'

const MOST = 40 // finds that are kept
const ROOM = 16 // lines of one that show
const WIDE = 2000 // letters of a line that are read: more than that no tool says in one, but a file of one line has them
const TITLE = 300 // letters of what a find says

const NETWORK = /ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|EPIPE|socket hang up|could not resolve host|temporary failure in name resolution|connection (?:timed out|reset|refused)|TLS handshake timeout|i\/o timeout|network is unreachable|fetch failed|(?:HTTP|status(?: code)?|error)[: ]*(?:429|50[234])|50[234] (?:Bad Gateway|Service Unavailable|Gateway Time-?out)|429 Too Many Requests|too many requests/i
const EXIT = /^Process completed with exit code (\d+)\.?$/
// What npm, pnpm and yarn write after a script of theirs that failed: which it was, and nothing of why.
const SCRIPT = /^\s*(?:npm (?:ERR!|error)(?: |$)|ELIFECYCLE\s+Command failed|error Command failed with exit code|info Visit https:\/\/yarnpkg\.com)/
const blank = (text) => !text.trim()

// Each reader takes the lines of the step ({text, kind}) and answers its finds: [{title, says, path, line, at, to}],
// at and to as places in those lines.

// says takes the first words after a place, up to where something else begins.
function saysAfter(rows, at, stop, skip = blank) {
  let i = at
  while (i < rows.length && skip(rows[i].text)) i++
  if (i >= rows.length || stop.test(rows[i].text)) return ''
  return rows[i].text.trim().replace(/^→ /, '')
}
const till = (rows, at, stop, most = ROOM) => {
  let i = at + 1
  while (i < rows.length && i < at + most && !stop.test(rows[i].text)) i++
  while (i > at + 1 && blank(rows[i - 1].text)) i--
  return i
}
const placeIn = (rows, from, to, fits = () => true) => {
  for (let i = from; i < to; i++) {
    const [place] = placesOf(rows[i].text)
    if (place && fits(rows[i].text)) return { path: place.path, line: place.line }
  }
  return {}
}
const each = (rows, pattern, make) =>
  rows.flatMap((row, i) => {
    const found = pattern.exec(row.text)
    return found ? [make(found, i)].filter(Boolean) : []
  })
const onceEach = (finds) => [...new Map(finds.toReversed().map((one) => [one.title + (one.path ?? ''), one])).values()].toReversed()

// vitest and jest
function vitest(rows) {
  const end = /^\s*(?:FAIL\s|⎯+)/
  return onceEach(each(rows, /^\s*FAIL\s+(?:\|[^|]+\|\s+)?(\S+\.[cm]?[jt]sx?)(?:\s+\[[^\]]*\])?(?: > (.+))?$/, ([, path, name], at) => {
    const to = till(rows, at, end)
    const says = saysAfter(rows, at + 1, end)
    if (!name && !/^\w*(?:Error|Failed)\b/.test(says)) return null // jest names the file first
    return { title: name?.trim() ?? path, says, at, to, ...{ path, line: null }, ...placeIn(rows, at + 1, to, (text) => /❯|at /.test(text)) }
  }))
}
function jest(rows) {
  const end = /^\s*(?:● |Test Suites:|FAIL |PASS )/
  return onceEach(each(rows, /^\s*● (?!Console)(.+)$/, ([, name], at) => {
    const to = till(rows, at, end)
    return { title: name.replaceAll(' › ', ' > '), says: saysAfter(rows, at + 1, end), at, to, ...placeIn(rows, at + 1, to, (text) => /\bat\b/.test(text)) }
  }))
}

function playwright(rows) {
  const end = /^\s*(?:\d+\) |\d+ (?:failed|passed|flaky|skipped))/
  return onceEach(each(rows, /^\s*\d+\) (?:\[([^\]]+)\] › )?(\S+?\.[cm]?[jt]sx?):(\d+)(?::\d+)? › (.+?)\s*─*$/, ([, on, path, line, name], at) => {
    const to = till(rows, at, end, 22)
    const own = placesOf(rows.slice(at + 1, to).map(({ text }) => text).find((text) => /^\s+at /.test(text)) ?? '')[0]
    return { title: `${name.replaceAll(' › ', ' > ')}${on ? ` (${on})` : ''}`, says: saysAfter(rows, at + 1, end), path: own?.path ?? path, line: own?.line ?? Number(line), at, to }
  }))
}

function goTests(rows) {
  const end = /^\s*(?:--- |=== |FAIL|ok\s|PASS|exit status)/
  const all = each(rows, /^\s*--- FAIL: (\S+)/, ([, name], at) => {
    const to = till(rows, at, end)
    const said = rows.slice(at + 1, to).map(({ text }) => /^\s+(\S+\.go):(\d+): (.*)$/.exec(text)).find(Boolean)
    // go names the file without its folder: that is no place one can go to.
    return { title: name, says: said ? `${said[3] || 'failed'} (${said[1]}:${said[2]})` : '', at, to }
  })
  return all.filter(({ title }) => !all.some((one) => one.title.startsWith(`${title}/`))) // the case, not the test that holds it
}
const panics = (rows) => each(rows, /^(panic: .+|fatal error: .+)$/, ([, words], at) => ({ title: words, says: '', at, to: till(rows, at, /^exit status/), ...placeIn(rows, at + 1, at + 14) })).slice(0, 1)

// pytest names each test that failed at its end. What went wrong stands further up, in the same order, under a head of
// its own: "____ TestLamps.test_dusk[2] ____", or "____ ERROR at setup of test_dusk ____".
function pytest(rows) {
  const HEAD = /^_+ (.*[^\s_].*) _+$/
  const heads = each(rows, HEAD, ([, words], at) => ({ words, at, error: words.startsWith('ERROR ') }))
  heads.forEach((head, i) => (head.end = heads[i + 1]?.at ?? rows.length))
  return each(rows, /^(FAILED|ERROR) (\S+?\.py)(?:::([^\s[]+(?:\[.*?\])?))?(?: - (.+))?$/, ([, how, path, name, says = ''], at) => {
    const own = name ? /(?:^|::)([^:[]+(?:\[.*)?)$/.exec(name)?.[1] : `collecting ${path}`
    const [after, inside] = [` ${own}`, `.${own}`]
    const i = heads.findIndex(({ words, error, at: top }) => top < at && error === (how === 'ERROR') && (words === own || words.endsWith(after) || words.endsWith(inside)))
    const title = name?.replaceAll('::', ' > ') ?? path
    if (i < 0) return { title, says, path, line: null, at, to: at + 1 }
    const [head] = heads.splice(i, 1) // another test of the same name has the next one
    const wrote = rows.slice(head.at, Math.min(head.end, at)).map(({ text }) => text)
    const place = wrote.map((text) => text.replaceAll('\\', '/')).find((text) => text.startsWith(`${path}:`) && /^\d+: /.test(text.slice(path.length + 1)))
    return { title, says: says || (/^E\s+(\S.*)/.exec(wrote.find((text) => /^E\s+\S/.test(text)))?.[1] ?? ''), path, line: place ? parseInt(place.slice(path.length + 1), 10) : null, at: head.at, to: Math.min(head.end, till(rows, head.at, /^=+ /, 40)) }
  })
}
function unittest(rows) {
  const end = /^(?:={10,}|-{10,}$)/
  return each(rows, /^(?:FAIL|ERROR): (\S+) \((.+?)\)/, ([, name], at) => {
    let to = at + 2
    while (to < rows.length && to < at + 60 && !(end.test(rows[to].text) && to > at + 2)) to++
    while (to > at + 2 && blank(rows[to - 1].text)) to--
    const own = rows.slice(at, to).flatMap(({ text }) => placesOf(text)).at(-1)
    return { title: name, says: rows.slice(at + 2, to).findLast(({ text }) => /^\w[\w.]*(?:Error|Exception|Failure)?\b/.test(text))?.text ?? '', path: own?.path ?? null, line: own?.line ?? null, at, to }
  })
}
const cargoTests = (rows) => each(rows, /^---- (\S+) stdout ----$/, ([, name], at) => {
  const to = till(rows, at, /^(?:---- |failures:)/)
  return { title: name, says: rows.slice(at + 1, to).find(({ text }) => text && !/^thread '/.test(text) && !/^note:/.test(text))?.text.trim() ?? '', at, to, ...placeIn(rows, at + 1, to, (text) => /panicked at/.test(text)) }
})

const tsc = (rows) => each(rows, /^\s*(\S+?\.[cm]?[jt]sx?)[(:](\d+)[,:](\d+)\)?(?: -|:)? error (TS\d+): (.+)$/, ([all, , , , code, says], at) => ({ title: says, says: code, ...placeIn([{ text: all.trim() }], 0, 1), at, to: at + 1 }))
const rustc = (rows) => each(rows, /^error(?:\[(E\d+)\])?: (.+)$/, ([, code = '', words], at) => (/^(?:could not compile|aborting due|process didn't exit)/.test(words) ? null : { title: words, says: code, at, to: till(rows, at, /^(?:error|warning)/), ...placeIn(rows, at + 1, at + 4, (text) => /-->/.test(text)) }))
function eslint(rows) {
  let path = null
  return rows.flatMap(({ text }, at) => {
    if (/^(?:\/|[A-Za-z]:\\)\S.*\.\w+$/.test(text)) path = placesOf(`${text}:1`)[0]?.path ?? null
    const [, line, says, rule = ''] = /^\s+(\d+):\d+\s+error\s+(.+?)(?:\s{2,}(\S+))?$/.exec(text) ?? []
    return line && path ? [{ title: says, says: rule, path, line: Number(line), at, to: at + 1 }] : []
  })
}
// "file:line: error: words", as gcc, clang, mypy, go build, ruff and many others write it
const compilers = (rows) => each(rows, /^\s*((?:\.{0,2}\/|[A-Za-z]:[\\/])?[\w@.+\\/-]+\.\w{1,8}):(\d+)(?::\d+)?: (?:(?:fatal )?error: ?|error\[[^\]]+\]: |[A-Z]{1,4}\d{2,4} )?(.+)$/, ([all, name, , words], at) => {
  const strict = /: (?:fatal )?error|: [A-Z]{1,4}\d{2,4} /.test(all) || /\.go$/.test(name)
  const [place] = placesOf(`${name}:1`)
  return strict && place ? { title: words, says: '', ...placeIn([{ text: all.trim() }], 0, 1), at, to: at + 1 } : null
})

function npm(rows) {
  const lines = each(rows, /^npm (?:ERR!|error) (.+)$/, ([, words], at) => ({ words, at }))
  if (!lines.length) return []
  const code = lines.map(({ words }) => /^code (\S+)/.exec(words)?.[1]).find(Boolean)
  const says = lines.find(({ words }) => !/^(?:code|errno|syscall|path|command|A complete log|Lifecycle script|workspace|location|dest|cause)\b/.test(words) && words.length > 8)
  if (code === 'ELIFECYCLE' || !says) return []
  return [{ title: says.words, says: code ?? '', at: lines[0].at, to: Math.min(lines.at(-1).at + 1, lines[0].at + ROOM) }]
}
const missing = (rows) => each(rows, /(?:^|: |: line \d+: )([\w./@+-]+): (?:command )?not found$|'([^']+)' is not recognized as|exec: "([^"]+)": executable file not found|env: [‘'“]?([^’'”:]+)[’'”]?: No such file/, ([, ...names], at) => ({ title: names.find(Boolean), says: '', at, to: at + 1 })).slice(0, 3)
const saying = (pattern) => (rows) => each(rows, pattern, (_, at) => ({ title: rows[at].text.trim(), says: '', at, to: at + 1 })).slice(0, 3)

// "FAIL the name", "✗ the name", "not ok 3 - the name": how checks of one's own say it as a rule
const shouted = (rows) => onceEach(each(rows, /^\s*(?:\[?(?:FAIL|FAILED)\]?:?|✗|✘|not ok(?: \d+)?(?: -)?)\s+(\S.*)$/, ([, words], at) => ({ title: words, says: '', at, to: at + 1, ...placeIn([{ text: words }], 0, 1) })))

const tests = (n, [one]) => (n === 1 ? `A test failed: ${one.title}` : `${plural(n, 'test')} failed`)
const errors = (tool) => (n) => `${tool} found ${plural(n, 'error')}`
const KNOWN = [
  // What ends a step from outside is said by GitHub, at its end.
  ['time', saying(/has timed out after \d+ minutes|exceeded the maximum execution time/), () => 'It took longer than it may', null],
  ['machine', saying(/lost communication with the server|runner has received a shutdown signal|hosted runner encountered an error/i), () => 'The machine it ran on went away', 'may'],
  ['tests', playwright, tests, null],
  ['tests', vitest, tests, null],
  ['tests', jest, tests, null],
  ['tests', goTests, tests, null],
  ['tests', pytest, tests, null],
  ['tests', unittest, tests, null],
  ['tests', cargoTests, tests, null],
  ['code', tsc, errors('TypeScript'), 'no'],
  ['code', rustc, errors('Rust'), 'no'],
  ['code', eslint, (n) => `The linter found ${plural(n, 'problem')}`, 'no'],
  ['code', compilers, (n, [one]) => (n === 1 ? clip(one.title, 120) : `${plural(n, 'error')} in the code`), 'no'],
  ['crash', panics, (n, [one]) => clip(one.title, 120), null],
  ['memory', saying(/heap out of memory|out of memory|OOMKilled|cannot allocate memory|exit code 137/i), () => 'It ran out of memory', null],
  ['disk', saying(/no space left on device|ENOSPC|not enough space on the disk/i), () => 'The disk was full', 'may'],
  ['missing', missing, (n, [one]) => `The program ${one.title} is not on the machine`, 'no'],
  ['secret', saying(/Input required and not supplied|Resource not accessible by integration|Permission (?:to \S+ )?denied to|Bad credentials|HTTP 40[13]\b/), () => 'It lacks a permission or a secret', 'no'],
  ['packages', npm, (n, [one]) => `npm: ${clip(one.title, 120)}`, null],
  ['other', shouted, (n, [one]) => (n === 1 ? clip(one.title, 140) : `${plural(n, 'thing')} failed`), null],
]

// whyOf reads a part of the log ({from, to}): {kind, title, again, n, finds, from, to}. from and to are the lines that
// say it best, at and to those of each find, all as places in the whole log.
export function whyOf(lines, { from, to }) {
  // Not what the step was given: a file or a setting named there is no fault.
  const script = lines.slice(from, to).findIndex(({ kind }) => kind === 'end')
  const start = lines[from]?.kind === 'group' && script > 0 ? from + script + 1 : from
  const rows = lines.slice(start, to).map((line) => (line.text.length > WIDE ? { kind: line.kind, text: line.text.slice(0, WIDE) } : line))
  const move = ({ path = null, line = null, title, says = '', at, to: end }) => ({ title: clip(title, TITLE), says: clip(says, 2 * TITLE), ...(path?.length > TITLE ? { path: null, line: null } : { path, line }), at: at + start, to: end + start })
  for (const [kind, reader, title, again] of KNOWN) {
    const finds = reader(rows)
    if (!finds.length) continue
    const net = again === null && finds.some(({ title: what, says }) => NETWORK.test(`${what} ${says}`))
    return { kind, title: clip(title(finds.length, finds), TITLE), again: net ? 'may' : again, n: finds.length, finds: finds.slice(0, MOST).map(move), from: finds[0].at + start, to: finds[0].to + start }
  }
  return marked(rows, move) ?? lastWords(rows, start)
}

// marked are the lines GitHub shows as errors, but for the one that only says that it ended.
function marked(rows, move) {
  const finds = rows.flatMap(({ kind, text }, at) => (kind === 'error' && !EXIT.test(text) && !blank(text) ? [{ title: text.trim(), says: '', at, to: at + 1, ...placeIn([{ text }], 0, 1) }] : []))
  if (!finds.length) return null
  const net = finds.some(({ title }) => NETWORK.test(title))
  const from = Math.max(0, finds[0].at - 6)
  const all = finds.map(move)
  return { kind: net ? 'network' : 'other', title: net ? 'Something on the network did not answer' : clip(finds[0].title, 140), again: net ? 'may' : null, n: finds.length, finds: all.slice(0, MOST), from: all[0].at - (finds[0].at - from), to: Math.min(all.at(-1).to, all[0].at + ROOM) }
}

// lastWords takes the end of the step, where most programs say what was wrong. ended is there where they say nothing.
function lastWords(rows, start) {
  const says = ({ kind, text }) => !(kind === 'error' && EXIT.test(text)) && !SCRIPT.test(text) && !blank(text)
  let end = rows.findLastIndex(says) + 1
  if (!end) end = rows.length
  const at = rows.findLastIndex((row, i) => i < end && says(row) && /\b(?:error|fail(?:ed|ure)?|fatal|exception|cannot|denied|unable)\b/i.test(row.text))
  const from = Math.max(0, Math.min(at < 0 ? end : at - 3, end - 10))
  const code = rows.map(({ kind, text }) => kind === 'error' && EXIT.exec(text)?.[1]).find(Boolean)
  const said = at < 0 ? null : rows[at].text.trim()
  const net = said && NETWORK.test(said)
  const ended = said ? null : code ? `ended with exit code ${code}` : 'failed without saying why'
  return {
    kind: net ? 'network' : 'other',
    title: net ? 'Something on the network did not answer' : said ? clip(said, 140) : `It ${ended}`,
    ...(ended ? { ended } : {}),
    again: net ? 'may' : null,
    n: said ? 1 : 0,
    finds: said ? [{ title: said, says: '', path: null, line: null, ...placeIn([{ text: said }], 0, 1), at: at + start, to: at + start + 1 }] : [],
    from: from + start,
    to: Math.min(Math.max(end, at + 1), from + ROOM + 4) + start,
  }
}

// reasonOf is why a job failed, from its log (read.js): what whyOf says of the step it broke at, with that step, its part
// of the log and the command it ran. none: the log has nothing of that step. Where the step does not say why it failed,
// the title names what did: "npm run check ended with exit code 1".
export function reasonOf(job, { lines, parts }) {
  const step = brokeAt(job)
  const part = parts.find((one) => one.step === step || one.step.number === step?.number)
  if (part?.from === null || !part) return { none: true, step }
  const [why, command] = [whyOf(lines, part), commandOf(lines, part)]
  const what = command && !command.includes('\n') ? clip(command, 100) : step?.name // which one of several it was is not known
  return { ...why, ...(why.ended && what ? { title: `${what} ${why.ended}` } : {}), step, part, command }
}

// inShort is why a job failed, in one line. why may be null: its log is not read, or gone.
export function inShort(job, why) {
  if (why && !why.none) return why.title
  const broke = brokeAt(job)
  return `${job.name} ${job.state.word}${broke ? ` in ${broke.name}` : ''}`
}

// titleIn is why a job failed, without what only tells it from the others of its kind: "… (firefox)" in browser (firefox).
const titleIn = ({ title }, { leaf }) => (leaf && title.endsWith(` (${leaf})`) ? title.slice(0, -leaf.length - 3) : title)

// together puts the failed jobs that failed of the same into one: [{jobs, title, why, …}]. Each of all is {job, why, …},
// why as reasonOf answers it, or null while that is not known. Jobs of a matrix that ended in the same way failed of the
// same, though each ran a command of its own.
export function together(all) {
  const groups = []
  for (const { job, why, ...more } of all) {
    const title = why && !why.none ? titleIn(why, job) : null
    const said = why?.ended ?? title
    const same = title && groups.find((one) => (one.why?.ended ?? one.title) === said && (one.why.step?.name === why.step?.name || (one.jobs[0].group === job.group && one.why.step?.number === why.step?.number)))
    if (same) {
      same.jobs.push(job)
      if (same.title !== title) same.title = `${stepIn(same.jobs, same.why)} ${said}`
    } else groups.push({ jobs: [job], title, why, ...more })
  }
  return groups
}

// stepIn is the name of the step that jobs failed at. Where each of them has its own, as with a matrix, it is as much as
// they have in common: "Run npm test -- …".
export function stepIn(jobs, why) {
  if (!why?.step) return ''
  const names = jobs.map((job) => brokeAt(job)?.name ?? why.step.name)
  const [first, ...others] = names.map((name) => name.split(' '))
  const same = first.findIndex((word, i) => others.some((its) => its[i] !== word))
  if (same < 0 && others.every(({ length }) => length === first.length)) return names[0]
  const shared = first.slice(0, same < 0 ? first.length : same)
  return shared.length > 1 ? `${shared.join(' ')} …` : why.step.name
}

export const AGAIN = { no: 'The same code would fail the same way.', may: 'Trying again may help.' }
