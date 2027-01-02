// book.js: what people and the AI say of the project's architecture, in one file of the project that they review and
// commit like any other: docs/architecture/map.json. The scan finds what the code is; the book says what it is for.
//
//   { forge_architecture: 1, about,
//     parts:   {path: {title, about, icon, layer}},
//     layers:  [{id, title, about}]                     from the top: each may use those under it
//     rules:   [{id, from, never, why} | {id, only, to, why}]
//     links:   [{from, to, about}]                      what no import shows
//     flows:   [{id, title, about, steps: [{from, to, says, where}]}]
//     notes:   {'base..head': {title, text, by}}        what a change does, in words
//     aliases: {start of an import: folder},  hidden: [path],  accepted: {finding: why} }
//
// What is said of a system, several repositories on one map, is the same in a file of its own, system.json, in the one of
// them that keeps it. There the first step of each path is a repository, and it says which ones they are:
//
//   { forge_system: 1, title, about,
//     members: [{id, repo, ref}]                        id: its folder on the map, repo: github.com/tea/shop, ref: the
//                                                       branch it is shown at, else the one its others start from
//     names:   {service: id},  parts, layers, rules, links, flows, notes, accepted }
//
// Every change is a list of edits, [[key, key], value], so two who write at once keep both, and a step can be undone.
import { fileName } from '../~kit/names.js'

export const FOLDER = 'docs/architecture'
export const FILE = 'map.json'
export const SYSTEM = 'system.json'
const MOST_STEPS = 60

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = (value, most = 2000) => (typeof value === 'string' ? value.trim().slice(0, most) : '')
const clean = (map) => Object.fromEntries(Object.entries(map).filter(([, value]) => value !== undefined && value !== '' && !(Array.isArray(value) && !value.length) && !(isMap(value) && !Object.keys(value).length)))
const listed = (value, make) => (Array.isArray(value) ? value.map((one) => (isMap(one) ? make(one) : null)).filter(Boolean) : [])
// stepsIn are those the store has, without those without the oldest of them, so many, and isStep says whether one is another.
const stepsIn = (value) => (value?.list ? value : { list: [], at: 0 })
const without = ({ list, at }, count) => ({ list: list.slice(count), at: Math.max(0, at - count) })
const isStep = (one, other) => one?.when === other.when && one.title === other.title
const mapped = (value, make) => (isMap(value) ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, make(one)]).filter(([, one]) => one !== null)) : {})

// A repository's folder on the map: one step of a path.
const ID = /^[^\s/][^/\n]*$/

// tidy reads what the file holds and keeps what makes sense: somebody may have written it by hand.
export function tidy(raw) {
  const said = isMap(raw) ? raw : {}
  return {
    title: text(said.title, 80),
    about: text(said.about),
    members: listed(said.members, (one) => (ID.test(text(one.id, 80)) && text(one.repo, 400) ? clean({ id: text(one.id, 80), repo: text(one.repo, 400), ref: text(one.ref, 250) }) : null)).filter(({ id }, i, all) => all.findIndex((one) => one.id === id) === i),
    specs: mapped(said.specs, (one) => (Array.isArray(one) ? one.map((ref) => text(ref, 1000)).filter(Boolean).slice(0, 60) : null)),
    names: mapped(said.names, (one) => (typeof one === 'string' ? one.trim() : null)),
    parts: mapped(said.parts, (one) => (isMap(one) ? clean({ title: text(one.title, 80), about: text(one.about), icon: text(one.icon, 40), layer: text(one.layer, 60) }) : null)),
    layers: listed(said.layers, (one) => (text(one.id, 60) ? clean({ id: text(one.id, 60), title: text(one.title, 80) || text(one.id, 60), about: text(one.about) }) : null)),
    rules: listed(said.rules, (one) => {
      const id = text(one.id, 60)
      if (!id) return null
      if (text(one.from) && text(one.never)) return clean({ id, from: text(one.from), never: text(one.never), why: text(one.why) })
      if (text(one.only) && text(one.to)) return clean({ id, only: text(one.only), to: text(one.to), why: text(one.why) })
      return null
    }),
    links: listed(said.links, (one) => (text(one.from) && text(one.to) ? clean({ from: text(one.from), to: text(one.to), about: text(one.about) }) : null)),
    flows: listed(said.flows, (one) =>
      text(one.id, 60) && text(one.title, 120)
        ? clean({
            id: text(one.id, 60),
            title: text(one.title, 120),
            about: text(one.about),
            steps: listed(one.steps, (step) => (text(step.to) ? clean({ from: text(step.from), to: text(step.to), says: text(step.says, 400), where: text(step.where, 400) }) : null)),
          })
        : null,
    ),
    notes: mapped(said.notes, (one) => (isMap(one) && text(one.text, 8000) ? clean({ title: text(one.title, 160), text: text(one.text, 8000), by: text(one.by, 60) }) : null)),
    aliases: mapped(said.aliases, (one) => (typeof one === 'string' ? one.trim() : null)),
    hidden: Array.isArray(said.hidden) ? said.hidden.filter((one) => typeof one === 'string' && one) : [],
    accepted: mapped(said.accepted, (one) => (typeof one === 'string' ? one : null)),
  }
}

