// The GitHub extension's own reading of what gh and git answer: its hub/, with no page.
import { describe, expect, it, vi } from 'vitest'
import { pullLine } from '../../../internal/extensions/builtin/github/hub/behind.js'
import { besides, changedWords, linesOn, marksOf, pairsOf, parseDiff, patchOf } from '../../../internal/extensions/builtin/github/hub/diff.js'
import { Drafts, empty, reviewOf, told } from '../../../internal/extensions/builtin/github/hub/draft.js'
import { begun, facets, fits, parseQuery, termAt, textOf, toSearch, withTerm, withTerms } from '../../../internal/extensions/builtin/github/hub/filter.js'
import { Gh, Trouble, troubleIn, troubleOf } from '../../../internal/extensions/builtin/github/hub/gh.js'
import { Looked } from '../../../internal/extensions/builtin/github/hub/looked.js'
import { held, silent, stageOf, wayInto, waysInto, whyOf } from '../../../internal/extensions/builtin/github/hub/next.js'
import { placed, placeOf, rangeOf, saysOf, spanOf } from '../../../internal/extensions/builtin/github/hub/places.js'
import { checkOf, eventsOf, issueOf, localBranches, moreOf, pullOf, repoOf, wholePull } from '../../../internal/extensions/builtin/github/hub/shapes.js'
import { aboutOf, changeOf, partsOf, spotOf, suggestionOf } from '../../../internal/extensions/builtin/github/hub/suggest.js'
import { quoted, standOf, talkOf } from '../../../internal/extensions/builtin/github/hub/talk.js'
import { Ticks } from '../../../internal/extensions/builtin/github/hub/ticks.js'
import { branchesFor, branchesOfRun, findingLine, goalOf, issueFrom, issuesNamed, loneRuns, pullOfRun, runsHere, runsOfPull, runState } from '../../../internal/extensions/builtin/github/hub/ties.js'
import { ago, due, inBytes, initials, lasted, listed, plural } from '../../../internal/extensions/builtin/github/hub/words.js'
import { fakeBridge } from './fake-bridge.js'
import { manifestOf } from './github-world.js'

describe('times and counts', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  it('are said as a person would', () => {
    expect(['2026-12-22T11:59:40Z', '2026-12-22T11:20:00Z', '2026-12-22T03:00:00Z', '2026-12-18T12:00:00Z', '2026-11-03T12:00:00Z', '2025-11-03T12:00:00Z', null].map((iso) => ago(iso, now))).toEqual(['now', '40 min ago', '9 h ago', '4 days ago', '3 Nov', '3 Nov 2025', ''])
    expect(['2026-12-22T08:00:00Z', '2026-12-23T08:00:00Z', '2026-12-20T08:00:00Z', '2027-02-01T08:00:00Z'].map((iso) => due(iso, now))).toEqual(['due today', 'due in 1 day', '2 days late', 'due 1 Feb 2027'])
    expect([['0', '8'], ['0', '125'], ['0', '3840'], ['0', '7200']].map(([a, b]) => lasted(new Date(a * 1000).toISOString(), new Date(b * 1000).toISOString()))).toEqual(['8 s', '2 min 5 s', '1 h 4 min', '2 h'])
    expect([plural(1, 'check'), plural(1200, 'check'), listed(['a']), listed(['a', 'b', 'c'])]).toEqual(['1 check', '1,200 checks', 'a', 'a, b and c'])
    expect([1, 940, 1480, 48_300, 2_350_000].map(inBytes)).toEqual(['1 byte', '940 bytes', '1.5 KB', '48 KB', '2.4 MB'])
    expect(['ada-lovelace', 'bob', 'dependabot[bot]', 'acme/web', ''].map(initials)).toEqual(['AL', 'BO', 'DE', 'AW', '?'])
  })
})

