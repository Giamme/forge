// RunPeek is a run summed up beside a list of runs: where it stands, its numbers, its tasks with what each
// does now, what its review and checks said, and the keys that open it.
import { Lamp } from '@/components/forge/lamp'
import { Strip } from '@/components/forge/strip'
import { KeyValue } from '@/components/key-value'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import { aboutRun } from '@/lib/extension-pieces'
import { repoName, repoOf, type Task } from '@/lib/forge'
import { useRun, useSteady } from '@/lib/live'
import { arrowsGo, oneStop } from '@/lib/one-stop'
import { runTitle } from '@/lib/runview'
import { totalsOf } from '@/lib/runtotals'
import { RUN_STATES, runState, stripOf, taskLook } from '@/lib/status'
import { nowText } from '@/lib/tasknow'
import { clock, duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { upper } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { PieceSections } from '@/workbench/PieceSections'
import { RunChain } from './chain-parts'
import { FindingCounts, RunModels, RunStats, RunVerdicts } from './run-facts'

const asOneStop = oneStop('button')

export function RunPeek({ run }: { run: string | null }) {
  const live = useRun(useSteady(run, run))
  const commands = useCommands()
  const now = useNow(1000)
  const detail = live.value
  if (!detail) return <Reading what="the run" error={live.error} />
  const state = RUN_STATES[runState(detail)]
  const totals = totalsOf(detail, now / 1000)
  return (
    <div data-slot="selected-run" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="flex flex-col gap-1.5 p-3">
          <div className="flex gap-2">
            <Lamp state={state.lamp} label={state.word} className="mt-[5px]" />
            <h2 className="m-0 min-w-0 flex-1 text-[15px] leading-5 font-semibold text-balance text-ink-strong">{runTitle(detail)}</h2>
          </div>
          <Strip tasks={stripOf(detail)} room={180} className="pl-[17px]" />
          <div className="pl-[17px] mono-meta text-muted-foreground">
            {[repoName(repoOf(detail)), detail.repo_branch, `started ${clock(totals.started, now)}`].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="px-3 pb-3">
          <RunStats totals={totals} />
        </div>
        <section aria-label="Tasks of this run" className="border-t border-rule">
          <h3 className="m-0 px-3 pt-2.5 pb-1 label-small text-muted-foreground">Tasks</h3>
          <ul ref={asOneStop} className="m-0 flex list-none flex-col px-1.5 pb-2" onKeyDown={(event) => arrowsGo(event, 'button')}>
            {detail.tasks.map((task) => (
              <li key={task.id}>
                <TaskLine task={task} now={now / 1000} onOpen={() => commands.openTask(detail.key, task.id)} />
              </li>
            ))}
          </ul>
        </section>
        <div className="border-t border-rule px-3 py-0.5">
          <KeyValue name="Kind">
            <span>{detail.kind === 'solo' ? 'Solo' : totals.split ? `Plan, ${totals.split} of its tasks split` : 'Plan'}</span>
          </KeyValue>
          <RunChain run={detail} />
          <FindingCounts totals={totals} />
          <RunVerdicts run={detail} />
          <RunModels run={detail} />
        </div>
        <PieceSections slot="run.sections" context={aboutRun(detail)} className="mt-1.5" />
      </div>
      <div className="flex flex-none flex-wrap gap-1.5 border-t border-rule px-3 py-2.5">
        <Button size="sm" onClick={() => commands.openRun(detail.key)}>
          Open
        </Button>
        <Button variant="outline" size="sm" onClick={() => commands.openRun(detail.key, 'changes')}>
          Changes
        </Button>
      </div>
    </div>
  )
}

// TaskLine is one task: its lamp, its name, and what it does now or how it stands.
function TaskLine({ task, now, onOpen }: { task: Task; now: number; onOpen: () => void }) {
  const look = taskLook(task)
  const words = nowText(task, now)
  const since = task.now?.call?.started ?? task.now?.phase_started
  return (
    <button
      type="button"
      onClick={onOpen}
      title={task.title}
      className="flex min-h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-small px-1.5 py-1 text-left hover:bg-key-hover"
    >
      <Lamp state={look.lamp} label={look.word} />
      <span className="min-w-0 truncate mono-code text-ink-strong">{task.id}</span>
      <span className={cn('min-w-0 flex-1 truncate text-right mono-meta', words.tone === 'stop' || words.quiet ? 'text-warn-ink' : 'text-muted-foreground')}>
        {(words.quiet && upper(words.quiet)) ?? ([words.text, words.tasks?.map((t) => t.id).join(', ')].filter(Boolean).join(' '))}
      </span>
      {words.tone === 'live' && since && !words.quiet ? <span className="flex-none mono-meta text-muted-foreground">{duration(now - since)}</span> : null}
    </button>
  )
}
