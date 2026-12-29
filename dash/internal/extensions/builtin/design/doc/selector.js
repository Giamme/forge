// selector.js: what a selector of a stylesheet says: of which elements, by which classes, in which state. What a thing
// wears is found by it (dress.js), and what the rules of a component say of its copies (home.js, variants.js).

// What passes, or is only drawn with an element: its states, and the parts that no tag stands for.
const PASSING = /::[\w-]+(\([^()]*\))?|:(hover|active|focus|focus-visible|focus-within|target|visited|checked|indeterminate|disabled|placeholder-shown|autofill|valid|invalid|user-valid|user-invalid|in-range|out-of-range|open|popover-open|modal|fullscreen|before|after|first-line|first-letter)(?![\w(-])|\[(aria-|data-|open|disabled|hidden|checked)[^\]]*\]/g
export const DRAWN = /::|:(before|after|first-line|first-letter)(?![\w(-])/
const GROUP = /:(?:not|is|where|has)\(([^()]*)\)/g
const PIECE = /\\.|"[^"]*"|'[^']*'|[()[\]]|\s*[>+~]\s*|\s+|[^\\"'()[\]>+~\s]+/g
const CLASS = /\.(-?[_a-zA-Z][\w-]*)/g

// compounds cuts a selector where it goes from one element to the next: .card > b is '.card', ' > ' and 'b'.
export function compounds(selector) {
  const list = ['']
  let depth = 0
  for (const [piece] of selector.trim().matchAll(PIECE)) {
    if (!depth && /^\s*[>+~]?\s*$/.test(piece)) list.push(piece, '')
    else list[list.length - 1] += piece
    if (/^[([]$/.test(piece)) depth++
    else if (/^[)\]]$/.test(piece)) depth--
  }
  return list
}

// lasting is a selector without what passes: text finds its elements at any time, and state is what is left out of
// the last of them. It is null when that is said of an element around it.
export function lasting(selector) {
  const list = compounds(selector)
  let state = ''
  const text = list.map((one, i) => {
    if (i % 2) return one
    const out = (what) => {
      if (i < list.length - 1) state = null
      else if (state !== null) state += what
      return ''
    }
    const rest = one.replace(GROUP, (whole, inner) => (inner.replace(PASSING, '').replace(/[\s,]/g, '') ? whole : out(whole)))
    return rest.replace(PASSING, out) || '*'
  })
  return { text: text.join(''), state }
}

// classNamed is a name as a class can have it, for an element with a tag: none begins with a number.
export const classNamed = (name, tag) => (/^-?\d/.test(name) ? `${tag}-${name}` : name)

const unquoted = (selector) => selector.replace(/\[[^\]]*\]/g, '')
export const classesIn = (selector) => [...unquoted(selector).matchAll(CLASS)].map(([, name]) => name)
export const isNamed = (selector) => /[.#][\w\\-]/.test(unquoted(selector))
export const isTag = (selector) => /(^|[\s>+~])[a-z]/i.test(unquoted(selector).replace(/:[\w-]+(\([^()]*\))?/g, ''))

// renamed is a selector after some of its classes got other names.
export const renamed = (selector, names) => selector.replace(CLASS, (whole, name) => (names.has(name) ? `.${names.get(name)}` : whole))

// around gives the selectors of a rule's parts (dressing). One that names tags alone is held to what is in an element with
// a class, scope, and weighs as little as before.
export const around = (parts, scope) => parts.map(({ text, named }) => (named ? text : `:where(.${scope}) ${text}`)).join(', ')

// held is one selector that a component's page says, as components.css has it, which every page reads. One that names a
// class of the component's alone (isOurs) stays; any other finds only what is in the component, by its class mark, and
// weighs what it did.
export function held(part, mark, isOurs) {
  if (classesIn(part.replace(/:not\([^()]*\)/g, '')).some(isOurs)) return part
  const list = compounds(part)
  const last = list.at(-1)
  const drawn = last.search(DRAWN)
  const at = drawn < 0 ? last.length : drawn
  list[list.length - 1] = `${last.slice(0, at)}:where(.${mark}, .${mark} *)${last.slice(at)}`
  return list.join('')
}

// isGround says that a selector is for a page itself, and not for what stands on it.
export const isGround = (part) => /^(html|body|:root)(?![\w-])[^\s>+~]*$/.test(part.trim())
