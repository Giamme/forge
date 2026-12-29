// Letters that stand in a text and do not show, or show as others do. With them a line of code can do other than it
// reads, and a goal can tell a model what the person who sent it never saw. The GitHub and CI extensions go by the
// same rules (hub/hidden.js of each).
import { list } from './controls'

// What shows as nothing, or turns the words around it. A joiner, a selector or a tag is one only where it has no
// business: some languages and many emoji are made with them.
const SELECTORS = '\\ufe00-\\ufe0f\\u{e0100}-\\u{e01ef}'
const TURNS = '\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069'
const HIDDEN = [
  '[\\x00-\\x08\\x0b\\x0e-\\x1f\\x7f-\\x9f]|\\r(?!\\n|$)', // what steers a terminal
  `[${TURNS}]`,
  '[\\u034f\\u17b4\\u17b5\\u00ad\\u115f\\u1160\\u180e\\u200b\\u2028\\u2029\\u2060-\\u2064\\u206a-\\u206f\\u3164\\ufeff\\uffa0\\ufff9-\\ufffb]',
  '(?<![^\\x00-\\x7f])[\\u200c\\u200d]|[\\u200c\\u200d](?![^\\x00-\\x7f])',
  `(?<=^|[${SELECTORS}\\x00-\\x22\\x24-\\x29\\x2b-\\x2f\\x3a-\\x7f])[${SELECTORS}]`,
  '(?<!\\u{1f3f4}[\\u{e0020}-\\u{e007e}]{0,8})[\\u{e0000}-\\u{e007f}]', // the flag of a part of a country has a few
].join('|')
const RUNS = new RegExp(`(?:${HIDDEN})+`, 'gu')
const TURNING = new RegExp(`[${TURNS}]`, 'u')

// Letters of the Cyrillic and the Greek alphabet, each with the Latin one it looks like.
const LOOKS = new Map(
  '0430a 0435e 043eo 0440p 0441c 0443y 0445x 0455s 0456i 0458j 04bbh 04cfl 0501d 051bq 051dw 0410A 0412B 0415E 041aK 041cM 041dH 041eO 0420P 0421C 0422T 0423Y 0425X 0405S 0406I 0408J 03bfo 0391A 0392B 0395E 0396Z 0397H 0399I 039aK 039cM 039dN 039fO 03a1P 03a4T 03a5Y 03a7X'
    .split(' ')
    .map((one) => [String.fromCharCode(parseInt(one.slice(0, 4), 16)), one[4]]),
)
const LIKE = new RegExp(`[${[...LOOKS.keys()].join('')}]`, 'g')
const WORDS = /[\p{L}\p{M}\p{N}_$]+/gu

const OTHER = /[^\t\n\r\x20-\x7e]|\r(?!\n|$)/ // nearly every line has none of these, and is done
const NAMED = 3 // letters of a row of hidden ones that are named
const SPELLED = 100 // rows of hidden letters in a text that are spelled out: of more nobody learns more

const numberOf = (letter: string) => `U+${letter.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`

function called(letters: string): string {
  const all = [...letters]
  return all.length > NAMED ? `${numberOf(all[0])} and ${(all.length - 1).toLocaleString('en')} more` : all.map(numberOf).join(' ')
}

// Odd is a part of a line that is not what it looks like.
export interface Odd {
  from: number
  to: number
  name: string // hidden: the numbers of its letters, "U+202E"; alike: the letter
  about: string
  alike: boolean // a letter that shows, but is not the one it looks like
}

// oddIn finds what of a line is not what it looks like, in its order.
export function oddIn(line: string): Odd[] {
  if (!OTHER.test(line)) return []
  const hidden = [...line.matchAll(RUNS)].map(({ 0: letters, index }) => ({
    from: index,
    to: index + letters.length,
    name: called(letters),
    about: TURNING.test(letters) ? 'It turns the letters around it: they show in another order than they run' : 'It does not show',
    alike: false,
  }))
  const alike = [...line.matchAll(WORDS)]
    .filter(([word]) => /[A-Za-z]/.test(word))
    .flatMap(({ 0: word, index: at }) =>
      [...word.matchAll(LIKE)].map(({ 0: letter, index }) => ({
        from: at + index,
        to: at + index + 1,
        name: letter,
        about: `${numberOf(letter)}, of another alphabet: it only looks like ${LOOKS.get(letter)}`,
        alike: true,
      })),
    )
  return [...hidden, ...alike].sort((a, b) => a.from - b.from)
}

// partsOf is a line in the parts it is drawn in: plain text, and each part that is not what it looks like.
export function partsOf(line: string): (string | Odd)[] {
  const parts: (string | Odd)[] = []
  let done = 0
  for (const odd of oddIn(line)) {
    if (odd.from > done) parts.push(line.slice(done, odd.from))
    parts.push(odd)
    done = odd.to
  }
  if (done < line.length || !parts.length) parts.push(line.slice(done))
  return parts
}

// named is some of those names in a sentence: "U+202E, U+200B, U+2066 and 2 more".
export const named = (names: string[]): string => list(names.length > NAMED ? [...names.slice(0, NAMED), `${names.length - NAMED} more`] : names)

// The marks that say which way a word runs are at home in a text of these alphabets.
const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u
const MARKS = /^[\u061c\u200e\u200f]+$/

// unseen are the letters of a message that whoever writes it does not see, and a model reads: their names, each once.
export function unseen(text: string): string[] {
  const own = RIGHT_TO_LEFT.test(text) ? MARKS : null
  return [...new Set(oddIn(text).flatMap(({ from, to, name, alike }) => (alike || own?.test(text.slice(from, to)) ? [] : [name])))]
}

// spelled is a text with the numbers of its hidden letters in their place, bare is one without them.
export function spelled(text: string): string {
  let n = 0
  return OTHER.test(text) ? text.replace(RUNS, (letters) => (n++ < SPELLED ? `<${called(letters)}>` : '')) : text
}

export const bare = (text: string): string => (OTHER.test(text) ? text.replace(RUNS, '') : text)
