// read.js: the questions the page, the pieces and the AI's tools ask GitHub, each answered in the shapes of
// shapes.js. gh is a Gh (gh.js); repo is what repoOf made.
import { parseDiff, patchOf } from './diff.js'
import { Trouble } from './gh.js'
import { branchOf, checkOf, choicesOf, eventsOf, issueOf, itemOf, localBranches, milestoneOf, moreOf, nodes, pullOf, repoOf, saidOf, wholeIssue, wholePull } from './shapes.js'
import { loneRuns } from './ties.js'

const where = ({ host, owner, name }) => ({ host, owner, name })
// Things asked for at once: fewer where an answer is more than the app takes, or takes GitHub too long.
const SIZES = [100, 25, 5, 1]
const ROWS = [50, 10] // of a list
const MOST_FILES = 3000 // GitHub tells of no more
const MOST_PAGES = 20 // of what is read whole: threads, checks, events

const LISTS = { pr: { list: 'prs', shape: pullOf }, issue: { list: 'issues', shape: issueOf } }

export const readRepo = async (gh, options) => repoOf(await gh.read('repo', {}, { soon: true, ...options }))

const pageOf = (raw, total, shape) => ({ items: nodes(raw).map(shape), total, next: raw.pageInfo?.hasNextPage ? raw.pageInfo.endCursor : null })

// readList is a page of the open or the closed ones, the last changed first: {items, total, next, me, counts}.
export async function readList(gh, repo, kind, { state = 'open', after = null, ...options } = {}) {
  const { list, shape } = LISTS[kind]
  const { repository, viewer } = await sized((size) => gh.read(list, { ...where(repo), size, after: after ?? 'null', open: String(state === 'open') }, options), ROWS)
  const counts = { issue: repository.issues?.totalCount, milestone: repository.milestones?.totalCount }
  return { ...pageOf(repository[state], repository[state].totalCount, shape), me: viewer?.login ?? null, counts }
}

// findIn asks GitHub's own search, which looks in the texts too. words are what toSearch (filter.js) makes.
export async function findIn(gh, repo, words, { after = null, ...options } = {}) {
  const { search } = await sized((size) => gh.read('find', { host: repo.host, words, size, after: after ?? 'null' }, options), ROWS)
  return pageOf(search, search.issueCount, itemOf)
}

// readWaits looks through all of the repository for what may stand far down its lists: the open pull requests that
// somebody, or a team of theirs, was asked to review, those they opened, and the issues they have. GitHub's search hears
// late of what was merged or closed a moment ago.
export async function readWaits(gh, repo, me, options) {
  const all = (is) => `repo:${repo.slug} is:open is:${is}:${me} sort:updated-desc`
  const answer = await sized((size) => gh.read('waits', { host: repo.host, size, asked: all('pr review-requested'), own: all('pr author'), todo: all('issue assignee') }, options), ROWS)
  const [asked, own, todo] = [answer.asked, answer.own, answer.todo].map((found) => nodes(found).map(itemOf).filter(({ state }) => state === 'open' || state === 'draft'))
  return { asked, own, todo, more: [answer.asked, answer.own, answer.todo].some((found) => found.issueCount > nodes(found).length) }
}

const there = (one, what) => {
  if (!one) throw new Trouble('gone', `GitHub shows no ${what} here`)
  return one
}

// sized asks for as many things at once as the answer lets through.
async function sized(ask, sizes = SIZES) {
  for (const [i, size] of sizes.entries()) {
    try {
      return await ask(String(size))
    } catch (error) {
      if (!error.less || i === sizes.length - 1) throw error
    }
  }
}

export async function readPull(gh, repo, number, options) {
  const { repository } = await sized((size) => gh.read('pr', { ...where(repo), number: String(number), size }, options))
  return wholePull(there(repository.pullRequest, `pull request #${number}`))
}

// readKind says whether a number is a pull request's or an issue's.
export async function readKind(gh, repo, number, options) {
  const { repository } = await gh.read('issue', { ...where(repo), number: String(number), size: '1' }, options)
  return there(repository.issueOrPullRequest, `#${number}`).__typename === 'PullRequest' ? 'pr' : 'issue'
}

export async function readIssue(gh, repo, number, options) {
  const { repository } = await sized((size) => gh.read('issue', { ...where(repo), number: String(number), size }, options))
  const one = there(repository.issueOrPullRequest, `issue #${number}`)
  return wholeIssue(there(one.__typename === 'Issue' && one, `issue #${number}: it is a pull request`))
}

