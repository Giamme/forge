// A project's strip (Z14, the Project board): its name, folder and branch, its runs, and New run here,
// which starts New run in this project. Under the page's tabs, whichever tab shows.
import { useEffect } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useDraft } from '@/lib/plans'
import { useProject, useProjects } from '@/lib/projects'
import type { WorkbenchStore } from './store'

export function ProjectStrip({ store, id }: { store: WorkbenchStore; id: string }) {
  const [list, again] = useProjects()
  const row = list.value?.projects.find((p) => p.id === id)
  const [detail] = useProject(list.value ? id : null)
  // A project the list does not hold is newer than the list, which is read again then, or gone: its own
  // answer says which.
  const newer = !!list.value && !row && !!detail.value
  const gone = !!list.value && !row && detail.error === 'not found'
  useEffect(() => {
    if (newer) again()
    else if (gone) store.projectGone(id)
  }, [newer, gone, again, store, id])
  const [, change] = useDraft()
  if (!row) return null
  const branch = detail.value?.checkouts.find((c) => c.root)?.branch ?? detail.value?.checkouts[0]?.branch
  const here = () => {
    change({ repo: row.root })
    store.go('#/new/describe')
  }
  return (
    <section data-slot="project-strip" aria-label="This project" className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-rule px-3.5 py-2">
      <Lamp state={!row.exists ? 'hollow-red' : row.live > 0 ? 'amber' : 'off'} label={!row.exists ? 'Folder missing' : row.live > 0 ? `${row.live} at work` : 'Idle'} />
      <h1 className="m-0 text-[15px] font-semibold text-ink-strong">{row.name}</h1>
      <span className="min-w-0 flex-[1_1_240px] truncate mono-meta text-muted-foreground" title={row.root}>
        {row.root}
        {branch ? ` · ${branch}` : ''}
        {` · ${row.runs} ${row.runs === 1 ? 'run' : 'runs'}`}
        {row.live > 0 ? `, ${row.live} at work` : ''}
      </span>
      <Button size="sm" variant="outline" onClick={here} disabled={!row.exists}>
        <Icon name="plus" size={13} />
        New run here
      </Button>
    </section>
  )
}
