// hidden.js: letters that stand in a log or a title and do not show. Whoever may have their code run by a workflow can
// write them there, and they can say things to an AI that the person beside it never sees. GitHub's hub/hidden.js knows
// the same ones.

// What shows as nothing, or turns the words around it. A joiner, a selector or a tag is one only where it has no
// business: some languages and many emoji are made with them.
const SELECTORS = '\\ufe00-\\ufe0f\\u{e0100}-\\u{e01ef}'
const HIDDEN = [
  '[\\x00-\\x08\\x0b\\x0e-\\x1f\\x7f-\\x9f]|\\r(?!\\n|$)', // what steers a terminal
  '[\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]', // what turns the words around it
  '[\\u034f\\u17b4\\u17b5\\u00ad\\u115f\\u1160\\u180e\\u200b\\u2028\\u2029\\u2060-\\u2064\\u206a-\\u206f\\u3164\\ufeff\\uffa0\\ufff9-\\ufffb]',
  '(?<![^\\x00-\\x7f])[\\u200c\\u200d]|[\\u200c\\u200d](?![^\\x00-\\x7f])',
  `(?<=^|[${SELECTORS}\\x00-\\x22\\x24-\\x29\\x2b-\\x2f\\x3a-\\x7f])[${SELECTORS}]`,
  '(?<!\\u{1f3f4}[\\u{e0020}-\\u{e007e}]{0,8})[\\u{e0000}-\\u{e007f}]', // the flag of a part of a country has a few
].join('|')
const RUNS = new RegExp(`(?:${HIDDEN})+`, 'gu')
const OTHER = /[^\t\n\r\x20-\x7e]|\r(?!\n|$)/ // nearly every line has none of these, and is done
const SPELLED = 100 // rows of hidden letters in a text that are spelled out: of more nobody learns more

const numberOf = (letter) => `U+${letter.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`
const called = (letters) => {
  const all = [...letters]
  return all.length > 3 ? `${numberOf(all[0])} and ${(all.length - 1).toLocaleString('en')} more` : all.map(numberOf).join(' ')
}

// bare is a text without its hidden letters, spelled is one with their numbers in their place.
export const bare = (text) => (OTHER.test(text) ? text.replace(RUNS, '') : text)
export function spelled(text) {
  let n = 0
  return OTHER.test(text) ? text.replace(RUNS, (letters) => (n++ < SPELLED ? `<${called(letters)}>` : '')) : text
}
