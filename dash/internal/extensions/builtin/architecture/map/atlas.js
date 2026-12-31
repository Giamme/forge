// atlas.js: the parts of a project and what uses what, at every level: folders inside folders down to files. One is
// made of one state of the project, or of two that are compared: then each part and link says whether it is new, gone
// or in both. A link between two files is a link between all that hold them, up to where they meet. A file somebody looks
// into has parts of its own: its functions and types (things.js).
import { baseOf, dirOf } from '../read/resolve.js'
import { languageOf } from '../read/languages.js'
import { steadyIn } from './steady.js'
import { fileOf } from './things.js'

const SOFT = new Set(['type', 'name', 'const'])

// A use that runs in the same program: what a circle or a layer is about. An address that is called, a type and what
// people wrote down join parts too, but either side can be changed, tested and started without the other.
export const runs = ({ kind }) => kind === '' || kind === 'late'

// The folder all code of a part is in says nothing of its own.
const SOURCE = /(^|\/)(src|source|sources)$/i
// A shelf only holds others of its kind: what a sentence is about is web, not apps.
const SHELF = /(^|\/)(apps|packages|services|libs?|modules|crates|projects|plugins|functions|workers|cmd|internal|pkg|src)$/i
const byName = (a, b) => (baseOf(a) < baseOf(b) ? -1 : baseOf(a) > baseOf(b) ? 1 : a < b ? -1 : 1)
// The pseudo-folder that holds the packages from outside: no path begins like it.
export const LIBRARIES = 'outside:'

// How much a use says: an import that runs, one that waits until it is needed, an address that is called, a message that
// is sent, what people wrote down, then the types alone, and a name in a string.
const RANK = { '': 7, near: 6, late: 5, call: 4, sent: 4, said: 3, const: 2, type: 1, name: 0 }
export const strongest = (kinds) => kinds.reduce((best, kind) => (RANK[kind] > RANK[best] ? kind : best))

export class Atlas {
  // after: the state the map shows. before: the one it is compared with. moved: the files that only changed place in
  // between, old path to new: they are the same file still. sizes: how many lines came and went in each file, by its
  // path. book: what people and the AI said of it.
  // tests: also show tests; packages: also show the outside packages, not only the systems. like: the atlas of all that
  // was there at some time (past.js): what is in what is as it has it, so that the two can be laid out as one.
  constructor({ after, before = null, moved = new Map(), sizes = new Map(), book = null, tests = false, packages = false, name = '', like = null }) {
    Object.assign(this, { after, before, sizes, book, tests, packages, name, like, renamed: moved })
    this.moved = before ? new Map([...moved].filter(([from, to]) => before.files.has(from) && after.files.has(to) && !after.files.has(from) && !before.files.has(to))) : new Map()
    this.parts = new Map()
    this.inner = new Map() // the links of things that are part of one between two files
    this.things = new Map() // what is in the files one looked into (things.js)
    this.groups = new Map() // parts of a crowded folder that a map shows together (crowds.js), each with parts of its own
    this.joined = new Map()
    this.kept = new Map()
    this.meets = new WeakMap()
    this.build()
    this.addOutside()
    this.link()
  }

  once(name, make) {
    if (!this.kept.has(name)) this.kept.set(name, make())
    return this.kept.get(name)
  }

  // ---- the parts

  hides(path) {
    return (this.book?.hidden ?? []).some((one) => path === one || path.startsWith(`${one.replace(/\/$/, '')}/`))
  }

  // nowAt is where a path of the state before is now: a file that moved, or a folder whose files did.
  nowAt(path) {
    if (!this.moved.size) return path
    const to = this.moved.get(path)
    if (to || this.before.files.has(path)) return to ?? path
    return this.once(`now ${path}`, () => {
      for (const one of this.after.files.keys()) if (one.startsWith(`${path}/`)) return path
      for (const [from, now] of this.moved) if (dirOf(from) === path) return dirOf(now)
      return path
    })
  }

