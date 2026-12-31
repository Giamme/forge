// bringing.js: tokens that somebody brings from elsewhere, whatever form they are in: read, held against those of the board, and taken
// in one step.
import { fromDtcg, toDtcg } from './dtcg.js'
import { readDesign, updateDesign, writeDesign } from './designmd.js'
import { tokensFile } from './links.js'
import { keyOf, SCHEME, whenOf } from './modes.js'
import { asCss, fromScss } from './scss.js'
import { alikeOf } from './shade.js'
import { fromTailwind, toConfig, toTheme } from './tailwind.js'
import { addTokens, dropToken, hasLight, kindOf, namesIn, noteFor, readCss, resolve, setAbout, setToken, setTokens, tokensIn } from './tokens.js'

export const FORMS = {
  dtcg: 'Design tokens',
  css: 'CSS variables',
  tailwind: 'Tailwind config',
  scss: 'Sass variables',
  less: 'Less variables',
  design: 'DESIGN.md',
}

// formOf tells what a text is, by the name of its file, else by its words. Null for what is none of them.
export function formOf({ name = '', text }) {
  // A theme.json may be the theme of a library, colours by their names.
  if (/\.(json|tokens)$/i.test(name) && !(/(^|\/)theme\.json$/i.test(name) && /"(colors|theme)"\s*:/.test(text) && !/"\$?value"\s*:/.test(text))) return 'dtcg'
  if (/\.(scss|sass)$/i.test(name)) return 'scss'
  if (/\.less$/i.test(name)) return 'less'
  if (/\.css$/i.test(name)) return 'css'
  if (/\.(md|markdown)$/i.test(name)) return 'design'
  if (/\.[cm]?[jt]s$/i.test(name)) return 'tailwind'
  const bare = text.trim()
  if (/^---\s*\n/.test(bare) || /^```ya?ml/m.test(bare)) return 'design'
  if (/^\{/.test(bare)) {
    try {
      const tree = JSON.parse(bare)
      if (/"(\$?value|resolutionOrder|\$ref)"\s*:/.test(bare) || !(tree.theme || tree.colors)) return 'dtcg'
    } catch {
      if (/"\$?value"\s*:/.test(bare)) return 'dtcg'
    }
    return 'tailwind'
  }
  if (/module\.exports|export\s+default|^\s*(colors|theme|extend)\s*:/m.test(bare)) return 'tailwind'
  if (/(^|[;{}\n])\s*--[\w-]+\s*:/.test(bare)) return 'css'
  if (/(^|\n)\s*\$[\w-]+\s*:/.test(bare)) return 'scss'
  if (/(^|\n)\s*@[\w-]+\s*:/.test(bare)) return 'less'
  return null
}

function fromCss(text) {
  // Lines without a rule around them are what somebody copied out of one.
  const bare = /^\s*(\/\*[\s\S]*?\*\/\s*)*--[\w-]+\s*:/.test(text) ? `:root {\n${text}\n}` : text
  const read = readCss(bare)
  const tokens = read.list.map((token) => {
    const said = (key) => token.says.some((one) => one.key === key)
    const other = Object.fromEntries(['dark', 'light'].filter((key) => said(key) && said('base')).map((key) => [key, token[key]]))
    return { name: token.name, ...(token.isTheme && { isTheme: true }), value: said('base') ? token.value : null, about: token.about, outdated: token.outdated, instead: token.instead, modes: { ...(said('base') ? other : Object.fromEntries(['dark', 'light'].filter(said).map((key) => [key, token[key]]))), ...token.modes } }
  })
  return { tokens, problems: read.machinery.length ? [{ where: `${read.machinery.length} names`, text: 'are what Tailwind made for itself: they are left out' }] : [] }
}

// fromSass reads the variables of such a file, and what it says of the root of a page as CSS does.
function fromSass(text, sign) {
  const own = fromScss(text, sign)
  const more = /--[\w-]+\s*:/.test(text) ? fromCss(asCss(text, sign)) : { tokens: [], problems: [] }
  return { tokens: [...own.tokens, ...more.tokens], problems: [...own.problems, ...more.problems] }
}

// readTokens reads files, [{name, text}], or one text without a name, into {form, tokens, problems}. tokens are [{name, value,
// about, outdated, instead, modes: {dark, density=compact, …}}]. now are those of the board, whose names a DESIGN.md means.
export function readTokens(files, now = null) {
  const forms = files.map(formOf)
  const missed = files.find((_, i) => !forms[i])
  if (missed) throw new Error(`${missed.name || 'That'} holds no tokens that can be read: CSS variables, design tokens as JSON, a Tailwind config, variables of Sass or Less, or a DESIGN.md`)
  const read = (form, list) => {
    if (form === 'dtcg') return fromDtcg(list)
    const each = { css: fromCss, scss: (text) => fromSass(text, '$'), less: (text) => fromSass(text, '@'), tailwind: fromTailwind, design: (text) => readDesign(text, now) }[form]
    const all = list.map(({ text }) => each(text))
    return { tokens: all.flatMap(({ tokens }) => tokens), problems: all.flatMap(({ problems }) => problems) }
  }
  const all = [...Map.groupBy(files, (_, i) => forms[i])].map(([form, list]) => read(form, list))
  // Of a name that comes twice, the last one is meant.
  const tokens = new Map()
  for (const token of all.flatMap((one) => one.tokens)) {
    const had = tokens.get(token.name)
    tokens.set(token.name, had ? { ...had, ...token, value: token.value ?? had.value, modes: { ...had.modes, ...token.modes } } : token)
  }
  if (!tokens.size && !all.some(({ problems }) => problems.length)) throw new Error('There are no tokens in it')
  return { form: forms[0], tokens: [...tokens.values()], problems: all.flatMap(({ problems }) => problems) }
}

// asHere is a token that comes as the board says one: what always holds is the light there, and the dark is said apart. A project that is
// dark until somebody asks for the light says it the other way round, for a mode as well: its light is what holds here, and what
// always held is the dark. A board that is dark by itself has it as it comes.
export function asHere(now, token) {
  const lights = Object.keys(token.modes).filter((key) => whenOf(key)[SCHEME] === 'light')
  if (!lights.length || hasLight(now)) return token
  const said = { ...(token.value !== null && { base: token.value }), ...token.modes }
  const { base = null, ...modes } = lights.reduce((all, key) => {
    const { [SCHEME]: _, ...when } = whenOf(key)
    const [always, dark] = [keyOf(when), keyOf({ ...when, [SCHEME]: 'dark' })]
    const { [key]: light, ...rest } = all
    return { ...rest, ...(rest[dark] === undefined && rest[always] !== undefined && { [dark]: rest[always] }), [always]: light }
  }, said)
  return { ...token, value: base, modes }
}

export const saysSame = (a, b) => a === b || (a !== null && b !== null && a !== undefined && b !== undefined && (alikeOf(a) === alikeOf(b) || a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()))
const KIN = { length: ['size', 'space', 'radius', 'length', 'tracking', 'line'], number: ['weight', 'line', 'number', 'other'] }
const isKin = (a, b) => a === b || a === 'other' || b === 'other' || Object.values(KIN).some((all) => all.includes(a) && all.includes(b)) || [a, b].every((one) => /^(size|space|radius|length|tracking|line|number|weight)$/.test(one))

// compare holds what comes against the board's tokens: [{token, state, was, modes, why}]. state is new, changed, same, or clash:
// a name that the board has for another kind of thing, or a token made of one that neither has, which why says. modes are
// those that say something else than now.
export function compare(now, all) {
  const coming = all.map((token) => asHere(now, token))
  const byName = new Map(now.list.map((token) => [token.name, token]))
  const theirs = new Map(coming.map((token) => [token.name, token]))
  const both = { list: [...now.list.filter(({ name }) => !theirs.has(name)), ...coming.filter(({ value }) => value !== null)] }
  const kindOfTheirs = (token) => (token.value === null ? null : kindOf(token.name, resolve(both, token.value)))
  const isRound = (name) => {
    const seen = new Set()
    const look = (one) => {
      if (seen.has(one)) return false
      seen.add(one)
      const token = theirs.get(one) ?? byName.get(one)
      return !!token && [token.value, ...Object.values(token.modes ?? {})].some((value) => namesIn(value ?? '').some((next) => next === name || look(next)))
    }
    return look(name)
  }
  return coming.map((token) => {
    const was = byName.get(token.name) ?? null
    const values = [token.value, ...Object.values(token.modes)].filter((value) => value !== null)
    const lost = [...new Set(values.flatMap((value) => namesIn(value.replace(/var\(\s*--[\w-]+\s*,/g, '('))))].filter((name) => !theirs.has(name) && !byName.has(name))
    const said = (key) => (key === 'dark' || key === 'light' ? was?.[key] : was?.modes[key]) ?? null
    const modes = Object.keys(token.modes).filter((key) => !saysSame(token.modes[key], said(key)) && !(said(key) === null && saysSame(token.modes[key], token.value ?? was?.value ?? null)))
    const isRing = isRound(token.name)
    const is = (state, why = null) => ({ token, state, isRing, was: was && { value: was.value, about: was.about, fn: was.fn ?? null }, modes, why })
    if (isRing) return is('clash', 'it would be made of itself')
    if (lost.length) return is('clash', `it is made of ${lost.join(' and ')}, which ${lost.length === 1 ? 'is' : 'are'} not there`)
    if (!was) return is('new')
    const kind = kindOfTheirs(token)
    const isValue = token.value === null || saysSame(token.value, was.value) || (was.fn && saysSame(token.value, `${was.fn}(${was.value})`))
    if (!isValue && kind && !was.fn && !isKin(kind, was.kind)) return is('clash', 'it is something else here')
    const isWord = (token.about ?? null) === null || token.about === was.about
    return is(isValue && !modes.length && isWord && !(token.outdated && !was.outdated) ? 'same' : 'changed')
  })
}

// takeIn takes rows of compare as they come: one step. One that is gone where it came from goes here as well, and its value stands
// where it was used. path is the sheet for new ones, null for the board's own.
export function takeIn(draft, rows, path = null) {
  const chosen = rows.filter(({ state }) => state !== 'same')
  const ring = chosen.find(({ isRing }) => isRing)
  if (ring) throw new Error(`${ring.token.name} would be made of itself`)
  const home = path ?? tokensFile(draft)
  const [fresh, there] = [chosen.filter(({ was }) => !was), chosen.filter(({ was, state }) => was && state !== 'gone')]
  const first = (token) => token.value ?? Object.values(token.modes)[0]
  addTokens(draft, home, fresh.map(({ token }) => [token.name, first(token), noteFor(token)]))
  // Each mode of the new ones in one go: the simple ones first, that a rule for two of them stands behind those.
  const keys = [...new Set(fresh.flatMap(({ token }) => Object.keys(token.modes)))].map((key) => keyOf(whenOf(key))).sort((a, b) => a.split('&').length - b.split('&').length)
  for (const key of new Set(keys)) {
    const lines = fresh.flatMap(({ token }) => Object.entries(token.modes).filter(([one, value]) => keyOf(whenOf(one)) === key && value !== first(token)).map(([, value]) => [token.name, value]))
    addTokens(draft, home, lines, key)
  }
  const changes = there.flatMap(({ token, was, modes }) => [...(token.value !== null && !saysSame(token.value, was.value) ? [[token.name, token.value, 'base']] : []), ...modes.map((key) => [token.name, token.modes[key], key])])
  if (path === null) setTokens(draft, changes)
  else for (const [name, value, mode] of changes) setToken(draft, path, name, value, mode)
  for (const { token } of there.filter((row) => row.token.about || row.token.outdated)) {
    const said = tokensIn(draft).list.find(({ name }) => name === token.name)
    if ((token.about && token.about !== said.about) || (token.outdated && !said.outdated)) setAbout(draft, token.name, { about: token.about ?? said.about, outdated: token.outdated ?? said.outdated, instead: token.instead ?? said.instead })
  }
  for (const { token } of chosen.filter(({ state }) => state === 'gone')) dropToken(draft, null, token.name)
}

// ---- giving them away

// oneSheet is all sheets of a board as one.
const oneSheet = (tokens) => `${tokens.sheets.map(({ text }) => text.replace(/^\s*@import\s[^;]+;[ \t]*\n?/gm, '').trim()).filter(Boolean).join('\n\n')}\n`

// GIVES are the forms that a board's tokens are given in: each makes files, [{name, text}], and says what it has to leave out.
export const GIVES = [
  { id: 'css', title: 'CSS variables', about: 'As the board has them.' },
  { id: 'dtcg', title: 'Design tokens', about: 'The W3C’s format, in one file with its modes. It comes back as it was.' },
  { id: 'files', title: 'Design tokens, a file for each mode', about: 'A resolver, and the files that it names.' },
  { id: 'figma', title: 'For Figma', about: 'A file for each mode, for the import of variables: colours in hex, lengths in px.' },
  { id: 'theme', title: 'Tailwind 4', about: 'An @theme that has the classes use the board’s variables. Keep it beside those.' },
  { id: 'config', title: 'Tailwind 3', about: 'A config that has the classes use the board’s variables. Keep it beside those.' },
  { id: 'design', title: 'DESIGN.md', about: 'The tokens, the text styles and the components with their words, for people and AIs.' },
]

// give makes the files of one of GIVES of a board: {files, left}. about is what is said of the board, was a DESIGN.md that is
// brought up to date.
export function give(form, { tokens, board, name, about = '', components = [], was = null }) {
  const one = (file, text, left = []) => ({ files: [{ name: file, text }], left })
  if (form === 'css') return one('tokens.css', oneSheet(tokens))
  if (form === 'theme') return one('theme.css', toTheme(tokens))
  if (form === 'config') return one('tailwind.config.js', toConfig(tokens))
  if (form === 'design' && was !== null) return { ...one('DESIGN.md', ''), ...(({ text, ...more }) => ({ files: [{ name: 'DESIGN.md', text }], ...more }))(updateDesign(was, { tokens, board, components })) }
  if (form === 'design') return one('DESIGN.md', writeDesign({ tokens, name, description: about, board, components }))
  return toDtcg(tokens, { title: name, form: form === 'dtcg' ? 'one' : form })
}

