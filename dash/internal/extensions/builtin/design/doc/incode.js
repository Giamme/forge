// incode.js: a component as the project's code has it, by what components.json says of its source (contract.js): what it is called
// there, the line that imports it, and which prop says what of a copy. It is what a page that is copied as code names
// (written.js), and what the goal of a run tells (goal.js).
import { contractOf } from './contract.js'
import { propertiesOf } from './properties.js'

const wordsOf = (text) => String(text).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/([a-z\d])([A-Z])/g, '$1 $2').split(/[^A-Za-z\d]+/).filter(Boolean)
const upper = (word) => word[0].toUpperCase() + word.slice(1)
// pascal and camel are a name as code has one: OrderRow and orderRow for "order row"; '' for one with no letter.
export const pascal = (text) => wordsOf(text).map(upper).join('').replace(/^\d+/, '')
export const camel = (text) => pascal(text).replace(/^[A-Z]+(?![a-z])|^[A-Z]/, (start) => start.toLowerCase())

const NAME = /^[A-Za-z_$][\w$]*$/
export const isName = (word) => NAME.test(word)
const LINE = /^\s*import\s+(?:type\s+)?([\s\S]+?)\s+from\s+(['"])([^'"\n]+)\2/

// clauseOf reads what stands between import and from: {plain, space, named: Map(what is exported -> what it is called here)}.
function clauseOf(text) {
  const inner = /\{([\s\S]*)\}/.exec(text)
  const named = new Map((inner?.[1] ?? '').split(',').map((one) => one.trim().replace(/^type\s+/, '')).filter(Boolean).map((one) => one.split(/\s+as\s+/)).map(([out, here = out]) => [out.trim(), here.trim()]))
  const rest = (inner ? text.replace(inner[0], '') : text).split(',').map((one) => one.trim()).filter(Boolean)
  const space = rest.find((one) => one.startsWith('*'))?.replace(/^\*\s*as\s+/, '') ?? null
  return { plain: rest.find((one) => !one.startsWith('*')) ?? null, space, named }
}

// codeOf is the code that a component of a board stands for: {tag, name, how, out, from, line}. tag is how a page has it,
// <Card.Header>; name what is imported for that, as out of the module from, how being named, default or all of it; line is that
// import. null for one that nobody has said the code of.
export function codeOf(from, component) {
  const { source } = contractOf(from, component)
  if (!source.export && !source.import && !source.file) return null
  const said = LINE.exec(source.import ?? '')
  const isPlain = !said && source.import && !/\s/.test(source.import.trim())
  // A file of components of one each, as Vue's, gives the only one it has.
  const module = said?.[3] ?? (isPlain ? source.import.trim().replace(/^['"]|['"];?$/g, '') : (source.file ?? '').replace(/\.(?:[cm]?[jt]sx?)$/, '').replace(/\/index$/, ''))
  if (!module) return null
  const own = pascal(component) || 'Part'
  const asked = source.export && source.export !== 'default' ? source.export.trim() : null
  const [root, ...rest] = (asked ?? own).split('.')
  const clause = said ? clauseOf(said[1]) : null
  const made = (how, name, out = name) => (isName(name) && (how !== 'named' || isName(out)) ? { tag: [name, ...rest].join('.'), name, how, out, from: module, line: lineOf([{ how, name, out, from: module }]) } : null)
  if (clause?.named.has(root)) return made('named', clause.named.get(root), root)
  if (clause?.space) return { ...made('all', clause.space), tag: [clause.space, root, ...rest].join('.') }
  if (clause?.plain) return made('default', clause.plain)
  if (clause?.named.size && !asked) {
    const [[out, name]] = clause.named
    return made('named', name, out)
  }
  const isAlone = source.export === 'default' || (!asked && /\.(vue|svelte|astro)$/.test(module))
  return made(isAlone ? 'default' : 'named', root)
}

// lineOf is the import of one module, for all that is taken of it.
export function lineOf(all) {
  const plain = all.find(({ how }) => how === 'default')
  const space = all.find(({ how }) => how === 'all')
  const named = all.filter(({ how }) => how === 'named').map(({ name, out }) => (out === name ? name : `${out} as ${name}`)).sort()
  const clause = [plain?.name, space && `* as ${space.name}`, named.length && `{ ${named.join(', ')} }`].filter(Boolean).join(', ')
  return `import ${clause} from '${all[0].from.replace(/'/g, "\\'")}'`
}

// propFor is the prop that says what a property of a copy does (properties.js): data-kind is kind, a class is a word that is on, and
// a text is called as it is on the board.
export function propFor({ attribute, word, slot, kind, label }) {
  if (attribute) return camel(attribute.replace(/^(data|aria)-/, ''))
  if (kind === 'picture' && /^picture( \d+)?$/i.test(label)) return `src${/\d+/.exec(label)?.[0] ?? ''}`
  return camel(word ?? slot ?? label)
}

const INNER = /^(children|content|default|body|main)$/i
// innerOf is what stands between the tags of a copy in code: the only slot, or the one that is called so, else its only text.
export function innerOf(properties) {
  const slots = properties.filter(({ slot, isGone }) => slot !== undefined && !isGone)
  if (slots.length) return slots.find(({ slot }) => INNER.test(slot)) ?? (slots.length === 1 ? slots[0] : null)
  const texts = properties.filter(({ kind, attribute, isGone }) => kind === 'text' && !attribute && !isGone)
  return texts.length === 1 ? texts[0] : null
}

// propsSay lists the props of a component in a few words: kind is quiet or loud, small is on or off, title a text.
export function propsSay(from, component) {
  const properties = propertiesOf(from, component).filter(({ isGone, isShown }) => !isGone && !isShown)
  const inner = innerOf(properties)
  const either = (values) => (values.length > 1 ? `${values.slice(0, -1).join(', ')} or ${values.at(-1)}` : values[0])
  return properties.map((property) => {
    if (property === inner) return property.slot === undefined ? 'its words between the tags' : 'what is in it between the tags'
    const { kind, values, slot } = property
    const says = kind === 'choice' ? either(values) : kind === 'switch' ? 'on or off' : slot !== undefined ? 'other things' : kind === 'icon' ? 'an icon' : kind === 'picture' ? 'a picture' : 'a text'
    return `${propFor(property)} (${says})`
  })
}
