// worktreeName is what a worktree is for: a task by its id, one of a run's own by what forge made it for,
// else its folder.
import type { WorktreeRow } from '@/lib/housekeeping'

const KINDS: Record<string, string> = {
  integration: 'Where the run merges its tasks',
  candidate: 'A merge being tried',
  attribute: 'A search for what broke a check',
}

export function worktreeName(row: WorktreeRow): string {
  return row.task ?? KINDS[row.kind ?? ''] ?? row.path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? row.path
}
