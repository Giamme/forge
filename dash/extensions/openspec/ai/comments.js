// comments.js: what was said about a change, for who goes through it: each comment with its number and the words that it is
// on, and an answer under one. Both tools are in forge-extension.json under their names. Only the person says that one is
// done.
import { itemText } from '../desk/handing.js'
import { listed, plural, upper } from '../desk/words.js'
import { those } from '../read/comments.js'
import { changeBy, onDesk } from './tools.js'
import { openBy } from './writing.js'

const numbers = (comments) => listed(comments.map(({ n }) => n))
const are = (comments) => (comments.length === 1 ? 'is' : 'are')

// saidOn are the comments on a change, as they can be read.
function saidOn(desk, { name }) {
  const { list, wrong } = desk.comments.of(name)
  if (wrong) throw new Error(`The comments on ${name} cannot be read: ${wrong}. They are in openspec/changes/${name}/comments.json, and nothing is written there until that is mended.`)
  return list
}

// commentsOf gives the handlers, by the tools' names.
export function commentsOf(desks) {
  const on = onDesk(desks)

  return {
    comments: on((desk, { change: name }) => {
      const change = changeBy(desk, name)
      const all = saidOn(desk, change)
      if (!all.length) return `Nobody said anything about ${change.name} yet.`
      const [wait, answered, done] = [those(all, 'open', 'sent'), those(all, 'answered'), those(all, 'done')]
      const itemsOf = (comments) => comments.map((one) => itemText(one, change, { spec: desk.spec, who: ({ by }) => by || 'somebody' })).join('\n\n')
      return [
        wait.length ? `${upper(plural(wait.length, 'comment'))} on ${change.name} ${wait.length === 1 ? 'waits' : 'wait'} for an answer. Change what ${wait.length === 1 ? 'it asks' : 'they ask'} for, and answer ${wait.length === 1 ? 'it' : 'each'} by its number with the tool answer.\n\n${itemsOf(wait)}` : `No comment on ${change.name} waits for an answer.`,
        answered.length > 0 && `Answered, and the person said nothing more on ${answered.length === 1 ? 'it' : 'them'}:\n\n${itemsOf(answered)}`,
        done.length > 0 && `${numbers(done)} ${are(done)} done.`,
      ].filter(Boolean).join('\n\n')
    }),

    answer: on(async (desk, { change: name, comment: n, text }, { call }) => {
      const change = openBy(desk, name)
      const all = saidOn(desk, change)
      const one = all.find((other) => other.n === n)
      if (!one) throw new Error(all.length ? `There is no comment ${n} on ${name}. There ${are(all)}: ${numbers(all)}.` : `Nobody said anything about ${name} yet.`)
      await desk.comments.answer(name, n, text, call.by || 'An AI')
      desk.turned()
      const wait = those(desk.comments.of(name).list, 'open', 'sent')
      return [`Comment ${n} has your answer.`, one.done && 'The person said meanwhile that it is done.', wait.length ? `${numbers(wait)} still ${wait.length === 1 ? 'waits' : 'wait'} for one.` : 'None waits for one any more. The person reads your answers beside the change, so do not say them again.'].filter(Boolean).join(' ')
    }),
  }
}
