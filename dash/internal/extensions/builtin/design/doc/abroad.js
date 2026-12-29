// abroad.js: what goes to another board takes along what only its own board has: the tokens and typefaces it names, the
// files it shows, and a whole page also what the board's sheets say of it.
import { inCss, inHtml, leads } from './addresses.js'
import * as css from './css.js'
import { find, isMotion, written } from './dress.js'
import { within } from './edit.js'
import { addFace, fontsIn, fontsOf, namesFont } from './fonts.js'
import { linkSheet, sheetsFor, tokensFile } from './links.js'
import { cut, Page, replace, setAttr, value, walk } from './markup.js'
import { lasting } from './selector.js'
import { addRule, selectorOf, wrapOf } from './style.js'
import { namesIn, setToken, tokensOf } from './tokens.js'

// ---- what it takes along

// needs are the tokens and the typefaces of a board that some text of a page there, a file, names.
export function needs(board, file, text) {
  const { path, list } = tokensOf(board)
  const found = new Map()
  const look = (said) => {
    for (const name of namesIn(said)) {
      const token = !found.has(name) && list.find((one) => one.name === name)
      if (!token) continue
      found.set(name, token)
      look(`${token.value} ${token.dark ?? ''}`)
    }
  }
  look(text)
  const say = (said) => said && inCss(said, leads(path, file))
  const tokens = [...found.values()].map(({ name, value: light, dark }) => ({ name, value: say(light), dark: say(dark) }))
  return { tokens, fonts: fontsOf(board).filter(({ family }) => namesFont(text + JSON.stringify(tokens), family)) }
}

// packPage takes a whole page: what the sheets that it links say of it, it says itself.
export function packPage(board, file) {
  const page = board.page(file)
  const doc = new DOMParser().parseFromString(page.text, 'text/html')
  const edits = sheetsFor(board, file).flatMap((sheet) => {
    if (!sheet.path) return []
    const text = inCss(wornOf(sheet, doc, page.text, sheet.path === board.tokensPath), leads(sheet.path, file))
    const media = sheet.media ? ` media="${sheet.media}"` : ''
    return text ? replace(page.text, sheet.node, `<style${media}>\n${text}\n</style>`) : cut(page.text, sheet.node)
  })
  const html = css.apply(page.text, edits)
  return { board: board.name, file, html, rules: [], own: [], motion: [], handed: [], ...needs(board, file, html) }
}

// wornOf is the text of a stylesheet as far as it is for something of a page: without tokens and typefaces, which come
// by themselves.
function wornOf({ text, items }, doc, page, tokens) {
  const step = css.step(text)
  const say = (item) => {
    if (item.kind === 'rule') {
      const plain = item.items.every((one) => one.kind === 'decl')
      const decls = plain && tokens ? item.items.filter((one) => !one.name.startsWith('--')) : item.items
      if (!decls.length || !css.split(selectorOf(item)).some((one) => find(doc, lasting(one).text).length)) return ''
      return decls.length === item.items.length ? css.moved(text, item) : css.ruleText(item.selector, Object.fromEntries(decls.map((decl) => [decl.name, written(decl)])), step)
    }
    if (item.kind !== 'at' || !item.items || item.name === 'font-face' || isMotion(item)) return ''
    const inner = item.items.map(say).filter(Boolean)
    return inner.length ? `${wrapOf(item)} {\n${inner.join('\n').replace(/^(?=.)/gm, step)}\n}` : ''
  }
  const rules = items.map(say).filter(Boolean)
  const all = page + rules.join('\n')
  const motion = items.filter((item) => isMotion(item) && new RegExp(`(?<![\\w-])${item.prelude}(?![\\w-])`).test(all)).map((item) => css.moved(text, item))
  return [...motion, ...rules].join('\n')
}

// ---- on its way

