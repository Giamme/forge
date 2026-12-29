// flows.js: what the file of a workflow says: when it runs, what it asks for when it is started by hand, its jobs, and
// what each of them waits for.
import { EVENTS } from './shapes.js'
import { DAY, fewOf, listed, MINUTE, plural, upper } from './words.js'
import { parseYaml } from './yaml.js'

const many = (value) => (value === null || value === undefined ? [] : [value].flat())

// clocksOf are the lines of a schedule: [{cron, zone}], cron null where one is not written yet. Without a zone it is UTC.
const clocksOf = (how) => many(how ?? {}).map((one) => ({ cron: one?.cron ?? null, zone: one?.timezone ?? 'UTC' }))

// fileOf reads the file: {name, on: [{event, title, cron, zone}], inputs, jobs, problem, faults}. inputs is null where it
// cannot be started by hand; problem says what about the file could not be read, and faults are the mistakes in it.
export function fileOf(text) {
  let raw
  try {
    raw = parseYaml(text)
    if (!raw || typeof raw !== 'object') throw new Error('it holds no workflow')
  } catch (error) {
    const [, line = null, says] = /^(?:line (\d+): )?(.*)$/s.exec(error.message)
    return { name: null, on: [], inputs: null, jobs: [], problem: error.message, faults: [{ line: line && Number(line), says }] }
  }
  const on = typeof raw.on === 'object' && raw.on && !Array.isArray(raw.on) ? raw.on : Object.fromEntries(many(raw.on).map((event) => [event, null]))
  return {
    name: raw.name ?? null,
    on: Object.entries(on).flatMap(([event, how]) => (event === 'schedule' ? clocksOf(how).map((clock) => ({ event, ...clock, title: cronWords(clock.cron, clock.zone) })) : [{ event, title: eventWords(event, how) }])),
    inputs: 'workflow_dispatch' in on ? Object.entries(on.workflow_dispatch?.inputs ?? {}).map(inputOf) : null,
    jobs: jobsOf(raw.jobs ?? {}),
    problem: null,
    faults: faultsOf(raw, on, text),
  }
}

function eventWords(event, how) {
  const list = (key) => many(how?.[key]).map(String)
  const [branches, tags, paths, types] = ['branches', 'tags', 'paths', 'types'].map(list)
  const without = [...list('branches-ignore'), ...list('tags-ignore'), ...list('paths-ignore')]
  if (event === 'workflow_run') return `When ${fewOf(list('workflows')) || 'another workflow'} ${types.includes('completed') ? 'has ended' : 'runs'}${branches.length ? ` on ${fewOf(branches)}` : ''}`
  const to = event === 'push' ? 'to' : 'into'
  const where = [branches.length && (branches.includes('**') ? `${to} any branch` : `${to} ${fewOf(branches)}`), tags.length && `of the ${tags.length > 1 ? 'tags' : 'tag'} ${fewOf(tags)}`].filter(Boolean).join(', or ')
  return [upper(EVENTS[event] ?? `the event ${event}`), where && ` ${where}`, types.length && ` (${fewOf(types).replaceAll('_', ' ')})`, paths.length && `, when it changes ${fewOf(paths)}`, without.length && `, but not for ${fewOf(without)}`].filter(Boolean).join('')
}

const inputOf = ([id, raw]) => {
  const type = raw?.type ?? 'string'
  return { id, title: raw?.description || id, type, options: many(raw?.options).map(String), value: raw?.default ?? (type === 'boolean' ? false : ''), needed: !!raw?.required }
}

// ---- jobs

// sizeOf is how many jobs a matrix makes, or null where that is only known once it runs.
function sizeOf(matrix) {
  if (!matrix || typeof matrix !== 'object') return matrix ? null : 1
  const { include = [], exclude = [], ...axes } = matrix
  const lists = Object.values(axes)
  if (![...lists, include, exclude].every(Array.isArray)) return null
  const names = Object.keys(axes)
  // One that is included stands alone when it changes what the others already say.
  const alone = include.filter((one) => !names.length || names.some((name) => name in one && !axes[name].includes(one[name]))).length
  return Math.max(1, (lists.length ? lists.reduce((all, list) => all * list.length, 1) : 0) - exclude.length + alone)
}