describe('gh', () => {
  const answer = (value, more = {}) => ({ code: 0, stdout: JSON.stringify(value), stderr: '', truncated: false, ...more })

  it('reads three things at a time, what is wanted soon first, and never the same twice', async () => {
    const going = []
    const act = vi.fn((action) => new Promise((resolve) => going.push({ action, end: () => resolve(answer({ action })) })))
    const gh = new Gh({ act })
    const all = ['a', 'b', 'c', 'd', 'e', 'a'].map((action) => gh.read(action))
    const first = gh.read('now', {}, { soon: true })
    expect(going.map(({ action }) => action)).toEqual(['a', 'b', 'c'])
    going[0].end()
    await vi.waitFor(() => expect(going).toHaveLength(4))
    expect(going[3].action).toBe('now')
    for (let i = 1; i < 6; i++) {
      await vi.waitFor(() => expect(going[i]).toBeDefined())
      going[i].end()
    }
    expect(await first).toEqual({ action: 'now' })
    expect((await Promise.all(all)).map(({ action }) => action)).toEqual(['a', 'b', 'c', 'd', 'e', 'a'])
    expect(act).toHaveBeenCalledTimes(6)
  })

  it('reads what a person looks at before its parts, and what was wanted last before what was wanted first', async () => {
    const going = []
    const gh = new Gh({ act: (action) => new Promise((resolve) => going.push({ action, end: () => resolve(answer({})) })) })
    for (const action of ['a', 'b', 'c', 'list']) gh.read(action)
    gh.read('parts of 1', {}, { soon: true })
    gh.read('thing 1', {}, { soon: 2 })
    gh.read('parts of 2', {}, { soon: true })
    gh.read('thing 2', {}, { soon: 2 })
    for (let i = 0; i < 8; i++) {
      await vi.waitFor(() => expect(going[i]).toBeDefined())
      going[i].end()
    }
    expect(going.map(({ action }) => action).slice(3)).toEqual(['thing 2', 'thing 1', 'parts of 2', 'parts of 1', 'list'])
  })

  it('gives an answer again while it is young, and none after a change', async () => {
    const act = vi.fn(async () => answer([1]))
    const gh = new Gh({ act })
    await gh.read('labels', {}, { age: 1000 })
    await gh.read('labels', {}, { age: 1000 })
    expect(act).toHaveBeenCalledTimes(1)
    await gh.change('label-new', { label: 'x' })
    await gh.read('labels', {}, { age: 1000 })
    expect(act).toHaveBeenCalledTimes(3)
  })

  it('keeps no answer that nobody takes twice, and none for long', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const gh = new Gh({ act: async () => answer([1]) })
    await gh.read('log')
    await gh.read('labels', {}, { age: 1000 })
    expect([...gh.kept.keys()]).toEqual(['["labels",{}]'])
    vi.setSystemTime(Date.now() + 11 * 60_000)
    await gh.read('repo', {}, { age: 1000 })
    expect([...gh.kept.keys()]).toEqual(['["repo",{}]'])
    vi.useRealTimers()
  })

  it('waits its turn while the app is busy, and takes a no for an answer', async () => {
    let busy = 2
    const gh = new Gh({
      async act(action) {
        if (action === 'no') throw Object.assign(new Error('the user said no'), { kind: 'cancelled' })
        if (busy-- > 0) throw Object.assign(new Error('4 at once'), { kind: 'busy' })
        return answer({ ok: true })
      },
    })
    expect(await gh.read('repo')).toEqual({ ok: true })
    expect(await gh.change('no')).toBeNull()
  })

  it('gives the address of what was changed, not all that GitHub answers: the app shows it to the person', () => {
    const { actions } = manifestOf('github')
    const sends = Object.entries(actions).filter(([, { changes, run }]) => changes && run[1] === 'api' && !run.includes('graphql') && !run.includes('DELETE'))
    expect(sends.length).toBeGreaterThan(8)
    expect(sends.filter(([, { run }]) => run.at(-2) !== '--jq').map(([name]) => name)).toEqual([])
  })

  it('says what is wrong in words, from what gh really writes', () => {
    const kinds = {
      'signed-out': [{ code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable' }, { code: 1, stderr: 'HTTP 401: Bad credentials (https://api.github.com/graphql)\nTry authenticating with:  gh auth login' }],
      'no-git': [{ code: 1, stderr: 'failed to run git: fatal: not a git repository (or any of the parent directories): .git\n' }],
      'no-repo': [{ code: 1, stderr: 'no git remotes found\n' }, { code: 1, stderr: 'none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`' }],
      offline: [{ code: 1, stderr: 'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com' }, { code: 1, stderr: 'Post "https://api.github.com/graphql": dial tcp 1.2.3.4:443: connect: connection refused' }],
      limit: [{ code: 1, stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)' }],
      gone: [{ code: 1, stderr: 'GraphQL: Could not resolve to a PullRequest with the number of 999. (repository.pullRequest)' }],
      hidden: [{ code: 1, stderr: "gh: Could not resolve to a Repository with the name 'acme/shop'." }],
      sso: [{ code: 1, stderr: 'gh: Resource protected by organization SAML enforcement. You must grant your OAuth token access to this organization.\nAuthorize in your web browser: https://github.com/orgs/acme/sso?authorization_request=A1' }],
      slow: [{ code: 1, stderr: 'gh: HTTP 502' }, { code: 1, stderr: 'gh: We couldn’t respond to your request in time. Sorry about that. (HTTP 504)' }],
      old: [{ code: 1, stderr: 'unknown flag: --force\n\nUsage:  gh run cancel [<run-id>] [flags]' }, { code: 1, stderr: 'unknown command "update-branch" for "gh pr"' }],
      denied: [{ code: 1, stderr: 'GraphQL: Resource not accessible by personal access token (mergePullRequest)' }],
      other: [{ code: 1, stderr: 'X Pull request acme/shop#12 is not mergeable: the head branch is not up to date.' }],
    }
    for (const [kind, all] of Object.entries(kinds)) for (const one of all) expect([one.stderr, troubleOf(one).kind]).toEqual([one.stderr, kind])
    expect(troubleOf(kinds.gone[0]).detail).toBe('Could not resolve to a PullRequest with the number of 999. (repository.pullRequest)')
    expect(troubleOf(kinds.other[0]).message).toBe('Pull request acme/shop#12 is not mergeable: the head branch is not up to date.')
    expect(troubleIn(Object.assign(new Error('gh is not installed here'), { kind: 'unavailable' })).kind).toBe('missing')
    expect(troubleIn(Object.assign(new Error('the action runs in the picked project, and none is picked'), { kind: 'unavailable' })).kind).toBe('unpicked')
    expect(new Trouble('offline').whole).toBe(true)
    expect(new Trouble('gone').whole).toBe(false)
    expect(troubleOf(kinds.sso[0]).link).toBe('https://github.com/orgs/acme/sso?authorization_request=A1')
  })

  it('gives the reason of a refusal, which gh leaves in the answer', () => {
    const refused = (errors) => troubleOf({ code: 1, stderr: 'gh: Unprocessable Entity (HTTP 422)\n', stdout: JSON.stringify({ message: 'Unprocessable Entity', errors, status: '422' }) }).detail
    expect(refused(['Can not approve your own pull request'])).toBe('Can not approve your own pull request (HTTP 422)')
    expect(refused([{ resource: 'Milestone', code: 'already_exists', field: 'title' }, { message: 'due_on is not a date' }])).toBe('title already exists, due_on is not a date (HTTP 422)')
    expect(refused([])).toBe('Unprocessable Entity (HTTP 422)')
    expect(troubleOf({ code: 1, stderr: 'gh: Not Found (HTTP 404)', stdout: '{"message":"Not Found"}' }).detail).toBe('Not Found (HTTP 404)')
  })

  it('says when a smaller question may be answered, and what did not work', () => {
    const busy = troubleOf({ code: 1, stderr: 'gh: HTTP 502' })
    const late = troubleIn(Object.assign(new Error('the action took longer than 30 s'), { kind: 'timeout' }))
    const large = troubleIn(Object.assign(new Error('4 MB'), { kind: 'too_large' }))
    expect([busy, late, large, new Trouble('offline')].map(({ kind, less }) => [kind, less])).toEqual([['slow', true], ['slow', false], ['large', true], ['offline', false]])
    expect(large.told('The changes could not be read')).toEqual({ title: 'The changes could not be read', description: 'GitHub’s answer is larger than the app takes' })
    expect(busy.told('The changes could not be read').title).toBe('GitHub did not answer in time')
    const old = troubleOf({ code: 1, stderr: 'unknown flag: --force' })
    expect([old.whole, old.told('It could not be stopped')]).toEqual([false, { title: 'This gh is too old for that', description: 'Update gh, then try again. It said: unknown flag: --force' }])
  })

  it('takes an answer that lacks a part, and refuses one that was cut', async () => {
    const gh = (result) => new Gh({ act: async () => result })
    expect(await gh({ code: 1, stdout: '{"data":{"repository":{"a":1}},"errors":[{"message":"no"}]}', stderr: 'gh: no' }).read('x')).toEqual({ repository: { a: 1 } })
    await expect(gh({ code: 1, stdout: '{"data":{"repository":null},"errors":[{"message":"Could not resolve to a Repository"}]}', stderr: 'gh: Could not resolve to a Repository' }).read('x')).rejects.toMatchObject({ kind: 'hidden' })
    await expect(gh({ code: 0, stdout: '{"a":', stderr: '', truncated: true }).read('x')).rejects.toMatchObject({ kind: 'large' })
    expect(await gh({ code: 0, stdout: 'diff', stderr: '', truncated: true }).read('x', {}, { raw: true })).toEqual({ text: 'diff', cut: true })
  })
})

const listed12 = {
  number: 12, title: 'Sign in with a passkey', url: 'https://github.com/acme/shop/pull/12', state: 'OPEN', isDraft: false, createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-22T10:00:00Z',
  headRefName: 'fix/login', headRefOid: 'a'.repeat(40), baseRefName: 'main', additions: 30, deletions: 4, mergeable: 'MERGEABLE', reviewDecision: 'REVIEW_REQUIRED', viewerDidAuthor: false,
  author: { login: 'ada' }, labels: { nodes: [{ name: 'ui', color: 'd4c5f9' }] }, assignees: { nodes: [{ login: 'bob' }] }, milestone: { title: '1.0', number: 1 }, comments: { totalCount: 2 }, reviewThreads: { totalCount: 1 },
  reviewRequests: { nodes: [{ requestedReviewer: { login: 'cleo' } }, { requestedReviewer: { slug: 'web' } }, null] }, latestOpinionatedReviews: { nodes: [] }, closingIssuesReferences: { nodes: [{ number: 7 }] },
  commits: { totalCount: 3, nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] }, autoMergeRequest: null,
}

describe('a pull request', () => {
  it('is the same from a list and by itself, where it says more', () => {
    const row = pullOf(listed12)
    expect(row).toMatchObject({ kind: 'pr', number: 12, state: 'open', head: 'fix/login', base: 'main', asked: ['cleo', 'web'], closes: [7], talks: 3, lamp: 'green', decision: 'review', author: 'ada', people: ['bob'], milestone: { title: '1.0' } })
    const page = (nodes, before = null) => ({ totalCount: nodes.length + (before ? 40 : 0), pageInfo: { hasPreviousPage: !!before, startCursor: before }, nodes })
    const whole = wholePull({
      ...listed12,
      viewerDidAuthor: true,
      viewerCanUpdate: true,
      changedFiles: 324,
      last: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] },
      commits: { totalCount: 140, nodes: [{ commit: { oid: 'b'.repeat(40), messageHeadline: 'One', author: { name: 'Ada A.', user: { login: 'ada' } }, committedDate: 'x' } }, { commit: { oid: 'c'.repeat(40), messageHeadline: 'Two', author: { name: 'Somebody', user: null }, committedDate: 'x' } }] },
      closingIssuesReferences: { nodes: [{ number: 7, title: 'x', url: 'https://github.com/acme/shop/issues/7' }, { number: 7, title: 'Of the lamps', url: 'https://github.com/acme/lamps/issues/7' }] },
      comments: page([{ databaseId: 4, body: 'Hm', createdAt: 'x', author: null }], 'cut'),
      reviews: page([]),
    })
    expect(whole).toMatchObject({ kind: 'pr', number: 12, asked: ['cleo', 'web'], lamp: 'red', mine: true, files: 324, sum: 140, said: 41, before: { comments: 'cut', reviews: null }, can: { write: true }, threads: null, checks: null })
    expect(whole.commits.map(({ who }) => who)).toEqual(['ada', 'Somebody'])
    expect(whole.comments).toMatchObject([{ number: 4, who: 'ghost' }])
    // The numbers of another repository mean nothing here.
    expect(whole).toMatchObject({ closes: [7], closesAway: [{ number: 7, title: 'Of the lamps', away: 'acme/lamps' }] })
  })

  it('waits for one thing, and says why', () => {
    const pull = (more) => pullOf({ ...listed12, ...more })
    const stages = [
      [{}, 'cleo', 'you', ['you were asked for a review']],
      [{}, 'ada', 'review', ['waits for cleo and web']],
      [{ isDraft: true }, 'cleo', 'draft', ['you were asked for a review']],
      [{ mergeable: 'CONFLICTING' }, 'ada', 'mend', ['conflicts with main', 'waits for cleo and web']],
      [{ reviewDecision: 'CHANGES_REQUESTED', latestOpinionatedReviews: { nodes: [{ state: 'CHANGES_REQUESTED', author: { login: 'bob' } }] } }, 'ada', 'mend', ['bob asked for changes']],
      [{ reviewDecision: 'APPROVED' }, 'ada', 'ready', ['approved, and nothing holds it back']],
      [{ reviewDecision: null, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'PENDING' } } }] } }, 'ada', 'running', ['checks are running']],
      [{ reviewDecision: null, commits: { nodes: [{ commit: { statusCheckRollup: null } }] } }, 'ada', 'ready', ['nothing holds it back']],
    ]
    for (const [more, me, stage, why] of stages) expect([stageOf(pull(more), me), whyOf(pull(more), me)]).toEqual([stage, why])
  })

  it('says how its reviews stand', () => {
    const verdicts = (...all) => ({ ...pullOf(listed12), decision: null, asked: [], verdicts: all.map(([who, state]) => ({ who, state })) })
    expect(standOf(verdicts(['bob', 'approved'], ['cleo', 'changes']))).toEqual({ lamp: 'red', title: 'cleo asked for changes' })
    expect(standOf(verdicts(['bob', 'approved'], ['cleo', 'approved']))).toEqual({ lamp: 'green', title: 'bob and cleo approved' })
    expect(standOf(verdicts())).toEqual({ lamp: 'off', title: 'No review yet' })
    expect(standOf(pullOf(listed12))).toEqual({ lamp: 'hollow-amber', title: 'Waits for cleo, web' })
  })

  const rule = (type, parameters = null) => ({ type, parameters })
  const into = (refUpdateRule, ...rules) => wholePull({ ...listed12, reviewDecision: null, reviewRequests: { nodes: [] }, mergeStateStatus: 'BLOCKED', baseRef: { refUpdateRule, rules: { nodes: rules } } })
  it('knows what its base branch wants, from its rules and from its older protection', () => {
    const asks = (count, methods, threads = false) => rule('PULL_REQUEST', { allowedMergeMethods: methods, requiredApprovingReviewCount: count, requiredReviewThreadResolution: threads })
    const old = { requiredApprovingReviewCount: 1, requiredStatusCheckContexts: ['lint', null], requiresConversationResolution: false, requiresLinearHistory: false }
    expect(into(null, rule('DELETION'), asks(0, ['MERGE']), rule('REQUIRED_STATUS_CHECKS', { requiredStatusChecks: [{ context: 'Tests passed' }] })).rules).toEqual({ ways: ['merge'], checks: ['Tests passed'], approvals: 0, threads: false })
    expect(into(old, asks(2, null, true), rule('REQUIRED_STATUS_CHECKS', { requiredStatusChecks: [{ context: 'lint' }, { context: 'unit' }] })).rules).toEqual({ ways: ['merge', 'squash', 'rebase'], checks: ['lint', 'unit'], approvals: 2, threads: true })
    expect([into({ ...old, requiresLinearHistory: true }), into(null, rule('REQUIRED_LINEAR_HISTORY'))].map(({ rules }) => rules.ways)).toEqual([['squash', 'rebase'], ['squash', 'rebase']])
    // The branch is gone, or the person may not see its rules.
    for (const baseRef of [null, { refUpdateRule: null, rules: null }, undefined]) expect(wholePull({ ...listed12, baseRef }).rules).toEqual({ ways: ['merge', 'squash', 'rebase'], checks: [], approvals: 0, threads: false })
  })

  it('is merged in a way of the repository that its base branch takes', () => {
    const repo = { methods: ['merge', 'squash'], method: 'squash' }
    const only = (...ways) => into(null, rule('PULL_REQUEST', { allowedMergeMethods: ways }))
    expect([waysInto(only('MERGE', 'REBASE'), repo), wayInto(only('MERGE', 'REBASE'), repo, 'squash')]).toEqual([['merge'], 'merge'])
    expect([wayInto(only('MERGE', 'SQUASH'), repo), wayInto(only('MERGE', 'SQUASH'), repo, 'merge')]).toEqual(['squash', 'merge'])
    expect(waysInto(only('REBASE'), repo)).toEqual(['merge', 'squash']) // they rule each other out: GitHub says so
  })

  it('says what else holds it back once it was read by itself', () => {
    const lint = rule('REQUIRED_STATUS_CHECKS', { requiredStatusChecks: [{ context: 'lint' }, { context: 'unit' }] })
    const talks = rule('PULL_REQUEST', { requiredReviewThreadResolution: true })
    const passed = [{ name: 'lint', lamp: 'green' }]
    expect(whyOf({ ...into(null, lint, talks), checks: passed, threads: [{ done: false }, { done: true }] }, 'ada')).toEqual(['unit has not reported yet', '1 conversation on its lines has to be resolved'])
    expect(whyOf({ ...into(null), merge: { able: 'MERGEABLE', state: 'BEHIND' } }, 'ada')).toEqual(['it has to be brought up to date with main'])
    expect(whyOf({ ...into(null), merge: { able: 'UNKNOWN', state: 'UNKNOWN' } }, 'ada')).toEqual(['GitHub is still looking for conflicts'])
    expect(whyOf(into(null), 'ada')).toEqual(['a rule of main holds it back'])
    expect(whyOf({ ...into(null), queue: 'has' }, 'ada')).toEqual(['nothing holds it back'])
    expect([held(into(null)), held({ ...into(null), queue: 'has' }), held(pullOf(listed12))]).toEqual([true, false, false])
    // What was not read is not missing.
    expect([silent(into(null, lint)), silent({ ...into(null, lint), checks: [], lacks: { checks: {} } }), silent(pullOf(listed12))]).toEqual([[], [], []])
  })
})

