// faces.js: words in another face among those of an element: a part of what it says in another colour, or as a link. Which
// part is said by its letters, from one to another, as they come in the page. Spaces are not counted: a file breaks its
// lines as its writer likes, and a page shows that as one space.
import { asStyle, saysIn } from './components.js'
import { decode, elements, escapeAttr, isInline, isText, Page, runsIn, setAttr, value } from './markup.js'

const PIECE = /&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);?|[ \t\r\n\f]+|[\s\S]/giy
const SPACES = /[ \t\r\n\f]+/g
export const lettersIn = (text) => text.replace(SPACES, '').length

// lettersOf says where each letter that a text of a file shows starts and ends in it.
function lettersOf(source) {
  const letters = []
  PIECE.lastIndex = 0
  for (let match = PIECE.exec(source); match; match = PIECE.exec(source)) {
    if (/^\s/.test(match[0]) && match[0] !== '\u00a0') continue
    for (let i = 0; i < (match[0][0] === '&' ? decode(match[0]).length : 1); i++) letters.push({ start: match.index, end: PIECE.lastIndex })
  }
  return letters
}

// saidIn is how many letters something in a page says.
const saidIn = ({ text }, node) => lettersOf(node.type === 'text' ? text.slice(node.start, node.end) : text.slice(node.start, node.end).replace(/<[^>]*>/g, '')).length

// ---- whose words they are

// isBare says that an element holds one text, and nothing else.
export const isBare = ({ children }) => children.length === 1 && children[0].type === 'text'

// wordsAt is where in an element a part of what it says stands: {key, part}, the element whose words they are, and the part
// by the letters of that one. A text beside other things, such as the icon of a button, is nobody's: {text, part}. So is the
// text of an element that puts what is in it in a row (isRow): some of its words in a face would be a thing of that row.
export function wordsAt(page, node, part, isRow = false) {
  if (isText(page.text, node) && !(isRow && isBare(node))) return { key: node.key, part }
  let first = 0
  for (const kid of node.children) {
    const many = saidIn(page, kid)
    if (many && part.from >= first && part.to <= first + many) {
      const own = { from: part.from - first, to: part.to - first }
      return kid.type === 'text' ? { text: kid, part: own } : wordsAt(page, kid, own)
    }
    first += many
  }
  return null
}

// apartWords has a text that is nobody's stand in an element of its own, and says where the part is then.
export function apartWords(draft, file, key, part, isRow) {
  const page = draft.page(file)
  const at = wordsAt(page, page.node(key), part, isRow)
  if (!at?.text) return at
  const [, before, words] = /^([ \t\r\n\f]*)([^]*?)[ \t\r\n\f]*$/.exec(page.text.slice(at.text.start, at.text.end))
  const start = at.text.start + before.length
  draft.edit(file, [{ start, end: start + words.length, text: `<span>${words}</span>` }])
  return wordsAt(draft.page(file), draft.page(file).node(key), part, isRow)
}

// linesIn are the texts of an element that are of several pieces, words and faces side by side, without the spaces at their
// ends: each piece is a thing by itself where the element puts them in a row.
export function linesIn(page, node) {
  const says = (child) => /\S/.test(page.text.slice(child.start, child.end)) && saidIn(page, child) > 0
  return runsIn(node).map((run) => run.slice(run.findIndex(says), run.findLastIndex(says) + 1)).filter((run) => run.filter(says).length > 1)
}

// gather has each such text stand in an element of its own.
export function gather(draft, file, key) {
  const page = draft.page(file)
  const trimmed = (start, end) => [start + /^\s*/.exec(page.text.slice(start, end))[0].length, start + page.text.slice(start, end).trimEnd().length]
  draft.edit(
    file,
    linesIn(page, page.node(key)).map((run) => {
      const [start, end] = trimmed(run[0].start, run.at(-1).end)
      return { start, end, text: `<span>${page.text.slice(start, end)}</span>` }
    }),
  )
}

// ---- the faces of words