// through has each address in what was packed (here, or in carry.js) go through lead.
function through(packed, lead) {
  const say = (text) => text && inCss(text, lead)
  const decls = (list) => list.map((decl) => ({ ...decl, value: say(decl.value) }))
  return {
    ...packed,
    html: inHtml(packed.html, lead),
    rules: packed.rules.map((rule) => ({ ...rule, decls: decls(rule.decls) })),
    handed: packed.handed.map((one) => Object.fromEntries(Object.entries(one).map(([name, said]) => [name, say(said)]))),
    own: packed.own.map((one) => ({ ...one, says: one.says.map((entry) => ({ ...entry, decls: decls(entry.decls), left: decls(entry.left) })) })),
    motion: packed.motion.map((one) => ({ ...one, text: say(one.text) })),
    tokens: packed.tokens.map((one) => ({ ...one, value: say(one.value), dark: say(one.dark) })),
  }
}

const CODE = /\.(html|css|json)$/i

// filesOf are the paths of the pictures and font files that what was packed shows.
export function filesOf(packed) {
  const found = new Set(packed.fonts.flatMap(({ faces }) => faces.map((face) => face.path)))
  through(packed, (address) => {
    found.add(within(packed.file, address))
    return address
  })
  return [...found].filter((path) => path && !CODE.test(path))
}

// sent is what was packed as another file says it. names are the files that have another path where that is.
export const sent = (packed, file, names = new Map()) => ({
  ...through(packed, leads(packed.file, file, names)),
  file,
  fonts: packed.fonts.map((font) => ({ ...font, faces: font.faces.map((face) => ({ ...face, path: names.get(face.path) ?? face.path })) })),
})

// ---- where it comes to

const DARK = '@media (prefers-color-scheme: dark)'

// bring gives a board the tokens and typefaces that it has not, for something from another board on one of its pages. It
// answers the tokens that say something else here, and those that are made of them.
export function bring(draft, file, { tokens, fonts }) {
  if (!tokens.length && !fonts.length) return []
  const path = tokensFile(draft)
  linkSheet(draft, file, path)
  const { list } = tokensOf({ tokensPath: path, sheet: () => ({ items: css.parse(draft.text(path) ?? '').items }) })
  const there = leads(file, path)
  const others = new Set()
  for (const { name, value: light, dark } of tokens) {
    const mine = list.find((token) => token.name === name)
    if (mine && (plain(mine.value) !== plain(inCss(light, there)) || plain(mine.dark) !== plain(dark && inCss(dark, there)))) others.add(name)
    if (mine) continue
    setToken(draft, path, name, inCss(light, there))
    if (dark) setToken(draft, path, name, inCss(dark, there), 'dark')
  }
  for (let size = -1; size < others.size; ) {
    size = others.size
    for (const { name, value: light, dark } of tokens) if (namesIn(`${light} ${dark}`).some((one) => others.has(one))) others.add(name)
  }
  for (const { family, faces } of fonts) {
    if (fontsIn(css.parse(draft.text(path) ?? '').items, path).has(family)) continue
    for (const face of faces) if (face.path) addFace(draft, { ...face, family })
  }
  return tokens.filter(({ name }) => others.has(name))
}
const plain = (value) => (value ?? '').replace(/\s+/g, ' ')

// tokenRules are tokens as rules say them of some elements: {wraps, decls}, for any time and for the dark.
export const tokenRules = (tokens) =>
  [
    { wraps: [], decls: tokens.map(({ name, value: light }) => ({ name, value: light })) },
    { wraps: [DARK], decls: tokens.filter(({ dark }) => dark).map(({ name, dark }) => ({ name, value: dark })) },
  ].filter(({ decls }) => decls.length)

// unpackPage makes a page of another board one of this. It says itself what the tokens say there and not here, unless it
// is to match this board. The components that it has copies of are not here: they are plain elements.
export function unpackPage(draft, file, packed, { match = false } = {}) {
  const said = sent(packed, file)
  const nodes = [...walk(Page.of(said.html).root)].filter((node) => node.type === 'element' && value(node, 'data-component') !== null)
  draft.write(file, css.apply(said.html, nodes.flatMap((node) => setAttr(said.html, node, 'data-component', null))))
  const others = bring(draft, file, said)
  if (!match) for (const { wraps, decls } of tokenRules(others)) addRule(draft, file, ':root', Object.fromEntries(decls.map(({ name, value: to }) => [name, to])), null, wraps)
}
