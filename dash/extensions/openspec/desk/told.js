// told.js: a change and its parts as text: for a message that it goes with, and for an AI that asks. What is to be true is
// given as its file has it, for who builds it takes it by the letter.
import { deltasOf } from '../read/change.js'
import { upper } from './words.js'

const KINDS = { added: 'ADDED', modified: 'MODIFIED', removed: 'REMOVED', renamed: 'RENAMED' }

// cut has as much of a text as there is room for, and says where the rest is.
export const cut = (text, room, rest) => (text.length <= room ? text : `${text.slice(0, Math.max(0, room - rest.length - 3)).trimEnd()}\n… ${rest}`)

// requirementText is a requirement with the file that it stands in.
export const requirementText = (one, path) => `From ${path}:\n\n${one.raw.trim()}`

const deltaText = (delta) => (delta.kind === 'renamed' ? `RENAMED: “${delta.was}” is now “${delta.name}”.` : `${KINDS[delta.kind]}${delta.was ? `, and it was called “${delta.was}”` : ''}:\n${delta.raw.trim() || `### Requirement: ${delta.name}`}`)

// deltasText is what a change does to the specs, one spec after the other.
export const deltasText = ({ specs }) => specs.filter(({ deltas }) => deltas.length).map(({ spec, deltas }) => `What it does to openspec/specs/${spec}/spec.md\n\n${deltas.map(deltaText).join('\n\n')}`).join('\n\n')

// tasksText are its steps, with those that are done.
export const tasksText = ({ tasks }) => tasks.map(({ title, tasks: own }) => [title, ...own.map(({ n, text, done }) => `- [${done ? 'x' : ' '}] ${n} ${text}`)].filter(Boolean).join('\n')).join('\n\n')

// carried is a change as it goes with a message: why, and what has to be true, as far as there is room.
export function carried(change, stand, room) {
  const at = `openspec/changes/${change.name}`
  const head = `The OpenSpec change “${change.title}”, in ${at}. ${stand.word}. ${stand.says}`.trim()
  const parts = [head, change.why && `Why: ${change.why}`, deltasOf(change).length ? deltasText(change) : '', change.count.all && `Its tasks, ${change.count.done} of ${change.count.all} done:\n${tasksText(change)}`]
  return cut(parts.filter(Boolean).join('\n\n'), room, `The rest is in ${at}.`)
}

// outlined is a change in short, for an AI that can read the rest by itself: where it stands, and what it touches.
export function outlined(change, stand, room) {
  const at = `openspec/changes/${change.name}`
  const touched = change.specs.filter(({ deltas }) => deltas.length).map(({ spec, deltas }) => `- ${spec}: ${deltas.map(({ kind, name }) => `${name} (${KINDS[kind]})`).join('; ')}`)
  return cut([`The OpenSpec change “${change.title}”, in ${at}. ${standText(stand)}`, touched.length && `The requirements that it touches:\n${touched.join('\n')}`].filter(Boolean).join('\n'), room, `The rest is in ${at}.`)
}

// standText is where a change stands, in a line: "Built, to take in. Its run is finished. …"
export const standText = ({ word, next, says }) => [upper([word, next && !says.includes(next) && next].filter(Boolean).join(', ')), says].filter(Boolean).join('. ').replace(/\.\. /g, '. ').trim()
