// types.js: the types of a project's Go code: what each of them has and in which file, what a function gives back, and who
// answers for an interface. Go says that nowhere: a type does once it has all that the interface asks for. The scan puts
// down what each file says of it (lang/go.js); here it is put together, as all the files of a folder are one.
import { elsewhere } from './lang/go.js'
import { isTest } from './languages.js'
import { dirOf } from './resolve.js'

const DEEP = 6 // types that have all of another one, one in the other
// What the interfaces of Go itself ask for.
const KNOWN = {
  error: 'Error01', 'fmt.Stringer': 'String01', 'io.Reader': 'Read12', 'io.Writer': 'Write12', 'io.Closer': 'Close01', 'io.Seeker': 'Seek22',
  'io.ReadCloser': 'Read12 Close01', 'io.WriteCloser': 'Write12 Close01', 'io.ReadWriter': 'Read12 Write12', 'io.ReadWriteCloser': 'Read12 Write12 Close01',
  'sort.Interface': 'Len01 Less21 Swap20', 'heap.Interface': 'Len01 Less21 Swap20 Push10 Pop01', 'http.Handler': 'ServeHTTP20', 'sync.Locker': 'Lock00 Unlock00',
}
// Those that stand in for another, in tests or where there is none, by the file and by the name.
const PLACES = /(?:^|[/_.-])(?:fakes?|mocks?|stubs?|noops?|test|testing|testutils?)(?:[/_.-]|$)/i
const [EDGES, WITHIN] = [/^(?:fake|mock|stub|noop|nop|dummy|spy|discard)|(?:fake|mock|stub|noop|nop|dummy|spy|discard)$/i, /(?:Fake|Mock|Stub|Noop|NoOp|Dummy)(?=[A-Z\d_])|^(?:Test|Null)(?=[A-Z])/]
export const standsIn = (path, name) => PLACES.test(path) || EDGES.test(name) || WITHIN.test(name)

const sameName = (a, b) => !a || !b || a.split('.').pop() === b.split('.').pop()

export class Types {
  // facts: Map(path -> facts); linksFrom(path): the links of the scan that leave a file. A type is
  //   { name, folder, path, asks, has, fields, held, claims }: path is where it is written, null where that is not known,
  //   asks says that it is an interface, has is Map(method -> { path, shape, gives }), fields Map(name -> { path, kind }),
  //   held those it has all of and claims those it is said to answer for, [{ name, path }]. All types are told by the name
  //   that the file at path has for them.
  constructor(facts, linksFrom) {
    Object.assign(this, { facts, linksFrom, folders: new Map(), given: new Map() })
    for (const [path, { types, gives }] of facts) {
      if (!types && !gives) continue
      const folder = dirOf(path)
      if (gives) this.given.set(path, gives)
      if (!types || isTest(path)) continue
      const all = this.folders.get(folder) ?? this.folders.set(folder, new Map()).get(folder)
      for (const said of types.split(';')) {
        const [name, ...words] = said.split(' ')
        const type = all.get(name) ?? all.set(name, { name, folder, path: null, asks: false, has: new Map(), fields: new Map(), held: [], claims: [] }).get(name)
        for (const word of words) {
          if (word === '*' || word === '?') {
            type.path = type.path && elsewhere(path) ? type.path : path
            type.asks ||= word === '?'
          } else if (word[0] === '.') {
            const [field, kind] = word.slice(1).split(':')
            if (!type.fields.has(field)) type.fields.set(field, { path, kind })
          } else if (word[0] === '+') type.held.push({ name: word.slice(1), path })
          else if (word[0] === '=') type.claims.push({ name: word.slice(1), path })
          else {
            const [head, gives = ''] = word.split(':')
            const method = head.slice(0, -2)
            if (!type.has.has(method) || elsewhere(type.has.get(method).path)) type.has.set(method, { path, shape: head.slice(-2), gives })
          }
        }
      }
    }
  }

  // at is a type by its folder and its name.
  at(folder, name) {
    return this.folders.get(folder)?.get(name) ?? null
  }
  // meant is the one a file means by a name, Store or store.Store.
  meant(path, name) {
    const [space, inner] = name.includes('.') ? name.split('.') : ['', name]
    if (!space) return this.at(dirOf(path), inner)
    const here = dirOf(path)
    const folders = [...new Set(this.linksFrom(path).filter(({ to, at }) => dirOf(to) !== here && at.some(([, , names]) => names?.includes(inner))).map(({ to }) => dirOf(to)))]
    const folder = folders.length > 1 ? (folders.find((one) => one.split('/').pop() === space) ?? folders[0]) : folders[0]
    return folder === undefined ? null : this.at(folder, inner)
  }
  // home is the file a type is written in, or that of its first method where that is not known.
  home(type) {
    return type.path ?? type.has.values().next().value?.path ?? null
  }
  // gives is what a function of a file gives back: { path, kind }, as that file says it, or null.
  gives(path, name) {
    const said = this.given.get(path)
    if (said === undefined) return null
    const all = typeof said === 'string' ? new Map(said.split(' ').map((one) => one.split(':'))) : said
    if (all !== said) this.given.set(path, all)
    return all.has(name) ? { path, kind: all.get(name) } : null
  }
  // field is what a type holds under a name, itself or in one it has all of: { path, kind }, or null.
  field(type, name, far = 0) {
    const own = type.fields.get(name)
    if (own || far > DEEP) return own ?? null
    const held = type.held.find((one) => one.name.split('.').pop() === name)
    if (held) return { path: held.path, kind: held.name }
    for (const one of type.held) {
      const other = this.meant(one.path, one.name)
      const found = other && other !== type && this.field(other, name, far + 1)
      if (found) return found
    }
    return null
  }

