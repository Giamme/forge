// deep.js: the insides of a state's files, each read when somebody looks into it, and where what a function uses is
// written in the other files. The scan says which file uses which; from here on one gets from a function to the next,
// also through a file that only passes names on, a field of another class, and a type to the class made after it.
import { broughtAs, packageIn, spread, typeIn, typesIn, usesOf, wiredOf } from './calls.js'
import { insideOf } from './inside.js'
import { factsOf, isTest, languageOf } from './languages.js'
import { baseOf, dirOf } from './resolve.js'

const HELD = 900 // files held at once; the one asked for first is the first to go
const FAR = 6 // steps a name is followed, from file to file
const CALLERS = 80 // files read to say who uses what is in one
const MAKERS = 40 // files read to find what is made after a type
const KEEPERS = 12 // files that keep one in a field, through which others may use it: of more it is a tool of all
const SELF = 'default'
const BREATH = 14 // ms of work after which the page may draw
const breath = () => new Promise((go) => setTimeout(go))

const stemOf = (path) => baseOf(path).replace(/\.[^.]+$/, '')
const covers = (one, line) => (one.only ? one.only.includes(line) : (line >= one.top && line <= one.end) || one.more.some(([from, to]) => line >= from && line <= to))
const long = (one) => (one.only ? Infinity : one.end - one.top)
// Files that are there to pass on what others hold.
const isDoor = (path) => /(?:^|\/)(?:index\.[cm]?[jt]sx?|__init__\.py|mod\.rs|lib\.rs)$/.test(path)

export class Deep {
  // state: as scan.js makes it. texts(state, paths) answers Map(path -> text); near(state, folders) has read what the
  // files of some folders use of each other without an import.
  constructor(state, { texts, near = async () => {} }) {
    Object.assign(this, { state, texts, near })
    this.all = new Map()
    this.asked = new Map()
    this.kept = new Map()
    this.found = new Map() // what users() found, by the file
    this.made = new Map() // what makers() found, by 'path#id'
  }

  // ---- reading

  // read answers what is in some files, null for one that cannot be read:
  //   { path, language, raw, text, things, through, uses, keeps, places }
  // things, through and text as insideOf has them, raw the text as it is written, uses as usesOf has them, for each of
  // the things, and places: Map(id -> where in the list).
  async read(paths) {
    const missing = [...new Set(paths)].filter((path) => this.state.files.has(path) && !this.all.has(path) && !this.asked.has(path))
    if (missing.length) {
      // What is asked for at one time is read together: each time git is asked it takes a while.
      const batch = (this.batch ??= this.gather())
      batch.paths.push(...missing)
      for (const path of missing) this.asked.set(path, batch.work)
    }
    await Promise.all(paths.map((path) => this.asked.get(path)))
    return paths.map((path) => this.all.get(path) ?? null)
  }
  async one(path) {
    return (await this.read([path]))[0]
  }
  gather() {
    const paths = []
    const work = breath().then(() => {
      this.batch = null
      return this.take(paths)
    })
    const done = () => paths.forEach((path) => this.asked.delete(path))
    work.then(done, done)
    return { paths, work }
  }
  async take(paths) {
    await this.near(this.state, [...new Set(paths.map(dirOf))])
    const texts = await this.texts(this.state, paths)
    let last = performance.now()
    for (const path of paths) {
      this.all.set(path, texts.has(path) ? this.taken(path, texts.get(path)) : null)
      if (performance.now() - last < BREATH) continue
      await breath()
      last = performance.now()
    }
    for (const path of this.all.keys()) {
      if (this.all.size <= HELD) break
      if (!paths.includes(path)) this.all.delete(path)
    }
  }
  taken(path, raw) {
    const { state } = this
    const inside = insideOf(path, raw)
    const said = wiredOf(state.wires, path)
    const wired = said.calls || said.tables ? spread(said, state.facts.get(path)?.offers ?? [], factsOf(path, raw, { every: true }).offers) : said
    const uses = usesOf({ path, inside, links: this.linksFrom(path), facts: state.facts, wired, mates: state.mates?.get(dirOf(path)) })
    // The one class of a file is no thing of it: what it stands for is kept beside them.
    const keeps = inside.through ? (wired.tables ?? []).filter(({ line }) => !inside.things.some(({ top, end }) => line >= top && line <= end)) : []
    return { path, language: languageOf(path), raw, ...inside, uses, keeps, places: new Map(inside.things.map((one, i) => [one.id, i])) }
  }

