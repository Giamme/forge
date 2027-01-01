// said.js: what a requirement says, and what of it is another than before. Words that came are marked, and so are those that
// went, in the place where they stood. A text that is more than plain sentences, with code or a table in it, is drawn as
// Markdown, and held against the one before block by block; a list, line by line.
import { html, nothing } from '../~kit/html.js'
import { codeIn } from '../read/paper.js'
import { pairsOf, spaced } from '../read/pairs.js'
import { differences } from '../read/words.js'

const MARKS = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|__([^_\n]+)__|(?<![\w*])\*([^*\s][^*\n]*)\*(?![\w*])|\[([^\]\n]+)\]\([^)\s]+\)/g

// inline are the words of a text with the marks that Markdown has inside of a line. A link is its words alone.
export function inline(text) {
  const parts = []
  let at = 0
  for (const { 0: whole, 1: code, 2: fat, 3: strong, 4: slant, 5: link, index } of text.matchAll(MARKS)) {
    if (index > at) parts.push(text.slice(at, index))
    parts.push(code ? html`<code>${code}</code>` : (fat ?? strong) ? html`<strong>${fat ?? strong}</strong>` : slant ? html`<em>${slant}</em>` : link)
    at = index + whole.length
  }
  if (at < text.length) parts.push(text.slice(at))
  return parts
}

const PLAIN = /^(?! {0,3}(?:[-*+]|\d{1,9}[.)]|#{1,6}|>)(?:\s|$)| {0,3}(?:```|~~~)|\s*\||\s*<[a-z!/])/i

// itemsOf are the lines of a block that is a list with no other list in it, [{text}], or null.
function itemsOf(lines) {
  const items = []
  for (const line of lines) {
    const [, text] = /^[-*+] +(?!\[[ xX]?\])(\S.*)$/.exec(line) ?? []
    if (text) items.push({ text })
    else if (items.length && /^ {2,}(?![-*+] |\d+[.)] )\S/.test(line)) items.at(-1).text += ` ${line.trim()}`
    else return null
  }
  return items
}

// blocksOf takes a text apart at its empty lines, but for those in code: [{text, plain, items}].
export function blocksOf(text) {
  const lines = text.split('\n')
  const code = codeIn(lines)
  const blocks = []
  let own = []
  const end = () => {
    if (own.length) blocks.push({ text: own.join('\n'), plain: own.every((line) => PLAIN.test(line)), items: itemsOf(own) })
    own = []
  }
  lines.forEach((line, i) => {
    if (!line.trim() && !code[i]) end()
    else own.push(line)
  })
  end()
  return blocks
}

const block = ({ plain, text }) => (plain ? html`<p>${inline(text)}</p>` : html`<fd-markdown .text=${text}></fd-markdown>`)
// said is a text as it is.
export const said = (text) => blocksOf(text).map(block)

// mark draws words in a mark, and the space before and after them beside it.
function mark(text, draw) {
  const [, before, words, after] = /^(\s*)(.*?)(\s*)$/s.exec(text)
  return words ? html`${before}${draw(inline(words))}${after}` : text
}
// marked are the words of a block, or of a step, with those marked that are others than in the one before.
export const marked = (before, after) =>
  differences(spaced(before), spaced(after)).map(({ same, gone, come }) => (same !== undefined ? inline(same) : html`${gone ? mark(gone, (words) => html`<del>${words}</del>`) : nothing}${gone && come && !/\s$/.test(gone) ? ' ' : nothing}${come ? mark(come, (words) => html`<ins>${words}</ins>`) : nothing}`))

const listed = (pairs) => html`<ul class="listed">${pairs.map(([old, now]) => html`<li>${!old ? html`<ins>${inline(now.text)}</ins>` : !now ? html`<del>${inline(old.text)}</del>` : marked(old.text, now.text)}</li>`)}</ul>`
const canBe = (old, one) => (old.plain && one.plain) || !!(old.items && one.items)

// changed is a text with what is another in it than in the one before.
export const changed = (before, after) =>
  pairsOf(blocksOf(before), blocksOf(after), canBe).map(([old, now]) => {
    if (!old) return html`<div class="came">${block(now)}</div>`
    if (!now) return html`<div class="went">${block(old)}</div>`
    if (spaced(old.text) === spaced(now.text)) return block(now)
    return now.items ? listed(pairsOf(old.items, now.items)) : html`<p>${marked(old.text, now.text)}</p>`
  })
