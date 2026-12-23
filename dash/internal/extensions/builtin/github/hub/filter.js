// filter.js: what a person types to find something, as GitHub's search takes it too: words, and is:open,
// author:ada, label:"good first issue", milestone:1.0, assignee:@me, review:approved, no:milestone, #12.

const TOKEN = /(-?)([a-z]+(?:-[a-z]+)?):(?:"([^"]*)"|(\S+))|"([^"]*)"|(\S+)/gi
const KEYS = new Set(['is', 'state', 'author', 'label', 'assignee', 'milestone', 'review', 'review-requested', 'no', 'head', 'base', 'checks', 'status'])
// What some of them can be. The others are names of the repository's.
export const VALUES = { is: ['open', 'closed', 'draft', 'merged'], state: ['open', 'closed'], review: ['approved', 'required', 'changes_requested', 'none'], status: ['success', 'pending', 'failure'], checks: ['success', 'pending', 'failure'], no: ['label', 'milestone', 'assignee'] }

// parseQuery answers {words, terms: [{key, value, not}], number}.
export function parseQuery(text) {
  const query = { words: [], terms: [], number: null }
  for (const [all, not, key, quoted, value, phrase, word] of (text ?? '').matchAll(TOKEN)) {
    if (key && KEYS.has(key.toLowerCase())) query.terms.push({ key: key.toLowerCase(), value: quoted ?? value, not: not === '-' })
    else if (/^#?\d{1,8}$/.test(word ?? '') && query.number === null) query.number = Number(word.replace('#', ''))
    else query.words.push((phrase ?? word ?? all).toLowerCase())
  }
  return query
}

// termAt is the term that a text ends in the middle of: {key, value, from}, where from is where its value begins.
const TERM = /(?:^|\s)-?([a-z]+(?:-[a-z]+)?):(?:"([^"]*)|([^\s"]*))$/i
export function termAt(text) {
  const [, key, quoted, plain = ''] = TERM.exec(text) ?? []
  if (!key || !KEYS.has(key.toLowerCase())) return null
  return { key: key.toLowerCase(), value: quoted ?? plain, from: text.length - (quoted === undefined ? plain.length : quoted.length + 1) }
}

export const spaced = (value) => (/[\s"]/.test(value) ? `"${value.replace(/"/g, '')}"` : value)
export const termText = ({ key, value, not }) => `${not ? '-' : ''}${key}:${spaced(value)}`

// textOf is a query as it is typed.
export const textOf = ({ words, terms, number }) => [...terms.map(termText), number === null ? '' : `#${number}`, ...words.map((word) => (/\s/.test(word) ? `"${word}"` : word))].filter(Boolean).join(' ')

// withTerm is the query with a term put in, or taken out when it was there; one with single is the only one of
// its key.
export function withTerm(query, term, { single = false } = {}) {
  const same = (one) => one.key === term.key && one.value.toLowerCase() === term.value.toLowerCase()
  const there = query.terms.some(same)
  const terms = query.terms.filter((one) => (single ? one.key !== term.key : !same(one)))
  return { ...query, terms: there ? terms : [...terms, { not: false, ...term }] }
}

// withTerms is the query with these values of a key, and no others of it. What is left out by it (-label:bug) stays.
export function withTerms(query, key, values) {
  const kept = query.terms.filter((one) => one.key !== key || one.not)
  return { ...query, terms: [...kept, ...values.map((value) => ({ key, value, not: false }))] }
}

const LAMPS = { success: 'green', pending: 'amber', failure: 'red' }

// fits says whether an item of a list is meant by a query. me is who is signed in.
export function fits(item, query, me) {
  if (query.number !== null && item.number !== query.number && !item.title.includes(String(query.number))) return false
  const text = [item.title, item.author, `#${item.number}`, item.head ?? '', ...item.labels.map(({ name }) => name)].join('\n').toLowerCase()
  if (!query.words.every((word) => text.includes(word))) return false
  // Labels must all be there; of another key any will do.
  const keys = new Map()
  for (const term of query.terms) {
    if (term.key === 'label' || term.not) {
      if (holds(item, term, me) === term.not) return false
    } else keys.set(term.key, (keys.get(term.key) ?? false) || holds(item, term, me))
  }
  return [...keys.values()].every(Boolean)
}

function holds(item, { key, value }, me) {
  const wanted = value.toLowerCase()
  const isMe = (who) => who?.toLowerCase() === (wanted === '@me' ? me?.toLowerCase() : wanted)
  if (key === 'author') return isMe(item.author) || wanted === `app/${item.author.toLowerCase()}`
  if (key === 'assignee') return item.people.some(isMe)
  if (key === 'review-requested') return (item.asked ?? []).some(isMe) || (!!item.wanted && (wanted === '@me' || wanted === me?.toLowerCase()))
  if (key === 'label') return item.labels.some(({ name }) => name.toLowerCase() === wanted)
  if (key === 'milestone') return item.milestone?.title.toLowerCase() === wanted
  if (key === 'head') return item.head?.toLowerCase() === wanted
  if (key === 'base') return item.base?.toLowerCase() === wanted
  if (key === 'status' || key === 'checks') return item.lamp === LAMPS[wanted]
  if (key === 'no') return { label: !item.labels.length, milestone: !item.milestone, assignee: !item.people.length }[wanted] ?? false
  if (key === 'review') return { approved: item.decision === 'approved', required: item.decision === 'review', changes_requested: item.decision === 'changes', none: !item.verdicts?.length }[wanted] ?? false
  if (key === 'is' || key === 'state') return { open: item.state === 'open' || item.state === 'draft', closed: /^(closed|merged|dropped)$/.test(item.state), draft: item.state === 'draft', merged: item.state === 'merged', pr: item.kind === 'pr', issue: item.kind === 'issue' }[wanted] ?? true
  return true
}

// toSearch is the query for GitHub's own search, in one repository. apps are the authors that are apps: the search knows
// them by another name.
export function toSearch(query, { slug, kind, state, apps = new Set() }) {
  const own = query.terms.map((term) => termText(term.key === 'checks' ? { ...term, key: 'status' } : term.key === 'author' && apps.has(term.value.toLowerCase()) ? { ...term, value: `app/${term.value}` } : term))
  const says = query.terms.some(({ key, value }) => key === 'state' || (key === 'is' && /^(open|closed|merged)$/i.test(value)))
  return [`repo:${slug}`, `is:${kind}`, !says && state ? `is:${state}` : '', ...own, ...query.words.map((word) => spaced(word)), query.number === null ? '' : String(query.number), 'sort:updated-desc'].filter(Boolean).join(' ').slice(0, 250)
}

// facets are the values the items of a list have for a key, the most frequent first: what a menu offers.
export function facets(items, key) {
  const of = { author: (one) => [one.author], assignee: (one) => one.people, label: (one) => one.labels.map(({ name }) => name), milestone: (one) => (one.milestone ? [one.milestone.title] : []) }[key]
  const counts = new Map()
  for (const item of items) for (const value of of(item)) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, n]) => ({ value, n }))
}

// ---- how a list stands: sorted, and in groups

export const SORTS = { updated: 'Last changed', created: 'Newest', oldest: 'Oldest', talks: 'Most said' }
export const GROUPS = { pr: { next: 'What it waits for', author: 'Author', milestone: 'Milestone', none: 'No groups' }, issue: { none: 'No groups', milestone: 'Milestone', label: 'Label', assignee: 'Assignee' } }

const time = (iso) => Date.parse(iso ?? '') || 0
const ORDER = { updated: (a, b) => time(b.at) - time(a.at), created: (a, b) => b.number - a.number, oldest: (a, b) => a.number - b.number, talks: (a, b) => b.talks - a.talks }
const REST = { milestone: 'No milestone', label: 'No label', assignee: 'Nobody has it' }

// arrange answers the groups of a list: [{id, title, lamp, items}]. A group without a title is all there is.
// stages are the ones a pull request can be in, and stage says which one.
export function arrange(items, { sort = 'updated', group = 'none', stages = [], stage = () => null }) {
  const sorted = [...items].sort((a, b) => ORDER[sort](a, b) || b.number - a.number)
  if (group === 'none' || !sorted.length) return sorted.length ? [{ id: 'all', title: '', items: sorted }] : []
  if (group === 'next') return stages.map((one) => ({ ...one, items: sorted.filter((item) => stage(item) === one.id) })).filter((one) => one.items.length)
  const of = { author: (one) => [one.author], assignee: (one) => one.people, label: (one) => one.labels.map(({ name }) => name), milestone: (one) => (one.milestone ? [one.milestone.title] : []) }[group]
  const groups = new Map()
  for (const item of sorted) for (const title of of(item).length ? of(item) : ['']) groups.set(title, [...(groups.get(title) ?? []), item])
  return [...groups].sort(([a], [b]) => (!a) - !b || a.localeCompare(b, 'en', { numeric: true })).map(([title, own]) => ({ id: title || 'rest', title: title || REST[group], items: own }))
}