// gateOf is the environment a job puts something into, which may hold it back; null where that is only known as it runs.
function gateOf(raw) {
  const name = typeof raw === 'object' ? raw?.name : raw
  return typeof name === 'string' && !name.includes('${{') ? name : null
}

function jobsOf(raw) {
  const jobs = Object.entries(raw).filter(([, job]) => job && typeof job === 'object').map(([id, job]) => ({
    id,
    name: typeof job.name === 'string' ? job.name : id,
    needs: many(job.needs).map(String),
    machine: many(job['runs-on']?.labels ?? job['runs-on']?.group ?? job['runs-on']).join(', '),
    uses: job.uses ?? null,
    size: sizeOf(job.strategy?.matrix),
    gate: gateOf(job.environment),
    most: typeof job['timeout-minutes'] === 'number' ? job['timeout-minutes'] : null,
    steps: many(job.steps).map((step) => ({ name: step?.name ?? (step?.uses ? `Run ${step.uses}` : `Run ${String(step?.run ?? '').trim().split('\n')[0]}`), run: step?.run ?? null, uses: step?.uses ?? null })),
  }))
  // How many jobs one after the other come before it.
  const known = new Map(jobs.map((job) => [job.id, job]))
  const depth = (job, seen = []) => (seen.includes(job.id) ? 0 : Math.max(0, ...job.needs.filter((id) => known.has(id)).map((id) => depth(known.get(id), [...seen, job.id]) + 1)))
  return jobs.map((job) => ({ ...job, depth: depth(job) }))
}

// ---- what is wrong in it

// faultsOf are mistakes for which GitHub does not begin a workflow, as far as its file shows them: [{line, says}], line
// counted from 1, or null where the file does not say which.
function faultsOf(raw, on, text) {
  const rows = text.split('\n')
  const faults = []
  const fault = (says, line = null) => faults.push({ line, says })
  if (!Object.keys(on).length) fault('it does not say when it runs: on is missing')
  for (const { cron } of 'schedule' in on ? clocksOf(on.schedule) : []) {
    if (cron === null) fault('schedule does not say when: cron is missing')
    else if (!cronOf(cron)) fault(`the clock cannot be set to “${cron}”`, rows.findIndex((row) => row.includes(String(cron))) + 1 || null)
  }
  const jobs = raw.jobs && typeof raw.jobs === 'object' && !Array.isArray(raw.jobs) ? raw.jobs : {}
  if (!Object.keys(jobs).length) fault('it has no jobs')
  for (const [id, job] of Object.entries(jobs)) {
    const [from, to] = linesOfJob(text, id) ?? []
    const lineOf = (pattern) => (from ? from + rows.slice(from, to).findIndex((row) => pattern.test(row)) + 1 : null)
    if (!/^[A-Za-z_][\w-]*$/.test(id)) fault(`“${id}” cannot be the name of a job: it takes letters, digits, - and _`, from)
    if (!job || typeof job !== 'object') {
      fault(`the job ${id} is empty`, from)
      continue
    }
    const needs = many(job.needs).map(String)
    for (const need of needs.filter((name) => !Object.hasOwn(jobs, name))) fault(`${id} waits for the job ${need}, and there is none of that name`, lineOf(/^\s*needs\s*:/))
    if (waitsForItself(id, jobs)) fault(`${id} waits for itself in the end`, lineOf(/^\s*needs\s*:/))
    if (job.uses) continue
    if (!('runs-on' in job)) fault(`the job ${id} does not say on which machine it runs: runs-on is missing`, from)
    const steps = many(job.steps)
    if (!steps.length) fault(`the job ${id} has no steps`, from)
    const lines = stepLines(rows, from, to)
    steps.forEach((step, i) => {
      const [runs, uses] = [step?.run, step?.uses].map((one) => one !== undefined && one !== null)
      if (runs === uses) fault(`a step of ${id} has ${runs ? 'both run and uses: it takes one of them' : 'neither run nor uses'}`, lines[i] ?? from)
    })
  }
  return faults
}

