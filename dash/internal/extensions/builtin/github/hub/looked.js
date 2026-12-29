// looked.js: which pull requests and issues the person had before them, and how far each had come then. What happened
// to one since is news. The times are GitHub's own, so that no two clocks are compared.
import { keptOf, update } from './kept.js'

const MOST = 400 // that a project keeps, the last ones

const idOf = ({ kind, number }) => `${kind} ${number}`
const latest = (all) => Object.fromEntries(Object.entries(all).sort(([, a], [, b]) => (a < b ? -1 : 1)).slice(-MOST))

export class Looked {
  constructor(store) {
    Object.assign(this, { store, all: {}, open: null })
  }

  // begin reads what was kept for the project that shows now.
  async begin(project) {
    const all = {} // another project may be picked before the store has answered
    Object.assign(this, { all, open: null })
    Object.assign(all, project && (await keptOf(this.store, 'looked')))
  }

  // isNews says whether something happened to one since. What was never opened is not news.
  isNews(item) {
    const at = this.all[idOf(item)]
    return !!at && item.at > at
  }

  // since is the time up to which the person knows the one they have open. It stays until they leave it, so that what is
  // new does not turn old before their eyes.
  since(item) {
    const id = idOf(item)
    return this.open?.id === id ? this.open.since : (this.all[id] ?? null)
  }

  // look notes that the person has it before them as it is now. It answers whether it was news.
  look(item) {
    const id = idOf(item)
    const news = this.isNews(item)
    if (this.open?.id !== id) this.open = { id, since: this.all[id] ?? null }
    if (item.at && !(this.all[id] >= item.at)) {
      this.all[id] = item.at
      this.save()
    }
    return news
  }

  leave() {
    this.open = null
  }

  // heard takes in what another window of the page kept.
  async heard() {
    const { all } = this
    take(all, (await keptOf(this.store, 'looked')) ?? {})
  }

  // save writes it beside what is there, unless another project shows by then.
  async save() {
    const { all } = this
    await update(this.store, 'looked', (there) => (all === this.all ? latest(take(all, there)) : undefined)).catch(() => {})
  }
}

// take has all know of each the later time that either has.
function take(all, there) {
  for (const [id, at] of Object.entries(there)) if (!(all[id] >= at)) all[id] = at
  return all
}