  build() {
    const { after, before, tests, like } = this
    const files = new Map()
    for (const [state, side] of [[before, 'before'], [after, 'after']]) {
      for (const [path, file] of state?.files ?? []) {
        const here = side === 'before' ? this.nowAt(path) : path
        // Whether it helps tests alone may be told by others (read/helpers.js): what it is now, it was before.
        const { test } = after?.files.get(here) ?? file
        if ((test && !tests) || this.hides(path)) continue
        if (like && !like.files.has(here)) continue
        const one = files.get(here) ?? files.set(here, { test }).get(here)
        const said = state.facts.get(path)
        one[side] = { path, blob: file.blob, lines: said.lines, unread: !!said.unread, said }
      }
    }
    this.files = files

    // Folders first as they are, then those that hold nothing but one other folder are joined with it.
    const folders = (this.tree = like?.tree ?? treeOf(files.keys()))
    const own = like && treeOf(files.keys())
    const [hasFolder, hasFile] = like ? [(path) => own.has(path), (path) => files.has(path)] : [() => true, () => true]
    // A repository of a system stands for itself, however little is in it.
    const repos = this.repos
    const deepest = (path) => {
      const through = []
      let at = path
      while (!folders.get(at).files.length && folders.get(at).folders.size === 1 && !repos.has(at)) {
        const [next] = folders.get(at).folders
        if (repos.has(next)) break
        through.push(at)
        at = next
      }
      return { at, through }
    }
    const counts = new Map()
    const countOf = (path) => {
      if (!counts.has(path)) counts.set(path, [...folders.get(path).folders].reduce((sum, one) => sum + countOf(one), folders.get(path).files.length))
      return counts.get(path)
    }
    const walk = (path, over) => {
      const { at, through } = deepest(path)
      const id = over === null ? '' : at
      for (const one of through) this.joined.set(one, id)
      if (over === null) this.joined.set(at, '')
      const part = this.add({ id, kind: 'folder', over, path: at })
      // Where most of a part is in its src, that is not a part in it: what it holds stands in the part itself.
      const source = [...folders.get(at).folders].filter((one) => SOURCE.test(one) && countOf(one) >= countOf(at) * 0.6)
      for (const one of source) this.joined.set(one, id)
      if (over !== null) Object.assign(part, { through, source })
      const holders = [at, ...source].map((one) => folders.get(one))
      const inner = holders.flatMap((one) => [...one.folders]).filter((one) => !source.includes(one) && hasFolder(one))
      part.parts = [...inner.sort(byName).map((one) => walk(one, id)), ...holders.flatMap((one) => one.files).filter(hasFile).sort(byName).map((one) => this.add({ id: one, kind: 'file', over: id, path: one }).id)]
      for (const child of part.parts) this.sum(part, this.parts.get(child))
      this.close(part)
      return id
    }
    walk('', null)
  }

  add({ id, kind, over, path }) {
    const from = over === null ? '' : (this.parts.get(over)?.path ?? '')
    const part = { id, kind, over, path, name: over === null ? this.name : from ? path.slice(from.length + 1) : path, deep: over === null ? 0 : this.parts.get(over).deep + 1, parts: [], files: 0, unread: 0, lines: 0, languages: {}, was: '', changed: 0, more: 0, less: 0 }
    if (kind === 'file') {
      const { before, after } = this.files.get(path)
      const said = after ?? before
      part.files = 1
      part.unread = said.unread ? 1 : 0
      part.lines = said.lines
      part.languages[languageOf(path)] = said.lines
      part.was = !this.before ? '' : !before ? 'new' : !after ? 'gone' : before.blob !== after.blob || (!after.blob && this.after.now) ? 'changed' : ''
      if (before && after && before.path !== after.path) part.moved = before.path
      if (part.moved && !part.was) part.was = 'changed'
      if (this.before && part.was) {
        const [now, then] = [after?.lines ?? 0, before?.lines ?? 0]
        const [more, less] = this.sizes.get(path) ?? [Math.max(0, now - then), Math.max(0, then - now)]
        Object.assign(part, { changed: 1, more, less })
      }
    } else part.count = { new: 0, gone: 0 }
    this.parts.set(id, part)
    return part
  }

