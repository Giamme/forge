// world.mjs: a GitHub of its own, for the stand-in gh: one invented repository (shop.mjs) that answers gh's
// commands as gh 2.89 writes them, with a terminal's codes as from 2.97 on (guarded), and that changes when a command
// changes it. It reaches no network and uses nothing of Node, so the extension's own tests and its demo page run it too.
import { ACTION_COMMANDS, ACTION_ROUTES, jobsOf, notesOf, stateOf, suiteOf } from './actions.mjs'
import { Failed } from './failed.mjs'
import { answer } from './graphql.mjs'
import { jq } from './jq.mjs'

const HOST = 'github.com'
// nodesOf is a page of a list as GitHub gives it: a hundred at most, and none without saying how many.
const nodesOf = (items, { first, last, after, before }, shape = (one) => one) => {
  if (!first && !last) throw new Failed('gh: You must provide a `first` or `last` value to properly paginate the connection.')
  if ((first ?? last) > 100) throw new Failed(`gh: Requesting ${first ?? last} records on the connection exceeds the \`first\` limit of 100 records.`)
  let [from, to] = [after ? Number(atob(after)) : 0, before ? Number(atob(before)) : items.length]
  if (first) to = Math.min(to, from + first)
  else from = Math.max(from, to - last)
  const page = items.slice(from, to).map(shape)
  return { totalCount: items.length, nodes: page, pageInfo: { hasNextPage: to < items.length, endCursor: page.length ? btoa(String(to)) : null, hasPreviousPage: from > 0, startCursor: page.length ? btoa(String(from)) : null } }
}
const heads = (items, args) => (args.orderBy?.field === 'UPDATED_AT' ? [...items].sort((a, b) => b.at.localeCompare(a.at)) : items)

// ---- diffs

// plain is a name as git writes it when it holds more than plain letters: "caf\\303\\251.txt".
const plain = (name) => (name[0] === '"' ? decodeURIComponent(name.slice(1, -1).replace(/%/g, '%25').replace(/\\([0-7]{3})/g, (_all, octal) => `%${parseInt(octal, 8).toString(16).padStart(2, '0')}`).replace(/\\(.)/g, '$1')) : name)

