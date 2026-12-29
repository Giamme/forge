// gotypes.js: what a name in a function of Go is of, so that one knows what s.orders.Save(order) calls: a function says it
// of what it takes and what it makes, and what a field holds or a call gives back stands with the types of the project
// (read/types.js). A kind says what something is as go.js does it: Order, [Order for a list, (Order for a function.
import { closing } from './each.js'
import { givenAt, kindAt } from './go.js'

const WORDS = 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'.split(' ').join('|')
const NAME = String.raw`[A-Za-z_]\w*`
const NAMES = String.raw`((?!(?:${WORDS})\b)${NAME})((?:[ \t]*,[ \t]*${NAME})*)`
const EITHER = new RegExp(
  [
    // for _, order := range orders
    String.raw`\bfor[ \t]+${NAME}[ \t]*,[ \t]*(?<each>${NAME})[ \t]*:?=[ \t]*range[ \t]+`,
    // order, err := store.Find(id)
    String.raw`(?<![\w.])(?<made>${NAME})(?:[ \t]*,[ \t]*${NAME})*[ \t]*:?=(?!=)[ \t]*(?!range\b)`,
    // id string, orders *store.Orders: with what it is of behind it, as a function takes one and var says one
    String.raw`(?<![\w.])(?<names>${NAMES})[ \t]+(?=(?:\.\.\.)?[ \t*(]*(?:<-|\[|(?!(?:${WORDS.replace(/chan\||func\||map\|/g, '')})\b)[A-Za-z_]))`,
  ].join('|'),
  'g',
)

// chainAt is what stands at a place, one asked of the other, s.opts.store().orders[id]: the names, with '(' after one that
// is called, '[' after one of which something is taken, and '{' after a type of which one is made, where it is known to go
// on up to end. next is where it ends.
export function chainAt(text, at, end = Infinity) {
  const steps = []
  const name = new RegExp(NAME, 'y')
  let i = at
  for (; steps.length < 16; ) {
    name.lastIndex = i
    const [one] = name.exec(text) ?? []
    if (!one) break
    steps.push(one)
    i += one.length
    while (text[i] === '(' || text[i] === '[' || (text[i] === '{' && i < end && end < Infinity)) {
      const to = closing(text, i)
      if (to < 0) return { steps: [], next: i }
      steps.push(text[i])
      i = to + 1
    }
    if (text[i] !== '.' || i >= end) break
    i++
    while (text[i] <= ' ') i++
    // next.(*Order) says what it is.
    if (text[i] === '(') return { steps, next: i, said: kindAt(text, i + 1) }
  }
  return { steps, next: i }
}
// headOf is where the chain begins that a dot at a place goes on with.
export function headOf(text, dot) {
  let i = dot
  while (i > 0) {
    while (i > 0 && text[i - 1] <= ' ') i--
    while (i > 0 && (text[i - 1] === ')' || text[i - 1] === ']' || text[i - 1] === '}')) {
      let deep = 0
      const least = Math.max(0, i - 6000)
      do {
        i--
        if (text[i] === ')' || text[i] === ']' || text[i] === '}') deep++
        else if (text[i] === '(' || text[i] === '[' || text[i] === '{') deep--
      } while (deep && i > least)
      if (deep) return -1
    }
    const to = i
    while (i > 0 && /\w/.test(text[i - 1])) i--
    if (i === to) return -1
    let before = i
    while (before > 0 && text[before - 1] <= ' ') before--
    if (text[before - 1] !== '.') return i
    i = before - 1
  }
  return -1
}

