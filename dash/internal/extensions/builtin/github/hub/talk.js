// talk.js: what was said and done about a pull request or an issue, as one conversation in the order it
// happened. What belongs together is one entry: a review with its line comments, commits pushed in a row, labels
// changed in one go.

const NEAR_MS = 10 * 60_000
const at = (iso) => Date.parse(iso ?? '') || 0

// sinceOf is the time from which on a conversation is whole here. Its comments and its reviews come in parts, the last
// first: what is older than the oldest of either is not told until the part before is there.
export function sinceOf({ comments = [], reviews = [], before }) {
  return Math.max(0, before?.comments ? at(comments[0]?.at) : 0, before?.reviews ? at(reviews[0]?.at) : 0)
}

// talkOf answers entries of {what: comment|review|commits|event|threads, at, who, ...}, the oldest first.
export function talkOf(item) {
  const since = sinceOf(item)
  const threads = item.threads ?? []
  const own = new Map() // a review's id -> its threads
  for (const thread of threads) own.set(thread.review, [...(own.get(thread.review) ?? []), thread])
  const reviews = (item.reviews ?? []).flatMap((review) => {
    const mine = own.get(review.id) ?? []
    own.delete(review.id)
    // A review of nothing but answers to others is already where it answers.
    return review.state === 'pending' || (review.state === 'comment' && !review.body.trim() && !mine.length) ? [] : [{ ...review, threads: mine }]
  })
  // Threads whose review is not among those that were read.
  const loose = [...own.values()].flat().map((thread) => ({ what: 'threads', at: thread.comments[0]?.at, who: thread.comments[0]?.who, threads: [thread] }))
  const all = [...(item.comments ?? []), ...reviews, ...loose, ...(item.commits ?? []).map((commit) => ({ what: 'commit', ...commit })), ...(item.events ?? [])]
  return joined(all.filter((one) => at(one.at) >= since).sort((a, b) => at(a.at) - at(b.at)))
}

function joined(entries) {
  const out = []
  for (const entry of entries) {
    const last = out.at(-1)
    if (entry.what === 'commit') {
      if (last?.what === 'commits' && last.who === entry.who) Object.assign(last, { at: entry.at, commits: [...last.commits, entry] })
      else out.push({ what: 'commits', at: entry.at, who: entry.who, commits: [entry] })
      continue
    }
    const near = last?.what === 'event' && entry.what === 'event' && last.who === entry.who && at(entry.at) - at(last.at) < NEAR_MS
    if (near && last.label && entry.label) {
      last.labels = [...(last.labels ?? [{ say: last.say, label: last.label }]), { say: entry.say, label: entry.label }]
      last.at = entry.at
    } else if (near && last.icon === 'eye' && entry.say.startsWith('asked ') && last.say.startsWith('asked ')) {
      last.say = last.say.replace(' for a review', '').concat(' and ', entry.say.slice(6)).replace(/ and (?=.* and )/, ', ')
      last.at = entry.at
    } else out.push({ ...entry })
  }
  return out
}

// openThreads are the conversations on lines that nobody closed yet.
export const openThreads = (item) => (item.threads ?? []).filter((thread) => !thread.done)

// quoted is a text to answer to, as Markdown quotes it.
export const quoted = (text) => `${text.trim().split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n')}\n\n`

// standOf is where the reviews of a pull request stand: {lamp, title}.
export function standOf(pull) {
  const by = (state) => pull.verdicts.filter((one) => one.state === state).map(({ who }) => who)
  const [approved, refused] = [by('approved'), by('changes')]
  if (refused.length) return { lamp: 'red', title: `${refused.join(' and ')} asked for changes` }
  if (pull.decision === 'review') {
    const wanted = pull.rules?.approvals ?? 0
    if (approved.length) return { lamp: 'hollow-amber', title: `${approved.join(' and ')} approved, and ${pull.asked.length ? `it waits for ${pull.asked.join(', ')}` : `${pull.base} needs ${wanted > 1 ? `${wanted} approvals` : 'another review'}`}` }
    return { lamp: 'hollow-amber', title: pull.asked.length ? `Waits for ${pull.asked.join(', ')}` : 'Needs a review: nobody was asked' }
  }
  if (approved.length) return { lamp: 'green', title: `${approved.join(' and ')} approved` }
  return pull.asked.length ? { lamp: 'hollow-amber', title: `Waits for ${pull.asked.join(', ')}` } : { lamp: 'off', title: 'No review yet' }
}