// readEarlier is the part of a conversation before what is there of it: {comments, reviews, before}.
export async function readEarlier(gh, repo, { number, before }, options) {
  const asks = { comments: before.comments ?? 'null', reviews: before.reviews ?? 'null', said: String(!!before.comments), looked: String(!!before.reviews) }
  const { repository } = await sized((size) => gh.read('earlier', { ...where(repo), number: String(number), size, ...asks }, options))
  return saidOf(there(repository.issueOrPullRequest, `#${number}`))
}

// readMore is what a pull request does not say itself: {threads, queue, words, update}.
export async function readMore(gh, repo, number, options) {
  const threads = []
  for (let [after, page] = ['null', 0]; ; page++) {
    const { repository } = await sized((size) => gh.read('pr-more', { ...where(repo), number: String(number), size, after }, options))
    const one = there(repository.pullRequest, `pull request #${number}`)
    const more = moreOf(one)
    threads.push(...more.threads)
    const { hasNextPage, endCursor } = one.reviewThreads.pageInfo
    if (!hasNextPage || page >= MOST_PAGES) return { ...more, threads }
    after = endCursor
  }
}

// readChecks are the checks of a pull request's last commit.
export async function readChecks(gh, repo, number, options) {
  const all = []
  for (let [after, page] = ['null', 0]; ; page++) {
    const { repository } = await gh.read('pr-checks', { ...where(repo), number: String(number), after }, options)
    const contexts = nodes(there(repository.pullRequest, `pull request #${number}`).commits).at(-1)?.commit.statusCheckRollup?.contexts
    all.push(...nodes(contexts))
    if (!contexts?.pageInfo.hasNextPage || page >= MOST_PAGES) return { checks: all.map(checkOf) }
    after = contexts.pageInfo.endCursor
  }
}

// readEvents is what happened to one: {events}.
export async function readEvents(gh, repo, kind, number, options) {
  const events = []
  for (let [before, page] = ['null', 0]; ; page++) {
    const { repository } = await gh.read(kind === 'pr' ? 'pr-events' : 'issue-events', { ...where(repo), number: String(number), before }, options)
    const one = there(repository.pullRequest ?? repository.issue, `#${number}`)
    events.unshift(...eventsOf(one, `${repo.url}/${kind === 'pr' ? 'pull' : 'issues'}/${number}`))
    const { hasPreviousPage, startCursor } = one.timelineItems.pageInfo
    if (!hasPreviousPage || page >= MOST_PAGES) return { events }
    before = startCursor
  }
}

// readParts asks for all that is read of one apart: a promise of each, by its name.
export function readParts(gh, repo, kind, number, options) {
  const events = readEvents(gh, repo, kind, number, options)
  const parts = kind === 'pr' ? { events, checks: readChecks(gh, repo, number, options), threads: readMore(gh, repo, number, options) } : { events }
  for (const part of Object.values(parts)) part.catch(() => {}) // whoever takes it sees why
  return parts
}

// laid is a pull request or an issue with such a part laid over it, or with why it lacks it.
export function laid(item, name, part, wrong = null) {
  const { update = item.can.update, ...rest } = part ?? {}
  return { ...item, [name]: item[name] ?? [], ...rest, can: { ...item.can, update }, lacks: { ...item.lacks, [name]: wrong } }
}

// longer is a conversation with an earlier part of it before what was there.
export const longer = (item, part) => ({ ...item, comments: [...part.comments, ...item.comments], reviews: [...part.reviews, ...item.reviews], before: part.before })

// readMilestones are those that are late first, then by their day; those without a day come last.
export async function readMilestones(gh, repo, options) {
  const all = (await gh.read('milestones', { host: repo.host, repo: repo.slug }, options)).map(milestoneOf)
  const day = ({ due }) => (due ? Date.parse(due) : Number.MAX_VALUE)
  return all.sort((a, b) => day(a) - day(b) || a.number - b.number)
}

export async function readMilestone(gh, repo, number, options) {
  const { repository } = await gh.read('milestone', { ...where(repo), number: String(number) }, options)
  const one = there(repository.milestone, 'milestone of that number')
  const [issues, pulls] = [nodes(one.issues).map(issueOf), nodes(one.pullRequests).map(pullOf)]
  const open = [...issues, ...pulls].filter(({ state }) => state === 'open' || state === 'draft').length
  return { ...milestoneOf(one), issues, pulls, open, done: issues.length + pulls.length - open, more: one.issues.totalCount + one.pullRequests.totalCount - issues.length - pulls.length }
}

