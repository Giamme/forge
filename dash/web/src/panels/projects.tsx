// Projects (H1, board 14 left): the repositories forge's runs worked in, the newest first. Each says
// how many runs it had, how many run now and how many findings are open, or that its folder is gone.
// Picking one shows it in Findings, Memories and Triage.
import { useRef } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { aboutProject } from '@/lib/extension-pieces'
import { useDraft } from '@/lib/plans'
import { projectMeta, usePickedProject, useProjects, type ProjectRow } from '@/lib/projects'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { PieceMarks, RowKeys } from '@/workbench/Pieces'
import { projectEntries } from '@/workbench/row-entries'
import { useRowSlot } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'
import { Foot, Say } from './library-parts'

export default function ProjectsPanel() {
  const [list, again] = useProjects()
  const projects = list.value?.projects
  const [picked, pick] = usePickedProject(projects)
  const commands = useCommands()
  const now = useNow(60_000)
  const sorted = [...(projects ?? [])].sort((a, b) => b.live - a.live || (b.last ?? 0) - (a.last ?? 0))
  const [, change] = useDraft()
  const open = (id: string) => {
    pick(id)
    commands.openPanel('findings')
  }
  const row = useRowMenu('project.row', (id) => {
    const project = projects?.find((p) => p.id === id)
    if (!project) return null
    const startHere = () => {
      change({ repo: project.root })
      commands.go('#/new/describe')
    }
    return { context: aboutProject(project.root), own: projectEntries(project, () => open(id), startHere) }
  })

  return (
    <div data-slot="projects" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        {!projects ? (
          <Say busy={list.loading} alert={!!list.error}>
            {list.error ? `forge could not list the projects: ${list.error}.` : 'Reading the projects.'}
          </Say>
        ) : projects.length === 0 ? (
          <Say>No project yet. A project is a repository forge ran in: start a run and it shows here.</Say>
        ) : (
          <ul aria-label="Projects" onContextMenu={row.onContextMenu} className="m-0 list-none p-0">
            {sorted.map((p) => (
              <ProjectItem
                key={p.id}
                project={p}
                now={now}
                picked={p.id === picked}
                onPick={() => pick(p.id)}
                onOpen={() => open(p.id)}
              />
            ))}
          </ul>
        )}
      </div>
      {row.menu}
      {projects && (
        <Foot>
          <span className="flex-1">
            {projects.length} {projects.length === 1 ? 'project' : 'projects'}
          </span>
          <Button variant="ghost" size="sm" onClick={again}>
            Read again
          </Button>
        </Foot>
      )}
    </div>
  )
}

function ProjectItem({ project, now, picked, onPick, onOpen }: { project: ProjectRow; now: number; picked: boolean; onPick: () => void; onOpen: () => void }) {
  const item = useRef<HTMLLIElement>(null)
  const placed = useRowSlot('project.row', aboutProject(project.root), item)
  return (
    <li ref={item} data-row={project.id} className="relative border-b border-rule">
      <button
        type="button"
        data-project={project.id}
        aria-current={picked || undefined}
        onClick={onPick}
        onDoubleClick={onOpen}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && picked) {
            event.preventDefault()
            onOpen()
          }
        }}
        className={cn(
          'flex w-full cursor-pointer flex-col gap-0.5 px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset',
          picked && 'bg-module-2 shadow-[inset_0_0_0_1px_var(--fd-rule-2)]',
        )}
        title={project.root}
      >
        <span className="flex items-center gap-2">
          <Lamp state={project.live > 0 ? 'amber' : 'off'} label={project.live > 0 ? 'a run is live' : 'no run is live'} />
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink-strong">{project.name}</span>
          <PieceMarks placed={placed} plain />
          <span className="mono-meta text-muted-foreground">{project.last ? ago(now - project.last * 1000) : ''}</span>
        </span>
        <span className="pl-[17px] mono-meta text-muted-foreground">
          {projectMeta({ ...project, exists: true })}
          {!project.exists && (
            <>
              {' · '}
              <span className="text-warn-ink">folder gone</span>
            </>
          )}
        </span>
      </button>
      <RowKeys placed={placed} className="right-2 bottom-1" />
    </li>
  )
}
