// read.js: the questions the page, the pieces and the AI's tools ask GitHub, each answered in the shapes of
// shapes.js. gh is a Gh (gh.js); repo is what repoOf made.
import { parseDiff, patchOf } from './diff.js'
import { Trouble } from './gh.js'
import { choicesOf, eventsOf, issueOf, localBranches, milestoneOf, moreOf, nodes, pullOf, repoOf, wholeIssue, wholePull } from './shapes.js'
import { loneRuns } from './ties.js'

const where = ({ host, owner, name }) => ({ host, owner, name })
const PAGES = 10 // of a hundred files each, for a pull request too large for one diff

const LISTS = {
  pr: { open: 'prs', closed: 'prs-closed', find: 'prs-find', of: 'pullRequests', shape: pullOf },
  issue: { open: 'issues', closed: 'issues-closed', find: 'issues-find', of: 'issues', shape: issueOf },
}

export const readRepo = async (gh, options) => repoOf(await gh.read('repo', {}, { soon: true, ...options }))

const pageOf = (raw, total, shape) => ({ items: nodes(raw).map(shape), total, next: raw.pageInfo?.hasNextPage ? raw.pageInfo.endCursor : null })

// readList is a page of the open or the closed ones, the last changed first: {items, total, next, me, counts}.
export async function readList(gh, repo, kind, { state = 'open', after = null, ...options } = {}) {
  const { of, shape, [state]: action } = LISTS[kind]
  const { repository, viewer } = await gh.read(action, { ...where(repo), after: after ?? 'null' }, options)
  const counts = { issue: repository.issues?.totalCount, milestone: repository.milestones?.totalCount }
  return { ...pageOf(repository[of], repository[of].totalCount, shape), me: viewer?.login ?? null, counts }
}

// findIn asks GitHub's own search, which looks in the texts too.
export async function findIn(gh, repo, kind, words, { after = null, ...options } = {}) {
  const { find, shape } = LISTS[kind]
  const { search } = await gh.read(find, { host: repo.host, words, after: after ?? 'null' }, options)
  return pageOf(search, search.issueCount, shape)
}

const there = (one, what) => {
  if (!one) throw new Trouble('gone', `GitHub shows no ${what} here`)
  return one
}

export const readPull = async (gh, number, me, options) => wholePull(await gh.read('pr', { number: String(number) }, options), me)
export const readMore = async (gh, repo, number, options) => {
  const { repository } = await gh.read('pr-more', { ...where(repo), number: String(number) }, options)
  return moreOf(there(repository.pullRequest, `pull request #${number}`))
}
export const readIssue = async (gh, number, me, options) => wholeIssue(await gh.read('issue', { number: String(number) }, options), me)

// readEvents is what happened to one: {events, can}.
export async function readEvents(gh, repo, kind, number, options) {
  const { repository } = await gh.read(kind === 'pr' ? 'pr-events' : 'issue-events', { ...where(repo), number: String(number) }, options)
  const one = there(repository.pullRequest ?? repository.issue, `#${number}`)
  return { events: eventsOf(one), ...(kind === 'issue' && { can: { write: !!one.viewerCanUpdate } }) }
}

export const readMilestones = async (gh, repo, options) => (await gh.read('milestones', { host: repo.host, repo: repo.slug }, options)).map(milestoneOf)

export async function readMilestone(gh, repo, number, options) {
  const { repository } = await gh.read('milestone', { ...where(repo), number: String(number) }, options)
  const one = there(repository.milestone, 'milestone of that number')
  const [issues, pulls] = [nodes(one.issues).map(issueOf), nodes(one.pullRequests).map(pullOf)]
  const open = [...issues, ...pulls].filter(({ state }) => state === 'open' || state === 'draft').length
  return { ...milestoneOf(one), issues, pulls, open, done: issues.length + pulls.length - open, more: one.issues.totalCount + one.pullRequests.totalCount - issues.length - pulls.length }
}

export const readChoices = async (gh, repo, options) => choicesOf(await gh.read('choices', where(repo), options))

// readBranches are the branches on GitHub, with the pull requests of each.
export async function readBranches(gh, repo, options) {
  const { repository } = await gh.read('branches', where(repo), options)
  return nodes(repository.refs).map(({ name, target, associatedPullRequests }) => ({
    name,
    sha: target?.oid ?? null,
    at: target?.committedDate ?? null,
    title: target?.messageHeadline ?? '',
    who: target?.author?.user?.login ?? null,
    pulls: nodes(associatedPullRequests).map(({ number, state }) => ({ number, state: state.toLowerCase() })),
  }))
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

// readDiff is the changes of a pull request: {files, cut}. GitHub gives no diff of a very large one, and the
// app takes 4 MB: then its files are read a hundred at a time, each with as much of its change as GitHub gives.
export async function readDiff(gh, repo, number, options) {
  try {
    const { text, cut } = await gh.read('pr-diff', { number: String(number) }, { raw: true, ...options })
    if (!cut) return { files: parseDiff(text), cut: false }
  } catch (error) {
    if (!/maximum|too large|too_large|HTTP 406/i.test(`${error.kind} ${error.detail}`)) throw error
  }
  const files = []
  for (let page = 1; page <= PAGES; page++) {
    const some = await gh.read('pr-files', { host: repo.host, repo: repo.slug, number: String(number), page: String(page) }, options)
    files.push(...some.map(patchOf))
    if (some.length < 100) return { files, cut: files.some((file) => file.cut) }
  }
  return { files, cut: true }
}

export async function readCommit(gh, repo, sha, options) {
  const { text, cut } = await gh.read('commit-diff', { host: repo.host, repo: repo.slug, sha }, { raw: true, ...options })
  return { files: parseDiff(text), cut }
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