// runsOf takes apart what an element holds: {html, letters, first, chain}, with first the number of its first letter in the
// element, and chain the faces that it stands in, the outer one first. What is no text of its own is one run.
function runsOf({ text }, root) {
  const runs = []
  let first = 0
  const go = (node, chain) => {
    for (const kid of node.children) {
      if (kid.type === 'element' && !kid.alone && isInline(kid)) go(kid, [...chain, { node: kid, open: text.slice(kid.start, kid.open), close: text.slice(kid.close, kid.end) }])
      else {
        const html = text.slice(kid.start, kid.end)
        const words = kid.type === 'text'
        const letters = words ? lettersOf(html) : lettersOf(html.replace(/<[^>]*>/g, ''))
        runs.push({ html, letters, first, chain, words })
        first += letters.length
      }
    }
  }
  go(root, [])
  return runs
}

// partsOf is the same, cut where the part begins and ends; chosen says which are of it. The spaces around it are not.
function partsOf(page, root, { from, to }) {
  return runsOf(page, root).flatMap((run) => {
    const { html, letters, first, words } = run
    const last = first + letters.length
    if (last <= from || first >= to) return [{ ...run, chosen: !letters.length && first > from && first < to }]
    if (!words) return [{ ...run, chosen: true }]
    const start = first <= from ? letters[from - first].start : 0
    const end = last >= to ? letters[to - first - 1].end : html.length
    return [
      { ...run, html: html.slice(0, start), chosen: false },
      { ...run, html: html.slice(start, end), chosen: true },
      { ...run, html: html.slice(end), chosen: false },
    ].filter((part) => part.html)
  })
}

// ---- what a part says of itself

const isColor = ([name]) => name === 'color'
const colorOf = (chain) => chain.reduce((found, { node }) => saysIn(node).findLast(isColor)?.[1] ?? found, null)
const linkOf = (chain) => chain.find(({ node }) => node.tag === 'a') ?? null

// faceOf says of a part of an element's words which colour they are given, null for none and undefined for several, and
// which link they are all of: {key, address, from, to}, with the letters that it has.
export function faceOf(page, root, part) {
  const chosen = partsOf(page, root, part).filter((run) => run.chosen)
  if (!chosen.length) return { color: null, link: null }
  const colors = new Set(chosen.filter(({ letters }) => letters.length).map(({ chain }) => colorOf(chain)))
  const face = linkOf(chosen[0].chain)
  let link = null
  const isIts = ({ chain }) => linkOf(chain)?.node === face.node
  if (face && chosen.every(isIts)) {
    const own = runsOf(page, root).filter(isIts)
    link = { key: face.node.key, address: value(face.node, 'href') ?? '', from: own[0].first, to: own.at(-1).first + own.at(-1).letters.length }
  }
  return { color: colors.size > 1 ? undefined : [...colors][0], link }
}

// ---- another face for a part

// A link, marked words and code have a colour of their own. Another one is said of all of one, whose line has it too then, and
// within it where only a part of it is chosen.
const COLORED = /^(a|mark|code)$/
const isColored = ({ node }) => !!node && COLORED.test(node.tag)
const isSame = (a, b) => a.node === b.node && a.open === b.open

// opens is how the tag of a face starts when its style says something else.
function opens(face, says) {
  const own = Page.of(face.open + face.close)
  return own.edit(setAttr(own.text, elements(own.root)[0], 'style', asStyle(says))).text.slice(0, -face.close.length)
}