export const readChoices = async (gh, repo, options) => choicesOf(await gh.read('choices', where(repo), options))

// findChoices looks for labels, people, milestones and branches by a part of their name.
export async function findChoices(gh, repo, words, options) {
  const answer = await gh.read('choices-find', { ...where(repo), words }, options)
  return { ...choicesOf(answer), branches: nodes(answer.repository.refs).map(branchOf) }
}

// readBranches are the branches on GitHub, with the pull requests of each: {remote, part}. Of more than a hundred it is
// a part, the first by their name.
export async function readBranches(gh, repo, options) {
  const { refs } = (await gh.read('branches', where(repo), options)).repository
  const remote = nodes(refs).map(branchOf)
  return { remote, part: refs.totalCount > remote.length }
}
export const readLocal = async (gh, options) => localBranches((await gh.read('local-branches', {}, { raw: true, ...options })).text)

// readLone is which of forge's runs finished without a pull request: {runs, closed}. The closed pull requests and
// this computer's branches are read only when a run asks for it. open and closed are pages of the list.
export async function readLone(gh, repo, runs, { open, closed = null }, options) {
  const { base } = repo
  const may = loneRuns(runs, { pulls: open.items, base })
  if (!may.length) return { runs: [], closed }
  const [past, local] = await Promise.all([closed ?? readList(gh, repo, 'pr', { state: 'closed', ...options }), readLocal(gh, options)])
  // The closed ones were read as far back as the last of them changed.
  const since = past.next ? Date.parse(past.items.at(-1).at) : 0
  return { runs: loneRuns(may, { pulls: [...open.items, ...past.items], base, since, local }), closed: past }
}

// readDiff is what a pull request changes, or one of its commits: {files, cut, next}. GitHub gives no diff of a very
// large one, and the app takes no answer of any size: then its files come in parts, each with as much of its change as
// GitHub gives, and next is what to hand to readFiles for the part after this one.
export async function readDiff(gh, repo, { number, sha = null }, options) {
  try {
    const { text, cut } = await (sha ? gh.read('commit-diff', { host: repo.host, repo: repo.slug, sha }, { raw: true, ...options }) : gh.read('pr-diff', { number: String(number) }, { raw: true, ...options }))
    if (!cut) return { files: parseDiff(text), cut: false, next: null }
  } catch (error) {
    if (!error.less && !/maximum|too large|too_large|HTTP 406/i.test(error.detail)) throw error
  }
  return readFiles(gh, repo, { of: sha ? `commits/${sha}` : `pulls/${number}/files`, from: 0, size: SIZES[0] }, options)
}

// readFiles is a part of a large change: {files, cut, next}, from the file after from on. Where an answer is more than
// the app takes, fewer files are asked for until those are read, and a file that is too much by itself is left out.
export async function readFiles(gh, repo, { of, from, size }, options) {
  const after = (end) => (end < MOST_FILES ? { of, from: end, size: SIZES.find((n) => end % n === 0) } : null)
  let raw
  try {
    raw = await gh.read('files', { host: repo.host, repo: repo.slug, of, size: String(size), page: String(from / size + 1) }, options)
  } catch (error) {
    const less = SIZES[SIZES.indexOf(size) + 1]
    if (!error.less || (!less && error.kind !== 'large')) throw error
    return less ? readFiles(gh, repo, { of, from, size: less }, options) : { files: [], cut: true, next: after(from + 1) }
  }
  const files = (raw.files ?? raw).map(patchOf)
  const next = files.length === size ? after(from + size) : null
  return { files, cut: files.some((file) => file.cut) || (files.length === size && !next), next }
}

// readChanges is all of it, however many parts it comes in: {files, cut}.
export async function readChanges(gh, repo, which, options) {
  const all = { files: [], cut: false }
  for (let part = await readDiff(gh, repo, which, options); part; part = part.next && (await readFiles(gh, repo, part.next, options))) {
    all.files.push(...part.files)
    all.cut ||= part.cut
  }
  return all
}

// readFile is a file as it is at a commit.
export const readFile = async (gh, repo, path, sha) => (await gh.read('file', { host: repo.host, repo: repo.slug, path: inPath(path), sha }, { raw: true, soon: true })).text

const TYPES = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', avif: 'avif', bmp: 'bmp', ico: 'x-icon' }
export const pictureType = (path) => TYPES[path.split('.').at(-1).toLowerCase()] ?? null

