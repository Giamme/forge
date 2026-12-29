// diff.js: what changed in a file, taken apart from the way git writes it, so that it reads like the file itself: each
// line with the number it has in its own version, in the same inks.
import { languageOf, LANGUAGES } from '../read/languages.js'
import { inkOf } from './ink.js'

const IMPORT = /^(?:import|from|use|using|package|require|#include|@import)\b/ // says nothing of where one is

// piecesOf answers the places where a file changed, each with a few lines around it:
//   [{ words, lines: [{ was, n, ink }] }]
// words is what git says the piece stands in, such as the function; was is 'new', 'gone' or '' for a line both have, n
// its number after the change, or before it of one that is gone.
export function piecesOf(path, text) {
  const out = []
  let [old, now, end] = [0, 0, 0]
  let lines = null
  for (const line of text.split('\n')) {
    const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line)
    if (head) {
      ;[old, now] = [Number(head[1]), Number(head[2])]
      end = now + Number(head[3] ?? 1)
      out.push({ words: IMPORT.test(head[4]) ? '' : head[4].trim(), lines: (lines = []) })
      // git can be set to leave the space before an empty line away.
    } else if (lines && (line ? line[0] !== '\\' : now < end)) {
      const was = { '+': 'new', '-': 'gone' }[line[0]] ?? ''
      // The mark that begins many a file is only told where it came or went.
      const words = was || now > 1 ? line.slice(1) : line.slice(1).replace(/^\ufeff/, '')
      lines.push({ was, n: was === 'gone' ? old : now, words })
      if (was !== 'new') old++
      if (was !== 'gone') now++
    }
  }
  const id = languageOf(path)
  for (const one of out) {
    // Each version is read by itself: a comment may begin in a line that only one of them has.
    const [before, after] = ['new', 'gone'].map((other) => inkOf(one.lines.filter(({ was }) => was !== other).map(({ words }) => words).join('\n'), { id, ...LANGUAGES[id] }))
    let [i, j] = [0, 0]
    one.lines = one.lines.map(({ was, n }) => {
      const ink = was === 'gone' ? before[i] : after[j]
      if (was !== 'new') i++
      if (was !== 'gone') j++
      return { was, n, ink }
    })
  }
  return out
}

// holds says whether a line of a version stands in one of the pieces.
export const holds = (pieces, line, side = 'after') => pieces.some(({ lines }) => lines.some(({ was, n }) => n === line && (was === 'gone') === (side === 'before')))
