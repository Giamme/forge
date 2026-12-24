// carry.js: a pull request or an issue as it goes with a message of the person's: what it is, its description, then
// what was said about it, as far as there is room. What the page does not show of it stays behind.
import { bare } from './hidden.js'
import { stateWord } from './shapes.js'
import { asShown } from './shown.js'
import { cutTo, listed } from './words.js'

const LEAST = 250 // letters of a part that are worth to be cut out of it

export function carried(item, room = 8000) {
  const noun = item.kind === 'pr' ? 'pull request' : 'issue'
  const facts = [
    `By ${item.author}, ${stateWord(item)}.`,
    item.kind === 'pr' && `Its branch ${item.head} goes into ${item.base}.`,
    item.labels.length && `Labels: ${listed(item.labels.map(({ name }) => name))}.`,
    item.milestone && `Milestone: ${item.milestone.title}.`,
    item.url,
  ].filter(Boolean).join(' ')
  const seen = (body) => bare(asShown(body)).trim()
  const parts = [`GitHub ${noun} #${item.number}: ${bare(item.title)}`, bare(facts), seen(item.body) || 'It has no description.', ...(item.comments ?? []).filter(({ hidden }) => !hidden).map(({ who, body }) => `${who} said:\n${seen(body)}`)]
  let text = ''
  for (const part of parts) {
    const next = text ? `${text}\n\n${part}` : part
    if (next.length > room) return text.length + LEAST < room ? cutTo(next, room) : text
    text = next
  }
  return text
}
