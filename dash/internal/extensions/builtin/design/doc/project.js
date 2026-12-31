// project.js: the look that the project has already, in its stylesheets, its token files, its Tailwind config or its DESIGN.md: which
// files say it, the best first, what they say together, and what became of them since a board took it. It asks the app for the
// project's files alone (permissions.files), so a board begins with the product's look and nobody has to paste anything. It never
// writes one of them. (Its pictures, a logo and icons among them, are in library.js.)
//
//   lookIn(bridge, {time}) -> [{path, form, count, why, take, after, beside}]     the files that say tokens, the best first
//   inOrder(found) -> [path], besides(found) -> [path]                            how to read some of them, and what dresses a page
//   lookOf(bridge, paths, {now, beside}) -> {files, missing, tokens, aliases, problems, faces, page}      what they say together
//   fontsFor(bridge, look, has) -> [{file, path, family, weight, style}]          the files of the typefaces that a look names
//   beginWith(bridge, found, bytes) -> {tokens, files, look, left}                what a new board or design system begins with
//   begin(bridge, name, begun, by)                                                has one that was just made look so, as its first step
//   bringIn(bridge, board, {look, rows, but, into, title, take, commit}) -> [family]      rows of compare onto a board, one step
//   lookAgain(bridge, board) -> {files, missing, look, rows, into, name}          what the project changed since; null for none
//   fromProject(bridge, board, {paths, into, again, by, take, commit}) -> {files, new, changed, gone, same, left, fonts, …}
//                                                                                 all of it by itself, for a tool of an AI
//   originOf(bridge, name), keep(bridge, name, look, {but, step, on}), forget(bridge, name)      where a board has its tokens from
//
// bridge is the extension's own (studio.own, or the call of a tool). A path is one from the project's root.
import { at, Board, Draft, SHARED, SYSTEM, unique } from './board.js'
import { asHere, compare, formOf, readTokens, saysSame, takeIn } from './bringing.js'
import * as css from './css.js'
import { within } from './edit.js'
import { addFace, faceOf, facesSaid, firstOf, fontName, fontsOf, isSystemFont } from './fonts.js'
import { libraryOf, meant } from './library.js'
import { tokensFile } from './links.js'
import { asCss } from './scss.js'
import { isDone, stepsIn, stepsKey } from './steps.js'
import { kindOf, namesIn, resolve, tokensIn, tokensOf } from './tokens.js'

// ---- which files there are

const SHEETS = ['css', 'scss', 'sass', 'less']
const PAGES = 12 // of a listing, 2,000 files each
const LARGE = 512 << 10 // bytes: no hand wrote a stylesheet of that size
const AT_ONCE = 6 // calls: the app takes eight of a page, and this one may want something else meanwhile
const SHARE = 12 // ms of work before a page has its turn

// What a build made, what came with a package, and what Design has itself.
const MADE = /(^|\/)(node_modules|bower_components|vendors?|third[_-]party|dist|build|out|coverage|target|storybook-static|site-packages|\.?next)\/|[.-](min|bundle|chunk)\.\w+$|[.-][\da-f]{8,}\.css$/i
const isOurs = (path) => /^design\//.test(path)
// What somebody left behind, and what shows the product and is not it.
const LEFT = /(^|[/._-])(old|legacy|backup|bak|deprecated|archived?|unused|examples?|samples?|demos?|playground|sandbox|stories|storybook|docs?|tests?|__tests__|fixtures?|e2e|mocks?|templates?|emails?|print)([/._-]|$)/i
const NAMED = /(^|[/._-])(design-?tokens?|tokens?|variables?|vars|themes?|colou?rs?|palette|brand|settings|typography|root)([._-][\w-]+)?\.\w+$/i
const ENTRY = /(^|\/)(globals?|app|index|main|styles?|application|site|base|root|theme|tailwind)\.(css|scss|sass|less)$/i

const deep = (path) => path.split('/').length - 1
const folderOf = (path) => path.slice(0, path.lastIndexOf('/') + 1)
const isDesign = (path) => /(^|\/)DESIGN\.md$/i.test(path)
const isTokens = (path) => !new RegExp(`\\.(${SHEETS.join('|')}|md)$`, 'i').test(path)
// promise is how likely a file is to say tokens, by its name: what promises most is read first.
const promise = (path) => (isTokens(path) || isDesign(path) ? 90 : 0) + (NAMED.test(path) ? 60 : 0) + (ENTRY.test(path) ? 50 : 0) - (LEFT.test(path) ? 45 : 0) - (/\.module\.\w+$/.test(path) ? 40 : 0) - 3 * deep(path)

