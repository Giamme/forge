// fonts.js: the typefaces a board brings: font files in its folder, each said by an @font-face of its
// stylesheets, so that a page shows them in a browser as it does on the canvas.
import * as css from './css.js'
import { addressOf, within } from './edit.js'
import { tokensFile } from './links.js'
import { value, walk } from './markup.js'
import { tokensOf } from './tokens.js'

const facesIn = (items) => [...css.walk(items)].filter((item) => item.kind === 'at' && item.name === 'font-face' && item.items)
const said = (face, name) => css.declOf(face, name)?.value.trim() ?? null
const bare = (family) => family?.trim().replace(/^["']|["']$/g, '') ?? ''
// firstOf is the typeface that a style asks for first.
export const firstOf = (value) => bare(value?.split(',')[0])

// facesSaid are the faces that the items of a stylesheet say: {family, addresses, weight, style}.
export const facesSaid = (items) =>
  facesIn(items).flatMap((face) => {
    const family = bare(said(face, 'font-family'))
    const addresses = [...(said(face, 'src') ?? '').matchAll(/url\(\s*["']?([^"')]+)/g)].map(([, address]) => address)
    return family ? [{ family, addresses, weight: said(face, 'font-weight') ?? '400', style: said(face, 'font-style') ?? 'normal' }] : []
  })

// fontsIn are the typefaces that the items of a stylesheet, a file, bring: name -> {family, faces: [{path, weight, style}]}. path is
// a file of the board; null for a face that loads nothing from it. found is what others brought.
export function fontsIn(items, file, found = new Map()) {
  for (const { family, addresses: [address], weight, style } of facesSaid(items)) {
    const font = found.get(family) ?? { family, faces: [] }
    font.faces.push({ path: address ? within(file, address) : null, weight, style })
    found.set(family, font)
  }
  return found
}

// fontsOf are the board's own typefaces, by name.
export function fontsOf(board) {
  const found = new Map()
  for (const file of [...board.texts.keys()].filter((path) => path.endsWith('.css'))) fontsIn(board.sheet(file)?.items ?? [], file, found)
  return [...found.values()].sort((a, b) => a.family.localeCompare(b.family))
}

// looseFonts are the font files in the board's folder that no stylesheet speaks of: somebody put them there, and no
// page can use them yet. They come as fontsOf has them.
export function looseFonts(board) {
  const said = new Set(fontsOf(board).flatMap(({ faces }) => faces.map(({ path }) => path)))
  const files = board.assets.filter(({ path }) => FONT.test(path) && !said.has(path) && !/(^|\/)\.(?!\.\/)/.test(path))
  const read = files.map(({ path }) => ({ path, ...faceOf(path.split('/').at(-1)) }))
  return [...Map.groupBy(read, ({ family }) => family)].map(([family, faces]) => ({ family, faces }))
}

// valueOf is what a style says to have a typeface: its name, and what stands in for it where it does not load.
export function valueOf(family) {
  const kind = /\b(mono|code|console)\b/i.test(family) ? 'monospace' : /\b(serif|slab|antiqua|garamond)\b/i.test(family) && !/\bsans\b/i.test(family) ? 'serif' : 'sans-serif'
  return `"${family}", ${kind}`
}

// namesFont says whether some CSS or HTML names a typeface.
export const namesFont = (text, family) => new RegExp(`["',:;\\s]${family.replace(/[^\w\s]/g, '\\$&')}(?![\\w-])`).test(text)

// isFontUsed says whether a style or a token of the board names a typeface.
export const isFontUsed = (board, family) => [...board.texts].some(([file, text]) => /\.(html|css)$/.test(file) && namesFont(text.replace(/@font-face\s*\{[^}]*\}/g, ''), family))

// SYSTEMS are the typefaces that come with one system or another: a style lists some of them to take what a computer has.
const SYSTEMS =
  /^(system-ui|-apple-system|blinkmacsystemfont|ui-[\w-]+|(sans-)?serif|monospace|cursive|fantasy|math|emoji|inherit|initial|unset|revert(-layer)?|segoe .+|san francisco|sf .+|new york|helvetica.*|arial.*|roboto.*|noto .+|georgia|times.*|courier.*|verdana|tahoma|trebuchet ms|palatino.*|book antiqua|garamond|baskerville|didot|futura|gill sans.*|optima|avenir.*|menlo|monaco|consolas|cascadia .+|lucida .+|calibri|cambria|candara|constantia|corbel|impact|charter|ubuntu.*|cantarell|oxygen.*|dejavu .+|liberation .+|apple .+)$/i

export const isSystemFont = (family) => SYSTEMS.test(family)

// stylesIn are the styles that a page says itself.
const styles = new WeakMap() // page -> [text]
function stylesIn(page) {
  if (!styles.has(page)) {
    const nodes = [...walk(page.root)].filter((node) => node.type === 'element')
    styles.set(page, nodes.flatMap((node) => [node.tag === 'style' && page.text.slice(node.open, node.close), value(node, 'style')].filter(Boolean)))
  }
  return styles.get(page)
}

// askedFor are the typefaces that the board's styles and tokens ask for first, leaving out those that come with a system:
// name -> what stands in for it, in its order.
export function askedFor(board) {
  const lists = tokensOf(board).list.filter(({ kind }) => kind === 'font').map((token) => token.value)
  for (const [file, text] of board.texts) {
    for (const said of file.endsWith('.css') ? [text] : file.endsWith('.html') ? stylesIn(board.page(file)) : []) {
      for (const [, name, list] of said.replace(/@font-face\s*\{[^}]*\}/g, '').matchAll(/(?<![\w-])(font-family|font)\s*:\s*([^;}]+)/g)) lists.push(name === 'font' ? css.expand('font', list.trim())['font-family'] : list)
    }
  }
  const found = new Map()
  for (const list of lists) {
    const [first, ...others] = (list ?? '').replace(/!important/, '').split(',').map(bare)
    if (first && !/[()]/.test(list) && !SYSTEMS.test(first) && !found.has(first)) found.set(first, others)
  }
  return found
}

// facesSay tells the weights and styles of a typeface in a few words: "400, 700, italic".
export function facesSay({ faces }) {
  const weights = [...new Set(faces.map(({ weight }) => weight.replace(/^normal$/, '400').replace(/^bold$/, '700').replace(/\s+/, ' to ')))].sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
  return [...weights, ...(faces.some(({ style }) => /italic|oblique/.test(style)) ? ['italic'] : [])].join(', ')
}

// ---- adding one

export const FONT = /\.(woff2?|ttf|otf)$/i
// fontName is what a font file is called in the board's folder: as it was, for its name says which weight and style it holds.
export const fontName = (file) => file.replace(/^(.*)(\.\w+)$/, (_, stem, ending) => (stem.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'font') + ending.toLowerCase())
const FORMATS = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' }
const WEIGHTS = [[/^(thin|hairline)$/, 100], [/^(extra|ultra)light$/, 200], [/^light$/, 300], [/^(regular|normal|book|roman|upright)$/, 400], [/^medium$/, 500], [/^(semi|demi)(bold)?$/, 600], [/^(extra|ultra)bold$/, 800], [/^bold$/, 700], [/^(black|heavy)$/, 900], [/^[1-9]00$/, null]]
const SLANTED = /^(italic|oblique)$/
const VARIES = /^(variable|var|vf|wght|full)$/
// What else foundries and font services put into a file's name.
const MORE = /^(webfont|latin|ext|cyrillic|greek|vietnamese|all|opsz|wdth|slnt|v\d+|\d+pt)$/
const weightOf = (word) => {
  const found = WEIGHTS.find(([says]) => says.test(word))
  return found ? (found[1] ?? Number(word)) : null
}
const known = (word) => weightOf(word) !== null || SLANTED.test(word) || VARIES.test(word) || MORE.test(word)

// wordsOf takes "SemiBoldItalic", "600italic" or "SourceSans3" apart.
const wordsOf = (name) =>
  name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, (all, a, b, i, whole) => (/^v\d+$/.test(whole) ? all : `${a} ${b}`))
    .replace(/([1-9]00)([a-z])/g, '$1 $2')
    .replace(/\b(semi|demi|extra|ultra) (bold|light)\b/gi, '$1$2')
    .replace(/(thin|light|book|regular|medium|bold|black|heavy)(italic|oblique)\b/gi, '$1 $2')
    .split(' ')

// faceOf reads what a font file holds from its name, as people name them: Inter-SemiBoldItalic.woff2,
// Recursive[wght].ttf, NotoSansJP-VariableFont_wght.ttf, inter-v13-latin-600italic.woff2. The family is only
// what the board calls it, so a poor guess does no harm.
export function faceOf(file) {
  // The hyphen of a name such as D-DIN stays in it.
  const stem = file.replace(/(\.(woff2?|ttf|otf))+$/i, '').replace(/^([A-Z])-(?=[A-Z]{2})/, '$1\u2011')
  const axes = /\[([^\]]*)\]/.exec(stem)?.[1] ?? ''
  const parts = stem.replace(/\[[^\]]*\]/, '').replace(/VariableFont(_[\w,]+)?/i, 'Variable').split(/[-_ .]+/).filter(Boolean)
  const about = []
  // From the end: whole parts that say how it looks, then such words at the end of the name itself.
  while (parts.length > 1 && wordsOf(parts.at(-1)).every((word) => known(word.toLowerCase()))) about.unshift(...wordsOf(parts.pop()))
  const name = parts.flatMap(wordsOf)
  const weighed = about.some((word) => weightOf(word.toLowerCase()) !== null)
  while (name.length > 1 && (weighed ? VARIES : { test: known }).test(name.at(-1).toLowerCase())) about.unshift(name.pop())
  const words = about.map((word) => word.toLowerCase())
  const varies = /wght/i.test(axes) || words.some((word) => VARIES.test(word))
  // "normal" may be said of the slant, beside the weight.
  const weights = words.map(weightOf).filter((weight) => weight !== null)
  return {
    family: name.map((word) => word[0].toUpperCase() + word.slice(1)).join(' ').replace('\u2011', '-'),
    weight: varies ? '100 900' : String(weights.findLast((weight) => weight !== 400) ?? 400),
    style: words.some((word) => SLANTED.test(word)) || /ital/i.test(axes) ? 'italic' : 'normal',
  }
}