// readPicture is a picture as it is at a commit: {src, size}. src is null from 1 MB on, where GitHub gives no content.
export async function readPicture(gh, repo, path, sha) {
  const { content, encoding, size } = await gh.read('pictures', { host: repo.host, repo: repo.slug, path: `contents/${inPath(path)}?ref=${sha}` }, { soon: true })
  return { size, src: encoding === 'base64' && content ? `data:image/${pictureType(path)};base64,${content.replaceAll('\n', '')}` : null }
}

// inPath is a branch's or a file's name in an address.
const inPath = (branch) => branch.split('/').map(encodeURIComponent).join('/')

// readBetween is what a branch has that another lacks: {ahead, behind, commits, files}.
export async function readBetween(gh, repo, base, head, options) {
  const raw = await gh.read('compare', { host: repo.host, repo: repo.slug, base: inPath(base), head: inPath(head) }, options)
  return {
    ahead: raw.ahead_by,
    behind: raw.behind_by,
    commits: (raw.commits ?? []).map(({ sha, commit }) => ({ sha, title: commit.message.split('\n')[0], text: commit.message.split('\n').slice(1).join('\n').trim(), at: commit.committer?.date ?? null })),
    files: (raw.files ?? []).map(patchOf),
  }
}

// readOwnBetween is the same for a branch of this computer that GitHub does not have, or has an older version of.
// from is the branch it is compared with, as git knows it here.
async function readOwnBetween(gh, from, branch, options) {
  const [log, diff] = await Promise.all([gh.read('local-commits', { base: from, branch }, { raw: true, ...options }), gh.read('local-diff', { base: from, branch }, { raw: true, ...options })])
  const commits = log.text.split('\x1e').slice(1).map((one) => {
    const [sha, at, title, text] = one.split('\x1f')
    return { sha, at, title, text: text.trim() }
  })
  return { ahead: commits.length, behind: 0, commits: commits.reverse(), files: parseDiff(diff.text), cut: diff.cut }
}

// between is what a branch has that the one it goes into lacks. one is a branch as branchesFor gives it, local those
// of this computer.
export const between = (gh, repo, { base, one, local }, options) => (one.state === 'there' ? readBetween(gh, repo, base, one.name, options) : readOwnBetween(gh, local.some(({ name }) => name === base) ? base : `origin/${base}`, one.name, options))

// What programs write when something is wrong, as far as the common ones go, and what they write of what is well, which
// may have the same words.
const WRONG = /^\s*(?:\d+\) \[|E {3}|--- FAIL|FAIL\b)|\b(?:errors?|failed|failures?|fatal|panic(?:ked)?)\b|[✗✘×]/i
const WELL = /^\s*(?:[✓✔√]|ok\b|PASS\b).*|\b(?:0|no) (?:errors?|failed|failures?)\b|^Error: Process completed with exit code \d+/gi
// toldIn are the lines of a log that say what went wrong, as many as there is room for: from the first of its end that
// does, with the file above it where that stands on a line of its own. Where none does, they are the last ones.
export function toldIn(lines, most) {
  const at = lines.findIndex((line) => WRONG.test(line.replace(WELL, '')))
  if (at < 0) return lines.slice(-most)
  return lines.slice(at > 0 && /^\s*[\w.@-]*[/\\][\w.@/\\-]+$/.test(lines[at - 1]) ? at - 1 : at).slice(0, most)
}

const COLOURS = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*m`, 'g') // a program's colours, as a terminal reads them

// readLog is the end of a failed job's log, as the steps wrote it: gh puts the job, the step and the time
// before each line.
export async function readLog(gh, job, { most = 80, ...options } = {}) {
  const { text } = await gh.read('check-log', { job }, { raw: true, ...options })
  const lines = text.trimEnd().split('\n').map((line) => {
    const [, step, ...rest] = line.split('\t')
    return { step: rest.length ? step : '', text: (rest.length ? rest.join('\t') : line).replace(/^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(COLOURS, '') }
  })
  // What follows a job's failing line is the runner tidying up.
  const last = lines.findLastIndex(({ text: words }) => /^##\[error\]/.test(words))
  const shown = lines.slice(0, last < 0 ? undefined : last + 1)
  const end = shown.slice(-most)
  while (end.length && !end[0].text.trim()) end.shift()
  return { step: shown.at(-1)?.step ?? '', lines: end.map(({ text: words }) => words.replace(/^##\[(\w+)\]/, (_all, kind) => (kind === 'error' ? 'Error: ' : ''))), all: lines.length }
}
