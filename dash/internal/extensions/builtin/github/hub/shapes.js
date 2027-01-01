// shapes.js: what GitHub answers, in the page's own words. A row of a list, a pull request read by itself and one that
// another only names each say something else of it; from here on a pull request is one thing.

export const nodes = (list) => (Array.isArray(list) ? list : (list?.nodes ?? [])).filter(Boolean)
const loginOf = (person) => person?.login || person?.name || 'ghost'

// ---- the repository

const WRITES = /^(ADMIN|MAINTAIN|WRITE)$/

export function repoOf(raw) {
  const [owner, name] = raw.nameWithOwner.split('/')
  const role = raw.viewerPermission || 'READ'
  const methods = [['merge', raw.mergeCommitAllowed], ['squash', raw.squashMergeAllowed], ['rebase', raw.rebaseMergeAllowed]].filter(([, on]) => on !== false).map(([how]) => how)
  const own = (raw.viewerDefaultMergeMethod ?? '').toLowerCase()
  return {
    slug: raw.nameWithOwner,
    owner,
    name,
    host: new URL(raw.url).hostname,
    url: raw.url,
    about: raw.description ?? '',
    base: raw.defaultBranchRef?.name ?? 'main',
    role,
    writes: WRITES.test(role) && !raw.isArchived,
    helps: (WRITES.test(role) || role === 'TRIAGE') && !raw.isArchived, // may label, assign and close
    archived: !!raw.isArchived,
    hidden: !!raw.isPrivate,
    issues: raw.hasIssuesEnabled !== false,
    methods: methods.length ? methods : ['merge'],
    method: methods.includes(own) ? own : (methods[0] ?? 'merge'),
    cleans: !!raw.deleteBranchOnMerge,
  }
}

// rulesOf is what a branch wants before it takes a pull request: the ways to merge that it takes, the checks that have to
// pass, how many people have to approve, and whether the conversations on its lines have to be resolved. A repository
// says that in rules, in the older protection of a branch, or in both.
export function rulesOf(ref) {
  const old = ref?.refUpdateRule ?? {}
  const rules = nodes(ref?.rules)
  const says = rules.map(({ parameters }) => parameters ?? {})
  const straight = old.requiresLinearHistory || rules.some(({ type }) => type === 'REQUIRED_LINEAR_HISTORY') // no commit joins two
  return {
    ways: ['merge', 'squash', 'rebase'].filter((how) => !(straight && how === 'merge') && says.every(({ allowedMergeMethods: only }) => !only || only.includes(how.toUpperCase()))),
    checks: [...new Set([...(old.requiredStatusCheckContexts ?? []), ...says.flatMap((one) => (one.requiredStatusChecks ?? []).map(({ context }) => context))])].filter(Boolean),
    approvals: Math.max(old.requiredApprovingReviewCount ?? 0, ...says.map((one) => one.requiredApprovingReviewCount ?? 0)),
    threads: !!old.requiresConversationResolution || says.some((one) => one.requiredReviewThreadResolution),
  }
}

// ---- checks

const FAILED = /^(FAILURE|ERROR|CANCELLED|TIMED_OUT|ACTION_REQUIRED|STARTUP_FAILURE|STALE)$/
const RUNNING = /^(PENDING|QUEUED|IN_PROGRESS|WAITING|REQUESTED|EXPECTED)$/
const LEFT_OUT = /^(SKIPPED|NEUTRAL)$/

// lampOf is a state of GitHub's as a lamp: green passed, amber under way, red failed, off left out or none.
function lampOf(state) {
  const text = (state ?? '').toUpperCase()
  if (FAILED.test(text)) return 'red'
  if (RUNNING.test(text)) return 'amber'
  return text && !LEFT_OUT.test(text) ? 'green' : 'off'
}

// worst is the lamp of many: one that failed counts most, then one under way.
export const worst = (lamps) => ['red', 'amber', 'green'].find((lamp) => lamps.includes(lamp)) ?? 'off'

const CHECK_WORDS = { FAILURE: 'failed', ERROR: 'failed', CANCELLED: 'cancelled', TIMED_OUT: 'ran out of time', ACTION_REQUIRED: 'needs you', STARTUP_FAILURE: 'did not start', STALE: 'given up', SUCCESS: 'passed', SKIPPED: 'left out', NEUTRAL: 'no verdict', QUEUED: 'waits', PENDING: 'waits', WAITING: 'waits', REQUESTED: 'waits', EXPECTED: 'waits', IN_PROGRESS: 'running' }

