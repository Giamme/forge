// next.js: what an open pull request waits for, which is how the list groups them.
import { listed, plural } from './words.js'

export const STAGES = [
  { id: 'you', title: 'Waits for your review', lamp: 'hollow-red' },
  { id: 'ready', title: 'Ready to merge', lamp: 'green' },
  { id: 'mend', title: 'Needs work', lamp: 'red' },
  { id: 'running', title: 'Checks are running', lamp: 'amber' },
  { id: 'review', title: 'Waits for a review', lamp: 'hollow-amber' },
  { id: 'draft', title: 'Drafts', lamp: 'off' },
]

// stageOf is the first thing a pull request waits for. me is who is signed in.
export function stageOf(pull, me) {
  if (pull.state === 'draft') return 'draft'
  if (pull.asked.includes(me)) return 'you'
  if (pull.conflict || pull.lamp === 'red' || pull.decision === 'changes') return 'mend'
  if (pull.lamp === 'amber') return 'running'
  return pull.decision === 'review' ? 'review' : 'ready'
}

// whyOf says in a few words what holds a pull request back, for its row and for the overview. asked says that a review
// by this person is waited for, to them or to somebody else.
export function whyOf(pull, me, { asked = 'you were asked for a review' } = {}) {
  const failed = (pull.checks ?? []).filter(({ lamp }) => lamp === 'red').length
  const why = [
    pull.asked.includes(me) && asked,
    pull.conflict && `conflicts with ${pull.base}`,
    pull.lamp === 'red' && (failed ? `${plural(failed, 'check')} failed` : 'a check failed'),
    pull.decision === 'changes' && `${pull.verdicts.filter(({ state }) => state === 'changes').map(({ who }) => who).join(' and ') || 'a reviewer'} asked for changes`,
    pull.lamp === 'amber' && 'checks are running',
    pull.decision === 'review' && !pull.asked.includes(me) && (pull.asked.length ? `waits for ${pull.asked.slice(0, 2).join(' and ')}` : 'nobody was asked for a review'),
  ].filter(Boolean)
  if (why.length) return why
  if (pull.state === 'draft') return ['a draft']
  return [pull.decision === 'approved' ? 'approved, and nothing holds it back' : 'nothing holds it back']
}

// waitsForMe is what this person can do now, as [{item, why}], the most pressing first.
export function waitsForMe({ pulls, issues, me }) {
  const at = (stage, own) => pulls.filter((pull) => stageOf(pull, me) === stage && (own === undefined || (pull.author === me) === own))
  return [
    ...at('you').map((item) => ({ item, why: 'you were asked for a review' })),
    ...at('ready', true).map((item) => ({ item, why: listed(whyOf(item, me)) })),
    ...at('mend', true).map((item) => ({ item, why: listed(whyOf(item, me)) })),
    ...issues.filter(({ people, pulls: own }) => people.includes(me) && !own.some(({ state }) => state === 'open')).map((item) => ({ item, why: item.milestone ? `yours, for ${item.milestone.title}` : 'yours to do' })),
  ]
}
