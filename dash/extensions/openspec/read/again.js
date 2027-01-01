// again.js: where words are that somebody marked, in a text that may be another since. Only letters and figures are held
// against each other: how a text breaks its lines, and which marks of Markdown it has, makes no difference.

const LETTER = /[\p{L}\p{N}\p{M}\p{Sc}%]/u
const AROUND = 60 // letters before and after that are kept with the words
const ENOUGH = 8 // letters that tell a place from others
const LONG = 16 // words of so many letters need nothing around them
const STEPS = [40, 24, 14, ENOUGH]
const LESS = 3 // words on either side that may be others as well

// Letters are those of a text, all small, with the place of each in it.
export class Letters {
  constructor(text) {
    this.text = text
    this.at = []
    let all = ''
    for (let i = 0; i < text.length; ) {
      const one = String.fromCodePoint(text.codePointAt(i))
      if (LETTER.test(one)) {
        const small = one.toLowerCase()
        for (let n = 0; n < small.length; n++) this.at.push(i)
        all += small
      }
      i += one.length
    }
    this.all = all
  }

  // span is the part of the text from one letter up to another.
  span(from, to) {
    const { text, at } = this
    const end = at[to - 1]
    return { from: at[from], to: end + (text.codePointAt(end) > 0xffff ? 2 : 1) }
  }
  // isWhole says whether no word is cut in two at either end of a part.
  isWhole(from, to) {
    const { text } = this
    const part = this.span(from, to)
    return !LETTER.test(text.charAt(part.from - 1)) && !LETTER.test(text.charAt(part.to))
  }
}

const shared = (a, b) => {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}
const sharedEnd = (a, b) => {
  let n = 0
  while (n < a.length && n < b.length && a.at(-1 - n) === b.at(-1 - n)) n++
  return n
}
function placesOf(words, all) {
  const places = []
  for (let n = all.indexOf(words); n >= 0; n = all.indexOf(words, n + 1)) places.push(n)
  return places
}

// placeOf finds marked words in a text, or in the Letters of one: {from, to, how}. how is
//   same   they are there. Of several places it is the one whose surroundings are most like those that they had
//   other  other words stand between what stood around them
//   gone   nothing does: from and to are the same place, right after the word before
// null says that neither they nor what stood around them is there.
export function placeOf({ words, before = '', after = '' }, text) {
  const letters = text instanceof Letters ? text : new Letters(text)
  const { all } = letters
  const [own, left, right] = [words, before, after].map((part) => new Letters(part).all)
  if (!own || !all) return null
  let best = null
  for (const n of placesOf(own, all)) {
    const near = sharedEnd(left, all.slice(Math.max(0, n - AROUND), n)) + shared(right, all.slice(n + own.length, n + own.length + AROUND))
    const sure = near + (letters.isWhole(n, n + own.length) ? 2 : 0)
    if (!best || sure > best.sure) best = { ...letters.span(n, n + own.length), how: 'same', sure, near }
  }
  const isSure = best && (own.length >= LONG || best.near >= ENOUGH || left.length + right.length < ENOUGH)
  if (isSure) return partOf(best)
  const other = between(letters, before, after, own.length)
  return other ?? (best && partOf(best))
}
const partOf = ({ from, to, how }) => ({ from, to, how })