// checkOf is one check. Those of GitHub Actions carry their run and job.
export function checkOf(raw, i = 0) {
  const state = (raw.conclusion || raw.state || raw.status || '').toUpperCase()
  const url = raw.detailsUrl || raw.targetUrl || ''
  const action = /\/actions\/runs\/(\d+)(?:\/job\/(\d+))?/.exec(url)
  const flow = raw.checkSuite?.workflowRun?.workflow?.name ?? ''
  const name = raw.name || raw.context || 'check'
  return {
    id: `${flow}/${name}/${i}`,
    name,
    group: flow || (raw.context ? 'Other checks' : 'Checks'),
    lamp: lampOf(state),
    word: CHECK_WORDS[state] ?? (state.toLowerCase().replace(/_/g, ' ') || 'waits'),
    needed: !!raw.isRequired, // nothing is merged before it has passed
    from: raw.startedAt ?? raw.createdAt ?? null,
    to: raw.completedAt ?? null,
    url,
    run: action?.[1] ?? null,
    job: action?.[2] ?? null,
  }
}

// ---- lists

const DECISION = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes', REVIEW_REQUIRED: 'review' }
const VERDICT = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes', COMMENTED: 'comment', DISMISSED: 'dismissed', PENDING: 'pending' }

const askedOf = (raw, of = (one) => one?.login || one?.slug) => nodes(raw.reviewRequests).map(({ requestedReviewer: one }) => of(one)).filter(Boolean)

// slugOf is the repository an address of GitHub's leads to: lantern/shop.
const slugOf = (url) => /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\//.exec(url ?? '')?.[1] ?? null

// thing is an issue or a pull request that the one at an address names: {number, title, url, pr, state, away}. away is its
// repository where that is another one, whose numbers mean nothing here.
function thing(one, at) {
  if (!one?.number) return null
  const slug = slugOf(one.url)
  const pr = /\/pull\/\d+/.test(one.url ?? '')
  return { number: one.number, title: one.title ?? '', url: one.url, pr, state: one.state ? (pr ? pullState(one) : issueState(one)) : null, away: slug && slug !== slugOf(at) ? slug : null }
}
const things = (list, at) => nodes(list).map((one) => thing(one, at))

// The state of an issue has another name in an answer that holds pull requests too.
const pullState = (raw) => (raw.state === 'MERGED' ? 'merged' : raw.state === 'CLOSED' ? 'closed' : raw.isDraft ? 'draft' : 'open')
const issueState = (raw) => ((raw.state ?? raw.condition) === 'OPEN' ? 'open' : /NOT_PLANNED|DUPLICATE/.test(raw.stateReason ?? '') ? 'dropped' : 'closed')

const common = (raw) => ({
  number: raw.number,
  title: raw.title,
  url: raw.url,
  at: raw.updatedAt,
  created: raw.createdAt,
  closed: raw.closedAt ?? null,
  author: loginOf(raw.author),
  app: raw.author?.__typename === 'Bot', // GitHub's search knows an app by another name than a person
  mine: !!raw.viewerDidAuthor,
  labels: nodes(raw.labels).map(({ name, color }) => ({ name, color })),
  people: nodes(raw.assignees).map(loginOf),
  milestone: raw.milestone ? { title: raw.milestone.title, number: raw.milestone.number } : null,
})

export function pullOf(raw) {
  const closing = things(raw.closingIssuesReferences, raw.url)
  return {
    kind: 'pr',
    ...common(raw),
    state: pullState(raw),
    head: raw.headRefName,
    sha: raw.headRefOid ?? null,
    base: raw.baseRefName,
    baseSha: raw.baseRefOid ?? null,
    fork: !!raw.isCrossRepository,
    plus: raw.additions ?? 0,
    minus: raw.deletions ?? 0,
    conflict: raw.mergeable === 'CONFLICTING',
    decision: DECISION[raw.reviewDecision] ?? null,
    asked: askedOf(raw), // people and teams
    teams: askedOf(raw, (one) => one?.slug), // those of them that are teams
    verdicts: nodes(raw.latestOpinionatedReviews).map((one) => ({ who: loginOf(one.author), state: VERDICT[one.state] ?? 'comment' })),
    closes: closing.filter(({ away }) => !away).map(({ number }) => number),
    closesAway: closing.filter(({ away }) => away),
    talks: (raw.comments?.totalCount ?? 0) + (raw.reviewThreads?.totalCount ?? 0),
    lamp: lampOf(nodes(raw.last ?? raw.commits).at(-1)?.commit.statusCheckRollup?.state),
    auto: !!raw.autoMergeRequest,
  }
}

