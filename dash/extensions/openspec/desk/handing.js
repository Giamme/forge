// handing.js: the comments on a change as they go to who changes it: each with its number, the words that it is on, where those
// stand, and what was said.
import { whereIs } from './where.js'
import { clip, plural, upper } from './words.js'

const ROOM = 28_000 // letters of a message: the chat takes a few more
const WORDS = 240 // letters of the words that one is on. The file has the rest
const indented = (text) => text.trim().split('\n').map((line) => (line.trim() ? `   ${line}` : '')).join('\n')

const NOTES = { other: 'the words are others now', gone: 'the words are gone', lost: 'the words are gone', before: 'the change takes these words away' }

// itemText is one of them: its number, where it is, and what was said on it so far. who(one) is how the one is called who said
// something, and I for who hands them over.
export function itemText(comment, change, { spec, who = (one) => one.by } = {}) {
  const { path, line, how } = whereIs(comment, change, spec)
  const { n, words, requirement, text, answers } = comment
  const on = words ? `On “${clip(words, WORDS)}”` : requirement ? 'On all of it' : 'On this file'
  const by = who(comment)
  const place = [requirement && `“${requirement}”`, line ? `${path}:${line}` : path, NOTES[how], by && by !== 'I' && `said by ${by}`].filter(Boolean).join(', ')
  const more = answers.map((one) => `${one.agent ? `${one.by || 'An AI'} answered` : `Then ${who(one) || 'somebody'} said`}:\n${one.text.trim()}`)
  return [`${n}. ${on} (${place})`, indented([text, ...more].join('\n'))].join('\n')
}

// listed has as many of them as there is room for, and says that there are more.
function listed(comments, change, how, room) {
  const parts = []
  let left = room
  for (const comment of comments) {
    const part = itemText(comment, change, how)
    if (part.length + 2 > left && parts.length) {
      parts.push(`And ${comments.length - parts.length} more, which the change’s comments.json has.`)
      break
    }
    parts.push(part.slice(0, left))
    left -= part.length + 2
  }
  return parts.join('\n\n')
}

// forWriter is what the person says to the Writer with them.
export function forWriter(change, comments, how) {
  const one = comments.length === 1
  const head = `${upper(one ? 'here is a comment' : `here are ${plural(comments.length, 'comment')}`)} on “${change.title}”. Change what ${one ? 'it asks' : 'they ask'} for, and answer ${one ? 'it' : 'each'} by its number.`
  return `${head}\n\n${listed(comments, change, how, ROOM - head.length)}`
}

// forAnyone is the same for an agent that runs somewhere else, and for a person.
export function forAnyone(change, comments, how) {
  const one = comments.length === 1
  const at = `openspec/changes/${change.name}`
  const head = `There ${one ? 'is a comment' : `are ${plural(comments.length, 'comment')}`} on the OpenSpec change “${change.title}”, in ${at}. Change what ${one ? 'it asks' : 'they ask'} for in the files there, then answer ${one ? 'it' : 'each of them'} in ${at}/comments.json: put {"by": "your name", "agent": true, "at": "the time now, such as ${new Date().toISOString()}", "text": "what you changed, in a sentence or two"} at the end of its "answers", and leave the rest of that file as it is.`
  return `${head}\n\n${listed(comments, change, how, ROOM - head.length)}`
}