  // ---- the scan's links, by the file at either end

  linksFrom(path) {
    return this.links.from.get(path) ?? []
  }
  linksTo(path) {
    return this.links.to.get(path) ?? []
  }
  get links() {
    const { state } = this
    const count = state.near?.length ?? 0
    if (this.index?.count !== count) {
      const [from, to] = [new Map(), new Map()]
      for (const link of [...state.links, ...(state.near ?? [])]) {
        from.get(link.from)?.push(link) ?? from.set(link.from, [link])
        to.get(link.to)?.push(link) ?? to.set(link.to, [link])
      }
      this.index = { count, from, to }
    }
    return this.index
  }

  // ---- where a name is written

  // typeOf is the place of a class or a type in a file: -1 for the one the file is all about, null when it is not there.
  typeOf(one, name) {
    if (one.through && (one.through.name.split('.').pop() === name || (name === SELF && one.through.given))) return -1
    const at = one.things.findIndex((thing) => thing.over < 0 && (thing.name === name || (name === SELF && thing.given) || thing.names?.includes(name)))
    if (at >= 0) return at
    const inner = one.things.findIndex((thing) => thing.name === name && (thing.kind === 'class' || thing.kind === 'type'))
    return inner >= 0 ? inner : null
  }
  // thingAt is the smallest thing of a file that a line belongs to; -1 for none.
  thingAt(one, line) {
    let best = -1
    one.things.forEach((thing, i) => {
      if (covers(thing, line) && (best < 0 || long(thing) < long(one.things[best]))) best = i
    })
    return best
  }

  // leads says where a use leads, by the files that were read: { path, id, sure }, id being '' for the file as a whole
  // and sure that the very thing was found; or { wants }, the file it has to read first. A use is as usesOf has them.
  leads({ path, name = '', of = '', field, answered }, far = 0) {
    const one = this.all.get(path)
    if (one === undefined && this.state.files.has(path)) return { wants: path }
    const at = (place, sure = true) => ({ path, id: place < 0 ? '' : one.things[place].id, sure })
    if (!one) return { path, id: '', sure: false }
    if (answered) return at(this.thingAt(one, answered))
    if (!name && !of) return at(-1, false)
    const holder = this.typeOf(one, of || name)
    if (!of) return holder !== null ? at(holder) : (this.onward(one, name, { name }, far) ?? at(-1, false))
    if (holder === null) {
      const found = this.onward(one, of, { name, of, field }, far)
      if (found) return found
      // What a file gives as its own may have any name where it is taken.
      const own = this.typeOf(one, SELF)
      return own === null ? at(-1, false) : this.member(one, own, name, far)
    }
    if (!field) return this.member(one, holder, name, far, of)
    let there = { one, at: holder }
    for (const own of field.split('.')) {
      const type = this.fieldOf(there.one, there.at, own)
      if (type?.wants) return type
      const found = type && this.classOf(type.one, type.name, far)
      if (found?.wants) return found
      if (!found) return at(holder, false)
      there = found
    }
    return this.member(there.one, there.at, name, far)
  }

  // fieldOf is the type of what a field of a class holds: { one, name }, one being the file that says it: that of the
  // class, or of what it is made after.
  fieldOf(one, holder, field, far = 0) {
    const name = typeIn(one, one.language, field) ?? this.gathered(one, holder, field)
    if (name) return { one, name }
    if (far > 3) return null
    for (const base of this.basesOf(one, holder)) {
      const found = this.classOf(one, base, far)
      if (found?.wants) return found
      const type = found && this.fieldOf(found.one, found.at, field, far + 1)
      if (type) return type
    }
    return null
  }
  // gathered is what an object has under a name: api = { orders, stock: levels }.
  gathered(one, place, field) {
    if (place < 0 || !/^values?$/.test(one.things[place].kind)) return undefined
    const { line, end } = one.things[place]
    const said = one.text.split('\n').slice(line - 1, end).join('\n')
    const [, other] = new RegExp(String.raw`[{,]\s*${field}\s*(?::\s*(?:new\s+)?([A-Za-z_$][\w$]*)|(?=[,}]))`).exec(said) ?? []
    return other ?? (new RegExp(String.raw`[{,]\s*${field}\s*[,}]`).test(said) ? field : undefined)
  }
  basesOf(one, place) {
    return (place < 0 ? one.through?.bases : one.things[place].bases) ?? []
  }
  // classOf is where a type is written that a file names: { one, at }.
  classOf(one, name, far = 0) {
    const here = this.typeOf(one, name)
    if (here !== null) return { one, at: here }
    const found = this.onward(one, name, { name }, far)
    if (!found || found.wants) return found
    const there = this.all.get(found.path)
    // A file that is no code of ours, or could not be read, says nothing of its types.
    return there ? { one: there, at: found.id ? there.places.get(found.id) : -1 } : null
  }

