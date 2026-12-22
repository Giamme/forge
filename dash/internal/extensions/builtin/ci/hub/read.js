// read.js: the questions the page, the pieces and the AI's tools ask GitHub, each answered in the shapes of shapes.js.
// gh is a Gh (gh.js); repo is what readRepo answered.
import { Trouble } from './gh.js'
import { fileOf } from './flows.js'
import { groupsOf, linesOf, partsOf } from './log.js'
import { flowOf, headOf, jobOf, runOf } from './shapes.js'
import { listed } from './words.js'

const WRITES = /^(WRITE|MAINTAIN|ADMIN)$/
const PAGES = 5 // of a hundred jobs each
const at = ({ host, slug }) => ({ host, repo: slug })
// A branch or a path as it stands in an address, its slashes left as they are.
const inAddress = (text) => encodeURIComponent(text).replace(/%2F/g, '/').replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

export async function readRepo(gh, options) {
  const raw = await gh.read('repo', {}, { soon: true, ...options })
  const [owner, name] = raw.nameWithOwner.split('/')
  return { slug: raw.nameWithOwner, owner, name, host: new URL(raw.url).hostname, url: raw.url, base: raw.defaultBranchRef?.name ?? 'main', writes: WRITES.test(raw.viewerPermission) && !raw.isArchived, archived: !!raw.isArchived }
}

// readHeads are the branches GitHub has, the last changed first: {me, heads, total}.
export async function readHeads(gh, { host, owner, name }, options) {
  const { viewer, repository } = await gh.read('heads', { host, owner, name }, options)
  const { nodes = [], totalCount = 0 } = repository?.refs ?? {}
  return { me: viewer?.login ?? null, heads: nodes.map(headOf), total: totalCount }
}

// readLocal are the branches of the project's folder: {here, branches: [{name, sha, at, upstream, title}]}.
export async function readLocal(gh, options) {
  const { text } = await gh.read('local-branches', {}, { raw: true, ...options })
  const branches = text.split('\n').filter(Boolean).map((line) => {
    const [head, name, sha, when, upstream, title = ''] = line.split('\t')
    return { name, sha, at: Date.parse(when) || 0, upstream: upstream || null, title, here: head === '*' }
  })
  return { here: branches.find(({ here }) => here)?.name ?? null, branches }
}

// readRuns is a page of the runs, of a branch, or of a workflow, the newest first: {runs, total}.
export async function readRuns(gh, repo, { branch = null, flow = null, page = 1, ...options } = {}) {
  const [action, more] = branch !== null ? ['runs-branch', { branch: inAddress(branch) }] : flow ? ['runs-workflow', { workflow: flow }] : ['runs', {}]
  const { runs, total } = await gh.read(action, { ...at(repo), ...more, page: String(page) }, options)
  return { runs: runs.map(runOf), total }
}

export const readRun = async (gh, repo, run, options) => runOf(await gh.read('run', { ...at(repo), run }, options))
export const readAttempt = async (gh, repo, run, attempt, options) => runOf(await gh.read('run-attempt', { ...at(repo), run, attempt: String(attempt) }, options))

// readJobs are the jobs of an attempt. run is that attempt, whose start tells which jobs were not run again.
export async function readJobs(gh, repo, run, options) {
  const jobs = []
  for (let page = 1; page <= PAGES; page++) {
    const read = await gh.read('jobs', { ...at(repo), run: run.id, attempt: String(run.attempt), page: String(page) }, options)
    jobs.push(...read.jobs)
    if (jobs.length >= read.total || !read.jobs.length) break
  }
  return jobs.map((job) => jobOf(job, run))
}

// readJob is a job by its number, with the attempt of the run it is of: {job, run}.
export async function readJob(gh, repo, job, options) {
  const raw = await gh.read('job', { ...at(repo), job }, options)
  const run = await readAttempt(gh, repo, String(raw.run), raw.attempt, options)
  return { run, job: jobOf(raw, run) }
}

// readFirst is a job that was not run again, as it stands in the attempt it ran in: its log is there.
export async function readFirst(gh, repo, run, name, options) {
  for (let attempt = run.attempt - 1; attempt > 0; attempt--) {
    const own = await readJobs(gh, repo, await readAttempt(gh, repo, run.id, attempt, options), options)
    const one = own.find((job) => job.name === name && !job.kept)
    if (one) return one
  }
  throw new Trouble('gone', 'Its log is gone')
}

// readFlaky looks at the first try of runs that passed later: [{name, runs}], the job that failed most often first.
export async function readFlaky(gh, repo, runs) {
  const jobs = await Promise.all(runs.map(async (run) => (await readJobs(gh, repo, { id: run.id, attempt: 1 })).filter(({ state }) => state.bad).map(({ name }) => ({ name, run }))))
  return [...Map.groupBy(jobs.flat(), ({ name }) => name)].map(([name, all]) => ({ name, runs: all.map(({ run }) => run) })).sort((a, b) => b.runs.length - a.runs.length)
}

