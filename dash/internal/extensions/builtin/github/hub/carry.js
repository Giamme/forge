// carry.js: a pull request or an issue as it goes with a message of the person's: what it is, its description, then
// what was said about it, as far as there is room.
import { stateWord } from './shapes.js'
import { listed } from './words.js'

const CUT = '\n… (cut here: the rest is on GitHub)'

export function carried(item, room = 8000) {
  const noun = item.kind === 'pr' ? 'pull request' : 'issue'
  const facts = [
    `By ${item.author}, ${stateWord(item)}.`,
    item.kind === 'pr' && `Its branch ${item.head} goes into ${item.base}.`,
    item.labels.length && `Labels: ${listed(item.labels.map(({ name }) => name))}.`,
    item.milestone && `Milestone: ${item.milestone.title}.`,
    item.url,
  ].filter(Boolean).join(' ')
  const parts = [`GitHub ${noun} #${item.number}: ${item.title}`, facts, item.body.trim() || 'It has no description.', ...(item.comments ?? []).filter(({ hidden }) => !hidden).map(({ who, body }) => `${who} said:\n${body.trim()}`)]
  let text = ''
  for (const part of parts) {
    const next = text ? `${text}\n\n${part}` : part
    if (next.length > room) return text.length + CUT.length + 200 < room ? next.slice(0, room - CUT.length) + CUT : text
    text = next
  }
  return text
}
