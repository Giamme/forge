// What a panel that follows a pick offers when nothing is picked: the pick itself, in place, rather
// than the name of another panel to go and find (the UX study's finding 10). PickRun lists the latest
// runs, PickTask the run's tasks, and ProjectPick says which project the project panels show and changes
// it.
import { Lamp } from '@/components/forge/lamp'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { RunDetail } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { usePickedProject, type ProjectRow } from '@/lib/projects'
import { orderRuns, runTitle } from '@/lib/runview'
import { RUN_STATES, runState, taskLook } from '@/lib/status'
import { useNow } from '@/lib/time'
import { saysMore } from '@/lib/words'
import { useCommands, useSelection } from './context'

// How many runs or tasks a pick lists before "All runs".
const SHOWN = 6

// PickRun is the latest runs, the ones at work first: a click picks one, and the panel shows it.
export function PickRun({ what }: { what: string }) {
  const runs = useRuns()
  const [, selection] = useSelection()
  const commands = useCommands()
  const now = useNow(60_000)
  const list = orderRuns(runs.value?.runs ?? [], 'all', '', now).slice(0, SHOWN)
  if (runs.loading && !runs.value) return <Reading what="the runs" className="p-0" />
  if (!list.length) {
    return (
      <>
        <p className="m-0 text-body text-ink-2">No run yet: start one, and {what} shows it here.</p>
        <Button variant="outline" size="sm" onClick={() => commands.openPlan(null)}>
          New run
        </Button>
      </>
    )
  }
  return (
    <>
      <p className="m-0 text-body text-ink-2">Pick a run, and {what} shows it here.</p>
      <PickList label="Runs to pick">
        {list.map((run) => {
          const look = RUN_STATES[runState(run)]
          return (
            <PickItem key={run.key} onClick={() => selection.pickRun(run.key)}>
              <Lamp state={look.lamp} label={look.word} />
              <span className="min-w-0 flex-1 truncate">{runTitle(run)}</span>
            </PickItem>
          )
        })}
      </PickList>
      {(runs.value?.runs.length ?? 0) > list.length && (
        <Button variant="link" className="text-[12px]" onClick={() => commands.openPanel('runs')}>
          All runs
        </Button>
      )}
    </>
  )
}

// PickTask is the run's tasks: a click picks one, and the panel shows it.
export function PickTask({ run, what }: { run: RunDetail; what: string }) {
  const [, selection] = useSelection()
  if (!run.tasks.length) return <p className="m-0 text-body text-muted-foreground">This run has no task yet: {what} shows one once the plan has them.</p>
  return (
    <div data-slot="pick-task" className="flex flex-col items-start gap-2 px-3 py-3">
      <p className="m-0 text-body text-ink-2">Pick a task, and {what} shows it here.</p>
      <PickList label="Tasks to pick">
        {run.tasks.map((task) => {
          const look = taskLook(task)
          return (
            <PickItem key={task.id} onClick={() => selection.pickTask(task.id, run.key)}>
              <Lamp state={look.lamp} label={look.word} />
              <span className="flex-none font-mono text-[12px] text-muted-foreground">{task.id}</span>
              <span className="min-w-0 flex-1 truncate">{saysMore(task.id, task.title)}</span>
            </PickItem>
          )
        })}
      </PickList>
    </div>
  )
}

// ProjectPick names the project the project panels show (the one picked, else the latest) and picks
// another; one pick for every such panel.
export function ProjectPick({ projects }: { projects: ProjectRow[] | undefined }) {
  const [id, setId] = usePickedProject(projects)
  if (!projects?.length || !id) return null
  return (
    <NativeSelect size="sm" aria-label="Project" value={id} onChange={(event) => setId(event.target.value)} className="max-w-[220px]">
      {projects.map((p) => (
        <NativeSelectOption key={p.id} value={p.id}>
          {p.name}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
}

// NoProject is what a project panel says when there is none to show.
export function NoProject({ busy }: { busy?: boolean }) {
  const commands = useCommands()
  if (busy) return <Reading what="the projects" />
  return (
    <div data-slot="no-project" className="flex flex-col items-start gap-2 px-3 py-3">
      <p className="m-0 text-body text-ink-2">No project yet. Open a folder, or start a run in a repository.</p>
      <div className="flex flex-wrap gap-1.5">
        <Button variant="outline" size="sm" onClick={() => commands.setOpeningFolder(true)}>
          Open a folder
        </Button>
        <Button variant="outline" size="sm" onClick={() => commands.openPlan(null)}>
          New run
        </Button>
      </div>
    </div>
  )
}

function PickList({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <ul aria-label={label} className="m-0 flex w-full max-w-[460px] list-none flex-col gap-px rounded-key border border-rule p-0">
      {children}
    </ul>
  )
}

function PickItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-body text-ink outline-none hover:bg-module-2 focus-visible:bg-module-2 focus-visible:ring-2 focus-visible:ring-route"
      >
        {children}
      </button>
    </li>
  )
}
