// dtcg.js: the tokens of a board as the design tokens format of the W3C's community group has them (2025.10), and back:
// https://www.designtokens.org/tr/2025.10/format/. What that format has no words for, a clamp() or the direction of a gradient,
// goes along under $extensions, with the nearest that it can say as the value, so that it is the same when it comes back. The
// modes of the tokens are a resolver: a file that says which others hold when.
import * as css from './css.js'
import { slug } from './board.js'
import { cssFor, howFor, isObject, kindFor, REF, toldAs } from './dtcgvalues.js'
import { SCHEME } from './modes.js'
import { isStudio, studioSets } from './tokensstudio.js'

export const VENDOR = 'io.github.giamme.forge'
export const MEDIA = 'application/design-tokens+json'
const RESOLVER = 'https://www.designtokens.org/schemas/2025.10/resolver.json'
const VERSION = '2025.10'

// ---- names

// cut takes a name apart where a dash stands alone: --text-sm--line-height is text, sm--line and height, and joins again.
const cut = (name) => name.replace(/^--/, '').split(/(?<=[^-])-(?=[^-])/)

// pathsOf gives each token its place in the groups of a file: color.blue.500, but a part that no other shares stays with the next,
// as in line-height-tight. A name that others go on from is the $root of their group.
export function pathsOf(names) {
  const top = new Map()
  for (const name of names) {
    let at = { kids: top }
    for (const part of cut(name)) at = at.kids.get(part) ?? (at.kids.set(part, { kids: new Map(), name: null }), at.kids.get(part))
    at.name = name
  }
  const paths = new Map()
  const walk = (kids, before) => {
    for (const [part, first] of kids) {
      let [node, words] = [first, part]
      while (node.name === null && node.kids.size === 1) {
        const [[next, kid]] = node.kids
        words += `-${next}`
        node = kid
      }
      if (node.name !== null) paths.set(node.name, node.kids.size ? [...before, words, '$root'] : [...before, words])
      walk(node.kids, [...before, words])
    }
  }
  walk(top, [])
  return paths
}

