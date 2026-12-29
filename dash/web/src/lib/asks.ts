// What a task asks of a person, as a line to read first and what is behind it: its question, the decision it stopped
// for, or the step outside forge that it is. panels/task-asks.tsx has the forms that answer.
import type { RunDetail, Task } from './forge'
import { ended, listed } from './words'

export interface Asked {
  title: string
  body: string // Markdown, as a model wrote it; '' when the title says it all
}

// sentencesOf is a line cut into its sentences. "Use a library, e.g. decimal, for this?" is one: none begins with a
// small letter.
function sentencesOf(line: string): string[] {
  const out: string[] = []
  for (const part of line.match(/\S.*?(?:[.!?]+["'”’)*_`]*(?=\s|$)|$)/g) ?? []) {
    if (out.length && /^[a-z]/.test(part)) out[out.length - 1] += ` ${part}`
    else out.push(part)
  }
  return out
}

const plain = (text: string) =>
  text
    .replace(/^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+/, '')
    .replace(/(\*\*|__|`)(.*?)\1/g, '$2')
    .trim()

const LONG = 240 // characters: a longer sentence is no title

// The question a model ends with, after the one it has and the answers to pick from: "Which one do you want?"
const PICK = [
  /^(?:so,? )?(?:which|what) (?:one|way|option|approach|of (?:the|these|those|them))\b.{0,60}\?\W*$/i,
  /^(?:so,? )?(?:which|what|how) (?:do|would|should|shall) (?:you|i|we) (?:prefer|want|like|choose|pick|do|proceed|go on|go ahead|continue)(?: me to (?:do|take|use|pick|proceed|go on|go with|build|write))?\?\W*$/i,
]

// questionOf splits forge's needs_input text ("The implementer asked:", then the end of the implementer's last
// message) into the question and what was said around it. With several questions all of them are read, in their order.
export function questionOf(task: Pick<Task, 'id' | 'needs_input'>): Asked {
  const lines = (task.needs_input ?? '').replace(/\r\n?/g, '\n').split('\n')
  while (lines.length && (!lines[0].trim() || /^the implementer asked:?$/i.test(lines[0].trim()))) lines.shift()
  const text = lines.join('\n').trim()
  const found: { line: number; sentence: string }[] = []
  let code = false
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) code = !code
    else if (!code) for (const sentence of sentencesOf(line)) if (/\?["'”’)*_`]*$/.test(sentence)) found.push({ line: i, sentence })
  })
  if (found.length > 1 && PICK.some((words) => words.test(plain(found[found.length - 1].sentence)))) found.pop()
  if (found.length > 1) return { title: `${task.id} has ${found.length} questions`, body: text }
  const [one] = found
  if (!one || one.sentence.length > LONG) return { title: `${task.id} has a question`, body: text }
  const cut = (line: string) =>
    line
      .replace(one.sentence, '')
      .replace(/^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s*$/, '')
      .replace(/ {2,}/g, ' ')
      .trim()
  const rest = lines.map((line, i) => (i === one.line ? cut(line) : line))
  return { title: plain(one.sentence), body: rest.join('\n').trim() }
}

type Outside = NonNullable<NonNullable<Task['decision']>['outside']>[number]

const each = <T>(some: readonly T[]): T[] => [...new Set(some)]

// awaited are the files of other tasks that a review wants changed, where forge looks again by itself once they are.
const awaited = (task: Pick<Task, 'decision'>): Outside[] => (task.decision?.outside ?? []).filter((item) => item.waits === 'owner')
export const awaitedFiles = (task: Pick<Task, 'decision'>): string[] => each(awaited(task).map((item) => item.path))

// whose names files that a task does not have, and with them the task that has them or that changed them since: "docs.md,
// and cart.py and cart.css, which belong to cart".
function whose(files: readonly Outside[]): string {
  const groups = new Map<string, { paths: string[]; since: string[] | null; owner: string | null }>()
  const noted = (file: Outside) => !!file.owner || !!file.came_in
  // Those of no task come first: what is said of a file would be read of the ones after it too.
  for (const { path, owner, came_in: changes = [] } of [...files].sort((a, b) => Number(noted(a)) - Number(noted(b)))) {
    const since = changes.length ? each(changes.flatMap(({ task }) => (task ? [task] : []))) : null
    const key = JSON.stringify(since ?? owner)
    const group = groups.get(key) ?? { paths: [], since, owner }
    groups.set(key, { ...group, paths: each([...group.paths, path]) })
  }
  const has = (n: number) => (n === 1 ? 'has' : 'have')
  const texts = [...groups.values()].map(({ paths, since, owner }) => {
    if (since) return `${listed(paths)}, which ${since.length ? `${listed(since)} ${has(since.length)}` : has(paths.length)} changed since`
    return owner ? `${listed(paths)}, which ${paths.length === 1 ? 'belongs' : 'belong'} to ${owner}` : listed(paths)
  })
  return texts.length > 1 ? `${texts.slice(0, -1).join(', ')}, and ${texts[texts.length - 1]}` : texts[0]
}