// readLog is the log of a job that has ended: {lines, parts, groups, cut}. cut: it is longer than the app takes, and
// its end is missing; the steps that failed are read on their own then.
export async function readLog(gh, repo, job, options) {
  const { text, cut } = await gh.read('log', { ...at(repo), job: job.id }, { raw: true, ...options })
  const lines = linesOf(text)
  if (cut) lines.pop() // half a line
  const parts = partsOf(lines, job.steps)
  if (cut) {
    const bad = parts.filter(({ step }) => step.state.bad)
    if (bad.some(({ to }) => to === null || to === lines.length)) await addFailed(gh, job, lines, bad, options)
  }
  return { lines, parts, groups: groupsOf(lines), cut }
}

// addFailed puts what the failed steps wrote at the end of a log that was cut off before it. gh writes the job, the
// step and the time before each line.
async function addFailed(gh, job, lines, bad, options) {
  const { text } = await gh.read('log-failed', { job: job.id }, { raw: true, ...options }).catch(() => ({ text: '' }))
  const own = Map.groupBy(text.split('\n').filter(Boolean).map((row) => row.split('\t')), ([, step]) => step)
  for (const part of bad) {
    const rows = own.get(part.step.name)
    if (!rows) continue
    const from = lines.length
    lines.push(...linesOf(rows.map(([, , ...rest]) => rest.join('\t').replace(/^\uFEFF/, '')).join('\n')))
    Object.assign(part, { from, to: lines.length })
  }
}

// readStep is the log of one step that has ended, of a job that still runs. GitHub gives the whole job's log only when
// it is done. What it answers has to be from the time of that step.
export async function readStep(gh, repo, job, step, options) {
  const { text } = await gh.read('log-step', { ...at(repo), job: job.id, step: String(step.number) }, { raw: true, ...options })
  const lines = linesOf(text)
  const own = lines[0]?.at
  if (!own || own < step.from - 1000 || own > step.to + 2000) throw new Trouble('gone', 'GitHub gives the log once the job has ended')
  return lines
}

// readNotes is what a job noted on lines of the code: [{path, line, title, text, state}].
export async function readNotes(gh, repo, job, options) {
  const raw = await gh.read('notes', { ...at(repo), job }, options)
  const LAMPS = { failure: 'red', warning: 'amber', notice: 'off' }
  return raw.map((note) => ({ path: note.path === '.github' ? null : note.path, line: note.start_line, title: note.title ?? '', text: note.message ?? '', lamp: LAMPS[note.annotation_level] ?? 'off' }))
}

export const readArtifacts = async (gh, repo, run, options) => (await gh.read('artifacts', { ...at(repo), run }, options)).map((one) => ({ ...one, until: Date.parse(one.until) || null, url: `${repo.url}/actions/runs/${run}/artifacts/${one.id}` }))

// readWaits are the environments a run waits for: [{id, name, may, who}].
export async function readWaits(gh, repo, run, options) {
  const raw = await gh.read('waits', { ...at(repo), run }, options)
  return raw.map(({ environment, current_user_can_approve: may, reviewers = [], wait_timer: timer, wait_timer_started_at: since }) => ({
    id: environment.id,
    name: environment.name,
    may: !!may,
    who: reviewers.map(({ reviewer }) => reviewer?.login ?? reviewer?.name).filter(Boolean),
    until: timer && since ? Date.parse(since) + timer * 60_000 : null,
  }))
}

// readUnbegun is why a job failed that never began, as why.js would say it of a log: somebody refused to let it into an
// environment (refused), or GitHub noted on it why no machine took it. says is their own words.
export async function readUnbegun(gh, repo, job, options) {
  const [reviews, notes] = await Promise.all([gh.read('reviews', { ...at(repo), run: job.run }, options), readNotes(gh, repo, job.id, options).catch(() => [])])
  const no = reviews.find(({ state }) => state === 'rejected')
  if (no) return { unbegun: true, refused: true, title: `${no.by} refused to let it into ${listed(no.into)}`, says: no.comment ?? '', finds: [] }
  const note = notes.find(({ lamp }) => lamp === 'red') ?? notes[0]
  return { unbegun: true, title: `${job.name} never began`, says: note?.text ?? '', finds: [] }
}

export const readFlows = async (gh, repo, options) => (await gh.read('workflows', at(repo), options)).map(flowOf).sort((a, b) => a.name.localeCompare(b.name))

// readFlow is a workflow's file at a commit or on a branch: its text, and what it says.
export async function readFlow(gh, repo, path, ref, options) {
  const { text } = await gh.read('file', { ...at(repo), path: inAddress(path), ref: inAddress(ref) }, { raw: true, ...options })
  return { text, ...fileOf(text) }
}

// readBetween are the commits after one, up to another: {n, commits: [{sha, title, by, at}], files}, the newest first.
export async function readBetween(gh, repo, base, head, options) {
  const { ahead, commits, files } = await gh.read('compare', { ...at(repo), base, head }, options)
  return { n: ahead, commits: commits.map((one) => ({ ...one, at: Date.parse(one.at) })).reverse(), files: files ?? [] }
}

export async function readCaches(gh, repo, options) {
  const { total, caches } = await gh.read('caches', at(repo), options)
  return { total, caches: caches.map((one) => ({ ...one, id: String(one.id), branch: one.ref.replace(/^refs\/(heads|pull)\//, ''), used: Date.parse(one.used) || null })) }
}