// written is the file's text: always in the same order, so its diffs are small.
export function written(book, file = FILE) {
  const sorted = (map) => Object.fromEntries(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1)))
  const out = clean({
    title: book.title,
    about: book.about,
    members: book.members,
    names: sorted(book.names),
    specs: sorted(book.specs),
    layers: book.layers,
    parts: sorted(clean(book.parts)),
    rules: book.rules,
    links: book.links,
    flows: book.flows,
    notes: sorted(book.notes),
    aliases: sorted(book.aliases),
    hidden: [...book.hidden].sort(),
    accepted: sorted(book.accepted),
  })
  return `${JSON.stringify({ ...(file === SYSTEM ? { forge_system: 1 } : { forge_architecture: 1 }), ...out }, null, 2)}\n`
}

// put carries edits out on a book, and answers the edits that take them back: [keys, value, place]. A key of a list is the
// id of one of its things, and place is where in the list it goes. No value takes the thing away: undefined, or null once
// the store has kept the edit.
export function put(book, edits) {
  const next = structuredClone(book)
  const back = []
  // A folder may be called as something every object has, such as constructor.
  const own = (map, key) => (Object.hasOwn(map, key) ? map[key] : undefined)
  for (const [keys, said, place] of edits) {
    const value = said ?? undefined
    let at = next
    for (const key of keys.slice(0, -1)) {
      const inner = Array.isArray(at) ? at.find((one) => one.id === key) : (own(at, key) ?? (at[key] = {}))
      if (!inner) break
      at = inner
    }
    const last = keys[keys.length - 1]
    if (Array.isArray(at)) {
      const i = at.findIndex((one) => (one.id ?? one) === last)
      const had = i < 0 ? undefined : at[i]
      back.unshift([keys, structuredClone(had), i < 0 ? undefined : i])
      if (i >= 0) at.splice(i, 1)
      if (value !== undefined) at.splice(place ?? (i < 0 ? at.length : i), 0, structuredClone(value))
    } else {
      back.unshift([keys, structuredClone(own(at, last))])
      if (value === undefined) delete at[last]
      else at[last] = structuredClone(value)
    }
  }
  return { book: next, back }
}

export class Book {
  // file: which of the two it is, map.json or system.json
  constructor(bridge, { file = FILE } = {}) {
    this.bridge = bridge
    this.file = file
    this.at = { folder: FOLDER, path: file }
    this.kept = { key: file === SYSTEM ? 'system steps' : 'steps', scope: 'project' }
    this.data = tidy({})
    this.there = false // whether the project has the file
    this.version = '' // of the file as it was read last, '' where there is none
    this.broken = '' // why it can't be read, when it is there
    this.text = null
    this.steps = { list: [], at: 0 }
    this.busy = Promise.resolve()
  }

  static async open(bridge) {
    const book = new Book(bridge)
    await book.read()
    return book
  }

