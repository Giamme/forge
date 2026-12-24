// words.js: scripts and sounds as an AI reads them. An item of a script stands with its number, which is what the tools
// call it by, and which the page shows beside it.
import { people } from '../doc/cast.js'
import { FOLDER } from '../doc/library.js'
import { length, lines, tidyText, voiceOfName } from '../doc/script.js'
import { bytes, clock, many } from '../view/words.js'

const MOST = 60_000 // characters of one answer

export const listed = (names, most = 12) => `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`
export const clip = (text, most) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text)
export const quoted = (text, most = 60) => `“${clip(text.replace(/\s+/g, ' ').trim(), most)}”`
export const pathOf = (path) => `${FOLDER}/${path}`
const cut = (text) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more: read it from some line on with "from".` : text)

export function itemSay({ kind, text, who, pause }, n) {
  if (kind === 'part') return `${n}. ## ${text}`
  if (kind === 'note') return `${n}. <!-- ${text} -->`
  return `${n}. ${who}: ${tidyText(text).replaceAll('\n', ' / ')}${pause === null ? '' : ` [pause ${Number(pause.toFixed(2))}]`}`
}

// castSay is who speaks, each with the voice they have.
export const castSay = (script) => {
  const all = people(script).map((name) => [name, voiceOfName(script, name).name])
  return all.map(([name, voice]) => (name === voice ? name : `${name} (${voice}’s voice)`)).join(', ')
}

const factsOf = (script) => `${many(lines(script).filter(({ text }) => text.trim()).length, 'line')}, about ${clock(length(script))}`

export const entrySay = ({ path, title, script }, sound = '') => `${pathOf(path)}: ${title}, ${factsOf(script)}, said by ${castSay(script) || 'nobody yet'}${sound}`

// scriptSay is a script whole, or from one of its items on.
export function scriptSay(path, script, { from = 1 } = {}) {
  return cut(
    [`${pathOf(path)}: ${script.title || 'no name yet'}, ${factsOf(script)}`, `Who speaks: ${castSay(script) || 'nobody yet'}`, '', ...script.items.map((item, i) => itemSay(item, i + 1)).slice(from - 1)].join('\n'),
  )
}

export const soundSay = ({ path, seconds, size }) => `${path}: ${clock(seconds)}, ${bytes(size)}`

// mendSay is what check.js found, a line each.
export const mendSay = (found) => found.map(({ n, say }) => (n === null ? `- ${say}` : `- line ${n}: ${say}`)).join('\n')