const kebab = (word) => word.replace(/([a-z\d])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()
// nameFor is the name of a token at a path of a file.
export const nameFor = (path) => `--${path.filter((part) => part !== '$root').map(kebab).filter(Boolean).join('-')}`

// ---- writing a file

// tokenFor is a token as a file has it: with what it is for, and under our own name what else has to come back.
function tokenFor(token, value, path, how, { isBase = true, isAlone = false, tokens }) {
  const said = toldAs(token, value, how)
  if (!said) return null
  const own = {}
  if (nameFor(path) !== token.name) own.name = token.name
  if (!how.figma && cssFor(said.type, said.value, (ref) => useIn(tokens, ref, how.refs)) !== value) Object.assign(own, { css: value }, token.fn && { fn: token.fn })
  if (token.kind === 'type') {
    for (const part of ['tracking', 'case']) if (how.token(`${token.name}-${part}`)) own[part] = how.token(`${token.name}-${part}`).value
    if (isAlone) own.alone = true
  }
  // A mode of two groups at once has no place in a resolver.
  const more = isBase ? Object.entries(token.modes ?? {}).filter(([key]) => key.includes('&')) : []
  if (more.length) own.modes = Object.fromEntries(more)
  const { outdated, instead } = token
  return {
    $type: said.type,
    $value: said.value,
    ...(isBase && token.about && { $description: token.about }),
    ...(isBase && outdated && { $deprecated: instead && how.refs.has(instead) ? String(outdated).replace(instead, how.refs.get(instead)) : outdated }),
    ...(Object.keys(own).length && !how.figma && { $extensions: { [VENDOR]: own } }),
  }
}
const useIn = (tokens, ref, refs) => {
  const name = [...refs].find(([, one]) => one === ref)?.[0]
  return tokens.list.find((token) => token.name === name)?.use ?? `var(${name})`
}

// treeOf is a file with a value for each of some tokens: {tree, left}, left being those that it has no word for.
function treeOf(entries, tokens, how, paths, { isBase = true } = {}) {
  const tree = {}
  const left = []
  for (const { token, value, isAlone } of entries) {
    const made = tokenFor(token, value, paths.get(token.name), how, { isBase, isAlone, tokens })
    if (!made) {
      left.push({ name: token.name, value, ...(token.about && { about: token.about }) })
      continue
    }
    const path = paths.get(token.name)
    let at = tree
    for (const part of path.slice(0, -1)) at = at[part] ??= {}
    at[path.at(-1)] = made
  }
  if (left.length && !how.figma) tree.$extensions = { [VENDOR]: { tokens: left } }
  return { tree, left }
}

const textOf = (tree) => `${JSON.stringify(tree, null, 2).replace(/\[\s+((?:"none"|[-\d.e]+)(?:,\s+(?:"none"|[-\d.e]+))*)\s+\]/g, (_, inside) => `[${inside.replace(/\s+/g, ' ')}]`)}\n`

// modesOf lists the modes that some tokens have, one for each file: [{group, name, key}].
function modesOf(tokens) {
  const has = (key) => tokens.list.some((token) => (key === 'dark' || key === 'light' ? token[key] !== null && token[key] !== undefined : token.modes?.[key] !== undefined))
  return [...['light', 'dark'].filter(has).map((name) => ({ group: SCHEME, name, key: name })), ...(tokens.groups ?? []).flatMap(({ id, names }) => names.map(({ name }) => ({ group: id, name, key: `${id}=${name}` })))]
}
const saidIn = (token, key) => (key === 'dark' || key === 'light' ? token[key] : token.modes?.[key]) ?? null
// A part of a text style goes with that.
const isPart = (token, tokens) => !!token.of && tokens.list.some(({ name }) => name === token.of)
// inLook is the tokens as they are in a mode.
const inLook = (tokens, key) => ({ ...tokens, list: tokens.list.map((token) => ({ ...token, value: saidIn(token, key) ?? token.value, says: null })) })
const hasBase = (token) => !token.says || token.says.some(({ key }) => key === 'base')

// toDtcg writes the tokens of a board as files: {files: [{name, text}], left}. form is one, a single file that holds the modes
// as well, files, a resolver beside a file for each mode, or figma, a file for each mode with all that Figma's variables take.
// left are the tokens that a file has no word for: it names them for who reads it, but for Figma.
export function toDtcg(tokens, { title = 'tokens', form = 'one' } = {}) {
  const list = tokens.list.filter((token) => !isPart(token, tokens))
  const name = slug(title) || 'tokens'
  if (form === 'figma') return toFigma({ ...tokens, list }, tokens, name)
  const paths = pathsOf(list.map((token) => token.name))
  const refs = new Map([...paths].map(([token, path]) => [token, `{${path.join('.')}}`]))
  const how = howFor(tokens, refs)
  const base = treeOf(list.filter(hasBase).map((token) => ({ token, value: token.value })), tokens, how, paths)
  const modes = modesOf(tokens)
  if (!modes.length) return { files: [{ name: `${name}.tokens.json`, text: textOf(base.tree) }], left: base.left.map((one) => one.name) }
  const trees = modes.map(({ group, name: mode, key }) => {
    // A text style whose spacing alone is another one in a mode says all of itself there.
    const hasPart = ({ name }) => tokens.list.some((one) => one.of === name && saidIn(one, key) !== null)
    const entries = list.flatMap((token) => (saidIn(token, key) !== null || hasPart(token) ? [{ token, value: saidIn(token, key) ?? token.value, isAlone: saidIn(token, key) === null }] : []))
    return { group, mode, file: `${group}-${slug(mode)}.tokens.json`, ...treeOf(entries, tokens, howFor(inLook(tokens, key), refs), paths, { isBase: false }) }
  })
  const source = (file, tree) => (form === 'files' ? { $ref: file } : tree)
  const modifiers = {}
  for (const { group, mode, file, tree } of trees) {
    const none = group === SCHEME ? 'light' : 'default'
    modifiers[group] ??= { contexts: { [none]: [] }, default: none }
    modifiers[group].contexts[mode] = [source(file, tree)]
  }
  const resolver = { $schema: RESOLVER, version: VERSION, name: title, sets: { base: { sources: [source('base.tokens.json', base.tree)] } }, modifiers, resolutionOrder: [{ $ref: '#/sets/base' }, ...Object.keys(modifiers).map((group) => ({ $ref: `#/modifiers/${group}` }))] }
  return {
    files: [{ name: `${name}.resolver.json`, text: textOf(resolver) }, ...(form === 'files' ? [{ name: 'base.tokens.json', text: textOf(base.tree) }, ...trees.map(({ file, tree }) => ({ name: file, text: textOf(tree) }))] : [])],
    left: [...new Set([base, ...trees].flatMap(({ left }) => left.map((one) => one.name)))],
  }
}

// Figma's variables are colours, lengths, numbers and names of typefaces, and a mode of a collection is a file with all of them.
const IN_FIGMA = /^(color|size|space|radius|length|weight|line|number|font|time|tracking)$/
function toFigma(alone, tokens, name) {
  const list = alone.list.filter(({ kind }) => IN_FIGMA.test(kind))
  const paths = pathsOf(list.map((token) => token.name))
  const refs = new Map([...paths].map(([token, path]) => [token, `{${path.join('.')}}`]))
  const modes = modesOf(tokens).filter(({ key }) => list.some((token) => saidIn(token, key) !== null))
  const light = modes.some(({ key }) => key === 'dark') ? 'light' : 'default'
  const looks = [{ file: light, key: 'light' }, ...modes.filter(({ key }) => key !== 'light').map(({ group, name: mode, key }) => ({ file: group === SCHEME ? mode : `${group}-${slug(mode)}`, key }))]
  const left = new Set(alone.list.filter((token) => !list.includes(token)).map((token) => token.name))
  const files = looks.map(({ file, key }) => {
    const look = inLook(tokens, key)
    const how = howFor(look, refs, { figma: true })
    const { tree, left: more } = treeOf(list.map((token) => ({ token: look.list.find((one) => one.name === token.name), value: saidIn(token, key) ?? token.value })), look, how, paths)
    for (const one of more) left.add(one.name)
    return { name: `${name}.${file}.tokens.json`, text: textOf(tree) }
  })
  return { files, left: [...left] }
}


// ---- reading a file

const INHERITED = Symbol('its type is that of its group')
const isToken = (node) => isObject(node) && '$value' in node
const kidsOf = (node) => Object.entries(node).filter(([key, kid]) => (key === '$root' || !key.startsWith('$')) && isObject(kid))

// pointed takes a reference to its path in the file: {a.b} and #/a/b/$value are a, b, with rest what comes behind the token.
function pointed(ref) {
  const name = REF.exec(ref)?.[1]
  if (name) return { path: name.split('.'), rest: [] }
  if (!ref.startsWith('#/')) return null
  const parts = ref.slice(2).split('/').map((part) => decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~'))
  const at = parts.indexOf('$value')
  return at < 0 ? { path: parts, rest: [] } : { path: parts.slice(0, at), rest: parts.slice(at + 1) }
}
// A token may stand for another one by a pointer alone, which a group may do too: what it points to tells them apart. settled gives
// such a token a value like others have.
function settled(tree, node = tree, way = []) {
  if (!isObject(node) || isToken(node)) return node
  if (typeof node.$ref === 'string' && !kidsOf(node).length) {
    const found = pointed(node.$ref)
    const target = found && nodeAt(tree, found.path)
    if (found?.rest.length || isToken(target) || (typeof target?.$ref === 'string' && !way.includes(node.$ref) && isToken(settled(tree, target, [...way, node.$ref])))) {
      const { $ref, ...own } = node
      return { ...own, $value: { $ref } }
    }
  }
  return way.length ? node : Object.fromEntries(Object.entries(node).map(([name, kid]) => [name, name.startsWith('$') && name !== '$root' ? kid : settled(tree, kid)]))
}
const nodeAt = (tree, path) => path.reduce((node, part) => (isObject(node) || Array.isArray(node) ? node[part] : undefined), tree)

// joined lays one tree over another: a token takes the place of another one whole, and groups go into each other.
function joined(under, over) {
  const made = { ...under }
  for (const [name, kid] of Object.entries(over)) made[name] = isObject(kid) && isObject(made[name]) && !isToken(kid) && !isToken(made[name]) && !name.startsWith('$') ? joined(made[name], kid) : kid
  return made
}

// stamped has the tokens of a group say themselves what they have from it: their type, and that they are outdated.
function stamped(node, type, outdated) {
  return Object.fromEntries(
    Object.entries(node).map(([name, kid]) => {
      if (!isObject(kid) || (name.startsWith('$') && name !== '$root')) return [name, kid]
      if (!isToken(kid)) return [name, stamped(kid, kid.$type ?? type, kid.$deprecated ?? outdated)]
      return [name, { ...(type !== undefined && { $type: type, [INHERITED]: true }), ...(outdated !== undefined && { $deprecated: outdated }), ...kid, ...(kid.$type !== undefined && { [INHERITED]: !!kid[INHERITED] }) }]
    }),
  )
}

// Tree is a file, with what its groups take from others in them. tokens are what it holds, by their path in one word.
class Tree {
  constructor(tree, tell = () => {}) {
    this.tree = settled(tree)
    this.tell = (path, text) => tell(path.join('.') || 'the file', text)
    this.done = new Map()
    this.tokens = new Map()
    this.walk(this.group([], []) ?? {}, [])
    this.names = new Map([...this.tokens].map(([key, { path, own }]) => [key, /^--[\w-]+$/.test(own.name) ? own.name : nameFor(path)]))
  }

  // group is one of its groups with all that it takes from another: way are those that are on their way to this one.
  group(path, way) {
    const key = path.join('\u0000')
    if (this.done.has(key)) return this.done.get(key)
    const node = nodeAt(this.tree, path)
    if (!isObject(node)) return null
    const from = node.$extends ?? node.$ref
    let taken = {}
    if (typeof from === 'string') {
      const target = pointed(from)?.path
      const isRound = target && (way.includes(target.join('\u0000')) || target.every((part, i) => part === path[i]))
      const other = target && !isRound && !isToken(nodeAt(this.tree, target)) ? this.group(target, [...way, key]) : null
      if (other) taken = other
      else this.tell(path, isRound ? `takes from ${from}, which leads back to it` : `takes from ${from}, which is no group of the file`)
    }
    const own = {}
    for (const [name, kid] of Object.entries(node)) own[name] = isObject(kid) && !name.startsWith('$') && !isToken(kid) ? this.group([...path, name], [...way, key]) : kid
    const whole = joined(taken, stamped(own, node.$type, node.$deprecated))
    this.done.set(key, whole)
    return whole
  }

  walk(node, path) {
    for (const [name, kid] of kidsOf(node)) {
      const here = [...path, name]
      if (!isToken(kid)) {
        this.walk(kid, here)
        continue
      }
      if (kidsOf(kid).length) this.tell(here, 'is a token and a group at once: what stands in it is left out')
      const { $type: type, $value: value, $description: about, $deprecated: outdated, $extensions: more } = kid
      this.tokens.set(here.join('.'), {
        path: here,
        type: type ?? null,
        inherited: !!kid[INHERITED],
        value,
        about: typeof about === 'string' && about.trim() ? about.trim() : null,
        outdated: outdated === false ? null : (outdated ?? null),
        own: isObject(more?.[VENDOR]) ? more[VENDOR] : {},
      })
    }
  }

  // aliasOf is the token that a value stands for, whole; typeOf the type of one, which an alias has from there.
  aliasOf(value) {
    const found = typeof value === 'string' ? pointed(value) : isObject(value) && typeof value.$ref === 'string' ? pointed(value.$ref) : null
    return found && !found.rest.length ? found.path.join('.') : null
  }
  typeOf(key, way = []) {
    const token = this.tokens.get(key)
    if (!token || way.includes(key)) return null
    const alias = this.aliasOf(token.value)
    return (alias && (token.inherited || token.type === null) && this.typeOf(alias, [...way, key])) || token.type
  }
  isRound(key) {
    const way = []
    for (let one = key; this.tokens.has(one); one = this.aliasOf(this.tokens.get(one).value)) {
      if (way.includes(one)) return true
      way.push(one)
    }
    return false
  }

  // filled has the pointers in a value followed: one to a whole token is its name, one to a part of it that part.
  filled(value, way = []) {
    if (Array.isArray(value)) return value.map((one) => this.filled(one, way))
    if (!isObject(value)) return value
    if (typeof value.$ref !== 'string') return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, this.filled(one, way)]))
    if (way.includes(value.$ref)) throw new Error(`is made of itself, by ${value.$ref}`)
    const found = pointed(value.$ref)
    const token = this.tokens.get(found?.path.join('.'))
    if (token && !found.rest.length) return `{${found.path.join('.')}}`
    const part = token && nodeAt(this.filled(token.value, [...way, value.$ref]), found.rest)
    if (part === undefined) throw new Error(`names ${value.$ref}, which is not there`)
    return part
  }

  // ref is what CSS says for a token of the file.
  ref = (word) => {
    const key = pointed(word)?.path.join('.')
    if (this.tokens.has(key)) return `var(${this.names.get(key)})`
    throw new Error(`names ${word}, which is ${key && nodeAt(this.tree, key.split('.')) ? 'a group and no token' : 'not there'}`)
  }
}