  // read takes the file in as it stands; it answers whether something changed. It waits for its turn: what it was told
  // before a word was written would take that word back.
  read() {
    return this.next(() => this.take())
  }
  async take() {
    let said = null
    this.version = ''
    try {
      const { text = null, version } = await this.bridge.files.read(this.at)
      said = text
      this.version = version
    } catch (error) {
      if (error.kind !== 'unavailable') throw error
    }
    this.steps = stepsIn((await this.bridge.store.get(this.kept)).value)
    if (said === this.text) return false
    this.text = said
    this.there = said !== null
    this.broken = ''
    if (said === null) this.data = tidy({})
    else
      try {
        this.data = tidy(JSON.parse(said))
      } catch (error) {
        // A file somebody is in the middle of writing: what was read last stays, and nothing is written over it.
        this.broken = error.message
      }
    return true
  }

  // next has one work wait for the other.
  next(work) {
    const run = this.busy.then(work)
    this.busy = run.catch(() => {})
    return run
  }
  // write does so with work that writes the file. It begins with what the file says by then, and does it again where
  // somebody else was faster, the background page for an AI or another window: so what they wrote stays.
  write(work) {
    return this.next(async () => {
      for (;;) {
        await this.take()
        try {
          return await work()
        } catch (error) {
          if (error.kind !== 'changed') throw error
        }
      }
    })
  }

  async save(data) {
    if (this.broken) throw Object.assign(new Error(`${FOLDER}/${this.file} is not valid JSON: ${this.broken}. Mend it first, so nothing is lost`), { kind: 'invalid' })
    const text = written(data, this.file)
    // A project of which nothing is said has no file: with the first word taken back it is as it was before.
    const there = text !== written(tidy({}), this.file)
    if (there) this.version = (await this.bridge.files.write({ ...this.at, text, version: this.version })).version
    else if (this.there) await this.bridge.files.remove(this.at)
    Object.assign(this, { data, there, text: there ? text : null })
  }

  // change carries out edits as one step: {title, by, edits}.
  change({ title, by = 'You', edits }) {
    return this.write(async () => {
      const { book, back } = put(this.data, edits)
      if (written(book) === written(this.data)) return false
      await this.save(tidy(book))
      const step = { title, by, when: Date.now(), edits, back }
      await this.keep((steps) => {
        const list = [...steps.list.slice(0, steps.at), step].slice(-MOST_STEPS)
        return { list, at: list.length }
      })
      return true
    })
  }
  // keep changes the steps as they are by then, and has them outlive the page. The oldest go where they are too many: a
  // step may set much text, the store takes under 1 MB a call, and its 5 MB are for all projects.
  async keep(change) {
    for (let less = 0, all = 0; ; less += Math.ceil((all - less) / 2)) {
      try {
        this.steps = await this.bridge.store.update(this.kept, (value) => {
          let steps = change(stepsIn(value))
          while (JSON.stringify(steps).length > 600_000 && steps.list.length > 1) steps = without(steps, 1)
          all = steps.list.length
          return without(steps, less)
        })
        return
      } catch (error) {
        if (error.kind !== 'too_large' || less >= all) throw error
      }
    }
  }

  get canUndo() {
    return this.steps.at > 0
  }
  get canRedo() {
    return this.steps.at < this.steps.list.length
  }
  // undo takes the last step back; with by, only when that one made it. It answers the step, or null.
  undo(by = null) {
    return this.write(async () => {
      const step = this.steps.list[this.steps.at - 1]
      if (!step || (by && step.by !== by)) return null
      await this.save(tidy(put(this.data, step.back).book))
      // Another page may have taken back the same one.
      await this.keep((steps) => (isStep(steps.list[steps.at - 1], step) ? { ...steps, at: steps.at - 1 } : steps))
      return step
    })
  }
  redo() {
    return this.write(async () => {
      const step = this.steps.list[this.steps.at]
      if (!step) return null
      await this.save(tidy(put(this.data, step.edits).book))
      await this.keep((steps) => (isStep(steps.list[steps.at], step) ? { ...steps, at: steps.at + 1 } : steps))
      return step
    })
  }
}

// idFor makes an id of some words that no other of a list has: 'Starting a run' -> 'starting-a-run'.
export function idFor(words, list) {
  const base = fileName(words) || 'one'
  let id = base
  for (let n = 2; list.some((one) => one.id === id); n++) id = `${base}-${n}`
  return id
}
