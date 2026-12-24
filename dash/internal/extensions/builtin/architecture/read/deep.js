// deep.js: the insides of a state's files, each read when somebody looks into it, and where what a function uses is
// written in the other files. The scan says which file uses which; from here on one gets from a function to the next,
// also through a file that only passes names on, a field of another class, and a type to the class made after it.
import { breath, pace } from './breath.js'
import { broughtAs, lastOf, packageIn, shown, spread, typeIn, typesIn, usesOf, wiredOf } from './calls.js'
import { insideOf } from './inside.js'
import { factsOf, isComponent, isTest, isView, languageOf } from './languages.js'
import { baseOf, dirOf } from './resolve.js'
import { standsIn, Types } from './types.js'

const HELD = 900 // files held at once; the one asked for the longest ago is the first to go
const FAR = 6 // steps a name is followed, from file to file
const CALLERS = 80 // files read to say who uses what is in one
const SAYING = 240 // and of those that say the name one asks for, where more use the file
const THROUGH = 16_000_000 // bytes looked through for that name
const MAKERS = 40 // files read to find what is made after a type
const KEEPERS = 12 // files that keep one in a field, through which others may use it: of more it is a tool of all
const ANSWERS = 12 // classes made after a type, one of which may be meant alone: of more it never is
const CHAIN = 4 // interfaces made one after the other, up to the class that answers
const NEXT = 150 // files that may be asked for after some others
const SELF = 'default'
const BOXES = new Set(['class', 'type'])

// What is asked of a path again and again is worked out once.
const kept = (make) => {
  const all = new Map()
  return (path) => {
    if (!all.has(path)) {
      if (all.size > 50_000) all.clear()
      all.set(path, make(path))
    }
    return all.get(path)
  }
}
const stemOf = kept((path) => baseOf(path).replace(/\.[^.]+$/, ''))
const keyOf = ({ path, id }) => `${path}#${id}`
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Files that are there to pass on what others hold.
const isDoor = kept((path) => /(?:^|\/)(?:index\.[cm]?[jt]sx?|__init__\.py|mod\.rs|lib\.rs)$/.test(path))
// moduleOf is how a file is called where it is taken as a whole: models for db/models/__init__.py.
const moduleOf = kept((path) => (isDoor(path) ? baseOf(dirOf(path)) : stemOf(path)))
const covers = (one, line) => (one.only ? one.only.includes(line) : (line >= one.top && line <= one.end) || one.more.some(([from, to]) => line >= from && line <= to))
const long = (one) => (one.only ? Infinity : one.end - one.top)

export class Deep {
  // state: as scan.js makes it. texts(state, paths, next) answers Map(path -> text), next being files that may be asked
  // for after them; near(state, folders) has read what the files of some folders use of each other without an import.
  constructor(state, { texts, near = async () => {} }) {
    Object.assign(this, { state, texts, near })
    this.all = new Map()
    this.asked = new Map()
    this.kept = new Map()
    this.known = new Map() // where uses lead, as leads() answered it
    this.found = new Map() // what users() found, by the file
    this.made = new Map() // what makers() found, by 'path#id'
  }

  // ---- reading

