// inside.js: what a file is made of: its functions, its classes with their methods, its types and its values, each with
// the lines it takes, what it is called with, and what is said of it. A file is read like this when somebody looks into
// it, not with the scan. It goes by how the text looks, as all of the reader does, so it takes any file in any state.
import { bare, bareScript } from './bare.js'
import { bodyOf, closing, extents } from './lang/each.js'
import { definesOf, WORDS } from './lang/defines.js'
import { rubyIn } from './lang/views.js'
import { factsOf, isComponent, languageOf, LANGUAGES } from './languages.js'
import { codeIn } from './markup.js'
import { baseOf } from './resolve.js'

const MOST = 1200 // things of one file: a longer list is no longer read by anybody
const LONG = 600 // letters: a line that is longer holds data, and what begins on it is told by its first words
const SMALL = 2 // lines, of a value that is told together with those beside it
const DECLARED = /\b(?:const|let|var|val|function|func(?:\s*\([^)]*\))?|fn|fun|def|class|type|interface|struct)\s*\*?\s*$/
// What a file answers or takes, and what of it stands by itself where no function holds it.
const DOORS = new Set(['route', 'page', 'command', 'rpc', 'take'])

const isArrow = (rest) => {
  const from = rest.replace(/^async\b\s*/, '').replace(/^<(?:[^<>]|<[^<>]*>)*>\s*/, '')
  if (/^[\w$]+\s*=>/.test(from)) return true
  if (from[0] !== '(') return false
  const end = closing(from, 0, 20_000)
  return end > 0 && /^\s*(?::(?:[^={;]|\{[^}]*\}|=(?=>))+?)?=>/.test(from.slice(end + 1, end + 300))
}
const isFunction = (rest) => /^(?:async\s+)?function\b/.test(rest) || isArrow(rest)
// whatIs tells what stands after `const name =`: a function, a class, an object that may hold functions, what another
// file gives, or a plain value. One that is handed to a wrapper, such as memo(() => ...), is still what it is, and so is
// one in brackets, (async () => { ... }) satisfies Load, unless something is done with it at once. more is a longer piece of
// the text, for what takes a page of arguments.
export function whatIs(text, more = text) {
  const rest = text.trimStart()
  if (/^(?:await\s+)?(?:import|require)\s*\(/.test(rest)) return 'import'
  const of = (some) => (isFunction(some) ? 'function' : /^class\b/.test(some) ? 'class' : some[0] === '{' ? 'object' : 'value')
  const own = of(rest)
  if (own !== 'value') return own
  if (rest[0] === '(') {
    const whole = more.trimStart()
    if (isArrow(whole)) return 'function'
    const end = closing(whole, 0, 60_000)
    return end > 0 && ALONE.test(whole.slice(end + 1, end + 60)) ? of(whole.slice(1).trimStart()) : 'value'
  }
  const call = /^(?:await\s+)?(?:new\s+)?([\w$.]+)(?:<(?:[^<>()]|<[^<>]*>)*>)?\(\s*/.exec(rest)
  if (!call || RUNS.test(call[1])) return 'value'
  const first = rest.slice(call[0].length)
  // defineStore('cart', { ... }) says its name before what it is.
  return of(MAKES.test(call[1]) ? first.replace(/^(?:"[^"\n]*"|'[^'\n]*')\s*,\s*/, '') : first)
}
const MAKES = /(?:^|\.)(?:define|create|make|with)\w*$/
// What comes after a bracket whose content is meant as it is: the end of its line, another value, or its type.
const ALONE = /^(?!\s*(?:\(|\[|\??\.|`))[ \t]*(?:$|[\n;,)}\]]|as\b|satisfies\b)/
// Those that call what they are handed at once: what they give is a value.
const RUNS = /(?:\.(?:map|flatMap|filter|reduce|reduceRight|find|findLast|findIndex|some|every|sort|toSorted|forEach|then|catch|finally|from|fromEntries)|^(?:useMemo|useState|setTimeout|setInterval|Promise|.*\.Promise))$/

// What a compiler of C is told of a function before its name looks like one itself.
const TOLD = /__(?:attribute__|declspec)\s*\(\((?:[^()]|\([^()]*\))*\)\)|__declspec\s*\([^()]*\)/g

// pastType is the place after the = that ends the type of a value.
export function pastType(text, from) {
  for (let i = from; i < Math.min(text.length, from + 3000); i++) {
    if (text[i] === '=' && text[i + 1] !== '>') return i + 1
    if (text[i] === ';') return text.length
    if ('({['.includes(text[i])) i = Math.max(i, closing(text, i))
  }
  return text.length
}

// scripts is the text of a page with only its scripts left, each in its place.
const SCRIPTS = /<script\b[^>]*>([\s\S]*?)<\/script>|^---\n([\s\S]*?)\n---/gm
const scripts = (text) => {
  let out = ''
  let from = 0
  for (const m of text.matchAll(SCRIPTS)) {
    const inner = m[1] ?? m[2]
    const at = m.index + m[0].indexOf(inner)
    out += text.slice(from, at).replace(/[^\n]/g, ' ') + inner
    from = at + inner.length
  }
  return out + text.slice(from).replace(/[^\n]/g, ' ')
}

const plainly = (whole) => (whole.startsWith('\uFEFF') ? whole.slice(1) : whole).replace(/\r\n?/g, '\n')

// uncommented is what a file says: its text without its comments, each thing in its place, with all the words of its texts and
// patterns. Where that is the same, nothing changed that anybody feels.
export function uncommented(path, whole) {
  const id = languageOf(path)
  const raw = plainly(whole)
  if (!isComponent(id)) return SCRIPT.has(id) ? bareScript(raw, { words: true }) : bare(raw, LANGUAGES[id]?.comments, { words: true })
  return bare(raw, 'markup').replace(SCRIPTS, (all, one, two) => all.replace(one ?? two, () => bareScript(one ?? two, { words: true })))
}

// insideOf answers { things, through, text }, text without its comments. A thing is
//   { id, name, kind, of, over, top, line, end, more, sign, about, bases, names, offers }
//   kind   function, method, class, type, value, values, component, test, table, route, page, command, rpc, take, start,
//          markup, text, the last for a file in which nothing is defined: all of it
//   over   the place in the list of the one that holds it, -1 for none; of its name
//   top    the first line with what is said of it, line the one it begins on, end the last; more: [[from, to]], further
//          lines of a type whose methods are written beside it
//   names  those of a few small values that stand together; lines: where each of them begins
//   offers what it answers, [[line, kind, text]]
// through is the one class that a file is all about: its methods stand for the file, and it is not listed.
export function insideOf(path, whole) {
  const id = languageOf(path)
  const how = definesOf(id)
  const raw = plainly(whole)
  const plain = () => {
    const last = raw.trimEnd().split('\n').length
    return raw.trim() ? [{ id: 'text', name: baseOf(path), kind: 'text', of: '', over: -1, more: [], top: 1, line: 1, end: last }] : []
  }
  if (!how) return { things: plain(), through: null, text: rubyIn(id, raw) ?? raw }
  const mixed = isComponent(id)
  // The scripts of a page are read by themselves: an apostrophe in its words begins no string.
  const text = SCRIPT.has(id) ? bareScript(mixed ? scripts(raw) : raw) : bare(raw, LANGUAGES[id].comments)
  const { lines, deep, end } = extents(text, how)
  const written = raw.split('\n')
  const starts = [0]
  for (const line of lines) starts.push(starts.at(-1) + line.length + 1)

  // reach is the last line of what begins on one.
  const reach = (line, { macro, until = how.until } = {}) => {
    if (macro) {
      let last = line
      while (/\\\s*$/.test(lines[last - 1] ?? '')) last++
      return last
    }
    if (until) {
      if (/\}\s*;?\s*$/.test(lines[line - 1]) && how.until) return line
      for (let i = line + 1; i <= lines.length; i++) if (until.test(lines[i - 1]) && deep(i) <= deep(line)) return i
    }
    if (how.statement) {
      let marks = 0
      for (let i = line; i <= lines.length; i++) {
        marks += (lines[i - 1].match(/\$\w*\$/g) ?? []).length
        if (marks % 2 === 0 && /;\s*$/.test(lines[i - 1])) return i
      }
    }
    return end(line)
  }

  const things = []
  let given = '' // what the file gives when no name is asked for
  const known = new Map() // the first of each name that can hold others
  const add = (thing) => {
    things.push({ of: '', over: -1, more: [], ...thing })
    return things.length - 1
  }
  // A method that is written outside of its type goes to it; a type that is in another file gets a place here, and so
  // does one that comes after it.
  const holder = (name) => {
    if (!known.has(name)) known.set(name, add({ name, kind: 'class', line: 0, end: 0, apart: true }))
    things[known.get(name)].box = true
    return known.get(name)
  }

  // ---- finding them, from the first line to the last

  // Definitions begin at the edge: at the first column, but not in a page, or where one wrapper is around all.
  const begins = (line) => how.top.some(([, pattern]) => pattern.test(line.slice(0, LONG)))
  const edgeOf = (from, to) => {
    let least = Infinity
    for (let i = from; i <= to && least > 0; i++) if (deep(i) < least && begins(lines[i - 1])) least = deep(i)
    return least
  }
  const outer = edgeOf(1, lines.length)
  const stack = []
  for (let n = 1; n <= lines.length && things.length < MOST; n++) {
    if (deep(n) === Infinity) continue
    while (stack.length && n > stack.at(-1).end) stack.pop()
    const box = stack.findLast((one) => !one.space)
    const member = box && !box.top
    let found = null
    for (const [kind, pattern, ways = {}] of (member ? how.member : how.top) ?? []) {
      if (ways.exact && box.edge !== undefined && deep(n) !== box.edge) continue
      if (ways.flat && deep(n) !== (stack.at(-1)?.edge ?? outer)) continue
      const line = lines[n - 1].slice(0, LONG)
      const match = pattern.exec(ways.body ? line.replace(TOLD, (said) => ' '.repeat(said.length)) : line)
      if (!match) continue
      const { name, of } = match.groups ?? {}
      // A word such as match or of is one's name where something is declared so.
      if (WORDS.has(name) && !DECLARED.test(match[0].slice(0, match[0].lastIndexOf(name)))) continue
      if (ways.maker && name !== box.name) continue
      let what = kind
      let as = ways
      if (ways.ask) {
        const at = starts[n - 1] + match[0].length
        const from = ways.typed ? pastType(text, at) : at
        const rest = text.slice(from, from + 1200)
        const is = whatIs(rest, text.slice(from, from + 60_000))
        if (is === 'import') break
        if (ways.whole && /^\s*[\w$.]+\s*(?:;|\n|$)/.test(rest)) {
          given = rest.trim().match(/^[\w$]+/)[0]
          break
        }
        if (ways.ask !== true && is !== 'function' && !(ways.ask === 'object' && is === 'object')) continue
        if (is === 'function') what = kind === 'value' ? 'function' : kind
        else if (is === 'class') [what, as] = ['class', { ...ways, box: true }]
        else if (is === 'object') as = { ...ways, ...(kind === 'method' ? { space: true } : { box: 'late', inner: true }) }
      }
      if (ways.body) {
        const from = bodyOf(text, starts[n - 1] + match[0].length - 1)
        if (from < 0) continue
        // Its texts may stand at the edge, further out than the rest: the bracket says where it ends.
        const to = closing(text, from, Infinity)
        if (to > 0 && text[to - 1] === '\n') as = { ...ways, last: placeOf(starts, to) }
      }
      found = { kind: what, name, of, ways: as }
      break
    }
    if (!found) continue
    const { ways } = found
    const last = ways.last ?? Math.max(n, reach(n, ways))
    if (box && box.edge === undefined) box.edge = deep(n)
    if (ways.space) {
      // What is in it begins further in.
      stack.push({ end: last, space: true, top: !member, edge: member ? undefined : edgeOf(n + 1, last) })
      if (member && ways.ask) box.edge = undefined
      continue
    }
    let name = found.name
    if (!name) {
      if (ways.tail) name = /\}\s*\*?(\w+)/.exec(lines[last - 1])?.[1]
      else if (found.kind === 'values') name = lines.slice(n, last).flatMap((line, i) => (how.each?.test(line) ? [[how.each.exec(line)[1], n + 1 + i]] : []))
      else name = stemOf(path)
      if (!name?.length) continue
    }
    const over = member ? box.at : -1
    if (Array.isArray(name)) {
      add({ name: name[0][0], names: name.map(([one]) => one), lines: name.map(([, line]) => line), kind: 'values', line: n, end: last })
      n = last
      continue
    }
    if (ways.joins && known.has(name)) {
      const at = known.get(name)
      things[at].more.push([n, last])
      things[at].box = true
      stack.push({ end: last, at, name })
      continue
    }
    const ahead = over < 0 && !ways.apart ? things[known.get(name)] : null
    if (ahead?.apart && (found.kind === 'type' || found.kind === 'class')) {
      if (ahead.line) ahead.more.push([ahead.line, ahead.end])
      Object.assign(ahead, { kind: found.kind, line: n, end: last, apart: false })
      if (ways.box && ways.box !== 'late') stack.push({ end: last, at: known.get(name), name })
      else n = last
      continue
    }
    const before = things.at(-1)
    if (before?.name === name && before.over === over && (found.kind === 'function' || found.kind === 'method') && before.kind === found.kind && !found.of && (how.joins || n - before.end < 4)) {
      // The same once more: another of its shapes, or the next of its cases.
      before.end = last
      n = last
      continue
    }
    let of = found.of ? (known.has(found.of) || found.kind === 'method' ? holder(found.of) : -2) : over
    if (of === -2) [name, of] = [`${found.of}.${name}`, -1]
    const at = add({ name, kind: found.kind, over: of, line: n, end: last, ...(ways.apart && { apart: true }), ...((ways.whole || /^\s*export\s+default\b/.test(lines[n - 1])) && { given: true }) })
    if (ways.box || found.kind === 'class' || found.kind === 'type') known.has(name) || known.set(name, at)
    if (found.kind === 'function' && !known.has(name)) known.set(name, at)
    if (ways.box && (ways.box !== 'late' || ways.inner)) stack.push({ end: last, at, name })
    else n = last
  }

  // ---- what is said of each

  const isMark = (line) => /^\s*(?:@[\w.]+|#\[|\[[\w(]|#\s|\/\/|\/\*|\*|--|"""|;;)/.test(line)
  for (const thing of things) {
    if (!thing.line) {
      thing.top = 0
      continue
    }
    // Its marks and its comment stand over it with no line between.
    let top = thing.line
    for (let i = top - 1; i > 0 && top - i < 60; i--) {
      const said = written[i - 1]
      if (!said.trim()) break
      const bared = lines[i - 1].trim()
      // Comment, or a mark that may go over more than one line.
      if (!bared || isMark(said)) top = i
      else if (/^[)\]}]/.test(bared) || deep(i) > deep(thing.line)) continue
      else break
    }
    // Further than its own: what is in between belongs to something else.
    thing.top = things.some((other) => other !== thing && other.line && other.line < thing.line && other.end >= top && other.end < thing.line) ? Math.max(top, ...things.filter((other) => other !== thing && other.end < thing.line).map((other) => other.end + 1)) : top
    Object.assign(thing, saidOf(thing, { written, lines, text, starts, id }))
  }

  const main = given && things.find((one) => one.name === given)
  if (main) main.given = true
  const offers = factsOf(path, raw).offers
  const inside = { things, through: null, text }
  doors(inside, offers, reach)
  gather(inside)
  if (mixed) markup(inside, raw)
  rest(inside, lines, id)
  lift(inside)
  name(inside, { id, path })
  if (mixed) inside.text = laidOver(text, codeIn(id, raw))
  if (!inside.things.length) inside.things = plain()
  return inside
}

// laidOver puts two texts of the same shape over each other: where the one has something, the other is blank.
function laidOver(one, other) {
  const rows = other.split('\n')
  const both = (a, b) => Array.from(a, (_, i) => (a[i] === ' ' ? b[i] : a[i])).join('')
  return one
    .split('\n')
    .map((row, i) => (!row.trim() ? rows[i] : rows[i].trim() ? both(row, rows[i]) : row))
    .join('\n')
}

// placeOf is the line a place is on, of which the first is 1.
function placeOf(starts, place) {
  let [low, high] = [0, starts.length - 1]
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (starts[mid] <= place) low = mid
    else high = mid - 1
  }
  return low + 1
}

const SCRIPT = new Set(['ts', 'js', 'vue', 'svelte', 'astro'])
const stemOf = (path) => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '')

// givesOf is what a script says a function gives back, from the end of what it is called with on: up to the arrow or the
// brace its body begins with. A type can have an arrow and braces of its own.
const TAKES = /^\s*\(\s*(?:\)|\.{3}|[{[]|[\w$]+\s*[?:,)])/
function givesOf(text) {
  if (!/^\s*:/.test(text)) return ''
  const from = text.indexOf(':') + 1
  let arrows = TAKES.test(text.slice(from)) ? 1 : 0
  let deep = 0
  let i = from
  for (; i < text.length; i++) {
    const at = text[i]
    if (at === '=' && text[i + 1] === '>') {
      if (!deep && !arrows--) break
      i++
    } else if (at === '{' && !deep && /[^\s|&]\s*$/.test(text.slice(from, i))) break
    else if ('([{<'.includes(at)) deep++
    else if (')]}>'.includes(at) ? !deep-- : !deep && (at === ';' || at === '=' || at === '\n')) break
  }
  return `: ${text.slice(from, i).trim()}`
}

// isAsked says of a method that it is only asked for, of those made after its class: it has no body, or one that says that
// there is none. rest is what comes after what it is called with, before what stands before its name.
function isAsked(rest, id, before) {
  if (id === 'py') return /^(?:\s*->[^\n]*?)?\s*:\s*(?:("{3}|'{3}|"|')[\s\S]*?\1\s*)?(?:\.{3}|pass|raise\s+NotImplementedError\b[^\n]*)?\s*$/.test(rest)
  if (id === 'rb') return /^[^\n]*\n\s*raise\s+NotImplementedError\b[^\n]*\n\s*end\s*$/.test(rest)
  if (id === 'cpp') return /=\s*0\s*;\s*$/.test(rest)
  if (SCRIPT.has(id)) return /\babstract\b/.test(before)
  if (id === 'rs') return !rest.includes('{')
  return ['java', 'kt', 'cs', 'php', 'swift', 'scala', 'groovy', 'dart'].includes(id) && !/[{=]/.test(rest)
}

// unangled is a text of Rust without what stands in angle brackets, also where some stand in others.
function unangled(text) {
  let out = text.replace(/[-=]>/g, '  ')
  for (let had = ''; had !== out; ) [had, out] = [out, out.replace(/<[^<>]*>/g, ' ')]
  return out
}
// headOf is how a class or a type begins, from its name to its body, without what stands in brackets: : Topics in
// @Inject constructor(private val dao: TopicDao) : Topics {.
function headOf(text, from) {
  let out = ''
  for (let i = from; i < Math.min(text.length, from + 8000); i++) {
    const c = text[i]
    const inner = c === '(' || c === '[' || (c === '{' && /<[^<>]*$/.test(out.replace(/=>/g, ' ')))
    if (inner) {
      i = closing(text, i, 8000)
      if (i < 0) break
      out += ' '
      continue
    }
    if (c === '{' || c === ';') break
    // It goes on where a line ends or begins with what says so.
    if (c === '\n' && !/[,:&|+<]\s*$/.test(out) && !/^\s*(?:[:,{(&|+<>@]|(?:extends|implements|with|where|permits|constructor|private|internal|protected)\b)/.test(text.slice(i + 1, i + 80))) break
    out += c
  }
  return unangled(out)
}
// afterOf are the names of what a class or a type is made after: what it extends, the interfaces and traits it answers
// for, and in Go the types of which it has all.
function afterOf(thing, from, { text, starts, id }) {
  const names = (said = '') => [...said.matchAll(/(?:\w+(?:\.|::|\\))*([A-Z]\w+)/g)].map(([, name]) => name)
  if (id === 'rs') {
    // What a type is made for stands with each part of what it has: impl<T: Clone> store::Store<T> for Orders<T>.
    const traits = [thing.line, ...thing.more.map(([line]) => line)].map((line) => /\bimpl\s+!?(?:\w+\s*::\s*)*(\w+)\s+for\b/.exec(unangled(text.slice(starts[line - 1], starts[line - 1] + 600).split('{')[0]))?.[1])
    const over = /\btrait\s+$/.test(text.slice(Math.max(0, from - thing.name.length - 40), from - thing.name.length)) ? /^\s*:([\s\S]*)/.exec(headOf(text, from).split(/\bwhere\b/)[0])?.[1] : ''
    return [...new Set([...traits.filter(Boolean), ...names(over)])].slice(0, 40)
  }
  let after
  if (id === 'py') {
    const open = /^\s*\(/.exec(text.slice(from, from + 20))?.[0].length
    const to = open ? closing(text, from + open - 1) : -1
    after = to < 0 ? '' : text.slice(from + open, to).replace(/\[[^[\]]*\]/g, ' ').replace(/\w+\s*=\s*[\w.]+/g, ' ')
  } else if (id === 'rb') {
    // A class of Ruby has all of the modules that it says it includes.
    const own = text.slice(from, starts[thing.end] ?? text.length)
    const mixed = [...own.matchAll(/^[ \t]*(?:include|extend|prepend)[ \t(]+((?:::)?[A-Z][\w:]*(?:[ \t]*,\s*(?:::)?[A-Z][\w:]*)*)/gm)].flatMap(([, said]) => names(said))
    return [...new Set([...names(/^\s*<\s*([\w:]+)/.exec(own)?.[1]), ...mixed])].slice(0, 60)
  }
  else after = /(?:\bextends\b|\bimplements\b|(?<!:):(?!:))[\s\S]*/.exec(headOf(text, from))?.[0].split(/\b(?:where|permits)\b/)[0]
  // Go names another type on a line of its own to have all that it has.
  const held = id === 'go' ? [...text.slice(from, starts[thing.end] ?? text.length).matchAll(/^\t\*?((?:\w+\.)?[A-Za-z]\w+)[ \t]*$/gm)].map(([, name]) => name) : []
  return [...new Set([...names(after), ...held])].slice(0, 12)
}

// saidOf is what a thing is called with, in its first lines, what the words over it say, and what it is made after; asks
// says of a method that it has no body.
function saidOf(thing, { written, lines, text, starts, id }) {
  // Its name may be the beginning of another word on the line, be its type's too, as in `Order Order(int id)`, or be
  // called there, as in `const format = (one) => FORMAT.format(one)`: it is the first that is given something.
  const line = lines[thing.line - 1]
  let [place, given] = [line.length, false]
  for (let i = line.indexOf(thing.name); i >= 0 && !given; i = line.indexOf(thing.name, i + 1)) {
    const after = line.slice(i + thing.name.length)
    if (/[\w$]/.test(line[i - 1] ?? '') || /^[\w$]/.test(after)) continue
    given = /^\s*(?:[?!]?\s*(?:<[^()]*>)?\s*\(|:(?!:)|=(?!=))/.test(after)
    if (given || place === line.length) place = i + thing.name.length
  }
  const from = starts[thing.line - 1] + place
  let sign = ''
  let asks = false
  if (['function', 'method', 'component'].includes(thing.kind)) {
    const ahead = text.slice(from, from + 400)
    const [first] = /^[^(\n{]{0,80}?\(/.exec(ahead) ?? []
    // One that is handed to another to be made of, as memo(function Card(…) {…}), is called as that says.
    const [more, inner] = (first && SCRIPT.has(id) && /^\s*(?:async\b\s*)?(?:function\b[^(]*\(|\(|([\w$]+)\s*=>)/.exec(ahead.slice(first.length))) || ['']
    const lone = (SCRIPT.has(id) && /^\s*=\s*(?:async\s+)?([\w$]+)\s*=>/.exec(ahead)?.[1]) || inner
    const open = first && !lone ? first.length + more.length - 1 : -1
    const close = open < 0 ? -1 : closing(text, from + open)
    if (lone) sign = `(${lone})`
    if (close > 0) {
      const rest = text.slice(close + 1, close + 200)
      const after = SCRIPT.has(id) ? givesOf(rest) : id === 'py' ? /^(?:\s*->\s*(?:"[^"\n]*"|'[^'\n]*'|[^\n:"'])+)?/.exec(rest)[0] : /^[^\n{;]*/.exec(rest)[0].replace(/\s*(?:=>|=(?!>)).*$|\s*(?::|where\b.*|throws\b.*|do)\s*$/, '')
      const words = `${text.slice(from + open, close + 1)}${after}`
      sign = (id === 'cs' || id === 'razor' ? words.replace(/\[(?:[^[\]"]|"[^"]*")*\]\s*(?=[\w[])/g, '') : words).replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/,? \)/g, ')').trim()
    }
    asks = thing.kind === 'method' && isAsked(text.slice(close > 0 ? close + 1 : from, starts[thing.end] ?? text.length), id, line.slice(0, place))
  }
  const bases = thing.kind === 'class' || thing.kind === 'type' ? afterOf(thing, from, { text, starts, id }) : []
  // The words over it, or for Python under it.
  let said = written.slice(thing.top - 1, thing.line - 1).filter((line, i) => !lines[thing.top - 1 + i].trim())
  if (id === 'py') {
    const doc = /^[^\n]*(?:\n(?!\s*(?:"""|'''))[^\n]*)*?\n\s*[rub]*("""|''')([\s\S]*?)\1/i.exec(written.slice(thing.line - 1, Math.min(thing.end, thing.line + 40)).join('\n'))
    if (doc && !doc[0].slice(0, doc.index + doc[0].indexOf(doc[1])).split('\n').slice(1, -1).some((line) => /^\s*(?:return|if|for|\w+\s*=)\b/.test(line))) said = doc[2].split('\n')
  }
  const words = []
  for (const line of said) {
    const own = line.replace(/^\s*(?:\/\*+|\*\/|\*|\/\/+!?|#+|--+|<!--|"""|;;+)?\s?/, '').replace(/\s*(?:\*\/|-->)\s*$/, '').replace(/<\/?\w+(?:\s[^>]*)?\/?>/g, '').trim()
    if (/^(?:@\w+|:\w+|\\\w+|Args:|Returns:|Parameters\b|Example|TODO|FIXME|eslint|ts-|noqa|pragma|-{3,}|={3,}|\+build|go:|nolint|region\b)/i.test(own)) {
      if (words.length) break
      if (/^@(?:brief|description|summary)\b/.test(own)) words.push(own.replace(/^@\w+\s*/, ''))
      continue
    }
    if (!own && words.length) break
    if (own) words.push(own)
  }
  const about = words.join(' ').replace(/\s+/g, ' ')
  // The first sentence, or two that are short.
  const [, first] = /^(.{40,}?[.!?])(?:\s|$)/.exec(about) ?? [null, about]
  return { ...(asks && { asks }), ...(sign && { sign: sign.length > 200 ? `${sign.slice(0, 199)}…` : sign }), ...(first && { about: first.length > 240 ? `${first.slice(0, 239)}…` : first }), ...(bases.length && { bases }) }
}

// doors gives each thing what it answers; what no function holds, such as router.get('/orders', list), is one itself.
function doors(inside, offers, reach) {
  const { things } = inside
  const around = (line, all) => {
    let best = null
    for (const one of all) if (one.line && line >= one.top && line <= one.end && (!best || one.end - one.top < best.end - best.top)) best = one
    return best
  }
  const own = offers.filter(([, kind]) => DOORS.has(kind))
  // A list of addresses says more by each of them than as one value.
  for (const thing of [...things]) {
    if (thing.kind !== 'value' || own.filter(([line, kind]) => (kind === 'route' || kind === 'page') && line >= thing.line && line <= thing.end).length < 2) continue
    if (!things.some((one) => one.over >= 0)) things.splice(things.indexOf(thing), 1)
  }
  const made = new Map()
  const written = [...things]
  for (const [line, kind, text] of offers) {
    // An address in the list of another one stands for itself.
    const thing = around(line, DOORS.has(kind) ? written : things)
    if (thing) (thing.offers ??= []).push([line, kind, text])
    else if (DOORS.has(kind)) {
      if (made.has(line)) made.get(line).offers.push([line, kind, text])
      else {
        const one = { name: text.replace(/^ANY /, ''), kind, of: '', over: -1, more: [], top: line, line, end: Math.max(line, reach(line)), offers: [[line, kind, text]] }
        made.set(line, one)
        things.push(one)
      }
    }
  }
  // One that goes on over the next ones is a list of them, or a router that is asked again and again.
  for (const one of made.values()) for (const other of made.values()) if (other.line > one.line && other.line <= one.end) one.end = other.line - 1
}

// gather puts small values that stand one after the other together: each alone would only be in the way.
function gather(inside) {
  const { things } = inside
  const isSmall = (one) => (one.kind === 'value' || (one.kind === 'type' && !one.box)) && one.over < 0 && !one.offers && one.end - one.line < SMALL && !one.given
  const order = things.map((one, i) => [one, i]).filter(([one]) => one.over < 0 && one.line).sort((a, b) => a[0].line - b[0].line)
  const gone = new Set()
  for (let i = 0; i < order.length; i++) {
    let j = i
    while (j < order.length && isSmall(order[j][0]) && order[j][0].kind === order[i][0].kind) j++
    if (j - i < 3) continue
    const [first] = order[i]
    const some = order.slice(i, j).map(([one]) => one)
    Object.assign(first, { kind: first.kind === 'type' ? 'types' : 'values', names: some.map((one) => one.name), lines: some.map((one) => one.line), end: some.at(-1).end })
    delete first.about
    for (const [, at] of order.slice(i + 1, j)) gone.add(at)
    i = j - 1
  }
  if (!gone.size) return
  const places = new Map()
  const left = things.filter((_, i) => !gone.has(i) && (places.set(i, places.size), true))
  for (const one of left) if (one.over >= 0) one.over = places.get(one.over) ?? -1
  inside.things = left
}

// markup is what the page of a component shows: it uses the functions of its script, and other components.
function markup(inside, raw) {
  const at = /^<template\b[^>]*>/m.exec(raw)
  const lineOf = (place) => raw.slice(0, place).split('\n').length
  let from
  let to
  if (at) {
    from = lineOf(at.index)
    to = lineOf(raw.lastIndexOf('</template>') < 0 ? raw.length : raw.lastIndexOf('</template>'))
  } else {
    // Svelte and Astro: all that is no script and no style.
    const rest = raw.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>|^---\n[\s\S]*?\n---/gm, (said) => said.replace(/[^\n]/g, ' ')).split('\n')
    from = rest.findIndex((line) => line.trim()) + 1
    to = rest.findLastIndex((line) => line.trim()) + 1
  }
  if (from > 0 && to >= from) inside.things.push({ name: 'What it shows', kind: 'markup', of: '', over: -1, more: [], top: from, line: from, end: to })
}

// rest is what runs when the file is loaded: all that stands in no function and is no import.
const IDLE = /^\s*(?:import\b|from\s+\S+\s+import\b|export\s*[{*]|package\b|using\b|use\b|#|require\b|require_relative\b|mod\s+\w+\s*;|extern\b|library\b|part\b|module\b|namespace\b|@file\b|['"]use |[)}\]];?,?\s*$|;|<\?|\?>|declare\b|(?:const|let|var)\s+[^=]*=\s*(?:await\s+)?(?:require|import)\s*\(|end\b|pass\b|__all__\b|---)/
function rest(inside, lines, id) {
  const { things } = inside
  if (!things.length || ['sql', 'prisma', 'proto', 'graphql', 'tf', 'hs', 'c', 'cpp', 'objc', 'java', 'go', 'rs'].includes(id)) return
  const taken = new Uint8Array(lines.length + 2)
  for (const one of things) for (const [from, to] of [[one.top, one.end], ...one.more]) if (from) taken.fill(1, from, to + 1)
  const left = []
  let skip = 0
  lines.forEach((line, i) => {
    const n = i + 1
    if (taken[n] || !line.trim()) return
    // An import may go over many lines.
    if (/^\s*(?:import\b[^;'"]*\{?|from\s+\S+\s+import\s*\(|export\s*\{|use\b[^;]*\{)[^}')"]*$/.test(line)) skip = 1
    if (skip) {
      if (/[})'"]/.test(line) && !/\{\s*$/.test(line)) skip = 0
      return
    }
    if (!IDLE.test(line)) left.push(n)
  })
  if (left.length) things.push({ name: 'When it loads', kind: 'start', of: '', over: -1, more: [], top: left[0], line: left[0], end: left.at(-1), only: left })
}

// lift takes away the one class, or module, that a file is all about: what is in it stands for the file.
function lift(inside) {
  for (let turn = 0; turn < 3; turn++) {
    const { things } = inside
    const tops = things.filter((one) => one.over < 0)
    const [one] = tops
    const at = things.indexOf(one)
    const own = things.filter((other) => other.over === at)
    // A list of pages with a function in it, { routes: [{ path, component, redirect: () => ... }] }, stands for itself.
    if (tops.length !== 1 || own.length < (turn ? 1 : 2) || (one.kind === 'value' && one.offers?.length)) return
    inside.through = inside.through ? { ...inside.through, name: `${inside.through.name}.${one.name}`, bases: one.bases } : { ...one }
    inside.things = things.filter((other) => other !== one)
    for (const other of inside.things) other.over = other.over === at ? -1 : other.over > at ? other.over - 1 : other.over
  }
}

// name says of each who holds it, and gives it a name of its own in the file.
function name(inside, { id, path }) {
  const { things } = inside
  const seen = new Map()
  const place = new Map(things.map((one, i) => [one, i]))
  things.sort((a, b) => (a.line || a.top) - (b.line || b.top))
  const now = new Map(things.map((one, i) => [place.get(one), i]))
  for (const one of things) one.over = one.over < 0 ? -1 : now.get(one.over)
  // One that stands for a type of another file begins where its first method does.
  for (const [i, one] of things.entries()) {
    if (one.line) continue
    const own = things.filter((other) => other.over === i)
    Object.assign(one, { away: true, top: Math.min(...own.map((other) => other.top)), line: Math.min(...own.map((other) => other.line)), end: Math.max(...own.map((other) => other.end)) })
  }
  const parts = /\.[jt]sx$|\.(vue|svelte|astro)$/.test(path)
  for (const one of things) {
    if (parts && one.kind === 'function' && /^[A-Z]/.test(one.name)) one.kind = 'component'
    if (id === 'c' || id === 'cpp') delete one.given
    one.of = one.over < 0 ? (inside.through?.name ?? '') : things[one.over].name
    const full = one.over < 0 ? one.name : `${things[one.over].id ?? things[one.over].name}.${one.name}`
    const count = (seen.get(full) ?? 0) + 1
    seen.set(full, count)
    one.id = count > 1 ? `${full}~${count}` : full
    delete one.box
    delete one.apart
  }
}