// itemOf is one that a search found, of either kind.
export const itemOf = (raw) => (raw.__typename === 'Issue' ? issueOf(raw) : pullOf(raw))

export function issueOf(raw) {
  return {
    kind: 'issue',
    ...common(raw),
    state: issueState(raw),
    talks: raw.comments?.totalCount ?? 0,
    likes: raw.reactions?.totalCount ?? 0,
    pulls: things(raw.closedByPullRequestsReferences, raw.url),
  }
}

const WORDS = { pr: { draft: 'a draft' }, issue: { closed: 'done', dropped: 'not planned' } }
// stateWord is the state of a pull request or an issue in a word: open, a draft, merged, closed, done, not planned.
export const stateWord = ({ kind, state }) => WORDS[kind][state] ?? state

export function milestoneOf(raw) {
  return {
    kind: 'milestone',
    number: raw.number,
    title: raw.title,
    about: raw.description ?? '',
    url: raw.html_url ?? raw.url,
    state: (raw.state ?? 'open').toLowerCase(),
    due: raw.due_on ?? raw.dueOn ?? null,
    at: raw.updated_at ?? raw.updatedAt ?? null,
    closed: raw.closed_at ?? raw.closedAt ?? null,
    open: raw.open_issues ?? 0,
    done: raw.closed_issues ?? 0,
  }
}

// ---- what is read of one

const talkOf = (raw) => ({
  what: 'comment',
  id: raw.databaseId,
  number: raw.databaseId,
  at: raw.createdAt,
  who: loginOf(raw.author),
  body: raw.body ?? '',
  url: raw.url ?? '',
  mine: !!raw.viewerDidAuthor,
  edited: !!raw.includesCreatedEdit,
  hidden: raw.isMinimized ? (raw.minimizedReason || 'hidden').toLowerCase().replace(/_/g, ' ') : '',
  likes: likesOf(raw.reactionGroups),
})

const LIKES = { THUMBS_UP: '👍', THUMBS_DOWN: '👎', LAUGH: '😄', HOORAY: '🎉', CONFUSED: '😕', HEART: '❤️', ROCKET: '🚀', EYES: '👀' }
const likesOf = (groups) => (groups ?? []).map(({ content, users }) => ({ sign: LIKES[content] ?? '', n: users?.totalCount ?? 0 })).filter(({ sign, n }) => sign && n)

// saidOf is a part of what was said, the last hundred or those before: {comments, reviews, before}. before tells
// GitHub where the part before it ends, and is null where there is none.
const cursor = (list) => (list?.pageInfo?.hasPreviousPage ? list.pageInfo.startCursor : null)
export const saidOf = (raw) => ({
  comments: nodes(raw.comments).map(talkOf),
  reviews: nodes(raw.reviews).map((one) => ({ what: 'review', id: one.id, at: one.submittedAt, who: loginOf(one.author), state: VERDICT[one.state] ?? 'comment', body: one.body ?? '', sha: one.commit?.oid ?? null })),
  before: { comments: cursor(raw.comments), reviews: cursor(raw.reviews) },
})