  // addOutside puts the systems the project talks to beside its own parts, and the packages, when they are asked for,
  // into a part of their own.
  addOutside() {
    const all = this.outside()
    const root = this.parts.get('')
    const add = (id, kind, over, one) => {
      const part = { id, kind, over, path: id, name: one.title, sort: one.sort, deep: this.parts.get(over).deep + 1, parts: [], files: 0, unread: 0, lines: 0, languages: {}, was: one.was, changed: 0, more: 0, less: 0, outside: true }
      this.parts.set(id, part)
      this.parts.get(over).parts.push(id)
      return part
    }
    for (const one of all) if (one.sort !== 'package') add(one.id, 'system', '', one)
    const packages = all.filter((one) => one.sort === 'package')
    if (!packages.length) return
    const was = packages.every((one) => one.was === 'new') ? 'new' : packages.every((one) => one.was === 'gone') ? 'gone' : packages.some((one) => one.was) ? 'changed' : ''
    Object.assign(add(LIBRARIES, 'folder', '', { title: 'Libraries', sort: 'package', was }), { files: 0, count: { new: 0, gone: 0 } })
    for (const one of packages) add(one.id, 'package', LIBRARIES, one)
    root.parts.sort((a, b) => (this.parts.get(a).kind === 'system') - (this.parts.get(b).kind === 'system'))
  }

  sum(part, child) {
    part.files += child.files
    part.unread += child.unread
    part.lines += child.lines
    part.changed += child.changed
    part.more += child.more
    part.less += child.less
    for (const [language, lines] of Object.entries(child.languages)) part.languages[language] = (part.languages[language] ?? 0) + lines
    if (child.kind === 'file') {
      if (child.was === 'new' || child.was === 'gone') part.count[child.was]++
    } else {
      part.count.new += child.count.new
      part.count.gone += child.count.gone
    }
  }

  // A folder is new when nothing of it was there, and gone when nothing of it is left.
  close(part) {
    if (this.before) part.was = part.files && part.count.new === part.files ? 'new' : part.files && part.count.gone === part.files ? 'gone' : part.changed ? 'changed' : ''
  }

  // said is what people and the AI wrote of a part. A folder that was joined with others may be meant by the path of
  // each; keyOf is the one a new word goes to: where there are words already, else homeOf.
  said(id) {
    const all = this.book?.parts ?? {}
    if (this.repos.has(id)) return all[id] ?? {}
    const { through = [], source = [] } = this.parts.get(id) ?? {}
    return through.length || source.length ? Object.assign({}, ...[...source, ...through].map((path) => all[path]), all[id]) : (all[id] ?? {})
  }
  // repos are the folders at the top of a system that are repositories (read/join.js); of a single project there are none.
  get repos() {
    return this.once('repos', () => new Set([this.after, this.before].flatMap((state) => state?.members?.map(({ name }) => name) ?? [])))
  }
  keyOf(id) {
    if (this.repos.has(id)) return id
    const all = this.book?.parts ?? {}
    const { through = [], source = [] } = this.parts.get(id) ?? {}
    return [id, ...through.toReversed(), ...source].find((path) => all[path]) ?? this.homeOf(id)
  }
  // homeOf is the path to write a part down by. While services holds nothing but services/api/src the three are one part
  // on the map. What is said of it is meant for services/api: that stays true when a second service comes beside it.
  homeOf(id) {
    const chain = [...(this.parts.get(id)?.through ?? []), id]
    const source = chain.findIndex((path) => SOURCE.test(path))
    return source > 0 ? chain[source - 1] : (chain.findLast((path) => !SOURCE.test(path)) ?? id)
  }
  // foldersOf are all folders a part stands for.
  foldersOf(id) {
    const { path, through = [], source = [] } = this.parts.get(id)
    return [path, ...through, ...source]
  }

  get root() {
    return this.parts.get('')
  }
  get(id) {
    return this.parts.get(id) ?? this.things.get(id) ?? this.groups.get(id) ?? null
  }
  // opens says whether there is something in a part to look into: a folder, a file whose things are known, a class.
  opens(id) {
    return this.get(id).parts.length > 0
  }

