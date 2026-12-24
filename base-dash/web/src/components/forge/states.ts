// The lamp's states and their words, shared by the lamp, the strip and every list that shows a state.
// The words are what a screen reader says for a lamp with no label of its own.
export type LampState = 'off' | 'green' | 'amber' | 'red' | 'hollow-green' | 'hollow-amber' | 'hollow-red' | 'route'

export const LAMP_STATES: LampState[] = ['green', 'amber', 'red', 'off', 'hollow-red', 'hollow-amber', 'hollow-green', 'route']

export const LAMP_WORDS: Record<LampState, string> = {
  green: 'done',
  amber: 'running',
  red: 'failed',
  off: 'pending',
  'hollow-red': 'needs you',
  'hollow-amber': 'interrupted',
  'hollow-green': 'accepted',
  route: 'selected',
}

// The words for a task in each state, in the order the label lists them.
const TASK_WORDS: [LampState, string][] = [
  ['green', 'merged'],
  ['amber', 'running'],
  ['red', 'failed'],
  ['hollow-red', 'waiting for input'],
  ['hollow-amber', 'interrupted'],
  ['hollow-green', 'accepted'],
  ['off', 'pending'],
  ['route', 'selected'],
]

// isIn says that a task is done: merged, accepted over what its review found, or with nothing to change.
export const isIn = (task: LampState) => task === 'green' || task === 'hollow-green'

export function stripLabel(tasks: LampState[]): string {
  if (tasks.length === 0) return 'no tasks'
  if (tasks.every((t) => t === 'off')) return `${tasks.length} planned`
  return TASK_WORDS.map(([state, word]) => [tasks.filter((t) => t === state).length, word] as const)
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(', ')
}
