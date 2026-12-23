// calls.js: what each function of a file uses: others beside it, what other files define, addresses it calls, messages
// it sends, tables it reads and writes, systems outside. What a name in it stands for the file's own imports say, as the
// scan has led them to their files (resolve.js), and the types its variables are given.
import { WORDS } from './lang/defines.js'
import { languageOf } from './languages.js'
import { baseOf } from './resolve.js'

// A function calls those of its own class without a word before them.
const BARE = new Set(['java', 'kt', 'scala', 'groovy', 'cs', 'razor', 'swift', 'rb', 'cpp', 'objc', 'dart', 'ex'])
const SCRIPT = new Set(['ts', 'js', 'vue', 'svelte', 'astro'])
const SELF = /^(this|self|cls|super|static|parent|Self|base|\$this|\$self)$/
// What a language says itself, and may stand before a bracket.
const THEIRS = new Set([...WORDS, ...'this self cls super static parent Self base nameof sizeof default defer go select range func fn def class struct enum interface public private protected const let var val import export package use mod impl where begin rescue ensure unless until end then yield require include extend raise print echo isset empty unset list array void int string bool true false null nil None True False'.split(' ')])
const LINES = 20
const RANK = { call: 4, new: 4, http: 3, sent: 3, late: 3, name: 1, mark: 0, type: 0 }

// speechless is the code with what stands in quotes blanked out, each letter in its place; what a text fills in while
// the program runs, `${...}`, is code.
function speechless(text, language) {
  const blank = (said) => said.replace(/[^\n]/g, ' ')
  if (language === 'rs') return text.replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\.|[^'\\\n])'/g, blank)
  if (language === 'sql') return text.replace(/'(?:[^'\n]|'')*'/g, blank)
  if (language === 'hs') return text.replace(/"(?:\\.|[^"\\\n])*"/g, blank)
  return text.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`/g, (said) => (said[0] === '`' && SCRIPT.has(language) ? said.replace(/\$\{([^{}]*)\}|[^\n]/g, (one, code) => (code === undefined ? ' ' : `  ${code} `)) : blank(said)))
}

// bindings are the names the imports of a file bring, by the line of each: Map(line -> [[name there, name here]]), '*'
// for all of a file and 'default' for what it gives without a name.
function bindings(text, language, lineAt) {
  const out = new Map()
  const put = (place, pairs) => {
    const line = lineAt(place)
    out.get(line)?.push(...pairs) ?? out.set(line, pairs)
  }
  const inner = (words, as) =>
    words
      .split(',')
      .map((one) => one.trim().replace(/^type\s+/, '').split(as))
      .filter(([name]) => /^[\w$]+$/.test(name))
      .map(([name, here = name]) => [name, here.trim()])
  if (SCRIPT.has(language)) {
    for (const m of text.matchAll(/(?:^|[;}\s])import\s+(?:type\s+)?([\w$\s{},*]+?)\s*\bfrom\s*['"]/g)) {
      const pairs = []
      const [, words] = m
      const some = /\{([^}]*)\}/.exec(words)
      if (some) pairs.push(...inner(some[1], /\s+as\s+/))
      const rest = words.replace(/\{[^}]*\}/, '')
      const all = /\*\s*as\s+([\w$]+)/.exec(rest)
      if (all) pairs.push(['*', all[1]])
      const own = /^\s*([\w$]+)/.exec(rest)
      if (own) pairs.push(['default', own[1]])
      put(m.index + (m[0].length - m[0].trimStart().length), pairs)
    }
    for (const m of text.matchAll(/\b(?:const|let|var)\s+(?:\{([^}]*)\}|([\w$]+))\s*=\s*(?:await\s+)?(?:[\w$.]+\()?(?=((?:import|require)\s*\())/g)) {
      put(m.index + m[0].length, m[1] ? inner(m[1], /\s*:\s*/) : [['*', m[2]]])
    }
  } else if (language === 'py') {
    for (const m of text.matchAll(/^[ \t]*from[ \t]+\.*[\w.]*[ \t]+import[ \t]+(?:\(([^)]*)\)|((?:[^\n;\\]|\\\n)+))/gm)) put(m.index + m[0].search(/\S/), inner((m[1] ?? m[2]).replace(/\\\n/g, ' '), /\s+as\s+/))
    for (const m of text.matchAll(/^[ \t]*import[ \t]+([^\n]+)/gm)) put(m.index + m[0].search(/\S/), m[1].split(',').map((one) => one.trim().split(/\s+as\s+/)).filter(([name]) => /^[\w.]+$/.test(name)).map(([name, here]) => ['*', here ?? name.split('.').pop()]))
  }
  return out
}

