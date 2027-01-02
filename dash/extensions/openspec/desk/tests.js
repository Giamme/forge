// tests.js: which test carries the name of which scenario. A name is looked for by its letters and digits alone, for a test
// is called "Code in time", code_in_time, codeInTime or CodeInTime, as its language has it, and the words of a long name
// can stand on two lines. Git finds the places (the actions tests and tests-here), this looks at each of them closer.
import { linesOf } from '../read/paper.js'

const WORDS = /[\p{L}\p{N}]+/gu
const SEVERAL = 3 // words: a shorter name may stand in any sentence, so it has to be all of what a test is called
const MOST = 12 // words that git looks for
const CODE = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d+[a-z]?(?=\s|$|[·:–—-])/ // SHOP-ORD-001 before a name stands for all of it

const wordsOf = (name) => name.match(WORDS) ?? []
const safe = (word) => word.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
const wayTo = (words, between) => words.map(safe).join(between)

// linesFor are the patterns that git is given, one on a line.
export function linesFor(names) {
  const all = names.flatMap((name) => [wayTo(wordsOf(name).slice(0, MOST), '[^[:alnum:]]*'), CODE.exec(name)?.[0]])
  return [...new Set(all.filter(Boolean))].join('\n')
}

// blocksIn takes what git grep printed apart: [{path, from, lines}], lines that follow each other in one file.
function blocksIn(said) {
  const blocks = []
  for (const line of linesOf(said)) {
    const [, path, n, text] = /^(?:[0-9a-f]{7,64}:)?([^\0]+)\0(\d+)\0(.*)$/.exec(line) ?? []
    if (!path) continue
    const last = blocks.at(-1)
    if (last?.path === path && last.from + last.lines.length === Number(n)) last.lines.push(text)
    else blocks.push({ path, from: Number(n), lines: [text] })
  }
  return blocks
}

const isUpper = (letter) => letter !== letter.toLowerCase()
const both = (kind, one, two) => kind.test(one ?? '') && kind.test(two ?? '')
// goOn says that two letters side by side are of one word: "inTime" is two.
const goOn = (one, two) => both(/\p{N}/u, one, two) || (both(/\p{L}/u, one, two) && !(isUpper(two) && !isUpper(one)))

// stands says whether a name that was found in a text is a name there, and no part of a longer word or of a sentence.
function stands(text, at, end, several) {
  if (goOn(text[at - 1], text[at]) || goOn(text[end - 1], text[end])) return false
  if (several) return true
  const line = text.slice(text.lastIndexOf('\n', at - 1) + 1, at)
  const rest = text.slice(end).split('\n', 1)[0]
  return /(?:["'`]|Scenario(?: Outline)?:\s*|\b(?:test|it|should)_?)$/i.test(line) && /^(?:["'`(]|\s*$|\s*[:{])/.test(rest)
}

// testsIn says for each name where it stands: Map(name -> [{path, line}]).
export function testsIn(said, names) {
  const blocks = blocksIn(said).map((one) => ({ ...one, text: one.lines.join('\n') }))
  return new Map(names.map((name) => {
    const words = wordsOf(name)
    const code = CODE.exec(name)?.[0]
    const ways = [words.length && { way: new RegExp(wayTo(words, '[^\\p{L}\\p{N}]*'), 'giu'), several: words.length >= SEVERAL }, code && { way: new RegExp(`${safe(code)}(?![\\p{L}\\p{N}])`, 'gu'), several: true }].filter(Boolean)
    const places = new Map()
    for (const { path, from, text } of blocks) {
      for (const { way, several } of ways) {
        for (const found of text.matchAll(way)) {
          if (!stands(text, found.index, found.index + found[0].length, several)) continue
          const line = from + text.slice(0, found.index).split('\n').length - 1
          places.set(`${path}:${line}`, { path, line })
        }
      }
    }
    return [name, [...places.values()]]
  }))
}