it('knows what a repository allows', () => {
  const raw = { nameWithOwner: 'acme/shop', url: 'https://github.com/acme/shop', defaultBranchRef: { name: 'dev' }, viewerPermission: 'TRIAGE', mergeCommitAllowed: false, squashMergeAllowed: true, rebaseMergeAllowed: true, viewerDefaultMergeMethod: 'MERGE' }
  expect(repoOf(raw)).toMatchObject({ slug: 'acme/shop', owner: 'acme', name: 'shop', host: 'github.com', base: 'dev', writes: false, helps: true, methods: ['squash', 'rebase'], method: 'squash', issues: true })
  expect(repoOf({ ...raw, viewerPermission: 'ADMIN', isArchived: true })).toMatchObject({ writes: false, helps: false, archived: true })
})

it('reads issues, checks and branches', () => {
  expect(issueOf({ number: 7, title: 'x', state: 'CLOSED', stateReason: 'NOT_PLANNED', url: 'https://github.com/acme/shop/issues/7', comments: { totalCount: 2 }, closedByPullRequestsReferences: { nodes: [{ number: 12, state: 'OPEN', url: 'https://github.com/acme/shop/pull/12' }] } })).toMatchObject({ state: 'dropped', talks: 2, pulls: [{ number: 12, state: 'open', pr: true, away: null }] })
  expect([
    checkOf({ __typename: 'CheckRun', name: 'unit', checkSuite: { workflowRun: { workflow: { name: 'CI' } } }, status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://github.com/acme/shop/actions/runs/81/job/4', isRequired: true }),
    checkOf({ __typename: 'StatusContext', context: 'deploy', state: 'PENDING', targetUrl: 'https://x.y' }),
  ]).toMatchObject([{ name: 'unit', group: 'CI', lamp: 'red', word: 'failed', run: '81', job: '4', needed: true }, { name: 'deploy', group: 'Other checks', lamp: 'amber', word: 'waits', run: null, needed: false }])
  expect(['SUCCESS', 'SKIPPED', 'NEUTRAL', 'TIMED_OUT', 'ACTION_REQUIRED', ''].map((conclusion) => checkOf({ name: 'a', conclusion, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS' })).map(({ lamp, word }) => `${lamp} ${word}`)).toEqual(['green passed', 'off left out', 'off no verdict', 'red ran out of time', 'red needs you', 'amber running'])
  expect(localBranches('*\tfeat/a\tabc\t2026-12-22T10:00:00+01:00\torigin/feat/a\tAdd a\tb\n \tmain\tdef\t2026-12-20T10:00:00+01:00\t\tFirst\n')).toEqual([
    { name: 'feat/a', sha: 'abc', at: '2026-12-22T10:00:00+01:00', upstream: 'origin/feat/a', title: 'Add a', here: true },
    { name: 'main', sha: 'def', at: '2026-12-20T10:00:00+01:00', upstream: null, title: 'First', here: false },
  ])
})

describe('a branch of this computer that GitHub is ahead of', () => {
  it('is brought up to date by one line, whether it is checked out or not', () => {
    const of = (more) => pullLine({ name: 'main', here: true, upstream: 'origin/main', ...more })
    expect([of(), of({ upstream: null }), of({ here: false }), of({ here: false, upstream: 'theirs/trunk' })]).toEqual(['git pull', 'git pull origin main', 'git fetch origin main:main', 'git fetch theirs trunk:main'])
  })

  it('has no line where its name could be more than a name to a shell', () => {
    for (const name of ['a;b', '$(id)', "it's", '-x', 'a b']) expect([name, pullLine({ name, here: false, upstream: null })]).toEqual([name, null])
  })
})

describe('a diff', () => {
  const text = [
    'diff --git a/src/login.ts b/src/login.ts', 'index 1..2 100644', '--- a/src/login.ts', '+++ b/src/login.ts', '@@ -1,4 +1,5 @@ export function login()', ' import a', '-const tries = 3', '-- not a header', '+const tries = 5', '+++ nor this', '+', ' end', '\\ No newline at end of file',
    'diff --git a/old name.txt b/new name.txt', 'similarity index 90%', 'rename from old name.txt', 'rename to new name.txt', '--- a/old name.txt', '+++ b/new name.txt', '@@ -3 +3 @@', '-a', '+b',
    'diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"', 'new file mode 100644', '--- /dev/null', '+++ "b/caf\\303\\251.txt"', '@@ -0,0 +1 @@', '+hello',
    'diff --git a/logo.png b/logo.png', 'deleted file mode 100644', 'Binary files a/logo.png and /dev/null differ',
    'diff --git a/run.sh b/run.sh', 'old mode 100644', 'new mode 100755', '',
  ].join('\n')

  it('is files with their hunks and lines', () => {
    const [login, renamed, cafe, logo, run] = parseDiff(text)
    expect(login).toMatchObject({ path: 'src/login.ts', from: null, kind: 'changed', plus: 3, minus: 2 })
    expect(login.hunks[0]).toMatchObject({ old: 1, new: 1, about: 'export function login()' })
    expect(login.hunks[0].lines.map(({ kind, text: words, old, new: now, end }) => [kind, words, old, now, end])).toEqual([
      [' ', 'import a', 1, 1, false], ['-', 'const tries = 3', 2, null, false], ['-', '- not a header', 3, null, false], ['+', 'const tries = 5', null, 2, false], ['+', '++ nor this', null, 3, false], ['+', '', null, 4, false], [' ', 'end', 4, 5, true],
    ])
    expect(renamed).toMatchObject({ path: 'new name.txt', from: 'old name.txt', kind: 'renamed', plus: 1, minus: 1 })
    expect(cafe).toMatchObject({ path: 'café.txt', kind: 'added', plus: 1, minus: 0 })
    expect(logo).toMatchObject({ path: 'logo.png', kind: 'deleted', binary: true, hunks: [] })
    expect(run).toMatchObject({ path: 'run.sh', mode: ['100644', '100755'], hunks: [] })
  })

  it('is read from GitHub’s list of files too', () => {
    expect(patchOf({ filename: 'a.ts', status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1,2 @@\n a\n+b' })).toMatchObject({ path: 'a.ts', kind: 'changed', plus: 1, cut: false, hunks: [{ lines: [{ text: 'a' }, { text: 'b' }] }] })
    expect(patchOf({ filename: 'big.json', status: 'added', additions: 9000, deletions: 0 })).toMatchObject({ kind: 'added', plus: 9000, cut: true, hunks: [] })
    // It does not say which files hold no text.
    const empty = (filename, status = 'added') => patchOf({ filename, status, additions: 0, deletions: 0 })
    expect([empty('logo.PNG'), empty('src/index.ts'), empty('new.png', 'renamed')].map(({ binary, cut }) => [binary, cut])).toEqual([[true, false], [false, false], [false, false]])
  })

  it('marks nothing in a line that nobody reads to its end', () => {
    const lines = (length) => [{ kind: '-', text: 'x'.repeat(length) }, { kind: '+', text: `${'x'.repeat(length)} y` }]
    expect([marksOf(lines(2000)).size, marksOf(lines(2001)).size]).toEqual([0, 0])
    expect(marksOf([{ kind: '-', text: 'const tries = 3' }, { kind: '+', text: 'const tries = 5' }]).size).toBe(2)
  })

  it('knows which words of a line are new', () => {
    const marks = (a, b) => changedWords(a, b).map((spans, side) => spans.map(([from, to]) => [a, b][side].slice(from, to)))
    expect(marks('const tries = 3', 'const tries = 5')).toEqual([['3'], ['5']])
    expect(marks('return login(user)', 'return await login(user, now)')).toEqual([[], ['await ', ', now']])
    expect(marks('a(b, c)', 'a(d, e)')).toEqual([['b, c'], ['d, e']])
    expect(marks('a completely other line', 'nothing of this is alike here')).toEqual([[], []])
    expect(marks('', '')).toEqual([[], []])
  })

  it('marks the spaces a line moved by only where nothing else of it changed', () => {
    expect(changedWords('  if (a) {', '    if (a) {')).toEqual([[], [[2, 4]]])
    expect(changedWords('    x = 1', '  x = 1')).toEqual([[[2, 4]], []])
    expect(changedWords('  if (a) {', '    if (b) {')).toEqual([[[6, 7]], [[8, 9]]])
  })

  it('says which lines a comment can be on', () => {
    const [login, renamed] = parseDiff(text)
    expect([linesOn(login, 'new'), linesOn(login, 'old'), linesOn(renamed, 'old')]).toEqual([[[1, 5]], [[2, 3]], [[3, 3]]])
  })

  it('stands in two columns', () => {
    const lines = parseDiff(text)[0].hunks[0].lines
    expect([...pairsOf(lines)]).toEqual([[1, 3], [3, 1], [2, 4], [4, 2]])
    expect(besides(lines)).toEqual([[0, 0], [1, 3], [2, 4], [null, 5], [6, 6]])
  })
})

describe('a comment on lines', () => {
  const piece = ({ old = 1, now = 1, lines }) => `@@ -${old},${lines.filter((line) => line[0] !== '+').length} +${now},${lines.filter((line) => line[0] !== '-').length} @@\n${lines.join('\n')}\n`
  const fileOf = (...hunks) => parseDiff(`diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n${hunks.map(piece).join('')}`)[0]
  const before = fileOf({ lines: [' const a = 1', '-const b = 2', '+const b = 3', ' }', '+go(a)', ' }'] }, { old: 40, now: 41, lines: [' }', '+go(b)', ' last()'] })
  const at = (line, more = {}) => {
    const one = { path: 'a.ts', side: 'new', line, ...more }
    return { ...one, says: saysOf(before, one) }
  }

  it('goes on as far as the piece of the changes that it is in', () => {
    expect([rangeOf(before, 'new', 2, 4), rangeOf(before, 'new', 4, 42), rangeOf(before, 'new', 42, 2), rangeOf(before, 'old', 2, 40)]).toEqual([{ from: 2, to: 4 }, { from: 4, to: 5 }, { from: 41, to: 42 }, { from: 2, to: 2 }])
    expect([spanOf({ line: 4 }), spanOf({ line: 4, from: 4 }), spanOf({ line: 4, from: 2 })]).toEqual(['line 4', 'line 4', 'lines 2 to 4'])
  })

  it('finds its lines by what they say when others came before them', () => {
    const now = fileOf({ lines: ['+// new', '+// too', ' const a = 1', '-const b = 2', '+const b = 3', ' }', '+go(a)', ' }'] }, { old: 40, now: 43, lines: [' }', '+go(b)', ' last()'] })
    expect([at(1), at(2), at(4), at(42), at(4, { from: 2 })].map((one) => placeOf(now, one))).toEqual([{ line: 3, from: 3 }, { line: 4, from: 4 }, { line: 6, from: 6 }, { line: 44, from: 44 }, { line: 6, from: 4 }])
    // Of the brackets it is the one that stands between the same two.
    expect([at(3), at(5), at(41)].map((one) => placeOf(now, one)?.line)).toEqual([5, 7, 43])
    expect(placeOf(now, at(2, { side: 'old' }))).toEqual({ line: 2, from: 2 })
  })

  it('is lost with its lines, and is not put on others that only look like them', () => {
    const now = fileOf({ lines: [' const a = 1', '-const b = 2', '+const b = 4', ' }', ' stop()', ' }'] })
    expect([at(2), at(4), at(4, { from: 2 }), at(42)].map((one) => placeOf(now, one))).toEqual([null, null, null, null])
    // One that was there before comments knew what their lines say has its number only.
    expect([placeOf(now, { side: 'new', line: 4 }), placeOf(now, { side: 'new', line: 9 })]).toEqual([{ line: 4, from: 4 }, null])
    const renamed = { ...fileOf({ lines: [' const a = 1', '+const b = 3', ' }'] }), path: 'b.ts', from: 'a.ts', kind: 'renamed' }
    expect(placed([renamed], at(2))).toMatchObject({ path: 'b.ts', line: 2, gone: false, lost: false })
    expect([placed([now], at(2)), placed([], at(2))]).toMatchObject([{ path: 'a.ts', line: 2, gone: false, lost: true }, { path: 'a.ts', line: 2, gone: true, lost: true }])
  })
})

describe('a suggestion', () => {
  it('is cut out of what stands around it', () => {
    expect(partsOf('Shorter:\r\n\r\n```suggestion\r\nconst a = 1\r\n\r\nconst b = 2\r\n```\r\nWhat do you think?')).toEqual([{ text: 'Shorter:\n' }, { lines: ['const a = 1', '', 'const b = 2'] }, { text: 'What do you think?' }])
    expect(partsOf('```suggestion\n```')).toEqual([{ lines: [] }])
    expect(partsOf('~~~ suggestion\na\n```\n~~~~')).toEqual([{ lines: ['a', '```'] }])
    expect(partsOf('```suggestion\nnever ends')).toEqual([{ lines: ['never ends'] }])
  })

  it('is not one inside another block, nor a word for the language of one', () => {
    for (const text of ['````md\n```suggestion\na\n```\n````', '```suggestions\na\n```', 'a ```suggestion``` in a line']) expect(partsOf(text)).toEqual([{ text }])
  })

  it('shows what stays at either end of the lines, what goes and what comes', () => {
    const short = (rows) => rows.map(({ kind, text, old, new: now }) => `${old ?? ''}|${now ?? ''}|${kind}${text}`)
    expect(short(changeOf(['a', 'b', 'c'], ['a', 'x', 'y', 'c'], 7))).toEqual(['7|7| a', '8||-b', '|8|+x', '|9|+y', '9|10| c'])
    expect(short(changeOf(['a'], [], 3))).toEqual(['3||-a'])
    expect(short(changeOf(['a', 'a'], ['a'], 1))).toEqual(['1|1| a', '2||-a'])
    expect(short(changeOf(null, ['b'], 4))).toEqual(['|4|+b'])
  })

  it('is for the lines its comment is on', () => {
    const hunk = '@@ -4,3 +4,4 @@ pay()\n a\n-b\n+c\n+d'
    const on = { path: 'src/pay.ts', hunk, line: 6, from: null, was: 6, wasFrom: null }
    expect(aboutOf(on)).toEqual({ path: 'src/pay.ts', from: 6, lines: ['d'] })
    expect(aboutOf({ ...on, from: 5 })).toEqual({ path: 'src/pay.ts', from: 5, lines: ['c', 'd'] })
    // In an older version its lines are those from then. More of them than the piece holds are not known.
    expect(aboutOf({ ...on, line: null, wasFrom: 4 })).toEqual({ path: 'src/pay.ts', from: 4, lines: ['a', 'c', 'd'] })
    expect(aboutOf({ ...on, from: 1 }).lines).toBeNull()
    const [file] = parseDiff(`diff --git a/src/pay.ts b/src/pay.ts\n${hunk}`)
    expect(spotOf(file, { line: 5 })).toEqual({ path: 'src/pay.ts', from: 5, lines: ['c'] })
    expect(spotOf(file, { from: 4, line: 6 }).lines).toEqual(['a', 'c', 'd'])
  })

  it('begins with the lines as they are, and holds blocks of its own', () => {
    const { text, from, to } = suggestionOf(['  a', '  b'])
    expect([text, text.slice(from, to)]).toEqual(['```suggestion\n  a\n  b\n```\n', '  a\n  b'])
    expect(partsOf(suggestionOf(['```js', 'a', '```']).text)).toEqual([{ lines: ['```js', 'a', '```'] }])
  })
})

describe('what a person types to find something', () => {
  const items = [pullOf(listed12), pullOf({ ...listed12, number: 14, title: 'Paginate the search', headRefName: 'feat/pages', author: { login: 'bob' }, labels: { nodes: [{ name: 'good first issue' }] }, isDraft: true, milestone: null })]
  const found = (text, me = 'ada') => items.filter((item) => fits(item, parseQuery(text), me)).map(({ number }) => number)

  it('is words, terms and a number', () => {
    const text = 'author:ada -label:"good first issue" #12 passkey "two words" http://x'
    expect(parseQuery(text)).toEqual({ words: ['passkey', 'two words', 'http://x'], terms: [{ key: 'author', value: 'ada', not: false }, { key: 'label', value: 'good first issue', not: true }], number: 12 })
    expect(textOf(parseQuery(text))).toBe(text)
    const address = (words) => (({ number, repo, tab, words: rest }) => [number, repo, tab, rest.length])(parseQuery(words))
    expect(address('https://github.com/acme/shop/pull/12')).toEqual([12, 'acme/shop', 'talk', 0])
    expect(address('https://ghe.acme.com/acme/shop/pull/12/files#r1')).toEqual([12, 'acme/shop', 'changes', 0])
    expect(address('https://github.com/acme/shop/issues/12#issuecomment-1')).toEqual([12, 'acme/shop', 'talk', 0])
    expect(address('acme/shop#12')).toEqual([12, 'acme/shop', 'talk', 0])
    expect(address('https://github.com/acme/shop/pulls')).toEqual([null, undefined, undefined, 1])
    expect([items[0].number + 1, items[0].number].map((n) => fits({ ...items[0], title: 'About 77' }, parseQuery(`acme/shop#${n}`), 'ada'))).toEqual([false, true])
  })

  it('finds in the list as GitHub would', () => {
    expect(found('')).toEqual([12, 14])
    expect(found('passkey')).toEqual([12])
    expect(found('fix/login')).toEqual([12])
    expect(found('14')).toEqual([14])
    expect(found('author:@me')).toEqual([12])
    expect(found('author:ada author:bob')).toEqual([12, 14])
    expect(found('label:"good first issue"')).toEqual([14])
    expect(found('-label:ui')).toEqual([14])
    expect(found('no:milestone')).toEqual([14])
    expect(found('is:draft')).toEqual([14])
    expect(found('review-requested:@me', 'cleo')).toEqual([12, 14])
    expect(found('checks:failure')).toEqual([])
    expect(found('milestone:1.0 assignee:bob')).toEqual([12])
  })

  it('goes to GitHub’s own search, in this repository', () => {
    expect(toSearch(parseQuery('label:"good first issue" cart'), { slug: 'acme/shop', kind: 'issue', state: 'open' })).toBe('repo:acme/shop is:issue is:open label:"good first issue" cart sort:updated-desc')
    expect(toSearch(parseQuery('is:closed author:@me'), { slug: 'acme/shop', kind: 'pr', state: 'open' })).toBe('repo:acme/shop is:pr is:closed author:@me sort:updated-desc')
    // Of a long text, such as an error message, whole words go: GitHub takes 256 characters of them, and finds no halves.
    const long = toSearch(parseQuery(`label:bug ${'could not read the payment '.repeat(14)}`), { slug: 'acme/shop', kind: 'issue', state: 'open' })
    const [, said] = /^repo:acme\/shop is:issue is:open label:bug (.+) sort:updated-desc$/.exec(long)
    expect(new Set(said.split(' '))).toEqual(new Set(['could', 'not', 'read', 'the', 'payment']))
    expect([said.length > 240, said.length <= 256]).toEqual([true, true])
  })

  it('takes a term from a menu, and gives it back', () => {
    const one = withTerm(parseQuery('cart'), { key: 'author', value: 'ada' }, { single: true })
    expect(textOf(one)).toBe('author:ada cart')
    expect(textOf(withTerm(one, { key: 'author', value: 'bob' }, { single: true }))).toBe('author:bob cart')
    expect(textOf(withTerm(one, { key: 'author', value: 'Ada' }, { single: true }))).toBe('cart')
    expect(facets(items, 'label')).toEqual([{ value: 'good first issue', n: 1 }, { value: 'ui', n: 1 }])
    // Those that were picked from a list take the place of the ones before; what is left out stays left out.
    expect(textOf(withTerms(parseQuery('label:ui -label:bug cart'), 'label', ['a11y', 'two words']))).toBe('-label:bug label:a11y label:"two words" cart')
    expect(textOf(withTerms(parseQuery('label:ui cart'), 'label', []))).toBe('cart')
  })

  it('is known while it is still being typed', () => {
    const term = (text) => termAt(text)
    expect(term('cart author:ad')).toEqual({ key: 'author', value: 'ad', not: false, at: 5, from: 12 })
    expect(term('-label:"good fi')).toEqual({ key: 'label', value: 'good fi', not: true, at: 0, from: 7 })
    expect(['author:', 'cart', 'author:ada ', 'label:"ui"', 'http://x', 'nothing:x'].map((text) => term(text)?.value)).toEqual(['', undefined, undefined, undefined, undefined, undefined])
    // One without a value narrows nothing, and the beginning of a value finds what goes on with it.
    expect([found('author:'), found('is:draft author:')]).toEqual([[12, 14], [14]])
    const typed = (text) => items.filter((item) => fits(item, begun(parseQuery(text)), 'ada')).map(({ number }) => number)
    expect([found('author:bo'), typed('author:bo'), typed('label:"good f'), typed('is:draft author:a')]).toEqual([[], [14], [14], []])
    expect(begun(parseQuery('author:ada cart'))).toBeNull()
  })

  it('knows a team’s and an app’s names too', () => {
    const app = pullOf({ ...listed12, author: { __typename: 'Bot', login: 'renovate' } })
    expect([fits(app, parseQuery('author:app/renovate'), 'ada'), fits(app, parseQuery('author:renovate'), 'ada')]).toEqual([true, true])
    expect(toSearch(parseQuery('author:renovate'), { slug: 'acme/shop', kind: 'pr', state: 'open', apps: new Set(['renovate']) })).toBe('repo:acme/shop is:pr is:open author:app/renovate sort:updated-desc')
    expect(found('review-requested:@me', 'dora')).toEqual([])
    expect(fits({ ...items[0], wanted: true }, parseQuery('review-requested:@me'), 'dora')).toBe(true) // her team was asked
  })
})

describe('the conversation', () => {
  const on = (minute) => new Date(Date.UTC(2026, 11, 22, 10, minute)).toISOString()

  it('is one story, with what belongs together in one entry', () => {
    const more = moreOf({
      reviewThreads: { nodes: [
        { id: 'T1', path: 'a.ts', line: 3, diffSide: 'RIGHT', isResolved: false, comments: { nodes: [{ databaseId: 5, body: 'Why?', createdAt: on(5), author: { login: 'bob' }, pullRequestReview: { id: 'R1' } }] } },
        { id: 'T2', path: 'b.ts', line: null, isOutdated: true, originalLine: 9, diffSide: 'LEFT', isResolved: true, comments: { nodes: [{ databaseId: 6, body: 'Old', createdAt: on(1), author: { login: 'eve' }, pullRequestReview: { id: 'R9' } }] } },
      ] },
    })
    const item = {
      ...more,
      comments: [{ what: 'comment', at: on(7), who: 'ada', body: 'Done' }],
      reviews: [{ what: 'review', id: 'R1', at: on(5), who: 'bob', state: 'comment', body: '' }, { what: 'review', id: 'R2', at: on(6), who: 'ada', state: 'comment', body: ' ' }, { what: 'review', id: 'R3', at: on(9), who: 'bob', state: 'approved', body: '' }],
      commits: [{ sha: '1', at: on(0), who: 'ada' }, { sha: '2', at: on(2), who: 'ada' }, { sha: '3', at: on(3), who: 'ada' }],
      events: eventsOf({ timelineItems: { nodes: [
        { __typename: 'LabeledEvent', createdAt: on(10), actor: { login: 'ada' }, label: { name: 'ui' } }, { __typename: 'UnlabeledEvent', createdAt: on(11), actor: { login: 'ada' }, label: { name: 'bug' } },
        { __typename: 'ReviewRequestedEvent', createdAt: on(12), actor: { login: 'ada' }, requestedReviewer: { login: 'bob' } }, { __typename: 'ReviewRequestedEvent', createdAt: on(12), actor: { login: 'ada' }, requestedReviewer: { slug: 'web' } }, { __typename: 'ReviewRequestedEvent', createdAt: on(13), actor: { login: 'ada' }, requestedReviewer: { login: 'eve' } },
        { __typename: 'SubscribedEvent', createdAt: on(14) },
        { __typename: 'ClosedEvent', createdAt: on(15), actor: null, stateReason: 'COMPLETED', closer: { number: 12, title: 'x', url: 'https://github.com/acme/shop/pull/12' } },
        { __typename: 'CrossReferencedEvent', createdAt: on(16), actor: { login: 'eve' }, source: { number: 7, title: 'y', state: 'OPEN', url: 'https://github.com/acme/lamps/issues/7' } },
      ] } }, 'https://github.com/acme/shop/issues/7'),
    }
    const talk = talkOf(item)
    expect(talk.map((one) => [one.what, one.who, one.commits?.length ?? one.threads?.length ?? one.labels?.length ?? one.say ?? one.body])).toEqual([
      ['commits', 'ada', 1], ['threads', 'eve', 1], ['commits', 'ada', 2], ['review', 'bob', 1], ['comment', 'ada', 'Done'], ['review', 'bob', 0], ['event', 'ada', 2], ['event', 'ada', 'asked bob, web and eve for a review'], ['event', 'someone', 'closed this'], ['event', 'eve', 'named this in'],
    ])
    expect(talk.slice(-2).map(({ about }) => about)).toEqual([{ number: 12, title: 'x', url: 'https://github.com/acme/shop/pull/12', pr: true, state: null, away: null }, { number: 7, title: 'y', url: 'https://github.com/acme/lamps/issues/7', pr: false, state: 'open', away: 'acme/lamps' }])
    expect(item.threads.map(({ side, line, was, old }) => [side, line, was, old])).toEqual([['new', 3, null, false], ['old', null, 9, true]])
  })

  it('is quoted to be answered', () => {
    expect(quoted('One\n\ntwo\n')).toBe('> One\n>\n> two\n\n')
  })
})

describe('forge’s runs', () => {
  const run = (id, more = {}) => ({ key: id, run_id: id, repo_root: '/p/shop', repo_branch: 'main', goal: `Goal ${id}`, updated: 1, task_count: 2, counts: { MERGED: 2 }, ...more })
  const pull = (number, head, more = {}) => ({ ...pullOf(listed12), number, head, closes: [], ...more })

  it('belong to the pull request their work is on', () => {
    const pulls = [pull(1, 'forge/r1-integration'), pull(2, 'feat/x', { state: 'merged' }), pull(3, 'feat/x'), pull(4, 'release'), pull(5, 'fix', { base: 'release' })]
    const of = (one) => pullOfRun(branchesOfRun(one, 'main'), pulls)?.number ?? null
    expect(of(run('r1'))).toBe(1)
    expect(of(run('r2', { repo_branch: 'feat/x' }))).toBe(3)
    expect(of(run('r3'))).toBeNull()
    expect(of(run('r4', { repo_branch: 'release' }))).toBeNull()
    expect(runsOfPull(pull(3, 'feat/x', { closes: [7] }), [run('a', { repo_branch: 'feat/x' }), run('b', { goal: 'Mend #7' }), run('c')], 'main').map(({ key }) => key)).toEqual(['a', 'b'])
  })

  it('name issues in their goal, and say how far they are', () => {
    expect([...issuesNamed('Fix (#7), acme/x#8, a&#39; and #90')]).toEqual([7, 90])
    expect(runState(run('a', { goal: 'One\ntwo', counts: { MERGED: 1, RUNNING: 1 } }))).toEqual({ title: 'One', lamp: 'amber', done: 1, all: 2, ended: false })
    expect(runState(run('a', { counts: { MERGED: 1, FAIL: 1 } }))).toMatchObject({ lamp: 'red', ended: false })
    expect(runState(run('a'))).toMatchObject({ lamp: 'green', ended: true })
    expect(runsHere([run('a', { updated: 1 }), run('b', { updated: 3 }), run('c', { repo_root: '/other' })], '/p/shop').map(({ key }) => key)).toEqual(['b', 'a'])
    expect(goalOf({ title: 'The cart', number: 7, body: ' It forgets. ', url: 'https://x/7' })).toBe('The cart (#7)\n\nIt forgets.\n\nThe GitHub issue: https://x/7')
    // A goal has ten thousand letters at most: a longer issue says that it was cut, and where the rest is.
    const long = goalOf({ title: 'The cart', number: 7, body: 'x'.repeat(20_000), url: 'https://x/7' })
    expect(long).toMatch(/^The cart \(#7\)\n\nx+\n… \(cut here: the rest is on GitHub\)\n\nThe GitHub issue: https:\/\/x\/7$/)
    expect(long.length).toBeLessThanOrEqual(10_000)
  })

  it('wait for a pull request once they finished well, of late, and nobody opened one', () => {
    const now = 1_000 * 86_400_000
    const at = (days) => (now - days * 86_400_000) / 1000
    const runs = [run('new', { updated: at(1) }), run('old', { updated: at(40) }), run('bad', { updated: at(1), counts: { MERGED: 1, FAIL: 1 } }), run('going', { updated: at(1), counts: { MERGED: 1, RUNNING: 1 } }), run('has', { updated: at(1) }), run('gone', { updated: at(1) }), run('taken in', { updated: at(1), landed: { branch: 'main', at: at(1) } })]
    const pulls = [pull(1, 'forge/has-integration')]
    const lone = (more) => loneRuns(runs, { pulls, base: 'main', ...more }, now).map(({ key }) => key)
    expect(lone()).toEqual(['new', 'gone'])
    expect(lone({ local: [{ name: 'forge/new-integration' }] })).toEqual(['new'])
    expect(lone({ since: now - 3_600_000 })).toEqual([])
  })

  it('and other branches can become a pull request, those of this computer first', () => {
    const local = [{ name: 'main', sha: '1' }, { name: 'fix/a', sha: '2' }, { name: 'fix/b', sha: '3' }, { name: 'fix/c', sha: '4' }, { name: 'fix/open', sha: '5' }]
    const remote = [{ name: 'main', sha: '1' }, { name: 'fix/b', sha: '3' }, { name: 'fix/c', sha: '9' }, { name: 'docs', sha: '7' }, { name: 'fix/open', sha: '5' }]
    const all = branchesFor({ local, remote, base: 'main', pulls: [pull(1, 'fix/open'), pull(2, 'fix/a', { state: 'merged' })] })
    expect(all.map(({ name, state }) => [name, state])).toEqual([['fix/a', 'here'], ['fix/b', 'there'], ['fix/c', 'behind'], ['docs', 'there']])
    // Where GitHub gave a part of its branches, or none, nobody knows that it lacks one which was not asked for.
    const state = (more) => branchesFor({ local, remote, base: 'main', pulls: [], ...more })[0].state
    expect([state({ part: true }), state({ part: true, asked: new Set(['fix/a']) }), state({ remote: undefined })]).toEqual(['unsure', 'here', 'unsure'])
  })
})

describe('a finding', () => {
  const where = (path, line) => `https://x/${path}#L${line}`

  it('becomes an issue with where it is and how bad', () => {
    expect(issueFrom({ title: 'the cart is cleared before the bank answers.', severity: 'P1', file: 'src/pay.ts:14' }, where)).toEqual({
      title: 'The cart is cleared before the bank answers',
      body: 'Where: [`src/pay.ts:14`](https://x/src/pay.ts#L14)\n\nSeverity: P1, where P0 is the worst and P3 the least\n\nFound by a review of forge.',
    })
    expect(findingLine('0a1b2c3d4e5f')).toBe('<!-- forge:finding fp=0a1b2c3d4e5f source=forge:dashboard -->')
  })

  it('keeps a long title whole in the text, and a name of the code as it is', () => {
    const { title, body } = issueFrom({ title: `${'very '.repeat(60)}long\nAnd why.` })
    expect([title.length, title.at(-1), body.startsWith('very very'), body.includes('And why.')]).toEqual([200, '…', true, true])
    expect(issueFrom({ title: 'useCart() forgets.' }).title).toBe('useCart() forgets')
  })
})

describe('the files that were ticked as seen', () => {
  it('stand beside those that another window ticked, however fast', async () => {
    const { bridge } = fakeBridge()
    const [one, other] = [new Ticks(bridge.store), new Ticks(bridge.store)]
    await Promise.all([one.begin({ id: 'shop' }), other.begin({ id: 'shop' })])
    one.tick(31, 'a.ts', '1')
    one.tick(31, 'b.ts', '2')
    await one.work
    await other.tick(31, 'c.ts', '3')
    expect([one.of(31), other.of(31)]).toEqual([{ 'a.ts': '1', 'b.ts': '2' }, { 'c.ts': '3' }])
    await Promise.all([one.heard(), other.heard()])
    expect(one.of(31)).toEqual({ 'a.ts': '1', 'b.ts': '2', 'c.ts': '3' })
    expect(other.of(31)).toEqual(one.of(31))
    one.tick(31, 'a.ts', null)
    await one.heard()
    expect(Object.keys(one.of(31))).toEqual(['b.ts', 'c.ts'])
    // In the same moment.
    await Promise.all([one.tick(31, 'd.ts', '4'), other.tick(31, 'e.ts', '5')])
    await one.heard()
    expect(Object.keys(one.of(31))).toEqual(['b.ts', 'c.ts', 'd.ts', 'e.ts'])
  })

  it('are kept for the pull requests that were gone through last, whatever their numbers', async () => {
    const { bridge } = fakeBridge()
    const ticks = new Ticks(bridge.store)
    await ticks.begin({ id: 'shop' })
    for (let n = 1; n <= 41; n++) {
      vi.setSystemTime(Date.parse('2026-12-22T12:00:00Z') + n)
      ticks.tick(n === 41 ? 7 : 1000 - n, 'a.ts', '1')
    }
    await ticks.work
    vi.useRealTimers()
    expect([ticks.of(7), ticks.of(999), ticks.of(998)]).toEqual([{ 'a.ts': '1' }, {}, { 'a.ts': '1' }])
  })

  it('of another project are not written into this one', async () => {
    const { bridge } = fakeBridge()
    const ticks = new Ticks(bridge.store)
    await ticks.begin({ id: 'shop' })
    ticks.tick(31, 'a.ts', '1')
    await ticks.begin({ id: 'blog' })
    expect([ticks.of(31), await bridge.store.get({ key: 'seen', scope: 'project' })]).toMatchObject([{}, { found: false }])
  })
})

describe('what is new since the person looked', () => {
  const at = (minute) => new Date(Date.UTC(2026, 11, 22, 12, minute)).toISOString()
  const pull = (number, minute) => ({ kind: 'pr', number, at: at(minute) })

  it('is what happened to one that they opened, by the time of GitHub, until they leave it', async () => {
    const { bridge } = fakeBridge()
    const looked = new Looked(bridge.store)
    await looked.begin({ id: 'shop' })
    expect([looked.isNews(pull(31, 5)), looked.since(pull(31, 5))]).toEqual([false, null])
    expect(looked.look(pull(31, 5))).toBe(false)
    expect([looked.isNews(pull(31, 5)), looked.isNews(pull(31, 6)), looked.isNews({ ...pull(31, 6), kind: 'issue' })]).toEqual([false, true, false])
    looked.leave()
    expect(looked.look(pull(31, 9))).toBe(true)
    // It is known now, and still what the person sees it by.
    expect([looked.isNews(pull(31, 9)), looked.since(pull(31, 9)), looked.look(pull(31, 12)), looked.since(pull(31, 12))]).toEqual([false, at(5), true, at(5)])
    looked.leave()
    expect(looked.since(pull(31, 12))).toBe(at(12))
    // An answer from before comes late: nothing goes back.
    looked.look(pull(31, 7))
    expect(looked.isNews(pull(31, 12))).toBe(false)
  })

  it('is not mixed up when another project is picked while it is read', async () => {
    const stores = { a: { 'pr 31': '2026-01-01' }, b: { 'pr 7': '2026-02-02' } }
    const waits = []
    let picked = 'a'
    const looked = new Looked({ get: () => new Promise((done) => waits.push(((value) => () => done({ found: true, value }))(stores[picked]))), set: async () => {} })
    const first = looked.begin({ id: 'a' })
    picked = 'b'
    const second = looked.begin({ id: 'b' })
    waits.reverse().forEach((answer) => answer())
    await Promise.all([first, second])
    expect(looked.all).toEqual(stores.b)
  })

  it('is known to every window, for the last four hundred, and to no other project', async () => {
    const { bridge } = fakeBridge()
    const [one, other] = [new Looked(bridge.store), new Looked(bridge.store)]
    await Promise.all([one.begin({ id: 'shop' }), other.begin({ id: 'shop' })])
    one.look(pull(31, 5))
    await vi.waitFor(async () => expect((await bridge.store.get({ key: 'looked', scope: 'project' })).value).toEqual({ 'pr 31': at(5) }))
    other.look(pull(30, 6))
    await vi.waitFor(async () => expect((await bridge.store.get({ key: 'looked', scope: 'project' })).value).toEqual({ 'pr 31': at(5), 'pr 30': at(6) }))
    one.all['pr 28'] = at(7)
    other.all['pr 27'] = at(8)
    await Promise.all([one.save(), other.save()])
    expect((await bridge.store.get({ key: 'looked', scope: 'project' })).value).toEqual({ 'pr 31': at(5), 'pr 30': at(6), 'pr 28': at(7), 'pr 27': at(8) })
    for (let n = 0; n < 450; n++) other.all[`issue ${n}`] = at(10 + n)
    await other.save()
    const { value } = await bridge.store.get({ key: 'looked', scope: 'project' })
    expect([Object.keys(value).length, 'pr 31' in value, 'issue 449' in value]).toEqual([400, false, true])
    // Another project was picked while it was written: nothing of the one goes to the other.
    const writing = one.save()
    await one.begin(null)
    await writing
    expect(one.all).toEqual({})
  })
})

describe('what is typed and not sent', () => {
  it('is kept for the project, and two frames do not write over each other', async () => {
    const { bridge } = fakeBridge()
    const [page, tool] = [new Drafts(bridge.store, { wait: 0 }), new Drafts(bridge.store, { wait: 0 })]
    await Promise.all([page.load(), tool.load()])
    page.set('12', { text: 'Typed by the person' })
    tool.set('issue', { title: 'Written by an AI', by: 'Codex' })
    await tool.save()
    await page.save()
    const { all } = await new Drafts(bridge.store).load()
    expect(all).toMatchObject({ 12: { text: 'Typed by the person' }, issue: { title: 'Written by an AI', by: 'Codex' } })
  })

  it('is kept by its parts: what two frames write into one draft is all there', async () => {
    const { bridge } = fakeBridge()
    const [page, tool] = [new Drafts(bridge.store, { wait: 0 }), new Drafts(bridge.store, { wait: 0 })]
    await Promise.all([page.load(), tool.load()])
    const lines = [{ path: 'a', side: 'new', line: 1, body: 'x', by: 'Codex' }]
    const there = async () => (await new Drafts(bridge.store).load()).get('31')
    page.set('31', { text: 'Typed by the person' }) // and not written yet
    tool.set('31', { lines })
    await tool.save()
    await page.heard()
    expect(page.get('31')).toMatchObject({ text: 'Typed by the person', lines })
    await page.save()
    expect(await there()).toMatchObject({ text: 'Typed by the person', lines })
    // The other one knows only what it read before, and writes only what it changes.
    tool.set('31', { review: { text: 'Fine', verdict: 'APPROVE', by: 'Codex' } })
    await tool.save()
    expect(await there()).toMatchObject({ text: 'Typed by the person', lines, review: { text: 'Fine' } })
    // What is sent goes, and the rest stays; what goes whole goes whole.
    page.set('31', { text: '' })
    await page.save()
    expect(await there()).toMatchObject({ text: '', lines, review: { text: 'Fine' } })
    await page.drop('31')
    expect(await there()).toEqual({})
  })

  it('is all there when two frames write in the same moment, and what is typed meanwhile waits for its turn', async () => {
    const { bridge } = fakeBridge()
    const [page, tool] = [new Drafts(bridge.store, { wait: 0 }), new Drafts(bridge.store, { wait: 0 })]
    await Promise.all([page.load(), tool.load()])
    page.set('12', { text: 'Typed before' })
    page.set('31', { text: 'Typed by the person' })
    tool.set('31', { review: { text: 'Fine', verdict: 'APPROVE', by: 'Codex' } })
    const { set } = bridge.store
    bridge.store.set = async (what) => {
      if (page.get('31').text === 'Typed by the person') page.set('31', { text: 'Typed by the person, and more' })
      return set(what)
    }
    expect(await Promise.all([page.save(), tool.save()])).toEqual([true, true])
    await page.save()
    const { all } = await new Drafts(bridge.store).load()
    expect(all).toMatchObject({ 12: { text: 'Typed before' }, 31: { text: 'Typed by the person, and more', review: { text: 'Fine', verdict: 'APPROVE' } } })
  })

  it('is not written into another project that is picked while it is on its way', async () => {
    const { bridge } = fakeBridge()
    const page = await new Drafts(bridge.store, { wait: 0 }).load()
    page.set('31', { text: 'Typed by the person' })
    const { get } = bridge.store
    bridge.store.get = async (what) => {
      const there = await get(what)
      page.clear()
      return there
    }
    expect(await page.save()).toBe(false)
    bridge.store.get = get
    expect((await new Drafts(bridge.store).load()).all).toEqual({})
  })

  it('is not lost when it is written twice at once, nor when it cannot be written', async () => {
    const { bridge } = fakeBridge()
    const drafts = await new Drafts(bridge.store, { wait: 0 }).load()
    drafts.set('12', { text: 'One' })
    const first = drafts.save()
    drafts.set('13', { text: 'Two' })
    await Promise.all([first, drafts.save(), drafts.heard()])
    expect(['12', '13'].map((id) => drafts.get(id).text)).toEqual(['One', 'Two'])
    expect(Object.keys((await new Drafts(bridge.store).load()).all)).toEqual(['12', '13'])
    const { set } = bridge.store
    bridge.store.set = async () => { throw new Error('the extension’s storage is 5 MB at most') }
    drafts.set('12', { text: 'One and more' })
    expect(await drafts.save()).toBe(false)
    bridge.store.set = set
    await drafts.heard()
    expect(drafts.get('12').text).toBe('One and more')
    expect(await drafts.save()).toBe(true)
    expect((await new Drafts(bridge.store).load()).get('12').text).toBe('One and more')
  })

  it('gives way to newer ones once there are many', async () => {
    const { bridge } = fakeBridge()
    const drafts = await new Drafts(bridge.store, { wait: 0 }).load()
    vi.useFakeTimers({ toFake: ['Date'] })
    for (let i = 1; i <= 70; i++) {
      vi.setSystemTime(i * 1000)
      drafts.set(`thread ${i}`, { text: `Answer ${i}` })
      if (i % 10 === 0) await drafts.save()
    }
    vi.useRealTimers()
    const { all } = await new Drafts(bridge.store).load()
    expect([Object.keys(all).length, all['thread 10'], all['thread 11']?.text]).toEqual([60, undefined, 'Answer 11'])
  })

  it('goes once it is sent, or once nothing is left of it', async () => {
    const { bridge } = fakeBridge()
    const drafts = await new Drafts(bridge.store, { wait: 0 }).load()
    drafts.set('12', { text: 'Fine', lines: [{ path: 'a', line: 1, body: 'x' }] })
    await drafts.drop('12', { lines: [] })
    expect(drafts.get('12')).toMatchObject({ text: 'Fine', lines: [] })
    drafts.set('12', { text: ' ' })
    await drafts.save()
    expect((await new Drafts(bridge.store).load()).all).toEqual({})
  })

  it('is there as soon as something is picked, and as long as a field holds something', () => {
    expect([undefined, {}, { text: ' ', lines: [], labels: [], at: 1, by: null }, { review: { text: '', verdict: 'COMMENT', by: null } }, { title: '', body: '', branch: '', base: undefined, milestone: null, asDraft: false }, { writing: null, editing: null, words: null }].map(empty)).toEqual(Array(6).fill(true))
    expect([{ text: 'a' }, { review: { text: '', verdict: 'APPROVE' } }, { labels: ['bug'] }, { base: 'next' }, { asDraft: true }, { day: '2027-01-31' }, { writing: { text: 'a' } }, { editing: { 1: {} } }, { words: {} }].map(empty)).toEqual(Array(9).fill(false))
  })

  it('is told to an AI with who wrote it, also what stands in a field still', () => {
    const line = { path: 'a.ts', side: 'new', line: 9, from: 7 }
    expect(told({ text: 'Thanks', by: null, review: { text: '', verdict: 'APPROVE', by: 'Codex' }, lines: [{ ...line, body: 'Why?' }, { ...line, side: 'old', from: 9, body: 'Keep it', by: 'Codex' }], writing: { ...line, text: 'And th' }, editing: { 'body-3': { text: 'Anew' } }, words: { title: 'Go', body: 'Now.' } }).split('\n')).toEqual([
      'Comment (typed by the person):', 'Thanks',
      'Review, approving (written by Codex):', '(no words)',
      'On a.ts, lines 7 to 9 (typed by the person):', 'Why?',
      'On a.ts, line 9 as it was (written by Codex):', 'Keep it',
      'On a.ts, lines 7 to 9, still being typed and not in the review:', 'And th',
      'In place of the description:', 'Anew',
      'For the commit when it is merged: Go', 'Now.',
    ])
    expect(told({ base: 'next', asDraft: true })).toBe('Branch: (none yet) into next\nIt is opened as a draft')
    expect(told({ title: 'Size picker', by: 'Codex', branch: 'fix/size-picker', body: 'By keyboard.' })).toBe('Title (written by Codex): Size picker\nBranch: fix/size-picker\nText:\nBy keyboard.')
    expect(told({ title: '1.7', body: '', day: '2027-01-31' })).toBe('Title (typed by the person): 1.7\nDone by: 2027-01-31')
  })

  it('is a review as GitHub takes it, with what it would not take in the words', () => {
    const lost = { path: 'a.ts', side: 'new', line: 4, from: 2, body: ' And this? ', lost: true }
    expect(JSON.parse(reviewOf({ text: ' Good. ', lines: [lost] }, { sha: 'abc', verdict: 'APPROVE' }))).toEqual({ commit_id: 'abc', event: 'APPROVE', body: 'Good.\n\nOn lines 2 to 4 of `a.ts`, changed since:\n\nAnd this?', comments: [] })
    const lines = [{ path: 'a.ts', side: 'new', line: 9, from: 7, body: ' Why? ' }, { path: 'a.ts', side: 'old', line: 3, body: 'Keep it' }]
    expect(JSON.parse(reviewOf({ text: ' Good. ', lines }, { sha: 'abc', verdict: 'COMMENT' }))).toEqual({
      commit_id: 'abc',
      event: 'COMMENT',
      body: 'Good.',
      comments: [{ path: 'a.ts', line: 9, side: 'RIGHT', start_line: 7, start_side: 'RIGHT', body: 'Why?' }, { path: 'a.ts', line: 3, side: 'LEFT', body: 'Keep it' }],
    })
  })
})