const filesIn = (diff) =>
  (diff ?? '').split(/^(?=diff --git )/m).filter(Boolean).map((text) => {
    const [, from, to] = /^diff --git ("a\/(?:[^"\\]|\\.)*"|a\/.+) ("b\/(?:[^"\\]|\\.)*"|b\/.+)$/m.exec(text)
    const body = text.slice(text.search(/^@@ /m) >= 0 ? text.search(/^@@ /m) : text.length)
    const count = (sign) => body.split('\n').filter((line) => line[0] === sign).length
    const status = /^new file/m.test(text) ? 'added' : /^deleted file/m.test(text) ? 'removed' : /^rename from/m.test(text) ? 'renamed' : 'modified'
    return { path: plain(to).slice(2), from: plain(from).slice(2), text, patch: body.trimEnd() || undefined, additions: count('+'), deletions: count('-'), status }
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

// hunksOf are the pieces of a file's diff, each with the numbers of its lines as they were (LEFT) and are (RIGHT).
function hunksOf(diff, path) {
  const { patch } = filesIn(diff).find((one) => one.path === path) ?? {}
  const hunks = []
  let [old, now] = [0, 0]
  for (const text of patch?.split('\n') ?? []) {
    const at = /^@@ -(\d+)\S* \+(\d+)/.exec(text)
    if (at) {
      ;[old, now] = [Number(at[1]), Number(at[2])]
      hunks.push({ LEFT: new Set(), RIGHT: new Set() })
    } else {
      if (/^[ -]/.test(text)) hunks.at(-1).LEFT.add(old++)
      if (/^[ +]/.test(text)) hunks.at(-1).RIGHT.add(now++)
    }
  }
  return hunks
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

// What the real gh says when it cannot work at all.
const MODES = {
  'signed-out': ['To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.', 4],
  'no-repo': ['no git remotes found'],
  'no-git': ['failed to run git: fatal: not a git repository (or any of the parent directories): .git\n'],
  offline: ['error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com'],
  limit: ['gh: API rate limit exceeded for user ID 4242. (HTTP 403)'],
  hidden: ["gh: Could not resolve to a Repository with the name 'lantern/shop'."],
  sso: ['gh: Resource protected by organization SAML enforcement. You must grant your OAuth token access to this organization.\nAuthorize in your web browser: https://github.com/orgs/lantern/sso?authorization_request=A1B2'],
  busy: ["gh: We couldn't respond to your request in time. Sorry about that. Please try resubmitting your request. (HTTP 502)"],
}
// What gh 2.23, the one of Debian 12, does not know yet. All else works as in a newer one.
const LATER = [
  [/^pr update-branch /, 'unknown command "update-branch" for "gh pr"\n\nUsage:  gh pr <command> [flags]'],
  [/^(run|cache) delete /, 'unknown command "delete"\n\nUsage:  gh <command> [flags]'],
  [/^run cancel .*--force/, 'unknown flag: --force\n\nUsage:  gh run cancel <run-id> [flags]'],
  [/ --remove-milestone/, 'unknown flag: --remove-milestone\n\nUsage:  gh issue edit {<numbers> | <urls>} [flags]'],
  [/ --json \S*(baseRefOid|closingIssuesReferences|stateReason|isPinned)/, 'Unknown JSON field: "baseRefOid"'],
  [/ --allow-escape-sequences/, 'unknown flag: --allow-escape-sequences\n\nUsage:  gh api <endpoint> [flags]'],
]
// failing is how a command ends in a mode, or nothing. In "too much" GitHub is in time only for ten things at once.
function failing(mode, args) {
  if (mode === 'old') return LATER.find(([pattern]) => pattern.test(args.join(' ')))?.slice(1)
  if (mode === 'too much') return args.some((arg) => Number(/^size=(\d+)$/.exec(arg)?.[1]) > 10) ? MODES.busy : null
  return MODES[mode]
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
      const wrong = program === 'gh' && failing(this.data.mode, args)
      if (wrong) throw new Failed(...wrong)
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

  jobsOf = (run) => jobsOf(this, run)
  stateOf = (run) => stateOf(this, run)

  runUrl = (run) => `${this.url}/actions/runs/${run.id}`
  iso = (ms) => (ms ? new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z') : null)

  // checksOf are the checks of a pull request's last commit: the jobs of its runs, and what others said of it.
  checksOf(pull) {
    const sha = pull.commits.at(-1)?.sha
    const last = new Map()
    for (const run of this.data.runs) if (run.sha === sha && run.event === 'pull_request' && !last.has(run.flow)) last.set(run.flow, run)
    const jobs = [...last.values()].flatMap((run) => this.jobsOf(run))
    const needs = (name) => this.rulesOf(pull).checks.includes(name)
    return [
      ...jobs.map((job) => ({ __typename: 'CheckRun', name: job.name, status: job.status.toUpperCase(), conclusion: job.conclusion?.toUpperCase() ?? null, startedAt: this.iso(job.from), completedAt: this.iso(job.to), detailsUrl: `${this.runUrl(job.run)}/job/${job.id}`, isRequired: needs(job.name), checkSuite: { workflowRun: { workflow: { name: job.run.flow } } } })),
      ...(pull.statuses ?? []).map(({ context, state, url, at }) => ({ __typename: 'StatusContext', context, state, targetUrl: url, createdAt: at, isRequired: needs(context) })),
    ]
  }
  // rules are what a branch wants before it takes a pull request: {approvals, checks, threads, ways, strict}.
  rules = (base) => ({ approvals: 0, checks: [], threads: false, ways: null, strict: true, ...this.data.repo.rules?.[base] })
  rulesOf = (pull) => this.rules(pull.base ?? this.data.repo.base)

  // unsure says that GitHub has not looked for conflicts yet since its branch or its base has moved: it takes a moment.
  unsure = (pull) => pull.unsure > this.now(false)
  // standing says whether GitHub would merge a pull request now, in its own words.
  standing(pull, { sure = !this.unsure(pull) } = {}) {
    if (pull.state || !sure) return 'UNKNOWN'
    if (pull.draft) return 'DRAFT'
    if (pull.conflict) return 'DIRTY'
    const { checks, threads, strict } = this.rulesOf(pull)
    if (pull.behind && strict) return 'BEHIND'
    const passed = this.checksOf(pull).filter((check) => /SUCCESS|SKIPPED|NEUTRAL/.test(check.conclusion ?? check.state)).map((check) => check.name ?? check.context)
    if (/REVIEW_REQUIRED|CHANGES_REQUESTED/.test(this.decision(pull)) || !checks.every((name) => passed.includes(name)) || (threads && pull.reviews.some((review) => review.threads?.some(({ done }) => !done)))) return 'BLOCKED'
    return /FAILURE|PENDING/.test(this.rollup(pull)?.state) ? 'UNSTABLE' : 'CLEAN'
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
    if (states.includes('CHANGES_REQUESTED')) return 'CHANGES_REQUESTED'
    const { approvals } = this.rulesOf(pull)
    if (states.filter((state) => state === 'APPROVED').length < approvals) return 'REVIEW_REQUIRED'
    return states.length ? 'APPROVED' : null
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

  // later has a pull request's branch brought up to date, which GitHub does a moment after it said yes.
  later(pull) {
    pull.due = this.now(false) + 1200
    this.change()
  }
  update(pull) {
    const title = `Merge branch '${pull.base ?? this.data.repo.base}' into ${pull.head}`
    pull.commits.push({ sha: this.sha(), title, text: '', at: this.now(), by: this.data.me, diff: '' })
    Object.assign(pull, { due: null, behind: false, at: this.now(), unsure: this.now(false) + 1500 })
    this.data.runs.unshift({ id: 9100 + this.data.runs.length, flow: 'Tests', title, branch: pull.head, sha: pull.commits.at(-1).sha, event: 'pull_request', by: this.data.me, at: this.now(), jobs: { of: 'tests' } })
    this.change()
  }

  // tick moves the world on: a branch is up to date, and what merges by itself does so once nothing holds it back.
  tick() {
    for (const pull of this.data.pulls) if (pull.due && pull.due <= this.now(false)) this.update(pull)
    for (const pull of this.data.pulls) if (pull.auto && AT_ONCE.test(this.standing(pull))) this.merge(pull)
  }

  merge(pull) {
    const [sha, base] = [this.sha(), pull.base ?? this.data.repo.base]
    Object.assign(pull, { state: 'MERGED', closed: this.now(), mergedBy: this.data.me, auto: false })
    this.happened(pull, 'MergedEvent', { sha })
    // GitHub's branch moves, and the project's own folder knows nothing of it before somebody pulls.
    this.data.branches = this.data.branches.map((one) => (one.name === base ? { ...one, sha, at: this.now(), title: `${pull.title} (#${pull.number})` } : one))
    this.data.away = [...(this.data.away ?? []), sha]
    for (const number of pull.closes) {
      const issue = this.data.issues.find((one) => one.number === number)
      if (issue && issue.state !== 'CLOSED') {
        Object.assign(issue, { state: 'CLOSED', reason: 'COMPLETED', closed: this.now() })
        this.happened(issue, 'ClosedEvent', { with: pull.number })
      }
    }
  }

  // pulls is what `git pull` does in the project's folder: the branch that is checked out is where GitHub's is.
  pulls() {
    this.data.away = []
    this.data.local = this.data.local.map((one) => (one.here ? { ...one, sha: this.data.branches.find(({ name }) => name === one.name)?.sha ?? one.sha } : one))
  }

  sha() {
    const n = this.id()
    return Array.from({ length: 40 }, (_, i) => '0123456789abcdef'[(n * (i + 3) + i * i) % 16]).join('')
  }
}

// ---- in GraphQL's words

const DECISIONS = (state) => ({ OPEN: 'OPEN', CLOSED: 'CLOSED', MERGED: 'MERGED' })[state ?? 'OPEN']

// personOf is a person, an app or, by a name that begins with @, a team. One who left GitHub is nobody.
const personOf = (w, login) => {
  if (login?.[0] === '@') return { __typename: 'Team', slug: login.slice(1), name: login.slice(1) }
  const person = w.data.people.find((one) => one.login === login)
  return login ? { __typename: person?.bot ? 'Bot' : 'User', login, name: person?.name ?? '' } : null
}
// An issue or a pull request of another repository is written lantern/lamps#12.
const awayOf = (all = []) => all.map((text) => {
  const [, owner, name, number] = /^(.+)\/(.+)#(\d+)$/.exec(text)
  return { number: Number(number), owner, name }
})
const besides = (w, numbers, away, part) => [
  ...numbers.map((number) => w.any(number)).map((one) => ({ number: one.number, title: one.title, state: DECISIONS(one.state), isDraft: !!one.draft, url: w.linkOf(one) })),
  ...awayOf(away).map(({ number, owner, name }) => ({ number, title: `What ${name} says of it`, state: 'OPEN', isDraft: false, url: `https://${HOST}/${owner}/${name}/${part}/${number}` })),
]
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
    includesCreatedEdit: !!comment.edited,
    isMinimized: !!comment.hidden,
    minimizedReason: comment.hidden ? String(comment.hidden === true ? 'outdated' : comment.hidden) : null,
    reactionGroups: likes(comment.likes),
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
    comments: (args) => nodesOf(thread.comments, args, (comment) => commentNode(w, comment, pull, thread)),
  }
}

function eventNode(w, event, one) {
  const other = event.from && w.any(event.from)
  const source = event.away ?? (other && { __typename: w.isPull(other) ? 'PullRequest' : 'Issue', number: other.number, title: other.title, url: w.linkOf(other), state: other.state ?? 'OPEN', isDraft: !!other.draft })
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
  viewerCanUpdate: w.data.repo.role !== 'READ' || one.by === w.data.me,
  locked: !!one.locked,
  author: personOf(w, one.by),
  reactionGroups: likes(one.likes),
  comments: (args) => (args.last ? nodesOf(one.comments, args, (comment) => commentNode(w, comment, one)) : { totalCount: one.comments.length }),
  labels: (args) => nodesOf(labelsOf(w, one), args),
  assignees: (args) => nodesOf(one.people.map((login) => personOf(w, login)), args),
  milestone: milestoneOf(w, one),
  timelineItems: (args) => nodesOf(one.events ?? [], args, (event) => eventNode(w, event, one)),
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
    isCrossRepository: pull.fork !== undefined,
    headRepositoryOwner: pull.fork === '' ? null : { login: pull.fork ?? w.data.repo.owner },
    additions: sum('additions'),
    deletions: sum('deletions'),
    changedFiles: files.length,
    mergedBy: personOf(w, pull.mergedBy),
    mergeCommit: pull.state === 'MERGED' ? { oid: pull.events.findLast(({ type }) => type === 'MergedEvent')?.sha ?? null } : null,
    mergeStateStatus: w.standing(pull),
    viewerCanEnableAutoMerge: mine && !pull.state && w.data.repo.auto !== false,
    baseRef: { refUpdateRule: null, rules: (args) => nodesOf(ruleNodes(w.rulesOf(pull)), args) },
    mergeable: pull.state || w.unsure(pull) ? 'UNKNOWN' : pull.conflict ? 'CONFLICTING' : 'MERGEABLE',
    reviewDecision: w.decision(pull),
    reviewThreads: (args) => (args.first ? nodesOf(threadsOf(pull), args, (thread) => threadNode(w, thread, pull)) : { totalCount: threadsOf(pull).length }),
    reviewRequests: (args) => nodesOf(pull.asked, args, (login) => ({ requestedReviewer: personOf(w, login) })),
    latestOpinionatedReviews: (args) => nodesOf(w.verdicts(pull), args, ({ state, by }) => ({ state, author: personOf(w, by) })),
    reviews: (args) => nodesOf(pull.reviews, args, (own) => ({ id: reviewId(pull, own), author: personOf(w, own.by), body: own.body, submittedAt: own.at, state: own.state, commit: { oid: own.sha ?? pull.commits.at(-1).sha } })),
    closingIssuesReferences: (args) => nodesOf(besides(w, pull.closes, pull.closesAway, 'issues'), args),
    commits: (args) => nodesOf(pull.commits, args, ({ sha, title, text, at, by }) => ({ commit: { oid: sha, messageHeadline: title, messageBody: text, committedDate: at, author: { name: personOf(w, by)?.name ?? by, user: personOf(w, by) }, statusCheckRollup: sha === pull.commits.at(-1).sha ? rollupNode(w, pull) : null } })),
    autoMergeRequest: pull.auto ? { enabledAt: pull.at } : null,
    viewerCanUpdateBranch: mine && !!pull.behind,
    isInMergeQueue: !!pull.queued,
    isMergeQueueEnabled: !!w.data.repo.queue,
    viewerMergeHeadlineText: `${pull.title} (#${pull.number})`,
    viewerMergeBodyText: pull.commits.map(({ title }) => `* ${title}`).join('\n'),
  }
}

// ruleNodes are the rules of a branch, those among them that have something to say of themselves.
const ruleNodes = ({ approvals, checks, threads, ways }) => [
  { type: 'DELETION', parameters: null },
  { type: 'PULL_REQUEST', parameters: { __typename: 'PullRequestParameters', allowedMergeMethods: (ways ?? ['merge', 'squash', 'rebase']).map((how) => how.toUpperCase()), requiredApprovingReviewCount: approvals, requiredReviewThreadResolution: threads } },
  ...(checks.length ? [{ type: 'REQUIRED_STATUS_CHECKS', parameters: { __typename: 'RequiredStatusChecksParameters', requiredStatusChecks: checks.map((context) => ({ context })) } }] : []),
]

const rollupNode = (w, pull) => {
  const state = w.rollup(pull)
  return state && { ...state, contexts: (args) => nodesOf(w.checksOf(pull), args) }
}

function issueNode(w, issue) {
  const pulls = w.data.pulls.filter((pull) => pull.closes.includes(issue.number))
  return {
    __typename: 'Issue',
    ...common(w, issue),
    stateReason: issue.reason ?? null,
    isPinned: !!issue.pinned,
    reactions: { totalCount: Object.values(issue.likes ?? {}).reduce((sum, n) => sum + n, 0) },
    closedByPullRequestsReferences: (args) => nodesOf(besides(w, pulls.map(({ number }) => number), issue.pullsAway, 'pull'), args),
  }
}
const nodeOf = (w, one) => (w.isPull(one) ? pullNode(w, one) : issueNode(w, one))

// counted is a page of a list, or only how many there are where no more is asked.
const counted = (items, args, shape) => (args.first ? nodesOf(items, args, shape) : { totalCount: items.length })
const named = (text, query) => !query || text.toLowerCase().includes(query.toLowerCase())
const gone = (what, field, number) => {
  throw new Failed(`gh: Could not resolve to ${what} with the number of ${number}.`, 1, JSON.stringify({ data: { repository: { [field]: null } }, errors: [{ type: 'NOT_FOUND', path: ['repository', field] }] }))
}
const inStates = (items, states) => items.filter((one) => [states].flat().includes(DECISIONS(one.state)))

function rootOf(w) {
  const { data } = w
  const branchNode = (branch) => ({ name: branch.name, target: { __typename: 'Commit', oid: branch.sha, committedDate: branch.at, messageHeadline: branch.title, author: { name: branch.by, user: personOf(w, branch.by) } }, associatedPullRequests: (own) => nodesOf(data.pulls.filter(({ head }) => head === branch.name).map((pull) => ({ number: pull.number, title: pull.title, state: DECISIONS(pull.state) })).filter(({ state }) => !own.states || [own.states].flat().includes(state)), own) })
  const repository = {
    __typename: 'Repository',
    defaultBranchRef: { name: data.repo.base },
    pullRequests: (args) => counted(heads(inStates(data.pulls, args.states), args), args, (one) => pullNode(w, one)),
    issues: (args) => counted(heads(inStates(data.issues, args.states), args), args, (one) => issueNode(w, one)),
    milestones: (args) => counted(data.milestones.filter(({ state, title }) => state.toUpperCase() === [args.states].flat()[0] && named(title, args.query)).sort((a, b) => (!a.due) - !b.due || (a.due ?? '').localeCompare(b.due ?? '')), args, (one) => ({ number: one.number, title: one.title, dueOn: one.due })),
    pullRequest: ({ number }) => pullNode(w, data.pulls.find((one) => one.number === number) ?? gone('a PullRequest', 'pullRequest', number)),
    issue: ({ number }) => issueNode(w, data.issues.find((one) => one.number === number) ?? gone('an Issue', 'issue', number)),
    issueOrPullRequest: ({ number }) => nodeOf(w, [...data.issues, ...data.pulls].find((one) => one.number === number) ?? gone('an issue or pull request', 'issueOrPullRequest', number)),
    milestone: ({ number }) => {
      const one = data.milestones.find((stone) => stone.number === number)
      if (!one) return null
      const of = (items) => items.filter(({ milestone }) => milestone === one.number)
      return { number: one.number, title: one.title, description: one.about, state: one.state.toUpperCase(), dueOn: one.due, url: `${w.url}/milestone/${one.number}`, createdAt: one.at, closedAt: one.closed ?? null, issues: (args) => nodesOf(of(data.issues), args, (issue) => issueNode(w, issue)), pullRequests: (args) => nodesOf(of(data.pulls), args, (pull) => pullNode(w, pull)) }
    },
    labels: (args) => nodesOf(data.labels.filter(({ name, about }) => named(`${name} ${about ?? ''}`, args.query)).sort((a, b) => (args.orderBy ? a.name.localeCompare(b.name) : 0)), args, ({ name, color, about }) => ({ name, color, description: about })),
    assignableUsers: (args) => nodesOf(data.people.filter(({ bot, login, name }) => !bot && named(`${login} ${name ?? ''}`, args.query)), args, ({ login }) => personOf(w, login)),
    issueTemplates: data.templates.issues,
    pullRequestTemplates: data.templates.pulls,
    refs: (args) => nodesOf(branchesOf(w).filter(({ name }) => named(name, args.query)), args, branchNode),
    ref: ({ qualifiedName }) => {
      const branch = branchesOf(w).find(({ name }) => `refs/heads/${name}` === qualifiedName)
      return branch ? branchNode(branch) : null
    },
  }
  return {
    viewer: personOf(w, data.me),
    repository: ({ owner, name }) => {
      if (`${owner}/${name}` !== w.slug) throw new Failed(`gh: Could not resolve to a Repository with the name '${owner}/${name}'.`, 1, '{"data":{"repository":null}}')
      return repository
    },
    // The checks of a run of a workflow, by the name GitHub gives them all together.
    node: ({ id }) => {
      const run = data.runs.find((one) => suiteOf(one) === id)
      return run ? { __typename: 'CheckSuite', checkRuns: (args) => nodesOf(w.jobsOf(run), args, (job) => ({ name: job.name, detailsUrl: `${w.runUrl(run)}/job/${job.id}`, annotations: (own) => nodesOf(notesOf(job), own, (note) => ({ path: note.path, title: note.title, message: note.message, annotationLevel: note.annotation_level.toUpperCase(), location: { start: { line: note.start_line } } })) })) } : null
    },
    search: ({ query, first, after }) => {
      const found = search(w, query)
      return { issueCount: found.length, ...nodesOf(found, { first, after }, (one) => nodeOf(w, one)) }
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
    if (key === 'author') return one.by === me(value.replace(/^app\//, '')) && !!w.data.people.find(({ login }) => login === one.by)?.bot === value.startsWith('app/')
    if (key === 'assignee') return one.people.includes(me(value))
    if (key === 'review-requested') return (one.asked ?? []).some((who) => who === me(value) || (who[0] === '@' && !!w.data.teams?.[who.slice(1)]?.includes(me(value))))
    if (key === 'label') return one.labels.includes(value)
    if (key === 'milestone') return milestoneOf(w, one)?.title === value
    if (key === 'head') return one.head === value
    if (key === 'no') return { label: !one.labels.length, milestone: !one.milestone, assignee: !one.people.length }[value] ?? true
    return true
  }
  const text = (one) => [one.title, one.body, `#${one.number}`, String(one.number), ...one.comments.map(({ body }) => body)].join('\n').toLowerCase()
  return [...w.data.pulls, ...w.data.issues].filter((one) => terms.every((term) => has(one, term) !== term.not) && words.every((word) => text(one).includes(word))).sort((a, b) => b.at.localeCompare(a.at))
}

// ---- in the words of `gh repo view --json`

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
  const alone = /^--(auto|squash|merge|rebase|undo|disable-auto|remove-milestone|failed|log|log-failed|all|debug|draft|force|include|allow-escape-sequences)$/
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

// names are those of one value, as gh takes them: with commas between, and in quotes where one holds a comma itself.
const names = (text) => [...(text ?? '').matchAll(/"((?:[^"]|"")*)"|[^,]+/g)].map(([all, quoted]) => quoted?.replaceAll('""', '"') ?? all)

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

// edit takes a pull request too: gh looks for either.
function edit(w, { what, flags, stdin }) {
  const one = w.any(what)
  const me = (login) => (login === '@me' ? w.data.me : login)
  if (flags.title !== undefined) {
    w.happened(one, 'RenamedTitleEvent', { before: one.title, after: flags.title })
    one.title = flags.title
  }
  if (flags['body-file']) one.body = stdin
  for (const label of names(flags['add-label'])) {
    if (!w.data.labels.some(({ name }) => name === label)) throw new Failed(`failed to update ${w.linkOf(one)}: '${label}' not found\nfailed to update 1 issue`)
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
  if (flags.milestone) {
    const milestone = w.milestone(flags.milestone)
    one.milestone = milestone.number
    w.happened(one, 'MilestonedEvent', { milestone: milestone.title })
  }
  if (flags['remove-milestone'] || flags.milestone === '') {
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

// AT_ONCE are the ways a pull request stands in which gh merges it, and HELD why it does not in the others.
const AT_ONCE = /^(CLEAN|UNSTABLE)$/
const HELD = { BLOCKED: 'the base branch policy prohibits the merge', BEHIND: 'the head branch is not up to date with the base branch', DIRTY: 'the merge commit cannot be cleanly created' }

const COMMANDS = {
  'repo view': (w, { flags }) => pickOf(repoView(w), flags.json),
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
    if (flags['match-head-commit'] !== pull.commits.at(-1).sha) throw new Failed(`GraphQL: Head branch was modified. Review and try the merge again. (${flags.auto ? 'enablePullRequestAutoMerge' : 'mergePullRequest'})`)
    if (w.data.repo.queue) return ((pull.queued = true), w.change(), '')
    const standing = w.standing(pull, { sure: true })
    const how = ['squash', 'merge', 'rebase'].find((one) => flags[one])
    if (standing === 'DRAFT') throw new Failed('GraphQL: Pull Request is still a draft (mergePullRequest)')
    if (!w.data.repo.methods.includes(how) || !(w.rulesOf(pull).ways ?? [how]).includes(how)) throw new Failed(`GraphQL: ${{ squash: 'Squash merges', merge: 'Merge commits', rebase: 'Rebase merges' }[how]} are not allowed on this repository. (mergePullRequest)`)
    if (AT_ONCE.test(standing)) w.merge(pull) // with --auto too: gh asks for later only where GitHub would not do it now
    else if (!flags.auto) throw new Failed(`X Pull request ${signOf(w, pull)} is not mergeable: ${HELD[standing] ?? HELD.BLOCKED}.\nTo have the pull request merged after all the requirements have been met, add the \`--auto\` flag.`)
    else if (w.data.repo.auto === false) throw new Failed('GraphQL: Auto merge is not allowed for this repository (enablePullRequestAutoMerge)')
    else {
      pull.auto = true
      w.change()
    }
    return ''
  },
  'pr ready': (w, { what, flags }) => {
    const pull = w.pull(what)
    pull.draft = !!flags.undo
    w.happened(pull, flags.undo ? 'ConvertToDraftEvent' : 'ReadyForReviewEvent')
    return ''
  },
  'pr update-branch': (w, { what }) => (w.later(w.pull(what)), '✓ PR branch updated\n'),
  // Every gh before 2.82 asks for the projects (classic) here, whatever is edited. GitHub took those away, and gh stops.
  'pr edit': () => {
    throw new Failed('GraphQL: Projects (classic) is being deprecated in favor of the new Projects experience, see: https://github.blog/changelog/2024-05-23-sunset-notice-projects-classic/. (repository.pullRequest.projectCards)')
  },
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
  ...ACTION_COMMANDS,
}

// refused is how GitHub says that it does not take something. gh leaves the reason in the answer, and names only the error.
const refused = (why) => new Failed('gh: Unprocessable Entity (HTTP 422)', 1, JSON.stringify({ message: 'Unprocessable Entity', errors: [why], status: '422' }))

const VERDICTS = { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', COMMENT: 'COMMENTED' }
function review(w, pull, { event, commit_id: sha, body: words = '', comments = [] }) {
  if (event !== 'COMMENT' && pull.by === w.data.me) throw refused(`Can not ${event === 'APPROVE' ? 'approve' : 'request changes on'} your own pull request`)
  if (pull.pending) throw refused('User can only have one pending review per pull request')
  for (const { path, line, side, start_line: from = line } of comments) {
    const hunk = hunksOf(pull.diff, path).find((one) => one[side].has(line))
    if (!hunk) throw refused('Pull request review thread line must be part of the diff')
    if (!hunk[side].has(from)) throw refused('Pull request review thread start line must be part of the same hunk as the line.')
  }
  const threads = comments.map(({ path, line, side, start_line: from, body: text }) => ({ path, line, from, side: side === 'LEFT' ? 'old' : 'new', comments: [{ by: w.data.me, at: w.now(), body: text }] }))
  pull.reviews.push({ by: w.data.me, at: w.now(), body: words, state: VERDICTS[event], sha, threads })
  pull.asked = pull.asked.filter((login) => login !== w.data.me)
  pull.at = w.now()
  w.change()
  return JSON.stringify({ id: w.id(), user: { login: w.data.me }, body: words, state: VERDICTS[event], html_url: `${w.linkOf(pull)}#pullrequestreview-${w.data.ids}`, commit_id: sha })
}

// ---- gh api

// fieldsOf are what a call is sent with: a text after -f, and after -F a number, a switch or what is piped in too.
function fieldsOf({ f = [], F = [] }, stdin) {
  const parts = (pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]
  const typed = (value) => (value === '@-' ? stdin : /^(null|true|false|-?\d+)$/.test(value) ? JSON.parse(value) : value)
  return Object.fromEntries([...f.map(parts), ...F.map(parts).map(([name, value]) => [name, typed(value)])])
}

// guarded is an answer that is no JSON as gh hands it on. One with a terminal's codes in it, such as the colours of a log,
// it refuses since 2.97, unless it is told to print them; the headers that --include asks for are written by then.
const CODES = /[\u001b\u0080-\u009f]/ // eslint-disable-line no-control-regex
function guarded(w, said, flags) {
  if (w.data.mode === 'old' || flags['allow-escape-sequences'] || !CODES.test(said)) return said
  throw new Failed('the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway', 1, flags.include ? said.slice(0, said.indexOf('\r\n\r\n') + 4) : '')
}

function api(w, [path], flags, stdin) {
  if (path === 'graphql') {
    const { query, ...own } = fieldsOf(flags, stdin)
    return JSON.stringify({ data: answer(query, own, rootOf(w)) })
  }
  const method = flags.method ?? 'GET'
  const [, slug, rest] = /^repos\/([^/]+\/[^/]+)\/([^?]*)/.exec(path) ?? []
  const missing = () => new Failed('gh: Not Found (HTTP 404)', 1, '{"message":"Not Found","status":"404"}')
  if (slug !== w.slug) throw missing()
  const read = method === 'GET' ? null : flags.input === '-' ? JSON.parse(stdin) : fieldsOf(flags, stdin)
  for (const [kind, pattern, does] of ROUTES) {
    const at = kind === method && pattern.exec(rest)
    if (!at) continue
    const said = does(w, at.slice(1).map(decodeURIComponent), { read, flags, path, page: Number(/[?&]page=(\d+)/.exec(path)?.[1] ?? 1), size: Number(/[?&]per_page=(\d+)/.exec(path)?.[1] ?? 30), ref: decodeURIComponent(/[?&]ref=([^&]+)/.exec(path)?.[1] ?? 'main') }) ?? ''
    if (/\/logs$/.test(rest) || [flags.H].flat().includes('Accept: application/vnd.github.diff')) return guarded(w, said, flags)
    return flags.jq ? `${jq(flags.jq, JSON.parse(said))}\n` : said
  }
  throw missing()
}

// commitsOf are those of a branch without a pull request, the oldest first.
const commitsOf = (branch) => branch.commits ?? [branch]
const milestoneRest = (w) => (one) => {
  const of = [...w.data.issues, ...w.data.pulls].filter(({ milestone }) => milestone === one.number)
  return { number: one.number, title: one.title, description: one.about, state: one.state, due_on: one.due, updated_at: one.at, closed_at: one.closed ?? null, html_url: `${w.url}/milestone/${one.number}`, open_issues: of.filter(({ state }) => !state).length, closed_issues: of.filter(({ state }) => state).length }
}
const pullRest = (w, pull) => JSON.stringify({ number: pull.number, html_url: w.linkOf(pull), title: pull.title, body: pull.body, state: 'open' })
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
  ...ACTION_ROUTES,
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
  ['GET', /^pulls\/(\d+)\/files$/, (w, [number], { page, size }) => JSON.stringify(filesIn(w.pull(number).diff).slice((page - 1) * size, page * size).map(fileRest))],
  ['GET', /^commits\/([0-9a-f]{40})$/, (w, [sha], { page, size, flags }) => {
    for (const pull of w.data.pulls) {
      const commit = pull.commits.find((one) => one.sha === sha)
      if (!commit) continue
      const diff = commit.diff ?? pull.diff
      if ([flags.H].flat().some((head) => /diff/.test(head))) return diff
      return JSON.stringify({ sha, commit: { message: commit.title }, files: filesIn(diff).slice((page - 1) * size, page * size).map(fileRest) })
    }
    throw new Failed(`gh: No commit found for SHA: ${sha} (HTTP 422)`)
  }],
  ['GET', /^commits\/heads\/(.+)$/, (w, [name]) => {
    const branch = branchesOf(w).find((one) => one.name === name)
    if (!branch) throw new Failed(`gh: No commit found for SHA: heads/${name} (HTTP 422)`)
    return JSON.stringify({ sha: branch.sha, commit: { message: branch.title }, files: [] })
  }],
  ['GET', /^contents\/(.+)$/, (w, [path], { ref, flags }) => {
    const picture = w.picture(path, ref)
    const text = w.files(ref).get(path)
    if (!picture && text === undefined) throw new Failed('gh: Not Found (HTTP 404)', 1, '{"message":"Not Found","status":"404"}')
    if ([flags.H].flat().some((head) => /raw/.test(head))) return text ?? '\ufffdPNG'
    const content = picture ?? btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    return JSON.stringify({ type: 'file', name: path.split('/').at(-1), path, size: atob(content).length, encoding: 'base64', content: `${content.replace(/.{60}/g, '$&\n')}\n` })
  }],
  // The texts as GitHub draws them, for the signed addresses of their pictures; or what a pull request changes.
  ['GET', /^(issues|pulls)\/(\d+)(?:\/(comments|reviews))?$/, (w, [kind, number, list], { flags }) => {
    const one = w.any(number)
    if (kind === 'pulls' && [flags.H].flat().some((head) => /diff/.test(head))) {
      if (one.huge) throw new Failed('gh: Sorry, the diff exceeded the maximum number of lines (20000) (HTTP 406)\nPullRequest.diff too_large', 1, '{"message":"Sorry, the diff exceeded the maximum number of lines (20000)","errors":[{"resource":"PullRequest","field":"diff","code":"too_large"}],"status":"406"}')
      return one.diff
    }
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
  ['PATCH', /^pulls\/(\d+)$/, (w, [number], { read: { base } }) => {
    const pull = w.pull(number)
    if (!branchesOf(w).some(({ name }) => name === base) && base !== w.data.repo.base) throw refused(`Proposed base branch '${base}' was not found`)
    w.happened(pull, 'BaseRefChangedEvent', { before: pull.base ?? w.data.repo.base, after: base })
    Object.assign(pull, { base, unsure: w.now(false) + 1500 })
    return pullRest(w, pull)
  }],
  ['PUT', /^pulls\/(\d+)\/update-branch$/, (w, [number], { read }) => {
    const pull = w.pull(number)
    if (read.expected_head_sha !== pull.commits.at(-1).sha) throw refused('expected head sha didn’t match current head ref.')
    if (!pull.behind) throw refused('There are no new commits on the base branch.')
    w.later(pull)
    return JSON.stringify({ message: 'Updating pull request branch.', url: w.linkOf(pull) })
  }],
  // Teams are asked by the last part of their name, apart from people.
  ['POST', /^pulls\/(\d+)\/requested_reviewers$/, (w, [number], { read: { reviewers = [], team_reviewers: teams = [] } }) => {
    const pull = w.pull(number)
    const known = [...w.data.people.map(({ login }) => login), ...Object.keys(w.data.teams ?? {}).map((slug) => `@${slug}`)]
    const wanted = [...reviewers, ...teams.map((slug) => `@${slug}`)]
    if (wanted.some((one) => !known.includes(one))) throw refused(`Reviews may only be requested from collaborators. One or more of the users or teams you specified is not a collaborator of the ${w.slug} repository.`)
    if (wanted.includes(pull.by)) throw refused('Review cannot be requested from pull request author.')
    for (const who of wanted.filter((one) => !pull.asked.includes(one))) {
      pull.asked.push(who)
      w.happened(pull, 'ReviewRequestedEvent', { who })
    }
    return pullRest(w, pull)
  }],
  ['DELETE', /^pulls\/(\d+)\/requested_reviewers$/, (w, [number], { read: { reviewers, team_reviewers: teams = [] } }) => {
    if (!reviewers) throw new Failed('gh: Invalid request.\n\n"reviewers" wasn\'t supplied. (HTTP 422)', 1, '{"message":"Invalid request.\\n\\n\\"reviewers\\" wasn\'t supplied.","status":"422"}')
    const pull = w.pull(number)
    pull.asked = pull.asked.filter((one) => !reviewers.includes(one) && !teams.includes(one.slice(1)))
    w.change()
    return pullRest(w, pull)
  }],
  ['POST', /^pulls\/(\d+)\/reviews$/, (w, [number], { read }) => review(w, w.pull(number), read)],
  ['POST', /^pulls\/(\d+)\/comments\/(\d+)\/replies$/, (w, [number, id], { read }) => {
    const { one, list } = findComment(w, id)
    list.push({ by: w.data.me, at: w.now(), body: read.body })
    one.at = w.now()
    w.change()
    return JSON.stringify({ id: list.at(-1).id, html_url: `${w.linkOf(w.pull(number))}#discussion_r${list.at(-1).id}` })
  }],
  ['PATCH', /^(issues|pulls)\/comments\/(\d+)$/, (w, [kind, id], { read }) => {
    const { one, list, at } = findComment(w, id)
    Object.assign(list[at], { body: read.body, edited: true })
    w.change()
    return JSON.stringify({ id: Number(id), body: read.body, html_url: `${w.linkOf(one)}#${kind === 'pulls' ? 'discussion_r' : 'issuecomment-'}${id}` })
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
  if (args[0] === 'log' && /^[0-9a-f]{40}$/.test(branch)) {
    if (w.data.away?.includes(branch)) throw new Failed(`fatal: Invalid revision range ${args.at(-1)}`, 128)
    return ''
  }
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
