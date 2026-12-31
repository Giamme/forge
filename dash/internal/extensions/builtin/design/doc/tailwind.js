// tailwind.js: the theme of Tailwind and a board's tokens. Its fourth version has it in CSS, as @theme, which tokens.js reads like any
// other rule for the root. Its third has it as an object of JavaScript: that is read here as it stands, and never run.
import * as css from './css.js'
import { slug } from './board.js'
import { textStyles } from './lettering.js'
import { nameFor } from './dtcg.js'

// ---- reading the object

const WORD = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\//y
// Part is something of a config that only running it would tell: words is how it is written.
class Part {
  constructor(words) {
    this.words = words
  }
}

// Reader reads the values that JavaScript writes out: objects, lists, texts, numbers, and names that the file gives such a value.
class Reader {
  constructor(text, names = new Map()) {
    this.text = text
    this.names = names
    this.at = 0
  }
  space() {
    for (WORD.lastIndex = this.at; WORD.exec(this.text); WORD.lastIndex = this.at) this.at = WORD.lastIndex
  }
  is(sign) {
    this.space()
    if (!this.text.startsWith(sign, this.at)) return false
    this.at += sign.length
    return true
  }
  found(pattern) {
    this.space()
    const sticky = new RegExp(pattern.source, 'y')
    sticky.lastIndex = this.at
    const [word = null] = sticky.exec(this.text) ?? []
    if (word) this.at += word.length
    return word
  }
  fail(what) {
    const line = this.text.slice(0, this.at).split('\n').length
    throw new Error(`The config does not read at line ${line}: ${what}`)
  }

