// draft.js: what a person typed and did not send yet, kept for the project until they do: a comment on each pull
// request and issue, a review with its line comments, a new issue, a new pull request. An AI may put its words
// here too: it is the person who reads them and sends them.
import { keptOf } from './kept.js'

const SAVE_MS = 400
const MOST = 60 // drafts kept, the oldest go first

export const empty = (draft) => !draft || !(draft.text?.trim() || draft.lines?.length || draft.review?.text?.trim() || draft.title?.trim() || draft.body?.trim())

export class Drafts {
  // store is forge.store, or the one of a tool's call. changed tells the page that another frame wrote one.
  constructor(store, { changed = () => {}, wait = SAVE_MS } = {}) {
    this.store = store
    this.changed = changed
    this.wait = wait
    this.clear()
  }

  clear() {
    clearTimeout(this.timer)
    this.timer = 0
    this.all = {}
    this.mine = new Set() // the drafts changed here since they were last written
    this.turn = (this.turn ?? 0) + 1 // what is still being read is about another project
  }

  async load() {
    const { turn } = this
    const there = await keptOf(this.store, 'drafts')
    if (there && turn === this.turn) this.all = this.with(there)
    return this
  }

  // with puts what was changed here into what the store has: another frame may have written a draft meanwhile.
  with(all) {
    const next = Object.fromEntries(Object.entries(all).filter(([id]) => !this.mine.has(id)))
    for (const id of this.mine) if (this.all[id]) next[id] = this.all[id]
    return next
  }

  // get is the draft for a thing: '12' for a pull request or an issue, 'issue' and 'pull' for the new ones.
  get(id) {
    return this.all[id] ?? {}
  }

  // set changes a part of a draft; one that holds nothing any more goes.
  set(id, part) {
    const next = { ...this.all[id], ...part, at: Date.now() }
    const rest = Object.entries(this.all).filter(([key]) => key !== id)
    this.all = Object.fromEntries((empty(next) ? rest : [...rest, [id, next]]).sort(([, a], [, b]) => (a.at ?? 0) - (b.at ?? 0)).slice(-MOST))
    this.mine.add(id)
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.save(), this.wait)
    return next
  }

  // drop takes a draft away, once it was sent; or a part of it, such as the review.
  drop(id, part = null) {
    this.set(id, part ?? { text: '', lines: [], review: null, title: '', body: '' })
    return this.save()
  }

  async save() {
    clearTimeout(this.timer)
    this.timer = 0
    const { turn } = this
    try {
      const { found, value } = await this.store.get({ key: 'drafts', scope: 'project' }) // when it refuses, nothing is written over
      if (turn !== this.turn) return
      this.all = this.with((found && value) || {})
      const { all } = this
      this.mine.clear()
      await this.store.set({ key: 'drafts', value: all, scope: 'project' })
    } catch {
      // The page is closing, or no project is picked any more.
    }
  }

  // heard takes in what another frame wrote. What is being typed here stays.
  async heard() {
    await this.load()
    this.changed()
  }
}

// reviewOf is a draft as GitHub takes a review: its verdict, its words and its comments on lines.
export function reviewOf({ text = '', lines = [] }, { sha, verdict }) {
  return JSON.stringify(
    {
      commit_id: sha,
      event: verdict,
      body: text.trim(),
      comments: lines.map(({ path, side, line, from, body }) => ({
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
