// links.js: the stylesheets of a page of a board: those it links, and what it says itself.
import { withImports } from './cascade.js'
import { parse } from './css.js'
import { isShared, SHARED } from './board.js'
import { addressOf, within } from './edit.js'
import { elements, insert, value, walk } from './markup.js'

// What dresses the board's components (components.js).
export const SHEET = 'components.css'
// systemSheets are those of the design system that the pages of a board link which uses it, in this order, before any of the
// board's own: so the board may say otherwise.
export const systemSheets = (from) => (from.system ? ['tokens.css', SHEET].map((name) => SHARED + name).filter((path) => from.text(path) !== null) : [])

const isLink = (node) => node.type === 'element' && node.tag === 'link' && /stylesheet/i.test(value(node, 'rel') ?? '')

// sheetIn reads a sheet by its path, {text, items}, null for none. A board has its own read already.
const sheetIn = (draft) => (path) => {
  if (!draft.board && draft.sheet) return draft.sheet(path)
  const text = draft.text(path)
  return text === null ? null : { text, items: parse(text).items }
}

// sheetsFor lists what dresses a page as a draft has it, in the order it weighs: {path, node, text, items, media}. path is
// a linked sheet's, null for a <style> of the page's own, and node the element that links it or holds it. What a sheet imports
// stands before it, with no element of its own and that sheet as via.
export function sheetsFor(draft, file) {
  const page = draft.page(file)
  const list = []
  const read = sheetIn(draft)
  for (const node of walk(page.root)) {
    if (node.type !== 'element' || (node.svg && node.tag !== 'style')) continue
    const path = isLink(node) ? within(file, value(node, 'href') ?? '') : null
    const own = node.tag === 'style' ? styleText(page, node) : null
    const sheet = own === null ? path && read(path) : { text: own, items: parse(own).items }
    if (sheet) list.push(...withImports({ path, node, from: path ?? file, ...sheet, media: value(node, 'media') ?? '' }, read, within))
  }
  return list
}

// styleText is what a <style> of a page says. In a drawing it may stand between the marks that XML has for such a text: they are
// blanks here, so that every place in it stays where it is.
export const styleText = (page, { open, close, svg }) => (svg ? page.text.slice(open, close).replace(/<!\[CDATA\[|\]\]>/g, (mark) => ' '.repeat(mark.length)) : page.text.slice(open, close))

// linkSheet has a page link a stylesheet of its board, before what the page says itself. One of the design system goes before
// the board's own.
export function linkSheet(draft, file, path) {
  // The design system's own pages link its own.
  if (isShared(file) && !isShared(path)) return
  const page = draft.page(file)
  const links = [...walk(page.root)].filter(isLink)
  const pathOf = (node) => within(file, value(node, 'href') ?? '')
  if (links.some((node) => pathOf(node) === path)) return
  const html = `<link rel="stylesheet" href="${addressOf(file, path)}" />`
  const { head } = page
  const isTheirs = isShared(path) && !isShared(file)
  // Its tokens stand before its components.
  const next = isTheirs && links.find((node) => !isShared(pathOf(node) ?? '') || (path === `${SHARED}tokens.css` && pathOf(node) === SHARED + SHEET))
  if (next) draft.edit(file, insert(page.text, next.parent, elements(next.parent).indexOf(next), html))
  else if (links.length) {
    const last = links.at(-1)
    draft.edit(file, insert(page.text, last.parent, elements(last.parent).indexOf(last) + 1, html))
  } else if (head) {
    const first = elements(head).findIndex((n) => n.tag === 'style')
    draft.edit(file, insert(page.text, head, first < 0 ? Infinity : first, html))
  } else {
    const at = elements(page.root)[0]?.start ?? 0
    draft.edit(file, [{ start: at, end: at, text: `${html}\n` }])
  }
}

// linkSystem has a page of a board link the sheets of the design system.
export function linkSystem(draft, file) {
  for (const path of systemSheets(draft)) linkSheet(draft, file, path)
}

// tokensFile is the sheet of the board's tokens, which every page links: a new one where there is none.
export function tokensFile(draft) {
  const { tokensPath, texts } = draft.board
  if (tokensPath) return tokensPath
  for (const file of texts.keys()) if (file.endsWith('.html') && !isShared(file) && draft.text(file) !== null) linkSheet(draft, file, 'tokens.css')
  return 'tokens.css'
}