// between is the part of a text between what stood before some words and what stood after them: as much of that as is still
// there on both sides, or else on one of them. Of each side a few words next to them may be others too.
function between(letters, before, after, size) {
  const { all } = letters
  const room = size * 4 + 200
  const spot = (n) => (n ? letters.span(n - 1, n).to : 0)
  const found = (from, to) => (from === to ? { from: spot(from), to: spot(from), how: 'gone' } : { ...letters.span(from, to), how: 'other' })
  const sides = { left: [], right: [] }
  for (let less = 0; less <= LESS; less++) {
    sides.left.push(new Letters(before.trimEnd().split(/\s+/).slice(0, less ? -less : undefined).join(' ')).all)
    sides.right.push(new Letters(after.trimStart().split(/\s+/).slice(less).join(' ')).all)
  }
  const isFirst = sides.left[0].length < ENOUGH // the words stood at the very beginning, or nearly
  const isLast = sides.right[0].length < ENOUGH
  const first = all.startsWith(sides.left[0]) ? sides.left[0].length : 0
  const last = all.length - (all.endsWith(sides.right[0]) ? sides.right[0].length : 0)
  const startsOf = (left, step) => (isFirst ? [first] : left.length < ENOUGH ? [] : placesOf(left.slice(-step), all).map((n) => n + Math.min(step, left.length)))
  const endsOf = (right, step) => (isLast ? [last] : right.length < ENOUGH ? [] : placesOf(right.slice(0, step), all))
  if (!isFirst || !isLast) {
    for (let less = 0; less <= LESS * 2; less++) {
      for (let here = Math.max(0, less - LESS); here <= Math.min(less, LESS); here++) {
        for (const step of STEPS) {
          const ends = endsOf(sides.right[less - here], step)
          const pairs = ends.length ? startsOf(sides.left[here], step).flatMap((from) => ends.filter((to) => to >= from && to - from <= room).map((to) => [from, to])) : []
          if (pairs.length) return found(...pairs.reduce((near, one) => (one[1] - one[0] < near[1] - near[0] ? one : near)))
        }
      }
    }
  }
  // What stands on one side alone has to be there once, and the words go to the end of its sentence, or begin with it.
  for (const step of STEPS.slice(0, 3)) {
    const starts = isFirst ? [] : startsOf(sides.left[0], step)
    if (starts.length === 1) return found(starts[0], upTo(letters, starts[0]))
    const ends = isLast ? [] : endsOf(sides.right[0], step)
    if (ends.length === 1) return found(since(letters, ends[0]), ends[0])
  }
  return null
}

// upTo is the last letter of the sentence, or the line, that goes on at a letter; since is the first one of it.
function upTo({ text, at, all }, n) {
  const from = n ? at[n - 1] : 0
  const end = text.slice(from).search(/[.!?](?=\s|$)|\n/)
  return end < 0 ? all.length : at.findLastIndex((place) => place < from + end) + 1
}
function since({ text, at }, n) {
  const head = text.slice(0, at[n])
  const end = Math.max(head.lastIndexOf('\n'), ...[...head.matchAll(/[.!?](?=\s)/g)].map(({ index }) => index))
  const first = at.findIndex((place) => place > end)
  return first < 0 ? 0 : first
}

const JOINED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u // writings that leave no space between words

// wholeAt is a part of a text without the spaces at its ends, and with the rest of the words that it begins and ends in:
// {from, to}, or null where it has no word at all.
export function wholeAt(text, from, to) {
  if (!LETTER.test(text.slice(from, to))) return null
  while (/\s/.test(text[from])) from++
  while (/\s/.test(text[to - 1])) to--
  const isIn = (i) => i > 0 && i < text.length && LETTER.test(text[i - 1]) && LETTER.test(text[i]) && !JOINED.test(text[i - 1] + text[i])
  while (isIn(from)) from--
  while (isIn(to)) to++
  return { from, to }
}

// eachWord are the words of a text in their order: [{from, to}], without the marks around them.
export const eachWord = (text) => [...text.matchAll(/\S+/g)].flatMap(({ 0: one, index }) => {
  const letters = [...one.matchAll(/[\p{L}\p{N}\p{M}\p{Sc}%]/gu)]
  return letters.length ? [{ from: index + letters[0].index, to: index + letters.at(-1).index + letters.at(-1)[0].length }] : []
})

// wordsAt is a part of a text as a comment keeps it, with what it takes to find it again.
export function wordsAt(text, from, to) {
  const short = (part) => part.replace(/\s+/g, ' ')
  return { words: short(text.slice(from, to)).trim(), before: short(text.slice(Math.max(0, from - AROUND), from)).trimStart(), after: short(text.slice(to, to + AROUND)).trimEnd() }
}

// What a file of Markdown has that no reader sees as words: where links lead, pictures, notes for whoever writes, boxes of
// tasks, the fences of code, and the words with which OpenSpec begins a heading.
const UNSEEN = /<!--[^]*?-->|!\[[^\]\n]*\]\([^)\n]*\)|(?<=\])\([^)\s]+(?:[ \t]+"[^"\n]*")?\)|^#{3,4}[ \t]*(?:Requirement|Scenario):|^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]*\[[ xX]?\]|^[ \t]*(?:`{3,}|~{3,}).*$/gim
// seen is a text of Markdown with spaces in their place, so that everything else stays where it is.
export const seen = (text) => text.replace(UNSEEN, (found) => found.replace(/[^\n]/g, ' '))

export const lineAt = (text, place) => text.slice(0, place).split('\n').length
