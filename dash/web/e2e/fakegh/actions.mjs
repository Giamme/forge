// actions.mjs: GitHub Actions of the invented repository: how far the jobs of a run are at this moment, what gh and
// its api say of them, and what re-running, cancelling, starting and approving does.
import { Failed } from './failed.mjs'
import { CACHES, jobsBy, LEAVES } from './jobs.mjs'

const iso = (ms) => (ms === null || ms === undefined ? null : new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z'))
const gone = () => new Failed('gh: Not Found (HTTP 404)', 1, '{"message":"Not Found","status":"404"}')
const DAY = 24 * 3600_000

// ---- how far a run is

// tries are the attempts of a run, the first one first.
const tries = (run) => [...(run.before ?? []), run]

// jobsOf are the jobs of one attempt as they stand now: the last one, unless n (from 1) says another.
export function jobsOf(w, run, n = tries(run).length) {
  const all = tries(run)
  const one = all[n - 1]
  const [start, now] = [Date.parse(one.at), w.now(false)]
  const stop = one.cancelled ? Date.parse(one.cancelled) : Infinity
  const was = one.only ? jobsOf(w, run, n - 1) : [] // only these ran again: the others keep what they had
  const done = new Map()
  const jobs = one.jobs ? jobsBy(one.jobs) : []
  return jobs.map(([name, wait, steps, { machine = 'ubuntu-latest', after = [], gate = null }], i) => {
    const base = { id: run.id * 10 + i + (n - 1) * 1_000_000, name, machine, run, attempt: n, made: start, into: gate }
    const kept = one.only && !one.only.includes(name) && was.find((job) => job.name === name)
    const job = kept ? { ...kept, ...base } : { ...base, ...walk({ start, now, stop, wait, steps, name, gate: gate && run.gates?.[gate], before: after.map((own) => done.get(own)) }) }
    done.set(name, job)
    return job
  })
}

// walk is a job by the clock: {status, conclusion, from, to, steps}.
function walk({ start, now, stop, wait, steps, gate, before }) {
  const idle = (status, conclusion = null, to = null) => ({ status, conclusion, from: null, to, steps: [] })
  if (before.some(({ status }) => status !== 'completed')) return stop < now ? idle('completed', 'cancelled', stop) : idle('queued')
  if (before.some(({ conclusion }) => conclusion !== 'success')) return idle('completed', 'skipped', Math.max(...before.map(({ to }) => to)))
  const ready = Math.max(start, ...before.map(({ to }) => to))
  if (gate?.no) return idle('completed', 'failure', Date.parse(gate.no))
  if (gate && !gate.let) return stop < now ? idle('completed', 'cancelled', stop) : idle('waiting')
  let at = Math.max(ready, gate ? Date.parse(gate.let) : 0) + wait * 1000
  if (at >= stop) return idle('completed', 'cancelled', stop)
  if (at > now) return idle('queued')
  const from = at
  let failed = false
  let cut = false
  const shown = steps.map(([name, seconds, log, { out = 'success', always = false, notes } = {}], i) => {
    const base = { name, number: i + 1, log, notes }
    if ((failed && !always) || (at >= stop && !always)) return { ...base, status: 'completed', conclusion: 'skipped', at, to: at }
    const begins = at
    const ends = begins + seconds * 1000
    if (begins >= now) return { ...base, status: 'pending', conclusion: null, at: null, to: null }
    if (ends > stop && !always) {
      cut = true
      at = stop
      return { ...base, status: 'completed', conclusion: 'cancelled', at: begins, to: stop }
    }
    at = ends
    if (ends > now) return { ...base, status: 'in_progress', conclusion: null, at: begins, to: null }
    if (out === 'failure') failed = true
    return { ...base, status: 'completed', conclusion: out, at: begins, to: ends }
  })
  const ended = shown.every(({ status }) => status === 'completed')
  return { status: ended ? 'completed' : 'in_progress', conclusion: !ended ? null : cut ? 'cancelled' : failed ? 'failure' : 'success', from, to: ended ? at : null, steps: shown }
}

const WORST = ['failure', 'cancelled']
export function stateOf(w, run, n = tries(run).length) {
  const jobs = jobsOf(w, run, n)
  // One that never began a job: it waits to be let in, or GitHub could not read its file (startup_failure).
  if (run.held || run.ended) return { jobs, status: 'completed', conclusion: run.ended ?? 'action_required', to: Date.parse(run.at) }
  const is = (status) => jobs.some((job) => job.status === status)
  const status = ['in_progress', 'waiting', 'queued'].find(is) ?? 'completed'
  if (status !== 'completed') return { jobs, status, conclusion: null, to: null }
  return { jobs, status, conclusion: WORST.find((one) => jobs.some(({ conclusion }) => conclusion === one)) ?? 'success', to: Math.max(...jobs.map(({ to }) => to)) }
}

// ---- as GitHub's api says it

const personRest = (login) => ({ login, id: 100 + login.length, type: login.endsWith('-bot') ? 'Bot' : 'User', avatar_url: `https://avatars.githubusercontent.com/${login}` })
// fileOf is a workflow's file as it is on a branch: flows has it as NAME, or as NAME@BRANCH where it is another one there.
const fileOf = ({ data: { flows = {} } }, path, ref) => {
  const name = path.split('/').at(-1).replace(/\.\w+$/, '')
  return flows[`${name}@${ref}`] ?? flows[name]
}
const flowOf = (w, run) => w.data.workflows.find(({ name }) => name === run.flow) ?? { id: 199, path: '.github/workflows/gone.yml' } // its file is deleted, its runs stay
const FIRST = { Tests: 280, Browser: 96, Prices: 402, Release: 21 }

function numberOf(w, run) {
  const same = w.data.runs.filter(({ flow }) => flow === run.flow).sort((a, b) => (madeAt(a) < madeAt(b) ? -1 : 1))
  return (FIRST[run.flow] ?? 1) + same.indexOf(run)
}
const madeAt = (run) => tries(run)[0].at
export const suiteOf = (run) => `CS_${run.id}`

function runRest(w, run, n = tries(run).length) {
  const one = tries(run)[n - 1]
  const { status, conclusion, to } = stateOf(w, run, n)
  const pull = w.data.pulls.find(({ head, state }) => head === run.branch && !state)
  const flow = flowOf(w, run)
  // One by the clock, or started by hand, has a title of its own, and is about the newest commit of its branch.
  const own = [...w.data.trunk, ...w.data.pulls.flatMap(({ commits = [] }) => commits)].find(({ sha }) => sha === run.sha) ?? run
  const repo = { id: 1, name: w.data.repo.name, full_name: w.slug, private: true, owner: personRest(w.data.repo.owner), html_url: w.url }
  return {
    id: run.id,
    name: run.flow,
    head_branch: run.branch,
    head_sha: run.sha,
    path: flow.path,
    display_title: run.title,
    run_number: numberOf(w, run),
    event: run.event,
    status,
    conclusion,
    workflow_id: flow.id,
    html_url: w.runUrl(run),
    check_suite_node_id: suiteOf(run),
    pull_requests: pull && run.event === 'pull_request' && !run.fork ? [{ id: pull.number, number: pull.number, head: { ref: pull.head, sha: run.sha }, base: { ref: w.data.repo.base } }] : [],
    created_at: madeAt(run),
    updated_at: iso(to ?? w.now(false)),
    actor: personRest(run.by),
    run_attempt: n,
    run_started_at: one.at,
    triggering_actor: personRest(one.who ?? run.by),
    head_commit: { id: run.sha, message: `${own.title}\n\nWhat it says below its title.`, timestamp: own.at, author: { name: own.by } },
    repository: repo,
    head_repository: run.fork ? { ...repo, full_name: run.fork } : repo,
  }
}

const jobRest = (w) => (job) => ({
  id: job.id,
  run_id: job.run.id,
  run_attempt: job.attempt,
  workflow_name: job.run.flow,
  head_branch: job.run.branch,
  head_sha: job.run.sha,
  html_url: `${w.runUrl(job.run)}/job/${job.id}`,
  status: job.status,
  conclusion: job.conclusion,
  created_at: iso(job.made),
  started_at: iso(job.from ?? job.to ?? job.made),
  completed_at: iso(job.to),
  name: job.name,
  steps: job.steps.map(({ name, status, conclusion, number, at, to }) => ({ name, status, conclusion, number, started_at: iso(at), completed_at: iso(to) })),
  labels: [job.machine],
  runner_name: job.from ? `GitHub Actions ${job.id % 97}` : null,
})

const byId = (w, id) => {
  const run = w.data.runs.find((one) => String(one.id) === String(id))
  if (!run) throw gone()
  return run
}
function jobBy(w, id) {
  for (const run of w.data.runs) {
    const nth = Number(id) - run.id * 10 // as jobsOf numbers them
    if (nth < 0 || nth % 1_000_000 > 999) continue
    for (const [i] of tries(run).entries()) {
      const job = jobsOf(w, run, i + 1).find((one) => String(one.id) === String(id))
      if (job) return job
    }
  }
  throw new Failed('gh: Not Found (HTTP 404)', 1, '{"message":"Not Found","status":"404"}')
}

const BOM = '\ufeff'
// linesOf are the lines of a step with their times, as a job's log has them.
function linesOf(job, step) {
  const fill = (line) => line.replace('{job}', job.name).replace('{sha}', job.run.sha.slice(0, 7)).replace('{title}', job.run.title)
  const log = step.log.flatMap(written)
  return log.map((line, i) => [`${new Date(step.at + ((step.to - step.at) * i) / Math.max(1, log.length)).toISOString().replace('Z', '0000Z')}`, fill(line)])
}
// written is a line of a log, or the many that one stands for: {line, times, wide}, with {i} for which one it is.
const written = (one) => (typeof one === 'string' ? [one] : Array.from({ length: one.times ?? 1 }, (_, i) => one.line.repeat(one.wide ?? 1).replaceAll('{i}', i + 1)))
const ran = ({ at, to, conclusion }) => at !== null && to !== null && conclusion !== 'skipped'

// logOf is a job's log, or that of its failed steps, as `gh run view` writes it: the job, the step and the time first, and
// a terminal's codes in letters, as from gh 2.92 on.
export function logOf(w, id, { failed }) {
  const job = jobBy(w, id)
  if (job.status !== 'completed') throw new Failed(`job ${id} is still in progress; logs will be available when it is complete`)
  if (stateOf(w, job.run).status !== 'completed') throw new Failed(`run ${job.run.id} is still in progress; logs will be available when it is complete`)
  const steps = job.steps.filter((step) => ran(step) && (!failed || step.conclusion === 'failure'))
  const log = steps.flatMap((step) => linesOf(job, step).map(([at, line]) => `${job.name}\t${step.name}\t${at} ${line}`)).join('\n').concat('\n')
  return w.data.mode === 'old' ? log : log.replaceAll('\u001b', '^[')
}

export const notesOf = (job) => {
  const bad = job.steps.find(({ conclusion }) => conclusion === 'failure')
  const note = (path, line, level, title, message) => ({ path, start_line: line, end_line: line, annotation_level: level, title, message, raw_details: '' })
  return [
    ...job.steps.flatMap(({ notes = [], conclusion }) => (conclusion === 'failure' ? notes.map(({ path, line, title, message }) => note(path, line, 'failure', title, message)) : [])),
    ...(bad ? [note('.github', 179, 'failure', '', 'Process completed with exit code 1.')] : []),
    ...(job.name.includes('macos') ? [note('.github', 1, 'warning', '', 'The macos-latest label will move to macOS 27 on 12 January. Name a version to stay on this one.')] : []),
  ]
}

// partOf is a log, or the bytes of it that were asked for, as the store answers where GitHub keeps them. With --include
// gh writes the headers above it.
function partOf(text, { H = [], include = false }) {
  const [, from, to] = /^Range: bytes=(\d+)-(\d+)$/.exec([H].flat().find((head) => head.startsWith('Range:')) ?? '') ?? []
  if (!from) return include ? `HTTP/2.0 200 OK\nContent-Type: text/plain\r\n\r\n${text}` : text
  const bytes = new TextEncoder().encode(text)
  if (Number(from) >= bytes.length) throw new Failed('gh: HTTP 416', 1, include ? 'HTTP/2.0 416 The range specified is invalid for the current size of the resource.\n\r\n' : '')
  const own = bytes.slice(Number(from), Number(to) + 1)
  return `${include ? `HTTP/2.0 206 Partial Content\nContent-Length: ${own.length}\r\nContent-Range: bytes ${from}-${Number(from) + own.length - 1}/${bytes.length}\r\nContent-Type: text/plain\r\n\r\n` : ''}${new TextDecoder('utf-8', { ignoreBOM: true }).decode(own)}`
}

const pageOf = (items, page, size = 100) => items.slice((page - 1) * size, page * size)
const asked = (path, name) => {
  const found = new RegExp(`[?&]${name}=([^&]*)`).exec(path)?.[1]
  return found === undefined ? null : decodeURIComponent(found)
}

function listRest(w, runs, { page, path }) {
  const [branch, status, sha, actor, event, created] = ['branch', 'status', 'head_sha', 'actor', 'event', 'created'].map((name) => asked(path, name))
  const before = /^<(.+)$/.exec(created ?? '')?.[1]
  const fits = (run) => {
    if ((branch && run.branch !== branch) || (sha && run.sha !== sha) || (actor && run.by !== actor) || (event && run.event !== event) || (before && Date.parse(madeAt(run)) >= Date.parse(before))) return false
    if (!status) return true
    const own = stateOf(w, run)
    return own.status === status || own.conclusion === status
  }
  const all = runs.filter(fits).sort((a, b) => madeAt(b).localeCompare(madeAt(a)))
  return JSON.stringify({ total_count: all.length, workflow_runs: pageOf(all, page, Number(asked(path, 'per_page') ?? 30)).map((run) => runRest(w, run)) })
}

const cachesOf = (w) => (w.data.caches ??= CACHES.map(({ used, ...one }) => ({ ...one, at: iso(w.now(false) - parseFloat(used) * { m: 60_000, h: 3600_000, d: DAY }[used.at(-1)]) })))
const flowRest = (w) => ({ id, name, path, state }) => ({ id, name, path, state, html_url: `${w.url}/blob/${w.data.repo.base}/${path}`, updated_at: madeAt(w.data.runs.at(-1)) })

function begin(w, run, more) {
  const { at, jobs, cancelled, only, who, before = [] } = run
  run.before = [...before, { at, jobs, cancelled, only, who }]
  Object.assign(run, { at: w.now(), cancelled: undefined, only: undefined, who: w.data.me, jobs: run.next ?? jobs, ...more })
  w.change()
}

// approve lets the jobs of a run into the environments they wait for, or keeps them out.
function approve(w, run, { state, environment_ids: ids, comment = '' }) {
  const answered = Object.entries(run.gates ?? {}).filter((_one, i) => ids.includes(i + 1))
  for (const [, gate] of answered) Object.assign(gate, { [state === 'approved' ? 'let' : 'no']: w.now(), by: w.data.me, says: comment })
  w.change()
  return JSON.stringify(answered.map(([environment]) => ({ sha: run.sha, ref: run.branch, task: 'deploy', environment, creator: personRest(w.data.me) })))
}

function cancel(w, id) {
  const run = byId(w, id)
  if (stateOf(w, run).status === 'completed') throw new Failed('Cannot cancel a workflow run that is completed')
  run.cancelled = w.now()
  w.change()
  return run
}

export const ACTION_ROUTES = [
  ['GET', /^actions\/runs$/, (w, _at, more) => listRest(w, w.data.runs, more)],
  ['GET', /^actions\/workflows\/(\d+)\/runs$/, (w, [id], more) => listRest(w, w.data.runs.filter((run) => flowOf(w, run).id === Number(id)), more)],
  ['GET', /^actions\/runs\/(\d+)$/, (w, [id]) => JSON.stringify(runRest(w, byId(w, id)))],
  ['GET', /^actions\/runs\/(\d+)\/attempts\/(\d+)$/, (w, [id, n]) => {
    const run = byId(w, id)
    if (n > tries(run).length) throw gone()
    return JSON.stringify(runRest(w, run, Number(n)))
  }],
  ['GET', /^actions\/runs\/(\d+)(?:\/attempts\/(\d+))?\/jobs$/, (w, [id, n], { page }) => {
    const jobs = jobsOf(w, byId(w, id), n === 'undefined' ? undefined : Number(n))
    return JSON.stringify({ total_count: jobs.length, jobs: pageOf(jobs, page).map(jobRest(w)) })
  }],
  ['GET', /^actions\/jobs\/(\d+)$/, (w, [id]) => JSON.stringify(jobRest(w)(jobBy(w, id)))],
  ['GET', /^actions\/jobs\/(\d+)\/logs$/, (w, [id], { flags }) => {
    const job = jobBy(w, id)
    if (job.run.forgotten) throw new Failed('gh: Gone (HTTP 410)', 1, '{"message":"Gone","status":"410"}')
    if (job.status !== 'completed' || !job.from) throw new Failed('gh: HTTP 404', 1, `${BOM}<?xml version="1.0" encoding="utf-8"?><Error><Code>BlobNotFound</Code><Message>The specified blob does not exist.</Message></Error>`)
    return partOf(`${BOM}${job.steps.filter(ran).flatMap((step) => linesOf(job, step).map((parts) => parts.join(' '))).join('\r\n')}\r\n`, flags)
  }],
  ['GET', /^actions\/jobs\/(\d+)\/steps\/(\d+)\/logs$/, (w, [id, number]) => {
    const job = jobBy(w, id)
    const step = job.steps.find((one) => one.number === Number(number))
    if (!step || !ran(step)) throw gone()
    return `${BOM}${linesOf(job, step).map((parts) => parts.join(' ')).join('\r\n')}\r\n`
  }],
  ['GET', /^check-runs\/(\d+)\/annotations$/, (w, [id]) => JSON.stringify(notesOf(jobBy(w, id)))],
  ['GET', /^actions\/runs\/(\d+)\/artifacts$/, (w, [id], { page }) => {
    const run = byId(w, id)
    const ready = stateOf(w, run).status === 'completed' && run.jobs ? (run.leaves ?? LEAVES[run.jobs.of] ?? []) : []
    const old = w.now(false) - Date.parse(run.at) > 7 * DAY
    return JSON.stringify({ total_count: ready.length, artifacts: pageOf(ready.map((one, i) => [...one, i]), page).map(([name, size, i]) => ({ id: run.id * 1000 + i, name, size_in_bytes: size, expired: old, created_at: run.at, expires_at: iso(Date.parse(run.at) + 7 * DAY) })) })
  }],
  ['GET', /^actions\/runs\/(\d+)\/pending_deployments$/, (w, [id]) => {
    const run = byId(w, id)
    const waits = new Set(jobsOf(w, run).filter(({ status }) => status === 'waiting').map(({ into }) => into))
    const open = Object.entries(run.gates ?? {}).map(([name, gate], i) => ({ name, gate, id: i + 1 })).filter(({ name }) => waits.has(name))
    return JSON.stringify(open.map(({ name, gate, id: number }) => ({ environment: { id: number, name, html_url: `${w.url}/deployments/activity_log?environments_filter=${name}` }, wait_timer: 0, wait_timer_started_at: null, current_user_can_approve: gate.who.includes(w.data.me), reviewers: gate.who.map((login) => ({ type: 'User', reviewer: personRest(login) })) })))
  }],
  ['GET', /^actions\/runs\/(\d+)\/approvals$/, (w, [id]) => {
    const answered = Object.entries(byId(w, id).gates ?? {}).map(([name, gate], i) => ({ name, gate, id: i + 1 })).filter(({ gate }) => gate.let || gate.no)
    return JSON.stringify(answered.map(({ name, gate, id: number }) => ({ state: gate.no ? 'rejected' : 'approved', comment: gate.says ?? '', environments: [{ id: number, name, html_url: `${w.url}/deployments/activity_log?environments_filter=${name}` }], user: personRest(gate.by ?? gate.who[0]) })))
  }],
  ['POST', /^actions\/runs\/(\d+)\/pending_deployments$/, (w, [id], { read }) => approve(w, byId(w, id), read)],
  ['POST', /^actions\/runs\/(\d+)\/approve$/, (w, [id]) => {
    const run = byId(w, id)
    Object.assign(run, { held: false, at: w.now() })
    w.change()
    return '{}'
  }],
  ['POST', /^actions\/runs\/(\d+)\/force-cancel$/, (w, [id]) => cancel(w, id) && '{}'],
  ['DELETE', /^actions\/runs\/(\d+)$/, (w, [id]) => {
    const run = byId(w, id)
    w.data.runs = w.data.runs.filter((one) => one !== run)
    w.change()
  }],
  ['GET', /^actions\/workflows$/, (w, _at, { page }) => JSON.stringify({ total_count: w.data.workflows.length, workflows: pageOf(w.data.workflows, page).map(flowRest(w)) })],
  ['GET', /^actions\/cache\/usage$/, (w) => JSON.stringify({ full_name: w.slug, active_caches_size_in_bytes: cachesOf(w).reduce((all, { size }) => all + size, 0), active_caches_count: cachesOf(w).length })],
  ['DELETE', /^actions\/caches\/(\d+)$/, (w, [id]) => {
    const all = cachesOf(w)
    if (!all.some((one) => String(one.id) === id)) throw gone()
    w.data.caches = all.filter((one) => String(one.id) !== id)
    w.change()
  }],
  ['GET', /^environments$/, ({ data }) => JSON.stringify({ total_count: data.environments?.length ?? 0, environments: (data.environments ?? []).slice(0, 100).map((name, i) => ({ id: i + 1, name, protection_rules: [] })) })],
  ['GET', /^actions\/caches$/, (w, _at, { page }) => {
    const all = [...cachesOf(w)].sort((a, b) => b.size - a.size)
    return JSON.stringify({ total_count: all.length, actions_caches: pageOf(all, page).map(({ id, key, ref, size, at }) => ({ id, key, ref, version: 'v1', size_in_bytes: size, last_accessed_at: at, created_at: at })) })
  }],
  ['GET', /^contents\/(\.github\/workflows\/.+)$/, (w, [path], { ref }) => {
    const text = fileOf(w, path, ref)
    if (text === undefined) throw gone()
    return text
  }],
  // Between two commits by their numbers: of a pull request, or of main.
  ['GET', /^compare\/([0-9a-f]{40})\.\.\.([0-9a-f]{40})$/, (w, [base, head]) => {
    const pull = w.data.pulls.find(({ commits }) => commits.some(({ sha }) => sha === head))
    const all = pull ? pull.commits : [...w.data.trunk].reverse()
    const [from, to] = [base, head].map((wanted) => all.findIndex(({ sha }) => sha === wanted))
    if (to < 0) throw gone()
    const between = all.slice(from + 1, to + 1)
    const files = [...new Set(between.flatMap(({ diff }) => [...(diff ?? '').matchAll(/^diff --git a\/.+ b\/(.+)$/gm)].map((m) => m[1])))]
    return JSON.stringify({ status: 'ahead', ahead_by: between.length, behind_by: 0, commits: between.map(({ sha, title, text, by, at }) => ({ sha, author: { login: by }, commit: { message: [title, text].filter(Boolean).join('\n\n'), author: { name: by }, committer: { date: at } } })), files: files.map((filename) => ({ filename, status: 'modified' })) })
  }],
]

export const ACTION_COMMANDS = {
  'run view': (w, { what, flags }) => (flags.job ? logOf(w, flags.job, { failed: !!flags['log-failed'] }) : JSON.stringify({ databaseId: Number(what) })),
  'run rerun': (w, { what, flags }) => {
    const job = flags.job && jobBy(w, flags.job)
    const run = job ? job.run : byId(w, what)
    const { status, conclusion, jobs } = stateOf(w, run)
    if (status !== 'completed') throw new Failed(`run ${run.id} cannot be rerun; This workflow is already running`)
    const failed = jobs.filter(({ conclusion: end }) => end !== 'success').map(({ name }) => name)
    if (flags.failed && conclusion === 'success') throw new Failed(`run ${run.id} cannot be rerun; its workflow file may be broken`)
    begin(w, run, { only: job ? [job.name] : flags.failed ? failed : undefined, debug: !!flags.debug })
    return `✓ Requested rerun ${job ? `of job ${job.id} on run ${run.id}` : flags.failed ? `(failed jobs) of run ${run.id}` : `of run ${run.id}`}\n`
  },
  'run cancel': (w, { what }) => `✓ Request to cancel workflow ${cancel(w, what).id} submitted.\n`,
  'workflow run': (w, { what, flags, stdin }) => {
    const flow = w.data.workflows.find(({ id }) => String(id) === String(what))
    if (!flow) throw new Failed(`could not find any workflows named ${what}`)
    const text = fileOf(w, flow.path, flags.ref) ?? ''
    if (!/^ {2}workflow_dispatch:/m.test(text)) throw new Failed("could not create workflow dispatch event: HTTP 422: Workflow does not have 'workflow_dispatch' trigger")
    if (flow.state !== 'active') throw new Failed('could not create workflow dispatch event: HTTP 422: Cannot trigger a "workflow_dispatch" on a disabled workflow')
    const inputs = stdin.trim() ? JSON.parse(stdin) : {}
    const lacks = [...text.matchAll(/^ {6}([\w-]+):\n((?: {8}.*\n)+)/gm)].find(([, name, about]) => /^ {8}required: true$/m.test(about) && !/^ {8}default:/m.test(about) && !inputs[name])?.[1]
    if (lacks) throw new Failed(`could not create workflow dispatch event: HTTP 422: Required input '${lacks}' not provided`)
    const sha = flags.ref === w.data.repo.base ? w.data.trunk[0].sha : w.data.branches.find(({ name }) => name === flags.ref)?.sha ?? w.data.pulls.find(({ head }) => head === flags.ref)?.commits.at(-1).sha
    if (!sha) throw new Failed(`could not create workflow dispatch event: HTTP 422: No ref found for: ${flags.ref}`)
    const run = { id: 9100 + w.data.runs.length, flow: flow.name, title: flow.name === 'Release' ? `Release ${inputs.version}` : flow.name, branch: flags.ref, sha, event: 'workflow_dispatch', by: w.data.me, at: w.now(), jobs: { of: { Release: 'release', Prices: 'prices', Browser: 'browser' }[flow.name] ?? 'tests' }, inputs, ...(flow.name === 'Release' && { gates: { production: { who: [w.data.me] } } }) }
    w.data.runs.unshift(run)
    w.change()
    return `✓ Created workflow_dispatch event for ${flow.path.split('/').at(-1)} at ${flags.ref}\n${w.runUrl(run)}\n`
  },
  'workflow enable': (w, { what }) => turn(w, what, 'active'),
  'workflow disable': (w, { what }) => turn(w, what, 'disabled_manually'),
}

function turn(w, id, state) {
  const flow = w.data.workflows.find((one) => String(one.id) === String(id))
  if (!flow) throw new Failed(`could not find any workflow with ID ${id}`)
  flow.state = state
  w.change()
  return ''
}
