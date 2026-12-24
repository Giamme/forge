// draft.js: what a person typed and did not send yet, kept for the project until they do: a comment on each pull
// request and issue, a review with its line comments, a new issue, a new pull request. An AI may put its words
// here too: it is the person who reads them and sends them.
import { keptOf, update } from './kept.js'
import { spanOf } from './places.js'

const SAVE_MS = 400
const MOST = 60 // drafts kept, the oldest go first

// empty says whether a draft holds nothing that somebody typed or picked. Beside a comment (text), a review with its
// comments on lines, and the fields of a form, it has what stands in a field that is open only sometimes: on a line
// (writing), in place of a text that is there (editing), and for a commit (words).
export function empty(draft) {
  if (!draft) return true
  const { text, review, lines, title, body, branch, base, asDraft, day, labels, people, milestone, writing, editing, words } = draft
  const written = [text, review?.text, title, body, branch, base, day, milestone].some((one) => one?.trim())
  const picked = [lines, labels, people].some((all) => all?.length) || (review?.verdict ?? 'COMMENT') !== 'COMMENT'
  return !written && !picked && ![asDraft, writing, editing, words].some(Boolean)
}

// isTyped says whether something stands in such a field that was not there when it opened (was).
export const isTyped = (field) => !!field && (field.text ?? `${field.title}\n${field.body}`).trim() !== (field.was ?? '').trim()
// isFor says whether the field on a line is for a comment that waits in the review already.
export const isFor = (writing, { path, side, line, body }) => writing?.was === body && writing.path === path && writing.side === side && writing.line === line

const newest = (all) => Object.fromEntries(Object.entries(all).sort(([, a], [, b]) => (a.at ?? 0) - (b.at ?? 0)).slice(-MOST))

export class Drafts {
  // store is forge.store, or the one of a tool's call. changed tells the page that another frame wrote one.
  constructor(store, { changed = () => {}, wait = SAVE_MS } = {}) {
    Object.assign(this, { store, changed, wait, work: Promise.resolve() })
    this.clear()
  }

  clear() {
    clearTimeout(this.timer)
    this.timer = 0
    this.all = {}
    this.mine = new Map() // a draft -> its parts that were changed here since it was last written, null for all of it
    this.turn = (this.turn ?? 0) + 1 // what is still being read is about another project
  }

  // next has one reading or writing come after the other.
  next(does) {
    return (this.work = this.work.then(does))
  }

  load() {
    return this.next(async () => {
      const { turn } = this
      const there = await keptOf(this.store, 'drafts')
      if (there && turn === this.turn) this.all = this.with(there)
      return this
    })
  }

  // with puts what was changed here into what the store has: another frame may have written a draft meanwhile, or another
  // part of the same one.
  with(all) {
    const next = { ...all }
    for (const [id, parts] of this.mine) {
      const own = this.all[id] ?? {}
      next[id] = parts ? { ...all[id], ...Object.fromEntries([...parts].map((name) => [name, own[name]])) } : own
      if (empty(next[id])) delete next[id]
    }
    return newest(next)
  }

  // get is the draft for a thing: '12' for a pull request or an issue, 'issue' and 'pull' for the new ones.
  get(id) {
    return this.all[id] ?? {}
  }

  // set changes a part of a draft; one that holds nothing any more goes, and with null all of it does.
  set(id, part) {
    const next = part && { ...this.all[id], ...part, at: Date.now() }
    const { [id]: _before, ...rest } = this.all
    this.all = newest(empty(next) ? rest : { ...rest, [id]: next })
    this.touched(id, part && [...Object.keys(part), 'at'])
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.save(), this.wait)
    return next
  }

  touched(id, parts) {
    const before = this.mine.get(id)
    this.mine.set(id, parts && before !== null ? new Set([...(before ?? []), ...parts]) : null)
  }

  // drop takes a draft away, once it was sent; or a part of it, such as the review.
  drop(id, part = null) {
    this.set(id, part)
    return this.save()
  }

  // save writes what was changed here, and answers whether it is kept. What is not, as when the page is closing or the
  // store is full, stays here for the next time.
  save() {
    clearTimeout(this.timer)
    this.timer = 0
    return this.next(async () => {
      const { turn } = this
      if (!this.mine.size) return true
      let mine = new Map() // what is on its way
      const back = () => {
        for (const [id, parts] of mine) this.touched(id, parts)
        mine = new Map()
      }
      try {
        await update(this.store, 'drafts', (there) => {
          if (turn !== this.turn) return undefined
          back() // it is asked again where another frame was faster
          this.all = this.with(there)
          ;[mine, this.mine] = [this.mine, mine]
          return this.all
        })
        return turn === this.turn
      } catch {
        if (turn === this.turn) back()
        return false
      }
    })
  }

  // heard takes in what another frame wrote. What is being typed here stays.
  async heard() {
    await this.load()
    this.changed()
  }
}

// reviewOf is a draft as GitHub takes a review: its verdict, its words and its comments on lines. One on lines that the
// changes lack now goes along in the words: GitHub would refuse all of the review for it.
export function reviewOf({ text = '', lines = [] }, { sha, verdict }) {
  const lost = lines.filter((one) => one.lost).map((one) => `On ${spanOf(one)} of \`${one.path}\`, changed since:\n\n${one.body.trim()}`)
  return JSON.stringify(
    {
      commit_id: sha,
      event: verdict,
      body: [text.trim(), ...lost].filter(Boolean).join('\n\n'),
      comments: lines.filter((one) => !one.lost).map(({ path, side, line, from, body }) => ({
        path,
        line,
        side: side === 'old' ? 'LEFT' : 'RIGHT',
        ...(from && from !== line && { start_line: Math.min(from, line), start_side: side === 'old' ? 'LEFT' : 'RIGHT' }),
        body: body.trim(),
      })),
    },
    null,
    2,
  )
}

const whose = (by) => (by ? `written by ${by}` : 'typed by the person')
const VERDICT = { APPROVE: 'approving', REQUEST_CHANGES: 'asking for changes' }

// told is a draft in words, for an AI that reads it.
export function told({ title, body, text, review, lines = [], branch, base, asDraft, day, labels, people, milestone, by, writing, editing, words }) {
  const on = (one) => `On ${one.path}, ${spanOf(one)}${one.side === 'old' ? ' as it was' : ''}`
  return [
    title !== undefined && `Title (${whose(by)}): ${title || '(none)'}`,
    (branch || base) && `Branch: ${branch || '(none yet)'}${base ? ` into ${base}` : ''}`,
    asDraft && 'It is opened as a draft',
    day && `Done by: ${day}`,
    body?.trim() && `Text:\n${body.trim()}`,
    labels?.length && `Labels: ${labels.join(', ')}`,
    people?.length && `Assigned to: ${people.join(', ')}`,
    milestone && `Milestone: ${milestone}`,
    text?.trim() && `Comment (${whose(by)}):\n${text.trim()}`,
    (review?.text?.trim() || VERDICT[review?.verdict]) && `Review, ${VERDICT[review.verdict] ?? 'only commenting'} (${whose(review.by)}):\n${review.text.trim() || '(no words)'}`,
    ...lines.map((one) => `${on(one)} (${whose(one.by)}):\n${one.body}`),
    writing && `${on(writing)}, still being typed and not in the review:\n${writing.text}`,
    ...Object.entries(editing ?? {}).map(([id, one]) => `In place of ${id.startsWith('body-') ? 'the description' : 'a comment that is there'}:\n${one.text}`),
    words && `For the commit when it is merged: ${words.title}\n${words.body}`,
  ].filter(Boolean).join('\n')
}
