// The plan as the flat Run map draws it: a column for each wave, the tasks of a wave beside what they wait
// on, and a line for each dependency.
import type { RunDetail, Task } from './forge'

export interface PlanColumn {
  name: string
  tasks: Task[]
}

// A line from a task to one that waits on it. It is implied when the second waits on something that waits on
// the first as well: the map leaves such a line out, as the others say it already.
export interface PlanLink {
  from: string
  to: string
  implied: boolean
}

// planColumns puts each task in its wave, near the tasks it waits on: at the mean of their rows, in the
// plan's order between equals. A task in no wave comes last.
export function planColumns(run: Pick<RunDetail, 'tasks' | 'waves'>): PlanColumn[] {
  const byId = new Map(run.tasks.map((task) => [task.id, task]))
  const row = new Map<string, number>()
  const columns: PlanColumn[] = []
  const add = (name: string, tasks: Task[]) => {
    if (!tasks.length) return
    const placed = tasks.map((task, i) => {
      const rows = task.deps.flatMap((dep) => row.get(dep) ?? [])
      return { task, i, at: rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : i }
    })
    placed.sort((a, b) => a.at - b.at || a.i - b.i)
    placed.forEach(({ task }, i) => row.set(task.id, i))
    columns.push({ name, tasks: placed.map(({ task }) => task) })
  }
  run.waves.forEach((ids, i) => add(`Wave ${i + 1}`, ids.flatMap((id) => byId.get(id) ?? [])))
  add(columns.length ? 'Not in a wave' : 'Tasks', run.tasks.filter((task) => !row.has(task.id)))
  return columns
}

export function planLinks(run: Pick<RunDetail, 'tasks'>): PlanLink[] {
  const deps = new Map(run.tasks.map((task) => [task.id, task.deps]))
  const above = new Map<string, Set<string>>()
  // All that a task waits on, through others. A plan has no cycle; one that had would end here too.
  const before = (id: string): Set<string> => {
    const known = above.get(id)
    if (known) return known
    const all = new Set<string>()
    above.set(id, all)
    for (const dep of deps.get(id) ?? []) {
      all.add(dep)
      for (const far of before(dep)) all.add(far)
    }
    return all
  }
  return run.tasks.flatMap((task) =>
    task.deps
      .filter((dep) => deps.has(dep))
      .map((dep) => ({ from: dep, to: task.id, implied: task.deps.some((other) => other !== dep && before(other).has(dep)) })),
  )
}
