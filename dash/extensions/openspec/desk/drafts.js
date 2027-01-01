// drafts.js: what somebody changes by hand and has not saved yet (write/draft.js). The extension's store keeps it for the
// project, so that it is there again once the page was closed, or when they come back to it. Here it is at once, and in the
// store a moment later.
const PLACE = { key: 'drafts', scope: 'project' }
const KEPT = 12
const ROOM = 600_000 // letters of all of them: the oldest make room
const CALM = 400 // ms without a key until the store has it

const isMap = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
const isDraft = (one) => isMap(one?.draft) && typeof one.draft.ground === 'string' && isMap(one.draft.form) && isMap(one.draft.first)
// keptIn is what the store has, without what is no draft: {key: {at, draft}}.
const keptIn = (value) => Object.fromEntries(Object.entries(isMap(value) ? value : {}).filter(([, one]) => isDraft(one)))

// fitting are as many of them as there is room for, the newest of all.
function fitting(all) {
  let room = ROOM
  const newest = Object.entries(all).toSorted(([, a], [, b]) => b.at - a.at).slice(0, KEPT)
  return Object.fromEntries(newest.filter(([, one]) => (room -= JSON.stringify(one).length) >= 0))
}

export class Drafts {
  constructor(forge) {
    this.forge = forge
    this.all = new Map() // key -> {at, draft}
    this.owed = new Set() // the keys that the store does not know the last of
  }

  // read takes what the store has, but for what is newer here.
  async read() {
    const kept = keptIn((await this.forge.store.get(PLACE)).value)
    const own = [...this.owed].filter((key) => this.all.has(key)).map((key) => [key, this.all.get(key)])
    this.all = new Map([...Object.entries(kept).filter(([key]) => !this.owed.has(key)), ...own])
  }
  of = (key) => this.all.get(key)?.draft ?? null

  put(key, draft) {
    this.all.set(key, { at: Date.now(), draft })
    this.owes(key)
  }
  // drop lets go of one at once: what was saved must not come back as what was not.
  drop(key) {
    if (!this.all.delete(key)) return
    this.owes(key)
    this.save().catch(() => {})
  }
  owes(key) {
    this.owed.add(key)
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.save().catch(() => {}), CALM) // it stays owed, and the next key tries again
  }

  // save has the store know all of it.
  async save() {
    clearTimeout(this.timer)
    if (!this.owed.size) return
    const keys = [...this.owed]
    this.owed.clear()
    try {
      await this.forge.store.update(PLACE, (there) => {
        const kept = keptIn(there)
        for (const key of keys) {
          const own = this.all.get(key)
          if (own) kept[key] = own
          else delete kept[key]
        }
        return fitting(kept)
      })
    } catch (error) {
      for (const key of keys) this.owed.add(key)
      throw error
    }
  }
}
