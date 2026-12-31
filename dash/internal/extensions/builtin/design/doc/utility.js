// utility.js: the classes that a page's stylesheets have: what each says, and when. On a page that is dressed by utility classes,
// as Tailwind makes them, a class says one small thing of whatever wears it, p-6 the space within: such a rule is nobody's own,
// and another one of its kind says another amount (wearing.js).
import { slug } from './board.js'
import { layersOf, sayersOf } from './cascade.js'
import * as css from './css.js'
import { classesIn, classText, compounds, isPlainName } from './selector.js'

// What a name of such a class says that it is about, by the words before its amount: p-4 is a padding.
const ABOUT = [
  [/^p[xytrblse]?$/, /^padding/],
  [/^m[xytrblse]?$/, /^margin/],
  [/^(w|h|size|min-w|max-w|min-h|max-h)$/, /(width|height)$/],
  [/^(gap|gap-[xy]|space-[xy])$/, /(gap|^margin.*)$/],
  [/^(top|right|bottom|left|start|end|inset|inset-[xy])$/, /^(top|right|bottom|left|inset.*)$/],
  [/^(text|font|leading|tracking|line-clamp)$/, /^(font.*|color|line-height|letter-spacing|text-align|-webkit-line-clamp)$/],
  [/^(bg|from|via|to)(-[a-z]+)?$/, /^background/],
  [/^(border|divide|outline|ring)(-[a-z]+)*$/, /^(border|outline|box-shadow)/],
  [/^rounded(-[a-z]+)?$/, /radius$/],
  [/^(shadow|opacity|z|order|blur)$/, /^(box-shadow|opacity|z-index|order|filter)$/],
  [/^(flex|grow|shrink|basis|grid-cols|grid-rows|col-span|row-span|col|row)$/, /^(flex.*|grid.*)$/],
  [/^(items|justify|self|content|place)(-[a-z]+)?$/, /^(align|justify|place)-/],
  [/^(overflow|overflow-[xy]|object|cursor|select|whitespace|pointer-events)$/, /^(overflow.*|object-fit|cursor|user-select|white-space|pointer-events)$/],
]
const FEW = { names: 8, kinds: 4, share: 0.3, words: 3 }

// aboutOf is the kind of thing that a class says by its name and its words alike; null where its name is a name.
function aboutOf(name, decls) {
  const plain = name.replace(/^(?:[^:[\]]+:)+/, '').replace(/^!|!$/g, '').replace(/^-/, '')
  if (plain !== name && !isPlainName(name)) return 'when'
  if (decls.some((decl) => decl.value === plain) || /^(hidden|truncate|absolute|relative|uppercase|italic|underline)$/.test(plain)) return 'word'
  // An amount may be several words, as in text-muted-foreground.
  for (let stem = plain.replace(/-?(\[.*\]|[^-]*)$/, ''); stem; stem = stem.replace(/-?[^-]*$/, '')) {
    const found = ABOUT.findIndex(([is, about]) => is.test(stem) && decls.some((decl) => about.test(decl.name)))
    if (found >= 0) return found
  }
  return null
}

// closes says that no bracket in a text shuts one before it.
const closes = (text) => {
  let depth = 0
  return [...text].every((letter) => (depth += (letter === '(') - (letter === ')')) >= 0)
}

// worn says of a selector which class it is that wears what a rule says, and when it does: .md\:p-4 of md:p-4 has the word & for
// it. null for a rule for more than one thing.
function worn({ parts }) {
  if (parts.length !== 1) return null
  const [{ text, drawn }] = parts
  // A compiler may have put all of it in one bracket, :is(:where(.group):hover .x).
  const whole = /^:is\((.*)\)$/s.exec(text.trim())?.[1]
  const inner = whole && closes(whole) && css.split(whole).length === 1 ? whole : text
  const [name] = classesIn(compounds(inner).at(-1).replace(/:(is|where|not|has)\(.*\)/, ''))
  return name === undefined ? null : { name, drawn, as: text.replace(classText(name), '&') }
}

// ofSheet are the classes of one sheet, by their names: {name, says: [{item, n, when, decls, longs}], isUtility}. when is all that
// has to be so for its words to hold, as one text, with the layer that they stand in left out; longs are they as single
// properties, {name: value}, without what only such classes tell each other. asides are classes that those ask for around them.
const known = new WeakMap()
function ofSheet(items) {
  let found = known.get(items)
  if (found) return found
  found = new Map()
  for (const sayer of sayersOf(items)) {
    const decls = sayer.item.items.filter((item) => item.kind === 'decl')
    const one = decls.length ? worn(sayer) : null
    if (!one) continue
    const { name } = one
    if (!found.has(name)) found.set(name, { name, says: [] })
    const plain = decls.filter((decl) => !decl.name.startsWith('--'))
    const when = JSON.stringify([one.as, ...sayer.around.filter((at) => at.name !== 'layer').map((at) => `@${at.name} ${at.prelude}`)])
    const isLayered = sayer.around.some((at) => at.name === 'layer' && /(^|\.)utilities$/.test(at.prelude))
    found.get(name).says.push({ sayer, when, drawn: one.drawn, isLayered, decls: plain, longs: Object.assign({}, ...plain.map((decl) => css.expand(decl.name, decl.value))) })
  }
  const all = [...found.values()]
  const isSmall = ({ says }) => says.length === 1 && says[0].decls.length <= FEW.words
  const about = new Map(all.filter(isSmall).map((one) => [one, aboutOf(one.name, one.says[0].decls)]).filter(([, is]) => is !== null))
  const isDressing = about.size >= FEW.names && about.size >= all.length * FEW.share && new Set(about.values()).size >= FEW.kinds
  for (const one of all) one.isUtility = one.says.every(({ isLayered }) => isLayered) || (isDressing && (about.has(one) || (isSmall(one) && !isPlainName(one.name))))
  // Such a class may hang on one around it, group or peer, which says nothing itself, and is no name for what wears it.
  const around = (sayer) => (found.get(worn(sayer)?.name)?.isUtility ? classesIn(sayer.selector) : [])
  found.asides = new Set(sayersOf(items).flatMap(around).filter((name) => !found.has(name)))
  known.set(items, found)
  return found
}
const isNoName = (all, name) => !!all.get(name)?.isUtility || all.asides.has(name)