  // member leads to what a class has, also when it has it from another, or in another file as in Go; of a value, by the
  // name it is asked by, to what its class has: export const orders = new OrderStore(). One without it stands for it.
  member(one, holder, name, far, asked = '') {
    const at = one.things.findIndex((thing) => thing.over === holder && (thing.name === name || thing.name === `#${name}` || thing.names?.includes(name)))
    if (at >= 0) return { path: one.path, id: one.things[at].id, sure: true }
    if (far < FAR) {
      const held = asked && holder >= 0 && /^values?$/.test(one.things[holder].kind) ? typeIn(one, one.language, asked) : null
      const kept = held && this.classOf(one, held, far + 1)
      if (kept?.wants) return kept
      if (kept && !(kept.one === one && kept.at === holder)) {
        const own = this.member(kept.one, kept.at, name, far + 2)
        if (own.wants || own.sure) return own
      }
      const type = holder < 0 ? one.through?.name.split('.').pop() : one.things[holder].name
      const apart = this.state.mates?.get(dirOf(one.path))?.get(type)?.get(name)
      if (apart && apart !== one.path) return this.leads({ path: apart, name, of: type }, far + 1)
      for (const base of this.basesOf(one, holder)) {
        const found = this.classOf(one, base, far + 1)
        if (found?.wants) return found
        if (!found || (found.one === one && found.at === holder)) continue
        const own = this.member(found.one, found.at, name, far + 2)
        if (own.wants || own.sure) return own
      }
    }
    return { path: one.path, id: holder < 0 ? '' : one.things[holder].id, sure: false }
  }

  // onward follows a name that a file only passes on, or names itself: to the file it is from. Where only the class was
  // found, and not what is asked of it, that is what stays when no other way leads further.
  onward(one, name, use, far) {
    if (far > FAR) return null
    // Go says the package before it, store.Order: the line that imports that says which files are meant.
    const [space, inner] = one.language === 'go' && name.includes('.') ? name.split('.') : []
    if (inner) {
      const rows = one.raw.split('\n')
      const to = this.linksFrom(one.path).find(({ at }) => at.some(([line, , names]) => names?.includes(inner) && packageIn(rows[line - 1] ?? '') === space))?.to
      return to ? this.leads({ ...use, path: to, ...(use.of === name ? { of: inner } : { name: inner }) }, far + 1) : null
    }
    const { facts } = this.state
    const defines = (path) => facts.get(path)?.names.some(([, own]) => own === name)
    const ways = this.linksFrom(one.path)
    const brought = broughtAs(one, name)
    const from = brought && ways.find(({ at }) => at.some(([line]) => line === brought.line))?.to
    if (from && brought.name === '*') {
      // The name is that of a whole file: import * as orders from './orders.js'.
      if (this.all.get(from) === undefined) return this.state.files.has(from) ? { wants: from } : null
      if (use.of !== name) return { path: from, id: '', sure: true }
      const [of = '', ...rest] = (use.field ?? '').split('.')
      return this.leads({ ...use, path: from, of, field: rest.join('.') || undefined }, far + 1)
    }
    if (from && brought.name !== name) {
      const found = this.leads({ ...use, path: from, ...(use.of === name ? { of: brought.name } : { name: brought.name }) }, far + 1)
      if (found.wants || found.sure) return found
    }
    const said = ways.filter(({ at }) => at.some(([, , names]) => names?.includes(name)))
    const own = ways.filter(({ to, at }) => stemOf(to) === name && at.some(([, , names]) => names?.includes(SELF)))
    const open = ways.filter(({ to, at }) => at.some(([, , names]) => !names || names.includes('*')) && (defines(to) || (isDoor(to) && isDoor(one.path))))
    let close = null
    for (const { to } of said.length ? said : own.length ? own : open) {
      const found = this.leads({ ...use, path: to }, far + 1)
      if (found.wants || found.sure) return found
      // A file that says it gives this name, in a way that is not known here.
      if (said.length && defines(to)) return { ...found, sure: true }
      if (found.id) close ??= found
    }
    return close
  }

