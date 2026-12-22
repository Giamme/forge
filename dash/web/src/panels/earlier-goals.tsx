// EarlierGoals are the goals of the runs so far, to start the next one from: those of the repository that is
// picked, else of all. Pressing one writes its whole text in the composer; what was being written there comes
// back with Undo.
import { Lamp } from '@/components/forge/lamp'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { repoName, repoOf, type RunSummary } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { earlierGoals } from '@/lib/plans'
import { runTitle } from '@/lib/runview'
import { RUN_STATES, runState } from '@/lib/status'
import { ago, useNow } from '@/lib/time'
import { useNextRun } from './use-next-run'

const MOST = 8

export function EarlierGoals() {
  const { draft, write } = useNextRun()
  const runs = useRuns()
  const now = useNow(60_000)
  const rows = earlierGoals(runs.value?.runs ?? [], draft.repo, MOST)
  const here = rows.length > 0 && rows.every((run) => repoOf(run) === draft.repo)

  const start = async (run: RunSummary) => {
    const before = draft
    const answer = await api.get<{ request?: string | null }>(`/api/runs/${encodeURIComponent(run.key)}`).catch(() => null)
    const goal = answer?.request?.trim() || run.goal!.trim() // its first line, when the rest cannot be read
    write(goal, repoOf(run))
    if (before.goal.trim() && before.goal.trim() !== goal) {
      toast.add({ title: 'This goal took the place of the one you were writing', actionProps: { children: 'Undo', onClick: () => write(before.goal, before.repo) } })
    }
  }

  return (
    <section aria-label="Earlier goals" className="flex min-w-0 flex-col gap-2">
      <h3 className="m-0 flex items-baseline gap-2 text-item text-ink-strong">
        Start from an earlier goal
        {here && <span className="truncate mono-meta font-normal text-muted-foreground">{repoName(draft.repo)}</span>}
      </h3>
      {rows.length === 0 ? (
        <Empty compact className="px-0 py-1">
          <EmptyDescription>{runs.loading ? 'Reading the runs.' : 'The goals of your runs show here, to write one again or to go on from it.'}</EmptyDescription>
        </Empty>
      ) : (
        <ul className="-mx-2 m-0 flex list-none flex-col p-0">
          {rows.map((run) => {
            const look = RUN_STATES[runState(run)]
            return (
              <li key={run.key}>
                <button
                  type="button"
                  title={`Write this goal again: ${runTitle(run)}`}
                  onClick={() => void start(run)}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-small border-0 bg-transparent px-2 py-[7px] text-left hover:bg-key-hover"
                >
                  <Lamp state={look.lamp} label={look.word} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{runTitle(run)}</span>{' '}
                  {!here && <span className="max-w-[40%] flex-none truncate mono-meta text-muted-foreground">{repoName(repoOf(run))}</span>}{' '}
                  <span className="w-[60px] flex-none text-right mono-meta text-muted-foreground">{run.updated ? ago(now - run.updated * 1000) : ''}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
