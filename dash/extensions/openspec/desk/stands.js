// stands.js: where a change is on its way, and what is next. Nothing is kept for it: its files say whether it is written,
// forge's runs whether it is built, and the branch that is checked out whether its work is here.
import { deltasOf } from '../read/change.js'
import { those } from '../read/comments.js'
import { standOf as runStands, workedOf } from './runs.js'
import { ago, lasted, listed, plural, upper } from './words.js'

export const STEPS = [['write', 'Write'], ['check', 'Check'], ['build', 'Build'], ['take', 'Take in'], ['archive', 'Archive']]
export const GROUPS = [['waits', 'Waits for you'], ['built', 'Being built'], ['ready', 'Ready to build'], ['written', 'Being written']]

// whole says that everything is there that a run needs: the tasks, by the way of working that OpenSpec brings. A project
// with a way of its own says itself which papers that takes (read/ways.js).
export const isWhole = (change) => !change.lacks.length && (change.own || change.count.all > 0)

// sizeOf says how much a change is: "3 requirements in 2 specs, 7 tasks".
export function sizeOf(change) {
  const deltas = deltasOf(change)
  const specs = new Set(deltas.map(({ spec }) => spec)).size
  return [deltas.length && `${plural(deltas.length, 'requirement')} in ${plural(specs, 'spec')}`, change.count.all && plural(change.count.all, 'task')].filter(Boolean).join(', ')
}

// lackOf says what is still to come of a change that a run cannot build yet, in a sentence, or ''.
export const lackOf = ({ papers, specs, count, lacks, own }) => {
  const still = own ? lacks.map(({ file }) => file) : [!papers.includes('proposal.md') && 'a proposal', !specs.length && 'what it does to the specs', !count.all && 'its tasks'].filter(Boolean)
  return still.length ? `Still to come: ${listed(still)}.` : ''
}

// thereOf says what of a change is written so far: "The proposal and 2 requirements are there."
function thereOf(change) {
  const { papers, count, own } = change
  const requirements = deltasOf(change).length
  const has = (own ? papers : [papers.includes('proposal.md') && 'the proposal', requirements && plural(requirements, 'requirement'), papers.includes('design.md') && 'the design', count.all && plural(count.all, 'task')]).filter(Boolean)
  if (!has.length) return 'Nothing is written in it yet.'
  return `${upper(listed(has))} ${has.length > 1 || (!own && /^(?!1 )\d/.test(has[0])) ? 'are' : 'is'} there.`
}

// Of a run that is not over, or came to nothing: the lamp and the words for the change, its row, and its step.
const RUNS = {
  running: { lamp: 'amber', word: 'Being built', group: 'built', key: 'follow', note: 'at work' },
  planned: { lamp: 'hollow-red', word: 'Plan waiting', group: 'waits', next: 'to approve', key: 'plan', note: 'waits for you', says: 'Forge has a plan for it, and waits for your yes.' },
  'needs-you': { lamp: 'hollow-red', word: 'Needs you', group: 'waits', next: 'to answer', key: 'answer', note: 'waits for you', says: 'Its run asks something that only you can say.' },
  failed: { lamp: 'red', word: 'Failed', group: 'waits', next: 'failed', key: 'see', note: 'failed', says: 'Its run failed.' },
  stopped: { lamp: 'hollow-amber', word: 'Stopped', group: 'waits', next: 'stopped', key: 'see', note: 'stopped', says: 'Its run stopped before it was done.' },
}

// standOf is where a change is: {at, group, lamp, word, next, note, says, key, run}. at is the step that is next, word stands
// beside its name, next in its row, note at the step, and key is what one press does about it.
//   runs    those about it, the newest first
//   branch  the one that is checked out, or null
//   faults  what is wrong with it (read/check.js, or OpenSpec itself)
//   writer  what the Writer is at with it: {asks, works} (writer.js)
//   comments  what was said about it (read/comments.js)
export function standOf(change, { runs = [], branch = null, faults = [], writer = null, comments = [], now = Date.now() } = {}) {
  const { all, done } = change.count
  const [run] = runs
  const at = run && runStands(run)
  if (['running', 'planned', 'needs-you'].includes(at)) {
    const took = at === 'running' ? workedOf(run, now) : null
    return { at: 'build', ...RUNS[at], ...(at === 'running' && { next: took === null ? '' : lasted(took), says: 'A run of forge works on it.' }), run }
  }
  const landed = runs.find((one) => one.landed)
  if (landed) return { ...takenIn(landed, { branch, all, done, now }), run: landed }
  if (at === 'finished' && !(all && done === all)) return { at: 'take', group: 'waits', lamp: 'green', word: 'Built', next: 'to take in', note: 'waits for you', key: 'take', says: 'Its run is finished. The work is on a branch of its own.', run }
  if (all && done === all) return { at: 'archive', group: 'waits', lamp: 'green', word: 'Done', next: 'to archive', note: 'waits for you', key: 'archive', says: `${all === 1 ? 'Its task is' : `All of its ${all} tasks are`} ticked. The specs do not say so yet.`, run }
  if (at) return { at: 'build', ...RUNS[at], run }
  return unbuilt(change, { faults, writer, comments })
}

