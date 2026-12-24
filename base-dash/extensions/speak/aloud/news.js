// news.js: what happens in Forge, in a sentence or two that somebody hears while they look elsewhere. For each event there
// is a function (data, run) that answers {kind, text}: kind is one of SAYS (settings.js), run what forge knows of it, or null.
import { plain } from '../engine/words.js'

const NAME = 90 // characters of a run's goal
const QUESTION = 260 // and of a question

// brief is the beginning of a text, up to the end of a sentence or at least of a word.
export function brief(text, most) {
  const clean = plain(String(text ?? '')).replace(/^[\s#>*-]+/, '').replace(/\s+/g, ' ').trim()
  if (clean.length <= most) return clean
  const some = clean.slice(0, most)
  const end = Math.max(...['. ', '? ', '! '].map((sign) => some.lastIndexOf(sign)))
  return end > most / 3 ? some.slice(0, end + 1) : some.slice(0, some.lastIndexOf(' '))
}

const named = (goal) => brief(String(goal ?? '').trim().split('\n')[0], NAME).replace(/[.!?,;:]+$/, '')

// questionOf is the line of a waiting task's text to read first: forge puts "The implementer asked:" before it.
const questionOf = (text) => String(text ?? '').split('\n').map((line) => line.trim()).find((line) => line && !/^the implementer asked:?$/i.test(line))

// taskAt is a task of a run, or a part of one that was split, by its path: cart/cart-code.
function taskAt(tasks, path) {
  const [first, ...rest] = path.split('/')
  const task = tasks?.find(({ id }) => id === first)
  return rest.length ? taskAt(task?.decomposition?.tasks, rest.join('/')) : task
}

const DONE = new Set(['MERGED', 'PASS', 'NOCHANGES'])
const done = ({ status }) => DONE.has(status)

// tasksSay is how far the tasks of a run came.
function tasksSay(tasks = []) {
  const [all, some] = [tasks.length, tasks.filter(done).length]
  if (!all) return ''
  if (some === all) return all === 1 ? 'Its task is done.' : all === 2 ? 'Both tasks are done.' : `All ${all} tasks are done.`
  return some ? `${some} of ${all} tasks ${some === 1 ? 'is' : 'are'} done.` : 'None of its tasks is done.'
}

export const EVENTS = {
  'run.ended': ({ goal, outcome }, run) => {
    const name = named(goal ?? run?.goal)
    const how = { finished: 'has ended', failed: 'has failed', stopped: 'was stopped' }[outcome] ?? 'has ended'
    const tests = run?.verification?.status === 'FAIL' ? 'The tests fail.' : ''
    const review = run?.final_review?.verdict === 'FAIL' ? 'The final review found something to mend.' : ''
    return { kind: 'ended', text: [`${name ? `The run, ${name},` : 'A run'} ${how}.`, tasksSay(run?.tasks), tests, review].filter(Boolean).join(' ') }
  },
  'task.needs_you': ({ task, which }, run) => {
    const name = named(run?.goal)
    const own = taskAt(run?.tasks, String(task))
    const what = { question: 'has a question for you', decision: 'needs a decision of yours' }[which] ?? 'waits for you'
    const asked = brief(questionOf(which === 'question' ? own?.needs_input : own?.decision?.text), QUESTION)
    return { kind: 'needs', text: `${name ? `The run, ${name},` : 'A run'} ${what}.${asked ? ` ${asked}` : ''}` }
  },
  'plan.ready': ({ goal, tasks }) => {
    const name = named(goal)
    return { kind: 'needs', text: `The plan ${name ? `for ${name} ` : ''}is ready${tasks ? `, with ${tasks} ${tasks === 1 ? 'task' : 'tasks'}` : ''}. It starts once you approve it.` }
  },
}