  // lead is the same, and reads what it takes.
  async lead(use) {
    return (await this.settled(() => this.leads(use))) ?? { path: use.path, id: '', sure: false }
  }
  // led reads all that some uses take together, so that leads() answers each of them.
  async led(uses) {
    for (let turn = 0; turn < 12; turn++) {
      const wants = new Set(uses.map((use) => this.leads(use).wants).filter(Boolean))
      if (!wants.size) return
      await this.read([...wants])
    }
  }
  // settled asks again until no file is missing that the answer takes; null when there is no end to it.
  async settled(ask) {
    for (let turn = 0; turn < 12; turn++) {
      const found = ask()
      if (!found?.wants) return found
      await this.read([found.wants])
    }
    return null
  }

  // systemsOf are the systems outside that a value stands for, const stripe = new Stripe(key), by the files read so far.
  systemsOf(path, id, far = 0) {
    const one = this.all.get(path)
    const place = one?.places.get(id)
    if (place === undefined || !/^values?$/.test(one.things[place].kind) || far > 3) return []
    const from = (use) => {
      if (use.system) return [use.system]
      if (use.own !== undefined) return this.systemsOf(path, one.things[use.own].id, far + 1)
      const found = use.path ? this.leads(use) : {}
      return found.id ? this.systemsOf(found.path, found.id, far + 1) : []
    }
    return [...new Set((one.uses[place] ?? []).flatMap(from))]
  }

  // ---- who uses it

  // makers are the classes made after a type of a file: [{ path, id }].
  async makers(path, name) {
    return this.once(`made ${path} ${name}`, async () => {
      const own = (await this.one(path)) ?? { things: [] }
      const files = this.linksTo(path).filter(({ from, at }) => !isTest(from) && at.some(([, , names]) => !names || names.includes(name) || names.includes('*'))).map(({ from }) => from)
      const out = []
      for (const one of [own, ...(await this.read(files.slice(0, MAKERS)))]) {
        if (!one) continue
        if (one.through?.bases?.includes(name)) out.push({ path: one.path, id: '' })
        for (const thing of one.things) if (thing.kind === 'class' && thing.bases?.includes(name)) out.push({ path: one.path, id: thing.id })
      }
      return out
    })
  }

  // offspring finds what is made after each class and type of a file, for made.
  async offspring(path) {
    const one = await this.one(path)
    const types = one ? [...(one.through ? [['', one.through]] : []), ...one.things.map((thing) => [thing.id, thing])].filter(([, { kind }]) => kind === 'class' || kind === 'type') : []
    for (const [id, thing] of types.slice(0, MAKERS)) this.made.set(`${path}#${id}`, await this.makers(path, thing.name.split('.').pop()))
  }

  // standing lists the classes of a file, and their methods, that answer for an interface or another class, where they
  // are the only ones made after it: who asks that one asks them. [{ id, path, as, name }], as being its own there.
  async standing(path) {
    const one = await this.one(path)
    const out = []
    const inner = (of, place) => of.things.filter((other) => other.over === place)
    for (const [at, thing] of one ? [[-1, one.through], ...one.things.entries()] : []) {
      if (thing?.kind !== 'class') continue
      for (const base of thing.bases ?? []) {
        const found = await this.settled(() => this.classOf(one, base))
        if (!found || (found.one === one && found.at === at) || (await this.makers(found.one.path, base)).length !== 1) continue
        const as = found.at < 0 ? '' : found.one.things[found.at].id
        out.push({ id: at < 0 ? '' : thing.id, path: found.one.path, as, name: base })
        const theirs = new Map(inner(found.one, found.at).map((other) => [other.name, other.id]))
        // An interface of TypeScript is one thing: who calls a method of it is told by the name of that.
        for (const own of inner(one, at)) out.push({ id: own.id, path: found.one.path, ...(theirs.has(own.name) ? { as: theirs.get(own.name) } : { as, asked: own.name }), name: base })
      }
    }
    return out
  }

