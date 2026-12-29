// The runs in a menu that picks one: those at work, then the latest. Runs often share a goal, so each says its project
// and when it last changed too.
import { useMemo } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { DropdownMenuItem, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { repoName, repoOf, working, type RunSummary } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { runTitle } from '@/lib/runview'
import { RUN_STATES, runState } from '@/lib/status'
import { ago, useNow } from '@/lib/time'

const MOST = 12

export function RunItems({ onPick }: { onPick(run: RunSummary): void }) {
  const runs = useRuns()
  const now = useNow(30_000)
  const list = useMemo(() => {
    const all = runs.value?.runs ?? []
    const rest = all.filter((r) => !working(r)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
    return [...all.filter((r) => working(r)), ...rest].slice(0, MOST)
  }, [runs.value])
  if (!list.length) return <DropdownMenuItem disabled>{runs.loading ? 'Reading the runs.' : 'forge lists no run.'}</DropdownMenuItem>
  return list.map((run) => {
    const { lamp, word } = RUN_STATES[runState(run)]
    return (
      <DropdownMenuItem key={run.key} onClick={() => onPick(run)}>
        <Lamp state={lamp} label={word} />
        <span className="min-w-0 flex-1 truncate">{runTitle(run)}</span>
        <DropdownMenuShortcut>{[repoName(repoOf(run)), run.updated && ago(now - run.updated * 1000)].filter(Boolean).join(' · ')}</DropdownMenuShortcut>
      </DropdownMenuItem>
    )
  })
}
