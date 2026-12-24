// heads.js: the branches GitHub has, as far as they were read. It gives them by their names, a hundred at once, and a
// repository may have thousands: those that runs name are looked up, and others once somebody looks for them.

// isName says that something can be the name of a branch, as git takes them.
export const isName = (name) => /^[^\s~^:?*[\\]{1,244}$/.test(name ?? '')

export class Heads {
  // list are branches as shapes.js makes them; whole says that GitHub has no others, as it was at a time (at).
  constructor({ list = [], whole = false, at = 0 } = {}) {
    Object.assign(this, { whole, at, by: new Map(list.map((head) => [head.name, head])), asked: new Set(), mute: new Set() })
  }

  get list() {
    return [...this.by.values()]
  }
  get = (name) => this.by.get(name) ?? null

  // learn takes in branches that were read. asked are the names that were looked up: one that did not come is gone. When
  // GitHub did not answer (sure is false), nobody can say so of any.
  learn(list, asked = [], sure = true) {
    for (const head of list) this.by.set(head.name, head)
    for (const name of asked) if (!this.by.has(name)) (sure ? this.asked : this.mute).add(name)
    return this
  }

  // lacks says that GitHub has no branch of this name. One that is still to be looked up counts as gone until then: it is
  // calmer when a row comes than when it goes.
  lacks = (name) => !this.by.has(name) && !this.mute.has(name)
  // knows says that this is certain, one way or the other.
  knows = (name) => this.whole || this.by.has(name) || this.asked.has(name)

  // unasked are those of some names that nobody has looked up. Where all branches were read, that is only worth it for
  // names that are newer than the list: late says so.
  unasked = (names, late = () => true) => [...new Set(names)].filter((name) => name && !this.by.has(name) && !this.asked.has(name) && !this.mute.has(name) && (!this.whole || late(name)))
}