// write is the HTML of parts, each in its faces, with those that come one after the other in the same face together.
function write(parts) {
  let html = ''
  const open = []
  const seen = new Set()
  for (const { html: said, chain } of [...parts, { html: '', chain: [] }]) {
    let same = 0
    while (same < open.length && same < chain.length && isSame(open[same], chain[same])) same++
    for (const face of open.splice(same).reverse()) html += face.close
    for (const face of chain.slice(same)) {
      // What was one element and is two now is not called the same twice.
      html += face.node && seen.has(face.node) ? face.open.replace(/\s+id=("[^"]*"|'[^']*'|[^\s>]+)/i, '') : face.open
      if (face.node) seen.add(face.node)
      open.push(face)
    }
    html += said
  }
  return html
}

// put gives the parts that are chosen a face, or takes one from them: without does that to the faces that a part stands in,
// and is told which of them are chosen as a whole. The new one goes into those that all of them stand in, and in each into
// the last that isIn says it of.
function put(draft, file, key, part, without, face, isIn = () => false) {
  const page = draft.page(file)
  const root = page.node(key)
  const cut = partsOf(page, root, part)
  if (!cut.some((run) => run.chosen)) return
  const others = new Set(cut.filter((run) => !run.chosen && run.words && /\S/.test(run.html)).flatMap(({ chain }) => chain.map(({ node }) => node)))
  const isWhole = ({ node }) => !others.has(node)
  const parts = cut.map((run) => (run.chosen ? { ...run, chain: run.chain.flatMap((one) => without(one, isWhole(one))), was: run.chain } : run))
  if (face) {
    const chosen = parts.filter((run) => run.chosen)
    let common = 0
    while (chosen.every(({ chain }) => chain.length > common && isSame(chain[common], chosen[0].chain[common]))) common++
    for (const run of chosen) {
      const last = run.was.findLast(isIn)
      if (last && isWhole(last)) continue // it says so itself
      run.chain = run.chain.toSpliced(Math.max(common, run.chain.findLastIndex(isIn) + 1), 0, face)
    }
  }
  const html = write(parts)
  if (html !== page.text.slice(root.open, root.close)) draft.edit(file, [{ start: root.open, end: root.close, text: html }])
}

// colorWords gives a part of an element's words a colour, or takes the one it has: null.
export function colorWords(draft, file, key, part, color) {
  const other = (face, whole) => {
    const says = saysIn(face.node)
    const next = says.filter((one) => !isColor(one))
    if (color && whole && isColored(face)) next.push(['color', color])
    else if (next.length === says.length) return [face]
    const open = opens(face, next)
    return open === '<span>' ? [] : [{ ...face, open }]
  }
  put(draft, file, key, part, other, color && { open: `<span style="color: ${escapeAttr(color)}">`, close: '</span>' }, isColored)
}

// linkWords has a part of an element's words lead somewhere, or nowhere: null. A link does not stand in another one, and one
// that is all of them gets the other address. isPlain says that the page gives its links no colour: a browser would have them
// blue, so a new one keeps the colour of its words, as it does where they were given one.
export function linkWords(draft, file, key, part, address, { isPlain = false } = {}) {
  const page = draft.page(file)
  const { link, color } = faceOf(page, page.node(key), part)
  if (address !== null && link?.from === part.from && link.to === part.to) return draft.edit(file, setAttr(page.text, page.node(link.key), 'href', address))
  const none = (face) => {
    if (face.node.tag !== 'a') return [face]
    // What it says of its words stays, but not what makes it look as a link does.
    const says = saysIn(face.node).filter(([name, to]) => !name.startsWith('text-decoration') && !(name === 'color' && to === 'inherit'))
    return says.length ? [{ ...face, open: `<span style="${escapeAttr(asStyle(says))}">`, close: '</span>' }] : []
  }
  put(draft, file, key, part, none, address !== null && { open: `<a href="${escapeAttr(address)}"${isPlain || color ? ' style="color: inherit"' : ''}>`, close: '</a>' })
}

// lineLink has the link that some words are in be underlined, as its page or a browser has it, or not.
export function lineLink(draft, file, key, part, isLined) {
  const page = draft.page(file)
  const { link } = faceOf(page, page.node(key), part)
  if (!link) return
  const node = page.node(link.key)
  const says = saysIn(node).filter(([name]) => !name.startsWith('text-decoration'))
  draft.edit(file, setAttr(page.text, node, 'style', asStyle(isLined ? says : [...says, ['text-decoration', 'none']])))
}

// plainWords takes every face from a part of an element's words: the bold and the like, a colour, a link.
export const plainWords = (draft, file, key, part) => put(draft, file, key, part, () => [], null)
