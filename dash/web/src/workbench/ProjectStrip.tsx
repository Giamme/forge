// A project's strip (Z14, the Project board): its name, folder and branch, its runs, and what starts here:
// a terminal, a shell or one of your harnesses, in its folder, and New run in this project. Over the
// page's tabs, whichever tab shows.
import { useEffect } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { ShowKey } from '@/components/show-key'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useHarnesses } from '@/lib/harnesses'
import { useAppStatus } from '@/lib/live'
import { useDraft } from '@/lib/plans'
import { useProject, useProjectNow, useProjects } from '@/lib/projects'
import { shortPath } from '@/lib/short-path'
import type { WorkbenchStore } from './store'
import { StripToCome } from './StripToCome'
import { terminalFor } from './terminal-for'

export function ProjectStrip({ store, id }: { store: WorkbenchStore; id: string }) {
  const [list, again] = useProjects()
  const row = list.value?.projects.find((p) => p.id === id)
  // A project the list does not hold is newer than the list, which is read again then, or gone: its own
  // answer says which.
  const [detail, ask] = useProject(list.value ? id : null)
  const gone = !!list.value && !row && detail.error === 'not found'
  const newer = !!list.value && !row && !gone && !!detail.value
  useEffect(() => {
    if (newer) void again()
    if (!gone) return
    // The page may have that answer from before, and the project be back since: nobody is sent away until it is asked anew.
    let here = true
    void ask().then(({ error }) => {
      if (here && error === 'not found') store.projectGone(id)
    })
    return () => {
      here = false
    }
  }, [newer, gone, again, ask, store, id])
  const [, change] = useDraft()
  const nowOf = useProjectNow()
  if (!row) return list.loading || detail.loading || newer || gone ? <StripToCome slot="project-strip" reading words="Reading the project." /> : null
  const now = nowOf(row)
  const branch = detail.value?.checkouts.find((c) => c.root)?.branch ?? detail.value?.checkouts[0]?.branch
  const here = () => {
    change({ repo: row.root })
    store.go('#/new/describe')
  }
  return (
    <section data-slot="project-strip" aria-label="This project" className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-4 pt-1 pb-3">
      <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Lamp state={now.lamp} label={now.word} className="ml-0.5" />
          <h1 className="m-0 min-w-0 truncate text-screen text-ink-strong" title={row.name}>
            {row.name}
          </h1>
        </div>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 pl-5 mono-meta text-muted-foreground">
          <span>
            {`${row.runs} ${row.runs === 1 ? 'run' : 'runs'}`}
            {row.live > 0 ? `, ${row.live} at work` : ''}
            {now.waits > 0 ? `, ${now.waits} ${now.waits === 1 ? 'needs' : 'need'} you` : ''}
          </span>
          {branch && <span className="mono-code">{branch}</span>}
          <span className="flex min-w-0 items-baseline gap-1">
            <span className="min-w-0 truncate mono-code" title={row.root}>
              {shortPath(row.root)}
            </span>
            {row.exists && <ShowKey path={row.root} what="the project’s folder" className="-my-2 flex-none self-center" />}
          </span>
        </div>
      </div>
      {row.exists ? (
        <>
          <TerminalHere store={store} dir={row.root} />
          <Tip label={row.git === false ? 'A run needs a git repository: run git init here first' : 'Start a run in this project'}>
            <Button size="sm" variant="outline" disabled={row.git === false} onClick={here}>
              <Icon name="plus" size={13} />
              New run here
            </Button>
          </Tip>
        </>
      ) : (
        <p className="m-0 text-body text-alert-ink">This folder is gone.{row.runs > 0 && ' What ran in it can still be read.'}</p>
      )}
    </section>
  )
}

// TerminalHere opens a terminal in the project's folder, in the drawer: a plain shell, or a harness as you
// would start it yourself.
function TerminalHere({ store, dir }: { store: WorkbenchStore; dir: string }) {
  const readOnly = useAppStatus()?.read_only ?? false
  const installed = (useHarnesses()?.harnesses ?? []).filter((harness) => harness.state !== 'missing')
  return (
    <DropdownMenu>
      <Tip label={readOnly ? 'Read-only: no terminal opens' : 'Open a terminal in this folder'}>
        <DropdownMenuTrigger render={<Button size="sm" variant="outline" disabled={readOnly} />}>
          <Icon name="term" size={13} />
          Terminal
          <Icon name="chev-d" size={11} />
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onClick={() => void terminalFor(store, { dir })}>
          <Icon name="term" size={14} />
          A plain shell
        </DropdownMenuItem>
        {installed.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>A harness of yours</DropdownMenuLabel>
              {installed.map(({ id }) => (
                <DropdownMenuItem key={id} onClick={() => void terminalFor(store, { harness: id, dir })}>
                  <Icon name="chipset" size={14} />
                  {id}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
