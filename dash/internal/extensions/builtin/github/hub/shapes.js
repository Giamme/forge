// shapes.js: what gh answers, in the page's own words. A list's question, `gh pr view` and `gh issue view`
// each name things their own way; from here on a pull request is one thing.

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
  const ended = raw.completedAt && !raw.completedAt.startsWith('0001') ? raw.completedAt : null
  return {
    id: `${raw.workflowName ?? ''}/${raw.name || raw.context || 'check'}/${i}`,
    name: raw.name || raw.context || 'check',
    group: raw.workflowName || (raw.context ? 'Other checks' : 'Checks'),
    lamp: lampOf(state),
    word: CHECK_WORDS[state] ?? (state.toLowerCase().replace(/_/g, ' ') || 'waits'),
    from: raw.startedAt && !raw.startedAt.startsWith('0001') ? raw.startedAt : null,
    to: ended,
    url,
    run: action?.[1] ?? null,
    job: action?.[2] ?? null,
  }
}

// ---- lists

const DECISION = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes', REVIEW_REQUIRED: 'review' }
const VERDICT = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes', COMMENTED: 'comment', DISMISSED: 'dismissed', PENDING: 'pending' }

const askedOf = (raw) => nodes(raw.reviewRequests).map((one) => one.requestedReviewer ?? one).map((one) => one.login || one.slug || one.name).filter(Boolean)

const common = (raw) => ({
  number: raw.number,
  title: raw.title,
  url: raw.url,
  at: raw.updatedAt,
  created: raw.createdAt,
  closed: raw.closedAt ?? null,
  author: loginOf(raw.author),
  mine: !!raw.viewerDidAuthor,
  labels: nodes(raw.labels).map(({ name, color }) => ({ name, color })),
  people: nodes(raw.assignees).map(loginOf),
  milestone: raw.milestone ? { title: raw.milestone.title, number: raw.milestone.number } : null,
})

export function pullOf(raw) {
  const merged = raw.state === 'MERGED'
  const last = nodes(raw.commits).at(-1)?.commit
  const checks = raw.statusCheckRollup ? raw.statusCheckRollup.map(checkOf) : null
  return {
    kind: 'pr',
    ...common(raw),
    state: merged ? 'merged' : raw.state === 'CLOSED' ? 'closed' : raw.isDraft ? 'draft' : 'open',
    head: raw.headRefName,
    sha: raw.headRefOid ?? null,
    base: raw.baseRefName,
    baseSha: raw.baseRefOid ?? null,
    fork: !!raw.isCrossRepository,
    plus: raw.additions ?? 0,
    minus: raw.deletions ?? 0,
    conflict: raw.mergeable === 'CONFLICTING',
    decision: DECISION[raw.reviewDecision] ?? null,
    asked: askedOf(raw),
    verdicts: nodes(raw.latestOpinionatedReviews ?? raw.latestReviews).map((one) => ({ who: loginOf(one.author), state: VERDICT[one.state] ?? 'comment' })),
    closes: nodes(raw.closingIssuesReferences).map(({ number }) => number),
    talks: (raw.comments?.totalCount ?? raw.comments?.length ?? 0) + (raw.reviewThreads?.totalCount ?? 0),
    lamp: checks ? worst(checks.map(({ lamp }) => lamp)) : lampOf(last?.statusCheckRollup?.state),
    auto: !!raw.autoMergeRequest,
  }
}