// isUtility says that what a rule of a sheet says is for whatever wears its class.
export const isUtility = (sheet, sayer) => {
  const name = worn(sayer)?.name
  return name !== undefined && !!ofSheet(sheet.items).get(name)?.isUtility
}

// catalogue are the classes that the sheets of a page have, by their names: {name, says, isUtility}. Each of says knows how strong
// it is, {rank, order, n, weight}, and the sheet that it stands in.
const listed = new WeakMap()
export function catalogue(view) {
  const { sheets } = view
  if (listed.has(sheets)) return listed.get(sheets)
  const all = new Map()
  all.asides = new Set()
  const turns = layersOf(sheets, { width: view.width, height: view.height, ...view.port, scheme: view.scheme })
  sheets.forEach((sheet, order) => {
    const its = ofSheet(sheet.items)
    for (const name of its.asides) all.asides.add(name)
    for (const { name, says, isUtility: is } of its.values()) {
      const had = all.get(name)
      const more = says.map((one) => ({ ...one, sheet, order, near: Infinity, n: one.sayer.n, weight: one.sayer.parts[0].weight, rank: turns.of(sheet, one.sayer.around).rank }))
      all.set(name, { name, says: [...(had?.says ?? []), ...more], isUtility: is && (had?.isUtility ?? true) })
    }
  })
  listed.set(sheets, all)
  return all
}

// ---- those of one kind

// kindOf says what a class is about: which properties it sets, and when. Two of one kind take each other's place.
const kindOf = ({ says }) => says.map(({ when, longs }) => `${when} ${Object.keys(longs).sort()}`).sort().join('|')
const inTurn = new Intl.Collator('en', { numeric: true }).compare
// stemOf is the name of a class without its amount: p- of p-4.
export const stemOf = (name) => name.replace(/-?(\[.*\]|[^-]*)$/, '')

// alikes are the classes of the same kind as one, by their names, itself among them: p-2, p-4 and p-6, but px-4 is another.
export function alikes(view, name) {
  const all = catalogue(view)
  const one = all.get(name)
  if (!one) return []
  const kind = kindOf(one)
  const those = [...all.values()].filter((other) => other.isUtility === one.isUtility && kindOf(other) === kind).map((other) => other.name)
  return those.sort((a, b) => (stemOf(b) === stemOf(name)) - (stemOf(a) === stemOf(name)) || inTurn(a, b))
}

// offered are the classes to take, by what somebody has typed of a name: those of one kind with like first, then those that begin
// with it, then those that have it somewhere, or say it.
export function offered(view, words, { like = null, worn: has = [], most = 60 } = {}) {
  const all = catalogue(view)
  const typed = words.trim().toLowerCase()
  const kin = like ? alikes(view, like).filter((name) => name !== like) : []
  const rest = [...all.keys()].filter((name) => !has.includes(name) && !kin.includes(name)).sort(inTurn)
  const places = [(name) => name.toLowerCase().startsWith(typed), (name) => name.toLowerCase().includes(typed), (name) => typed.length > 2 && saysOf(all.get(name)).toLowerCase().includes(typed)]
  const found = typed && typed !== like?.toLowerCase() ? places.flatMap((isIt) => [...kin, ...rest].filter(isIt)) : [...kin, ...(like ? [] : rest)]
  return [...new Set(found)].slice(0, most).map((name) => ({ name, isKin: kin.includes(name), one: all.get(name) }))
}

// saysOf is what a class says, as one line; shows gives a value as it comes out.
export function saysOf(one, shows = (value) => value) {
  const [first, ...more] = one.says
  const words = first.decls.length ? first.decls.map((decl) => `${decl.name}: ${shows(decl.value)}`).join('; ') : 'only for other classes'
  return more.length ? `${words}, and ${more.length} more` : words
}

// nameFor is a class of an element that says what it is, for one of its own to be named after: no utility, and one that needs no
// escape; null for none.
export const nameFor = (view, names) => names.find((name) => isPlainName(name) && !(view && isNoName(catalogue(view), name))) ?? null
// wordFor is a name for something, unless it is that only by a utility class that it wears, as mt-4 for one with a margin: then it
// goes by its tag.
export const wordFor = (view, names, tag, word) => (names.some((name) => isNoName(catalogue(view), name) && [name, slug(name, 24)].includes(word)) ? tag : word)

// isMark says that a class can stand for one thing alone: a name as a person gives one, and no utility of a sheet of the board.
export function isMark(from, name) {
  const board = from.board ?? from
  return isPlainName(name) && ![...board.texts.keys()].some((path) => path.endsWith('.css') && isNoName(ofSheet(board.sheet(path)?.items ?? []), name))
}
