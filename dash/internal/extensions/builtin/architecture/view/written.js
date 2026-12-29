// written.js: what stands on the card of a function or a type: its code, in as many columns as it takes, set so that a
// card shows all of what is not very long. From afar the lines are strips, from near by they are words. Of one that
// changed the lines that went stand where they were, before those that came.
import { linesOf } from '../map/things.js'
import { languageOf, LANGUAGES } from '../read/languages.js'
import { inkOf } from './ink.js'

// In the units of the file it stands in: a column of a card, what it keeps free, the room for the name, and how far one
// line is under the other. letter is how wide a letter is, in units of a line's height.
export const CARD = { width: 232, pad: 11, head: 27, line: 6.6, size: 4.6, letter: 0.602, most: 44, columns: 5 }
const TAB = 3 // letters

const once = (part, name, make) => ((part.made ??= {})[name] ??= make())
const wide = (text) => {
  let at = 0
  for (const letter of text) at += letter === '\t' ? TAB : 1
  return at
}
const rowsOf = (one) => (one.rows ??= one.raw.split('\n'))
const bareOf = (one) => (one.bared ??= one.text.split('\n'))

// writtenOf are the lines of a thing, each [its number, 'new', 'gone' or '', where it is written]. What the comment over
// it says stands beside its name.
const writtenOf = (part) =>
  once(part, 'written', () => {
    const { thing, one, old, diff } = part
    const own = (of, { line }, n) => n >= line || !!(bareOf(of)[n - 1] ?? '').trim()
    const all = diff
      ? diff.flatMap(([was, is]) => (is !== null ? (own(one, thing, is) ? [[is, was === null ? 'new' : '', one]] : []) : own(old.one, old.thing, was) ? [[was, 'gone', old.one]] : []))
      : linesOf(thing).filter((n) => own(one, thing, n)).map((n) => [n, '', one])
    while (all.length > 1 && !(rowsOf(all.at(-1)[2])[all.at(-1)[0] - 1] ?? '').trim()) all.pop()
    return all
  })

// pageOf says which lines stand on a card and how: { lines, columns, rows, left, indent }, left how many of them found no
// place, indent how far all of them are in. show: 'before' leaves out what came, 'after' what went.
export const pageOf = (part, show = 'both') =>
  once(part, part.diff ? `page ${show}` : 'page', () => {
    const all = writtenOf(part)
    const columns = Math.min(CARD.columns, Math.max(1, Math.ceil(all.length / CARD.most)))
    const rows = Math.min(CARD.most, Math.ceil(all.length / columns))
    const shown = part.diff && show !== 'both' ? all.filter(([, was]) => was !== (show === 'before' ? 'new' : 'gone')) : all
    const lines = shown.slice(0, columns * rows)
    const indent = Math.min(...lines.map(([n, , one]) => rowsOf(one)[n - 1] ?? '').filter((row) => row.trim()).map((row) => wide(/^\s*/.exec(row)[0])), 40)
    return { lines, columns, rows, left: shown.length - lines.length, indent }
  })

// sizeOf is how large such a card is.
export function sizeOf(part) {
  const { columns, rows } = pageOf(part)
  return { width: CARD.width * columns, height: Math.round(Math.max(52, CARD.head + rows * CARD.line + CARD.pad)) }
}

// inkedOf is the code of a part, a line for each row of its page: [[words, what, place]], place in letters from the left.
const inks = new WeakMap()
export const inkedOf = (part, show = 'both') =>
  once(part, part.diff ? `inked ${show}` : 'inked', () => {
    const language = languageOf(part.path)
    const { lines, indent } = pageOf(part, show)
    return lines.map(([n, , one]) => {
      if (!inks.has(one)) inks.set(one, inkOf(one.raw, { id: language, ...LANGUAGES[language] }))
      let at = -indent
      const out = []
      for (const [words, what] of inks.get(one)[n - 1] ?? []) {
        const from = at
        at += wide(words)
        if (words.trim()) out.push([words.replaceAll('\t', ' '.repeat(TAB)), what, from])
      }
      return out
    })
  })

// stripsOf are the same lines as small bars, in the units of the card: a path for each ink, 'new' and 'gone' for those of
// lines that came and went. Each path knows its bars, for a pen that writes shapes (pen.js).
export const stripsOf = (part, show = 'both') =>
  once(part, part.diff ? `strips ${show}` : 'strips', () => {
    const { lines, rows } = pageOf(part, show)
    const out = {}
    const most = (CARD.width - CARD.pad * 2) / (CARD.size * CARD.letter)
    inkedOf(part, show).forEach((line, i) => {
      const x = Math.floor(i / rows) * CARD.width + CARD.pad
      const y = CARD.head + (i % rows) * CARD.line + CARD.line * 0.24
      for (const [words, what, from] of line) {
        for (const { index, 0: word } of words.matchAll(/\S+(?: \S+)*/g)) {
          const start = Math.max(0, from + index)
          const long = Math.min(most, from + index + word.length) - start
          if (long <= 0) continue
          const path = (out[lines[i][1] || what || 'plain'] ??= Object.assign(new Path2D(), { bars: [] }))
          const bar = [x + start * CARD.size * CARD.letter, y, long * CARD.size * CARD.letter, CARD.line * 0.46]
          path.rect(...bar)
          path.bars.push(bar)
        }
      }
    })
    return out
  })
