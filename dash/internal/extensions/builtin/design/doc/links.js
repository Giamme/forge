// links.js: the stylesheets of a page of a board: those it links, and what it says itself.
import { parse } from './css.js'
import { within } from './edit.js'
import { elements, insert, value, walk } from './markup.js'

// What dresses the board's components (components.js).
export const SHEET = 'components.css'

const isLink = (node) => node.type === 'element' && node.tag === 'link' && /stylesheet/i.test(value(node, 'rel') ?? '')

// sheetsFor lists what dresses a page as a draft has it, in the order it weighs: {path, node, text, items, media}. path is
// a linked sheet's, null for a <style> of the page's own, and node the element that links it or holds it.
export function sheetsFor(draft, file) {
  const page = draft.page(file)
  const list = []
  for (const node of walk(page.root)) {
    if (node.type !== 'element' || node.svg) continue
    const path = isLink(node) ? within(file, value(node, 'href') ?? '') : null
    const text = node.tag === 'style' ? page.text.slice(node.open, node.close) : path && draft.text(path)
    if (typeof text === 'string') list.push({ path, node, text, items: parse(text).items, media: value(node, 'media') ?? '' })
  }
  return list
}

// linkSheet has a page link a stylesheet of its board, before what the page says itself.
export function linkSheet(draft, file, path) {
  const page = draft.page(file)
  const links = [...walk(page.root)].filter(isLink)
  const depth = file.split('/').length - 1
  const href = `${'../'.repeat(depth)}${path}`
  if (links.some((n) => value(n, 'href')?.replace(/^\.\//, '') === href)) return
  const html = `<link rel="stylesheet" href="${href}" />`
  const { head } = page
  if (links.length) {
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

// tokensFile is the sheet of the board's tokens, which every page links: a new one where there is none.
export function tokensFile(draft) {
  const { tokensPath, texts } = draft.board
  if (tokensPath) return tokensPath
  for (const file of texts.keys()) if (file.endsWith('.html') && draft.text(file) !== null) linkSheet(draft, file, 'tokens.css')
  return 'tokens.css'
}
