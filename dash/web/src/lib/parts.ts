// The parts of a task that its planner, or you, split. forge runs them as a plan of their own, in that task's folder; the
// app has each as a task of the run, by its path in it, as forge names it too: cart/cart-code. What is asked of the run
// takes that path (internal/command taskIn). What is read of a part is its own plan's: homeOf says where.
import type { RunDetail, Task } from './forge'
import { isDone } from './status'

interface Home {
  run: string // the key of the plan that has the task
  task: string // its id there
}

interface Part extends Task {
  home: Home
}

// A part is the same object for as long as what forge says of it is: what is read of a task is read again once it changed.
const SEEN = new WeakMap<Task, Part>()

function partOf(whole: Task, run: string, task: Task): Part {
  const seen = SEEN.get(task)
  if (seen) return seen
  const named = (id: string) => `${whole.id}/${id}`
  const its = (id: string | null) => id && named(id)
  const id = named(task.id)
  const part: Part = {
    ...task,
    id,
    title: task.title === task.id ? id : task.title,
    deps: task.deps.map(named),
    waiting: task.waiting && { ...task.waiting, on: task.waiting.on?.map(named), stopped: task.waiting.stopped?.map(named) },
    decision: task.decision && {
      ...task.decision,
      outside: task.decision.outside?.map((file) => ({ ...file, owner: its(file.owner), came_in: file.came_in?.map((change) => ({ ...change, task: its(change.task) })) })),
    },
    ...(whole.repo && { repo: whole.repo }), // in a run of several repositories a part works in its task's
    home: { run, task: task.id },
  }
  SEEN.set(task, part)
  return part
}

// partsOf are the parts of a task: none for one that was not split.
export function partsOf(task: Task): Task[] {
  const { sub, tasks = [] } = task.decomposition ?? {}
  return sub ? tasks.map((part) => partOf(task, sub.key, part)) : []
}

// partsLeft are those that are not in yet. Once all are, the work on them together goes on: its checks and its review.
export const partsLeft = (task: Task): Task[] => (isDone(task.status) ? [] : partsOf(task).filter((part) => !isDone(part.status)))

// had is how many tries of a task have ended. One that its provider stopped, or whose plan changed under it, was none. A
// review that is made again, after one with no clear verdict, is still about the same try and has its number, though it
// spends one more of those that forge gives the task (attempts_total).
const NONE = ['INFRA', 'STALE']
const had = ({ attempts, attempts_total }: Task) =>
  attempts?.length ? new Set(attempts.filter((one) => !NONE.includes(one.status)).map((one) => one.attempt)).size : attempts_total

// triesOn is how many tries a task has had, the one at work too. While parts of it are left the next is yet to come: the
// work on all of them together.
export const triesOn = (task: Task): number => Math.max(had(task), partsLeft(task).length ? 0 : (task.attempt ?? 0))

// everyTask are tasks, each followed by its parts, through every level.
export const everyTask = (tasks: readonly Task[]): Task[] => tasks.flatMap((task) => [task, ...everyTask(partsOf(task))])

// withParts are the same but for the parts of a task that is in: what became of them is over.
export const withParts = (tasks: readonly Task[]): Task[] => tasks.flatMap((task) => [task, ...(isDone(task.status) ? [] : withParts(partsOf(task)))])

// workedOn are the tasks that agents work on: in place of one that was split its parts, until all of them are in.
export const workedOn = (tasks: readonly Task[]): Task[] => tasks.flatMap((task) => (partsLeft(task).length ? workedOn(partsOf(task)) : [task]))

// findTask is a task of the run, or a part of one, by its path in it.
export function findTask(run: Pick<RunDetail, 'tasks'>, path: string | null): Task | undefined {
  const [first, ...rest] = path?.split('/') ?? []
  return rest.reduce<Task | undefined>((task, id) => task && partsOf(task).find((part) => ownName(part.id) === id), run.tasks.find((task) => task.id === first))
}

// homeOf is where forge has a task of the run.
export const homeOf = (run: Pick<RunDetail, 'key'>, task: Task): Home => (task as Partial<Part>).home ?? { run: run.key, task: task.id }

// ownName is what a part is called among the others of its task, and wholeOf the path of that task; null for a task of
// the run itself.
export const ownName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
export const wholeOf = (path: string): string | null => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null)