// goNames answers of(i, steps): what a chain is of, in the thing i of a file: { path, kind }, as the file at path would say
// it, or { type } of what is known of itself; null for what is not known.
//   part(i): the text of a thing     tops: Map(name -> thing)     far: Map(name -> { path, name }) of what is in others
//   spaces: Map(package -> name => path)     self(i): { name, type } of the one a method is written for
//   isLocal(i, name) says that it is a name of the function's own
export function goNames({ path, types, part, tops, far, spaces, self, isLocal }) {
  const known = new Map()
  // saidIn is what a thing says of its names: each of a kind, or the chain that was put in it.
  const saidIn = (i) => {
    if (known.has(i)) return known.get(i)
    const out = new Map()
    known.set(i, out)
    const text = part(i)
    const put = (name, said) => name === '_' || out.has(name) || out.set(name, said)
    for (const { index, 0: head, groups } of text.matchAll(EITHER)) {
      const at = index + head.length
      if (groups.names) {
        const kind = kindAt(text, at)
        for (const name of groups.names.split(/[ \t]*,[ \t]*/)) put(name, { kind })
      } else if (groups.each) put(groups.each, { steps: [...chainAt(text, at).steps, '['] })
      else put(groups.made, made(text, at))
    }
    return out
  }
  // made is what stands on the right of an equals sign: &Order{..}, new(Order), make([]Order, 3), <-orders, next.(*Order).
  // A list that others are added to, or that is copied, is still one of the same.
  const made = (text, at) => {
    const [same] = /^(?:append|slices\.\w+|maps\.Clone)\(/.exec(text.slice(at, at + 30)) ?? []
    if (same) return { steps: chainAt(text, at + same.length).steps }
    const [, sign, word] = /^([&*]?)(?:(new|make)\()?/.exec(text.slice(at, at + 12))
    if (word) return { kind: kindAt(text, at + word.length + 1) }
    if (text[at] === '[' || /^map\[/.test(text.slice(at, at + 4))) return { kind: kindAt(text, at) }
    if (text.startsWith('func(', at)) return { kind: `(${givenAt(text, closing(text, at + 4) + 1)}` }
    if (text.startsWith('<-', at)) return { steps: [...chainAt(text, at + 2).steps, '['] }
    const { steps, next, said } = chainAt(text, at + sign.length)
    if (said !== undefined) return { kind: said }
    if (text[next] === '{' && !steps.some((one) => one === '(')) return { kind: steps.filter((one) => one !== '[').join('.') }
    return { steps }
  }

  const typeOf = (one) => one && (one.type ?? (/^[A-Za-z_]/.test(one.kind) ? types.meant(one.path, one.kind) : null))
  const of = (i, steps, depth = 0) => {
    const said = (own, at) => (!own || depth > 5 ? null : own.kind !== undefined ? own.kind && { path, kind: own.kind } : own.steps.length ? of(at, own.steps, depth + 1) : null)
    const [first, ...more] = steps
    const call = more[0] === '('
    const own = self(i)
    let one = null // what the steps so far are of
    if (more[0] === '{') {
      more.shift()
      one = { path, kind: first }
    } else if (own?.name === first) one = own.type && { type: own.type }
    else if (saidIn(i).has(first)) one = said(saidIn(i).get(first), i)
    else if (isLocal(i, first)) return null
    else if (tops.has(first) && !call) one = said(saidIn(tops.get(first)).get(first), tops.get(first))
    else if (spaces.has(first)) {
      const name = more.shift()
      const at = spaces.get(first)(name)
      if (at && more.shift() === '(') one = types.meant(at, name) ? { type: types.meant(at, name) } : types.gives(at, name)
    } else if (call) {
      const at = tops.has(first) ? path : far.get(first)?.path
      more.shift()
      if (at) one = types.meant(path, first) ? { type: types.meant(path, first) } : types.gives(at, first)
    }
    while (one && more.length) {
      const step = more.shift()
      if (step === '(' || step === '[') {
        one = one.kind?.[0] === step ? { path: one.path, kind: one.kind.slice(1) } : null
        continue
      }
      // What another holds in a box of its own, atomic.Pointer[Order], it gives when it is asked.
      if (one.kind?.[0] === '@') {
        one = more.shift() === '(' ? { path: one.path, kind: one.kind.slice(1) } : null
        continue
      }
      const type = typeOf(one)
      if (!type) return null
      if (more[0] === '(' && types.all(type).has(step)) {
        more.shift()
        const { path: at, gives } = types.all(type).get(step)
        one = gives ? { path: at, kind: gives } : null
      } else one = types.field(type, step)
    }
    return one
  }
  return (i, steps) => (steps.length ? typeOf(of(i, steps)) : null)
}