// wholePull is a pull request read by itself. What else belongs to it is read apart, and is null until then: its review
// threads (moreOf), its checks and what happened to it. lacks says which of them could not be read, and why.
export function wholePull(raw) {
  return {
    ...pullOf(raw),
    ...saidOf(raw),
    body: raw.body ?? '',
    said: raw.comments?.totalCount ?? 0, // comments, of which the last hundred are here at first
    locked: !!raw.locked,
    merge: { able: raw.mergeable ?? 'UNKNOWN', state: raw.mergeStateStatus ?? 'UNKNOWN' },
    rules: rulesOf(raw.baseRef),
    mergedBy: raw.mergedBy ? loginOf(raw.mergedBy) : null,
    merged: raw.mergedAt ?? null,
    mergedAs: raw.mergeCommit?.oid ?? null, // the commit that brought it into its base
    from: raw.headRepositoryOwner?.login ?? null,
    files: raw.changedFiles ?? 0, // how many
    sum: raw.commits?.totalCount ?? 0, // of its commits, of which the last hundred are here
    commits: nodes(raw.commits).map(({ commit }) => ({
      sha: commit.oid,
      title: commit.messageHeadline ?? '',
      text: commit.messageBody ?? '',
      at: commit.committedDate,
      who: commit.author?.user?.login ?? loginOf(commit.author),
    })),
    likes: likesOf(raw.reactionGroups),
    can: { write: !!raw.viewerCanUpdate, update: false, later: !!raw.viewerCanEnableAutoMerge },
    threads: null,
    checks: null,
    events: null,
    lacks: {},
  }
}

export function wholeIssue(raw) {
  return {
    ...issueOf(raw),
    ...saidOf(raw),
    body: raw.body ?? '',
    said: raw.comments?.totalCount ?? 0,
    pinned: !!raw.isPinned,
    locked: !!raw.locked,
    likes: likesOf(raw.reactionGroups),
    can: { write: !!raw.viewerCanUpdate },
    events: null,
    lacks: {},
  }
}

// moreOf is what is read of a pull request apart: a part of its review threads, and how it can be merged.
export function moreOf(raw) {
  return {
    update: !!raw.viewerCanUpdateBranch,
    queue: raw.isMergeQueueEnabled ? (raw.isInMergeQueue ? 'in' : 'has') : null,
    words: { title: raw.viewerMergeHeadlineText ?? '', body: raw.viewerMergeBodyText ?? '' },
    threads: nodes(raw.reviewThreads).map((one) => {
      const comments = nodes(one.comments).map(talkOf)
      return {
        id: one.id,
        path: one.path,
        side: one.diffSide === 'LEFT' ? 'old' : 'new',
        line: one.isOutdated ? null : one.line,
        from: one.isOutdated ? null : (one.startLine ?? null),
        was: one.originalLine ?? null,
        wasFrom: one.originalStartLine ?? null,
        whole: one.subjectType === 'FILE', // about the file, not a line
        old: !!one.isOutdated,
        done: !!one.isResolved,
        by: one.resolvedBy?.login ?? null,
        can: { reply: one.viewerCanReply !== false, close: !!one.viewerCanResolve, reopen: !!one.viewerCanUnresolve },
        review: nodes(one.comments)[0]?.pullRequestReview?.id ?? null,
        hunk: nodes(one.comments)[0]?.diffHunk ?? '',
        comments,
        more: Math.max(0, (one.comments?.totalCount ?? 0) - comments.length), // that are not here
      }
    }),
  }
}

// ---- what happened to one

const named = (one) => one?.login || one?.slug || 'someone'

