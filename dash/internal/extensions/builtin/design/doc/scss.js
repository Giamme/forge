// scss.js: the variables of a Sass file as tokens: $accent: #2f5fd0; and $space: (small: 8px, large: 16px);. What only Sass can
// count is told, and left out.
import * as css from './css.js'

const VARIABLE = /(^|[;{}\n])\s*\$([\w-]+)\s*:\s*/g
const named = (word) => word.replace(/_/g, '-').replace(/["']/g, '').trim().replace(/[^\w-]+/g, '-')

// endOf is where a value ends: at the ; behind it, over what stands in brackets and quotes.
function endOf(text, from) {
  let depth = 0
  for (let i = from; i < text.length; i++) {
    const sign = text[i]
    if (sign === '"' || sign === "'") {
      for (i++; i < text.length && text[i] !== sign; i++) if (text[i] === '\\') i++
    } else if (sign === '(') depth++
    else if (sign === ')') depth--
    else if (sign === ';' && depth <= 0) return i
    else if (sign === '\n' && depth <= 0 && /^\s*(\$|@|}|\n|$)/.test(text.slice(i + 1))) return i // the form without semicolons
  }
  return text.length
}

// fromScss reads them: {tokens, problems}, as compare (bringing.js) takes them.
export function fromScss(text) {
  const bare = text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, (word, before = '') => before + ' '.repeat(word.length - before.length))
  const tokens = new Map()
  const problems = []
  const add = (name, value) => {
    // One that is a sum, or that Sass counts, needs Sass.
    const said = value.replace(/#\{\s*(\$[\w-]+)\s*\}/g, '$1').replace(/\$([\w-]+)/g, (_, word) => `var(--${named(word)})`)
    const counts = /(^|[^\w-])(map-get|map\.get|darken|lighten|rgba|mix|percentage|math\.\w+|color\.\w+|adjust-color|scale-color|transparentize|fade-out|if)\(/.exec(said)
    const isCount = counts && !(counts[2] === 'rgba' && !/var\(/.test(said))
    if (isCount || /\s[*+/]\s|\s-\s/.test(said.replace(/calc\([^;]*\)|\([^()]*\)/g, ''))) problems.push({ where: `$${name}`, text: `is ${value}, which only Sass can count` })
    else if (css.isValue(said)) tokens.set(`--${named(name)}`, { name: `--${named(name)}`, value: said, about: null, outdated: null, instead: null, modes: {} })
  }
  const all = (name, value) => {
    const inside = /^\(([\s\S]*)\)$/.exec(value.trim())?.[1]
    const pairs = inside === undefined ? [] : css.split(inside).filter((part) => part.trim())
    if (!pairs.length || !pairs.every((part) => /^\s*("[^"]*"|'[^']*'|[\w-]+)\s*:/.test(part))) return add(name, value.trim())
    return pairs.forEach((part) => {
      const at = part.indexOf(':')
      const key = named(part.slice(0, at))
      all(/^default$/i.test(key) ? name : `${name}-${key}`, part.slice(at + 1).trim())
    })
  }
  for (const found of bare.matchAll(VARIABLE)) {
    const from = found.index + found[0].length
    all(found[2], bare.slice(from, endOf(bare, from)).replace(/!(default|global)\b/g, '').trim())
  }
  return { tokens: [...tokens.values()], problems }
}
