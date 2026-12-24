// read.js: the questions the page, the pieces and the AI's tools ask GitHub, each answered in the shapes of shapes.js.
// gh is a Gh (gh.js); repo is what readRepo answered.
import { Trouble } from './gh.js'
import { fileOf } from './flows.js'
import { Heads } from './heads.js'
import { linesOf } from './log.js'
import { lacksFailed, logOf, onOf, restOf } from './parts.js'
import { flowOf, headOf, jobOf, runOf } from './shapes.js'
import { listed } from './words.js'

const WRITES = /^(WRITE|MAINTAIN|ADMIN)$/
const PAGES = 5 // of a hundred things each
const NOTED = 20 // jobs of an earlier attempt that are asked for their notes
const at = ({ host, slug }) => ({ host, repo: slug })

// allOf reads page after page of a list: {all, total}. ask(page) answers {total, items}.
async function allOf(ask, pages = PAGES) {
  const all = []
  for (let page = 1; ; page++) {
    const { total, items } = await ask(String(page))
    all.push(...items)
    if (all.length >= total || !items.length || page === pages) return { all, total }
  }
}
// A branch or a path as it stands in an address, its slashes left as they are.
const inAddress = (text) => encodeURIComponent(text).replace(/%2F/g, '/').replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

export async function readRepo(gh, options) {
  const raw = await gh.read('repo', {}, { soon: true, ...options })
  const [owner, name] = raw.nameWithOwner.split('/')
  return { slug: raw.nameWithOwner, owner, name, host: new URL(raw.url).hostname, url: raw.url, base: raw.defaultBranchRef?.name ?? 'main', writes: WRITES.test(raw.viewerPermission) && !raw.isArchived, archived: !!raw.isArchived }
}

// readHeads are the branches GitHub has: {me, heads}, a Heads that holds the first hundred by their names, and those of
// some names wherever they stand.
export async function readHeads(gh, repo, { names = [], ...options } = {}) {
  const { host, owner, name } = repo
  const { viewer, repository } = await gh.read('heads', { host, owner, name }, options)
  const { nodes = [], totalCount = 0 } = repository?.refs ?? {}
  const heads = new Heads({ list: nodes.map(headOf), whole: nodes.length >= totalCount, at: Date.now() })
  const more = heads.unasked(names, () => false)
  if (more.length) heads.learn(await readNamed(gh, repo, more, options), more)
  return { me: viewer?.login ?? null, heads }
}

// readNamed looks up branches by their names: those that GitHub has.
const KEYS = [...'abcdefghijkl'] // as many as one question takes
export async function readNamed(gh, { host, owner, name }, names, options) {
  const asks = Array.from({ length: Math.ceil(names.length / KEYS.length) }, (_, i) => names.slice(i * KEYS.length, (i + 1) * KEYS.length))
  const found = await Promise.all(asks.map(async (some) => {
    const { repository } = await gh.read('heads-named', { host, owner, name, ...Object.fromEntries(KEYS.map((key, i) => [key, `refs/heads/${some[i] ?? some[0]}`])) }, options)
    return some.map((_, i) => repository?.[KEYS[i]]).filter(Boolean)
  }))
  return found.flat().map(headOf)
}