// addFace makes a font file of the board a face of a typeface. It is said in the sheet of the tokens, which every page
// links.
export function addFace(draft, { family, path, weight, style }) {
  const sheet = tokensFile(draft)
  const text = draft.text(sheet) ?? ''
  const format = FORMATS[FONT.exec(path)?.[1].toLowerCase()]
  const src = `url("${addressOf(sheet, path)}")${format ? ` format("${format}")` : ''}`
  const block = css.ruleText('@font-face', { 'font-family': `"${family}"`, src, 'font-weight': weight, 'font-style': style }, css.step(text))
  draft.edit(sheet, css.addBlock(text, block, { after: facesIn(css.parse(text).items).at(-1) ?? null }))
}

// addFonts makes font files of the board typefaces of it, and answers their names. A file that a stylesheet spoke of before
// it was there is the typeface that it is there.
export function addFonts(draft, paths) {
  const said = fontsOf(draft.board)
  const families = paths.map((path) => {
    const own = said.find(({ faces }) => faces.some((face) => face.path === path))
    const face = faceOf(path.split('/').at(-1))
    if (!own) addFace(draft, { path, ...face })
    return (own ?? face).family
  })
  return [...new Set(families)]
}

// dropFont takes a typeface off the board, with its files.
export function dropFont(draft, { family, faces }) {
  for (const file of [...draft.board.texts.keys()].filter((path) => path.endsWith('.css'))) {
    for (;;) {
      const text = draft.text(file)
      const face = facesIn(css.parse(text).items).find((one) => bare(said(one, 'font-family')) === family)
      if (!face) break
      draft.edit(file, css.dropBlock(text, face))
    }
  }
  draft.gone.push(...new Set(faces.map(({ path }) => path).filter((path) => path && draft.board.assets.some((asset) => asset.path === path))))
}