const plain = { about: null, outdated: null, instead: null }

// leftIn are the tokens that a file could only name (treeOf): a Map of name -> {value, about}.
const leftIn = (trees) => new Map(trees.flatMap((tree) => tree.$extensions?.[VENDOR]?.tokens ?? []).flatMap(({ name, value, about = null }) => (/^--[\w-]+$/.test(name) && css.isValue(String(value)) ? [[name, { value: String(value), about }]] : [])))

// read gives the tokens of a file as CSS says them: a Map of name -> {name, value, about, outdated, instead, modes}. What it
// cannot read, it tells.
function read(file, tell, left = leftIn([file])) {
  const tree = new Tree(file, tell)
  const list = new Map()
  for (const [key, token] of tree.tokens) {
    const name = tree.names.get(key)
    try {
      if (!/^--[\w-]*[A-Za-z0-9]/.test(name)) throw new Error('has no name that CSS could have')
      if (tree.isRound(key)) throw new Error('is made of itself')
      if (list.has(name)) throw new Error(`would be ${name}, as another one is already`)
      const alias = tree.aliasOf(token.value)
      const type = tree.typeOf(key)
      const raw = alias ? `{${alias}}` : tree.filled(token.value)
      // Before the format was settled, its values were words of CSS.
      const isText = typeof raw === 'string' && !REF.test(raw) && (type === null || /\{/.test(raw))
      const value = isText ? raw.replace(/\{[^{}]+\}/g, tree.ref) : cssFor(type, raw, tree.ref)
      if (!css.isValue(value)) throw new Error(`would be ${value}, which is no value of CSS`)
      const why = typeof token.outdated === 'string' ? token.outdated : null
      const other = tree.names.get(/\{([^{}]+)\}/.exec(why)?.[1]) ?? null
      const outdated = why ? why.replace(/\{([^{}]+)\}/g, (word, one) => tree.names.get(one) ?? word) : token.outdated
      list.set(name, { name, value, about: token.about, outdated, instead: other ?? /--[\w-]+/.exec(why)?.[0] ?? null, modes: isObject(token.own.modes) ? token.own.modes : {}, type, raw, own: token.own })
    } catch (error) {
      tree.tell(token.path, error.message)
    }
  }
  asWritten(list, tree)
  for (const [name, one] of left) if (!list.has(name)) list.set(name, { ...plain, ...one, modes: {} })
  return new Map([...list].map(([name, { value, about, outdated, instead, modes, own }]) => [name, { name, value, about, outdated, instead, modes, ...(own?.alone && { isAlone: true }) }]))
}

// asWritten has a token say what it did before it was written into the file (own.css), as long as the file still says the
// same of it, and puts beside a text style what the shorthand of CSS has no word for.
function asWritten(list, tree) {
  const beside = (name, own) => ['tracking', 'case'].flatMap((part) => (typeof own[part] === 'string' && css.isValue(own[part]) ? [{ name: `${name}-${part}`, value: own[part] }] : []))
  const said = [...list.values()].map(({ name, type, value, own }) => ({ name, value: typeof own.css === 'string' ? own.css : value, kind: kindFor(type), fn: own.fn }))
  const refs = new Map([...tree.names].map(([key, name]) => [name, `{${key}}`]))
  const how = howFor({ list: [...said, ...[...list.values()].flatMap(({ name, own }) => beside(name, own))] }, refs)
  for (const token of [...list.values()]) {
    const { name, type, raw, own } = token
    const before = type === null ? null : toldAs({ name, kind: kindFor(type), fn: own.fn }, typeof own.css === 'string' ? own.css : token.value, how)
    const isSame = before?.type === type && JSON.stringify(sorted(before.value)) === JSON.stringify(sorted(raw))
    if (isSame && typeof own.css === 'string' && css.isValue(own.css)) token.value = own.css
    if (type !== 'typography' || REF.test(raw)) continue
    const spacing = raw.letterSpacing
    const parts = isSame ? beside(name, own) : spacing && spacing.value !== 0 ? [{ name: `${name}-tracking`, value: cssFor('dimension', spacing, tree.ref) }] : []
    for (const part of parts) if (!list.has(part.name)) list.set(part.name, { ...part, ...plain, modes: {}, type: null, own: {} })
  }
}
const sorted = (value) => (Array.isArray(value) ? value.map(sorted) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().filter((key) => key !== 'hex').map((key) => [key, sorted(value[key])])) : value)

