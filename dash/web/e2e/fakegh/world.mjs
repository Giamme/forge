// world.mjs: a GitHub of its own, for the stand-in gh: one invented repository (shop.mjs) that answers gh's
// commands as gh 2.89 writes them, and that changes when a command changes it. It reaches no network and uses
// nothing of Node, so the extension's own tests and its demo page run it too.
import { answer } from './graphql.mjs'

const HOST = 'github.com'
const nodesOf = (items, args = {}) => {
  const all = args.last ? items.slice(-args.last) : items
  const from = args.after ? Number(atob(args.after)) : 0
  const page = args.first ? all.slice(from, from + args.first) : all
  const end = from + page.length
  return { totalCount: items.length, nodes: page, pageInfo: { hasNextPage: end < all.length, endCursor: page.length ? btoa(String(end)) : null } }
}
const heads = (items, args) => (args.orderBy?.field === 'UPDATED_AT' ? [...items].sort((a, b) => b.at.localeCompare(a.at)) : items)

// ---- diffs

const filesIn = (diff) =>
  (diff ?? '').split(/^(?=diff --git )/m).filter(Boolean).map((text) => {
    const [, from, to] = /^diff --git a\/(.+) b\/(.+)$/m.exec(text)
    const body = text.slice(text.search(/^@@ /m) >= 0 ? text.search(/^@@ /m) : text.length)
    const count = (sign) => body.split('\n').filter((line) => line[0] === sign).length
    return { path: to, from, text, patch: body.trimEnd() || undefined, additions: count('+'), deletions: count('-'), status: /^new file/m.test(text) ? 'added' : /^deleted file/m.test(text) ? 'removed' : 'modified' }
  })

// hunkTo is the part of a diff that GitHub shows above a comment: its hunk down to the line.
function hunkTo(diff, { path, line, side = 'new' }) {
  const file = filesIn(diff).find((one) => one.path === path)
  let [out, old, now] = [[], 0, 0]
  for (const text of (file?.patch ?? '').split('\n')) {
    const at = /^@@ -(\d+)\S* \+(\d+)/.exec(text)
    if (at) {
      ;[out, old, now] = [[text], Number(at[1]), Number(at[2])]
      continue
    }
    out.push(text)
    if ((side === 'old' ? text[0] !== '+' && old : text[0] !== '-' && now) === line) return out.join('\n')
    if (text[0] !== '+') old++
    if (text[0] !== '-') now++
  }
  return out.join('\n')
}

// applied is a text with a file's part of a diff in it.
function applied(text, patch = '') {
  const lines = text.split('\n')
  const out = []
  let at = 0
  for (const line of patch.split('\n')) {
    const hunk = /^@@ -(\d+)(,0)?/.exec(line)
    if (hunk) {
      const start = Number(hunk[1]) - (hunk[2] ? 0 : 1)
      out.push(...lines.slice(at, start))
      at = start
    } else if (line[0] === '+') out.push(line.slice(1))
    else if (line[0] === '-') at++
    else if (line[0] === ' ') out.push(lines[at++])
  }
  return [...out, ...lines.slice(at)].join('\n')
}

// ---- the world

export class Failed extends Error {
  constructor(message, code = 1, stdout = '') {
    super(message)
    this.code = code
    this.stdout = stdout
  }
}

// What the real gh says when it cannot work at all.
const MODES = {
  'signed-out': ['To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.', 4],
  'no-repo': ['no git remotes found'],
  'no-git': ['failed to run git: fatal: not a git repository (or any of the parent directories): .git\n'],
  offline: ['error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com'],
  limit: ['gh: API rate limit exceeded for user ID 4242. (HTTP 403)'],
}

export class World {
  // data is what shop.mjs answers, or an earlier world's. skew (ms) lets a test go on in time.
  constructor(data, { now = () => Date.now() } = {}) {
    this.data = data
    this.clock = now
    this.changed = false
    data.skew ??= 0
    this.number()
  }

  // number gives each comment and each conversation the number GitHub knows it by.
  number() {
    const own = (comments) => comments.forEach((comment) => (comment.id ??= this.id()))
    for (const one of [...this.data.issues, ...this.data.pulls]) {
      own(one.comments)
      for (const { threads } of one.reviews ?? []) {
        for (const thread of threads) {
          thread.id ??= `PRRT_${this.id()}`
          own(thread.comments)
        }
      }
    }
  }

  now(iso = true) {
    const at = this.clock() + this.data.skew
    return iso ? new Date(at).toISOString().replace(/\.\d+Z$/, 'Z') : at
  }

  id() {
    return ++this.data.ids
  }

  // run answers {code, stdout, stderr} for a program and its arguments, as if it had been run in the project.
  run(program, args, stdin = '') {
    this.changed = false
    try {
      const mode = MODES[this.data.mode]
      if (mode && program === 'gh') throw new Failed(...mode)
      return { code: 0, stdout: (program === 'git' ? git(this, args) : gh(this, args, stdin)) ?? '', stderr: '' }
    } catch (error) {
      if (!(error instanceof Failed)) return { code: 1, stdout: '', stderr: `gh: ${error.message}\n` }
      return { code: error.code, stdout: error.stdout, stderr: `${error.message}\n` }
    }
  }

  // ---- finding