  // users finds who uses what is in a file, over the whole project: { by: Map(id -> [{ path, id, line, lines, times,
  // how, through }]), left }, through being the interface that was asked for it, and left how many files that use it were
  // not looked into, as there are too many.
  async users(path) {
    return this.once(`users ${path}`, async () => {
      const { by, left } = await this.asking(path)
      for (const { id, path: other, as, asked, name } of await this.standing(path)) {
        const theirs = (await this.asking(other)).by.get(as) ?? []
        const some = theirs.filter((use) => use.path !== path && (asked === undefined ? !use.asked || as === '' : use.asked === asked)).map((use) => ({ ...use, through: name }))
        if (some.length) by.set(id, [...(by.get(id) ?? []), ...some])
      }
      this.found.set(path, { by, left })
      return { by, left }
    })
  }
  // asking is the same without what is asked of an interface.
  async asking(path) {
    return this.once(`asking ${path}`, async () => {
      const by = new Map()
      const looked = new Map([[path, null]]) // with what is in them: others may be read before these are asked
      const through = new Set([path]) // the file, and those that pass on what is in it
      const keepers = new Set() // those that keep one of its types in a field: services.orders.save(order)
      const own = await this.one(path)
      // Of a method that stands in another file than its type one hears where the type is used.
      const homes = this.homesOf(own)
      homes.forEach((one) => through.add(one))
      const types = new Set((own ? [...(own.through ? [own.through] : []), ...own.things] : []).filter(({ kind }) => kind === 'class' || kind === 'type').map(({ name }) => name.split('.').pop()))
      let left = 0
      for (let turn = 0, next = [...through]; next.length && turn < 4; turn++) {
        const files = [...new Set(next.flatMap((one) => this.linksTo(one).map(({ from }) => from)))].filter((one) => !looked.has(one))
        files.sort((a, b) => isTest(a) - isTest(b))
        left += Math.max(0, files.length - CALLERS)
        const some = files.slice(0, CALLERS)
        next = []
        for (const [i, one] of (await this.read(some)).entries()) {
          looked.set(some[i], one)
          if (one && this.passes(one, through)) {
            through.add(one.path)
            next.push(one.path)
          } else if (one && types.size && !isTest(one.path) && this.keeps(one, types)) keepers.add(one.path)
        }
        if (!next.length && keepers.size && keepers.size <= KEEPERS && turn < 3) {
          next = [...keepers]
          turn = 2
        }
      }
      const some = [...looked].flatMap(([from, one]) => {
        return (one?.uses ?? []).flatMap((uses, i) => uses.filter((use) => through.has(use.path) || (use.field && keepers.has(use.path))).map((use) => [from, one.things[i].id, use]))
      })
      await this.led(some.map(([, , use]) => use))
      for (const [from, id, use] of some) {
        const found = this.leads(use)
        if (found.path !== path) continue
        const { line, lines, times, how } = use
        const said = { path: from, id, line, lines, times, how, ...(!found.sure && use.of && { asked: use.name }) }
        by.get(found.id)?.push(said) ?? by.set(found.id, [said])
      }
      return { by, left }
    })
  }
  // homesOf are the files that hold the types whose methods stand in another one, as Go has them.
  homesOf(one) {
    const names = one?.language === 'go' ? one.things.filter(({ away }) => away).map(({ name }) => name) : []
    return names.length ? this.linksFrom(one.path).filter(({ to, at }) => dirOf(to) === dirOf(one.path) && at.some(([, , own]) => own?.some((name) => names.includes(name)))).map(({ to }) => to) : []
  }
  // keeps says whether a file has a field of one of some types, or is handed one.
  keeps(one, types) {
    one.typed ??= typesIn(one, one.language)
    for (const type of types) if (one.typed.has(type)) return true
    return false
  }
  // passes says whether a file hands on what it takes from one of some others, also gathered in an object of its own.
  passes(one, some) {
    if (isDoor(one.path)) return true
    if (one.things.some(({ kind, over }, i) => over < 0 && /^values?$/.test(kind) && one.uses[i].some(({ how, path }) => how === 'name' && some.has(path)))) return true
    const rows = one.raw.split('\n')
    return this.linksFrom(one.path).some(({ to, at }) => some.has(to) && at.some(([line]) => /^\s*(?:export\b|pub\s+use\b)/.test(rows[line - 1] ?? '')))
  }

  once(name, make) {
    if (!this.kept.has(name)) this.kept.set(name, make())
    return this.kept.get(name)
  }
}