// listed are the project's files that may say tokens. Without the app's leave there are none.
async function listed(bridge) {
  const all = async (kinds) => {
    const found = []
    for (let page = 0, after; page < PAGES; page++) {
      const { entries, truncated, late } = await bridge.files.list({ folder: '.', kinds, ...(after && { after }) })
      found.push(...entries)
      if (!truncated || late || !entries.length) break
      after = entries.at(-1).path
    }
    return found
  }
  const lists = await Promise.all([['tokens'], SHEETS, ['md']].map((kinds) => all(kinds).catch((error) => {
    if (/^(permission|unavailable)$/.test(error.kind)) return []
    throw error
  })))
  return lists.flat().filter(({ path, size }) => !MADE.test(path) && !isOurs(path) && size <= LARGE && (!/\.md$/i.test(path) || isDesign(path)))
}

const read = async (bridge, path) => (await bridge.files.read({ folder: '.', path })).text ?? ''
// isMade says of a text that a tool wrote it, for a browser and for nobody to read.
const isMade = (text) => /^\s*\/\*!? ?!? ?tailwindcss v\d/.test(text) || (text.length > 2000 && text.length / text.split('\n').length > 400)

// ---- what one of them says

const isSheet = (form) => /^(css|scss|less)$/.test(form)
// itemsOf are the rules of a stylesheet, of Sass and Less as plain CSS would have them.
const itemsOf = ({ form, text }) => css.parse(form === 'css' ? text : asCss(text, form === 'less' ? '@' : '$')).items
// leads are the stylesheets that one takes in, as it names them.
const IMPORT = /@(?:import|use|forward|config|reference)\s+(?:\([\w, ]*\)\s*)?((?:(?:url\(\s*)?["']?[^"');\n]+["']?\s*\)?\s*,?\s*)+)/g
const leads = (text) => [...text.matchAll(IMPORT)].flatMap(([, list]) => [...list.matchAll(/["']([^"']+)["']|url\(\s*([^"')]+)/g)].map(([, one, other]) => (one ?? other).trim())).filter((address) => !/^([a-z]+:|\/\/)/i.test(address))

// follow finds the file that an address in a stylesheet means: beside it, as Sass looks for it, or in another package of the
// project, by the end of its path. Null for none of the project.
function follow(from, address, paths) {
  const plain = address.replace(/^~/, '').replace(/[?#].*$/, '')
  const parts = plain.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const part of plain.split('/')) if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  const at = parts.join('/')
  const [, folder, name] = /^(.*\/)?([^/]*)$/.exec(at)
  const beside = [at, ...SHEETS.flatMap((kind) => [`${at}.${kind}`, `${folder ?? ''}_${name}.${kind}`, `${at}/_index.${kind}`, `${at}/index.${kind}`])].find((path) => paths.has(path))
  if (beside || /^\.{0,2}\//.test(plain)) return beside ?? null
  // A package's name is the folder that it is in, or the end of it: @acme/ui/theme.css is packages/ui/src/theme.css.
  const words = plain.replace(/^@[^/]+\//, '').split('/')
  if (words.length < 2) return null
  const last = words.at(-1).replace(/\.\w+$/, '')
  const there = [...paths].filter((path) => path.split('/').at(-1).replace(/^_|\.\w+$/g, '') === last && path.split('/').includes(words[0]))
  return there.length === 1 ? there[0] : null
}

// aliases are the names that Tailwind gives to variables of a sheet, to make classes of them: --color-accent for --accent. Where
// both are read, one is enough, unless a sheet says the other one, too.
const ALIAS = /^(?:[\w-]+\(\s*)?var\(\s*(--[\w-]+)\s*\)(?:\s*\/\s*[\w<>-]+)?\s*\)?$/
function withoutAliases(tokens, isSaid) {
  const has = new Set(tokens.map(({ name }) => name))
  const isAlias = ({ name, value, modes, isTheme }) => {
    const [, to] = (isTheme && value && ALIAS.exec(value)) || []
    return !!to && to !== name && has.has(to) && !Object.keys(modes).length && !isSaid(name)
  }
  return { tokens: tokens.filter((token) => !isAlias(token)), aliases: tokens.filter(isAlias).map(({ name }) => name) }
}

// told reads one file: {path, form, text, tokens, uses, leads}. tokens are none where it says none, or does not read.
function told({ path, size, modified }, text) {
  const about = { path, size, modified, text, form: null, tokens: [], uses: new Map(), leads: [] }
  if (isMade(text)) return about
  about.form = formOf({ name: path, text })
  if (isSheet(about.form)) {
    about.leads = leads(text)
    for (const [, name] of text.matchAll(about.form === 'less' ? /(?:var\(\s*--|@)([\w-]+)(?!\s*[:\w-])/g : /(?:var\(\s*--|\$)([\w-]+)(?!\s*[:\w-])/g)) about.uses.set(`--${name}`, (about.uses.get(`--${name}`) ?? 0) + 1)
    if (!(about.form === 'css' ? /--[\w-]+\s*:/ : /(--|[$@])[\w-]+\s*:/).test(text)) return about
    // Words for a part of a page are none for all of it.
    if (about.form === 'css' && !/:root|:host|\bhtml\b|@theme|\.dark|\[data-/.test(text)) return about
  }
  try {
    about.tokens = readTokens([{ name: path, text }]).tokens.map((token) => (about.form === 'tailwind' ? { ...token, isTheme: true } : token))
  } catch {
    // It is something else by that name, or does not read: then it says nothing here.
  }
  if (about.form !== 'dtcg') return about
  // A resolver says no token itself: it names the files that do, and when each of them holds.
  about.isResolver = /"resolutionOrder"\s*:/.test(text)
  about.leads = [...text.matchAll(/"\$ref"\s*:\s*"([^"#]+)/g)].map(([, address]) => address)
  // Design tokens may be made of those in another file: alone they say nothing, and count all the same.
  if (!about.tokens.length) about.tokens = [...text.matchAll(/"\$value"\s*:/g)].map((_, i) => ({ name: `${path} ${i}`, value: null, modes: {} }))
  return about
}

// ---- finding

const count = (n, one, more = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`
const WEIGHS = { css: 20, scss: 14, less: 14, dtcg: 14, tailwind: 10, design: 4 }
// homeOf is the part of a project that a file is of: apps/web for apps/web/src/app.css.
const homeOf = (path) => path.split('/').slice(0, -1).join('/').replace(/(^|\/)(src|app|styles?|css|scss|sass|less|assets|public|lib|theme|tokens)(\/.*)?$/, '')

// lookIn lists the files of the project that say tokens, the best first: {path, form, count, why, take, after, beside}. count is how many
// they say, why says in a few words what speaks for it, take that it is one of those that make up the product's look, and after are
// those of them that it stands on, which are read before it. time is how many ms it may read for: of a large project it reads what
// promises most. beside are sheets that say how a page or a typeface is dressed, and no token.
export async function lookIn(bridge, { time = 1500 } = {}) {
  const until = Date.now() + time
  const files = await listed(bridge)
  const paths = new Set(files.map(({ path }) => path))
  const waits = files.map((file) => ({ file, promise: promise(file.path) })).sort((a, b) => b.promise - a.promise || a.file.size - b.file.size)
  const byPath = new Map(waits.map((one) => [one.file.path, one]))
  const seen = new Map() // path -> what it says
  let since = Date.now()
  const next = async () => {
    while (waits.length && (Date.now() < until || seen.size < 24)) {
      const { file } = waits.shift()
      if (seen.has(file.path)) continue
      seen.set(file.path, null)
      const text = await read(bridge, file.path).catch(() => null) // it went meanwhile, or the app does not give it
      if (text === null) continue
      const one = told(file, text)
      one.on = one.leads.map((address) => follow(file.path, address, paths)).filter((path) => path && path !== file.path)
      seen.set(file.path, one)
      // What a sheet takes in comes next.
      for (const path of one.on) if (!seen.has(path)) waits.unshift(byPath.get(path))
      if (Date.now() - since > SHARE) {
        await new Promise((done) => setTimeout(done))
        since = Date.now()
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, next))
  return ranked([...seen.values()].filter(Boolean))
}

function ranked(all) {
  const from = new Map() // path -> those that take it in
  for (const one of all) for (const path of one.on) from.set(path, [...(from.get(path) ?? []), one.path])
  for (const one of all) if (one.isResolver) one.tokens = [...new Map(all.filter(({ path }) => one.on.includes(path)).flatMap(({ tokens }) => tokens).map((token) => [token.name, token])).values()]
  const said = new Set(all.flatMap(({ uses }) => [...uses.keys()]))
  const names = new Set(all.flatMap(({ tokens }) => tokens.map(({ name }) => name)))
  const found = all.flatMap((one) => {
    // A name that another file has counts for that one.
    const own = one.tokens.filter(({ name, value, isTheme }) => !(isTheme && value && !said.has(name) && names.has(ALIAS.exec(value)?.[1])))
    if (!own.length) return []
    let [n, sheets] = [0, 0]
    for (const other of all) {
      if (other === one) continue
      const some = own.reduce((sum, { name }) => sum + (other.uses.get(name) ?? 0), 0)
      n += some
      sheets += some > 0
    }
    const [isLeft, isEntry, by] = [LEFT.test(one.path), ENTRY.test(one.path) || !!one.isResolver, from.get(one.path) ?? []]
    // A sheet that says a few things of its own beside its rules is no file of tokens.
    const rules = isSheet(one.form) ? (one.text.match(/\{/g)?.length ?? 0) : 0
    const isAside = own.length < 4 && !n && !NAMED.test(one.path) && rules > own.length * 2
    const score = 12 * Math.log2(1 + own.length) + 6 * Math.log2(1 + n) + (WEIGHS[one.form] ?? 0) + (isEntry ? 12 : 0) + (by.length ? 8 : 0) - 3 * deep(one.path) - (isLeft ? 50 : 0) - (isAside ? 30 : 0)
    const why = [
      n ? `its names are used ${n === 1 ? 'once' : count(n, 'time')} in ${sheets === 1 ? 'another sheet' : count(sheets, 'other sheet')}` : '',
      by.length ? `${by[0]} takes it in` : isEntry && isSheet(one.form) ? 'the styles begin there' : one.isResolver ? 'it says when each of the others holds' : '',
      isLeft ? 'by its name an example, or an old one' : '',
    ].filter(Boolean).join(', ')
    return [{ ...one, own, count: own.length, score, isLeft, isAside, why }]
  })
  found.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1))
  const reaches = (one, path, way = new Set()) => one.on.some((next) => next === path || (!way.has(next) && way.add(next) && reaches(all.find((other) => other.path === next) ?? { on: [] }, path, way)))
  const [best] = found
  const taken = []
  for (const one of found) {
    const goes = one === best ? !one.isAside : isWith(one, best, taken, reaches)
    if (goes) taken.push(one)
  }
  const dresses = all.filter(({ path, form, text }) => isSheet(form) && !LEFT.test(path) && /@font-face|(^|[\s,}])(html|body)\s*[,{]/.test(text))
  return found.map((one) => ({
    path: one.path, form: one.form, count: one.count, why: one.why, take: taken.includes(one),
    after: taken.filter((other) => other !== one && reaches(one, other.path)).map(({ path }) => path),
    beside: dresses.filter((other) => other !== one && (reaches(other, one.path) || reaches(one, other.path) || homeOf(other.path) === homeOf(one.path))).map(({ path }) => path).slice(0, 8),
  }))
}

// isWith says that a file makes up the look together with the best one: it is of the same part of the project, or one takes in the
// other, and it does not say something else of the same names, as the sheet of another product does.
function isWith(one, best, taken, reaches) {
  if (!best || one.isLeft || one.isAside) return false
  const isLinked = reaches(one, best.path) || reaches(best, one.path)
  const isKin = one.form === best.form || (isSheet(one.form) && isSheet(best.form)) || (one.form === 'tailwind' && isSheet(best.form))
  if (!isKin || !(isLinked || homeOf(one.path) === homeOf(best.path))) return false
  // Token files of one folder are the modes of one another, such as light.tokens.json and dark.tokens.json.
  if (isLinked || (one.form === 'dtcg' && folderOf(one.path) === folderOf(best.path))) return true
  const has = new Map(taken.flatMap(({ own }) => own.map(({ name, value }) => [name, value])))
  const both = one.own.filter(({ name }) => has.has(name))
  return both.filter(({ name, value }) => has.get(name) !== value).length <= both.length / 5
}

// inOrder are the paths of some files that lookIn found, as the browser would have them: of two that say one name the later one
// counts, so what a sheet takes in stands before it, and the best one at the end.
export function inOrder(found) {
  const list = []
  const add = (one) => {
    if (list.includes(one.path)) return
    for (const path of one.after) if (found.some((other) => other.path === path) && !list.includes(path)) list.push(path)
    list.push(one.path)
  }
  for (const one of [...found].reverse()) add(one)
  return list
}

// besides are the sheets that dress a page beside some files that lookIn found.
export const besides = (found) => [...new Set(found.flatMap(({ beside }) => beside))].filter((path) => !found.some((one) => one.path === path))

// ---- reading

// lookOf reads files of the project, by their paths, as one look: {files, tokens, aliases, problems, faces, page}. A file that is
// not there any more stands in missing. aliases are the names that Tailwind alone needs, faces the typefaces that the sheets bring,
// and page is what they say of the page as a whole, {name: value}: they, and the sheets that stand beside them. now are the board's
// tokens, whose names a DESIGN.md means.
export async function lookOf(bridge, paths, { now = null, beside = [] } = {}) {
  const missing = []
  const all = async (list, tell) => {
    const texts = await Promise.all(list.map((path) => read(bridge, path).catch((error) => {
      if (tell && error.kind !== 'unavailable') throw error
      if (tell) missing.push(path)
      return null
    })))
    return list.map((name, i) => ({ name, text: texts[i] })).filter(({ text }) => text !== null)
  }
  const files = await all(paths, true)
  if (!files.length) return { files, missing, tokens: [], aliases: [], problems: [], faces: [], page: {} }
  const each = files.map((file) => ({ ...file, form: formOf(file) }))
  // What a config says is for Tailwind, as an @theme is. All of one form are read together: design tokens name those of another file.
  const groups = [...Map.groupBy(each, ({ form }) => form)].map(([form, list]) => {
    const { tokens, problems } = readTokens(list, now)
    // By which file each is said: the last one that has the name.
    const own = list.length < 2 ? null : new Map(list.flatMap((file) => alone(file, now).map((name) => [name, file.name])))
    return { problems, tokens: tokens.map((token) => ({ ...token, ...(form === 'tailwind' && { isTheme: true }), from: own?.get(token.name) ?? list[0].name })) }
  })
  const named = new Map(groups.flatMap(({ tokens }) => tokens).map((token) => [token.name, token]))
  const sheets = [...(await all(beside, false)).map((file) => ({ ...file, form: formOf(file) })), ...each].filter(({ form }) => isSheet(form)).map((file) => ({ ...file, items: itemsOf(file) }))
  const isSaid = (name) => sheets.some(({ text }) => namesIn(text).includes(name))
  const { tokens, aliases } = withoutAliases([...named.values()], isSaid)
  const problems = groups.flatMap((group) => group.problems)
  const known = typefaces(tokens, problems)
  const faces = sheets.flatMap((sheet) => facesSaid(sheet.items).map((face) => ({ ...face, from: sheet.name })))
  return { files: each.map(({ name }) => name), missing, tokens: known, aliases, problems, faces, page: pageOf(sheets, new Set(known.map(({ name }) => name))) }
}

// typefaces has the tokens name typefaces by their names. Next.js gives one to a page as a variable that no sheet says,
// var(--font-geist-mono): what it is called is what it is.
const GENERIC = /^(sans|serif|mono|body|display|heading|base|text|title|primary|secondary)$/
function typefaces(tokens, problems) {
  const has = new Set(tokens.map(({ name }) => name))
  return tokens.flatMap((token) => {
    if (!/font|family|face/.test(token.name) || !token.value) return [token]
    let named = null
    const parts = css.split(token.value).flatMap((part) => {
      const [, name, word] = /^var\(\s*(--(?:font-)?([\w-]+))\s*(?:,[^()]*)?\)$/.exec(part) ?? []
      if (!name || has.has(name)) return [part]
      if (GENERIC.test(word)) return []
      named = [name, word.split('-').map((one) => one[0].toUpperCase() + one.slice(1)).join(' ')]
      return [`"${named[1]}"`]
    })
    if (parts.join() === css.split(token.value).join()) return [token]
    if (named) problems.push({ where: token.name, text: `has its typeface from the code, as ${named[0]}: it is taken for ${named[1]}` })
    if (named && parts.length === 1) parts.push(/mono|code/.test(token.name) ? 'monospace' : 'sans-serif')
    return parts.length ? [{ ...token, value: parts.join(', ') }] : []
  })
}
// alone are the names that a file says by itself.
const alone = (file, now) => {
  try {
    return readTokens([file], now).tokens.map(({ name }) => name)
  } catch {
    return []
  }
}

// ---- the page itself

const DRESSES = ['color', 'background', 'background-color', 'font', 'font-family', 'font-size', 'line-height', 'letter-spacing', '-webkit-font-smoothing']
// pageOf is what the sheets say of html and body, as far as a page of a board can have it: a value, or the {token} that a class of
// an @apply stands for.
function pageOf(sheets, names) {
  const page = {}
  const put = (name, value) => {
    if (namesIn(value).every((one) => names.has(one)) && !/[$@#]\{|[$@]\w|theme\(/.test(value)) page[name === 'background' && !/url|gradient/.test(value) ? 'background-color' : name] = value
  }
  for (const { items } of sheets) {
    for (const item of css.walk(items)) {
      if (item.kind !== 'rule' || !css.split(item.selector).every((one) => /^(:root|html|body|:host)$/.test(one)) || under(item)) continue
      for (const one of item.items) {
        if (one.kind === 'decl' && DRESSES.includes(one.name)) put(one.name, one.value)
        if (one.kind !== 'at' || one.name !== 'apply') continue
        for (const word of one.prelude.split(/\s+/)) {
          const [, kind, name] = /^(bg|text|font)-([\w-]+)$/.exec(word) ?? []
          const to = name && (kind === 'font' ? [`--font-${name}`] : [`--${name}`, `--color-${name}`]).find((token) => names.has(token))
          if (to) page[{ bg: 'background-color', text: 'color', font: 'font-family' }[kind]] = { token: to }
        }
      }
    }
  }
  return page
}
const under = (item) => {
  for (let up = item.parent; up; up = up.parent) if (up.kind !== 'at' || up.name !== 'layer') return true
  return false
}

// Where the sheets do not say how a page is dressed, the names of the tokens do.
const ROLES = [
  ['background-color', 'color', /^--(color-)?(background|bg|surface|paper|page|canvas|ground|body-bg|bg-(primary|base|default|page))$/],
  ['color', 'color', /^--(color-)?(foreground|fg|text|ink|body-color|on-(background|surface)|text-(primary|base|default|color|body))$/],
  ['font-family', 'font', /^--(font|font-family)(-(sans|body|base|primary|default))?$/],
  ['font-size', 'size', /^--(font-size|text|size)-(base|md|body|normal)$/],
]
const PLAIN = { margin: '0', 'min-height': '100vh' }

// dressed has the pages of a board look like those of the project: a rule for body in the sheet of its tokens.
function dressed(draft, page) {
  const tokens = tokensIn(draft)
  const says = { ...PLAIN }
  for (const [name, kind, words] of ROLES) {
    const token = tokens.list.find((one) => one.kind === kind && words.test(one.name))
    if (token) says[name] = token.use
  }
  if (!says['font-family']) says['font-family'] = tokens.list.find((one) => one.kind === 'font' && !/mono|code/.test(`${one.name} ${one.shows}`))?.use ?? 'system-ui, sans-serif'
  for (const [name, value] of Object.entries(page)) {
    const said = value.token ? tokens.list.find((one) => one.name === value.token)?.use : value
    if (!said) continue
    // A shorthand says all of its parts.
    if (name === 'font') for (const part of ['font-family', 'font-size', 'line-height']) delete says[part]
    says[name] = said
  }
  if (!says.font && !says['line-height']) says['line-height'] = '1.5'
  const { font = null, ...rest } = says
  const text = draft.text(TOKENS)
  draft.write(TOKENS, `${text.trimEnd()}\n\n* {\n  box-sizing: border-box;\n}\n\n${css.ruleText('body', { ...(font && { font }), ...rest }, '  ')}\n`)
}

const TOKENS = 'tokens.css'
const headOf = (files, isDark) => `/* The board's design tokens, begun with those of ${files.join(', ')}.
   Every frame links this file, so a change here changes every screen. */
:root {
${isDark ? '  color-scheme: light dark;\n' : ''}}
`

// sheetOf is the sheet of tokens that a new board, or a new design system, begins with to look as the project does: {text, left}.
// faces are its typefaces, as fontsFor has them; left are the names that it cannot say, and why.
export function sheetOf({ files, tokens, page }, faces = []) {
  const rows = compare({ list: [] }, tokens)
  const isDark = rows.some(({ token }) => Object.keys(token.modes).some((key) => key.split('&').includes('dark')))
  const draft = new Draft({ texts: new Map([['board.json', JSON.stringify({ tokens: TOKENS, frames: [] })], [TOKENS, headOf(files, isDark)]]), assets: [], pageOf: () => null })
  takeIn(draft, rows.filter(({ state }) => state === 'new'))
  dressed(draft, page)
  for (const { path, family, weight, style } of faces) addFace(draft, { path, family, weight, style })
  return { text: draft.text(TOKENS), left: rows.filter(({ state }) => state !== 'new').map(({ token, why }) => ({ name: token.name, why })) }
}

// ---- its typefaces

const alikeName = (family) => family.toLowerCase().replace(/[^a-z\d]/g, '')
const FORMATS = ['woff2', 'woff', 'ttf', 'otf']
const MOST = 12 // files of one typeface

// fontsFor are the files of the project's typefaces that some tokens ask for: {file, path, family, weight, style}, file as libraryOf has
// it and path where a board keeps it. A sheet's @font-face says which they are, or else their own names. has(family) says that a
// board has one already.
export async function fontsFor(bridge, { tokens, faces, page }, has = () => false) {
  const list = tokens.filter(({ value }) => value !== null)
  const asks = list.filter(({ name, value }) => /^(font|type)$/.test(kindOf(name, resolve({ list }, value)))).map(({ value }) => resolve({ list }, value))
  if (typeof page['font-family'] === 'string') asks.push(resolve({ list }, page['font-family']))
  const families = new Set(asks.map((value) => firstOf(/["']?[\d.]+(px|rem|em)/.test(value) ? css.expand('font', value)['font-family'] : value)).filter((family) => family && !/[()]/.test(family) && !isSystemFont(family) && !has(family)))
  if (!families.size) return []
  const library = await libraryOf(bridge)
  const found = []
  for (const family of families) {
    const said = faces.filter((face) => alikeName(face.family) === alikeName(family)).flatMap(({ addresses, weight, style, from }) => {
      const files = addresses.flatMap((address) => {
        const beside = library.fonts.find(({ path }) => path === within(from, address))
        const all = beside ? [beside] : meant(library, address.replace(/[?#].*$/, '').replace(/^~|^(\.{0,2}\/)+/g, ''))
        return all.length === 1 ? all : []
      })
      return files.length ? [{ file: best(files), family, weight, style }] : []
    })
    const own = library.fonts.map((file) => ({ file, ...faceOf(file.path.split('/').at(-1)) })).filter((face) => alikeName(face.family) === alikeName(family))
    const byName = [...Map.groupBy(own, ({ weight, style }) => `${weight} ${style}`).values()].map((all) => ({ ...all.find(({ file }) => file === best(all.map((one) => one.file))), family }))
    for (const face of (said.length ? said : byName).slice(0, MOST)) if (!found.some(({ file, weight, style }) => file === face.file && weight === face.weight && style === face.style)) found.push(face)
  }
  // Two of one name, as inter/Regular.woff2 and lora/Regular.woff2, are two files here as well.
  const paths = new Map()
  for (const { file } of found) {
    const [, stem, ending] = /^(.+?)(\.\w+)$/.exec(fontName(file.path.split('/').at(-1)))
    if (!paths.has(file)) paths.set(file, `assets/${unique(stem, (one) => [...paths.values()].includes(`assets/${one}${ending}`))}${ending}`)
  }
  return found.map((face) => ({ ...face, path: paths.get(face.file) }))
}
const best = (files) => [...files].sort((a, b) => FORMATS.findIndex((one) => a.path.toLowerCase().endsWith(one)) - FORMATS.findIndex((one) => b.path.toLowerCase().endsWith(one)))[0]

// beginWith is what a new board or a design system begins with to look as the project does, by files that lookIn found: {tokens, files,
// look, left}, tokens the text of its sheet, files what that names, a Map(path -> bytes), and look what to keep of it once the board is
// there. bytes(file) reads one that libraryOf has: what does not load is left out.
export async function beginWith(bridge, found, bytes) {
  const look = await lookOf(bridge, inOrder(found), { beside: besides(found) })
  const files = new Map()
  const faces = []
  for (const face of await fontsFor(bridge, look)) {
    const data = files.get(face.path) ?? (await bytes(face.file).catch(() => null))
    if (!data) continue
    files.set(face.path, data)
    faces.push(face)
  }
  const { text, left } = sheetOf(look, faces)
  return { tokens: text, files, look, left }
}

// begin has a board, or the design system, that was just made look so, as its first step: to take that back leaves it with the set
// that every new one has.
export async function begin(bridge, name, { tokens, files, look }, by = 'You') {
  for (const [path, data] of files) await bridge.files.put({ ...at(name, path), data })
  const board = await Board.open(bridge, name)
  const step = await board.change(`Begin with the look of ${look.files.at(-1)}`, by, (draft) => {
    draft.write(TOKENS, tokens)
    draft.assets.push(...files.keys())
  })
  await keep(bridge, name, look, { step })
}

// ---- where a board has its tokens from

const place = (name) => ({ key: `look:${name}`, scope: 'project' })

const TAKES = 6 // kept: so many can be taken back one after the other, and it is known still where the tokens are from

// takes are those whose step stands, the last one first: {files, said, step}. A step that was taken back can be done again, so the
// others are in the store still.
async function takes(bridge, name) {
  const get = async (key) => (await bridge.store.get(key).catch(() => ({}))).value
  const list = (await get(place(name)))?.takes
  if (!Array.isArray(list)) return []
  const boards = [...new Set(list.map(({ step }) => step?.on).filter(Boolean))]
  const steps = new Map(await Promise.all(boards.map(async (on) => [on, stepsIn(await get(stepsKey(on)))])))
  return list.filter(({ step }) => !step || isDone(steps.get(step.on), step))
}

// originOf is what is kept of where a board has tokens from: {files, said}, said by name what a file said when it was taken, {value,
// modes, from}. Null where it has none from the project.
export const originOf = async (bridge, name) => (await takes(bridge, name))[0] ?? null

// keep remembers it. but are the names that are to come up again the next time, and step the one that took them, on the board on.
export async function keep(bridge, name, { files, tokens }, { but = [], step = null, on = name } = {}) {
  const all = await takes(bridge, name)
  const isLater = (one) => but.includes(one)
  const old = Object.entries(all[0]?.said ?? {}).filter(([one, { from }]) => isLater(one) || !files.includes(from))
  const now = tokens.filter((token) => !isLater(token.name)).map(({ name: one, value, modes, from }) => [one, { value, modes, from }])
  const one = { files: [...new Set([...(all[0]?.files ?? []), ...files])], said: Object.fromEntries([...old, ...now]), step: step && { id: step.id, when: step.when, on } }
  await bridge.store.set({ ...place(name), value: { takes: [one, ...all].slice(0, TAKES) } })
}
export const forget = ({ store }, name) => store.remove(place(name)).catch(() => {})

// lookAgain is what the project's files say otherwise than when the board took its tokens from them: {files, missing, look, rows, into},
// null where it took none. rows are those of compare, with gone for a token that they do not say any more, and clash for one that was
// changed on the board, too. into is where they go: null for the board, the sheet of the design system for one that has them from there.
export async function lookAgain(bridge, board) {
  const tokens = tokensOf(board)
  let [origin, name] = [await originOf(bridge, board.name), board.name]
  if (!origin && board.system) [origin, name] = [await originOf(bridge, SYSTEM), SYSTEM]
  if (!origin) return null
  const look = await lookOf(bridge, origin.files, { now: tokens })
  const said = Object.fromEntries(Object.entries(origin.said).map(([one, was]) => [one, asHere(tokens, was)]))
  const has = (one) => tokens.list.find((token) => token.name === one)
  const isOther = (one, token) => !one || !saysSame(one.value, token.value) || [...new Set([...Object.keys(one.modes), ...Object.keys(token.modes)])].some((key) => !saysSame(one.modes[key] ?? one.value, token.modes[key] ?? token.value))
  const rows = compare(tokens, look.tokens).filter(({ state, token }) => state !== 'same' && isOther(said[token.name], token)).map((row) => {
    const was = said[row.token.name]
    const isTheirs = was && row.was && !saysSame(was.value, row.was.value) && !(row.was.fn && saysSame(was.value, `${row.was.fn}(${row.was.value})`))
    return row.state === 'changed' && isTheirs ? { ...row, state: 'clash', why: 'it was changed here, too' } : row
  })
  const now = new Set([...look.tokens.map((token) => token.name), ...look.aliases])
  const gone = Object.entries(said).filter(([one, { from }]) => !now.has(one) && look.files.includes(from) && has(one)).map(([one]) => {
    const { value, about, fn } = has(one)
    return { token: { name: one, value: null, modes: {} }, state: 'gone', isRing: false, was: { value, about, fn: fn ?? null }, modes: [], why: null }
  })
  return { files: origin.files, missing: look.missing, look, name, into: name === SYSTEM && !board.isSystem ? `${SHARED}${TOKENS}` : null, rows: [...rows, ...gone] }
}

// ---- taking it in

// bringIn takes rows of a look onto a board as one step, with the typefaces that they ask for, and keeps where they come from. but are the
// names that are left out for now and come up again; into is the sheet for new ones, null for the board's own; take(files, into)
// copies files of the project into the board's folder, as view/files.js does; and commit(title, work) makes the step. It answers the
// typefaces that came.
export async function bringIn(bridge, board, { look, rows, but = [], into = null, title, take = null, commit }) {
  const chosen = rows.filter(({ state }) => state !== 'same')
  const names = new Set(chosen.map(({ token }) => token.name))
  const has = new Set(fontsOf(board).map(({ family }) => alikeName(family)))
  const faces = take ? await fontsFor(bridge, { ...look, tokens: look.tokens.filter(({ name }) => names.has(name)), page: {} }, (family) => has.has(alikeName(family))) : []
  const files = [...new Set(faces.map(({ file }) => file))]
  const { names: paths, added } = files.length ? await take(files, into ?? '') : { names: new Map(), added: [] }
  const here = faces.filter(({ file }) => paths.has(file.path))
  const { last } = board
  await commit(title, (draft) => {
    takeIn(draft, chosen, into)
    for (const { file, family, weight, style } of here) addFace(draft, { family, path: paths.get(file.path), weight, style })
    draft.assets.push(...added.filter((path) => !draft.assets.includes(path)))
  })
  await keep(bridge, into && !board.isSystem && into.startsWith(SHARED) ? SYSTEM : board.name, look, { but, step: board.last === last ? null : board.last?.step, on: board.name })
  return [...new Set(here.map(({ family }) => family))]
}

// fromProject has a board take the project's tokens, all by itself: for a tool of an AI, which needs to know what came and not the
// text of the files. paths are the files, those that lookIn takes where none are given; into is system for the project's design
// system, board for this one alone, and else each goes where the board has it, a new one to its own. With again it takes what
// changed since the last time. by, commit and take are as in bringIn. It answers {files, missing, new, changed, gone, same, left, aliases,
// problems, fonts}: names, and left are those that it did not take, {name, why}.
export async function fromProject(bridge, board, { paths = null, into = null, again = false, by = 'You', take = null, commit = (title, work) => board.change(title, by, work) } = {}) {
  if (into === 'system' && !board.system && !board.isSystem) throw new Error('This board does not use the design system')
  const past = again ? await lookAgain(bridge, board) : null
  if (again && !past) throw new Error('This board has no tokens from the project yet')
  const found = past || paths ? [] : (await lookIn(bridge)).filter((one) => one.take)
  const files = past?.files ?? paths ?? inOrder(found)
  if (!files.length) return { files: [], missing: [], new: [], changed: [], gone: [], same: 0, left: [], aliases: 0, problems: [], fonts: [] }
  const look = past?.look ?? (await lookOf(bridge, files, { now: tokensOf(board), beside: besides(found) }))
  const all = past?.rows ?? compare(tokensOf(board), look.tokens)
  const rows = all.filter(({ state }) => /^(new|changed|gone)$/.test(state))
  const to = past ? past.into : into === 'system' && !board.isSystem ? `${SHARED}${TOKENS}` : into === 'board' ? tokensFile(board.draft()) : null
  const title = `${past ? 'Follow' : 'Bring in'} the tokens of ${look.files.length === 1 ? look.files[0] : `${look.files.length} files`}`
  const fonts = rows.length ? await bringIn(bridge, board, { look, rows, but: past ? past.rows.filter(({ state }) => state === 'clash').map(({ token }) => token.name) : [], into: to, title, take, commit }) : []
  if (!rows.length && !past) await keep(bridge, board.name, look)
  const of = (state) => rows.filter((row) => row.state === state).map(({ token }) => token.name)
  return {
    files: look.files, missing: look.missing, new: of('new'), changed: of('changed'), gone: of('gone'), same: look.tokens.length - all.filter(({ state }) => state !== 'gone').length + all.filter(({ state }) => state === 'same').length,
    left: all.filter(({ state }) => state === 'clash').map(({ token, why }) => ({ name: token.name, why })), aliases: look.aliases.length, problems: look.problems, fonts,
  }
}
