// code.js: the words of a line of code in a few tones, for the changes: remarks, texts, numbers and the words of
// the language. It looks at one line at a time, by the kind of the file, and marks nothing it is not sure of. A letter
// that does not show stands there by its number.
import { html, nothing } from '../~kit/html.js'
import { marksOf } from '../hub/diff.js'
import { oddIn } from '../hub/hidden.js'

const SLASH = { line: '//', block: true }
const HASH = { line: '#' }
const words = (text) => new Set(text.split(' '))
const C = 'break case class const continue default do else enum export extends false final finally for from function if import in interface let new null private protected public return static struct super switch this throw true try type typeof var void while yield async await'
const LANGS = [
  [/\.(m?[jt]sx?|cjs|cts|mts|vue|svelte|java|kt|swift|cs|c|h|cc|cpp|hpp|dart|php|scala)$/i, { ...SLASH, words: words(`${C} as fun val func guard protocol namespace using template bool int string readonly satisfies override implements package`) }],
  [/\.go$/i, { ...SLASH, tick: true, words: words('break case chan const continue default defer else fallthrough false for func go goto if import interface map nil package range return select struct switch true type var') }],
  [/\.rs$/i, { ...SLASH, words: words('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type unsafe use where while') }],
  [/\.py$/i, { ...HASH, words: words('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield') }],
  [/\.(rb|ex|exs)$/i, { ...HASH, words: words('alias and begin break case class def defmodule do else elsif end ensure false for if in module next nil not or raise rescue return self super then true unless until when while yield') }],
  [/(\.(sh|bash|zsh|fish|env)|Dockerfile|Makefile)$/i, { ...HASH, words: words('if then else elif fi for in do done while case esac function return export local set') }],
  [/\.(ya?ml|toml|ini|conf)$/i, { ...HASH, words: words('true false null yes no on off'), names: /^(\s*(?:- )?)([\w.-]+)(?=\s*[:=])/ }],
  [/\.(css|scss|less)$/i, { block: true, words: words('') }],
  [/\.json5?$/i, { words: words('true false null') }],
  [/\.sql$/i, { line: '--', words: words('SELECT FROM WHERE AND OR NOT NULL INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE INDEX PRIMARY KEY JOIN LEFT ON AS ORDER BY GROUP LIMIT select from where and or not null insert into values update set delete create table index primary key join left on as order by group limit') }],
]
export const langOf = (path) => LANGS.find(([pattern]) => pattern.test(path))?.[1] ?? null

const PART = /(\/\*.*?(?:\*\/|$))|(\/\/.*$)|(--.*$)|(#.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\w*\b)|([A-Za-z_$][\w$]*)/g
const MOST = 600 // letters of a line that are looked at
const LONGEST = 2000 // letters of a line that are shown: what is longer was written by a program

// toned answers the spans of a line as [from, to, tone].
function toned(text, lang) {
  if (!lang || text.length > MOST) return []
  const spans = []
  if (/^\s*\*( |\/|$)/.test(text) && lang.block) return [[0, text.length, 'remark']] // a line inside a long remark
  const name = lang.names?.exec(text)
  if (name) spans.push([name[1].length, name[0].length, 'word'])
  PART.lastIndex = name?.[0].length ?? 0
  for (let m = PART.exec(text); m; m = PART.exec(text)) {
    const [all, block, slashes, dashes, hash, string, number, word] = m
    const from = m.index
    const to = from + all.length
    if (block && lang.block) spans.push([from, to, 'remark'])
    else if ((slashes && lang.line === '//') || (dashes && lang.line === '--') || (hash && lang.line === '#' && (from === 0 || /\s/.test(text[from - 1])))) {
      spans.push([from, text.length, 'remark'])
      break
    } else if (block || slashes || dashes || hash) PART.lastIndex = from + (block || slashes || dashes ? 2 : 1)
    else if (string) spans.push([from, to, 'text'])
    else if (number) spans.push([from, to, 'number'])
    else if (word && lang.words.has(word)) spans.push([from, to, 'word'])
  }
  return spans
}

// lineOf is a line with its tones, and with the words that changed marked: changed is [[from, to], …].
export function lineOf(text, lang, changed = []) {
  if (!text) return nothing
  if (text.length > LONGEST) return html`${lineOf(text.slice(0, LONGEST), null)}<em>and ${(text.length - LONGEST).toLocaleString('en')} more letters</em>`
  const spans = toned(text, lang)
  const odd = oddIn(text)
  if (!spans.length && !changed.length && !odd.length) return text
  const cuts = [...new Set([0, text.length, ...spans.flatMap(([from, to]) => [from, to]), ...changed.flat(), ...odd.flatMap(({ from, to }) => [from, to])])]
    .filter((at) => !odd.some(({ from, to }) => from < at && at < to))
    .sort((a, b) => a - b)
  return cuts.slice(0, -1).map((from, i) => {
    const own = odd.find((one) => one.from === from)
    const part = own ? (own.alike ? html`<u class="odd" title=${own.about}>${own.name}</u>` : html`<b class="odd" title=${own.about}>${own.name}</b>`) : text.slice(from, cuts[i + 1])
    const tone = spans.find(([start, end]) => start <= from && from < end)?.[2]
    const isNew = changed.some(([start, end]) => start <= from && from < end)
    const shown = tone ? html`<i data-tone=${tone}>${part}</i>` : part
    return isNew ? html`<mark>${shown}</mark>` : shown
  })
}

export const kindOf = ({ kind }) => ({ '+': 'add', '-': 'del' })[kind] ?? nothing
export const signOf = ({ kind }) => ({ '+': '+', '-': '−' })[kind] ?? ''

// fewLines is a few lines of a change, only to read.
export function fewLines(lines, lang, name) {
  const words = marksOf(lines)
  return html`<div class="lines" data-short role="table" aria-label=${name}>${lines.map((line, i) => html`<div class="line" role="row" data-kind=${kindOf(line)}><span class="no" role="cell">${line.old ?? ''}</span><span class="no" role="cell">${line.new ?? ''}</span><span class="sign" role="cell">${signOf(line)}</span><code role="cell">${lineOf(line.text, lang, words.get(i))}</code></div>`)}</div>`
}