  // at is the part a path stands for: a file, a folder, or the one a folder was joined with; null when it is not shown.
  at(path) {
    if (path !== '' && this.get(path)) return path
    if (this.joined.has(path)) return this.joined.get(path)
    // What is in a file that is not open stands for its file.
    const file = path?.includes('#') ? fileOf(path) : path
    return file !== path ? this.at(file) : null
  }
  // over lists the parts that hold one, from the project down to itself.
  chain(id) {
    const chains = this.once('chains', () => new Map())
    if (!chains.has(id)) {
      const { over } = this.get(id)
      chains.set(id, over === null ? [id] : [...this.chain(over), id])
    }
    return chains.get(id)
  }
  holds(outer, inner) {
    if (outer === '' || inner === outer) return true
    const part = this.get(outer)
    if (!part?.parts.length) return false
    const chain = this.chain(inner)
    return chain.includes(outer) || (!!part.group && part.parts.some((one) => chain.includes(one)))
  }
  // closer goes from a shelf into the one folder on it that all of some parts are in.
  closer(id, all) {
    const { kind, path, parts } = this.parts.get(id)
    const inner = kind === 'folder' && SHELF.test(path) && parts.find((one) => this.parts.get(one).kind === 'folder' && all.every((end) => this.holds(one, end)))
    return inner ? this.closer(inner, all) : id
  }
  // standing is where the map shows a part: here in its own place (layered.js moves some). Of a group that this one does
  // not show it is where those in it stand.
  standing(id) {
    const part = this.get(id)
    if (part?.group && !this.parts.has(id)) return part.parts.flatMap((one) => this.standing(one))
    return part ? [id] : []
  }
  // unmapped are the files that changed and have no place on the map, such as words, pictures and what is left off it:
  // [{path, was, from}], from being where one that moved was before.
  get unmapped() {
    const { before, after, files, renamed } = this
    if (!before || this.plan) return []
    return this.once('unmapped', () => {
      const from = new Map([...renamed].map(([old, now]) => [now, old]))
      const out = []
      for (const [path, { blob }] of after.all) {
        if (files.has(path)) continue
        const old = before.all.has(path) ? path : from.get(path)
        const was = before.all.get(old)
        // What is not committed yet has no name for its contents.
        if (!was || !blob || was.blob !== blob || old !== path) out.push({ path, was: was ? 'changed' : 'new', ...(was && old !== path && { from: old }) })
      }
      for (const path of before.all.keys()) if (!after.all.has(path) && !renamed.has(path) && !files.has(path)) out.push({ path, was: 'gone' })
      return out.sort((a, b) => (a.path < b.path ? -1 : 1))
    })
  }
  // under lists the files of a part.
  under(id) {
    const part = this.get(id)
    if (!part) return []
    if (part.kind === 'file' || part.kind === 'thing') return [part.path]
    if (part.outside) return []
    return this.once(`under ${id}`, () => part.parts.flatMap((child) => this.under(child)))
  }

  // isTest says whether a part is nothing but tests and what helps them. The map can show them, and what it says of the
  // architecture is the same then: a test may use anything, reach everywhere and be long.
  isTest(id) {
    if (!this.tests) return false
    const files = this.under(id)
    return files.length > 0 && files.every((path) => this.files.get(path)?.test)
  }

  // ---- the links

  link() {
    const all = new Map()
    // What the files of one folder use of each other is read once somebody looks into it (read/near.js). Between two
    // states such a link counts when both were read: else each would be new, or gone.
    const known = (side, from, to) => {
      const other = side === 'before' ? 'after' : 'before'
      if (!this[other]) return true
      const [a, b] = [from, to].map((path) => this.files.get(side === 'before' ? this.nowAt(path) : path)?.[other]?.path)
      return !a || !b || dirOf(a) !== dirOf(b) || !!this[other].nearKnown?.has(dirOf(a))
    }
    const take = (side, from, to, uses) => {
      const before = side === 'before'
      const [a, b] = [this.at(before ? this.nowAt(from) : from), this.at(before ? this.nowAt(to) : to)]
      if (a === null || b === null || a === b || this.holds(b, a) || this.holds(a, b)) return
      const name = `${a}\n${b}`
      const link = all.get(name) ?? all.set(name, { from: a, to: b, before: [], after: [] }).get(name)
      for (const use of uses) link[side].push({ line: use.line, kind: use.kind, names: use.names, from, to, text: use.text, answered: use.answered })
    }
    const steady = steadyIn(this, (side, path) => (side === 'before' ? this.nowAt(path) : this.files.get(path)?.before?.path))
    for (const [state, side] of [[this.before, 'before'], [this.after, 'after']]) {
      if (!state) continue
      for (const { from, to, at } of state.links) take(side, from, to, at.map(([line, kind, names]) => ({ line, kind, names })))
      for (const [kind, wires] of [['call', state.wires.calls], ['sent', state.wires.sent]]) {
        for (const wire of wires) {
          // One that both states have the two ends of is neither new nor gone: it is there if it is there now.
          const other = steady(side, kind, wire)
          if (other && side === 'before') continue
          for (const [on, one] of other ? [['before', other], [side, wire]] : [[side, wire]]) take(on, one.from, one.to, [{ line: one.line, kind, answered: one.answered, text: one.text }])
        }
      }
      for (const { from, to, about } of this.book?.links ?? []) take(side, from, to, [{ line: 0, kind: 'said', text: about }])
      for (const { from, to, at } of state.near ?? []) if (known(side, from, to)) take(side, from, to, at.map(([line, kind, names]) => ({ line, kind, names })))
    }
    for (const one of this.outside()) {
      for (const side of ['before', 'after']) for (const { path, line, text } of one[side]) take(side, path, one.id, [{ line, kind: '', text }])
    }
    this.links = [...all.values()]
    this.from = new Map()
    this.to = new Map()
    for (const link of this.links) {
      this.told(link)
      this.from.get(link.from)?.push(link) ?? this.from.set(link.from, [link])
      this.to.get(link.to)?.push(link) ?? this.to.set(link.to, [link])
    }
  }
  // told says of a link what its uses come to: its kind, whether it is a soft one, and whether it is new or gone.
  told(link) {
    const said = link.after.length ? link.after : link.before
    link.kind = strongest(said.map((use) => use.kind))
    link.soft = SOFT.has(link.kind)
    link.was = !this.before || (link.after.length && link.before.length) ? '' : link.after.length ? 'new' : 'gone'
  }

