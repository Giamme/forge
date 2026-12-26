// The groups of a plan: tasks that belong together, with a name and what they make, in its planner's words.
import type { LampState } from '@/components/forge/states'
import type { PlanGroup } from './forge'

export interface TasksOf<T> {
  id: string // '' for the tasks that are in no group
  title: string
  goal: string | null
  tasks: T[]
}

// inGroups puts a plan's tasks in its groups, in the plan's order, and those in none of them last. It is null where
// that would tell nothing apart: no groups, or one that has them all.
export function inGroups<T extends { id: string }>(tasks: readonly T[], groups: readonly PlanGroup[] | undefined): TasksOf<T>[] | null {
  if (!groups?.length) return null
  const owner = new Map(groups.flatMap((group) => (group.members ?? []).map((id) => [id, group.id] as const)))
  const found = groups.map((group) => ({ id: group.id, title: group.title ?? group.id, goal: group.goal, tasks: tasks.filter((task) => owner.get(task.id) === group.id) }))
  const rest = tasks.filter((task) => !owner.has(task.id))
  const all = [...found, { id: '', title: 'The other tasks', goal: null, tasks: rest }].filter((group) => group.tasks.length > 0)
  return all.length > 1 ? all : null
}

// How the one review of a group's tasks stands, while there is something to say of it.
const REVIEWS: Record<string, { lamp: LampState; word: string }> = {
  REVIEWING: { lamp: 'amber', word: 'in review' },
  NEEDS_DECISION: { lamp: 'hollow-red', word: 'needs your decision' },
  CONFLICT: { lamp: 'red', word: 'same lines changed' },
  UNKNOWN: { lamp: 'hollow-amber', word: 'no clear verdict' },
  ERROR: { lamp: 'red', word: 'review broke off' },
}

export const groupReview = (group: PlanGroup | undefined) => (group?.review === 'group' && !group.merged && REVIEWS[group.status ?? '']) || null