const EVENTS = {
  HeadRefForcePushedEvent: () => ({ icon: 'git-branch', say: 'pushed over the branch' }),
  LabeledEvent: ({ label }) => ({ icon: 'tag', say: 'added', label }),
  UnlabeledEvent: ({ label }) => ({ icon: 'tag', say: 'took off', label }),
  AssignedEvent: ({ assignee, actor }) => ({ icon: 'user', say: named(assignee) === actor?.login ? 'took this on' : `gave this to ${named(assignee)}` }),
  UnassignedEvent: ({ assignee, actor }) => ({ icon: 'user', say: named(assignee) === actor?.login ? 'gave this up' : `took this from ${named(assignee)}` }),
  MilestonedEvent: ({ milestoneTitle }) => ({ icon: 'milestone', say: `put this in ${milestoneTitle}` }),
  DemilestonedEvent: ({ milestoneTitle }) => ({ icon: 'milestone', say: `took this out of ${milestoneTitle}` }),
  RenamedTitleEvent: ({ previousTitle, currentTitle }) => ({ icon: 'pencil', say: 'changed the title', from: previousTitle, to: currentTitle }),
  ReviewRequestedEvent: ({ requestedReviewer }) => ({ icon: 'eye', say: `asked ${named(requestedReviewer)} for a review` }),
  ReviewDismissedEvent: () => ({ icon: 'eye', say: 'set a review aside' }),
  ReadyForReviewEvent: () => ({ icon: 'git-pull-request', say: 'marked this ready for review' }),
  ConvertToDraftEvent: () => ({ icon: 'git-pull-request-draft', say: 'made this a draft' }),
  MergedEvent: ({ mergeRefName, commit }) => ({ icon: 'git-merge', tone: 'merged', say: `merged this into ${mergeRefName}`, sha: commit?.oid }),
  ClosedEvent: ({ stateReason, closer }, at) => ({ icon: 'circle-check', tone: 'closed', say: /NOT_PLANNED/.test(stateReason ?? '') ? 'closed this as not planned' : /DUPLICATE/.test(stateReason ?? '') ? 'closed this as a duplicate' : 'closed this', about: thing(closer, at), sha: closer?.oid }),
  ReopenedEvent: () => ({ icon: 'circle-dot', tone: 'open', say: 'reopened this' }),
  CrossReferencedEvent: ({ source, willCloseTarget }, at) => (source?.number ? { icon: 'link', say: willCloseTarget ? 'will close this with' : 'named this in', about: thing(source, at) } : null),
  HeadRefDeletedEvent: () => ({ icon: 'git-branch', say: 'deleted the branch' }),
  BaseRefChangedEvent: ({ previousRefName, currentRefName }) => ({ icon: 'git-branch', say: `changed where this goes from ${previousRefName} to ${currentRefName}` }),
  PinnedEvent: () => ({ icon: 'pin', say: 'pinned this' }),
  UnpinnedEvent: () => ({ icon: 'pin', say: 'unpinned this' }),
  TransferredEvent: () => ({ icon: 'arrow-right', say: 'moved this here from another repository' }),
  LockedEvent: () => ({ icon: 'lock', say: 'locked the conversation' }),
  UnlockedEvent: () => ({ icon: 'lock', say: 'opened the conversation again' }),
}

// eventsOf are the events of one, whose address is at.
export function eventsOf(raw, at) {
  return nodes(raw.timelineItems).flatMap((one) => {
    const event = EVENTS[one.__typename]?.(one, at)
    return event ? [{ what: 'event', at: one.createdAt, who: named(one.actor), ...event }] : []
  })
}

// ---- what a form chooses from

// choicesOf is what a repository has to choose from. more says of which there are others than those: GitHub finds them by
// their name.
export function choicesOf({ viewer, repository }) {
  const cutOf = (list) => (list?.totalCount ?? 0) > nodes(list).length
  return {
    me: viewer?.login ?? null,
    labels: nodes(repository.labels).map(({ name, color, description }) => ({ name, color, about: description ?? '' })),
    people: nodes(repository.assignableUsers).map(({ login, name }) => ({ login, name: name ?? '' })),
    milestones: nodes(repository.milestones).map(({ number, title, dueOn }) => ({ number, title, due: dueOn ?? null })),
    more: { labels: cutOf(repository.labels), people: cutOf(repository.assignableUsers), milestones: cutOf(repository.milestones) },
    issueForms: (repository.issueTemplates ?? []).map(({ name, about, title, body }) => ({ name, about: about ?? '', title: title ?? '', body: body ?? '' })),
    pullForms: (repository.pullRequestTemplates ?? []).map(({ filename, body }) => ({ name: (filename ?? '').split('/').at(-1).replace(/\.md$/i, ''), body: body ?? '' })),
  }
}

// branchOf is a branch on GitHub, with the pull requests of it.
export const branchOf = ({ name, target, associatedPullRequests }) => ({
  name,
  sha: target?.oid ?? null,
  at: target?.committedDate ?? null,
  title: target?.messageHeadline ?? '',
  who: target?.author?.user?.login ?? null,
  pulls: nodes(associatedPullRequests).map(({ number, state }) => ({ number, state: state.toLowerCase() })),
})

// localBranches are the branches of this computer: git's own list, a line for each.
export function localBranches(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const [head, name, sha, at, upstream, title] = line.split('\t')
    return { name, sha, at, upstream: upstream || null, title: title ?? '', here: head === '*' }
  })
}