  value() {
    const start = (this.space(), this.at)
    const made = this.plain()
    this.space()
    // What goes on behind a value, as + or a call, is a sum that nobody does here.
    const more = this.text.slice(this.at)
    if (/^(?:["'][^"'\n]*["']|[\w$]+)\s*:/.test(more)) this.fail('a comma is missing before it')
    if (/^(as|satisfies)\s/.test(more)) return this.skipped(start), made
    if (made instanceof Part || (more && !/^[,}\]):;]/.test(more) && !/^(export|const|let|var|module)\b/.test(more))) return new Part(this.skipped(start))
    return made
  }
  // skipped goes to the end of what stands there, over all that is in brackets, and gives its words.
  skipped(start) {
    let depth = 0
    while (this.at < this.text.length) {
      this.space()
      const sign = this.text[this.at]
      if (/["'`]/.test(sign)) this.quoted()
      else if (!depth && /[,}\]);]/.test(sign)) break
      else {
        if (/[([{]/.test(sign)) depth++
        if (/[)\]}]/.test(sign)) depth--
        this.at++
      }
    }
    return this.text.slice(start, this.at).trim()
  }
  quoted() {
    const end = this.text[this.at++]
    let out = ''
    for (; this.at < this.text.length; this.at++) {
      const sign = this.text[this.at]
      if (sign === end) return this.at++, out
      if (sign === '\\') out += { n: '\n', t: '\t' }[this.text[++this.at]] ?? this.text[this.at]
      else out += sign
    }
    return this.fail('a text has no end')
  }
  plain() {
    const sign = this.text[this.at]
    if (sign === '{') return this.object()
    if (sign === '[') return this.list()
    if (sign === '(') return new Part('(')
    if (/["'`]/.test(sign ?? '')) {
      const text = this.quoted()
      return sign === '`' && text.includes('${') ? new Part(text) : text
    }
    const n = this.found(/-?(?:\d[\d_]*\.?\d*|\.\d+)(?:e[+-]?\d+)?/i)
    if (n) return Number(n.replace(/_/g, ''))
    const name = this.found(/[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*/)
    if (!name) return this.fail(sign ? `${sign} says nothing here` : 'something is missing')
    if (/^(true|false|null|undefined)$/.test(name)) return { true: true, false: false }[name] ?? null
    const value = name.split(/\s*\.\s*/).reduce((from, key, i) => (i ? from?.[key] : this.names.get(key)), null)
    return value === undefined || value === null ? new Part(name) : value
  }
  list() {
    const all = []
    this.is('[')
    while (!this.is(']')) {
      const isMore = this.is('...')
      const one = this.value()
      if (isMore && Array.isArray(one)) all.push(...one)
      else all.push(one)
      if (!this.is(',') && !this.text.startsWith(']', (this.space(), this.at))) this.fail('a list has no end')
    }
    return all
  }
  object() {
    const all = {}
    let more = 0
    this.is('{')
    while (!this.is('}')) {
      if (this.is('...')) {
        const one = this.value()
        if (one instanceof Part) all[`...${more++}`] = one
        else Object.assign(all, one)
      } else {
        const start = (this.space(), this.at)
        const sign = this.text[this.at]
        const key = /["']/.test(sign) ? this.quoted() : sign === '[' ? (this.skipped(start), null) : this.found(/[\w$]+(?:\.\d+)?/)
        if (key === null && sign !== '[') this.fail('an object has no end')
        if (this.is(':')) all[key] = this.value()
        else if (/^[,}]/.test(this.text.slice((this.space(), this.at)))) all[key] = this.names.get(key) ?? new Part(key)
        else all[key] = new Part(this.skipped(start)) // a method
      }
      if (!this.is(',') && !this.text.startsWith('}', (this.space(), this.at))) this.fail('an object has no end')
    }
    return all
  }
}

const isObject = (one) => !!one && typeof one === 'object' && !Array.isArray(one) && !(one instanceof Part)

// readConfig gives the object that a config of Tailwind is, or a part of it that somebody copied.
export function readConfig(text) {
  const names = new Map()
  for (const found of text.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?=[[{"'`\d])/g)) {
    const reader = new Reader(text, names)
    reader.at = found.index + found[0].length
    names.set(found[1], reader.value())
  }
  const at = /(?:module\.exports\s*=|export\s+default)\s*/.exec(text)
  const reader = new Reader(text, names)
  reader.at = at ? at.index + at[0].length : 0
  if (!at && !/^\s*(?:(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*)*\{/.test(text)) {
    // A part that somebody copied: colors: { … }.
    const bare = new Reader(`{${text}}`, names)
    const part = bare.value()
    if (!isObject(part)) throw new Error('That is no object of a Tailwind config')
    return part
  }
  // withMT({…}) and defineConfig({…}) give back what they get, as far as a theme goes.
  reader.found(/[A-Za-z_$][\w$.]*\s*\(/)
  const config = reader.value()
  if (!isObject(config)) throw new Error('That is no object of a Tailwind config')
  return config
}

// PARTS are the parts of a theme that are tokens, with the first word of their names: those of the fourth version.
const PARTS = {
  colors: 'color', spacing: 'spacing', borderRadius: 'radius', fontSize: 'text', fontFamily: 'font', fontWeight: 'font-weight', lineHeight: 'leading', letterSpacing: 'tracking',
  boxShadow: 'shadow', transitionDuration: 'duration', transitionTimingFunction: 'ease', backgroundImage: 'image', screens: null, extend: null,
}

// fromTailwind reads the tokens of a config: {tokens, problems}, as compare (bringing.js) takes them.
export function fromTailwind(text) {
  const config = readConfig(text)
  const theme = isObject(config.theme) ? config.theme : config
  const tokens = new Map()
  const problems = []
  const tell = (where, why) => problems.push({ where, text: why })
  const add = (path, value, where) => {
    const name = nameFor(path)
    const said = String(value).replace(/\s*\/\s*<alpha-value>/, '').replace(/,\s*<alpha-value>/, '')
    if (!css.isValue(said) || !/^--[\w-]*[a-z0-9]/i.test(name)) return tell(where, `would be ${said}, which is no value of CSS`)
    return tokens.set(name, { name, value: said, about: null, outdated: null, instead: null, modes: {} })
  }
  const through = (part, node, path) => {
    for (const [key, one] of Object.entries(node)) {
      const where = [...path, key].join('.')
      const to = [PARTS[part], ...path.slice(1), ...(key === 'DEFAULT' ? [] : [key])].map((word) => word.replace(/\.(?=\d)/g, '-').replace(/\/(?=\d)/g, '-of-'))
      if (one instanceof Part) tell(key.startsWith('...') ? path.join('.') : where, `is ${one.words.replace(/\s+/g, ' ').slice(0, 60)}, which only running the config would tell`)
      else if (part === 'fontSize' && Array.isArray(one)) {
        const [size, more] = one
        add(to, size, where)
        const beside = isObject(more) ? more : { lineHeight: more }
        for (const [name, word] of [['lineHeight', 'line-height'], ['letterSpacing', 'letter-spacing'], ['fontWeight', 'font-weight']]) {
          if (beside[name] === undefined || beside[name] === null || beside[name] instanceof Part) continue
          const beyond = `${nameFor(to)}--${word}`
          if (css.isValue(String(beside[name]))) tokens.set(beyond, { name: beyond, value: String(beside[name]), about: null, outdated: null, instead: null, modes: {} })
        }
      } else if (Array.isArray(one)) {
        const list = part === 'fontFamily' && isObject(one[1]) ? [one[0]].flat() : one
        add(to, list.filter((item) => !(item instanceof Part)).map((item) => (part === 'fontFamily' ? named(String(item)) : item)).join(', '), where)
      } else if (isObject(one)) through(part, one, [...path, key])
      else if (one !== null && typeof one !== 'boolean') add(to, one, where)
    }
  }
  const other = []
  for (const from of [theme, isObject(theme.extend) ? theme.extend : {}]) {
    for (const [part, node] of Object.entries(from)) {
      if (PARTS[part] && isObject(node)) through(part, node, [part])
      else if (PARTS[part] && node instanceof Part) tell(part, `is ${node.words.replace(/\s+/g, ' ').slice(0, 60)}, which only running the config would tell`)
      else if (PARTS[part] === undefined && from !== config && isObject(node) && part !== 'container') other.push(part) // that is how one class of Tailwind's stands
    }
  }
  if (other.length) tell(other.join(', '), `${other.length === 1 ? 'has' : 'have'} no tokens of a board in ${other.length === 1 ? 'it' : 'them'}`)
  return { tokens: [...tokens.values()], problems }
}
const named = (family) => (/^["']|^[\w-]+$|^var\(/.test(family) || family.includes(',') ? family : `"${family}"`)

// ---- writing one

// SPACES are the first words of the names that Tailwind makes classes of, for a kind of token: --color-accent is bg-accent.
const SPACES = { color: 'color', font: 'font', size: 'text', weight: 'font-weight', line: 'leading', tracking: 'tracking', space: 'spacing', radius: 'radius', shadow: 'shadow', ease: 'ease' }
const OURS = { color: /^(colou?r|clr)-/, font: /^(font-family|font)-/, size: /^(font-size|text-size|size|text|fs)-/, weight: /^(font-weight|weight)-/, line: /^(line-height|line|leading)-/, tracking: /^(letter-spacing|tracking)-/, space: /^(spacing|space)-/, radius: /^(border-radius|rounded|radius)-/, shadow: /^(box-shadow|shadow|elevation)-/, ease: /^(easing|ease|timing)-/ }

// calledIn is what a token is called in a theme: accent, or lg for --radius-lg, and '' for --radius alone.
function calledIn({ name, kind }) {
  const bare = name.slice(2)
  return bare === SPACES[kind] || `${bare}-`.search(OURS[kind]) === 0 && !bare.includes('-') ? '' : bare.replace(OURS[kind], '')
}
const isOwn = ({ name, kind }) => name.slice(2) === SPACES[kind] || name.startsWith(`--${SPACES[kind]}-`)

const block = (head, lines, before = '') => `${before}${head} {\n${lines.map((line) => `${before}  ${line}`).join('\n')}\n${before}}\n`

// toTheme writes the @theme of Tailwind 4 that has its classes use the board's tokens: beside the board's sheet, from which they
// have their values, in every mode.
export function toTheme(tokens) {
  const lines = []
  for (const token of tokens.list) {
    if (!SPACES[token.kind] || token.of) continue
    if (isOwn(token)) lines.push([token.name, null])
    else lines.push([['-', SPACES[token.kind], calledIn(token)].filter(Boolean).join('-').replace(/^--?/, '--'), token.use])
  }
  for (const style of textStyles(tokens)) {
    const name = `--text-${slug(style.title)}`
    lines.push([name, style.size])
    for (const [word, part] of [['line-height', style.line], ['letter-spacing', style.tracking === null ? null : `var(${style.name}-tracking)`], ['font-weight', style.weight]]) if (part) lines.push([`${name}--${word}`, part])
  }
  const taken = new Set(tokens.list.map(({ name }) => name))
  // A name that the board has for something else is the board's.
  const made = lines.filter(([name, value], i) => value !== null && !taken.has(name) && lines.findIndex(([other]) => other === name) === i)
  const own = lines.filter(([, value]) => value === null).map(([name]) => tokens.list.find((token) => token.name === name))
  const inTheme = own.filter(({ isTheme }) => !isTheme)
  return [
    ...(made.length ? [block('@theme inline', made.map(([name, value]) => `${name}: ${value};`))] : []),
    // These have the names that Tailwind reads: it has to be told of them, and the board's sheet says them again, in each mode.
    ...(inTheme.length ? [block('@theme', inTheme.map(({ name, value }) => `${name}: ${value};`))] : []),
  ].join('\n')
}

const KEYS = { color: 'colors', font: 'fontFamily', weight: 'fontWeight', line: 'lineHeight', tracking: 'letterSpacing', space: 'spacing', radius: 'borderRadius', shadow: 'boxShadow', ease: 'transitionTimingFunction', time: 'transitionDuration', gradient: 'backgroundImage' }
const quoted = (text) => `'${String(text).replace(/[\\']/g, '\\$&')}'`
const key = (word) => (/^[A-Za-z_$][\w$]*$/.test(word) ? word : quoted(word))

// toConfig writes a config of Tailwind 3 that has its classes use the board's tokens.
export function toConfig(tokens) {
  const parts = new Map()
  const put = (part, name, value) => parts.set(part, (parts.get(part) ?? new Map()).set(name || 'DEFAULT', value))
  for (const token of tokens.list) {
    if (token.of) continue
    // Of the numbers of a colour Tailwind takes a share, as in bg-accent/50.
    if (KEYS[token.kind]) put(KEYS[token.kind], SPACES[token.kind] ? calledIn(token) : token.name.slice(2).replace(/^(duration|time|gradient|image)-/, ''), quoted(token.fn && /^(rgb|hsl|oklch|lab|lch|oklab|hwb)$/.test(token.fn) ? token.use.replace(/\)$/, ' / <alpha-value>)') : token.use))
    else if (token.kind === 'size') put('fontSize', calledIn(token), quoted(token.use))
  }
  for (const style of textStyles(tokens)) {
    const more = [['lineHeight', style.line], ['letterSpacing', style.tracking === null ? null : `var(${style.name}-tracking)`], ['fontWeight', style.weight]].filter(([, value]) => value)
    put('fontSize', slug(style.title), `[${quoted(style.size)}${more.length ? `, { ${more.map(([name, value]) => `${name}: ${quoted(value)}`).join(', ')} }` : ''}]`)
  }
  const lines = [...parts].flatMap(([part, all]) => [`      ${part}: {`, ...[...all].map(([name, value]) => `        ${key(name)}: ${value},`), '      },'])
  return `/** @type {import('tailwindcss').Config} */\nmodule.exports = {\n  theme: {\n    extend: {\n${lines.join('\n')}\n    },\n  },\n}\n`
}