// ---- a resolver

const SCHEMES = /^(scheme|theme|mode|color-scheme|colour-scheme|appearance)$/
// modeOf is a context of a modifier as a mode of the board's: dark, or density=compact.
function modeOf(modifier, context) {
  const [group, name] = [modifier, context].map(kebab)
  return SCHEMES.test(group) && /^(dark|light)$/.test(name) ? name : `${group}=${name}`
}

function readResolver(file, others, tell) {
  // sourceOf is what a source of a set or a context stands for: some tokens, or, with a set, several.
  const sourceOf = (source, where, way = []) => {
    if (!isObject(source) || typeof source.$ref !== 'string') return isObject(source) ? [source] : []
    const { $ref: ref, ...own } = source
    if (way.includes(ref)) return tell(where, `is made of itself, by ${ref}`), []
    if (/^#\/(modifiers|resolutionOrder)\//.test(ref)) return tell(where, `names ${ref}, which only the resolution order may`), []
    if (/^[a-z][a-z+.-]*:\/\//i.test(ref)) return tell(where, `names ${ref}: nothing is fetched, so bring that file too`), []
    const [path, inside = ''] = ref.split('#')
    const from = path ? others.find(({ name }) => name === path) ?? others.find(({ name }) => name.split('/').at(-1) === path.split('/').at(-1)) : { tree: file }
    if (!from) return tell(where, `names ${path}, which is not among the files: bring it too`), []
    const parts = inside.split('/').filter(Boolean).map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    const node = nodeAt(from.tree, parts)
    if (!isObject(node)) return tell(where, `names ${ref}, which is not there`), []
    if (Array.isArray(node.sources)) return node.sources.flatMap((one) => sourceOf(one, where, [...way, ref]))
    return [{ ...node, ...own }]
  }
  const taken = new Set()
  const order = (Array.isArray(file.resolutionOrder) ? file.resolutionOrder : []).flatMap((item) => {
    const [, kind, called] = /^#\/(sets|modifiers)\/(.+)$/.exec(item?.$ref ?? '') ?? []
    const one = kind ? { ...file[kind]?.[called], name: called, type: kind === 'sets' ? 'set' : 'modifier' } : item
    if (!one?.name || !/^(set|modifier)$/.test(one.type) || (kind && !file[kind]?.[called])) return tell('resolutionOrder', kind ? `names ${item.$ref}, which is not there` : 'has something without a name or a type'), []
    if (taken.has(one.name)) return tell('resolutionOrder', `has ${one.name} twice`), []
    taken.add(one.name)
    if (one.type === 'set') return [{ name: one.name, sources: (one.sources ?? []).flatMap((source) => sourceOf(source, one.name)) }]
    const contexts = Object.entries(one.contexts ?? {}).map(([context, sources]) => [context, [sources ?? []].flat().flatMap((source) => sourceOf(source, `${one.name}, ${context}`))])
    if (!contexts.length) return tell(one.name, 'has no contexts'), []
    if (one.default !== undefined && !contexts.some(([context]) => context === one.default)) tell(one.name, `begins with ${one.default}, which is none of its contexts`)
    const first = (contexts.find(([context]) => context === one.default) ?? contexts.find(([context]) => /^(default|light|base)$/i.test(context)) ?? contexts[0])[0]
    return [{ name: one.name, contexts: new Map(contexts), first }]
  })
  // sourcesFor are the files as they hold where one modifier has another context than the one it begins with.
  const sourcesFor = (name = null, context = null) => order.flatMap((one) => one.sources ?? one.contexts.get(one.name === name ? context : one.first))
  const base = read(sourcesFor().reduce(joined, {}), tell, leftIn(sourcesFor()))
  for (const { name, contexts, first } of order.filter((one) => one.contexts)) {
    for (const [context, sources] of contexts) if (context !== first) inMode(base, modeOf(name, context), sources, sourcesFor(name, context).reduce(joined, {}), tell)
  }
  return base
}

// inMode puts what some sources say into tokens as a mode of theirs; whole is all that holds then.
function inMode(base, key, sources, whole, tell) {
  const left = leftIn(sources)
  const own = new Set(new Tree(sources.reduce(joined, {})).names.values())
  const say = (name, token) => {
    const there = base.get(name) ?? { ...plain, ...token, name, value: null, modes: {} }
    base.set(name, { ...there, modes: { ...there.modes, [key]: token.value } })
  }
  for (const token of read(whole, tell, left).values()) {
    const { name, value, isAlone } = token
    const of = name.replace(/-(tracking|case)$/, '')
    if (left.has(name)) say(name, left.get(name))
    else if (own.has(name) ? !isAlone : own.has(of) && base.get(name)?.value !== value) say(name, token)
  }
}

// ---- files that somebody brings

// readJson reads one also where somebody wrote words in it, or a comma too many.
function readJson(text, name) {
  try {
    return JSON.parse(text)
  } catch (error) {
    const bare = text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (word) => (word.startsWith('"') ? word : '')).replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (word) => (word === ',' ? '' : word))
    try {
      return JSON.parse(bare)
    } catch {
      throw new Error(`${name} does not read: ${error.message}`, { cause: error })
    }
  }
}

