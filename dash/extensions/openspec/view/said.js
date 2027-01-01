// said.js: what a requirement says, and what of it is another than before. Words that came are marked, and so are those that
// went, in the place where they stood. A text that is more than plain sentences, with a list or a table in it, is drawn as
// Markdown, and held against the one before block by block.
import { html, nothing } from '../~kit/html.js'
import { codeIn } from '../read/paper.js'
import { alike, differences } from '../read/words.js'

const MARKS = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|__([^_\n]+)__|(?<![\w*])\*([^*\s][^*\n]*)\*(?![\w*])|\[([^\]\n]+)\]\([^)\s]+\)/g
const NEAR = 0.35 // how much two blocks have in common at least for one to be the other, with other words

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

// blocksOf takes a text apart at its empty lines, but for those in code: [{plain, text}].
export function blocksOf(text) {
  const lines = text.split('\n')
  const code = codeIn(lines)
  const blocks = []
  let own = []
  const end = () => {
    if (own.length) blocks.push({ text: own.join('\n'), plain: own.every((line) => PLAIN.test(line)) })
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

const spaced = (text) => text.replace(/\s+/g, ' ').trim()
// mark draws words in a mark, and the space before and after them beside it.
function mark(text, draw) {
  const [, before, words, after] = /^(\s*)(.*?)(\s*)$/s.exec(text)
  return words ? html`${before}${draw(inline(words))}${after}` : text
}
// marked are the words of a block, or of a step, with those marked that are others than in the one before.
export const marked = (before, after) =>
  differences(spaced(before), spaced(after)).map(({ same, gone, come }) => (same !== undefined ? inline(same) : html`${gone ? mark(gone, (words) => html`<del>${words}</del>`) : nothing}${gone && come && !/\s$/.test(gone) ? ' ' : nothing}${come ? mark(come, (words) => html`<ins>${words}</ins>`) : nothing}`))

// pairsOf lays the blocks of two texts side by side, in the order in which somebody reads them: [[before, after]], null for
// one that only the other side has.
export function pairsOf(before, after) {
  const pairs = []
  let from = 0
  for (const one of after) {
    const same = before.findIndex((old, i) => i >= from && spaced(old.text) === spaced(one.text))
    const near = same >= 0 ? same : before.findIndex((old, i) => i >= from && old.plain && one.plain && alike(differences(spaced(old.text), spaced(one.text))) >= NEAR)
    if (near < 0) {
      pairs.push([null, one])
      continue
    }
    for (; from < near; from++) pairs.push([before[from], null])
    pairs.push([before[near], one])
    from = near + 1
  }
  for (; from < before.length; from++) pairs.push([before[from], null])
  return pairs
}

// changed is a text with what is another in it than in the one before.
export const changed = (before, after) =>
  pairsOf(blocksOf(before), blocksOf(after)).map(([old, now]) => {
    if (!old) return html`<div class="came">${block(now)}</div>`
    if (!now) return html`<div class="went">${block(old)}</div>`
    return now.plain && spaced(old.text) !== spaced(now.text) ? html`<p>${marked(old.text, now.text)}</p>` : block(now)
  })
