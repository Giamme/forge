// tokensstudio.js: what the plugin Tokens Studio writes, said in the design tokens format (dtcg.js). Its tokens have a value and a
// type without the $, their lengths are words, some of them sums, and a file holds sets of tokens.
import { isObject } from './dtcgvalues.js'

const isTheirs = (node) => isObject(node) && 'value' in node && 'type' in node && !('$value' in node)
const holds = (node, depth = 0) => isObject(node) && depth < 12 && (isTheirs(node) || Object.values(node).some((kid) => holds(kid, depth + 1)))
export const isStudio = (tree) => holds(tree)

const LENGTHS = /^(spacing|sizing|dimension|borderRadius|borderWidth|fontSizes?|letterSpacing|paragraphSpacing|paragraphIndent)$/
const REFS = /\{[^{}]+\}/
const WEIGHT = { regular: 'regular', 'semi-bold': 'semi-bold', semibold: 'semi-bold', 'demi-bold': 'demi-bold', extrabold: 'extra-bold', extralight: 'extra-light', italic: 'regular' }

// length is a word for a length: 16, 16px, {space.base} or {space.base} * 2.
function length(value) {
  const text = String(value).trim()
  if (/^\{[^{}]+\}$/.test(text)) return text
  if (REFS.test(text)) return `calc(${text})`
  const [, n, unit] = /^([+-]?[\d.]+)(px|rem)?$/.exec(text) ?? []
  return n === undefined ? text : { value: Number(n), unit: unit ?? 'px' }
}
const weight = (value) => {
  const word = String(value).trim().toLowerCase().replace(/\s+italic$/, '').replace(/\s+/g, '-')
  return /^\d+$/.test(word) ? Number(word) : REFS.test(String(value)) ? value : (WEIGHT[word] ?? word)
}
const share = (value) => (/^[\d.]+%$/.test(String(value).trim()) ? parseFloat(value) / 100 : /^[\d.]+$/.test(String(value).trim()) ? Number(value) : value)

const typography = (value) => {
  if (!isObject(value)) return value
  const { fontFamily, fontWeight, fontSize, lineHeight, letterSpacing } = value
  // A spacing in percent is of the size, which the format has no word for.
  const spaced = letterSpacing === undefined || /%$/.test(letterSpacing) ? { value: 0, unit: 'px' } : length(letterSpacing)
  return { fontFamily, fontSize: length(fontSize), ...(fontWeight !== undefined && { fontWeight: weight(fontWeight) }), letterSpacing: spaced, ...(lineHeight !== undefined && !/^auto$/i.test(lineHeight) && { lineHeight: /px$/.test(lineHeight) ? length(lineHeight) : share(lineHeight) }) }
}
const shadow = ({ x = 0, y = 0, blur = 0, spread = 0, color, type }) => ({ offsetX: length(x), offsetY: length(y), blur: length(blur), spread: length(spread), color, ...(type === 'innerShadow' && { inset: true }) })

// said is a token of theirs as the format has it, null for one of a type that has no place in a sheet of CSS.
function said({ value, type, description }) {
  const about = description ? { $description: String(description) } : {}
  const as = ($type, $value) => ({ $type, $value, ...about })
  if (type === 'color') return as('color', value)
  if (LENGTHS.test(type)) return as('dimension', length(value))
  if (/^(fontFamilies|fontFamily|text)$/.test(type)) return as('fontFamily', REFS.test(value) ? value : String(value).split(',').map((one) => one.trim().replace(/^["']|["']$/g, '')))
  if (/^fontWeights?$/.test(type)) return as('fontWeight', weight(value))
  if (/^(lineHeights?|opacity|number|other)$/.test(type)) {
    const n = /px$/.test(value) ? length(value) : share(value)
    return isObject(n) ? as('dimension', n) : typeof n === 'number' || REFS.test(n) ? as('number', n) : null
  }
  if (type === 'boxShadow') return as('shadow', isObject(value) ? shadow(value) : Array.isArray(value) ? value.map(shadow) : value)
  if (type === 'typography') return as('typography', typography(value))
  if (type === 'border') return as('border', isObject(value) ? { ...value, width: length(value.width) } : value)
  return null
}

function through(node, path, tell) {
  if (!isObject(node)) return node
  if (isTheirs(node)) {
    const made = said(node)
    if (!made) tell(path.join('.'), `is of the type ${node.type}, which has no place in a sheet of tokens`)
    return made
  }
  const kids = Object.entries(node).filter(([key]) => !key.startsWith('$')).map(([key, kid]) => [key, through(kid, [...path, key], tell)])
  return Object.fromEntries(kids.filter(([, kid]) => isObject(kid)))
}

// studioSets are the sets of such a file, each as a file of the format: [{name, tree}]. A token of one set is called without the
// name of the set by those of all others.
export function studioSets(tree, tell) {
  const order = Array.isArray(tree.$metadata?.tokenSetOrder) ? tree.$metadata.tokenSetOrder.filter((name) => isObject(tree[name])) : null
  if (!order?.length) return [{ name: 'tokens', tree: through(tree, [], tell) }]
  return order.map((name) => ({ name, tree: through(tree[name], [], tell) }))
}