  // linksOf lists the links that leave a part (dir 'from') or come to it ('to'), not those inside it.
  linksOf(id, dir) {
    return this.once(`${dir} ${id}`, () => {
      const other = dir === 'from' ? 'to' : 'from'
      const part = this.get(id)
      const own = this[dir].get(id) ?? []
      if (part.kind === 'file' || !part.parts.length) return own
      return [...own, ...part.parts.flatMap((child) => this.linksOf(child, dir))].filter((link) => !this.holds(id, link[other]))
    })
  }

  // meet is where a link's two ends part: {over, from, to}, the deepest part that holds both, and its two parts.
  meet(link) {
    const known = this.meets.get(link)
    if (known) return known
    const [a, b] = [this.chain(link.from), this.chain(link.to)]
    let i = 0
    while (a[i] === b[i]) i++
    const met = { over: a[i - 1], from: a[i], to: b[i], deep: i }
    this.meets.set(link, met)
    return met
  }

  // inside is what a folder shows when it is open, or a file or a class: the roads between its parts, and the streets
  // that lead from them out to its edge and in from it, one for each road they join.
  //   roads: [{id, from, to, links, was, soft, kind, weight}]
  //   streets: [{id, part, way: 'out' | 'in', road, links, was, ...}]   road names where the two ends meet
  inside(id) {
    return this.once(`inside ${id}`, () => {
      const deep = this.chain(id).length
      const roads = new Map()
      const streets = new Map()
      const add = (map, name, make, link) => {
        const one = map.get(name) ?? map.set(name, { id: name, ...make(), links: [] }).get(name)
        one.links.push(link)
      }
      const part = this.get(id)
      if (part.kind !== 'folder' && !part.parts.length) return { roads: [], streets: [] }
      const seen = new Set()
      const under = id === '' ? null : new Set([id, ...this.within(id)])
      const look = (link) => {
        if (seen.has(link)) return
        seen.add(link)
        const [a, b] = [this.chain(link.from), this.chain(link.to)]
        const [inA, inB] = [a[deep - 1] === id && a.length > deep, b[deep - 1] === id && b.length > deep]
        if (inA && inB) {
          if (a[deep] !== b[deep]) add(roads, `${a[deep]}\n${b[deep]}`, () => ({ from: a[deep], to: b[deep] }), link)
          return
        }
        const { from, to } = this.meet(link)
        const road = `${from}\n${to}`
        if (inA) add(streets, `${a[deep]}\nout\n${road}`, () => ({ part: a[deep], way: 'out', road }), link)
        if (inB) add(streets, `${b[deep]}\nin\n${road}`, () => ({ part: b[deep], way: 'in', road }), link)
      }
      if (!under) this.links.forEach(look)
      // The links of a file as a whole are those of its folder, not of what is in it.
      else for (const one of under) if (part.kind === 'folder' || this.things.has(one)) for (const link of [...(this.from.get(one) ?? []), ...(this.to.get(one) ?? [])]) look(link)
      const done = (one) => Object.assign(one, summed(one.links))
      return { roads: [...roads.values()].map(done), streets: [...streets.values()].map(done) }
    })
  }
  // within lists all parts in a folder, at every level down to the files; of a file or a class its things.
  within(id) {
    return this.once(`within ${id}`, () => this.get(id).parts.flatMap((child) => [child, ...(this.get(child).kind === 'file' ? [] : this.within(child))]))
  }