// What stopped a task for a decision (scripts/forge-lib-task.sh decision_reason_text), and what that says of the ways on.
export type Way = 'files' | 'retry' | 'threshold' | 'dwarf' | 'split' | 'accept'

type Decided = Pick<Task, 'id' | 'status' | 'decision' | 'attempts_total' | 'attempt_cap'>

// decisionOf says why a task waits for a decision, and which ways on are open, the likeliest first. At its attempt cap
// only more tries start it again, or parts of it; a review that wants other files changed is answered with those files,
// when no task has them, and no part of the task could change them either. Whether forge splits it, the run says too
// (lib/splits.ts maySplit).
export function decisionOf(task: Decided): Asked & { ways: Way[]; files: string[] } {
  const reasons = task.decision?.reasons ?? []
  const outside = task.decision?.outside ?? []
  const files = outside.some((item) => item.owner) ? [] : outside.map((item) => item.path)
  if (reasons.includes('cap')) {
    const cap = task.attempt_cap ?? task.attempts_total
    return {
      title: `${task.id} used all of its ${cap} tries`,
      body: reasons.includes('converging') ? 'Its last reviews kept finding new problems.' : 'Give it more tries, or take its work as it is.',
      ways: ['retry', 'split', 'accept'],
      files,
    }
  }
  if (reasons.includes('plan')) return { ...elsewhere(task), ways: files.length ? ['files', 'threshold', 'accept', 'retry', 'dwarf'] : ['accept', 'threshold', 'retry', 'dwarf'], files }
  if (reasons.includes('converging')) {
    return {
      title: `The reviews of ${task.id} keep finding new problems`,
      body: 'More tries tend to find more of them, instead of closing the old ones.',
      ways: ['threshold', 'dwarf', 'split', 'accept', 'retry'],
      files,
    }
  }
  if (reasons.includes('split')) {
    return {
      title: `${task.id} keeps failing, and no stronger model is left to try`,
      body: 'Another try with the same model rarely passes. The task may be too big for one.',
      ways: ['split', 'dwarf', 'threshold', 'accept', 'retry'],
      files,
    }
  }
  return { title: `${task.id} waits for your decision`, body: (task.decision?.text ?? '').trim(), ways: ['retry', 'threshold', 'dwarf', 'split', 'accept'], files }
}

// elsewhere is a review that wants changes in files the plan did not give the task: whose they are, and what forge does
// about it by itself.
function elsewhere({ id, status, decision }: Decided): Asked {
  const outside = decision?.outside ?? []
  if (status === 'AWAITING') {
    const files = awaited({ decision })
    const owners = each(files.flatMap(({ owner }) => (owner ? [owner] : [])))
    return {
      title: `${id} waits for the work of ${listed(owners)}`,
      body: `Its review wants a change in ${whose(files)}. forge reviews ${id} again by itself once ${owners.length === 1 ? `${owners[0]} has` : 'they have'} merged. You can decide now too.`,
    }
  }
  const title = `${id} needs a change in ${outside.length === 1 ? 'a file that is' : 'files that are'} not its own`
  if (!outside.length) return { title, body: 'Its review wants a change outside the files the plan gave it.' }
  const wants = `Its review wants a change in ${whose(outside)}`
  if (!outside.some((item) => item.owner)) return { title, body: outside.some((item) => item.came_in) ? `${wants}.` : `${wants}, and no task has ${outside.length === 1 ? 'it' : 'them'}.` }
  const owners = (is: (item: Outside) => boolean) => each(outside.flatMap((item) => (item.owner && !item.came_in && is(item) ? [item.owner] : [])))
  const after = owners((item) => item.waits === 'task')
  const done = owners((item) => item.owner_status === 'MERGED')
  const said = [
    decision?.unmerged && `forge did not review ${id} again on that: ${ended(decision.unmerged)}`,
    after.length && `${listed(after)} ${after.length === 1 ? 'starts' : 'start'} only once ${id} has merged.`,
    done.length && `${listed(done)} ${done.length === 1 ? 'has' : 'have'} merged without it.`,
  ]
  return { title, body: [`${wants}.`, ...said, 'Accept the work as it is, or change the plan.'].filter(Boolean).join(' ') }
}

// stepOf is a step a person does outside forge: what it is, and what the plan says of it.
export function stepOf(task: Pick<Task, 'title' | 'header'>): Asked {
  const goal = task.header.goal?.trim() ?? ''
  return { title: task.title, body: goal === task.title ? '' : goal }
}

// askKey names one thing that a task asks. A page that sent an answer waits for forge to act on it, and the next thing the
// same task asks is new: after another try, or once a planner that read the task gave it back whole.
export function askKey({ split }: Pick<RunDetail, 'split'>, { id, status, attempts_total }: Pick<Task, 'id' | 'status' | 'attempts_total'>): string {
  return [id, status, attempts_total, split?.task === id ? split.at : ''].join(':')
}

// askOf is what a waiting task asks, whichever kind it is.
export function askOf(task: Task): Asked {
  if (task.status === 'NEEDS_INPUT') return questionOf(task)
  if (task.status === 'NEEDS_DECISION' || task.status === 'AWAITING') return decisionOf(task)
  return stepOf(task)
}