  get slug() {
    return `${this.data.repo.owner}/${this.data.repo.name}`
  }
  get url() {
    return `https://${HOST}/${this.slug}`
  }
  pull(number) {
    const one = this.data.pulls.find((pull) => pull.number === Number(number))
    if (!one) throw new Failed(`GraphQL: Could not resolve to a PullRequest with the number of ${number}. (repository.pullRequest)`)
    return one
  }
  issue(number) {
    const one = this.data.issues.find((issue) => issue.number === Number(number))
    if (!one) throw new Failed(`GraphQL: Could not resolve to an issue or pull request with the number of ${number}. (repository.issue)`)
    return one
  }
  local(wanted) {
    const one = this.data.local.find(({ name }) => name === wanted)
    if (!one) throw new Failed(`error: src refspec ${wanted} does not match any`)
    const pull = this.data.pulls.find(({ head }) => head === wanted)
    return { ...one, diff: one.diff ?? pull?.diff, commits: one.commits ?? pull?.commits }
  }
  any(number) {
    return this.data.issues.find((one) => one.number === Number(number)) ?? this.pull(number)
  }
  // files are the repository's as a commit or a branch has them: a path -> its text.
  files(ref) {
    const all = new Map()
    const add = (diff) => {
      for (const { path, from, status, patch } of filesIn(diff)) {
        const text = all.get(from) ?? ''
        if (from !== path || status === 'removed') all.delete(from)
        if (status !== 'removed') all.set(path, applied(text, patch))
      }
    }
    add(this.data.main)
    const pull = this.data.pulls.find(({ head, commits }) => head === ref || commits.some(({ sha }) => sha === ref))
    if (!pull) add([...this.data.branches, ...this.data.local].find(({ name, sha }) => name === ref || sha === ref)?.diff)
    for (const { sha, diff } of pull?.commits ?? []) {
      add(diff ?? pull.diff)
      if (sha === ref) break
    }
    return all
  }
  // picture is a picture of the repository as base64, as a commit has it.
  picture(path, ref) {
    const all = this.data.pictures[path] ?? []
    const pull = this.data.pulls.find(({ head, commits }) => head === ref || commits.at(-1)?.sha === ref)
    return (all.find(({ in: number }) => number === pull?.number) ?? all.find((one) => !one.in))?.content ?? null
  }
  milestone(wanted) {
    const one = this.data.milestones.find((milestone) => milestone.number === Number(wanted) || milestone.title === wanted)
    if (!one) throw new Failed(`failed to update: '${wanted}' not found`)
    return one
  }
  isPull = (one) => 'head' in one
  linkOf = (one) => `${this.url}/${this.isPull(one) ? 'pull' : 'issues'}/${one.number}`

  // ---- what its jobs do, by the clock

  // jobsOf are the jobs of a run as they stand now.
  jobsOf(run) {
    const [start, now] = [Date.parse(run.at), this.now(false)]
    const stop = run.cancelled ? Date.parse(run.cancelled) : Infinity
    return run.jobs.map(([name, wait, steps], n) => {
      let at = start + wait * 1000
      const began = at < Math.min(now, stop)
      let failed = false
      let cut = false
      const shown = steps.map(([title, seconds, log, { out = 'success', always = false } = {}], i) => {
        const base = { name: title, number: i + 1, log }
        if (failed && !always) return { ...base, status: 'completed', conclusion: 'skipped', at: null, to: null }
        const from = at
        const to = at + seconds * 1000
        if (from >= stop && !always) return { ...base, status: 'completed', conclusion: 'skipped', at: null, to: null }
        at = to
        if (from >= now) return { ...base, status: 'queued', conclusion: '', at: null, to: null }
        if (to > stop) {
          cut = true
          return { ...base, status: 'completed', conclusion: 'cancelled', at: from, to: stop }
        }
        if (to > now) return { ...base, status: 'in_progress', conclusion: '', at: from, to: null }
        if (out === 'failure') failed = true
        return { ...base, status: 'completed', conclusion: out, at: from, to }
      })
      const ended = shown.every(({ status }) => status === 'completed')
      return {
        id: run.id * 10 + n + (run.attempt ?? 0) * 1000000,
        name,
        status: ended ? 'completed' : began ? 'in_progress' : 'queued',
        conclusion: !ended ? '' : cut || !began ? 'cancelled' : failed ? 'failure' : 'success',
        from: began ? start + wait * 1000 : null,
        to: ended ? Math.min(at, stop) : null,
        steps: shown,
        run,
      }
    })
  }

  stateOf(run) {
    const jobs = this.jobsOf(run)
    const ended = jobs.every(({ status }) => status === 'completed')
    const bad = ['failure', 'cancelled'].find((one) => jobs.some(({ conclusion }) => conclusion === one))
    return { jobs, status: ended ? 'completed' : jobs.some(({ status }) => status === 'in_progress') ? 'in_progress' : 'queued', conclusion: ended ? (bad ?? 'success') : '', to: ended ? Math.max(...jobs.map(({ to }) => to)) : null }
  }