export function issueOf(raw) {
  return {
    kind: 'issue',
    ...common(raw),
    state: raw.state === 'OPEN' ? 'open' : /NOT_PLANNED|DUPLICATE/.test(raw.stateReason ?? '') ? 'dropped' : 'closed',
    talks: raw.comments?.totalCount ?? raw.comments?.length ?? 0,
    likes: raw.reactions?.totalCount ?? 0,
    pulls: nodes(raw.closedByPullRequestsReferences).map(({ number, state }) => ({ number, state: state?.toLowerCase() ?? null })), // `gh issue view` gives no state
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
  id: raw.id,
  // The number of a comment is at the end of its address.
  number: raw.databaseId ?? (Number(/(?:issuecomment-|discussion_r)(\d+)$/.exec(raw.url ?? '')?.[1]) || null),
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

// wholePull is `gh pr view` as one pull request with all that was said, done and checked.
export function wholePull(raw, me) {
  const checks = (raw.statusCheckRollup ?? []).map(checkOf)
  return {
    ...pullOf(raw),
    mine: raw.author?.login === me,
    body: raw.body ?? '',
    merge: { able: raw.mergeable ?? 'UNKNOWN', state: raw.mergeStateStatus ?? 'UNKNOWN' },
    mergedBy: raw.mergedBy ? loginOf(raw.mergedBy) : null,
    merged: raw.mergedAt ?? null,
    from: raw.headRepositoryOwner?.login ?? null,
    checks,
    commits: nodes(raw.commits).map((one) => ({
      sha: one.oid,
      title: one.messageHeadline ?? '',
      text: one.messageBody ?? '',
      at: one.committedDate ?? one.authoredDate,
      who: loginOf(one.authors?.[0]),
    })),
    files: nodes(raw.files).map(({ path, additions, deletions }) => ({ path, plus: additions, minus: deletions })),
    comments: nodes(raw.comments).map(talkOf),
    reviews: nodes(raw.reviews).map((one) => ({ what: 'review', id: one.id, at: one.submittedAt, who: loginOf(one.author), state: VERDICT[one.state] ?? 'comment', body: one.body ?? '', sha: one.commit?.oid ?? null })),
    likes: likesOf(raw.reactionGroups),
    threads: null, // read apart (moreOf)
    events: null,
    can: { write: false, update: false },
  }
}

export function wholeIssue(raw, me) {
  return {
    ...issueOf(raw),
    mine: raw.author?.login === me,
    body: raw.body ?? '',
    pinned: !!raw.isPinned,
    comments: nodes(raw.comments).map(talkOf),
    likes: likesOf(raw.reactionGroups),
    events: null,
    can: { write: false },
  }
}

// moreOf is what `gh pr view` does not say: the review threads, and what this person may do.
export function moreOf(raw) {
  return {
    can: { write: !!raw.viewerCanUpdate, update: !!raw.viewerCanUpdateBranch },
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
      }
    }),
  }
}

// ---- what happened to one

const named = (one) => one?.login || one?.slug || 'someone'
const thing = (one) => (one?.number ? { number: one.number, title: one.title, url: one.url, pr: /\/pull\/\d+/.test(one.url ?? '') } : null)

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
  ClosedEvent: ({ stateReason, closer }) => ({ icon: 'circle-check', tone: 'closed', say: /NOT_PLANNED/.test(stateReason ?? '') ? 'closed this as not planned' : /DUPLICATE/.test(stateReason ?? '') ? 'closed this as a duplicate' : 'closed this', about: thing(closer), sha: closer?.oid }),
  ReopenedEvent: () => ({ icon: 'circle-dot', tone: 'open', say: 'reopened this' }),
  CrossReferencedEvent: ({ source, willCloseTarget }) => (thing(source) ? { icon: 'link', say: willCloseTarget ? 'will close this with' : 'named this in', about: thing(source) } : null),
  HeadRefDeletedEvent: () => ({ icon: 'git-branch', say: 'deleted the branch' }),
  BaseRefChangedEvent: ({ previousRefName, currentRefName }) => ({ icon: 'git-branch', say: `changed where this goes from ${previousRefName} to ${currentRefName}` }),
  PinnedEvent: () => ({ icon: 'pin', say: 'pinned this' }),
  UnpinnedEvent: () => ({ icon: 'pin', say: 'unpinned this' }),
  TransferredEvent: () => ({ icon: 'arrow-right', say: 'moved this here from another repository' }),
  LockedEvent: () => ({ icon: 'lock', say: 'locked the conversation' }),
  UnlockedEvent: () => ({ icon: 'lock', say: 'opened the conversation again' }),
}

export function eventsOf(raw) {
  return nodes(raw.timelineItems).flatMap((one) => {
    const event = EVENTS[one.__typename]?.(one)
    return event ? [{ what: 'event', at: one.createdAt, who: named(one.actor), ...event }] : []
  })
}

// ---- what a form chooses from

export function choicesOf({ viewer, repository }) {
  return {
    me: viewer?.login ?? null,
    labels: nodes(repository.labels).map(({ name, color, description }) => ({ name, color, about: description ?? '' })),
    people: nodes(repository.assignableUsers).map(({ login, name }) => ({ login, name: name ?? '' })),
    milestones: nodes(repository.milestones).map(({ number, title, dueOn }) => ({ number, title, due: dueOn ?? null })),
    issueForms: (repository.issueTemplates ?? []).map(({ name, about, title, body }) => ({ name, about: about ?? '', title: title ?? '', body: body ?? '' })),
    pullForms: (repository.pullRequestTemplates ?? []).map(({ filename, body }) => ({ name: (filename ?? '').split('/').at(-1).replace(/\.md$/i, ''), body: body ?? '' })),
  }
}

// branchesOf are the branches of this computer: git's own list, a line for each.
export function localBranches(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const [head, name, sha, at, upstream, title] = line.split('\t')
    return { name, sha, at, upstream: upstream || null, title: title ?? '', here: head === '*' }
  })
}
