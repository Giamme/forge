// names.js: what a person or an AI calls something, as a file is called. Arrow (left) is arrow-left, Łódź is lodz, and
// Логотип and 東京の店 keep their own letters: every system takes those in a name.

// Latin letters that are no plain ones with an accent, as they are written where there are only plain ones.
const LETTERS = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ı: 'i', ħ: 'h' }

// latin writes the Latin letters of a text without their accents. The marks of another script belong to its letters:
// without them a ガ would be a カ, and й an и.
export const latin = (text) =>
  String(text)
    .normalize('NFKC')
    .replace(/\p{Script=Latin}\p{M}*/gu, (letter) => letter.normalize('NFD').replace(/\p{M}/gu, ''))
    .replace(/[ßæœøđðþłıħ]/giu, (letter) => LETTERS[letter] ?? LETTERS[letter.toLowerCase()].toUpperCase())

// What is seen of an emoji only beside others (the signs that join and colour them, the frame of a key), and the names
// that Windows keeps for its devices, with an ending too.
const UNSEEN = /[\p{Variation_Selector}\p{Me}\u00ad\u200d]/gu
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)$/

// fileName is such a name: small letters and numbers with a dash between the words, at most so many of them. It is empty
// when there is no letter and no number in the text.
export function fileName(text, most = 48) {
  const words = `-${latin(text).toLowerCase().replace(UNSEEN, '').replace(/['’]/g, '')}`.replace(/(?:[^\p{L}\p{M}\p{N}]+\p{M}*)+/gu, '-').slice(1)
  const name = [...words].slice(0, most).join('').replace(/-$/, '')
  return DEVICE.test(name) ? `${name}-1` : name
}
