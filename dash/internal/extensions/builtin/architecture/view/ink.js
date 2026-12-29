// ink.js: a program's text with its comments, its strings, its numbers and the words of its language set apart, so that
// the code reads as in an editor. It goes by patterns, like the scanner: right for the eye, not for a compiler.
import { found } from '../read/bare.js'
import { isMarkup } from '../read/languages.js'

const words = (all) => new Set(all.split(' '))
const script = words('abstract as async await break case catch class const continue declare default delete do else enum export extends false finally for from function if implements import in instanceof interface is keyof let namespace new null of private protected public readonly return satisfies static super switch this throw true try type typeof undefined var void while yield')
const WORDS = {
  ts: script,
  js: script,
  vue: script,
  svelte: script,
  astro: script,
  go: words('break case chan const continue default defer else fallthrough false for func go goto if import interface map nil package range return select struct switch true type var'),
  py: words('and as assert async await break case class continue def del elif else except False finally for from global if import in is lambda match None nonlocal not or pass raise return self True try while with yield'),
  rb: words('alias and begin break case class def do else elsif end ensure false for if in module next nil not or private protected public raise rescue retry return self super then true unless until when while yield'),
  rs: words('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while'),
}
// What the others have between them.
const OTHERS = words('abstract and as assert async await begin break case catch class const continue def default defer defp del do elif else elseif elsif end enum except export extends extern false final finally fn for foreach from func function global goto if impl implements import in instanceof interface internal is let local match message module mut namespace new nil not null object of operator or override package priv private protected pub public raise readonly record return sealed self service static struct super switch template then this throw throws trait true try type typeof union unless unsafe until use using val var virtual void when where while with yield')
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
  const own = !PLAIN.has(id) && !(isMarkup(id) && id !== 'razor') && !!comments && text.length < MOST * 60 && (WORDS[id] ?? OTHERS)
  const code = (piece) => {
    if (!own) return put(piece, '')
    // What stands between two tags is said to people.
    const said = own === script ? [...piece.matchAll(/>([^<>{}=;()]*\w[^<>{}=;()]*)(?=<\/|<\w|\{)/g)].map(({ index, 0: all }) => [index, index + all.length]) : []
    let from = 0
    // Not the names after a dot, nor those a colon or a = follows: there they are fields.
    for (const match of piece.matchAll(/(?<![\w$.@#-])(?:\d[\w.]*|[A-Za-z]+)(?![\w$-]|\s*:(?!:)|\s*=(?![=>]))/g)) {
      const what = /^\d/.test(match[0]) ? 'number' : own.has(match[0]) ? 'word' : ''
      if (!what || said.some(([a, b]) => match.index > a && match.index < b)) continue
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
