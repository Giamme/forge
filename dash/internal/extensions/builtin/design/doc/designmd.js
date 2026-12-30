// designmd.js: DESIGN.md, a design system as one page of words for a person and an AI (github.com/google-labs-code/design.md, alpha):
// its tokens stand in the YAML at the top, or in blocks of YAML between the words. Read into tokens of a board, written from one,
// and brought up to date in its place: nobody's words change.
import * as css from './css.js'
import { textStyles, writeFont } from './lettering.js'
import { pxOf } from './length.js'
import { alikeOf } from './shade.js'
import { namesIn, resolve, valueIn } from './tokens.js'
import { asText, entryOf, readYaml, textIn } from './yaml.js'

// FIRST are the first words of a token's name for each part of the file, the one for a new token first.
const FIRST = { colors: ['color-', '', 'colour-'], rounded: ['radius-', 'rounded-', ''], spacing: ['space-', 'spacing-', ''], typography: ['type-', 'text-', 'font-', ''], motion: ['motion-', 'transition-', ''] }
const PARTS = Object.keys(FIRST)
const FIELDS = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing']
const TITLES = { overview: 'Overview', colors: 'Colors', typography: 'Typography', spacing: 'Layout', rounded: 'Shapes', motion: 'Motion & Micro-interaction', components: 'Components' }

// ---- reading one