  // all is what one can ask a type for, with what it has from those it holds: Map(method -> { path, shape, gives, type,
  // over }), type being the one it is written for, and over the interface where nothing but that says that there is such a
  // method.
  all(type, far = 0) {
    if (type.all) return type.all
    const out = new Map([...type.has].map(([name, one]) => [name, { ...one, type, ...(type.asks && { over: type }) }]))
    if (far > DEEP) return out
    for (const { name, path } of type.held) {
      const known = KNOWN[name]
      const other = known ? null : this.meant(path, name)
      const theirs = known ? known.split(' ').map((one) => [one.slice(0, -2), { path: '', shape: one.slice(-2), gives: '', type: null, over: null }]) : other && other !== type ? this.all(other, far + 1) : []
      for (const [method, one] of theirs) if (!out.has(method)) out.set(method, one)
      // What a type outside of the project has is not known.
      if (!known && !other) type.open = true
    }
    // Asked from deep down it may have left out something.
    if (!far) type.all = out
    return out
  }

  // ---- who answers for an interface

  // by has the types that have a method, by its name and shape.
  get by() {
    if (this.index) return this.index
    this.index = { types: new Map(), asks: new Map() }
    for (const all of this.folders.values()) {
      for (const type of all.values()) {
        const to = type.asks ? this.index.asks : this.index.types
        for (const [name, { shape }] of this.all(type)) to.get(name + shape)?.push(type) ?? to.set(name + shape, [type])
      }
    }
    return this.index
  }
  // answering are the types that answer for an interface, of all that could those that are meant: where it takes one,
  // neither what stands in for it in a test nor what only hands on to another.
  answering(ask) {
    return ask?.asks ? (ask.answering ??= this.meantBy(ask, this.could(ask))) : []
  }
  // could are all that have what it asks for.
  could(ask) {
    const wants = [...this.all(ask)]
    // Of one that asks for more than is known here a single method says too little.
    if (!wants.length || (ask.open && wants.length < 2)) return []
    const lists = wants.map(([name, { shape }]) => this.by.types.get(name + shape) ?? [])
    const [least, ...others] = lists.sort((a, b) => a.length - b.length)
    const near = wants.some(([name]) => /^[a-z_]/.test(name))
    const rest = others.map((one) => new Set(one))
    return least.filter((type) => (!near || type.folder === ask.folder) && rest.every((one) => one.has(type)))
  }
  meantBy(ask, all) {
    const wants = [...this.all(ask).keys()]
    const kinds = [
      // What it asks for and what they give are one type, or they do not answer.
      () => (type) => wants.every((name) => sameName(this.all(ask).get(name).gives, this.all(type).get(name).gives)),
      () => (type) => !standsIn(this.home(type) ?? '', type.name),
      // One that is made of another to do a little more is handed over in its place.
      (some) => {
        const inner = new Set(some.flatMap(({ held }) => held.map(({ name, path }) => this.meant(path, name))))
        return (type) => !inner.has(type)
      },
      () => (type) => type.claims.some(({ name, path }) => this.meant(path, name) === ask),
      () => (type) => wants.every((name) => !this.all(type).get(name).over),
      () => (type) => wants.every((name) => !elsewhere(this.all(type).get(name).path)),
    ]
    let some = all
    for (const kind of kinds) {
      if (some.length < 2) break
      const left = some.filter(kind(some))
      if (left.length) some = left
    }
    return some
  }
  // keepers are the files that have a type in a field, or whose functions give it back: who uses those may ask it too.
  keepers(type) {
    if (!this.kept) {
      this.kept = new Map() // the last name of a kind -> [[path, kind]]
      const put = (path, kind) => {
        const name = kind.replace(/^[[(@]+/, '')
        const last = name.split('.').pop()
        if (last) this.kept.get(last)?.push([path, name]) ?? this.kept.set(last, [[path, name]])
      }
      for (const all of this.folders.values()) {
        for (const { fields, has } of all.values()) {
          for (const { path, kind } of fields.values()) put(path, kind)
          for (const { path, gives } of has.values()) put(path, gives)
        }
      }
      for (const [path, said] of this.given) for (const [, kind] of typeof said === 'string' ? said.split(' ').map((one) => one.split(':')) : said) put(path, kind)
    }
    return new Set((this.kept.get(type.name) ?? []).filter(([path, kind]) => this.meant(path, kind) === type).map(([path]) => path))
  }
  // alone are the interfaces that a type answers for and nothing else does: who asks one of them asks it.
  alone(type) {
    if (type.asks) return []
    const some = new Set([...this.all(type)].flatMap(([name, { shape }]) => this.by.asks.get(name + shape) ?? []))
    return [...some].filter((ask) => {
      const all = this.answering(ask)
      return all.length === 1 && all[0] === type
    })
  }
}