// takenIn is how one stands whose work is in a branch of the person's, or of the server's.
function takenIn({ landed: { branch: into, at, remote } }, { branch, all, done, now }) {
  const name = into ?? 'your branch'
  const came = at ? ` ${ago(at * 1000, now)}` : ''
  const left = all - done
  if (remote) return { at: 'take', group: 'waits', lamp: 'green', word: 'On the server', next: 'to pull', note: 'to pull', key: 'pull', says: `Its work is in ${name}, and your own branch does not have it yet.` }
  const elsewhere = !!(into && branch && into !== branch)
  return {
    at: 'archive', group: 'waits', lamp: 'green', word: `In ${name}`, next: 'to archive', note: 'waits for you', key: elsewhere ? 'switch' : 'archive', into: name,
    says: [`Its work came into ${name}${came}.`, elsewhere ? `You are on ${branch} now.` : 'The specs do not say so yet.', left > 0 && done > 0 && `${left} of its ${plural(all, 'task')} ${left === 1 ? 'is' : 'are'} not ticked.`].filter(Boolean).join(' '),
  }
}

// unbuilt is how one stands that no run took up yet. What the Writer asks comes before all else, and then what was said about
// the change: one that somebody has something to say against is not ready to build.
function unbuilt(change, { faults, writer, comments }) {
  const { all, done } = change.count
  const wrong = faults.filter(({ level }) => level === 'error').length
  const isDone = isWhole(change)
  const way = { at: isDone ? 'check' : 'write', word: 'Being written' }
  const [open, sent, answered] = ['open', 'sent', 'answered'].map((state) => those(comments, state).length)
  if (writer?.asks.length) return { ...way, group: 'waits', lamp: 'hollow-red', next: 'asks you', note: 'asks you', key: 'reply', says: isDone ? 'The Writer needs an answer of yours to go on.' : thereOf(change) }
  if (writer?.works) return { ...way, group: 'written', lamp: 'amber', next: 'at work', note: 'at work', key: 'talk', says: sent ? `The Writer goes through ${sent === 1 ? 'the comment' : `the ${sent} comments`} on it.` : isDone ? 'The Writer is at work on it.' : `${thereOf(change)} ${lackOf(change)}`.trim() }
  if (open) return { ...way, group: 'waits', lamp: 'hollow-red', word: 'Commented', next: `${open} to send`, note: 'to send', key: 'send', says: `${plural(open, 'comment')} on it ${open === 1 ? 'is' : 'are'} not sent yet.` }
  if (sent) return { ...way, group: 'written', lamp: 'hollow-amber', word: 'Commented', next: 'no answer yet', note: 'no answer yet', key: 'again', says: `${plural(sent, 'comment')} on it ${sent === 1 ? 'has' : 'have'} no answer yet.` }
  if (!isDone) return { ...way, group: 'written', lamp: '', next: all || change.own ? '' : 'no tasks yet', note: 'to go on', key: 'write', says: lackOf(change) }
  if (answered && !wrong) return { ...way, group: 'waits', lamp: 'green', word: 'Answered', next: 'answered', note: 'answered', key: 'ready', says: `${answered === 1 ? 'The comment on it has' : answered === 2 ? 'Both comments on it have' : `All ${answered} comments on it have`} an answer. Nothing is wrong by OpenSpec’s rules.` }
  if (done) return { at: 'build', group: 'built', lamp: 'hollow-amber', word: 'Begun', next: `${done} of ${all}`, note: `${done} of ${all} tasks`, key: 'build', says: `${done} of its ${plural(all, 'task')} ${done === 1 ? 'is' : 'are'} ticked, and no run of forge is about it.` }
  if (wrong) return { at: 'check', group: 'written', lamp: 'hollow-amber', word: 'To mend', next: plural(wrong, 'fault'), note: plural(wrong, 'fault'), key: 'mend', says: `OpenSpec would refuse it as it is: ${plural(wrong, 'thing')} ${wrong === 1 ? 'is' : 'are'} wrong.` }
  return { at: 'build', group: 'ready', lamp: 'off', word: 'Ready to build', next: '', note: 'to start', key: 'build', says: `${sizeOf(change)}.` }
}

// unnamedStand is where something stands that somebody asked the Writer for, and that has no name yet (writer.js).
export function unnamedStand({ asks, works }) {
  const way = { at: 'write', word: 'Being written' }
  if (asks.length) return { ...way, group: 'waits', lamp: 'hollow-red', next: 'asks you', note: 'asks you', says: 'The Writer asks you something before it begins.' }
  if (works) return { ...way, group: 'written', lamp: 'amber', next: 'at work', note: 'at work', says: 'The Writer reads your specs and the code. It gives the change a name when it begins to write.' }
  return { ...way, group: 'written', lamp: '', next: '', note: 'to go on', says: 'The Writer has answered in the chat, and began no change so far.' }
}

// stepsOf are the steps of its way with how each stands: [{id, title, is: done, now or todo, note}].
export function stepsOf({ at, note }) {
  const now = STEPS.findIndex(([id]) => id === at)
  return STEPS.map(([id, title], i) => ({ id, title, is: i < now ? 'done' : i === now ? 'now' : 'todo', note: i === now ? note : '' }))
}
