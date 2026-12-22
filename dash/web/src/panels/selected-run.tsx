// Selected run (board 13, right): the run picked in Runs or Every run, in readouts: its tasks, the
// attempts they took, their findings and the time it has run; what works now; then Open, which shows
// it in the Run layout.
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { Readout, ReadoutValue } from '@/components/forge/readout'
import { Severity } from '@/components/forge/severity'
import { Strip } from '@/components/forge/strip'
import { KeyValue } from '@/components/key-value'
import { Button } from '@/components/ui/button'
import { aboutRun } from '@/lib/extension-pieces'
import { repoName, repoOf, working, type RunDetail } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { runTitle } from '@/lib/runview'
import { RUN_STATES, runState, stripOf } from '@/lib/status'
import { clock, duration, useNow } from '@/lib/time'
import { useCommands, useSelection } from '@/workbench/context'
import { PieceSections } from '@/workbench/PieceSections'

// totals adds up a run's tasks: attempts, and confirmed findings by severity.
function totals(run: RunDetail) {
  const findings = [0, 0, 0, 0]
  let attempts = 0
  for (const task of run.tasks) {
    attempts += task.attempts_total
    if (task.findings) {
      findings[0] += task.findings.P0
      findings[1] += task.findings.P1
      findings[2] += task.findings.P2
      findings[3] += task.findings.P3
    }
  }
  return { attempts, findings }
}

function spec(model: string | null): [string, string | undefined] | null {
  if (!model) return null
  const [alias, effort] = model.split(':')
  return [alias, effort]
}

export default function SelectedRunPanel() {
  const [picked] = useSelection()
  const live = useRun(picked.run)
  const commands = useCommands()
  const now = useNow(1000)
  const run = live.value
  if (!run) {
    return (
      <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={live.loading}>
        {live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}
      </p>
    )
  }
  const state = RUN_STATES[runState(run)]
  const tasks = stripOf(run)
  const merged = run.tasks.filter((t) => t.status === 'MERGED').length
  const sums = totals(run)
  const start = run.timeline.started ?? run.created
  const end = working(run) ? now / 1000 : (run.timeline.ended ?? run.updated)
  const runningTasks = run.tasks.filter((t) => t.status === 'RUNNING').map((t) => t.id)
  const planner = spec(run.models[0] ?? null)
  const split = run.tasks.filter((t) => t.decomposition?.decision === 'split').length

  return (
    <div data-slot="selected-run" className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="flex flex-col gap-1.5 p-3">
        <div className="flex gap-2">
          <Lamp state={state.lamp} label={state.word} className="mt-[5px]" />
          <h2 className="m-0 min-w-0 flex-1 text-[15px] leading-5 font-semibold text-ink-strong">{runTitle(run)}</h2>
        </div>
        <div className="flex items-center gap-2.5 pl-[17px]">
          <Strip tasks={tasks} count={false} />
          <span className="mono-value text-ink">
            {merged}/{run.tasks.length}
          </span>
          <span className="flex-1" />
          {start && (
            <span data-glass="" className="rounded-small px-1.5 font-mono text-[12px]">
              {duration((end ?? start) - start)}
            </span>
          )}
        </div>
        <div className="pl-[17px] mono-meta text-muted-foreground">
          {repoName(repoOf(run))} · started {clock(start, now)}
        </div>
      </div>
      <div className="px-3 pb-2">
        <Readout className="w-full justify-between" aria-label="Tasks, attempts and findings">
          <ReadoutValue value={run.tasks.length} unit={run.tasks.length === 1 ? 'task' : 'tasks'} />
          <ReadoutValue value={sums.attempts} unit={sums.attempts === 1 ? 'attempt' : 'attempts'} />
          <ReadoutValue value={sums.findings.reduce((a, b) => a + b, 0)} unit="findings" />
        </Readout>
      </div>
      <div className="border-t border-rule px-3 py-0.5">
        <KeyValue name="Kind">
          <span>{run.kind === 'solo' ? 'Solo' : split ? 'Decomposed' : 'Plan'}</span>
          <span className="mono-meta text-muted-foreground">
            {run.tasks.length} {run.tasks.length === 1 ? 'task' : 'tasks'}
            {split ? `, ${split} split` : ''}
          </span>
        </KeyValue>
        <KeyValue name="Now">
          <span className="mono-value">{runningTasks.length ? runningTasks.join(', ') : state.word.toLowerCase()}</span>
        </KeyValue>
        {sums.findings.some(Boolean) && (
          <KeyValue name="Findings">
            {sums.findings.map((n, p) =>
              n ? (
                <span key={p} className="inline-flex items-center gap-1">
                  <Severity p={p as 0 | 1 | 2 | 3} />
                  <span className="mono-meta">{n}</span>
                </span>
              ) : null,
            )}
          </KeyValue>
        )}
        {planner && (
          <KeyValue name="Models">
            {run.models.slice(0, 3).map((model) => {
              const [alias, effort] = spec(model)!
              return <ModelPlate key={model} model={alias} effort={effort} />
            })}
          </KeyValue>
        )}
        {run.final_review && (
          <KeyValue name="Review">
            <Lamp state={run.final_review.verdict === 'PASS' ? 'green' : run.final_review.verdict ? 'red' : 'off'} decorative />
            <span>{run.final_review.verdict ?? run.final_review.state}</span>
            {run.final_review_outdated && <span className="mono-meta text-muted-foreground">outdated</span>}
          </KeyValue>
        )}
      </div>
      <PieceSections slot="run.sections" context={aboutRun(run)} className="mt-1.5" />
      <div className="flex-1" />
      <div className="flex flex-wrap gap-1.5 border-t border-rule px-3 py-2.5">
        <Button size="sm" onClick={() => commands.openRun(run.key)}>
          Open
        </Button>
        <Button variant="outline" size="sm" onClick={() => commands.openPanel('tasks')}>
          Tasks
        </Button>
      </div>
    </div>
  )
}
