// text.js: the words of an element, as its file has them and as a person reads them. A file breaks and
// indents its lines as its writer likes; in the page all of that is single spaces. What is typed into the
// words goes back into the file as it is broken there.
import { decode, escapeText } from './markup.js'

const PIECE = /&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);?|\s+|[\s\S]/giy
// SPACE is the white space that a page draws as one; a no-break space is a letter like any other.
const SPACE = /^[ \t\r\n\f]+$/

// squeeze reads a text of a file as the page shows it: {said, at}, at[i] being where in the file its letter
// i starts. first and last say that it is at the start or the end of its line, where spaces show as none.
export function squeeze(source, { first = false, last = false } = {}) {
  let said = ''
  const at = []
  PIECE.lastIndex = 0
  for (let match = PIECE.exec(source); match; match = PIECE.exec(source)) {
    const [piece] = match
    const end = PIECE.lastIndex
    if (SPACE.test(piece)) {
      if ((!said && first) || (end === source.length && last)) continue
      at.push(match.index)
      said += ' '
      continue
    }
    const letters = piece[0] === '&' ? decode(piece) : piece
    for (let i = 0; i < letters.length; i++) at.push(match.index)
    said += letters
  }
  at.push(source.length)
  return { said, at }
}

// typed writes words into a file.
export const typed = (words) => escapeText(words).replace(/\u00a0/g, '&nbsp;').replace(/\n/g, '<br />')

// retext has a text of a file say something else, and leaves the lines of it that say the same as they are:
// {start, end, text} in the source, or null when nothing changes.
export function retext(source, now, edges) {
  const { said, at } = squeeze(source, edges)
  if (said === now) return null
  let head = 0
  while (head < said.length && head < now.length && said[head] === now[head]) head++
  let tail = 0
  while (tail < said.length - head && tail < now.length - head && said[said.length - 1 - tail] === now[now.length - 1 - tail]) tail++
  const last = at[said.length - 1]
  PIECE.lastIndex = last ?? 0
  // Behind the last letter there may be a line break that shows as nothing: it stays.
  const over = last === undefined ? source.length : last + PIECE.exec(source)[0].length
  const start = !said ? 0 : head < said.length ? at[head] : over
  return { start, end: tail ? at[said.length - tail] : over, text: typed(now.slice(head, now.length - tail)) }
}

// clip is so much of a text as there is room for, to name it by.
export const clip = (text, most) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text)

// apart is how many letters two words differ by.
export function apart(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