  // read answers what is in some files, null for one that cannot be read:
  //   { path, language, raw, text, things, through, uses, keeps, places }
  // things, through and text as insideOf has them, raw the text as it is written, uses as usesOf has them, for each of
  // the things, and places: Map(id -> where in the list).
  async read(paths) {
    const missing = []
    for (const path of new Set(paths)) {
      const one = this.all.get(path)
      if (one === undefined) this.state.files.has(path) && !this.asked.has(path) && missing.push(path)
      // Those that are here are now among the last asked for: they stay while the others are read.
      else if (this.all.delete(path)) this.all.set(path, one)
    }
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
  // isTest tells it of a file by its name, or by who uses it (helpers.js).
  isTest(path) {
    return this.state.files.get(path)?.test ?? isTest(path)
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
    const texts = await this.texts(this.state, paths, this.next(paths))
    const rest = pace()
    for (const path of paths) {
      this.all.set(path, texts.has(path) ? this.taken(path, texts.get(path)) : null)
      await rest()
    }
    if (!this.held) this.letGo(paths)
  }
  // next are the files that some use, and those that they use in turn: who follows the code of the first asks for one of
  // them next.
  next(paths) {
    const out = new Set()
    let line = paths
    for (let far = 0; far < 2; far++) {
      const some = []
      for (const path of line) {
        for (const { to } of this.linksFrom(path)) {
          if (out.size >= NEXT) return [...out]
          if (out.has(to) || this.all.has(to) || this.isTest(to)) continue
          out.add(to)
          some.push(to)
        }
      }
      line = some
    }
    return [...out]
  }
  // letGo has files go that were asked for the longest ago, but for some.
  letGo(but = []) {
    const own = new Set(but)
    for (const path of this.all.keys()) {
      if (this.all.size <= HELD) break
      if (!own.has(path)) this.all.delete(path)
    }
  }
  // hold does some work, for which nothing that was read is let go until it is done.
  async hold(work) {
    this.held = (this.held ?? 0) + 1
    try {
      return await work()
    } finally {
      this.held--
      if (!this.held) this.letGo()
    }
  }
  taken(path, raw) {
    const { state } = this
    const inside = insideOf(path, raw)
    const said = wiredOf(state.wires, path)
    const links = this.linksFrom(path)
    const every = said.calls || said.tables || links.some(({ to }) => isView(to)) ? factsOf(path, raw, { every: true }) : null
    const wired = said.calls || said.tables ? spread(said, state.facts.get(path)?.offers ?? [], every.offers) : said
    const uses = usesOf({ path, inside, links: every ? shown(links, every.uses) : links, facts: state.facts, wired, types: this.types })
    // The one class of a file is no thing of it: what it stands for is kept beside them.
    const keeps = inside.through ? (wired.tables ?? []).filter(({ line }) => !inside.things.some(({ top, end }) => line >= top && line <= end)) : []
    return { path, language: languageOf(path), raw, ...inside, uses, keeps, places: new Map(inside.things.map((one, i) => [one.id, i])) }
  }

  // worked has all that some files use worked out, with breaks for the page: what reads it after that is told at once. In
  // a file of 6,000 lines it takes 100 ms.
  async worked(ones) {
    const rest = pace()
    for (const one of ones) {
      for (const i of one?.uses.keys() ?? []) {
        one.uses.at(i)
        await rest()
      }
    }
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

  // types are those of the project's Go code, with who answers for which interface.
  get types() {
    return (this.gone ??= new Types(this.state.facts, (path) => this.linksFrom(path)))
  }

  // ---- where a name is written

  // typeOf is the place of a class or a type in a file: -1 for the one the file is all about, null when it is not there.
  typeOf(one, name) {
    if (one.through && (lastOf(one.through.name) === name || (name === SELF && one.through.given))) return -1
    const at = one.things.findIndex((thing) => thing.over < 0 && (thing.name === name || (name === SELF && thing.given) || thing.names?.includes(name) || (BOXES.has(thing.kind) && lastOf(thing.name) === name)))
    if (at >= 0) return at
    // What a component gives is the whole of it, by whatever name it goes elsewhere.
    if (isComponent(one.language) && (name === SELF || /^[A-Z]/.test(name))) return -1
    // A helper of Rails goes by its own name, whatever module it stands in.
    const helper = one.language === 'rb' && /^[a-z_]/.test(name)
    const inner = one.things.findIndex((thing) => thing.name === name && (helper || thing.kind === 'class' || thing.kind === 'type'))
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
  // Where it asks something that a class holds, and it is not known what that is, lost is its name: the class itself is
  // not asked for it.
  leads(use, far = 0) {
    if (far) return this.follow(use, far)
    // Many use the same: the answer stays as long as the file is there that it names.
    const key = `${use.path}\n${use.of ?? ''}\n${use.name ?? ''}\n${use.field ?? ''}\n${use.answered ?? ''}${use.any ? `\n${use.any.map(({ path }) => path).join()}` : ''}`
    const known = this.known.get(key)
    if (known && (this.all.has(known.path) || !this.state.files.has(known.path))) return known
    const found = use.any ? this.among(use) : this.follow(use, far)
    if (!found.wants) this.known.set(key, found)
    return found
  }
  // among is where a class of Ruby has something from: of any of the modules it includes, or of what it is made after.
  among({ any, ...use }) {
    for (const one of any) {
      const found = this.follow({ ...use, ...one }, 1)
      if (found.wants || found.sure) return found
    }
    return this.follow(use, 1)
  }
  follow({ path, name = '', of = '', field, answered }, far) {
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
      if (!found) return { ...at(holder, false), lost: own }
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
      if (one.language === 'go') {
        // Its methods may stand in any file of the folder, and those of what it holds in other ones.
        const type = this.types.at(dirOf(one.path), holder < 0 ? one.through?.name.split('.').pop() : one.things[holder].name)
        const found = type && this.types.all(type).get(name)
        if (found?.type && !found.over && (found.path !== one.path || found.type !== type)) return this.leads({ path: found.path, name, of: found.type.name }, far + 1)
      }
      const bases = this.basesOf(one, holder)
      for (const base of one.language === 'rb' ? [...bases].reverse() : bases) {
        let found = this.classOf(one, base, far + 1)
        // Admin::Order may be made after Order, another one of the same name.
        if (one.language === 'rb' && found?.one === one && found.at === holder) {
          const other = this.onward(one, base, { name: base }, far + 1)
          const there = other && !other.wants && this.all.get(other.path)
          found = there ? { one: there, at: other.id ? there.places.get(other.id) : -1 } : other
        }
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
    const defines = (path) => facts.get(path)?.names.some(([, own]) => own === name || (one.language === 'rb' && lastOf(own) === name))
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
    const said = ways.filter(({ at }) => at.some(([, , names]) => names?.includes(name) || (one.language === 'rb' && names?.some((own) => lastOf(own) === name))))
    const own = ways.filter(({ to, at }) => stemOf(to) === name && at.some(([, , names]) => names?.includes(SELF)))
    // from db import models, where what is asked for is models.Order.
    const open = ways.filter(({ to, at }) => (at.some(([, , names]) => !names || names.includes('*')) && (defines(to) || (isDoor(to) && isDoor(one.path)))) || (at.some(([, , names]) => names?.includes(moduleOf(to))) && (defines(to) || isDoor(to))))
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
    const rest = pace()
    for (let turn = 0, some = uses; turn < 12 && some.length; turn++) {
      const wants = new Set()
      const left = []
      for (const use of some) {
        const { wants: path } = this.leads(use)
        if (path) {
          left.push(use)
          wants.add(path)
        }
        await rest()
      }
      some = left
      if (wants.size) await this.read([...wants])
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

  // makers are the classes and types made after one of a file: [{ path, id }]. In Go they are those that answer for it.
  // It looks no further once there are more than most of them.
  async makers(path, name, most = Infinity) {
    return this.once(`made ${path} ${name} ${most}`, async () => {
      if (languageOf(path) === 'go') {
        const all = this.types.answering(this.types.at(dirOf(path), name)).slice(0, MAKERS)
        const ones = await this.read(all.map((type) => this.types.home(type)))
        return all.flatMap((type, i) => {
          const at = ones[i] && this.typeOf(ones[i], type.name)
          return at === null || at === undefined || !ones[i] ? [] : [{ path: ones[i].path, id: at < 0 ? '' : ones[i].things[at].id }]
        })
      }
      const own = await this.one(path)
      const place = own && this.typeOf(own, name)
      const given = place !== null && !!(place < 0 ? own?.through : own?.things[place])?.given
      const out = []
      // Ruby says such a name with the modules around it, or some of them: Account::Suspensions.
      const ruby = own?.language === 'rb'
      const look = async (one) => {
        for (const [i, thing] of one ? [[-1, one.through], ...one.things.entries()] : []) {
          if (!BOXES.has(thing?.kind) || !thing.bases) continue
          const said = ruby
            ? await this.after(one, thing.bases.filter((base) => lastOf(base) === name), null, path, place)
            : one === own || files.get(one.path)
              ? thing.bases.includes(name)
              : await this.after(one, thing.bases, name, path, place)
          if (said && !(one === own && i === place)) out.push({ path: one.path, id: i < 0 ? '' : thing.id })
        }
      }
      // Some have it from a file that only hands it on, others by a name of their own: import Base from './store'.
      const files = new Map() // to whether it is from the very file, by its name
      const looked = []
      await look(own)
      for (let doors = [path], far = 0; doors.length && far < CHAIN && looked.length < MAKERS && out.length <= most; far++) {
        for (const door of doors) {
          for (const { from, at } of this.linksTo(door)) {
            const names = at.flatMap(([, , some]) => (ruby ? some?.map(lastOf) : some) ?? ['*'])
            const plain = names.includes(name) || names.includes('*')
            if (from !== path && !files.has(from) && !this.isTest(from) && (plain || (given && names.includes(SELF)) || names.includes(moduleOf(door)))) files.set(from, plain && door === path)
          }
        }
        const some = new Set(doors)
        const rest = [...files.keys()].slice(looked.length, MAKERS)
        for (let i = 0; i < rest.length && out.length <= most; i += most) {
          for (const one of await this.read(rest.slice(i, i + most))) {
            looked.push(one)
            await look(one)
          }
        }
        doors = looked.filter((one) => one && this.hands(one, some)).map((one) => one.path)
      }
      return out
    })
  }
  // after says whether one of some names in a file is that of a class of another one, whose name is called: null where
  // only names that may be it are asked about.
  async after(one, names, called, path, place) {
    for (const name of names) {
      if (called !== null && name !== called && !broughtAs(one, name)) continue
      const found = await this.settled(() => this.classOf(one, name))
      if (found?.one.path === path && found.at === place) return true
    }
    return false
  }

  // answerer is what answers when a type of a file is asked for something by a name: { path, id }, or null where nothing
  // does, or more than one that is meant. What only asks for it in its turn is left to those made after that.
  async answerer(path, type, name) {
    return this.once(`answers ${path} ${type} ${name}`, async () => {
      // Go says who is meant without a look into the files.
      if (languageOf(path) === 'go' && this.types.answering(this.types.at(dirOf(path), type)).length !== 1) return null
      if (!(await this.asksFor(path, type, name))) return null
      const all = new Map()
      const been = new Set()
      for (let some = [{ path, name: type }], far = 0; some.length && far < CHAIN; far++) {
        const next = []
        const makers = (await Promise.all(some.map((one) => this.makers(one.path, one.name, ANSWERS)))).flat().filter((one) => !been.has(keyOf(one)) && been.add(keyOf(one)))
        if (makers.length > ANSWERS) return null
        const ones = await this.read(makers.map((one) => one.path))
        for (const [i, one] of ones.entries()) {
          if (!one) continue
          const place = makers[i].id ? one.places.get(makers[i].id) : -1
          const own = lastOf((place < 0 ? one.through : one.things[place])?.name)
          const found = await this.settled(() => this.member(one, place, name, 0))
          const there = found?.sure && found.id ? this.all.get(found.path) : null
          if (!there || there.things[there.places.get(found.id)].asks) next.push({ path: one.path, name: own })
          else if (!all.has(keyOf(found))) all.set(keyOf(found), { path: found.path, id: found.id, by: own })
        }
        some = next
      }
      const meant = all.size > 1 ? [...all.values()].filter((one) => !standsIn(one.path, one.by)) : [...all.values()]
      return meant.length === 1 ? { path: meant[0].path, id: meant[0].id } : null
    })
  }

  // asksFor says whether a type asks for something by a name, itself or one it is made after: true too where not all of
  // those are written in the project. In Rust those of others are there for the language more than for who reads it.
  async asksFor(path, type, name, far = 0) {
    if (languageOf(path) === 'go') return this.types.all(this.types.at(dirOf(path), type)).has(name)
    const one = await this.one(path)
    const place = one && this.typeOf(one, type)
    if (!one || place === null) return true
    const own = place < 0 ? one.through : one.things[place]
    if (one.things.some((thing) => thing.over === place && (thing.name === name || thing.names?.includes(name)))) return true
    // One of TypeScript is a thing without things: what it asks for stands in its text.
    const said = own.kind === 'type' && (one.rows ??= one.raw.split('\n')).slice(own.line - 1, own.end).join('\n')
    if (said && new RegExp(String.raw`(?<![\w$])${name}(?![\w$])`).test(said)) return true
    for (const base of far < CHAIN ? (own.bases ?? []) : []) {
      const found = await this.settled(() => this.classOf(one, base))
      if (!found && one.language === 'rs') continue
      if (!found || (await this.asksFor(found.one.path, lastOf((found.at < 0 ? found.one.through : found.one.things[found.at]).name), name, far + 1))) return true
    }
    return false
  }

  // offspring finds what is made after each class and type of a file, for made.
  async offspring(path) {
    const one = await this.one(path)
    const types = one ? [...(one.through ? [['', one.through]] : []), ...one.things.map((thing) => [thing.id, thing])].filter(([, { kind }]) => kind === 'class' || kind === 'type') : []
    for (const [id, thing] of types.slice(0, MAKERS)) this.made.set(`${path}#${id}`, await this.makers(path, lastOf(thing.name)))
  }

  // standing lists the classes and types of a file, and their methods, that answer for an interface or another class
  // where nothing else does: who asks that one asks them. [{ id, path, as, asked, name, of, by }], as being its own
  // there, asked the name of what it is asked for where that is no thing of its own, of the class it is told of, and by
  // the class there where only what is in it means this one.
  async standing(path) {
    const one = await this.one(path)
    const out = []
    const inner = (of, place) => of.things.filter((other) => other.over === place)
    for (const [at, thing] of one ? [[-1, one.through], ...one.things.entries()] : []) {
      if (!BOXES.has(thing?.kind)) continue
      const id = at < 0 ? '' : thing.id
      const been = new Set([keyOf({ path, id })])
      for (let some = await this.above(one, at), far = 0; some.length && far < CHAIN; far++) {
        const next = []
        for (const { one: other, at: place, name, only = true } of some) {
          const as = place < 0 ? '' : other.things[place].id
          if (been.has(keyOf({ path: other.path, id: as }))) continue
          been.add(keyOf({ path: other.path, id: as }))
          const { length } = await this.makers(other.path, name, ANSWERS)
          if (length > ANSWERS) continue
          const asked = inner(other, place)
          // A class that does all of its work itself is one of its own: who makes it or calls it does not mean what comes
          // after it. Only it itself may be that when it calls its own.
          const open = (place < 0 ? other.through : other.things[place])?.kind === 'type' || asked.some(({ asks }) => asks)
          const lone = only && length === 1
          if (open && lone) out.push({ id, path: other.path, as, name, of: id })
          const theirs = new Map(asked.map((own) => [own.name, own.id]))
          for (const own of inner(one, at)) {
            const answer = await this.answerer(other.path, name, own.name)
            // An interface of TypeScript or Go is one thing: who calls a method of it is told by the name of that.
            const asks = theirs.has(own.name) ? { as: theirs.get(own.name), ...(!open && { by: as }) } : { as, asked: own.name }
            if (answer?.path === path && answer.id === own.id) out.push({ id: own.id, path: other.path, ...asks, name, of: id })
          }
          next.push(...(await this.above(other, place)).map((over) => ({ ...over, only: lone })))
        }
        some = next
      }
    }
    return out
  }
  // above are the classes and types that one is made after, [{ one, at, name }]: in Go the interfaces it alone answers for.
  async above(one, at) {
    if (one.language === 'go') {
      const type = this.types.at(dirOf(one.path), (at < 0 ? one.through : one.things[at])?.name.split('.').pop())
      const asks = type ? this.types.alone(type).slice(0, MAKERS) : []
      const ones = await this.read(asks.map((ask) => this.types.home(ask)))
      return asks.flatMap((ask, i) => {
        const place = ones[i] && this.typeOf(ones[i], ask.name)
        return place === null || place === undefined ? [] : [{ one: ones[i], at: place, name: ask.name }]
      })
    }
    const out = []
    for (const name of this.basesOf(one, at)) {
      const found = await this.settled(() => this.classOf(one, name))
      if (found) out.push({ ...found, name })
    }
    return out
  }

  // users finds who uses what is in a file, over the whole project: { by: Map(id -> [{ path, id, line, lines, times,
  // how, through }]), left, whole }, through being the interface that was asked for it, and left how many files that use it
  // were not looked into, as there are too many. With names (calledAs) only what is called so is asked for: where very
  // many use the file, those that say one of them are read then. whole tells that none was left out, for any name.
  async users(path, names = null) {
    const known = this.found.get(path)
    if (known && (!names || known.whole)) return known
    const got = await this.once(`users ${path}${names ? ` ${names.join(' ')}` : ''}`, async () => {
      const own = await this.asking(path, names)
      const by = new Map(own.by)
      let { left, whole } = own
      const isIn = (use, file, box) => use.path === file && (box === '' || use.id === box || use.id.startsWith(`${box}.`))
      for (const { id, path: other, as, asked, name, of, by: box } of await this.standing(path)) {
        // Who makes the class itself says the name of the one over it.
        const asking = await this.asking(other, names && (id === of ? [...names, name] : names))
        left += asking.left
        whole &&= asking.whole
        const theirs = [...(asking.by.get(as) ?? []), ...this.within(other, as)]
        // It does not use itself by saying what it is made after.
        const some = theirs
          .filter((use) => !isIn(use, path, of) && (box === undefined || isIn(use, other, box)) && (asked === undefined ? !use.asked || as === '' : use.asked === asked))
          .map((use) => ({ ...use, through: name }))
        if (some.length) by.set(id, [...(by.get(id) ?? []), ...some])
      }
      return { by, left, whole }
    })
    if (!names || got.whole) this.found.set(path, got)
    return got
  }
  // usersOf is the same for one thing of a file, with those that say its name where very many use the file. It is kept
  // beside what was found for the file: of, Map(id -> what was found).
  async usersOf(path, id) {
    const all = await this.users(path)
    const one = this.all.get(path)
    const inside = (own) => own === id || own.startsWith(`${id}.`)
    const names = all.left ? this.calledAs(one, one?.things.map((thing) => thing.id).filter(inside) ?? []) : null
    if (!names) return all
    const got = await this.users(path, names)
    ;(all.of ??= new Map()).set(id, got)
    return got
  }
  // calledAs are the names by which others ask for some things of a file; null where that may be any: for the file as a
  // whole, for what it gives without a name, and for what a component or a page is made of.
  calledAs(one, ids) {
    if (!one || !ids.length || isComponent(one.language) || isView(one.path)) return null
    const names = new Set()
    for (const id of ids) {
      const thing = one.things[one.places.get(id)]
      if (!thing || thing.given) return null
      for (const name of [thing.name, ...(thing.names ?? [])]) {
        // Ruby sets a value by the same name that gives it.
        const said = lastOf(name ?? '')?.replace(/=$/, '')
        if (/^[\w$#]+[!?]?$/.test(said)) names.add(said)
      }
    }
    return names.size ? [...names].sort() : null
  }
  // within are the uses of a thing by the others of its own file.
  within(path, id) {
    const one = this.all.get(path)
    const place = id ? one?.places.get(id) : undefined
    if (place === undefined) return []
    return one.uses.flatMap((uses, i) => {
      const some = i === place ? [] : uses.filter(({ own }) => own === place)
      return some.map(({ line, lines, times, how, hows, name }) => ({ path, id: one.things[i].id, line, lines, times, how, hows, ...(name && { asked: name }) }))
    })
  }
  // likely are those of some files that are read to see whether they use another one: all, or where that is too many first
  // those that say one of the names, then those that may only hand it on, and more as long as there is room. left is how
  // many that may use it are not among them.
  async likely(files, most, says) {
    if (files.length <= most) return { some: files, left: 0 }
    if (!says) return { some: files.slice(0, most), left: files.length - most }
    let room = THROUGH
    const through = files.filter((path) => (room -= this.state.all.get(path)?.size ?? 0) > 0)
    const texts = await this.texts(this.state, through)
    const saying = new Set(through.filter((path) => says.test(texts.get(path) ?? '')))
    const others = files.filter((path) => !saying.has(path)).sort((a, b) => isDoor(b) - isDoor(a))
    return { some: [...[...saying].slice(0, SAYING), ...others.slice(0, Math.max(0, most - saying.size))], left: Math.max(0, saying.size - SAYING) + files.length - through.length }
  }
  // asking is the same as users without what is asked of an interface, and of its own file only what comes back over
  // another.
  async asking(path, names = null) {
    const known = this.kept.get(`asking ${path}`)
    if (known && (!names || (await known).whole)) return known
    const got = await this.once(`asking ${path}${names ? ` ${names.join(' ')}` : ''}`, async () => {
      const says = names && new RegExp(`(?<![\\w$])(?:${names.map(literal).join('|')})(?![\\w$])`)
      const by = new Map()
      const looked = new Map([[path, null]]) // with what is in them: others may be read before these are asked
      const through = new Set([path]) // the file, those that pass on what is in it, and those of the classes made after it
      const keepers = new Set() // those that keep one of its types in a field: services.orders.save(order)
      const own = await this.one(path)
      looked.set(path, own)
      // Of a method that stands in another file than its type one hears where the type is used.
      const kinds = (own ? [...(own.through ? [own.through] : []), ...own.things] : []).filter(({ kind }) => BOXES.has(kind))
      const types = new Set(kinds.map(({ name }) => lastOf(name)))
      const gone = own?.language === 'go' ? [...types].map((name) => this.types.at(dirOf(path), name)).filter(Boolean) : null
      const homes = gone?.map((type) => this.types.home(type)).filter((one) => one && one !== path) ?? []
      homes.forEach((one) => through.add(one))
      // Go says of each field and function what it holds or gives back.
      for (const type of gone ?? []) for (const one of this.types.keepers(type)) if (one !== path && !this.isTest(one)) keepers.add(one)
      if (keepers.size && keepers.size <= KEEPERS) await this.read([...keepers])
      let [left, whole] = [0, true]
      const look = async (next, most) => {
        for (let turn = 0; next.length && turn < 4; turn++) {
          const files = [...new Set(next.flatMap((one) => this.linksTo(one).map(({ from }) => from)))].filter((one) => !looked.has(one))
          files.sort((a, b) => this.isTest(a) - this.isTest(b))
          const { some, left: rest } = await this.likely(files, most, says)
          left += rest
          whole &&= some.length === files.length
          next = []
          for (const [i, one] of (await this.read(some)).entries()) {
            looked.set(some[i], one)
            if (one && this.passes(one, through)) {
              through.add(one.path)
              next.push(one.path)
            } else if (one && !gone && types.size && !this.isTest(one.path) && this.keeps(one, types)) keepers.add(one.path)
          }
          if (!next.length && keepers.size && keepers.size <= KEEPERS && turn < 3) {
            next = [...keepers]
            turn = 2
          }
        }
      }
      await look([...through], CALLERS)
      // What a class has is asked of those that are made after it too; in Go the type says whose it is.
      const heirs = gone ? [] : [...(await this.heirs(own))].filter((one) => !through.has(one) && through.add(one))
      await look(heirs, CALLERS / 2)
      await this.worked(looked.values())
      const some = [...looked].flatMap(([from, one]) => {
        return (one?.uses ?? []).flatMap((uses, i) => uses.filter((use) => through.has(use.path) || use.any?.some(({ path: one }) => through.has(one)) || (use.field && keepers.has(use.path))).map((use) => [from, one.things[i].id, use]))
      })
      await this.led(some.map(([, , use]) => use))
      for (const [from, id, use] of some) {
        const found = this.leads(use)
        if (found.path !== path) continue
        const { line, lines, times } = use
        const [how, hows] = found.lost ? ['name', lines.map(() => 'name')] : [use.how, use.hows]
        const said = { path: from, id, line, lines, times, how, hows, ...(!found.sure && !found.lost && use.of && { asked: use.name }) }
        by.get(found.id)?.push(said) ?? by.set(found.id, [said])
      }
      return { by, left, whole }
    })
    if (got.whole) this.once(`asking ${path}`, () => got)
    return got
  }
  // heirs are the files of the classes that are made after one of a file, also over others: Set of paths. Of a class with a
  // crowd of them only those that were found so far.
  async heirs(own) {
    const out = new Set()
    const has = new Set(own?.things.map(({ over }) => over))
    const kinds = own ? [[-1, own.through], ...own.things.entries()].filter(([at, thing]) => thing?.kind === 'class' && has.has(at)) : []
    for (const [, { name }] of kinds.slice(0, MAKERS)) {
      const been = new Set()
      for (let some = [{ path: own.path, name: lastOf(name) }], far = 0; some.length && far < CHAIN && been.size <= ANSWERS; far++) {
        const all = (await Promise.all(some.map((one) => this.makers(one.path, one.name, ANSWERS)))).flat()
        some = all.filter((one) => !been.has(keyOf(one)) && been.add(keyOf(one))).map(({ path, id }) => ({ path, name: lastOf(id ? id : this.all.get(path)?.through?.name) }))
        for (const one of some) if (one.path !== own.path) out.add(one.path)
      }
    }
    return out
  }
  // keeps says whether a file has a field of one of some types, or is handed one.
  keeps(one, types) {
    one.typed ??= typesIn(one, one.language)
    for (const type of types) if (one.typed.has(type)) return true
    return false
  }
  // passes says whether a file hands on what it takes from one of some others, also gathered in an object of its own.
  passes(one, some) {
    return isDoor(one.path) || one.things.some(({ kind, over }, i) => over < 0 && /^values?$/.test(kind) && one.uses[i].some(({ how, path }) => how === 'name' && some.has(path))) || this.hands(one, some)
  }
  // hands says whether it does so by a line that says it, export { orders } from './orders.js'.
  hands(one, some) {
    const rows = (one.rows ??= one.raw.split('\n'))
    return this.linksFrom(one.path).some(({ to, at }) => some.has(to) && (isDoor(one.path) || at.some(([line]) => /^\s*(?:export\b|pub(?:\([^)]*\))?\s+use\b)/.test(rows[line - 1] ?? ''))))
  }

  once(name, make) {
    if (!this.kept.has(name)) this.kept.set(name, make())
    return this.kept.get(name)
  }
}