// findHeads are branches with some words in their names.
export async function findHeads(gh, { host, owner, name }, words, options) {
  const { repository } = await gh.read('heads-find', { host, owner, name, words: words.slice(0, 100) }, options)
  return (repository?.refs?.nodes ?? []).map(headOf)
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

// readRuns is a page of the runs, of a branch, of a workflow, or of one kind ({actor, status}), the newest first:
// {runs, total}.
export async function readRuns(gh, repo, { branch = null, flow = null, kind = null, page = 1, ...options } = {}) {
  const narrow = kind && Object.entries(kind).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')
  const [action, more] = branch !== null ? ['runs-branch', { branch: inAddress(branch) }] : flow ? ['runs-workflow', { workflow: flow }] : narrow ? ['runs-narrow', { kind: narrow }] : ['runs', {}]
  const { runs, total } = await gh.read(action, { ...at(repo), ...more, page: String(page) }, options)
  return { runs: runs.map(runOf), total }
}

// readBefore are the last hundred runs that the workflow of a run had on its branch before that one, however long ago:
// {runs, total}.
export async function readBefore(gh, repo, { flow, branch, made }, options) {
  const { runs, total } = await gh.read('runs-before', { ...at(repo), workflow: flow, branch: inAddress(branch), before: new Date(made).toISOString().replace(/\.\d+Z$/, 'Z') }, options)
  return { runs: runs.map(runOf), total }
}

export const readRun = async (gh, repo, run, options) => runOf(await gh.read('run', { ...at(repo), run }, options))
export const readAttempt = async (gh, repo, run, attempt, options) => runOf(await gh.read('run-attempt', { ...at(repo), run, attempt: String(attempt) }, options))

// readJobs are the jobs of an attempt. run is that attempt, whose start tells which jobs were not run again.
export async function readJobs(gh, repo, run, options) {
  const { all } = await allOf(async (page) => {
    const { total, jobs } = await gh.read('jobs', { ...at(repo), run: run.id, attempt: String(run.attempt), page }, options)
    return { total, items: jobs }
  })
  return all.map((job) => jobOf(job, run))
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

// readLog is the log of a job that has ended: {lines, parts, groups, hole}, as parts.js puts it together.
export async function readLog(gh, repo, job, options) {
  const { text, cut } = await gh.read('log', { ...at(repo), job: job.id }, { raw: true, ...options })
  if (!cut) return logOf(job, { head: linesOf(text) })
  const known = (await restOf(text, partOf(gh, repo, job, options)).catch(() => null)) ?? { head: linesOf(text).slice(0, -1), hole: null }
  const log = logOf(job, known)
  if (!lacksFailed(log)) return log
  const failed = await gh.read('log-failed', { job: job.id }, { raw: true, ...options }).catch(() => ({ text: '' }))
  return logOf(job, { ...known, failed: failed.cut ? failed.text.slice(0, failed.text.lastIndexOf('\n')) : failed.text })
}

// readOn reads more of a log that has a hole.
export async function readOn(gh, repo, job, log, options) {
  const more = await onOf(log, partOf(gh, repo, job, options))
  if (!more) throw new Trouble('other', 'GitHub gave no more of it')
  return logOf(job, more)
}

// partOf reads the bytes of a job's log from a place to another: {text, total}, or null where GitHub's answer is not
// only these. gh writes the headers above what it was given.
const partOf = (gh, repo, job, options) => async (from, to) => {
  const { text } = await gh.read('log-part', { ...at(repo), job: job.id, from: String(from), to: String(to - 1) }, { raw: true, ...options })
  const end = /\r?\n\r?\n/.exec(text)
  const total = Number(/^content-range: bytes \d+-\d+\/(\d+)/im.exec(text.slice(0, end?.index ?? 0))?.[1])
  return total ? { text: text.slice(end.index + end[0].length), total } : null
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

const LAMPS = { failure: 'red', warning: 'hollow-amber', notice: 'off' }
const EXIT = /^Process completed with exit code \d+\.?$/ // which GitHub notes on every job that failed
const notesOf = (raw) => raw.filter(({ text }) => !EXIT.test(text ?? '')).map(({ path, line, title, text, level }) => ({ path: path === '.github' ? null : path, line, title: title ?? '', text: text ?? '', lamp: LAMPS[level?.toLowerCase()] ?? 'off' }))

// readNotes is what a job noted on lines of the code: [{path, line, title, text, lamp}].
export async function readNotes(gh, repo, job, options) {
  const raw = await gh.read('notes', { ...at(repo), job }, options)
  return notesOf(raw.map((note) => ({ ...note, line: note.start_line, text: note.message, level: note.annotation_level })))
}

// readRunNotes is what the jobs of an attempt noted, each note once with all the jobs that have it: [{jobs, path, line,
// title, text, lamp}]. GitHub says it for the newest attempt in one answer; for one before, each job is asked.
export async function readRunNotes(gh, repo, run, jobs, { newest = true, ...options } = {}) {
  const own = new Map(jobs.map((job) => [job.id, job]))
  const read = []
  if (newest && run.suite) {
    for (let page = 0, after = 'null'; after && page < PAGES; page++) {
      const { data } = await gh.read('notes-all', { host: repo.host, suite: run.suite, after }, options)
      const { nodes = [], pageInfo } = data?.node?.checkRuns ?? {}
      for (const { detailsUrl, annotations } of nodes) {
        const job = own.get(/\/job\/(\d+)/.exec(detailsUrl)?.[1])
        if (job) read.push([job, notesOf(annotations.nodes.map((note) => ({ ...note, line: note.location?.start?.line ?? null, text: note.message, level: note.annotationLevel })))])
      }
      after = pageInfo?.hasNextPage ? pageInfo.endCursor : null
    }
  } else {
    const loud = [...jobs].filter(({ from, state }) => from && !state.live).sort((a, b) => b.state.bad - a.state.bad).slice(0, NOTED)
    read.push(...(await Promise.all(loud.map(async (job) => [job, await readNotes(gh, repo, job.id, options).catch(() => [])]))))
  }
  const all = read.flatMap(([job, notes]) => notes.map((note) => ({ job, note })))
  const ORDER = ['red', 'hollow-amber', 'off']
  return [...Map.groupBy(all, ({ note }) => JSON.stringify(note)).values()].map((same) => ({ ...same[0].note, jobs: [...new Set(same.map(({ job }) => job))] })).sort((a, b) => ORDER.indexOf(a.lamp) - ORDER.indexOf(b.lamp))
}

export async function readArtifacts(gh, repo, run, options) {
  const { all } = await allOf(async (page) => {
    const { total, artifacts } = await gh.read('artifacts', { ...at(repo), run, page }, options)
    return { total, items: artifacts }
  })
  return all.map((one) => ({ ...one, until: Date.parse(one.until) || null, url: `${repo.url}/actions/runs/${run}/artifacts/${one.id}` }))
}

// readEnvironments are the names of all environments, for an input that takes one.
export const readEnvironments = (gh, repo, options) => gh.read('environments', at(repo), options)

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

export async function readFlows(gh, repo, options) {
  const { all } = await allOf(async (page) => {
    const { total, workflows } = await gh.read('workflows', { ...at(repo), page }, options)
    return { total, items: workflows }
  })
  return all.map(flowOf).sort((a, b) => a.name.localeCompare(b.name))
}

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

// readCaches are the caches, the largest first, and how much room all of them take: {total, size, caches}.
export async function readCaches(gh, repo, options) {
  const [{ all, total }, usage] = await Promise.all([
    allOf(async (page) => {
      const { total: n, caches } = await gh.read('caches', { ...at(repo), page }, options)
      return { total: n, items: caches }
    }),
    gh.read('caches-size', at(repo), options).catch(() => null), // it is counted now and then only: a help, not a need
  ])
  const own = all.reduce((sum, { size }) => sum + size, 0)
  return { total, size: all.length < total ? Math.max(own, usage?.size ?? 0) : own, caches: all.map((one) => ({ ...one, id: String(one.id), branch: one.ref.replace(/^refs\/(heads|pull)\//, ''), used: Date.parse(one.used) || null })) }
}