function waitsForItself(id, jobs) {
  const seen = new Set()
  const next = [...many(jobs[id].needs)]
  while (next.length) {
    const one = String(next.pop())
    if (one === id) return true
    if (seen.has(one)) continue
    seen.add(one)
    next.push(...many(jobs[one]?.needs))
  }
  return false
}

// stepLines are the lines on which the steps of a job begin, which is on the lines from to to of the file.
function stepLines(rows, from, to) {
  const top = rows.findIndex((row, i) => i >= from && i < to && /^\s*steps\s*:\s*(?:#.*)?$/.test(row))
  if (!from || top < 0) return []
  const items = rows.flatMap((row, i) => (i > top && i < to && /^\s*-(?:\s|$)/.test(row) ? [{ line: i + 1, indent: row.search(/\S/) }] : []))
  return items.filter(({ indent }) => indent === items[0].indent).map(({ line }) => line)
}

// ---- which job is which

const plain = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// jobIn is the job of the file that a job of a run came from: "unit (macos)" is unit, and "Tests on macos" is the one
// named "Tests on ${{ matrix.os }}".
export function jobIn(jobs, name) {
  const fits = ({ id, name: own }) => new RegExp(`^${own.split(/\$\{\{.*?\}\}/).map(plain).join('.+')}(?: \\(.+\\)| / .+)?$`).test(name) || name === id
  return jobs.find(({ name: own }) => own === name) ?? jobs.find(fits) ?? null
}

// linesOfJob are the first and the last line of a job in the file, counted from 1, or null.
export function linesOfJob(text, id) {
  const lines = text.split('\n')
  const top = lines.findIndex((line) => /^jobs\s*:/.test(line))
  const indent = (line) => line.search(/\S/)
  const first = lines.find((line, i) => i > top && top >= 0 && /^\s*[^\s#]/.test(line))
  const from = lines.findIndex((line, i) => i > top && indent(line) > 0 && indent(line) === indent(first ?? '') && new RegExp(`^\\s+["']?${plain(id)}["']?\\s*:`).test(line))
  if (from < 0) return null
  let to = from + 1
  while (to < lines.length && (indent(lines[to]) < 0 || indent(lines[to]) > indent(lines[from]))) to++
  while (indent(lines[to - 1]) < 0) to--
  return [from + 1, to]
}

// ---- the clock

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const two = (n) => String(n).padStart(2, '0')

// setOf is what one part of a cron line stands for, or null for every one.
function setOf(part, [low, high], names = []) {
  if (part === '*') return null
  const number = (text) => {
    const at = names.findIndex((name) => name.slice(0, 3).toLowerCase() === text.toLowerCase())
    return at < 0 ? Number(text) : at + low
  }
  const all = part.split(',').flatMap((one) => {
    const [range, step = '1'] = one.split('/')
    const [from, to = one.includes('/') ? high : undefined] = range === '*' ? [low, high] : range.split('-').map(number)
    const last = to ?? from
    if (![from, last, Number(step)].every(Number.isInteger) || Number(step) < 1 || from < low || last > high) throw new Error('no cron line')
    return Array.from({ length: Math.floor((last - from) / Number(step)) + 1 }, (_, i) => from + i * Number(step))
  })
  return new Set(all.sort((a, b) => a - b))
}

function cronOf(line) {
  const parts = String(line ?? '').trim().split(/\s+/)
  if (parts.length !== 5) return null
  try {
    const [minutes, hours, days, months] = [[0, 59], [0, 23], [1, 31], [1, 12]].map((range, i) => setOf(parts[i], range, i === 3 ? MONTHS : []))
    const week = setOf(parts[4], [0, 7], DAYS)
    return { parts, minutes, hours, days, months, week: week && new Set([...week].map((day) => day % 7)) }
  } catch {
    return null
  }
}

export function cronWords(line, zone = 'UTC') {
  if (line === null) return 'By the clock, but it does not say when'
  const cron = cronOf(line)
  if (!cron) return `By the clock: ${line}`
  const { parts, minutes, hours, days, months, week } = cron
  const every = (part) => Number(/^\*\/(\d+)$/.exec(part)?.[1]) || null
  const clocks = minutes && hours ? [...hours].flatMap((hour) => [...minutes].map((minute) => `${two(hour)}:${two(minute)}`)) : []
  let time
  if (!hours && !minutes) time = 'every minute'
  else if (!hours && every(parts[0])) time = `every ${plural(every(parts[0]), 'minute')}`
  else if (!hours && minutes.size === 1) time = `every hour, ${[...minutes][0]} min past`
  else if (every(parts[1]) && minutes?.size === 1) time = `every ${every(parts[1])} hours`
  else if (clocks.length && clocks.length <= 4) time = `at ${listed(clocks)} ${zone}`
  else return `By the clock: ${line}`
  const dayList = week && [...week].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
  const row = dayList?.length > 2 && dayList.every((day, i) => !i || (day + 6) % 7 === ((dayList[i - 1] + 6) % 7) + 1)
  const inMonths = months && listed([...months].map((month) => MONTHS[month - 1]))
  const which = [days && `on day ${listed([...days].map(String))} of ${inMonths ?? 'the month'}`, week && (row ? `${DAYS[dayList[0]]} to ${DAYS[dayList.at(-1)]}` : `every ${listed(dayList.map((day) => DAYS[day]))}`)].filter(Boolean).join(', or ')
  const day = [which, months && !days && `in ${inMonths}`].filter(Boolean).join(' ')
  if (!day) return upper(time.startsWith('at ') ? `every day ${time}` : time)
  return upper(`${day}${time.startsWith('at ') && !(days && week) ? '' : ','} ${time}`)
}

// wallOf answers what the clocks of a zone show at a moment, as the time at which those of UTC show the same. It is null
// for a zone that this computer does not know.
function wallOf(zone) {
  if (zone === 'UTC') return (at) => at
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    return (at) => {
      const { year, month, day, hour, minute } = Object.fromEntries(parts.formatToParts(at).map(({ type, value }) => [type, Number(value)]))
      return Date.UTC(year, month - 1, day, hour, minute)
    }
  } catch {
    return null
  }
}

// momentOf is when the clocks of a zone show a time (as wallOf says it). Of an hour that comes twice in autumn it is the
// first; a time that they skip in spring is where they go forward, which is when GitHub begins then.
function momentOf(shown, wall) {
  const [before, after] = [-DAY, DAY].map((ms) => shown - (wall(shown + ms) - (shown + ms)))
  const right = [before, after].find((at) => wall(at) === shown)
  if (right !== undefined) return right
  let [low, high] = [after, before]
  while (high - low > MINUTE) {
    const middle = Math.floor((low + high) / 2 / MINUTE) * MINUTE
    if (wall(middle) < shown) low = middle
    else high = middle
  }
  return high
}

// cronNext is when it runs next, in ms: null for a day that never comes, such as the 31st of February, and undefined
// where the line or the zone cannot be read. GitHub's own clock starts it some minutes later.
export function cronNext(line, now = Date.now(), zone = 'UTC') {
  const [cron, wall] = [cronOf(line), wallOf(zone)]
  if (!cron || !wall) return undefined
  const { minutes, hours, days, months, week } = cron
  const at = new Date(wall(now)) // on the clocks there
  at.setUTCSeconds(0, 0)
  at.setUTCMinutes(at.getUTCMinutes() + 1)
  for (let i = 0; i < 366 * 5; i++) {
    const [byDay, byWeek] = [!days || days.has(at.getUTCDate()), !week || week.has(at.getUTCDay())]
    // With both a day of the month and one of the week, either will do.
    if ((!months || months.has(at.getUTCMonth() + 1)) && (days && week ? byDay || byWeek : byDay && byWeek)) {
      const day = at.getUTCDate()
      while (at.getUTCDate() === day) {
        if ((!hours || hours.has(at.getUTCHours())) && (!minutes || minutes.has(at.getUTCMinutes()))) {
          const moment = momentOf(at.getTime(), wall)
          if (moment > now) return moment
        }
        at.setUTCMinutes(at.getUTCMinutes() + 1)
      }
    } else at.setUTCHours(24, 0, 0, 0)
  }
  return null
}
