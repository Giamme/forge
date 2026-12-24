// next.js: what an open pull request waits for, which is how the list groups them.
import { openThreads } from './talk.js'
import { listed, plural } from './words.js'

export const STAGES = [
  { id: 'you', title: 'Waits for your review', lamp: 'hollow-red' },
  { id: 'ready', title: 'Ready to merge', lamp: 'green' },
  { id: 'mend', title: 'Needs work', lamp: 'red' },
  { id: 'running', title: 'Checks are running', lamp: 'amber' },
  { id: 'review', title: 'Waits for a review', lamp: 'hollow-amber' },
  { id: 'draft', title: 'Drafts', lamp: 'off' },
]

// withWaits are the open ones that were read of a list, and those further down it that wait for this person (readWaits). It
// marks the pull requests that ask a team of theirs as wanted: a row does not say who is in a team.
export function withWaits(items, kind, { asked, own, todo }) {
  const had = new Set(items.map(({ number }) => number))
  const further = kind === 'pr' ? [...asked, ...own] : kind === 'issue' ? todo : []
  const all = [...items, ...further.filter(({ number }) => !had.has(number) && had.add(number))]
  const wanted = new Set(asked.map(({ number }) => number))
  if (kind === 'pr') for (const pull of all) pull.wanted = !!pull.teams?.length && wanted.has(pull.number)
  return all
}
export const NO_WAITS = { asked: [], own: [], todo: [], more: false, read: false }

// allKnown says whether nothing that waits for this person can be missing: GitHub was asked for it (readWaits), or the
// lists of open ones hold all of them.
export const allKnown = ({ read }, lists) => read || lists.every((page) => page && !page.next)

// asks says whether a pull request waits for a review by me, who is signed in.
export const asks = (pull, me) => pull.asked.includes(me) || !!pull.wanted

// stageOf is the first thing a pull request waits for.
export function stageOf(pull, me) {
  if (pull.state === 'draft') return 'draft'
  if (asks(pull, me)) return 'you'
  if (pull.conflict || pull.lamp === 'red' || pull.decision === 'changes') return 'mend'
  if (pull.lamp === 'amber') return 'running'
  return pull.decision === 'review' ? 'review' : 'ready'
}

// ---- one that was read by itself: only then it is known what its base branch wants

// held says that GitHub does not merge it now: its base branch wants something first. One with a queue takes it at once,
// and waits by itself.
export const held = ({ state, merge, queue }) => state === 'open' && queue !== 'has' && /^(BLOCKED|BEHIND)$/.test(merge?.state)

// silent are the checks that its base branch wants, and that have not said anything yet.
export const silent = ({ state, rules, checks, lacks }) => (/^(open|draft)$/.test(state) && rules && checks && !lacks?.checks ? rules.checks.filter((name) => !checks.some((check) => check.name === name)) : [])

// waysInto are the ways to merge it: those of the repository that its base branch takes. wayInto is one of them: the one
// that was picked, else the one that the repository begins with.
export function waysInto({ rules }, { methods }) {
  const ways = methods.filter((how) => rules.ways.includes(how))
  return ways.length ? ways : methods
}
export function wayInto(pull, repo, picked = null) {
  const ways = waysInto(pull, repo)
  return [picked, repo.method].find((how) => ways.includes(how)) ?? ways[0]
}

// unsettled says that GitHub has yet to work out whether an open pull request conflicts. It does so only once somebody
// asks, and says it a moment later to whoever asks again.
export const unsettled = ({ state, merge }) => (state === 'open' || state === 'draft') && merge?.able === 'UNKNOWN'

// whyOf says in a few words what holds a pull request back, for its row and for the overview. asked says that a review
// by this person is waited for, to them or to somebody else.
export function whyOf(pull, me, { asked = 'you were asked for a review' } = {}) {
  const failed = (pull.checks ?? []).filter(({ lamp }) => lamp === 'red').length
  const quiet = silent(pull)
  const open = pull.rules?.threads ? openThreads(pull).length : 0
  const why = [
    asks(pull, me) && asked,
    pull.conflict && `conflicts with ${pull.base}`,
    pull.lamp === 'red' && (failed ? `${plural(failed, 'check')} failed` : 'a check failed'),
    pull.decision === 'changes' && `${pull.verdicts.filter(({ state }) => state === 'changes').map(({ who }) => who).join(' and ') || 'a reviewer'} asked for changes`,
    pull.lamp === 'amber' && 'checks are running',
    pull.decision === 'review' && !asks(pull, me) && (pull.asked.length ? `waits for ${pull.asked.slice(0, 2).join(' and ')}` : 'nobody was asked for a review'),
    quiet.length && `${listed(quiet)} ${quiet.length === 1 ? 'has' : 'have'} not reported yet`,
    open && `${plural(open, 'conversation')} on its lines ${open === 1 ? 'has' : 'have'} to be resolved`,
    pull.merge?.state === 'BEHIND' && `it has to be brought up to date with ${pull.base}`,
    unsettled(pull) && 'GitHub is still looking for conflicts',
  ].filter(Boolean)
  if (why.length) return why
  if (held(pull)) return [`a rule of ${pull.base} holds it back`]
  if (pull.state === 'draft') return ['a draft']
  return [pull.decision === 'approved' ? 'approved, and nothing holds it back' : 'nothing holds it back']
}

// waitsForMe is what this person can do now, as [{item, why}], the most pressing first.
export function waitsForMe({ pulls, issues, me }) {
  const at = (stage, own) => pulls.filter((pull) => stageOf(pull, me) === stage && (own === undefined || (pull.author === me) === own))
  return [
    ...at('you').map((item) => ({ item, why: item.asked.includes(me) ? 'you were asked for a review' : 'your team was asked for a review' })),
    ...at('ready', true).map((item) => ({ item, why: listed(whyOf(item, me)) })),
    ...at('mend', true).map((item) => ({ item, why: listed(whyOf(item, me)) })),
    ...issues.filter(({ people, pulls: own }) => people.includes(me) && !own.some(({ state }) => state === 'open')).map((item) => ({ item, why: item.milestone ? `yours, for ${item.milestone.title}` : 'yours to do' })),
  ]
}
