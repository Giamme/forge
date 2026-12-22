// ink.js: a program's text with its comments, its strings, its numbers and the words of its language set apart, so that
// the code reads as in an editor. It goes by patterns, like the scanner: right for the eye, not for a compiler.
import { found } from '../read/bare.js'

const WORDS = new Set(
  'abstract and as assert async await begin break case catch chan class const continue crate declare def default defer defp del do elif else elseif elsif end enum except export extends extern false False final finally fn for foreach from func function global go goto if impl implements import in instanceof interface internal is lambda let loop local match message mod module mut namespace new nil None nonlocal not null object of operator or override package pass priv private protected proto pub public raise readonly record rescue return sealed select self service static struct super switch template then this throw throws trait true True try type typeof undefined union unless unsafe until use using val var virtual void when where while with yield'.split(' '),
)
// Languages whose words are others, or are names as often as not.
const PLAIN = new Set(['css', 'html', 'sql', 'sh', 'prisma', 'tf', 'pl', 'hs'])
const MOST = 5000 // of more lines only the comments and strings are set apart

// inkOf answers the lines of a text, each as pieces: [[words, what]], what being 'quiet', 'text', 'word', 'number' or ''.
export function inkOf(text, { id = '', comments = '' } = {}) {
  const out = [[]]
  const put = (words, what) => {
    words.split('\n').forEach((part, i) => {
      if (i) out.push([])
      const line = out[out.length - 1]
      if (!part) return
      if (line.length && line[line.length - 1][1] === what) line[line.length - 1][0] += part
      else line.push([part, what])
    })
  }
  const words = !PLAIN.has(id) && !!comments && text.length < MOST * 60
  const code = (piece) => {
    if (!words) return put(piece, '')
    let from = 0
    // Not the names after a dot, nor those a colon follows: there they are fields.
    for (const match of piece.matchAll(/(?<![\w$.@#-])(?:\d[\w.]*|[A-Za-z]+)(?![\w$-]|\s*:(?!:))/g)) {
      const what = /^\d/.test(match[0]) ? 'number' : WORDS.has(match[0]) ? 'word' : ''
      if (!what) continue
      put(piece.slice(from, match.index), '')
      put(match[0], what)
      from = match.index + match[0].length
    }
    return put(piece.slice(from), '')
  }
  let from = 0
  for (const { at, words: piece, comment } of comments ? found(text, comments) : []) {
    code(text.slice(from, at))
    put(piece, comment ? 'quiet' : 'text')
    from = at + piece.length
  }
  code(text.slice(from))
  return out
}
