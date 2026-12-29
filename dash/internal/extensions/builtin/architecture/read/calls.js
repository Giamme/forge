// calls.js: what each function of a file uses: others beside it, what other files define, addresses it calls, messages
// it sends, tables it reads and writes, systems outside. What a name in it stands for the file's own imports say, as the
// scan has led them to their files (resolve.js), and the types its variables are given.
import { blank, linesOf } from './bare.js'
import { WORDS } from './lang/defines.js'
import { closing } from './lang/each.js'
import { chainAt, goNames, headOf } from './lang/gotypes.js'
import { plain } from './lang/ruby.js'
import { languageOf } from './languages.js'
import { baseOf, dirOf } from './resolve.js'
import { tableKey } from './wires.js'

// A function calls those of its own class without a word before them.
const BARE = new Set(['java', 'kt', 'scala', 'groovy', 'cs', 'razor', 'swift', 'rb', 'cpp', 'objc', 'dart', 'ex'])
const SCRIPT = new Set(['ts', 'js', 'vue', 'svelte', 'astro'])
const SELF = /^(this|self|cls|super|static|parent|Self|base|\$this|\$self)$/
// What a language says itself, and may stand before a bracket.
const THEIRS = new Set([...WORDS, ...'this self cls super static parent Self base nameof sizeof default defer go select range func fn def class struct enum interface public private protected const let var val import export package use mod impl where begin rescue ensure unless until end then yield require include extend raise print echo isset empty unset list array void int string bool true false null nil None True False'.split(' ')])
// And what one says after a dot: later.await, Order.class.
const INNER = new Set(['await', 'class', 'this', 'super', 'self', 'static', 'default', 'new', 'base', 'Self'])
const LINES = 20
const BOXES = new Set(['class', 'type'])
// order->total asks order for its total in these; elsewhere the arrow begins what a function does, order -> total(order).
const ARROWS = new Set(['php', 'c', 'cpp', 'objc', 'pl'])
// A page of these is written in another language where it says more than how it looks.
const WITHIN = { erb: 'rb', haml: 'rb', slim: 'rb', blade: 'php' }
const speechOf = (language) => WITHIN[language] ?? language
// What is asked of a model of Rails and gives one of it, or many that are asked as it is: Order.where(open: true).first.
const SAME = /^(?:new|all|find|find_(?:by|sole_by|or_create_by|or_initialize_by)|create|create_or_find_by|build|first|last|take|sole|where|not|order|reorder|rewhere|includes|preload|eager_load|joins|left_(?:outer_)?joins|references|limit|offset|distinct|unscoped|unscope|lock|instance)!?$/
// What is made only to be handed on is run there: dispatch(new SendReceipt(order)).
const HANDED = /\b(?:dispatch|enqueue|publish|emit|send|execute|handle|event|schedule|queue|push|run)\w*\(\s*new\s+$/i
export const RANK = { call: 4, new: 4, http: 3, sent: 3, late: 3, name: 1, mark: 0, type: 0 }

// lastOf is what a class is called with no word of what it stands in: Line of Shop.Order::Line.
export const lastOf = (name) => name && /[^.:]*$/.exec(name)[0]

// packageIn is the name that a line of Go's imports gives a package: store in import "shop/internal/store".
export function packageIn(row) {
  const [, own, path] = /^\s*(?:import\s+)?(?:([\w.]+)\s+)?"([^"]+)"/.exec(row) ?? []
  return path && (own ?? path.replace(/\/v\d+$/, '').split('/').pop().replace(/^go-|[.-]go$/g, ''))
}

// speechless is the code with what stands in quotes blanked out, each letter in its place; what a text fills in while
// the program runs, `${...}`, is code.
function speechless(text, language) {
  if (language === 'rb') return plain(text)
  if (language === 'rs') return text.replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\.|[^'\\\n])'/g, blank)
  if (language === 'sql') return text.replace(/'(?:[^'\n]|'')*'/g, blank)
  if (language === 'hs') return text.replace(/"(?:\\.|[^"\\\n])*"/g, blank)
  if (language === 'go') return text.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`[^`]*`/g, blank)
  return text.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`/g, (said) => (said[0] === '`' && SCRIPT.has(language) ? said.replace(/\$\{([^{}]*)\}|[^\n]/g, (one, code) => (code === undefined ? ' ' : `  ${code} `)) : blank(said)))
}

