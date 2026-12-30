// told.js: a comparison as it is read: the groups its changes stand in, the key its note is kept under, and all of it
// written as Markdown, for a pull request, a message or an AI.
import { unmappedWords, wordsOf } from './compare.js'
import { feltWords } from './felt.js'
import { many } from './names.js'

const GROUPS = [
  { title: 'Look at these first', has: (one) => one.tone === 'bad' },
  { title: 'Parts and links', has: (one) => ['part', 'link', 'system', 'moved', 'cycle', 'rule', 'gap'].includes(one.kind) },
  { title: 'What it answers, stores and needs', has: (one) => ['route', 'page', 'command', 'take', 'table', 'setting', 'package'].includes(one.kind) },
  { title: 'Inside the parts', has: () => true },
]

// grouped answers [{title, own: changes}], those that say most first, without the groups that would be empty.
export function grouped(changes) {
  const left = new Set(changes)
  return GROUPS.map(({ title, has }) => {
    const own = [...left].filter(has)
    own.forEach((one) => left.delete(one))
    return { title, own }
  }).filter(({ own }) => own.length)
}

export const noteKey = ({ one, two, now }) => `${one.slice(0, 12)}..${now ? 'now' : two.slice(0, 12)}`
export const nameOfEnd = (ref, commit) => (/^[0-9a-f]{12,}$/.test(ref) ? commit.slice(0, 8) : ref)

// placesOf lists where something is, each once: ['path:line'].
export const placesOf = (at) => [...new Set(at.filter(({ line }) => line > 0).map(({ path, line }) => `${path}:${line}`))]

// markdownOf writes a comparison: {title, headline, changes, from, to, one, two, now} of an atlas, with the note
// somebody wrote of it, and how far it is felt where that was looked for (map/felt.js). most is how many places of a
// change are named; within a pull request, which has a title and its branches itself, it does not say those again.
export function markdownOf({ compare, atlas, book, felt = null, most = 3, within = false }) {
  const note = book.notes[noteKey(compare)]
  const { root: { changed }, unmapped } = atlas
  const files = [...(changed || !unmapped.length ? [`${many(changed, 'file')} changed.`] : []), unmappedWords(atlas, (path) => `\`${path}\``)].join(' ').trim()
  const ends = `From \`${nameOfEnd(compare.from, compare.one)}\` to \`${compare.now ? 'now' : nameOfEnd(compare.to, compare.two)}\`, ${files}`
  const lines = [within ? '## What it does to the architecture' : `## Architecture: ${compare.title}`, '', `**${compare.headline}.**${within ? '' : ` ${ends}`}`]
  if (note) lines.push('', note.text)
  for (const { title, own } of grouped(compare.changes)) {
    lines.push('', `### ${title}`, '')
    for (const one of own) {
      const at = placesOf(one.at)
      const why = one.was === 'new' && one.broken?.rule?.why
      lines.push(`- ${wordsOf(atlas, one.say)}${at.length ? ` (${at.slice(0, most).map((place) => `\`${place}\``).join(', ')}${at.length > most ? `, and ${at.length - most} more` : ''})` : ''}${why ? `. ${why}` : ''}`)
    }
  }
  if (felt?.starts.length) lines.push('', '### How far it is felt', '', ...feltWords(atlas, felt))
  return `${lines.join('\n')}\n`
}
