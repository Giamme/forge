// WorktreeState is a worktree's state in forge-ui's words with a lamp, in the list and in the detail pane.
import { Lamp, type LampState } from '@/components/forge/lamp'
import type { WorktreeRow, WorktreesView } from '@/lib/housekeeping'

// worktreesview.js LAMP, in the app's lamps.
const LAMP: Record<string, LampState> = {
  in_use: 'amber',
  dirty: 'hollow-amber',
  locked: 'hollow-amber',
  needed: 'hollow-green',
  failed: 'red',
  finished: 'green',
  missing: 'off',
  foreign: 'off',
  unknown: 'off',
  removed: 'off',
}

export function WorktreeState({ view, row }: { view: WorktreesView; row: Pick<WorktreeRow, 'status'> }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Lamp state={LAMP[row.status] ?? 'off'} decorative pulse={row.status === 'in_use'} />
      <span className="block truncate text-ink first-letter:uppercase">{view.label(row.status)}</span>
    </span>
  )
}
