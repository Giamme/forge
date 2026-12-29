// go.js: Go.
import { address, closing, each, NAMED, under } from './each.js'

// elsewhere says of a file that it is only for some systems: of two that say the same it is the other one that is meant.
export const elsewhere = (path) => /_(?:windows|plan9|js|wasm|wasip1|aix|solaris|illumos|dragonfly|freebsd|netbsd|openbsd|android|ios|other|others|unsupported)(?:_\w+)?\.go$/.test(path)

export function go(text, lines, out) {
  // An import names a folder; the names used of it tell which of the folder's files are meant.
  let named = null // what stands before a dot -> the names after it
  const of = (said) => {
    if (!named) {
      named = new Map()
      for (const [, one, name] of text.matchAll(/\b(\w+)\.([A-Z]\w*)/g)) named.get(one)?.add(name) ?? named.set(one, new Set([name]))
    }
    return [...(named.get(said) ?? [])]
  }
  const theirs = new Set() // the packages of Go itself, by the names they have here
  const use = (line, name, spec) => {
    const said = name ?? spec.replace(/\/v\d+$/, '').split('/').pop().replace(/^go-|\.go$/g, '')
    if (GO.has(spec.split('/')[0])) theirs.add(said)
    const used = spec.includes('/') && said !== '_' ? of(said).slice(0, 60) : []
    out.use(line, spec, '', used.length ? used : undefined)
  }
  each(text, lines, /^import[ \t]+(?:([\w.]+)[ \t]+)?"([^"\n]+)"/gm, ([, name, spec], line) => use(line, name, spec))
  for (const block of text.matchAll(/^import[ \t]*\(([^)]*)\)/gm)) {
    const from = block.index + block[0].indexOf('(') + 1
    for (const one of block[1].matchAll(/^[ \t]*(?:([\w.]+)[ \t]+)?"([^"\n]+)"/gm)) use(lines.at(from + one.index), one[1], one[2])
  }
  each(text, lines, /^package\s+(\w+)/gm, ([, name]) => out.says.length || out.says.push(name))
  each(text, lines, /^(?:func|type|var|const)\s+([A-Z]\w*)/gm, ([, name], line) => out.name(line, name))
  for (const block of text.matchAll(/^(?:type|var|const)[ \t]*\(\n([\s\S]*?)^\)/gm)) {
    const from = block.index + block[0].indexOf('\n') + 1
    for (const one of block[1].matchAll(/^\t([A-Z]\w*)/gm)) out.name(lines.at(from + one.index), one[1])
  }
  // Groups of gin and echo have a name, those of chi and its like a block: r.Route("/orders", func(r chi.Router) { ... }).
  const groups = new Map()
  each(text, lines, /\b(\w+)\s*:?=\s*(\w+)\.(?:Group|PathPrefix)\(\s*"([^"\n]*)"/g, ([, name, over, prefix]) => groups.set(name, address(groups.get(over) ?? '', prefix)), /\.(?:Group|PathPrefix)\(/)
  const openers = [...text.matchAll(/\.(?:Route|Group)\(\s*"([^"\n]*)"\s*,\s*func\(/g)].map((one) => [lines.at(one.index), one[1]])
  const at = under(text, openers)
  each(text, lines, /\b(\w+)\.(?:HandleFunc|Handle|Get|Post|Put|Patch|Delete|GET|POST|PUT|PATCH|DELETE)\(\s*"((?:[A-Z]+ )?\/[^"\n]*|)"\s*,/g, (match, line) => {
    const verb = /^\w+\.(\w+)/.exec(match[0])[1]
    const [, method, path] = /^([A-Z]+ )?(.*)$/.exec(match[2])
    const before = [at(line), groups.get(match[1])].filter(Boolean)
    if (!path && !before.length) return
    out.offer(line, 'route', `${method?.trim() ?? (/^Handle/.test(verb) ? 'ANY' : verb.toUpperCase())} ${before.length ? address(...before, path) : path}`)
  }, /\.(?:Handle|Get|Post|Put|Patch|Delete|GET|POST|PUT|PATCH|DELETE)(?:Func)?\(\s*"/)
  each(text, lines, /^type\s+(\w+)\s+struct\s*\{\s*(?:gorm\.Model|bun\.BaseModel|ent\.Schema)\b/gm, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, NAMED, ([, , spec], line) => out.use(line, spec, 'name'))
  each(text, lines, /\bos\.(?:Getenv|LookupEnv)\(\s*"(\w+)"/g, ([, name], line) => out.offer(line, 'setting', name))
  each(text, lines, /\bcobra\.Command\s*\{[^{}]{0,200}?\bUse:\s*"([\w-]+)/g, ([, name], line) => out.offer(line, 'command', name))
  Object.assign(out, typesOf(text, theirs))
}

// ---- what its types are: which type answers for an interface Go says nowhere, so it takes all of them to find out

const PLAIN = /^(?:any|bool|byte|chan|comparable|complex\d+|error|float\d+|func|int\d*|interface|map|rune|string|struct|uint\d*|uintptr)$/
// The packages of Go itself: what is of one of their types leads nowhere in a project.
const GO = new Set('archive bufio bytes cmp compress container context crypto database debug embed encoding errors expvar flag fmt go hash html image index io iter log maps math mime net os path plugin reflect regexp runtime slices sort strconv strings structs sync syscall testing text time unicode unique unsafe weak C'.split(' '))
const HEAD = /^(?:func\b|type\b|(?:var[ \t]+|\t)_[ \t])[ \t]*/gm
const METHOD = /\([ \t]*(?:\w+[ \t]+)?\*?(\w+)(?:\[[^\]\n]*\])?[ \t]*\)[ \t]*(\w+)[ \t]*\(/y
const FUNCTION = /(\w+)[ \t]*(?:\[[^\n(]*\])?\(/y
const TYPE = String.raw`([A-Za-z_]\w*)(?:\[[^\]\n]*\])?[ \t]+(?:(struct|interface)[ \t]*\{|(?!=|struct\b|interface\b)\*?[\w.[\]*]+(?:\(|[ \t]*$))`
const [ONE, SOME] = [new RegExp(TYPE, 'my'), new RegExp(String.raw`^\t${TYPE}`, 'gm')]
const CLAIM = /((?:\w+\.)?[A-Za-z_]\w*)(?:\[[^\]\n]*\])?[ \t]*=[ \t]*(?:\([ \t]*\*[ \t]*(\w+)|&?(\w+)(?:\[[^\]\n]*\])?\{|new\((\w+))/y
const FIELD = /^[ \t]*(?:([A-Za-z_]\w*(?:[ \t]*,[ \t]*[A-Za-z_]\w*)*)[ \t]+(?=[\w*[<(])|(?=\*?(?:\w+\.)?[A-Za-z_]\w*(?:\[[^\]\n]*\])?[ \t]*(?:[`"\n]|$)))/gm
const KIND = /[ \t]*(?:\.\.\.)?[ \t(*]*(?:(<-[ \t]*chan\b|chan\b(?:<-)?|\[[^\]\n]*\])|(map\[)|(func\()|((?:\w+\.)?[A-Za-z_]\w*))/y

// kindAt says what a type of Go is, from the place it stands at, in few letters: Order or store.Order, [Order for a list
// of them or a map, (Order for a function that gives one, @Order for a box that does when it is asked, atomic.Pointer[Order].
// '' for what leads nowhere, such as a number or a text.
export function kindAt(text, at, far = 0) {
  KIND.lastIndex = at
  const match = KIND.exec(text)
  if (!match || far > 4) return ''
  const [, list, map, func, name] = match
  if (name === 'atomic.Pointer') return text[KIND.lastIndex] === '[' ? `@${kindAt(text, KIND.lastIndex + 1, far + 1)}` : ''
  if (name) return PLAIN.test(name) ? '' : name
  let next = KIND.lastIndex
  if (map) next = closing(text, next - 1) + 1
  if (func) next = closing(text, next - 1) + 1
  if (!next) return ''
  const inner = func ? givenAt(text, next, far + 1) : kindAt(text, next, far + 1)
  return inner && (func ? '(' : list || map ? '[' : '') + inner
}
// givenAt is what the first is that a function gives back, from the end of what it takes on.
export function givenAt(text, at, far = 0) {
  const [said, name] = /^[ \t]*(?:\([ \t]*(?:([A-Za-z_]\w*)[ \t]+(?=[\w*[<(]))?)?/.exec(text.slice(at, at + 200))
  // (chan Order) and (map[string]Order) begin with no name.
  return kindAt(text, at + (/^(?:chan|map|func)$/.test(name ?? '') ? said.indexOf(name) : said.length), far)
}

// many is how many stand between two brackets, with commas between them.
function many(text, from, to) {
  let [all, deep, some] = [0, 0, 0]
  for (let i = from + 1; i < to; i++) {
    const c = text[i]
    if (c === ',' && !deep) [all, some] = [all + some, 0]
    else if (c === '(' || c === '[' || c === '{') deep++
    else if (c === ')' || c === ']' || c === '}') deep--
    else if (c > ' ') some = 1
  }
  return Math.min(35, all + some).toString(36)
}

// typesOf says it all in few letters: { types: 'sqlStore * +base .db:Pool =Store Get22:Order;Store ? Get22:Order', gives:
// 'New:sqlStore' }. types has a type and what is said of it: * that it is written in this file, ? that it is an interface
// too, + that it has all that another one has, = that it is said to answer for one, a point before each of its fields with
// what it holds, and its methods, for an interface those it asks for. After the name of a method stands how many it takes,
// how many it gives, and what the first of those is: Get(ctx, id) (*Order, error) is Get22:Order. gives has the functions
// that give back something of a type of the project.
function typesOf(text, theirs) {
  const all = new Map()
  const of = (name) => all.get(name) ?? all.set(name, new Set()).get(name)
  const gives = []
  const own = (kind) => (kind && !(kind.includes('.') && theirs.has(/(\w+)\./.exec(kind)[1])) ? `:${kind}` : '')
  const shape = (at) => {
    const end = closing(text, at)
    if (end < 0) return '00'
    let next = end + 1
    while (text[next] === ' ' || text[next] === '\t') next++
    const back = text[next] === '(' ? many(text, next, closing(text, next)) : /[\w*[<.]/.test(text[next] ?? '') ? '1' : '0'
    return many(text, at, end) + back + (back === '0' ? '' : own(givenAt(text, end + 1)))
  }
  const type = (match) => {
    const [said, name, kind] = match
    const words = of(name).add(kind === 'interface' ? '?' : '*')
    if (!kind) return
    const from = match.index + said.length - 1
    const to = closing(text, from, Infinity)
    const body = to < 0 ? '' : text.slice(from + 1, to)
    if (kind === 'struct') {
      for (const { index, 0: head, 1: names } of body.matchAll(FIELD)) {
        const holds = kindAt(body, index + head.length)
        if (!names) holds && words.add(`+${holds}`)
        else if (own(holds)) for (const one of names.split(/[ \t]*,[ \t]*/)) words.add(`.${one}${own(holds)}`)
      }
      return
    }
    for (const { index, 1: method, 2: other } of body.matchAll(/(?:^|;)[ \t]*(?:([A-Za-z_]\w*)[ \t]*\(|((?:\w+\.)?[A-Za-z_]\w*)(?:\[[^\]\n]*\])?[ \t]*(?=$|;))/gm)) {
      if (method) words.add(method + shape(text.indexOf('(', from + 1 + index)))
      else if (!/^(?:any|comparable)$/.test(other)) words.add(`+${other}`)
    }
    // One that lists types, ~int | ~string, is for what may be put in, and nothing answers for it.
    if (/[~|]/.test(body)) all.delete(name)
  }
  const at = (pattern, place) => {
    pattern.lastIndex = place
    return pattern.exec(text)
  }
  for (const { index, 0: head } of text.matchAll(HEAD)) {
    const from = index + head.length
    if (head[0] === 'f') {
      const method = at(METHOD, from)
      if (method) of(method[1]).add(method[2] + shape(METHOD.lastIndex - 1))
      const [, name] = (!method && at(FUNCTION, from)) || []
      const end = name ? closing(text, FUNCTION.lastIndex - 1) : -1
      const kind = end < 0 ? '' : own(givenAt(text, end + 1))
      if (kind) gives.push(name + kind)
    } else if (head[0] !== 't') {
      const [, other, a, b, c] = at(CLAIM, from) ?? []
      if (other) of(a ?? b ?? c).add(`=${other}`)
    } else if (text[from] === '(') {
      const to = closing(text, from, Infinity)
      for (const match of text.slice(from, to < 0 ? from : to).matchAll(SOME)) type(Object.assign(match, { index: match.index + from }))
    } else {
      const one = at(ONE, from)
      if (one) type(one)
    }
  }
  return { ...(all.size && { types: [...all].map(([name, said]) => [name, ...said].join(' ')).join(';') }), ...(gives.length && { gives: gives.join(' ') }) }
}