// muteOf is that of a file, once for each.
const muteOf = (inside, language) => (inside.mute ??= speechless(inside.text, language))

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
    for (const m of text.matchAll(/(?:^|[;}\s])(?:import|export)\s+(?:type\s+)?([\w$\s{},*]+?)\s*\bfrom\s*['"]/g)) {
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

// broughtAs says where a name of a file is from: { line, name }, the line of the import that brings it and what it is
// called there, or '*' where it stands for all of that file; undefined when no import says so.
export function broughtAs(one, name) {
  if (!one.brought) {
    const lines = linesOf(one.text)
    one.brought = new Map([...bindings(one.text, one.language, lines.at)].flatMap(([line, pairs]) => pairs.map(([there, here]) => [here, { line, name: there }])))
  }
  return one.brought.get(name)
}

// calledHere are the names that a file has for what another one calls so, that name first. given: what its file gives as
// its own goes by any name.
export function calledHere(one, name, given = false) {
  broughtAs(one, name)
  return [name, ...[...one.brought].filter(([here, { name: there }]) => here !== name && (there === name || (given && there === 'default'))).map(([here]) => here)]
}

// aliases are the other names a language's imports give to what they bring: use a::b as c.
const aliases = (text) => new Map([...text.matchAll(/^[ \t]*(?:pub\s+)?(?:use|import|using)\b[^;\n]*/gm)].flatMap(([line]) => [...line.matchAll(/(\w+)\s+as\s+(\w+)/g)].map(([, name, here]) => [here, name])))

// SAID is a type after a colon, out of what it is wrapped in: Option<Arc<OrderStore>>, &mut dyn OrderStore.
const SAID = new RegExp(
  [
    String.raw`(?<!:):(?!:)\s*`,
    String.raw`(?:(?:readonly|mut|dyn|impl|any|some|lateinit|\w+::)\s*|&(?:'\w+\s*)?|\*`,
    String.raw`|(?:Option|Arc|Rc|Box|RefCell|Mutex|RwLock|Entity|WeakEntity|Optional|Annotated|Lazy|Provider|Readonly|Promise|Partial|Ref|Signal|std::\w+)\s*[<[]\s*)*`,
    String.raw`((?:\w+(?:\.|::))*[A-Z]\w*)(?![\w[]|\s*\[\s*\])`,
  ].join(''),
  'g',
)
// nameBefore is the name that ends before a place: orders in orders?: OrderStore.
function nameBefore(text, end) {
  const blank = (i) => text[i] === ' ' || text[i] === '\n' || text[i] === '\t' || text[i] === '\r'
  let to = end
  while (to > 0 && blank(to - 1)) to--
  if (text[to - 1] === '?' || text[to - 1] === '!') to--
  while (to > 0 && blank(to - 1)) to--
  let from = to
  while (from > 0 && /[\w$]/.test(text[from - 1])) from--
  return text.slice(from, to)
}

// What a function called so gives is asked for things of its own: const cart = useCart(), then cart.clear().
const GIVES = /^use[A-Z]/
// givenBy are the names, or the lists of names in brackets, that such functions fill in a script: [name, function].
function* givenBy(text) {
  for (const m of text.matchAll(/(?:([\w$]+)|\{([^{}]*)\})\s*(?::[^={}]*)?=\s*(?:\w+\(\s*)?(use[A-Z][\w$]*)\s*(?:<[^>()\n]*>)?\(/g)) {
    // useStore().selection is not what useStore gives.
    const end = closing(text, m.index + m[0].length - 1)
    if (end > 0 && !/^\s*\)?\s*(?:\??\.|\[|\()/.test(text.slice(end + 1, end + 40))) yield [m[1], m[2], m[3]]
  }
}
// typed are the variables, fields and arguments that are said to be of a type the file knows: Map(name -> type). This is
// how one finds out what orders.save(order) calls.
function typed(inside, isType, language) {
  const out = new Map()
  for (const [name, type] of (inside.pairs ??= saysOf(muteOf(inside, language), language, inside.text))) if (!out.has(name) && isType(type)) out.set(name, type)
  return out
}
// Where the type stands before the name, OrderStore orders, and where after it without a colon, orders *OrderStore.
const BEFORE = new Set(['java', 'groovy', 'cs', 'razor', 'php', 'cpp', 'c', 'objc', 'dart', 'proto', 'graphql'])
// classOf is the class of Ruby that goes by a name: OrderLine by order_line.
const classOf = (name) => name.split('_').map((word) => word.slice(0, 1).toUpperCase() + word.slice(1)).join('')
// givesOwn says whether all that is asked of a class of Ruby from a place on gives one of its own, or many.
function givesOwn(text, from) {
  let to = from
  for (let next; (next = /^\s*&?\.\s*([a-z_]\w*[!?]?)(\()?/.exec(text.slice(to, to + 160))); ) {
    if (!SAME.test(next[1])) return false
    to += next[0].length
    if (next[2]) to = closing(text, to - 1) + 1 || text.length
  }
  return to > from
}
// saysOf is all that a text says of its names: [[name, type]], once for each file. A list of them is none: what it is
// asked for is not theirs. In Go the package is part of the name, store.OrderStore, as many have a type of the same one.
function saysOf(text, language, whole) {
  const out = []
  const put = (name, type) => {
    const last = language === 'go' || language === 'rb' ? type : lastOf(type)
    if (name && name !== last) out.push([name, last])
  }
  if (language === 'rb') {
    // order = Order.where(open: true).first, pay = PayOrder.new(order); what is asked of one of these gives another.
    for (const { index, 0: said, 1: name, 2: type } of text.matchAll(/(?<![\w.])([a-z_]\w*)\s*(?:\|\||&&)?=\s*(?:::)?((?:[A-Z]\w*::)*[A-Z]\w*)(?=\s*\.\s*[a-z_])/g)) if (givesOwn(text, index + said.length)) put(name, type)
    // belongs_to :payer, class_name: 'Shop::Person'
    for (const [, name, rest] of whole.matchAll(/^[ \t]*(?:belongs_to|has_one|embedded_in|embeds_one)[ \t(]+:(\w+)((?:[^\n]*,[ \t]*\n)*[^\n]*)/gm)) put(name, /\bclass_name(?::|\s*=>)\s*['"]([\w:]+)['"]/.exec(rest)?.[1] ?? classOf(name))
    return out
  }
  // orders: OrderStore, orders?: OrderStore, orders: &mut OrderStore. It is looked for by its colon: there are far fewer
  // of those than words.
  for (const { index, 1: type } of text.matchAll(SAID)) put(nameBefore(text, index), type)
  // OrderStore orders;  OrderStore $orders,  final OrderStore<X> orders)
  if (BEFORE.has(language)) for (const [, type, name] of text.matchAll(/\b([A-Z]\w*)(?:<[^<>;()\n]*(?:<[^<>\n]*>)?[^<>;()\n]*>)?[?&*]*\s+[*&]*\$?([a-z_]\w*)\s*(?=[;=,){])/g)) put(name, type)
  // @inject OrderStore Orders, on a page of Razor
  if (language === 'razor') for (const [, type, name] of text.matchAll(/^[ \t]*@inject\s+((?:\w+\.)*\w+)(?:<[^\n]*>)?\s+(\w+)/gm)) put(name, type)
  // orders *store.OrderStore in Go, and Orders *store.OrderStore on a line of a struct
  if (language === 'go') {
    for (const [, name, type] of text.matchAll(/\b([a-z_]\w*)\s+\*?((?:\w+\.)?[A-Z]\w*)\b(?=[\s,){]|$)/gm)) put(name, type)
    for (const [, name, type] of text.matchAll(/^\t+([A-Z]\w*)[ \t]+\*?((?:\w+\.)?[A-Z]\w*)[ \t]*$/gm)) put(name, type)
  }
  // orders = new OrderStore(..), OrderStore(..), OrderStore{..}, OrderStore::new(..), store.NewOrderStore(..): there are
  // fewer of that sign than of words, too.
  const before = (index) => {
    const end = text[index - 1] === ':' ? index - 1 : index
    return /[!?=<>]/.test(text[end - 1] ?? '') ? '' : nameBefore(text, end)
  }
  for (const { index, 1: type } of text.matchAll(/=\s*(?:await\s+|&\s*)?(?:new\s+)?(?:[\w$]+(?:\.|::))*?(?:New)?([A-Z][\w$]*)\s*(?:<[^>()\n]*>)?(?:\(|\{|::\w+|\.(?:new|create|getInstance|builder|build|instance|shared)\b)/g)) put(before(index), type)
  if (SCRIPT.has(language)) for (const [name, , from] of givenBy(text)) if (name) put(name, from)
  // order = Order.find(id): what a type gives under its own name is one of it.
  for (const { index, 1: type } of text.matchAll(/=\s*(?:await\s+)?([A-Z]\w*)(?:\.|::|->)\w+/g)) {
    const name = before(index)
    if (name.replace(/[_$]/g, '').toLowerCase() === type.toLowerCase()) put(name, type)
  }
  return out
}

// wordsOf are the names in the code, one after the other: { name, index, of, over, sign, how, tag, leads }. of and sign
// are the name before it and what joins the two, orders and . in orders.save, over is that name with those before it in
// turn, { name, over }; how says if it is called, made or only named; tag is a tag of a page, and leads is said of a name
// when what comes after it, .save(, is called.
// known(name) says of a name that is a word of some language too, match or print, that it is one of the file's. Only what
// stands between two places of the text is gone through.
function* wordsOf(text, language, known, from, to) {
  const marks = language === 'rb' || language === 'ex' // save! and paid? are names there
  const [asks, joining] = ARROWS.has(language)
    ? [/(?:(?<!\.)\.|::|->|\\)(?=\s*$)/, /^\s*(?:\([^()]{0,60}\)|\[[^[\]]{0,40}\])?[?!]*\s*(?:\.|::|->|\\)\s*$/]
    : [/(?:(?<!\.)\.|::|\\)(?=\s*$)/, /^\s*(?:\([^()]{0,60}\)|\[[^[\]]{0,40}\])?[?!&]*\s*(?:\.|::|\\)\s*$/]
  let last = null
  const ofMade = new Map() // what is asked of one that was only just made, by its place: new AddNote(order)->execute()
  // In Ruby AddNote.new(order).execute, and Order.find(id).pay!; what stands in the brackets is no part of it.
  const goesOn = (of, end) => {
    const open = /^\s*\(/.exec(text.slice(end, end + 20))?.[0].length
    const to = open ? closing(text, end + open - 1) + 1 : end
    const next = to && /^\s*&?\.\s*(?=[a-z_])/.exec(text.slice(to, to + 120))
    if (next) ofMade.set(to + next[0].length, of)
  }
  // Ruby's Order::Line is one word: which one it is the scan has found out.
  const words = language === 'rb' ? /(?:(?<![\w:)\]])::)?(?:[A-Z]\w*::)*[A-Za-z_]\w*[?!]?/g : /[A-Za-z_$][\w$]*[?!]?/g
  words.lastIndex = from
  for (let match = words.exec(text); match && match.index < to; match = words.exec(text)) {
    let [name] = match
    const { index } = match
    if (/[?!]$/.test(name) && (!marks || text[index + name.length] === '=')) name = name.slice(0, -1)
    const end = index + name.length
    const before = last
    const had = text.slice(Math.max(0, index - 40), index)
    const sign = asks.exec(had)?.[0]
    // orders.save, orders?.save and all(orders)[0].save: of is empty where no one name stands before it.
    const joins = sign && before && index - before.end < 80 && joining.test(text.slice(before.end, index))
    const [of, over] = ofMade.has(index) ? [ofMade.get(index), null] : joins ? [before.name, before] : ['', null]
    // A variable of PHP is never a function of the same name.
    const variable = language === 'php' && name[0] === '$' && name !== '$this'
    last = { name: variable ? name.slice(1) : name, end, over }
    if (variable) continue
    // The end of a tag says again what its beginning said.
    if (/<\/$/.test(had)) continue
    // Service.new.call(order) in Ruby makes one, and what comes next is still asked of it.
    if (language === 'rb' && sign === '.' && /^(?:::)?[A-Z]/.test(of) && SAME.test(name)) goesOn(of, end)
    if (language === 'rb' && name === 'new' && of) {
      last = { name: of, end, over: null }
      yield { name: of, index, of: '', over: null, sign: undefined, how: 'new', tag: false, leads: false }
      continue
    }
    const rest = text.slice(end, end + 200)
    const next = /^\s*(?:(?:::)?<[^<>()\n;]{0,80}(?:<[^<>()\n;]{0,60}>[^<>()\n;]{0,40})*>)?\s*(\(|\{)?/.exec(rest)[1]
    // What is asked of something may be called as a word of another language: router.get('/new', orders.begin).
    if (THEIRS.has(name) && !(sign && (next === '(' || !INNER.has(name))) && !known(name)) continue
    const made = /\bnew\s+$/.test(had)
    // :index is the word for a method, and no call of it.
    const symbol = marks && /(?<!:):$/.test(had)
    const tag = SCRIPT.has(language) && /(?:^|[^\w$)\]])<$/.test(had) && /^[A-Z]/.test(name)
    // Ruby asks without brackets too: Order.recent, order.pay!
    const called = next === '(' || tag || (language === 'rb' && sign === '.' && /^[a-z_]/.test(name) && !/^\s*(?:\|\||&&|[-+*/])?=(?![=~>])/.test(rest))
    // Order{ID: id} makes one, in Go and in Rust.
    const filled = next === '{' && /^[A-Z]/.test(name) && (language === 'go' || (language === 'rs' && !/(?:impl|for|struct|enum|trait|mod|union)\s+$|->\s*$/.test(had)))
    if (next === '(' && (made || (!sign && /^[A-Z][a-z]/.test(name)))) {
      const to = closing(text, end + rest.indexOf('('))
      const [all, asked] = (to > 0 && /^\)*\s*(?:\?\.|\.|\?->|->)\s*(\w+)\s*\(/.exec(text.slice(to + 1, to + 120))) || []
      if (asked) ofMade.set(to + 1 + all.length - /\w+\s*\($/.exec(all)[0].length, name)
    }
    // orders: list names what is given, not what is used.
    if (!sign && !called && !filled && !made && /^\s*:(?!:)/.test(rest) && /[{,(]\s*$/.test(had)) continue
    yield { name, index, of, over, sign, how: made ? (HANDED.test(had) ? 'call' : 'new') : called ? 'call' : filled ? 'new' : 'name', tag, symbol, leads: (language === 'rb' ? /^\s*&?\.\s*[a-z_]/ : /^[?!]*\s*(?:\.|::|->)\s*[\w$]+\s*(?:<[^<>()\n]*>)?\s*[({]/).test(rest) }
  }
}

// localsOf are the names a function gives to its own: what it is handed, and what it keeps in between.
function localsOf(one, said) {
  const own = new Set()
  for (const [, name] of (one.sign ?? '').matchAll(/(?:^|[(,])\s*(?:\*{1,2}|&|\.{3})?(?:[\w<>[\].?*&$]+\s+[*&$]?)?([\w$]+)\s*(?=[:,)=?]|$)/g)) own.add(name.replace(/^\$/, ''))
  for (const m of said.matchAll(/\b(?:const|let|var|val|auto|my|local|for)\s+(?:mut\s+)?\(?([\w$]+)|\{([\w$\s,:]+)\}\s*=(?![=>])|^\s*([a-z_]\w*)(?:\s*,\s*(\w+))*\s*:?=(?![=>])|\(([\w$\s,]*)\)\s*=>|(?<![\w$])([\w$]+)\s*=>|\bfor\s+(\w+)(?:\s*,\s*(\w+))?\s+in\b|\|([\w\s,&]+)\|/gm)) {
    for (const words of m.slice(1)) for (const name of words?.match(/[\w$]+/g) ?? []) own.add(name)
  }
  return own
}

// typeIn says what a field, a variable or an argument of a file is: the name of a type.
export function typeIn(inside, written, name) {
  const language = speechOf(written)
  const type = keptOf(inside, language).get(name)
  if (language === 'rb') return lastOf(type)
  // A property of C# has a large first letter: public IOrderQueries Queries { get; }.
  return type ?? (language === 'cs' ? new RegExp(String.raw`\b([A-Z]\w*)(?:<[^<>;()\n]*>)?\??\s+${name}\s*(?:\{|=|;)`).exec(muteOf(inside, language))?.[1] : undefined)
}

// typesIn are the types of all that a file keeps in a field or is handed: Set of their names, without their package.
export function typesIn(inside, written) {
  const language = speechOf(written)
  const text = language === 'cs' ? muteOf(inside, language) : ''
  const own = language === 'cs' ? [...text.matchAll(/\b([A-Z]\w*)(?:<[^<>;()\n]*>)?\??\s+[A-Z]\w*\s*(?:\{|=|;)/g)].map(([, type]) => type) : []
  return new Set([...[...keptOf(inside, language).values()].map(lastOf), ...own])
}
// keptOf are the types of the names in a file, once for each file.
const keptOf = (inside, language) => (inside.kept ??= typed(inside, (one) => /^(?:\w+\.)?[A-Z]/.test(one) || GIVES.test(one), language))
// takenIn are the names a script takes out of what such a function gives, const { add, clear: empty } = useCart():
// Map(name here -> [name there, function]).
function takenIn(text) {
  const out = new Map()
  for (const [, names, from] of givenBy(text)) {
    for (const one of names?.split(',') ?? []) {
      const [, there, here = there] = /^\s*([\w$]+)\s*(?::\s*([\w$]+))?/.exec(one) ?? []
      if (there) out.set(here, [there, from])
    }
  }
  return out
}

// usesOf answers for each thing of a file what it uses: a list for each, in the order of its lines, of
//   { own, name }      the place in the list of another thing of the file, with a name where that class is asked for
//                      something that is not written in it
//   { path, name, of } what another file defines, of being the class it belongs to when that is known; with a field, it
//                      belongs to what that field of the class holds, which the other file says (typeIn); opts.Store is
//                      a field of what the field opts holds
//   { system } { table, verb }
// with { line, lines, times, how, hows }: the first line and up to twenty of them, and call, new, name (it is only named),
// mark (it stands before it, @Get()), type, late, http, sent, the strongest of all and that of each line; answered and
// text say where an address or a message is answered and what it is.
//   links: those of the scan that leave the file, [{to, at: [[line, kind, names]]}]; facts: of all files
//   wired: what wires.js knows of the file, as wiredOf has it
//   types: those of all Go code (types.js)
// Each list is worked out when it is asked for: who follows a call into a large file asks for one of its hundreds.
export function usesOf(said) {
  let read = null
  let left = said.inside.things.length
  const out = Array(left)
  const is = (i, value) => Object.defineProperty(out, i, { value, configurable: true, enumerable: true, writable: true })
  for (let i = 0; i < out.length; i++) {
    const get = () => {
      const uses = (read ??= readerOf(said))(i)
      if (!--left) read = null
      return is(i, uses)[i]
    }
    Object.defineProperty(out, i, { get, configurable: true, enumerable: true })
  }
  return out
}
// readerOf knows what the names of a file stand for, and answers what one of its things uses: (place) => [use].
function readerOf({ path, inside, links, facts, wired = {}, types: gone }) {
  const { things, through } = inside
  const language = speechOf(languageOf(path))
  const text = muteOf(inside, language)
  const starts = [0]
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts.push(at + 1)
  const { at: lineAt } = linesOf(text)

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
  if (language === 'rb') {
    // How a class of Ruby is called here, Order::Line in Shop, the scan has led to its file: ::Order::Line stands for
    // that, also where this file has a Line of its own. By its last word it goes where no more is said: belongs_to :line.
    const wholes = (to) => facts.get(to)?.says ?? []
    for (const { to, at } of links) {
      for (const [, , [said] = []] of at) {
        // Limits::MAX is something in Limits.
        let name = said
        while (name && !wholes(to).some((whole) => whole === name || whole.endsWith(`::${name}`))) name = name.slice(0, Math.max(0, name.lastIndexOf('::')))
        if (name) know(`::${name}`, to, lastOf(name))
      }
    }
    for (const { to } of links) for (const whole of wholes(to)) know(lastOf(whole), to)
    // A helper goes by its own name.
    for (const { to, at } of links) for (const [, , names] of at) for (const name of names ?? []) if (/^[a-z_]/.test(name)) know(name, to)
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
      if (language === 'rb' || (language === 'go' && kind !== 'near')) continue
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
      const own = packageIn(inside.text.slice(starts[line - 1], starts[line]))
      if (!own) continue
      spaces.set(own, (name) => names.get(name))
      for (const [name, to] of names) far.set(`${own}.${name}`, { path: to, name })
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
      if (language === 'rb' && one.kind === 'class' && !tops.has(lastOf(name))) tops.set(lastOf(name), i)
    }
  })
  // The one class of a file goes by its name too: its members stand for it.
  const whole = language === 'rb' ? lastOf(through?.name) : through?.name.split('.').pop()
  // The same for those of its own: Order::Line is Line in class Shop::Order.
  const spoken = new Map()
  if (language === 'rb') {
    const own = things.filter(({ over, kind }) => over < 0 && kind === 'class').map(({ name }) => [through ? `${through.name}::${name}` : name, lastOf(name)])
    for (const [full, last] of through ? [[through.name, whole], ...own] : own) full.split(/\.|::/).forEach((_, n, words) => spoken.set(words.slice(n).join('::'), last))
  }
  const meant = (name) => (language !== 'rb' || !name ? name : far.has(`::${name}`) ? `::${name}` : (spoken.get(name) ?? name))
  const isType = (said, name = meant(said)) => far.has(name) || tops.has(name) || name === whole
  const types = typed(inside, isType, language)
  // By the habit of Ruby order and current_order are an Order, where the file knows one.
  const habits = new Map()
  const habit = (name) => {
    if (language !== 'rb' || !/^[a-z_]/.test(name)) return undefined
    if (!habits.has(name)) habits.set(name, meant(name.split('_').map((_, i, words) => classOf(words.slice(i).join('_'))).find((one) => one && isType(one))))
    return habits.get(name)
  }
  const typeOf = (name) => meant(types.get(name))
  const boxOf = (i) => (things[i].over >= 0 ? things[i].over : through ? -1 : null)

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
  // The parts of the text that are its own, by the places where they begin and end.
  const parts = things.map(() => [])
  for (let line = 1, i; line <= starts.length; line++) {
    if ((i = owner[line]) < 0) continue
    const end = starts[line] ?? text.length
    if (owner[line - 1] === i) parts[i].at(-1)[1] = end
    else parts[i].push([starts[line - 1], end])
  }

  const out = [] // a thing's uses by their keys, while they are looked for
  const take = (i, key, use, line, said) => {
    // What stands before it, @Authenticated(), says something of it and is not what it does.
    const how = line < things[i].line && !things[i].only ? 'mark' : said
    const had = out[i].get(key)
    if (!had) out[i].set(key, { ...use, line, times: 1, how, lines: [line], hows: [how] })
    else {
      had.times++
      const same = had.lines.at(-1) === line
      if (same && RANK[how] > RANK[had.hows.at(-1)]) had.hows.splice(-1, 1, how)
      if (!same && had.lines.length < LINES) {
        had.lines.push(line)
        had.hows.push(how)
      }
      if (RANK[how] > RANK[had.how]) had.how = how
    }
  }
  const toOwn = (i, own, line, how) => own !== undefined && own !== i && things[own].over !== i && take(i, `own ${own}`, { own }, line, how)
  const toFar = (i, found, line, how, name = found.name, of = '') => take(i, `far ${found.path} ${of} ${name}`, { path: found.path, name, ...(of && { of }) }, line, how)

  // inGo leads to a method of a type of Go, in whatever file of its folder it stands, and also where it has it of another.
  const inGo = (i, type, name, line, how) => {
    const found = gone.all(type).get(name)
    if (!found?.type) return
    const at = found.over ? found.over.path : found.path
    const box = found.type.name
    if (at !== path) toFar(i, { path: at, name }, line, how, name, box)
    else if (found.over && box !== whole) take(i, `own ${tops.get(box)} ${name}`, { own: tops.get(box), name }, line, how)
    else toOwn(i, mates.get(box === whole ? -1 : tops.get(box))?.get(name), line, how)
  }

  // member leads a call of something a type has: to the member beside, or to the file of the type.
  const member = (i, type, name, line, how) => {
    const own = type === whole ? -1 : tops.get(type)
    if (own !== undefined) {
      const found = mates.get(own)?.get(name)
      if (found !== undefined) return toOwn(i, found, line, how)
      if (own >= 0) {
        // sut.save(order), where the file says let sut: OrderStore, or const sut = new OrderStore().
        const held = /^values?$/.test(things[own].kind) ? typeOf(type) : undefined
        if (held) {
          toOwn(i, own, line, 'name')
          return member(i, held, name, line, how)
        }
        const found = inherit(i, things[own].bases, name, line, how)
        // What a class has from another is that one's; what is not written anywhere is still asked of it.
        const lacks = !found && how === 'call' && BOXES.has(things[own].kind)
        if (!lacks) toOwn(i, own, line, found ? 'name' : how)
        else if (own !== i && things[own].over !== i) take(i, `own ${own} ${name}`, { own, name }, line, how)
        return found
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
    if (language === 'rb') return mixed(i, bases, name, line, how)
    for (const base of bases ?? []) {
      const own = tops.get(base)
      if (own !== undefined && mates.get(own)?.has(name)) return toOwn(i, mates.get(own).get(name), line, how)
      const found = own === undefined && far.get(base)
      if (found) return how === 'call' && toFar(i, found, line, how, name, found.name)
    }
    return false
  }

  // mixed is that of Ruby, where a class has all of the modules it includes, the last one first, before what it is made
  // after: which of them holds it their files say (deep.js), so that all are told.
  const mixed = (i, bases = [], name, line, how) => {
    const all = []
    for (const base of [...bases].reverse()) {
      // A class may be made after another one of its own name, Admin::Order after Order.
      const own = tops.get(base)
      const other = own === undefined || things[own].bases === bases
      if (!other && mates.get(own)?.has(name)) return toOwn(i, mates.get(own).get(name), line, how)
      if (other && far.has(base)) all.push(far.get(base))
    }
    const last = how === 'call' && all.pop()
    if (last) take(i, `far ${last.path} ${last.name} ${name}`, { path: last.path, name, of: last.name, ...(all.length && { any: all.map((one) => ({ path: one.path, of: one.name })) }) }, line, how)
    return undefined
  }

  // field leads a call of something a field holds, s.opts.Store.Save(order), to the class of the field, in the file where
  // that is written. The first name whose type is known here says where the next ones are to be looked up.
  const field = (i, over, called, line, bases) => {
    const names = []
    for (let one = over; one; one = one.over) names.unshift(one.name)
    const self = SELF.test(names[0])
    if (!self && (tops.has(names[0]) || far.has(names[0]))) {
      // api.orders.place(to), where another file gathers in api what others hold.
      const box = SCRIPT.has(language) && !tops.has(names[0]) && far.get(names[0])
      const inner = names.slice(1).join('.')
      if (box && inner) take(i, `far ${box.path} ${names[0]}.${inner} ${called}`, { path: box.path, name: called, of: box.name === 'default' ? names[0] : box.name, field: inner }, line, 'call')
      return
    }
    const known = names.findIndex((name, at) => (at || !self) && far.has(typeOf(name) ?? habit(name)) && !GIVES.test(types.get(name)))
    // A trait of Rust holds nothing, and what the class says of a field itself is not said by the one before it.
    const before = self && language !== 'rs' && !types.has(names[1])
    const type = known >= 0 ? (typeOf(names[known]) ?? habit(names[known])) : before ? bases?.find((base) => far.has(base)) : null
    const found = type && far.get(type)
    const rest = names.slice(Math.max(known, 0) + 1).join('.')
    if (found && rest) take(i, `far ${found.path} ${rest} ${called}`, { path: found.path, name: called, of: found.name === 'default' ? type : found.name, field: rest }, line, 'call')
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
  // What a component of Vue shows asks for what it holds: its data, what it works out, its methods.
  const given = things.findIndex((one) => one.given && one.over < 0)
  // Go names what a method belongs to as it likes, and says of the rest where it takes or makes it.
  const part = (i) => text.slice(starts[things[i].line - 1], starts[things[i].end] ?? text.length)
  const self = (i) => {
    const [, name, type] = /^func\s+\(\s*(\w+)\s+\*?(\w+)/.exec(part(i)) ?? []
    return name && { name, type: gone.at(dirOf(path), type) }
  }
  const typeIs = language === 'go' && gone ? goNames({ path, types: gone, part, tops, far, spaces, self, isLocal }) : null

  const taken = SCRIPT.has(language) ? takenIn(text) : new Map()
  const known = (one) => tops.has(one) || far.has(one)
  const named = (one) => known(one) || taken.has(one)
  const word = (i, { name: said, index, of: before, over, sign, how, tag, symbol, leads }) => {
    const [name, of] = [meant(said), meant(before)]
    const line = lineAt(index)
    const box = boxOf(i)
    const mate = box === null ? undefined : mates.get(box)?.get(name)
    const bases = box === null ? [] : box >= 0 ? things[box].bases : through.bases
    if (sign) {
      if (typeIs) {
        const dot = text.lastIndexOf('.', index)
        const from = headOf(text, dot)
        const { steps } = from < 0 ? { steps: [] } : chainAt(text, from, dot)
        const at = steps.length === 1 && spaces.has(of) && !isLocal(i, of) && spaces.get(of)(name)
        const type = at || !steps.length ? null : typeIs(i, steps)
        if (at) toFar(i, { path: at, name }, line, how)
        else if (type) inGo(i, type, name, line, how)
      } else if (SELF.test(of)) {
        if (mate !== undefined) toOwn(i, mate, line, how)
        else if (how === 'call') inherit(i, bases, name, line, how)
      } else if (spaces.has(of) && !isLocal(i, of)) {
        const at = spaces.get(of)(name)
        if (at) toFar(i, { path: at, name }, line, how)
      } else {
        const known = tops.has(of) || far.has(of) || of === whole
        // What useCart gave is only asked of it where it does something: cart.clear(), not cart.lines.
        const kept = typeOf(of)
        const said = GIVES.test(kept ?? '') && (how !== 'call' || over?.over) ? undefined : kept
        const type = known && !isLocal(i, of) ? of : (said ?? (known ? of : ((how === 'call' && habit(of)) || null)))
        if (type && how !== 'name') member(i, type, name, line, how)
        // this.orders.save(order), where orders is a field of the class this one is made after; order.store.save(order),
        // where it is one of order's: its type is known where that class is written.
        else if (!type && how === 'call' && over?.over) field(i, over, name, line, bases)
        // User::name leads to a method, order.city to no more than the type.
        else if (type && mates.get(type === whole ? -1 : (tops.get(type) ?? -2))?.has(name)) member(i, type, name, line, how)
        else if (type && type !== of) tops.has(type) ? toOwn(i, tops.get(type), line, how) : far.has(type) && toFar(i, far.get(type), line, how)
        // helpers.display_name(account), where the page calls it by its name alone.
        else if (language === 'rb' && /^(?:helpers|view_context)$/.test(of) && far.has(name)) toFar(i, far.get(name), line, 'call')
        // db::insert(..) where the file of insert is known by its own name; a method that is added to a type.
        else if (far.has(name) && (sign === '::' || sign === '\\' || (added.has(name) && how === 'call'))) toFar(i, far.get(name), line, how)
      }
      return
    }
    // Limits::MAX of Ruby is something in Limits, which may stand in this class.
    if (language === 'rb' && name.lastIndexOf('::') > 0 && !known(name)) {
      const type = meant(name.slice(0, name.lastIndexOf('::')))
      if (known(type) || type === whole) member(i, type, lastOf(name), line, 'name')
      else if (mates.get(box)?.has(type)) toOwn(i, mates.get(box).get(type), line, 'name')
      return
    }
    // Its own name, where it begins.
    if (heads.get(line) === i && (things[i].name === name || things[i].names?.includes(name))) return
    if (mate !== undefined && BARE.has(language) && how !== 'new' && !isLocal(i, name) && (how === 'call' || language === 'rb' || /^[A-Z]/.test(name))) {
      toOwn(i, mate, line, language === 'rb' && !symbol ? 'call' : how)
      return
    }
    if (taken.has(name) && !known(name) && known(taken.get(name)[1]) && (how === 'call' || things[i].kind === 'markup')) {
      const [there, from] = taken.get(name)
      member(i, from, there, line, how)
      return
    }
    if (isLocal(i, name) && how !== 'new' && !tag) return
    if (things[i].kind === 'markup' && !known(name) && mates.get(given)?.has(name)) {
      toOwn(i, mates.get(given).get(name), line, how)
      return
    }
    // Vue's list of the components that it shows, components: { PayButton }, says less than their tags.
    if (things[i].given && how === 'name' && language === 'vue' && new RegExp(String.raw`<${name}(?![\w$])`).test(inside.text)) return
    // A helper of Rails is called with no brackets too, current_shop.name; f.input :title only asks for a field.
    if (language === 'rb' && /^[a-z_]/.test(name) && far.has(name)) {
      if (!symbol) toFar(i, far.get(name), line, 'call')
      return
    }
    // What stands before a dot is told by what stands after it.
    if (leads && (tops.has(name) || far.has(name) || spaces.has(name))) return
    if (tops.has(name)) toOwn(i, tops.get(name), line, how)
    else if (far.has(name)) toFar(i, far.get(name), line, how)
    else if (spaces.has(name) && (how !== 'name' || SCRIPT.has(language))) {
      const at = spaces.get(name)('default')
      if (at) toFar(i, { path: at, name: 'default' }, line, how)
    } else if (BARE.has(language) && how === 'call') inherit(i, bases, name, line, how)
  }

  // ---- what stands on a line itself

  const on = (line) => (line > 0 ? owner[line] : -1)
  const lines = (i) => {
    for (const [line, to, kind, names] of late) {
      if (on(line) !== i || [...out[i].values()].some((use) => use.path === to)) continue
      toFar(i, { path: to, name: names?.length === 1 && names[0] !== '*' ? names[0] : '' }, line, kind === 'type' ? 'type' : kind === 'name' || kind === 'near' ? 'name' : 'late')
    }
    for (const { to, line, answered, text: said, how } of wired.calls ?? []) if (on(line) === i) take(i, `${how} ${to} ${answered}`, { path: to, answered, text: said }, line, how)
    for (const { id, line, names } of wired.systems ?? []) {
      if (on(line) === i) take(i, `system ${id}`, { system: id }, line, 'call')
      if (on(line) >= 0) continue
      // An import brings a system by a name, and who says the name uses it.
      for (const [, one] of names ?? brought.get(line) ?? []) {
        const said = new RegExp(`(?<![\\w$.])${one.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
        for (const [from, to] of parts[i]) {
          said.lastIndex = from
          for (let m = said.exec(text); m && m.index < to; m = said.exec(text)) take(i, `system ${id}`, { system: id }, lineAt(m.index), 'call')
        }
      }
    }
    for (const { table, verb, line } of wired.tables ?? []) if (on(line) === i) take(i, `table ${table} ${verb}`, { table, verb }, line, 'call')
  }

  return (i) => {
    out[i] = new Map()
    for (const [from, to] of parts[i]) for (const one of wordsOf(text, language, named, from, to)) word(i, one)
    lines(i)
    const uses = [...out[i].values()].sort((a, b) => a.line - b.line)
    delete out[i]
    locals.delete(i)
    return uses
  }
}

// spread has what the wires say of a file on every line that says it, for each function to know its own: the scan keeps
// the first. first and every are what the file offers (languages.js: factsOf), as it was kept and as it is written.
export function spread(wired, first, every) {
  const lines = new Map()
  for (const [line, kind, text] of every) lines.get(`${kind} ${text}`)?.push(line) ?? lines.set(`${kind} ${text}`, [line])
  const all = (list, kind, fits = () => true) =>
    (list ?? []).flatMap((one) => {
      const own = first.filter(([line, of]) => line === one.line && of === (one.how === 'sent' ? 'send' : kind))
      const [, of, text] = own.find((said) => fits(one, said[2])) ?? own[0] ?? []
      return [...new Set([one.line, ...(lines.get(`${of} ${text}`) ?? [])])].map((line) => ({ ...one, line }))
    })
  return {
    calls: all(wired.calls, 'call'),
    systems: (wired.systems ?? []).flatMap((one) => all([one], 'call')),
    tables: all(wired.tables, 'data', ({ table, verb }, text) => text.startsWith(verb) && tableKey(text.slice(verb.length + 1).replace(/^.*::|\?$/g, '')) === table),
  }
}

// shown has the links to the pages a file shows on every line that says so, as spread has what the wires say: more than
// one of its functions may show the same. uses are all it says (languages.js: factsOf).
export function shown(links, uses) {
  const [specs, lines] = [new Map(), new Map()]
  for (const [line, spec, kind] of uses) {
    if (kind !== 'view') continue
    specs.get(line)?.push(spec) ?? specs.set(line, [spec])
    lines.get(spec)?.add(line) ?? lines.set(spec, new Set([line]))
  }
  const last = (name) => name.split('/').at(-1).replace(/^_/, '').replace(/\..*$/, '')
  return links.map((link) => {
    const more = link.at.flatMap(([line, ...how]) => {
      const all = specs.get(line) ?? []
      const own = all.length > 1 ? all.filter((spec) => spec.split('|').some((name) => last(name) === last(link.to))) : all
      return own.flatMap((spec) => [...lines.get(spec)].filter((other) => other !== line).map((other) => [other, ...how]))
    })
    return more.length ? { ...link, at: [...link.at, ...more] } : link
  })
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