  // between are the links from one part to another, whatever their levels.
  between(from, to) {
    return this.linksOf(from, 'from').filter((link) => this.holds(to, link.to))
  }
  // road is the sum of them, as one of inside's roads; null when there is none.
  road(from, to) {
    const links = this.between(from, to)
    return links.length ? { id: `${from}\n${to}`, from, to, links, ...summed(links) } : null
  }

  // neighbours sums the links of a part by the other end, as seen from where the two meet: the parts beside it, and
  // those beside the folders that hold it. The most used come first.
  neighbours(id, dir) {
    return this.once(`near ${dir} ${id}`, () => {
      const other = dir === 'from' ? 'to' : 'from'
      const all = new Map()
      for (const link of this.linksOf(id, dir)) {
        const end = this.meet(link)[other]
        all.get(end)?.push(link) ?? all.set(end, [link])
      }
      return [...all].map(([part, links]) => ({ part, links, ...summed(links) })).sort((a, b) => b.weight - a.weight || (a.part < b.part ? -1 : 1))
    })
  }

  // ---- outside: what the project talks to, and the packages it imports

  // outside lists the systems, and the packages when they are asked for, each with the files that use it:
  // [{id, title, sort, was, at: [{path, line, text}], parts}]
  outside() {
    return this.once('outside', () => {
      const all = new Map()
      const take = (state, side) => {
        const add = (id, title, sort, at, more = {}) => {
          const shown = at.filter(([path]) => this.at(side === 'before' ? this.nowAt(path) : path) !== null)
          if (!shown.length) return
          const one = all.get(id) ?? all.set(id, { id, title, sort, before: [], after: [], ...more }).get(id)
          one[side].push(...shown.map(([path, line, text]) => ({ path, line, text })))
        }
        for (const { id, title, sort, at } of state?.wires.systems.values() ?? []) add(`system:${id}`, title, sort, at)
        if (this.packages) for (const [id, { kind, name, at }] of state?.outside ?? []) add(`package:${id}`, name, 'package', at, { from: kind })
      }
      take(this.before, 'before')
      take(this.after, 'after')
      return [...all.values()]
        .map((one) => ({ ...one, at: one.after.length ? one.after : one.before, was: !this.before || (one.before.length && one.after.length) ? '' : one.after.length ? 'new' : 'gone' }))
        .sort((a, b) => b.at.length - a.at.length || (a.title < b.title ? -1 : 1))
    })
  }
}

// treeOf are the folders that some files are in, each with what is right in it: Map(path -> {folders, files}).
function treeOf(paths) {
  const folders = new Map([['', { folders: new Set(), files: [] }]])
  for (const path of paths) {
    let inside = dirOf(path)
    const known = folders.has(inside)
    if (!known) folders.set(inside, { folders: new Set(), files: [] })
    folders.get(inside).files.push(path)
    while (inside) {
      const over = dirOf(inside)
      const had = folders.has(over)
      if (!had) folders.set(over, { folders: new Set(), files: [] })
      folders.get(over).folders.add(inside)
      if (had && folders.get(over).folders.size > 1 && known) break
      inside = over
    }
  }
  return folders
}

// summed says of some links together what one says of itself.
export function summed(links) {
  const fresh = links.filter((link) => link.was !== 'gone')
  const said = fresh.length ? fresh : links
  let weight = 0
  for (const link of said) weight += (link.after.length || link.before.length) && Math.min(6, Math.max(link.after.length, 1))
  const [some, all] = [links.some((link) => link.was), new Set(links.map((link) => link.was))]
  return {
    kind: strongest(said.map((link) => link.kind)),
    soft: said.every((link) => link.soft),
    weight,
    was: all.size === 1 ? links[0].was : some ? 'changed' : '',
  }
}