// aliases are the other names a language's imports give to what they bring: use a::b as c.
const aliases = (text) => new Map([...text.matchAll(/^[ \t]*(?:pub\s+)?(?:use|import|using)\b[^;\n]*/gm)].flatMap(([line]) => [...line.matchAll(/(\w+)\s+as\s+(\w+)/g)].map(([, name, here]) => [here, name])))

// typed are the variables, fields and arguments that are said to be of a type the file knows: Map(name -> type). This is
// how one finds out what orders.save(order) calls. A list of them is none: what it is asked for is not theirs.
function typed(text, isType) {
  const out = new Map()
  const put = (name, type) => {
    const last = type.split(/\.|::/).pop()
    if (isType(last) && name !== last && !out.has(name)) out.set(name, last)
  }
  const shell = String.raw`(?:(?:readonly|mut|dyn|impl|any|some|lateinit|\w+::)\s*|&(?:'\w+\s*)?|\*|(?:Option|Arc|Rc|Box|RefCell|Mutex|RwLock|Entity|WeakEntity|Optional|Annotated|Lazy|Provider|Readonly|Promise|Partial|Ref|Signal|std::\w+)\s*[<[]\s*)*`
  // orders: OrderStore, orders?: OrderStore, orders: &mut OrderStore
  for (const [, name, type] of text.matchAll(new RegExp(String.raw`([\w$]+)\s*[?!]?\s*:\s*${shell}((?:\w+(?:\.|::))*[A-Z]\w*)(?![\w[]|\s*\[\s*\])`, 'g'))) put(name, type)
  // OrderStore orders;  OrderStore $orders,  final OrderStore<X> orders)
  for (const [, type, name] of text.matchAll(/\b([A-Z]\w*)(?:<[^<>;()\n]*(?:<[^<>\n]*>)?[^<>;()\n]*>)?[?&*]*\s+[*&]*\$?([a-z_]\w*)\s*(?=[;=,){])/g)) put(name, type)
  // orders *store.OrderStore in Go
  for (const [, name, type] of text.matchAll(/\b([a-z_]\w*)\s+\*?((?:\w+\.)?[A-Z]\w*)\b(?=[\s,){]|$)/gm)) put(name, type)
  // orders = new OrderStore(..), OrderStore(..), OrderStore{..}, OrderStore::new(..), store.NewOrderStore(..)
  for (const [, name, type] of text.matchAll(/([\w$]+)\s*(?::=|=)\s*(?:await\s+|&\s*)?(?:new\s+)?(?:[\w$]+(?:\.|::))*?(?:New)?([A-Z][\w$]*)\s*(?:<[^>()\n]*>)?(?:\(|\{|::\w+|\.(?:new|create|getInstance|builder|build|instance|shared)\b)/g)) put(name, type)
  return out
}

// wordsOf are the names in the code, one after the other: { name, index, of, from, sign, how, tag, leads }. of and sign
// are the name before it and what joins the two, orders and . in orders.save, from the one before that, this in
// this.orders.save; how says if it is called, made or only named; tag is a tag of a page, and leads is said of a name when
// what comes after it, .save(, is called.
function* wordsOf(text, language) {
  const marks = language === 'rb' || language === 'ex' // save! and paid? are names there
  let last = null
  for (const match of text.matchAll(/[A-Za-z_$][\w$]*[?!]?/g)) {
    let [name] = match
    const { index } = match
    if (/[?!]$/.test(name) && (!marks || text[index + name.length] === '=')) name = name.slice(0, -1)
    const end = index + name.length
    const before = last
    const had = text.slice(Math.max(0, index - 40), index)
    const sign = /(?:(?<!\.)\.|::|->|\\)(?=\s*$)/.exec(had)?.[0]
    // orders.save, orders?.save and all(orders)[0].save: of is empty where no one name stands before it.
    const joins = sign && before && index - before.end < 80 && /^\s*(?:\([^()]{0,60}\)|\[[^[\]]{0,40}\])?[?!]*\s*(?:\.|::|->|\\)\s*$/.test(text.slice(before.end, index))
    const [of, from] = joins ? [before.name, before.of] : ['', '']
    // A variable of PHP is never a function of the same name.
    const variable = language === 'php' && name[0] === '$' && name !== '$this'
    last = { name: variable ? name.slice(1) : name, end, of }
    if (variable) continue
    // The end of a tag says again what its beginning said.
    if (/<\/$/.test(had)) continue
    // Service.new.call(order) in Ruby makes one, and what comes next is still asked of it.
    if (language === 'rb' && name === 'new' && of) {
      last = { name: of, end, of: '' }
      yield { name: of, index, of: '', from: '', sign: undefined, how: 'new', tag: false, leads: false }
      continue
    }
    const rest = text.slice(end, end + 200)
    const next = /^\s*(?:(?:::)?<[^<>()\n;]{0,80}(?:<[^<>()\n;]{0,60}>[^<>()\n;]{0,40})*>)?\s*(\(|\{)?/.exec(rest)[1]
    if (THEIRS.has(name) && !(sign && next === '(')) continue
    const made = /\bnew\s+$/.test(had)
    const tag = SCRIPT.has(language) && /(?:^|[^\w$)\]])<$/.test(had) && /^[A-Z]/.test(name)
    const called = next === '(' || tag || (language === 'go' && next === '{' && /^[A-Z]/.test(name)) || (language === 'rs' && next === '{' && /^[A-Z]/.test(name) && !/(?:impl|for|struct|enum|trait|mod|union)\s+$|->\s*$/.test(had))
    // orders: list names what is given, not what is used.
    if (!sign && !called && !made && /^\s*:(?!:)/.test(rest) && /[{,(]\s*$/.test(had)) continue
    yield { name, index, of, from, sign, how: made ? 'new' : called ? 'call' : 'name', tag, leads: /^[?!]*\s*(?:\.|::|->)\s*[\w$]+\s*(?:<[^<>()\n]*>)?\s*[({]/.test(rest) }
  }
}

// localsOf are the names a function gives to its own: what it is handed, and what it keeps in between.
function localsOf(one, said) {
  const own = new Set()
  for (const [, name] of (one.sign ?? '').matchAll(/(?:^|[(,])\s*(?:\*{1,2}|&|\.{3})?(?:[\w<>[\].?*&$]+\s+[*&$]?)?([\w$]+)\s*(?=[:,)=?]|$)/g)) own.add(name.replace(/^\$/, ''))
  for (const m of said.matchAll(/\b(?:const|let|var|val|auto|my|local|for)\s+(?:mut\s+)?\(?([\w$]+)|\{([\w$\s,:]+)\}\s*=(?![=>])|^\s*([a-z_]\w*)(?:\s*,\s*(\w+))*\s*:?=(?![=>])|\(([\w$\s,]*)\)\s*=>|([\w$]+)\s*=>|\bfor\s+(\w+)(?:\s*,\s*(\w+))?\s+in\b|\|([\w\s,&]+)\|/gm)) {
    for (const words of m.slice(1)) for (const name of words?.match(/[\w$]+/g) ?? []) own.add(name)
  }
  return own
}

// typeIn says what a field, a variable or an argument of a file is: the name of a type.
export function typeIn(inside, language, name) {
  const text = speechless(inside.text, language)
  const type = keptOf(inside, language).get(name)
  // A property of C# has a large first letter: public IOrderQueries Queries { get; }.
  return type ?? (language === 'cs' ? new RegExp(String.raw`\b([A-Z]\w*)(?:<[^<>;()\n]*>)?\??\s+${name}\s*(?:\{|=|;)`).exec(text)?.[1] : undefined)
}

// typesIn are the types of all that a file keeps in a field or is handed: Set of their names.
export function typesIn(inside, language) {
  const text = language === 'cs' ? speechless(inside.text, language) : ''
  const own = language === 'cs' ? [...text.matchAll(/\b([A-Z]\w*)(?:<[^<>;()\n]*>)?\??\s+[A-Z]\w*\s*(?:\{|=|;)/g)].map(([, type]) => type) : []
  return new Set([...keptOf(inside, language).values(), ...own])
}
// keptOf are the types of the names in a file, once for each file.
const keptOf = (inside, language) => (inside.kept ??= typed(speechless(inside.text, language), (one) => /^[A-Z]/.test(one)))

// usesOf answers for each thing of a file what it uses: a list for each, in the order of its lines, of
//   { own }            the place in the list of another thing of the file
//   { path, name, of } what another file defines, of being the class it belongs to when that is known; with a field, it
//                      belongs to what that field of the class holds, which the other file says (typeIn)
//   { system } { table, verb }
// with { line, lines, times, how }: the first line and up to twenty of them, and call, new, name (it is only named), mark
// (it stands before it, @Get()), type, late, http, sent; answered and text say where an address or a message is answered
// and what it is.
//   links: those of the scan that leave the file, [{to, at: [[line, kind, names]]}]; facts: of all files
//   wired: what wires.js knows of the file, as wiredOf has it
export function usesOf({ path, inside, links, facts, wired = {} }) {
  const { things, through } = inside
  const language = languageOf(path)
  const text = speechless(inside.text, language)
  const starts = [0]
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts.push(at + 1)
  const lineAt = (place) => {
    let [low, high] = [0, starts.length - 1]
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (starts[mid] <= place) low = mid
      else high = mid - 1
    }
    return low + 1
  }

  // ---- what the names in it stand for

  const far = new Map() // a name to {path, name}
  const spaces = new Map() // a name that stands for a whole file or a folder, to (name in it) => file
  const added = new Set() // names of methods another file adds to a type
  const late = [] // what is led to by a line itself: import('./x'), a file named in a string
  const brought = bindings(inside.text, language, lineAt)
  const aka = SCRIPT.has(language) || language === 'py' ? new Map() : aliases(text)
  const here = (name) => [...aka].filter(([, one]) => one === name).map(([one]) => one)
  const know = (name, path, there = name) => {
    if (!far.has(name)) far.set(name, { path, name: there })
    for (const one of here(there)) if (!far.has(one)) far.set(one, { path, name: there })
  }
  for (const { to, at } of links) {
    const defined = facts.get(to)?.names.map(([, name]) => name) ?? []
    for (const [line, kind, names] of at) {
      late.push([line, to, kind, names])
      const pairs = brought.get(line)
      if (pairs) {
        const stem = baseOf(to).replace(/\.[^.]+$/, '')
        for (const [there, one] of pairs) {
          if (names && !names.includes(there) && there !== '*' && !names.includes('*') && !(there === 'default' && names.includes('default'))) continue
          if (there === '*' || (language === 'py' && !defined.includes(there) && (stem === there || baseOf(to) === '__init__.py'))) spaces.set(one, () => to)
          else know(one, to, there)
        }
        continue
      }
      // use crate::db takes the module itself.
      const stem = /\/(?:mod|lib|main)\.rs$/.test(to) ? to.split('/').at(-2) : baseOf(to).replace(/\.[^.]+$/, '')
      for (const name of names ?? defined) {
        if (language === 'rs' && name === stem && !defined.includes(name)) spaces.set(name, () => to)
        else know(name, to)
        if (language === 'cs' && names) added.add(name)
      }
    }
  }

  // Go says the package before the name: store.New.
  if (language === 'go') {
    const said = new Map() // the line of an import to the names used of it, and their files
    for (const { to, at } of links) for (const [line, , names] of at) for (const name of names ?? []) (said.get(line) ?? said.set(line, new Map()).get(line)).set(name, to)
    for (const [line, names] of said) {
      const [, own, path] = /^\s*(?:import\s+)?(?:([\w.]+)\s+)?"([^"]+)"/.exec(inside.text.slice(starts[line - 1], starts[line])) ?? []
      if (path) spaces.set(own ?? path.replace(/\/v\d+$/, '').split('/').pop().replace(/^go-|[.-]go$/g, ''), (name) => names.get(name))
    }
  }

  // ---- the things of the file, by their names

  const tops = new Map()
  const mates = new Map() // a holder to its members by their names; -1 is the class the file is all about
  things.forEach((one, i) => {
    const members = mates.get(one.over) ?? mates.set(one.over, new Map()).get(one.over)
    for (const name of one.names ?? [one.name.replace(/^#/, '')]) {
      if (!members.has(name)) members.set(name, i)
      if (one.over < 0 && one.kind !== 'method' && !tops.has(name)) tops.set(name, i)
    }
  })
  // The one class of a file goes by its name too: its members stand for it.
  const whole = through?.name.split('.').pop()
  const types = typed(text, (name) => far.has(name) || tops.has(name) || name === whole)
  const classOf = (i) => (things[i].over >= 0 ? things[i].over : through ? -1 : null)

  // ---- whose line is whose: a member's own, else the one that holds it

  const owner = new Int32Array(starts.length + 2).fill(-1)
  const depth = (i) => (things[i].over < 0 ? 0 : 1 + depth(things[i].over))
  const order = things.map((one, i) => i).sort((a, b) => depth(a) - depth(b) || things[b].end - things[b].line - (things[a].end - things[a].line))
  for (const i of order) {
    const one = things[i]
    if (one.only) one.only.forEach((line) => owner[line] < 0 && (owner[line] = i))
    else for (const [from, to] of [...(one.away ? [] : [[one.top, one.end]]), ...one.more]) for (let line = from; line <= to; line++) owner[line] = i
  }
  const start = things.findIndex((one) => one.only)
  if (start >= 0) for (const line of things[start].only) if (owner[line] < 0) owner[line] = start

  const out = things.map(() => new Map())
  const take = (i, key, use, line, said) => {
    // What stands before it, @Authenticated(), says something of it and is not what it does.
    const how = line < things[i].line && !things[i].only ? 'mark' : said
    const had = out[i].get(key)
    if (!had) out[i].set(key, { ...use, line, times: 1, how, lines: [line] })
    else {
      had.times++
      if (had.lines.length < LINES && had.lines.at(-1) !== line) had.lines.push(line)
      if (RANK[how] > RANK[had.how]) had.how = how
    }
  }
  const toOwn = (i, own, line, how) => own !== undefined && own !== i && things[own].over !== i && take(i, `own ${own}`, { own }, line, how)
  const toFar = (i, found, line, how, name = found.name, of = '') => take(i, `far ${found.path} ${of} ${name}`, { path: found.path, name, ...(of && { of }) }, line, how)

  // member leads a call of something a type has: to the member beside, or to the file of the type.
  const member = (i, type, name, line, how) => {
    const own = type === whole ? -1 : tops.get(type)
    if (own !== undefined) {
      const found = mates.get(own)?.get(name)
      if (found !== undefined) return toOwn(i, found, line, how)
      if (own >= 0) {
        toOwn(i, own, line, how)
        return inherit(i, things[own].bases, name, line, how)
      }
      return inherit(i, through.bases, name, line, how)
    }
    const found = far.get(type)
    if (!found) return false
    toFar(i, found, line, how, name, found.name === 'default' ? type : found.name)
    return true
  }
  // inherit looks among those a type is made after.
  const inherit = (i, bases, name, line, how) => {
    for (const base of bases ?? []) {
      const own = tops.get(base)
      if (own !== undefined && mates.get(own)?.has(name)) return toOwn(i, mates.get(own).get(name), line, how)
      const found = own === undefined && far.get(base)
      if (found) return how === 'call' && toFar(i, found, line, how, name, found.name)
    }
    return false
  }

  // field leads a call of something a field holds to the class of the field, in the file where that is written.
  const field = (i, from, name, called, line, bases, self) => {
    const own = SELF.test(from) || from === self
    const type = own ? bases?.find((base) => far.has(base)) : tops.has(from) || far.has(from) ? null : types.get(from)
    const found = type && far.get(type)
    if (found) take(i, `far ${found.path} ${name} ${called}`, { path: found.path, name: called, of: found.name === 'default' ? type : found.name, field: name }, line, 'call')
  }

  // ---- every name in the code, one after the other

  const heads = new Map(things.map((one, i) => [one.line, i]))
  const locals = new Map()
  // A name that a function gives to something of its own hides one of the file. A large first letter is a type's.
  const isLocal = (i, name) => {
    if (/^[A-Z]/.test(name)) return false
    if (!locals.has(i)) locals.set(i, localsOf(things[i], text.slice(starts[things[i].line - 1], starts[things[i].end] ?? text.length)))
    return locals.get(i).has(name)
  }
  const selfIn = new Map() // Go names what a method belongs to as it likes
  if (language === 'go') {
    things.forEach((one, i) => {
      const [, name] = /^func\s+\(\s*(\w+)\s+\*?\w/.exec(text.slice(starts[one.line - 1], starts[one.line])) ?? []
      if (name) selfIn.set(i, name)
    })
  }

  for (const { name, index, of, from, sign, how, tag, leads } of wordsOf(text, language)) {
    const line = lineAt(index)
    const i = owner[line]
    if (i < 0) continue
    const box = classOf(i)
    const mate = box === null ? undefined : mates.get(box)?.get(name)
    const bases = box === null ? [] : box >= 0 ? things[box].bases : through.bases
    if (sign) {
      if (SELF.test(of) || of === selfIn.get(i)) {
        if (mate !== undefined) toOwn(i, mate, line, how)
        else if (how === 'call') inherit(i, bases, name, line, how)
      } else if (spaces.has(of) && !isLocal(i, of)) {
        const at = spaces.get(of)(name)
        if (at) toFar(i, { path: at, name }, line, how)
      } else {
        const known = tops.has(of) || far.has(of) || of === whole
        const type = known && !isLocal(i, of) ? of : (types.get(of) ?? (known ? of : null))
        if (type && how !== 'name') member(i, type, name, line, how)
        // this.orders.save(order), where orders is a field of the class this one is made after; order.store.save(order),
        // where it is one of order's: its type is known where that class is written.
        else if (!type && how === 'call' && from && !isLocal(i, of)) field(i, from, of, name, line, bases, selfIn.get(i))
        // User::name leads to a method, order.city to no more than the type.
        else if (type && mates.get(type === whole ? -1 : (tops.get(type) ?? -2))?.has(name)) member(i, type, name, line, how)
        else if (type && type !== of) tops.has(type) ? toOwn(i, tops.get(type), line, how) : far.has(type) && toFar(i, far.get(type), line, how)
        // db::insert(..) where the file of insert is known by its own name; a method that is added to a type.
        else if (far.has(name) && (sign === '::' || sign === '\\' || (added.has(name) && how === 'call'))) toFar(i, far.get(name), line, how)
      }
      continue
    }
    // Its own name, where it begins.
    if (heads.get(line) === i && (things[i].name === name || things[i].names?.includes(name))) continue
    if (mate !== undefined && BARE.has(language) && how !== 'new' && !isLocal(i, name) && (how === 'call' || language === 'rb' || /^[A-Z]/.test(name))) {
      toOwn(i, mate, line, language === 'rb' ? 'call' : how)
      continue
    }
    if (isLocal(i, name) && how !== 'new' && !tag) continue
    // What stands before a dot is told by what stands after it.
    if (leads && (tops.has(name) || far.has(name) || spaces.has(name))) continue
    if (tops.has(name)) toOwn(i, tops.get(name), line, how)
    else if (far.has(name)) toFar(i, far.get(name), line, how)
    else if (spaces.has(name) && (how !== 'name' || SCRIPT.has(language))) {
      const at = spaces.get(name)('default')
      if (at) toFar(i, { path: at, name: 'default' }, line, how)
    } else if (BARE.has(language) && how === 'call') inherit(i, bases, name, line, how)
  }

  // ---- what stands on a line itself

  const on = (line) => (line > 0 ? owner[line] : -1)
  for (const [line, to, kind, names] of late) {
    const i = on(line)
    if (i < 0 || [...out[i].values()].some((use) => use.path === to)) continue
    toFar(i, { path: to, name: names?.length === 1 && names[0] !== '*' ? names[0] : '' }, line, kind === 'type' ? 'type' : kind === 'name' ? 'name' : 'late')
  }
  for (const { to, line, answered, text: said, how } of wired.calls ?? []) if (on(line) >= 0) take(on(line), `${how} ${to} ${answered}`, { path: to, answered, text: said }, line, how)
  for (const { id, line, names } of wired.systems ?? []) {
    if (on(line) >= 0) take(on(line), `system ${id}`, { system: id }, line, 'call')
    // An import brings a system by a name, and who says the name uses it.
    else for (const [, one] of names ?? brought.get(line) ?? []) {
      const word = new RegExp(`(?<![\\w$.])${one.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
      for (const m of text.matchAll(word)) {
        const at = lineAt(m.index)
        if (at !== line && on(at) >= 0) take(on(at), `system ${id}`, { system: id }, at, 'call')
      }
    }
  }
  for (const { table, verb, line } of wired.tables ?? []) if (on(line) >= 0) take(on(line), `table ${table} ${verb}`, { table, verb }, line, 'call')
  return out.map((uses) => [...uses.values()].sort((a, b) => a.line - b.line))
}

// wiredOf is what the wires (wires.js) say of the lines of one file.
const kept = new WeakMap()
export function wiredOf(wires, path) {
  if (!kept.has(wires)) {
    const all = new Map()
    const at = (from) => all.get(from) ?? all.set(from, { calls: [], systems: [], tables: [] }).get(from)
    for (const { from, ...one } of wires.calls) at(from).calls.push({ ...one, how: 'http' })
    for (const { from, ...one } of wires.sent ?? []) at(from).calls.push({ ...one, how: 'sent' })
    for (const { id, at: lines } of wires.systems.values()) for (const [from, line] of lines) at(from).systems.push({ id, line })
    for (const [table, { by }] of wires.tables ?? []) for (const [from, line, verb] of by) at(from).tables.push({ table, verb, line })
    kept.set(wires, all)
  }
  return kept.get(wires).get(path) ?? {}
}