// blocksOf are the places of a file with YAML in them: the front matter, and what is fenced as yaml in the text.
function blocksOf(text) {
  const front = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?:^|\n)---[ \t]*(?:\r?\n|$)/.exec(text)
  const blocks = front ? [{ from: front[0].indexOf('\n') + 1, to: front[0].indexOf('\n') + 1 + front[1].length, isFront: true }] : []
  const past = front?.[0].length ?? 0
  for (const found of text.slice(past).matchAll(/(^|\n)(`{3,}|~{3,})(ya?ml)[ \t]*\r?\n([\s\S]*?)\n?\2[ \t]*(?=\r?\n|$)/gi)) {
    const from = past + found.index + found[1].length + found[2].length + found[3].length + /^[ \t]*\r?\n/.exec(found[0].slice(found[1].length + found[2].length + found[3].length))[0].length
    blocks.push({ from, to: from + found[4].length, isFront: false })
  }
  return blocks
}

const quotedIn = (family) => css.split(family).map((one) => (/^["']|^[\w-]+$|^var\(/.test(one.trim()) ? one.trim() : `"${one.trim()}"`)).join(', ')
const scheme = (path) => {
  const at = path.findIndex((part) => /^(light|dark)$/i.test(part))
  return at >= 0 && path.length > 1 ? { side: path[at].toLowerCase(), bare: path.toSpliced(at, 1) } : { side: null, bare: path }
}

// Page is a DESIGN.md, read: roots its blocks of YAML, and places each value of a token, [{part, path, side, name, node}].
class Page {
  constructor(text, tokens = null) {
    this.text = text
    this.problems = []
    this.tops = new Map()
    this.known = new Set(tokens?.list.map(({ name }) => name))
    this.prefers = Object.fromEntries(PARTS.map((part) => [part, this.wayOf(part, tokens)]))
    for (const block of blocksOf(text)) {
      try {
        const root = readYaml(text, block.from, block.to)
        for (const entry of root.entries) {
          if (this.tops.has(entry.key)) this.tell(entry.key, 'stands in two blocks: the first one holds')
          else this.tops.set(entry.key, { ...entry, block, indent: root.indent })
        }
      } catch (error) {
        // A block of the text may be an example of something else.
        if (block.isFront) throw error
        this.tell('a block of YAML', error.message)
      }
    }
    this.places = PARTS.flatMap((part) => this.placesIn(part, this.tops.get(part)?.value))
    const names = new Map()
    for (const place of this.places) {
      const same = names.get(`${place.side} ${place.name}`)
      if (same) this.tell(place.where, `would be ${place.name}, as ${same.where} is`)
      else names.set(`${place.side} ${place.name}`, place)
    }
    this.byWhere = new Map(this.places.map((place) => [place.where, place]))
  }
  tell(where, text) {
    this.problems.push({ where, text })
  }
  // wayOf is the first word that a board has for the tokens of a part, as --color- or none.
  wayOf(part, tokens) {
    const kind = { colors: 'color', rounded: 'radius', spacing: 'space', typography: 'type', motion: 'other' }[part]
    const own = tokens?.list.filter((token) => token.kind === kind && !token.of) ?? []
    if (!own.length) return FIRST[part][0]
    return FIRST[part].filter(Boolean).find((first) => own.filter(({ name }) => name.startsWith(`--${first}`)).length > own.length / 3) ?? (part === 'colors' ? '' : FIRST[part][0])
  }
  nameOf(part, path) {
    const words = path.map((word) => word.replace(/([a-z\d])([A-Z])/g, '$1-$2').replace(/[^\w-]+/g, '-').toLowerCase()).filter((word) => word !== 'default')
    const bare = words.join('-')
    if (!bare) return `--${FIRST[part][0].replace(/-$/, '')}`
    const could = [this.prefers[part], ...FIRST[part]].map((first) => `--${first}${bare}`)
    return could.find((name) => this.known.has(name)) ?? could[0]
  }
  placesIn(part, node, path = []) {
    if (!node) return []
    if (node.kind === 'list') return this.tell([part, ...path].join('.'), 'is a list, where names have to be'), []
    const isWhole = node.kind === 'text' || (node.kind === 'map' && path.length && ((part === 'typography' && FIELDS.some((field) => entryOf(node, field)?.kind === 'text')) || (part === 'motion' && ['duration', 'timingFunction'].some((field) => entryOf(node, field)))))
    if (isWhole) {
      if (!path.length) return []
      const { side, bare } = part === 'colors' ? scheme(path) : { side: null, bare: path }
      return [{ part, path, side, where: [part, ...path].join('.'), name: this.nameOf(part, bare), node }]
    }
    return node.entries.flatMap((entry) => this.placesIn(part, entry.value, [...path, entry.key]))
  }

  // said is a word of the file with its references as CSS has them; plain is what they come to within it.
  said(value, make = (place) => `var(${place.name})`) {
    return value.replace(/\{([^{}]+)\}/g, (word, path) => {
      const place = this.byWhere.get(path)
      if (!place) throw new Error(`names ${word}, which is not there`)
      return make(place)
    })
  }
  plain(value, depth = 0) {
    if (depth > 20) throw new Error('is made of itself')
    return this.said(value, (place) => (place.node.kind === 'text' ? this.plain(place.node.value, depth + 1) : ''))
  }

  // valueOf is what a place says, as a value of CSS, with what stands beside it.
  valueOf({ part, node }) {
    if (part === 'motion' && node.kind === 'map') {
      const [time, ease = 'ease', delay] = ['duration', 'timingFunction', 'delay'].map((field) => textIn(node, field) ?? undefined)
      if (!time) throw new Error('has no duration')
      return { value: this.said([time, ease, ...(delay && parseFloat(delay) ? [delay] : [])].join(' ')) }
    }
    if (part !== 'typography' || node.kind === 'text') return { value: this.said(node.value) }
    const [family, size, weight, line, tracking] = FIELDS.map((field) => textIn(node, field))
    if (!size || !family) throw new Error(`has no ${size ? 'fontFamily' : 'fontSize'}`)
    const lost = ['fontFeature', 'fontVariation'].filter((field) => textIn(node, field))
    return { value: this.said(writeFont({ slant: null, weight, size, line, family: quotedIn(family) })), tracking: tracking && parseFloat(tracking) ? this.said(tracking) : null, lost }
  }
}

// readDesign reads a DESIGN.md: {name, description, tokens, problems, components}. tokens are as compare (bringing.js) takes them,
// under the names that they have on a board already where its tokens are given; components are what it says of each, by its name.
export function readDesign(text, tokens = null) {
  const page = new Page(text, tokens)
  const top = (key) => page.tops.get(key)?.value
  const list = new Map()
  const lost = new Set()
  for (const place of page.places) {
    try {
      const { value, tracking = null, lost: more = [] } = page.valueOf(place)
      for (const field of more) lost.add(field)
      const pair = /^light-dark\(([\s\S]*)\)$/.exec(value)
      const [light, dark = null] = pair ? css.split(pair[1]) : [value]
      const said = place.side === 'dark' ? { value: null, dark: light } : { value: light, dark }
      for (const one of [said.value, said.dark]) if (one !== null && !css.isValue(one)) throw new Error(`would be ${one}, which is no value of CSS`)
      if (/\{/.test(value)) throw new Error('is no single value')
      const token = list.get(place.name) ?? { name: place.name, value: null, about: null, outdated: null, instead: null, modes: {} }
      if (said.value !== null) token.value = said.value
      if (said.dark !== null) token.modes.dark = said.dark
      list.set(place.name, token)
      if (tracking) list.set(`${place.name}-tracking`, { name: `${place.name}-tracking`, value: tracking, about: null, outdated: null, instead: null, modes: {} })
    } catch (error) {
      page.tell(place.where, error.message)
    }
  }
  if (lost.size) page.tell('typography', `says ${[...lost].join(' and ')}, which a text style has no word for`)
  const components = top('components')?.kind === 'map' ? Object.fromEntries(top('components').entries.map(({ key, value }) => [key, Object.fromEntries((value.entries ?? []).filter((one) => one.value.kind === 'text').map((one) => [one.key, one.value.value]))])) : {}
  // The same in the light and in the dark is no mode.
  const all = [...list.values()].map((token) => (token.modes.dark === token.value ? { ...token, modes: {} } : token.value === null ? { ...token, value: token.modes.dark, modes: {} } : token))
  return { name: top('name')?.value ?? null, description: top('description')?.value ?? null, tokens: all, problems: page.problems, components }
}

// ---- what a board says

const KINDS = { color: 'colors', radius: 'rounded', space: 'spacing' }
const lengthOf = (text) => {
  if (/^[+-]?[\d.]+(px|rem|em)$/.test(text)) return text
  if (/^[\d.]+$/.test(text)) return Number(text) ? text : '0px'
  const px = pxOf(text)
  return px === null ? null : `${px}px`
}
const isMove = (value) => /^[\d.]+m?s(\s|$)/.test(value) && css.split(value, ' ').length <= 3

// boardSays are the tokens of a board that such a file has a place for: {name, part, key, light, dark, fields}. key is what it is
// called in the file, and fields the parts of a text style or a movement.
function boardSays(tokens) {
  const list = []
  const isIn = (name) => tokens.list.some((token) => token.name === name && token.kind === 'color')
  const colour = (token, look) => {
    const value = valueIn(token, look)
    const alias = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1]
    return { alias: alias && isIn(alias) ? alias : null, text: token.fn ? resolve(tokens, token.use, look) : resolve(tokens, value, look) }
  }
  const keyOf = (part, name) => {
    const first = FIRST[part].find((one) => one && name.startsWith(`--${one}`)) ?? ''
    const bare = name.slice(2 + first.length)
    return FIRST[part].some((one) => one && name === `--${one.slice(0, -1)}`) ? 'DEFAULT' : bare
  }
  for (const token of tokens.list) {
    const part = KINDS[token.kind]
    if (!part) continue
    if (part === 'colors') {
      const [light, dark] = ['light', 'dark'].map((look) => colour(token, look))
      if (!namesIn(light.text).length) list.push({ token, part, name: token.name, key: keyOf(part, token.name), light, dark: dark.text === light.text && dark.alias === light.alias ? null : dark })
    } else {
      const text = lengthOf(resolve(tokens, token.value))
      if (text) list.push({ token, part, name: token.name, key: keyOf(part, token.name), light: { alias: null, text }, dark: null })
    }
  }
  for (const style of textStyles(tokens)) {
    const [size, line, tracking] = [style.size, style.line, style.tracking].map((value) => value && resolve(tokens, value))
    const fields = { fontFamily: resolve(tokens, style.family), fontSize: lengthOf(size), fontWeight: style.weight && resolve(tokens, style.weight), lineHeight: line, letterSpacing: tracking && lengthOf(tracking) !== '0px' ? (lengthOf(tracking) ?? tracking) : null }
    if (fields.fontSize) list.push({ token: style.token, part: 'typography', name: style.name, key: keyOf('typography', style.name), fields })
  }
  for (const token of tokens.list) {
    const value = resolve(tokens, token.value)
    if (!/^--(motion|transition)-/.test(token.name) || !isMove(value)) continue
    const [duration, ...more] = css.split(value, ' ')
    const delay = more.find((word) => /^[\d.]+m?s$/.test(word))
    const inMs = (time) => (/ms$/.test(time) ? time : `${parseFloat(time) * 1000}ms`)
    list.push({ token, part: 'motion', name: token.name, key: keyOf('motion', token.name), fields: { duration: inMs(duration), timingFunction: more.find((word) => word !== delay) ?? 'ease', delay: delay ? inMs(delay) : null } })
  }
  return list
}

// ---- writing one

const lineOf = (indent, key, value) => `${' '.repeat(indent)}${asText(key)}: ${value}`
// entryLines are the lines for a token under a name: its value, or its fields.
function entryLines(one, indent, value) {
  if (!one.fields) return [lineOf(indent, one.key, value)]
  return [`${' '.repeat(indent)}${asText(one.key)}:`, ...Object.entries(one.fields).filter(([, said]) => said).map(([field, said]) => lineOf(indent + 2, field, asText(said)))]
}
const refTo = (says, side) => (side.alias && says.has(side.alias) ? `"{colors.${says.get(side.alias)}}"` : asText(side.text, '"'))

const LOOKS = { backgroundColor: ['background-color', 'background'], textColor: ['color'], typography: ['font'], rounded: ['border-radius'], padding: ['padding'], height: ['height'], width: ['width'] }
// looksOf is how components look, of what their own rules say: {name: {backgroundColor, …}}, each with the token that it names.
function looksOf(board, components, says) {
  const sheets = [...board.texts.keys()].filter((path) => path.endsWith('.css')).map((path) => css.parse(board.text(path) ?? '').items)
  const looks = {}
  for (const { name, node } of components) {
    const words = (node?.attrs?.find((one) => one.name === 'class')?.value ?? '').split(/\s+/).filter(Boolean)
    const said = {}
    for (const item of sheets.flat()) {
      if (item.kind !== 'rule' || !css.split(item.selector).some((one) => words.some((word) => one === `.${word}`))) continue
      for (const decl of item.items) if (decl.kind === 'decl') said[decl.name] = decl.value
    }
    const look = {}
    for (const [field, from] of Object.entries(LOOKS)) {
      const value = from.map((one) => said[one]).find(Boolean)
      const token = /^(?:[a-z]+\()?var\(\s*(--[\w-]+)\s*\)\)?$/.exec(value ?? '')?.[1]
      if (token && says.has(token)) look[field] = `{${says.partOf(token)}.${says.get(token)}}`
      else if (value && !namesIn(value).length && field !== 'typography' && !/gradient|url|none|auto|inherit|transparent/.test(value)) look[field] = value
    }
    if (Object.keys(look).length) looks[name] = look
  }
  return looks
}

// wordsOf is what the board and its design system say of their components (components.json): {name: {about, use, avoid, …}}.
export function wordsOf(board) {
  const words = {}
  for (const path of ['../../system/components.json', 'components.json']) {
    try {
      Object.assign(words, JSON.parse(board.text(path) ?? '{}').components)
    } catch {
      // A file that does not read is told by the check.
    }
  }
  return words
}

// keysOf are what the tokens are called in the file: a Map of name -> key, that also knows their part.
function keysOf(list, page = null) {
  const keys = new Map(list.map((one) => [one.name, one.key]))
  const parts = new Map(list.map((one) => [one.name, one.part]))
  for (const { name, part, path, side } of page?.places ?? []) if (keys.has(name) && side !== 'dark') (keys.set(name, path.join('.')), parts.set(name, part))
  keys.partOf = (name) => parts.get(name)
  return keys
}

const isOutdated = ({ token }) => !!token.outdated
const bareName = (key) => (key === 'DEFAULT' ? 'default' : key)

// writeDesign writes a DESIGN.md of a board: {tokens, name, description, board, components}. components are those of the board
// (componentsOf), whose looks and words go along.
export function writeDesign({ tokens, name = 'Design', description = '', board = null, components = [] }) {
  const list = boardSays(tokens).filter((one) => !isOutdated(one))
  const words = board ? wordsOf(board) : {}
  const keys = keysOf(list)
  const lines = ['---', 'version: alpha', lineOf(0, 'name', asText(name))]
  if (description) lines.push(lineOf(0, 'description', asText(description)))
  const of = (part) => list.filter((one) => one.part === part)
  const colours = of('colors')
  if (colours.length) {
    const [both, sides] = [colours.filter(({ dark }) => !dark), colours.filter(({ dark }) => dark)]
    // A colour that has the name of the groups would be one of them.
    for (const one of sides) keys.set(one.name, `light.${one.key}`)
    lines.push('colors:', ...both.flatMap((one) => entryLines(one, 2, refTo(keys, one.light))))
    for (const side of sides.length ? ['light', 'dark'] : []) {
      const inSide = (from) => ({ ...from, text: from.text })
      lines.push(`  ${side}:`, ...sides.flatMap((one) => entryLines(one, 4, refTo({ has: (alias) => keys.has(alias), get: (alias) => keys.get(alias).replace(/^light\./, `${side}.`) }, inSide(one[side])))))
    }
  }
  for (const part of ['typography', 'rounded', 'spacing', 'motion']) if (of(part).length) lines.push(`${part}:`, ...of(part).flatMap((one) => entryLines(one, 2, one.fields ? '' : asText(one.light.text))))
  const looks = board ? looksOf(board, components, keys) : {}
  if (Object.keys(looks).length) lines.push('components:', ...Object.entries(looks).flatMap(([one, look]) => [`  ${asText(one)}:`, ...Object.entries(look).map(([field, value]) => lineOf(4, field, asText(value)))]))
  lines.push('---', '', `# Design System: ${name}`, '')
  const says = (part, how) => {
    const told = of(part).filter(({ token }) => token.about)
    if (told.length) lines.push(`## ${TITLES[part]}`, '', ...told.map((one) => `- **${bareName(one.key)}**${how(one)}: ${one.token.about}`), '')
  }
  if (description) lines.push(`## ${TITLES.overview}`, '', description, '')
  says('colors', ({ light, dark }) => ` (${light.text}${dark ? `, ${dark.text} in the dark` : ''})`)
  says('typography', ({ fields }) => ` (${fields.fontSize}${fields.fontWeight ? `, ${fields.fontWeight}` : ''})`)
  says('spacing', ({ light }) => ` (${light.text})`)
  says('rounded', ({ light }) => ` (${light.text})`)
  says('motion', ({ fields }) => ` (${fields.duration})`)
  const told = components.filter(({ name: one }) => words[one]?.about || words[one]?.use || words[one]?.avoid || words[one]?.status === 'outdated')
  if (told.length) {
    lines.push(`## ${TITLES.components}`, '')
    for (const { name: one } of told) {
      const { about, use, avoid, status, instead } = words[one]
      lines.push(`### ${one.replace(/[-_]+/g, ' ').replace(/^./, (first) => first.toUpperCase())}`, '')
      if (about) lines.push(about, '')
      const points = [use && `- **Use it** ${lowered(use)}`, avoid && `- **Not** ${lowered(avoid)}`, status === 'outdated' && `- **Outdated**${instead ? `: use ${instead}` : ''}`].filter(Boolean)
      if (points.length) lines.push(...points, '')
    }
  }
  return `${lines.join('\n').trimEnd()}\n`
}
const lowered = (text) => (/^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text)

// ---- bringing one up to date

const same = (part, a, b) => {
  if (a === null || b === null) return a === b
  if (part === 'colors') return alikeOf(a) === alikeOf(b)
  const bare = (text) => String(text).toLowerCase().replace(/["'\s]/g, '').replace(/(^|[^\d.])\./g, '$10.')
  if (bare(a) === bare(b)) return true
  const [x, y] = [a, b].map((text) => (/[a-z]/i.test(text) ? pxOf(text) : null))
  return ![a, b].some((text) => /[\d.]em$/.test(text)) && x !== null && x === y
}

// Update has a file say what a board says by now: edits are the ranges of its text that change.
class Update {
  constructor(text, tokens) {
    this.text = text
    this.page = new Page(text, tokens)
    this.edits = []
    this.changed = new Set()
    this.added = []
    this.missing = new Map() // a part of the file, or colors.dark -> the lines that it lacks, [key, value]
    this.hasPairs = this.page.places.some(({ node }) => /^light-dark\(/.test(node.value ?? ''))
    this.hasGroups = this.page.places.some(({ side }) => side)
  }

  write(name, node, value) {
    this.changed.add(name)
    this.edits.push({ start: node.start, end: node.end, text: value.startsWith('"') && node.quote !== "'" ? value : asText(value.replace(/^"|"$/g, ''), node.quote) })
  }
  lacks(path, ...line) {
    this.missing.set(path, [...(this.missing.get(path) ?? []), line])
  }
  // ref is a side of a colour: the name of another one that the file has, in the group of that side if there is one, or its value.
  ref(said, side) {
    const { places } = this.page
    const of = (alias) => places.filter(({ name }) => name === alias)
    return refTo({ has: (alias) => of(alias).length > 0, get: (alias) => (of(alias).find((place) => place.side === side) ?? of(alias)[0]).path.join('.') }, said)
  }

  token(one) {
    const places = this.page.places.filter(({ name }) => name === one.name)
    if (!places.length && !isOutdated(one)) this.add(one)
    for (const place of places) one.fields ? this.fields(one, place) : this.value(one, place, places)
  }
  add(one) {
    this.added.push(one.name)
    if (one.fields) return this.lacks(one.part, one.key, one.fields)
    if (one.part !== 'colors') return this.lacks(one.part, one.key, asText(one.light.text, quoteLike(this.page, one.part)))
    if (!one.dark) return this.lacks('colors', one.key, this.ref(one.light, null))
    if (!this.hasGroups || this.hasPairs) return this.lacks('colors', one.key, asText(`light-dark(${one.light.text}, ${one.dark.text})`, '"'))
    for (const side of ['light', 'dark']) this.lacks(`colors.${side}`, one.key, this.ref(one[side], side))
    return undefined
  }

  // fields are the parts of a text style or a movement, each on a line of its own.
  fields({ name, part, fields }, { node }) {
    if (node.kind === 'text') return
    const NONE = { delay: '0ms', letterSpacing: '0px' }
    for (const [field, value] of Object.entries(fields)) {
      const there = entryOf(node, field)
      if (!there && value) {
        this.changed.add(name)
        this.edits.push({ start: node.end, end: node.end, text: `\n${lineOf(node.indent, field, asText(value, node.entries.at(-1)?.value.quote ?? ''))}` })
      } else if (there?.kind === 'text' && value && !same(part, this.page.plain(there.value), value)) this.write(name, there, value)
      else if (there?.kind === 'text' && !value && parseFloat(there.value)) this.write(name, there, NONE[field] ?? 'normal')
    }
  }

  // value is a colour or a length, which may say the light and the dark in one.
  value(one, { node, side }, places) {
    const isSame = (a, b) => same(one.part, a, b)
    const said = this.page.plain(node.value)
    const [toLight, toDark] = [one.light, one.dark ?? one.light]
    if (side) {
      const to = side === 'dark' ? toDark : toLight
      if (!isSame(said, to.text)) this.write(one.name, node, this.ref(to, side))
      return
    }
    const pair = /^light-dark\(([\s\S]*)\)$/.exec(said)
    const [light, dark = light] = pair ? css.split(pair[1]) : [said]
    if (isSame(light, toLight.text) && isSame(dark, toDark.text)) return
    const isBoth = one.dark && !places.some((place) => place.side === 'dark')
    if (isBoth) this.write(one.name, node, `light-dark(${isSame(light, toLight.text) ? light : toLight.text}, ${isSame(dark, toDark.text) && pair ? dark : toDark.text})`)
    else this.write(one.name, node, one.part === 'colors' ? this.ref(one.light, null) : toLight.text)
  }

  // look is how a component looks, where the file says something else of it.
  look(name, look) {
    const there = entryOf(this.page.tops.get('components')?.value, name)
    if (!there) {
      this.added.push(name)
      this.lacks('components', name, look)
      return
    }
    for (const [field, value] of Object.entries(look)) {
      const node = entryOf(there, field)
      if (node?.kind !== 'text' || node.value === value || this.isLook(field, node.value, value)) continue
      this.changed.add(name)
      this.edits.push({ start: node.start, end: node.end, text: asText(value, node.quote) })
    }
  }
  isLook(field, was, now) {
    if (field === 'typography') return false // a text style is no single value: there its name counts
    try {
      return same(/Color$/.test(field) ? 'colors' : 'spacing', this.page.plain(was), this.page.plain(now))
    } catch {
      return false
    }
  }

  // done is the text with all of it: new names at the end of their parts, and new parts at the end of the front matter.
  done() {
    const written = [...this.missing].map(([path, lines]) => putIn(this.page, path, lines))
    const tops = written.flatMap(({ top }) => (top ? [top] : [])).join('\n')
    const front = blocksOf(this.text).find(({ isFront }) => isFront)
    const edits = [...this.edits, ...written.filter(({ top }) => !top)]
    if (tops) edits.push(front ? { start: front.to, end: front.to, text: `${this.text.slice(front.from, front.to).trim() ? '\n' : ''}${tops}` } : { start: 0, end: 0, text: `---\nversion: alpha\n${tops}\n---\n\n` })
    return css.apply(this.text, edits)
  }
}

// updateDesign has a DESIGN.md say what the board says by now: {text, changed, added, gone}. What it says the same of already
// stays as it is written, gone are the tokens that the board does not have: they stay for whoever wrote them to take away.
export function updateDesign(text, { tokens, board = null, components = [] }) {
  const update = new Update(text, tokens)
  const list = boardSays(tokens)
  for (const one of list) update.token(one)
  for (const [name, look] of Object.entries(board ? looksOf(board, components, keysOf(list, update.page)) : {})) update.look(name, look)
  const has = new Set(list.map(({ name }) => name))
  const gone = [...new Set(update.page.places.filter(({ name }) => !has.has(name)).map(({ where }) => where))]
  return { text: update.done(), changed: [...update.changed], added: update.added, gone }
}

const quoteLike = (page, part) => page.places.find((place) => place.part === part && place.node.kind === 'text')?.node.quote ?? ''

// putIn writes new names at the end of a part of the file, {start, end, text}, or as a part that it did not have, {top}.
function putIn(page, path, lines) {
  const [part, side] = path.split('.')
  const top = page.tops.get(part)
  const inTop = top?.value.kind === 'map' && top.value.entries.length ? top.value : null
  const node = side ? entryOf(inTop, side) : inTop
  const said = (indent) =>
    lines.flatMap(([key, value]) => (typeof value === 'string' ? [lineOf(indent, key, value)] : [`${' '.repeat(indent)}${asText(key)}:`, ...Object.entries(value).filter(([, one]) => one).map(([field, one]) => lineOf(indent + 2, field, asText(one)))])).join('\n')
  if (node?.kind === 'map' && node.entries.length) return { start: node.end, end: node.end, text: `\n${said(node.indent)}` }
  if (side && inTop) return { start: inTop.end, end: inTop.end, text: `\n${' '.repeat(inTop.indent)}${side}:\n${said(inTop.indent + 2)}` }
  return { top: side ? `${part}:\n  ${side}:\n${said(4)}` : `${part}:\n${said(2)}` }
}
