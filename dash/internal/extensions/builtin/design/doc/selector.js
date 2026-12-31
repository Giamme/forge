// selector.js: what a selector of a stylesheet says: of which elements, by which classes, in which state. What a thing
// wears is found by it (dress.js), and what the rules of a component say of its copies (home.js, variants.js).

// ---- names, and what is escaped in them

// While a selector is read, what is escaped in a name, .md\:flex or .w-1\/2, stands as one letter of no alphabet. So a name
// ends where it ends, and what only looks like a state or a bracket is part of it.
const OWN = 0xe000
const ESCAPED = /\\(?:([0-9a-f]{1,6})[ \t\n\r\f]?|([^\n]))/gi
const HIDDEN = /[\ue000-\uf7ff]/g
const LETTER = '[\\w\\u0080-\\uffff-]' // of a name
const letterOf = (hex) => (parseInt(hex, 16) && parseInt(hex, 16) <= 0x10ffff ? parseInt(hex, 16) : 0xfffd)
const hidden = (code) => (code < 0x1800 ? String.fromCharCode(OWN + code) : String.fromCodePoint(code))
const shown = (letter) => String.fromCharCode(letter.charCodeAt(0) - OWN)
const escaped = (letter) => (/[a-z_\u0080-\uffff-]/i.test(letter) ? letter : letter < ' ' || /[\d\s]/.test(letter) ? `\\${letter.charCodeAt(0).toString(16)} ` : `\\${letter}`)

export const masked = (selector) => (selector.includes('\\') ? selector.replace(ESCAPED, (_, hex, letter) => hidden(hex ? letterOf(hex) : letter.charCodeAt(0))) : selector)
export const unmasked = (selector) => selector.replace(HIDDEN, (letter) => escaped(shown(letter)))
const nameIn = (text) => text.replace(HIDDEN, shown)

// classText is a class as a selector says it: .md\:flex for md:flex.
export const classText = (name) => `.${name.replace(/^(-?)(\d)/, (_, dash, digit) => `${dash}\\3${digit} `).replace(/(\\3\d )|[^\w\u0080-\uffff-]/g, (letter, digit) => digit ?? escaped(letter)).replace(/^-$/, '\\-')}`
// isPlainName says that a class needs no escape: a name as a person gives one.
export const isPlainName = (name) => /^-?[_a-zA-Z][\w-]*$/.test(name)

// A class that says how something looks is no name for it, as utilities have it.
export const isLook = (name) => /[:[\]/.]/.test(name) || LOOK.test(name)
const LOOK = /^(-?[mp][xytrbl]?|text|font|bg|flex|grid|block|inline|hidden|static|relative|absolute|sticky|truncate|uppercase|italic|underline|rounded|border|shadow|ring|gap|items|justify|self|space|leading|tracking|min|max|size|w|h|z|top|left|right|bottom|inset|opacity|transition|duration|ease|cursor|select|overflow|object|col|row|order|grow|shrink|sr|is|has|pointer-events|no-underline|isolate|whitespace|outline|scroll|break|align|place|tabular-nums|antialiased|animate|appearance|resize|origin|scale|rotate|translate|skew|blur|brightness|backdrop|fill|stroke|divide|decoration|visible|invisible|float|aspect|columns|basis|peer|touch|snap|caret)(-|$)/

// ---- the pieces of a selector