const PLAIN = /(^|[^a-z])(light|base|default|core|global|value|mode ?1|primitives?|tokens?)([^a-z]|$)/i
const stem = (name) => name.split('/').at(-1).replace(/(\.tokens)?(\.json|\.tokens)?$/i, '')

// fromDtcg reads files of the format, [{name, text}]: a file of tokens, a resolver with the files that it names, or several
// that are each a mode, as Figma gives them. It answers {tokens, problems}: tokens as compare (bringing.js) takes them, and
// problems, [{where, text}], what of it could not be read.
export function fromDtcg(files) {
  const problems = []
  const tell = (where, text) => problems.some((one) => one.where === where && one.text === text) || problems.push({ where, text })
  const all = files.map(({ name, text }) => ({ name, tree: readJson(text, name) }))
  const bad = all.find(({ tree }) => !isObject(tree))
  if (bad) throw new Error(`${bad.name} holds no tokens`)
  const resolver = all.find(({ tree }) => Array.isArray(tree.resolutionOrder))
  if (resolver) return { tokens: [...readResolver(resolver.tree, all.filter((one) => one !== resolver), tell).values()], problems }
  const sets = all.flatMap((one) => (isStudio(one.tree) ? studioSets(one.tree, tell) : [one]))
  const isDark = ({ name }) => /(^|[^a-z])dark([^a-z]|$)/i.test(stem(name))
  const names = (one) => new Tree(one.tree).names
  const isOf = (one, other) => {
    const [mine, theirs] = [[...names(one).values()], new Set(names(other).values())]
    return mine.filter((name) => theirs.has(name)).length > mine.length * 0.6
  }
  const [first] = [sets.find((one) => !isDark(one) && PLAIN.test(stem(one.name))) ?? sets.find((one) => !isDark(one)) ?? sets[0]]
  const modes = sets.length > 1 ? sets.filter((one) => one !== first && (isDark(one) || (!PLAIN.test(stem(one.name)) && isOf(one, first)))) : []
  const under = sets.filter((one) => !modes.includes(one)).map(({ tree }) => tree).reduce(joined, {})
  const base = read(under, tell, leftIn(sets.filter((one) => !modes.includes(one)).map(({ tree }) => tree)))
  for (const one of modes) inMode(base, isDark(one) ? 'dark' : `theme=${kebab(stem(one.name).split('.').at(-1)) || 'other'}`, [one.tree], joined(under, one.tree), tell)
  return { tokens: [...base.values()], problems }
}