  runUrl = (run) => `${this.url}/actions/runs/${run.id}`
  iso = (ms) => (ms ? new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z') : null)

  // checksOf are the checks of a pull request's last commit: the jobs of its runs, and what others said of it.
  checksOf(pull) {
    const sha = pull.commits.at(-1)?.sha
    const last = new Map()
    for (const run of this.data.runs) if (run.sha === sha && run.event === 'pull_request' && !last.has(run.flow)) last.set(run.flow, run)
    const jobs = [...last.values()].flatMap((run) => this.jobsOf(run))
    return [
      ...jobs.map((job) => ({ __typename: 'CheckRun', name: job.name, workflowName: job.run.flow, status: job.status.toUpperCase(), conclusion: job.conclusion.toUpperCase(), startedAt: this.iso(job.from) ?? '0001-01-01T00:00:00Z', completedAt: this.iso(job.to) ?? '0001-01-01T00:00:00Z', detailsUrl: `${this.runUrl(job.run)}/job/${job.id}` })),
      ...(pull.statuses ?? []).map(({ context, state, url, at }) => ({ __typename: 'StatusContext', context, state, targetUrl: url, startedAt: at })),
    ]
  }

  rollup(pull) {
    const states = this.checksOf(pull).map((check) => check.conclusion || check.state || check.status)
    if (!states.length) return null
    if (states.some((state) => /FAILURE|CANCELLED|ERROR/.test(state))) return { state: 'FAILURE' }
    return { state: states.some((state) => /QUEUED|IN_PROGRESS|PENDING/.test(state)) ? 'PENDING' : 'SUCCESS' }
  }

  verdicts(pull) {
    const last = new Map()
    for (const review of pull.reviews) if (/APPROVED|CHANGES_REQUESTED/.test(review.state)) last.set(review.by, review)
    return [...last.values()]
  }

  decision(pull) {
    const states = this.verdicts(pull).map(({ state }) => state)
    return states.includes('CHANGES_REQUESTED') ? 'CHANGES_REQUESTED' : states.includes('APPROVED') ? 'APPROVED' : 'REVIEW_REQUIRED'
  }

  // ---- changing

  change() {
    this.changed = true
    this.number()
  }

  happened(one, type, more = {}) {
    one.at = this.now()
    ;(one.events ??= []).push({ type, by: this.data.me, at: this.now(), ...more })
    this.change()
  }

  // tick moves the world on: what merges by itself does so once its checks have passed.
  tick() {
    for (const pull of this.data.pulls) if (pull.auto && !pull.state && this.rollup(pull)?.state !== 'PENDING' && this.rollup(pull)?.state !== 'FAILURE') this.merge(pull)
  }

  merge(pull) {
    Object.assign(pull, { state: 'MERGED', closed: this.now(), mergedBy: this.data.me, auto: false })
    this.happened(pull, 'MergedEvent', { sha: this.sha() })
    for (const number of pull.closes) {
      const issue = this.data.issues.find((one) => one.number === number)
      if (issue && issue.state !== 'CLOSED') {
        Object.assign(issue, { state: 'CLOSED', reason: 'COMPLETED', closed: this.now() })
        this.happened(issue, 'ClosedEvent', { with: pull.number })
      }
    }
  }

  sha() {
    const n = this.id()
    return Array.from({ length: 40 }, (_, i) => '0123456789abcdef'[(n * (i + 3) + i * i) % 16]).join('')
  }
}

// ---- in GraphQL's words

const DECISIONS = (state) => ({ OPEN: 'OPEN', CLOSED: 'CLOSED', MERGED: 'MERGED' })[state ?? 'OPEN']

const personOf = (w, login) => {
  const person = w.data.people.find((one) => one.login === login)
  return login ? { __typename: person?.bot ? 'Bot' : 'User', login, name: person?.name ?? '' } : null
}
const labelsOf = (w, one) => one.labels.map((name) => w.data.labels.find((label) => label.name === name)).filter(Boolean).map(({ name, color, about }) => ({ name, color, description: about }))
const milestoneOf = (w, one) => {
  const own = one.milestone && w.data.milestones.find(({ number }) => number === one.milestone)
  return own ? { number: own.number, title: own.title, description: own.about, dueOn: own.due } : null
}
const likes = (all = {}) => Object.entries(all).map(([content, totalCount]) => ({ content, users: { totalCount } }))

function commentNode(w, comment, one, thread) {
  return {
    databaseId: comment.id,
    body: comment.body,
    createdAt: comment.at,
    url: `${w.linkOf(one)}#${thread ? 'discussion_r' : 'issuecomment-'}${comment.id}`,
    diffHunk: thread ? hunkTo(one.diff, thread) : '',
    isMinimized: !!comment.hidden,
    viewerDidAuthor: comment.by === w.data.me,
    author: personOf(w, comment.by),
    pullRequestReview: thread ? { id: thread.review } : null,
  }
}

const threadsOf = (pull) => pull.reviews.flatMap((review) => (review.threads ?? []).map((thread) => ({ ...thread, own: thread, review: reviewId(pull, review) })))
const reviewId = (pull, review) => `PRR_${pull.number}_${pull.reviews.indexOf(review)}`

function threadNode(w, thread, pull) {
  return {
    id: thread.id,
    isResolved: !!thread.done,
    isOutdated: !!thread.old,
    path: thread.path,
    line: thread.old ? null : thread.line,
    startLine: thread.old ? null : (thread.from ?? null),
    originalLine: thread.line,
    originalStartLine: thread.from ?? null,
    diffSide: thread.side === 'old' ? 'LEFT' : 'RIGHT',
    subjectType: 'LINE',
    viewerCanReply: true,
    viewerCanResolve: !thread.done,
    viewerCanUnresolve: !!thread.done,
    resolvedBy: personOf(w, thread.done),
    comments: (args) => nodesOf(thread.comments.map((comment) => commentNode(w, comment, pull, thread)), args),
  }
}

function eventNode(w, event, one) {
  const other = event.from && w.any(event.from)
  const source = other && { __typename: w.isPull(other) ? 'PullRequest' : 'Issue', number: other.number, title: other.title, url: w.linkOf(other), state: other.state ?? 'OPEN', isDraft: !!other.draft }
  const closer = event.with ? w.pull(event.with) : null
  const label = event.label && (w.data.labels.find(({ name }) => name === event.label) ?? { name: event.label, color: '888888' })
  return {
    __typename: event.type,
    createdAt: event.at,
    actor: personOf(w, event.by),
    label,
    assignee: personOf(w, event.who),
    requestedReviewer: personOf(w, event.who),
    milestoneTitle: event.milestone,
    previousTitle: event.before,
    currentTitle: event.after,
    previousRefName: event.before,
    currentRefName: event.after,
    mergeRefName: one.base ?? w.data.repo.base,
    commit: event.sha ? { oid: event.sha } : null,
    stateReason: event.reason ?? null,
    closer: closer && { __typename: 'PullRequest', number: closer.number, title: closer.title, url: w.linkOf(closer) },
    source,
    willCloseTarget: !!event.closes,
  }
}

const common = (w, one) => ({
  number: one.number,
  title: one.title,
  url: w.linkOf(one),
  body: one.body,
  state: DECISIONS(one.state),
  createdAt: one.created,
  updatedAt: one.at,
  closedAt: one.closed ?? null,
  viewerDidAuthor: one.by === w.data.me,
  author: personOf(w, one.by),
  labels: (args) => nodesOf(labelsOf(w, one), args),
  assignees: (args) => nodesOf(one.people.map((login) => personOf(w, login)), args),
  milestone: milestoneOf(w, one),
  timelineItems: (args) => nodesOf((one.events ?? []).map((event) => eventNode(w, event, one)), args),
})

function pullNode(w, pull) {
  const files = filesIn(pull.diff)
  const sum = (key) => files.reduce((all, file) => all + file[key], 0)
  const mine = w.data.repo.role !== 'READ'
  return {
    __typename: 'PullRequest',
    ...common(w, pull),
    isDraft: !!pull.draft,
    mergedAt: pull.state === 'MERGED' ? pull.closed : null,
    headRefName: pull.head,
    headRefOid: pull.commits.at(-1)?.sha ?? null,
    baseRefOid: w.data.branches.find(({ name }) => name === (pull.base ?? w.data.repo.base))?.sha ?? null,
    baseRefName: pull.base ?? w.data.repo.base,
    isCrossRepository: false,
    additions: sum('additions'),
    deletions: sum('deletions'),
    mergeable: pull.state ? 'UNKNOWN' : pull.conflict ? 'CONFLICTING' : 'MERGEABLE',
    reviewDecision: w.decision(pull),
    comments: { totalCount: pull.comments.length },
    reviewThreads: (args) => nodesOf(threadsOf(pull).map((thread) => threadNode(w, thread, pull)), args),
    reviewRequests: (args) => nodesOf(pull.asked.map((login) => ({ requestedReviewer: personOf(w, login) })), args),
    latestOpinionatedReviews: (args) => nodesOf(w.verdicts(pull).map(({ state, by }) => ({ state, author: personOf(w, by) })), args),
    closingIssuesReferences: (args) => nodesOf(pull.closes.map((number) => ({ number })), args),
    commits: (args) => nodesOf(pull.commits.map((_commit, i) => ({ commit: { statusCheckRollup: i === pull.commits.length - 1 ? w.rollup(pull) : null } })), args),
    autoMergeRequest: pull.auto ? { enabledAt: pull.at } : null,
    viewerCanUpdate: mine,
    viewerCanUpdateBranch: mine && !!pull.behind,
    isInMergeQueue: false,
    isMergeQueueEnabled: false,
    viewerMergeHeadlineText: `${pull.title} (#${pull.number})`,
    viewerMergeBodyText: pull.commits.map(({ title }) => `* ${title}`).join('\n'),
  }
}

function issueNode(w, issue) {
  const pulls = w.data.pulls.filter((pull) => pull.closes.includes(issue.number))
  return {
    __typename: 'Issue',
    ...common(w, issue),
    stateReason: issue.reason ?? null,
    comments: { totalCount: issue.comments.length },
    reactions: { totalCount: Object.values(issue.likes ?? {}).reduce((sum, n) => sum + n, 0) },
    closedByPullRequestsReferences: (args) => nodesOf(pulls.map((pull) => ({ number: pull.number, state: DECISIONS(pull.state) })), args),
    viewerCanUpdate: w.data.repo.role !== 'READ' || issue.by === w.data.me,
  }
}

const inStates = (items, states) => items.filter((one) => [states].flat().includes(DECISIONS(one.state)))

function rootOf(w) {
  const { data } = w
  const repository = {
    __typename: 'Repository',
    defaultBranchRef: { name: data.repo.base },
    pullRequests: (args) => nodesOf(heads(inStates(data.pulls, args.states), args).map((one) => pullNode(w, one)), args),
    issues: (args) => nodesOf(heads(inStates(data.issues, args.states), args).map((one) => issueNode(w, one)), args),
    milestones: (args) => nodesOf(data.milestones.filter(({ state }) => state.toUpperCase() === [args.states].flat()[0]).sort((a, b) => (a.due ?? '~').localeCompare(b.due ?? '~')).map((one) => ({ number: one.number, title: one.title, dueOn: one.due })), args),
    pullRequest: ({ number }) => pullNode(w, w.pull(number)),
    issue: ({ number }) => issueNode(w, w.issue(number)),
    milestone: ({ number }) => {
      const one = w.milestone(number)
      const of = (items) => items.filter(({ milestone }) => milestone === one.number)
      return { number: one.number, title: one.title, description: one.about, state: one.state.toUpperCase(), dueOn: one.due, url: `${w.url}/milestone/${one.number}`, createdAt: one.at, closedAt: one.closed ?? null, issues: (args) => nodesOf(of(data.issues).map((issue) => issueNode(w, issue)), args), pullRequests: (args) => nodesOf(of(data.pulls).map((pull) => pullNode(w, pull)), args) }
    },
    labels: (args) => nodesOf(data.labels.map(({ name, color, about }) => ({ name, color, description: about })), args),
    assignableUsers: (args) => nodesOf(data.people.filter(({ bot }) => !bot).map(({ login }) => personOf(w, login)), args),
    issueTemplates: data.templates.issues,
    pullRequestTemplates: data.templates.pulls,
    refs: (args) => nodesOf(branchesOf(w).map((branch) => ({ name: branch.name, target: { __typename: 'Commit', oid: branch.sha, committedDate: branch.at, messageHeadline: branch.title, author: { user: personOf(w, branch.by) } }, associatedPullRequests: (own) => nodesOf(data.pulls.filter(({ head }) => head === branch.name).map((pull) => ({ number: pull.number, state: DECISIONS(pull.state) })), own) })), args),
  }
  return {
    viewer: personOf(w, data.me),
    repository: ({ owner, name }) => {
      if (`${owner}/${name}` !== w.slug) throw new Failed(`gh: Could not resolve to a Repository with the name '${owner}/${name}'.`, 1, '{"data":{"repository":null}}')
      return repository
    },
    search: ({ query, first, after }) => {
      const found = search(w, query)
      return { issueCount: found.length, ...nodesOf(found.map((one) => (w.isPull(one) ? pullNode(w, one) : issueNode(w, one))), { first, after }) }
    },
    resolveReviewThread: ({ input }) => settle(w, input.threadId, data.me),
    unresolveReviewThread: ({ input }) => settle(w, input.threadId, null),
  }
}

function settle(w, id, by) {
  for (const pull of w.data.pulls) {
    for (const { own } of threadsOf(pull)) {
      if (own.id !== id) continue
      own.done = by
      pull.at = w.now()
      w.change()
      return { thread: { isResolved: !!by } }
    }
  }
  throw new Failed(`gh: Could not resolve to a node with the global id of '${id}'`)
}

// branchesOf are the branches on GitHub: those of the open pull requests, and the others that are there.
function branchesOf(w) {
  const own = w.data.pulls.filter(({ state, gone }) => state !== 'MERGED' && !gone).map((pull) => ({ name: pull.head, sha: pull.commits.at(-1).sha, at: pull.commits.at(-1).at, title: pull.commits.at(-1).title, by: pull.commits.at(-1).by }))
  return [...w.data.branches, ...own.filter(({ name }) => !w.data.branches.some((one) => one.name === name))].sort((a, b) => a.name.localeCompare(b.name))
}

// search finds what GitHub's own would, by the terms that matter here.
function search(w, query) {
  const terms = [...query.matchAll(/(-?)([a-z-]+):(?:"([^"]*)"|(\S+))/g)].map(([, not, key, quoted, value]) => ({ not: !!not, key, value: quoted ?? value }))
  const words = query.replace(/(-?)([a-z-]+):(?:"([^"]*)"|(\S+))/g, ' ').toLowerCase().replaceAll('"', ' ').split(/\s+/).filter(Boolean)
  const me = (value) => (value === '@me' ? w.data.me : value)
  const has = (one, { key, value }) => {
    if (key === 'repo') return value === w.slug
    if (key === 'is' || key === 'state') return { pr: w.isPull(one), issue: !w.isPull(one), open: !one.state, closed: !!one.state, merged: one.state === 'MERGED', draft: !!one.draft }[value] ?? true
    if (key === 'author') return one.by === me(value)
    if (key === 'assignee') return one.people.includes(me(value))
    if (key === 'review-requested') return (one.asked ?? []).includes(me(value))
    if (key === 'label') return one.labels.includes(value)
    if (key === 'milestone') return milestoneOf(w, one)?.title === value
    if (key === 'head') return one.head === value
    if (key === 'no') return { label: !one.labels.length, milestone: !one.milestone, assignee: !one.people.length }[value] ?? true
    return true
  }
  const text = (one) => [one.title, one.body, `#${one.number}`, String(one.number), ...one.comments.map(({ body }) => body)].join('\n').toLowerCase()
  return [...w.data.pulls, ...w.data.issues].filter((one) => terms.every((term) => has(one, term) !== term.not) && words.every((word) => text(one).includes(word))).sort((a, b) => b.at.localeCompare(a.at))
}

// ---- in the words of `gh pr view --json`

const arrayOf = (connection) => (typeof connection === 'function' ? connection({}) : connection).nodes

const talk = (w, one) => (comment) => {
  const { databaseId, author, ...node } = commentNode(w, comment, one)
  return { id: `IC_${databaseId}`, author: { login: author.login }, body: node.body, createdAt: node.createdAt, includesCreatedEdit: !!comment.edited, isMinimized: node.isMinimized, minimizedReason: '', reactionGroups: likes(comment.likes), url: node.url, viewerDidAuthor: node.viewerDidAuthor }
}

function viewOf(w, one) {
  const node = w.isPull(one) ? pullNode(w, one) : issueNode(w, one)
  const shared = { ...node, author: { login: one.by, name: node.author?.name ?? '', is_bot: node.author?.__typename === 'Bot' }, labels: arrayOf(node.labels), assignees: arrayOf(node.assignees).map(({ login, name }) => ({ login, name })), comments: one.comments.map(talk(w, one)), reactionGroups: likes(one.likes) }
  if (!w.isPull(one)) return { ...shared, stateReason: one.reason ?? '', isPinned: !!one.pinned, closedByPullRequestsReferences: arrayOf(node.closedByPullRequestsReferences).map(({ number }) => ({ number, url: `${w.url}/pull/${number}` })) }
  const review = (own) => ({ id: reviewId(one, own), author: { login: own.by }, body: own.body, submittedAt: own.at, state: own.state, commit: { oid: one.commits.at(-1).sha } })
  return {
    ...shared,
    files: filesIn(one.diff).map(({ path, additions, deletions }) => ({ path, additions, deletions })),
    changedFiles: filesIn(one.diff).length,
    reviews: one.reviews.map(review),
    latestReviews: [...new Map(one.reviews.map((own) => [own.by, review(own)])).values()],
    reviewRequests: one.asked.map((login) => ({ __typename: 'User', login })),
    commits: one.commits.map((commit) => ({ oid: commit.sha, messageHeadline: commit.title, messageBody: commit.text, committedDate: commit.at, authoredDate: commit.at, authors: [{ login: commit.by, name: personOf(w, commit.by)?.name, email: '' }] })),
    statusCheckRollup: w.checksOf(one),
    closingIssuesReferences: one.closes.map((number) => ({ number, url: `${w.url}/issues/${number}` })),
    headRepositoryOwner: { login: w.data.repo.owner },
    mergedBy: one.mergedBy ? { login: one.mergedBy } : null,
    mergeStateStatus: one.state ? 'UNKNOWN' : one.draft ? 'DRAFT' : one.conflict ? 'DIRTY' : one.behind ? 'BEHIND' : w.decision(one) !== 'APPROVED' ? 'BLOCKED' : /FAILURE|PENDING/.test(w.rollup(one)?.state) ? 'UNSTABLE' : 'CLEAN',
  }
}

const pickOf = (all, names) => {
  const out = {}
  for (const name of names.split(',')) {
    if (!(name in all)) throw new Failed(`Unknown JSON field: "${name}"`)
    out[name] = all[name]
  }
  return JSON.stringify(out)
}

const repoView = ({ data, slug, url }) => ({
  nameWithOwner: slug,
  url,
  description: data.repo.about,
  defaultBranchRef: { name: data.repo.base },
  viewerPermission: data.repo.role,
  isArchived: !!data.repo.archived,
  isPrivate: !!data.repo.hidden,
  hasIssuesEnabled: data.repo.issues !== false,
  squashMergeAllowed: data.repo.methods.includes('squash'),
  mergeCommitAllowed: data.repo.methods.includes('merge'),
  rebaseMergeAllowed: data.repo.methods.includes('rebase'),
  viewerDefaultMergeMethod: data.repo.method.toUpperCase(),
  deleteBranchOnMerge: !!data.repo.cleans,
})

// ---- gh's commands

// split reads gh's arguments: the words, and its flags with what follows them.
function split(args) {
  const [words, flags] = [[], {}]
  const alone = /^--(auto|squash|merge|rebase|undo|approve|request-changes|disable-auto|remove-milestone|failed|log|log-failed|all|debug|draft)$/
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (!arg.startsWith('-')) words.push(arg)
    else if (arg.includes('=') && arg.startsWith('--')) flags[arg.slice(2, arg.indexOf('='))] = arg.slice(arg.indexOf('=') + 1)
    else if (alone.test(arg)) flags[arg.slice(2)] = true
    else (flags[arg.replace(/^-+/, '')] ??= []).push(args[++i])
  }
  for (const [name, value] of Object.entries(flags)) if (Array.isArray(value) && !/^[fFH]$/.test(name)) flags[name] = value.at(-1)
  return { words, flags }
}

const names = (text) => (text ?? '').split(',').filter(Boolean)

function gh(w, args, stdin) {
  const { words, flags } = split(args)
  const [noun, verb, what] = words
  w.tick()
  if (noun === 'auth') return `${HOST}\n  ✓ Logged in to ${HOST} account ${w.data.me} (keyring)\n`
  if (noun === 'api') return api(w, words.slice(1), flags, stdin)
  const command = COMMANDS[`${noun} ${verb}`]
  if (!command) throw new Failed(`unknown command "${verb}" for "gh ${noun}"`)
  return command(w, { what, flags, stdin, isPull: noun === 'pr' })
}

const of = (w, isPull, number) => (isPull ? w.pull(number) : w.issue(number))
const body = (flags, stdin) => (flags['body-file'] === '-' ? stdin : (flags.body ?? ''))
const signOf = (w, one) => `${w.slug}#${one.number} (${one.title})`

function talkOn(w, one, text) {
  const comment = { by: w.data.me, at: w.now(), body: text }
  one.comments.push(comment)
  one.at = w.now()
  w.change()
  return `${commentNode(w, comment, one).url}\n`
}

function begin(w, one) {
  const number = w.data.next++
  const made = { number, by: w.data.me, created: w.now(), at: w.now(), labels: [], people: [], milestone: null, comments: [], events: [], ...one }
  ;(w.isPull(made) ? w.data.pulls : w.data.issues).unshift(made)
  w.change()
  return `${w.linkOf(made)}\n`
}

function edit(w, { what, flags, stdin, isPull }) {
  const one = of(w, isPull, what)
  const me = (login) => (login === '@me' ? w.data.me : login)
  if (flags.title !== undefined) {
    w.happened(one, 'RenamedTitleEvent', { before: one.title, after: flags.title })
    one.title = flags.title
  }
  if (flags['body-file']) one.body = stdin
  if (flags.base) {
    w.happened(one, 'BaseRefChangedEvent', { before: one.base ?? w.data.repo.base, after: flags.base })
    one.base = flags.base
  }
  for (const label of names(flags['add-label'])) {
    if (!w.data.labels.some(({ name }) => name === label)) throw new Failed(`failed to update ${w.linkOf(one)}: '${label}' not found\nfailed to update 1 ${isPull ? 'pull request' : 'issue'}`)
    if (one.labels.includes(label)) continue
    one.labels.push(label)
    w.happened(one, 'LabeledEvent', { label })
  }
  for (const label of names(flags['remove-label'])) {
    one.labels = one.labels.filter((name) => name !== label)
    w.happened(one, 'UnlabeledEvent', { label })
  }
  for (const login of names(flags['add-assignee']).map(me)) {
    if (one.people.includes(login)) continue
    one.people.push(login)
    w.happened(one, 'AssignedEvent', { who: login })
  }
  for (const login of names(flags['remove-assignee']).map(me)) {
    one.people = one.people.filter((name) => name !== login)
    w.happened(one, 'UnassignedEvent', { who: login })
  }
  for (const login of names(flags['add-reviewer'])) {
    if (one.asked.includes(login)) continue
    one.asked.push(login)
    w.happened(one, 'ReviewRequestedEvent', { who: login })
  }
  if (flags['remove-reviewer']) one.asked = one.asked.filter((login) => !names(flags['remove-reviewer']).includes(login))
  if (flags.milestone) {
    const milestone = w.milestone(flags.milestone)
    one.milestone = milestone.number
    w.happened(one, 'MilestonedEvent', { milestone: milestone.title })
  }
  if (flags['remove-milestone']) {
    w.happened(one, 'DemilestonedEvent', { milestone: milestoneOf(w, one)?.title ?? '' })
    one.milestone = null
  }
  one.at = w.now()
  w.change()
  return `${w.linkOf(one)}\n`
}

function reopen(w, { what, isPull }) {
  const one = of(w, isPull, what)
  Object.assign(one, { state: undefined, reason: undefined, closed: null })
  w.happened(one, 'ReopenedEvent')
  return ''
}

function close(w, { what, flags, isPull }) {
  const one = of(w, isPull, what)
  if (one.state) return ''
  if (flags.comment) talkOn(w, one, flags.comment)
  const reason = flags.reason === 'not planned' ? 'NOT_PLANNED' : isPull ? undefined : 'COMPLETED'
  Object.assign(one, { state: 'CLOSED', reason, closed: w.now() })
  w.happened(one, 'ClosedEvent', { reason })
  return ''
}

const COMMANDS = {
  'repo view': (w, { flags }) => pickOf(repoView(w), flags.json),
  'pr view': (w, { what, flags }) => pickOf(viewOf(w, w.pull(what)), flags.json),
  'issue view': (w, { what, flags }) => pickOf(viewOf(w, w.data.pulls.find(({ number }) => number === Number(what)) ?? w.issue(what)), flags.json), // gh answers for a pull request too
  'pr diff': (w, { what }) => {
    const pull = w.pull(what)
    if (pull.huge) throw new Failed("could not find pull request diff: HTTP 406: Sorry, the diff exceeded the maximum number of lines (20000) (https://api.github.com/repos/x/pulls/1)\nPullRequest.diff too_large")
    return pull.diff
  },
  'pr create': (w, { flags, stdin }) => {
    const head = flags.head
    const there = w.data.pulls.find((pull) => pull.head === head && !pull.state)
    if (there) throw new Failed(`a pull request for branch "${head}" into branch "${there.base ?? w.data.repo.base}" already exists:\n${w.linkOf(there)}`)
    const branch = branchesOf(w).find(({ name }) => name === head)
    if (!branch) throw new Failed(`pull request create failed: GraphQL: Head sha can't be blank, Base sha can't be blank, No commits between ${w.data.repo.base} and ${head}, Head ref must be a branch (createPullRequest)`)
    const words = body(flags, stdin)
    const closes = [...words.matchAll(/(?:closes|fixes|resolves) #(\d+)/gi)].map((m) => Number(m[1]))
    return begin(w, { title: flags.title, body: words, head, base: flags.base ?? w.data.repo.base, draft: flags.draft === 'true' || flags.draft === true, asked: [], closes, reviews: [], statuses: [], commits: commitsOf(branch).map((one) => ({ text: '', by: branch.by, ...one })), diff: branch.diff ?? '' })
  },
  'pr merge': (w, { what, flags }) => {
    const pull = w.pull(what)
    if (flags['disable-auto']) return ((pull.auto = false), w.change(), '')
    if (flags.auto) return ((pull.auto = true), w.change(), '')
    if (pull.conflict) throw new Failed(`X Pull request ${signOf(w, pull)} is not mergeable: the merge commit cannot be cleanly created.\nTo have the pull request merged after all the requirements have been met, add the \`--auto\` flag.`)
    if (flags['match-head-commit'] && flags['match-head-commit'] !== pull.commits.at(-1).sha) throw new Failed('GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)')
    w.merge(pull)
    return ''
  },
  'pr ready': (w, { what, flags }) => {
    const pull = w.pull(what)
    pull.draft = !!flags.undo
    w.happened(pull, flags.undo ? 'ConvertToDraftEvent' : 'ReadyForReviewEvent')
    return ''
  },
  'pr update-branch': (w, { what }) => ((w.pull(what).behind = false), w.change(), '✓ PR branch updated\n'),
  'pr review': (w, { what, flags, stdin }) => {
    review(w, w.pull(what), { state: flags.approve ? 'APPROVED' : flags['request-changes'] ? 'CHANGES_REQUESTED' : 'COMMENTED', body: body(flags, stdin), comments: [] })
    return ''
  },
  'pr edit': edit,
  'issue edit': edit,
  'pr close': close,
  'issue close': close,
  'pr reopen': reopen,
  'issue reopen': reopen,
  'pr comment': (w, { what, flags, stdin }) => talkOn(w, w.pull(what), body(flags, stdin)),
  'issue comment': (w, { what, flags, stdin }) => talkOn(w, w.issue(what), body(flags, stdin)),
  'issue pin': (w, { what }) => ((w.issue(what).pinned = true), w.happened(w.issue(what), 'PinnedEvent'), ''),
  'issue unpin': (w, { what }) => ((w.issue(what).pinned = false), w.happened(w.issue(what), 'UnpinnedEvent'), ''),
  'issue create': (w, { flags, stdin }) => {
    const labels = names(flags.label)
    const unknown = labels.find((label) => !w.data.labels.some(({ name }) => name === label))
    if (unknown) throw new Failed(`could not add label: '${unknown}' not found`)
    return begin(w, { title: flags.title, body: body(flags, stdin), labels, people: names(flags.assignee).map((login) => (login === '@me' ? w.data.me : login)), milestone: flags.milestone ? w.milestone(flags.milestone).number : null })
  },
  'label create': (w, { what, flags }) => {
    if (w.data.labels.some(({ name }) => name === what)) throw new Failed(`label with name "${what}" already exists; use \`--force\` to update its color and description`)
    w.data.labels.push({ name: what, color: flags.color, about: flags.description ?? '' })
    w.change()
    return ''
  },
  'label list': (w) => JSON.stringify(w.data.labels.map(({ name, color, about }) => ({ name, color, description: about }))),
  'run view': (w, { what, flags }) => (flags.job ? logOf(w, flags.job, { failed: !!flags['log-failed'] }) : JSON.stringify({ databaseId: Number(what) })),
}

function review(w, pull, { state, body: words, comments }) {
  if (state !== 'COMMENTED' && pull.by === w.data.me) throw new Failed(`failed to create review: GraphQL: Review Can not ${state === 'APPROVED' ? 'approve' : 'request changes on'} your own pull request (addPullRequestReview)`)
  const threads = comments.map(({ path, line, side, start_line: from, body: text }) => ({ path, line, from, side: side === 'LEFT' ? 'old' : 'new', comments: [{ by: w.data.me, at: w.now(), body: text }] }))
  pull.reviews.push({ by: w.data.me, at: w.now(), body: words, state, threads })
  pull.asked = pull.asked.filter((login) => login !== w.data.me)
  pull.at = w.now()
  w.change()
}

// logOf is a job's log, or that of its failed steps, as gh writes it: the job, the step and the time first.
function logOf(w, id, { failed }) {
  for (const run of w.data.runs) {
    for (const job of w.jobsOf(run)) {
      if (String(job.id) !== String(id)) continue
      if (job.status !== 'completed') throw new Failed(`job ${id} is still in progress; logs will be available when it is complete`)
      const fill = (line) => line.replace('{job}', job.name).replace('{sha}', run.sha.slice(0, 7)).replace('{title}', run.title)
      return job.steps
        .filter(({ conclusion, at }) => at && (!failed || conclusion === 'failure'))
        .flatMap((step) => step.log.map((line, i) => `${job.name}\t${step.name}\t${new Date(step.at + ((step.to - step.at) * i) / Math.max(1, step.log.length)).toISOString().replace('Z', '0000Z')} ${fill(line)}`))
        .join('\n')
        .concat('\n')
    }
  }
  throw new Failed(`HTTP 404: Not Found (https://api.github.com/repos/${w.slug}/actions/jobs/${id})`)
}

// ---- gh api

function api(w, [path], flags, stdin) {
  if (path === 'graphql') {
    const variables = {}
    for (const pair of [...(flags.f ?? []), ...(flags.F ?? [])]) variables[pair.slice(0, pair.indexOf('='))] = pair.slice(pair.indexOf('=') + 1)
    for (const pair of flags.F ?? []) {
      const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]
      variables[name] = value === 'null' ? null : /^-?\d+$/.test(value) ? Number(value) : value
    }
    const { query, ...own } = variables
    return JSON.stringify({ data: answer(query, own, rootOf(w)) })
  }
  const method = flags.method ?? 'GET'
  const [, slug, rest] = /^repos\/([^/]+\/[^/]+)\/([^?]*)/.exec(path) ?? []
  const missing = () => new Failed('gh: Not Found (HTTP 404)', 1, '{"message":"Not Found","status":"404"}')
  if (slug !== w.slug) throw missing()
  const read = method === 'GET' ? null : flags.input === '-' ? JSON.parse(stdin) : { body: stdin }
  for (const [kind, pattern, does] of ROUTES) {
    const at = kind === method && pattern.exec(rest)
    if (at) return does(w, at.slice(1).map(decodeURIComponent), { read, flags, page: Number(/[?&]page=(\d+)/.exec(path)?.[1] ?? 1), ref: decodeURIComponent(/[?&]ref=([^&]+)/.exec(path)?.[1] ?? 'main') }) ?? ''
  }
  throw missing()
}

// commitsOf are those of a branch without a pull request, the oldest first.
const commitsOf = (branch) => branch.commits ?? [branch]
const milestoneRest = (w) => (one) => {
  const of = [...w.data.issues, ...w.data.pulls].filter(({ milestone }) => milestone === one.number)
  return { number: one.number, title: one.title, description: one.about, state: one.state, due_on: one.due, updated_at: one.at, closed_at: one.closed ?? null, html_url: `${w.url}/milestone/${one.number}`, open_issues: of.filter(({ state }) => !state).length, closed_issues: of.filter(({ state }) => state).length }
}
const fileRest = ({ path, from, status, additions, deletions, patch }) => ({ filename: path, previous_filename: from === path ? undefined : from, status, additions, deletions, patch })

const findComment = (w, id) => {
  for (const one of [...w.data.pulls, ...w.data.issues]) {
    for (const list of [one.comments, ...(one.reviews ?? []).flatMap(({ threads }) => threads.map(({ comments }) => comments))]) {
      const at = list.findIndex((comment) => comment.id === Number(id))
      if (at >= 0) return { one, list, at }
    }
  }
  throw new Failed('gh: Not Found (HTTP 404)', 1, '{"message":"Not Found","status":"404"}')
}

const ROUTES = [
  ['GET', /^milestones$/, (w) => JSON.stringify(w.data.milestones.map(milestoneRest(w)))],
  ['POST', /^milestones$/, (w, _at, { read }) => {
    const number = Math.max(...w.data.milestones.map((one) => one.number)) + 1
    const made = { number, title: read.title, about: read.description ?? '', state: 'open', due: read.due_on ?? null, at: w.now() }
    w.data.milestones.push(made)
    w.change()
    return JSON.stringify(milestoneRest(w)(made))
  }],
  ['PATCH', /^milestones\/(\d+)$/, (w, [number], { read }) => {
    const one = w.milestone(number)
    for (const [name, own] of Object.entries({ title: 'title', description: 'about', state: 'state', due_on: 'due' })) if (name in read) one[own] = read[name]
    one.at = w.now()
    w.change()
    return JSON.stringify(milestoneRest(w)(one))
  }],
  ['GET', /^pulls\/(\d+)\/files$/, (w, [number], { page }) => JSON.stringify(filesIn(w.pull(number).diff).slice((page - 1) * 100, page * 100).map(fileRest))],
  ['GET', /^commits\/([0-9a-f]{40})$/, (w, [sha]) => {
    for (const pull of w.data.pulls) for (const commit of pull.commits) if (commit.sha === sha) return commit.diff ?? pull.diff
    throw new Failed(`gh: No commit found for SHA: ${sha} (HTTP 422)`)
  }],
  ['GET', /^contents\/(.+)$/, (w, [path], { ref, flags }) => {
    const picture = w.picture(path, ref)
    const text = w.files(ref).get(path)
    if (!picture && text === undefined) throw new Failed('gh: Not Found (HTTP 404)', 1, '{"message":"Not Found","status":"404"}')
    if ([flags.H].flat().some((head) => /raw/.test(head))) return text ?? '\ufffdPNG'
    const content = picture ?? btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    return JSON.stringify({ type: 'file', name: path.split('/').at(-1), path, size: atob(content).length, encoding: 'base64', content: `${content.replace(/.{60}/g, '$&\n')}\n` })
  }],
  // The texts as GitHub draws them, for the signed addresses of their pictures.
  ['GET', /^(issues|pulls)\/(\d+)(?:\/(comments|reviews))?$/, (w, [, number, list]) => {
    const one = w.any(number)
    const drawn = ({ body }) => ({ body_html: (body ?? '').replaceAll(/https:\/\/github\.com\/user-attachments\/assets\/([0-9a-f-]{36})/g, 'https://private-user-images.githubusercontent.com/1/$1.png?jwt=e30.e30.e30') })
    return JSON.stringify(list ? (list === 'reviews' ? (one.reviews ?? []) : one.comments).map(drawn) : drawn(one))
  }],
  ['GET', /^compare\/(.+)\.\.\.(.+)$/, (w, [base, head]) => {
    const pull = w.data.pulls.find((one) => one.head === head)
    const branch = branchesOf(w).find(({ name }) => name === head)
    if (!branch || !branchesOf(w).some(({ name }) => name === base)) throw new Failed('gh: Not Found (HTTP 404)')
    const commits = pull ? pull.commits : commitsOf(branch)
    return JSON.stringify({ ahead_by: commits.length, behind_by: 0, commits: commits.map(({ sha, title, text, at }) => ({ sha, commit: { message: [title, text].filter(Boolean).join('\n\n'), committer: { date: at } } })), files: filesIn(pull?.diff ?? branch.diff).map(fileRest) })
  }],
  ['POST', /^pulls\/(\d+)\/reviews$/, (w, [number], { read }) => {
    review(w, w.pull(number), { state: { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', COMMENT: 'COMMENTED' }[read.event], body: read.body, comments: read.comments ?? [] })
    return '{}'
  }],
  ['POST', /^pulls\/(\d+)\/comments\/(\d+)\/replies$/, (w, [number, id], { read }) => {
    const { one, list } = findComment(w, id)
    list.push({ by: w.data.me, at: w.now(), body: read.body })
    one.at = w.now()
    w.change()
    return JSON.stringify({ number: Number(number) })
  }],
  ['PATCH', /^(?:issues|pulls)\/comments\/(\d+)$/, (w, [id], { read }) => {
    const { list, at } = findComment(w, id)
    Object.assign(list[at], { body: read.body, edited: true })
    w.change()
    return '{}'
  }],
  ['DELETE', /^(?:issues|pulls)\/comments\/(\d+)$/, (w, [id]) => {
    const { list, at } = findComment(w, id)
    list.splice(at, 1)
    w.change()
  }],
  ['DELETE', /^git\/refs\/heads\/(.+)$/, (w, [name]) => {
    const pull = w.data.pulls.find(({ head }) => head === name)
    if (pull) {
      pull.gone = true
      w.happened(pull, 'HeadRefDeletedEvent')
    }
    w.data.branches = w.data.branches.filter((branch) => branch.name !== name)
    w.change()
  }],
]

// ---- git, for what the project's own folder has

function git(w, args) {
  const [, base, branch] = /^(?:origin\/)?(.+?)\.\.\.?(.+)$/.exec(args.at(-1)) ?? []
  if (args[0] === 'diff' && base) return w.local(branch).diff ?? ''
  if (args[0] === 'log' && base) return commitsOf(w.local(branch)).map(({ sha, at, title, text }) => ['\x1e' + sha, at, title, text ?? ''].join('\x1f')).reverse().join('\n')
  if (args[0] === 'for-each-ref') return w.data.local.map(({ name, sha, at, upstream, title, here }) => [here ? '*' : ' ', name, sha, at, upstream ?? '', title].join('\t')).join('\n').concat('\n')
  if (args[0] === 'push') {
    const branch = w.local(args.at(-1))
    branch.upstream = `origin/${branch.name}`
    w.data.branches = [...w.data.branches.filter(({ name }) => name !== branch.name), { ...branch, by: w.data.me }]
    w.change()
    return `branch '${branch.name}' set up to track 'origin/${branch.name}'.\n`
  }
  throw new Failed(`git: '${args[0]}' is not known to the stand-in`)
}