// What passes, or is only drawn with an element: its states, and the parts that no tag stands for.
const STATES = 'hover|active|focus|focus-visible|focus-within|target|visited|checked|indeterminate|disabled|placeholder-shown|autofill|valid|invalid|user-valid|user-invalid|in-range|out-of-range|open|popover-open|modal|fullscreen|before|after|first-line|first-letter'
const PASSING = new RegExp(`::[\\w-]+(\\([^()]*\\))?|:(${STATES})(?!${LETTER}|\\()|\\[(aria-|data-|open|disabled|hidden|checked)[^\\]]*\\]`, 'g')
export const DRAWN = /::|:(before|after|first-line|first-letter)(?![\w(\u0080-\uffff-])/
const PIECE = /"[^"]*"|'[^']*'|[()[\]]|\s*[>+~]\s*|\s+|[^"'()[\]>+~\s]+/g
const CLASS = new RegExp(`\\.(-?[_a-zA-Z\\u0080-\\uffff]${LETTER}*|--${LETTER}*)`, 'g')
const CLASS_OR_QUOTED = new RegExp(`\\[[^\\]]*\\]|${CLASS.source}`, 'g')
const NAMED = new RegExp(`[.#]${LETTER}`)
const HELD = new RegExp(`:where\\(\\.(${LETTER}+), \\.\\1 \\*\\)`)
const OF_OTHERS = /^:(not|is|where|has)\(/

const cutUp = (text) => {
  const list = ['']
  let depth = 0
  for (const [piece] of text.trim().matchAll(PIECE)) {
    if (!depth && /^\s*[>+~]?\s*$/.test(piece)) list.push(piece, '')
    else list[list.length - 1] += piece
    if (/^[([]$/.test(piece)) depth++
    else if (/^[)\]]$/.test(piece)) depth--
  }
  return list
}
// compounds cuts a selector where it goes from one element to the next: .card > b is '.card', ' > ' and 'b'.
export const compounds = (selector) => cutUp(masked(selector)).map(unmasked)

// simples cuts what is said of one element into its words, each with the brackets that it opens: a:not(.b).c is 'a', ':not(.b)'
// and '.c'.
function simples(compound) {
  const list = []
  let depth = 0
  for (const [piece] of compound.matchAll(/"[^"]*"|'[^']*'|[([]|[)\]]|::?|[.#&*]|[^"'()[\].#&*:]+/g)) {
    const isNew = !depth && (piece === '[' || /^(::?|[.#&*])$/.test(piece) || !list.length || /^[[&*]|[)\]]$/.test(list.at(-1)))
    if (isNew) list.push(piece)
    else list[list.length - 1] += piece
    if (/^[([]$/.test(piece)) depth++
    else if (/^[)\]]$/.test(piece)) depth--
  }
  return list
}

// drawnIn takes the part apart that no tag stands for: .card::before is {base: '.card', drawn: '::before'}, drawn null for
// an element.
export function drawnIn(selector) {
  const list = cutUp(masked(selector))
  const last = list.pop()
  const at = last.search(DRAWN)
  if (at < 0) return { base: selector.trim(), drawn: null }
  return { base: unmasked([...list, last.slice(0, at) || '*'].join('')), drawn: unmasked(last.slice(at)).replace(/^:(?=[^:])/, '::') }
}

// lasting is a selector without what passes: text finds its elements at any time, and state is what is left out of
// the last of them. It is null when that is said of an element around it.
export function lasting(selector) {
  const list = cutUp(masked(selector))
  let state = ''
  const text = list.map((one, i) => {
    if (i % 2) return one
    const out = (what) => {
      if (i < list.length - 1) state = null
      else if (state !== null) state += what
      return ''
    }
    const rest = simples(one).map((word) => {
      if (word.startsWith('[')) return word.search(PASSING) ? word : out(word)
      if (!OF_OTHERS.test(word)) return word.replace(PASSING, out)
      const bare = word.replace(PASSING, '')
      if (bare === word) return word
      // Only of states, :is(:hover, :focus), or of an element that is in one, as of a group around it.
      if (!/[^\s,():]/.test(bare.replace(/:(not|is|where|has)(?=\()/g, ''))) return out(word)
      state = null
      return bare.replace(/(?<=[(,\s])(?=\s*[,)]|\s*[>+~])/g, '*')
    })
    return rest.join('') || '*'
  })
  return { text: unmasked(text.join('')), state: state && unmasked(state) }
}

// classNamed is a name as a class can have it, for an element with a tag: none begins with a number.
export const classNamed = (name, tag) => (/^-?\d/.test(name) ? `${tag}-${name}` : name)

// classWords are all that reads like a class in some text, such as a whole stylesheet.
export const classWords = (text) => [...masked(text).matchAll(CLASS)].map(([, name]) => nameIn(name))
const unquoted = (selector) => masked(selector).replace(/\[[^\]]*\]/g, '')
// classesIn are the classes that a selector names, as an element wears them.
export const classesIn = (selector) => classWords(unquoted(selector))
export const isNamed = (selector) => NAMED.test(unquoted(selector))
export const isTag = (selector) => /(^|[\s>+~])[a-z]/i.test(unquoted(selector).replace(/:[\w-]+(\([^()]*\))?/g, ''))

// renamed is a selector after some of its classes got other names; one that got none, null, is gone from it.
export const renamed = (selector, names) =>
  unmasked(masked(selector).replace(CLASS_OR_QUOTED, (whole, name) => {
    const to = name && names.has(nameIn(name)) ? names.get(nameIn(name)) : undefined
    return to === undefined ? whole : to === null ? '' : classText(to)
  }))

// around gives the selectors of a rule's parts (dressing). One that names tags alone is held to what is in an element with
// a class, scope, and weighs as little as before.
export const around = (parts, scope) => parts.map(({ text, named }) => (named ? text : `:where(${classText(scope)}) ${text}`)).join(', ')

// held is one selector that a component's page says, as components.css has it, which every page reads. One that names a
// class of the component's alone (isOurs) stays; any other finds only what is in the component, by its class mark, and
// weighs what it did.
export function held(part, mark, isOurs) {
  if (classesIn(masked(part).replace(/:not\([^()]*\)/g, '')).some(isOurs)) return part
  const list = cutUp(masked(part))
  const last = list.at(-1)
  const drawn = last.search(DRAWN)
  const at = drawn < 0 ? last.length : drawn
  const own = classText(mark)
  return `${unmasked(list.slice(0, -1).join('') + last.slice(0, at))}:where(${own}, ${own} *)${unmasked(last.slice(at))}`
}
// holder is the class that a selector is held to so, null for none.
export function holder(selector) {
  const [, name] = HELD.exec(masked(selector)) ?? []
  return name === undefined ? null : nameIn(name)
}

// stateIn is the state that a selector asks for, as a person picks one: hover, focus or active; null for none.
export const stateIn = (selector) => /:(hover|active|focus)(-visible)?(?![\w(\u0080-\uffff-])/.exec(unquoted(selector).replace(/:not\([^()]*\)/g, ''))?.[1] ?? null

// isGround says that a selector is for a page itself, and not for what stands on it.
export const isGround = (part) => /^(html|body|:root)(?![\w-])[^\s>+~]*$/.test(masked(part).trim())
