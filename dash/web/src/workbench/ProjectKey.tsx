// The project that an extension's page works in, after the extension's name in the page header: its name, and a menu that
// picks another. It is one pick for the whole app, the same as the project panels' own (ProjectPick). Without the room, the
// name gives way to a folder (head-room.ts).
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { projectsToPick, usePickedProject, usePickedRow, useProjects } from '@/lib/projects'
import { useWorkbench } from './context'
import { CrumbMark } from './CrumbMark'
import { shortcut } from './keys'

export function ProjectKey() {
  const project = usePickedRow()
  if (!project) return null
  return (
    <span data-slot="page-project" data-goes="words" className="-mr-1 flex min-w-14 items-center gap-0.5">
      <CrumbMark />
      <DropdownMenu>
        <Tip label="Work in another project">
          <DropdownMenuTrigger render={<Button variant="ghost" size="sm" aria-label={`Project: ${project.name}`} className="relative min-w-0 shrink gap-1 px-1.5 text-[13px]" />}>
            <Icon name="folder" size={14} className="hidden in-[[data-short~=main]]:block in-data-[gone=words]:block" />
            <span className="truncate in-[[data-short~=main]]:sr-only in-data-[gone=words]:sr-only">{project.name}</span>
            <Icon name="chev-d" size={11} className="flex-none text-muted-foreground" />
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent className="w-60">
          <ProjectItems />
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

// ProjectItems are the projects to pick from, in a menu.
export function ProjectItems() {
  const store = useWorkbench()
  const [list] = useProjects()
  const projects = list.value?.projects ?? []
  const [picked, pick] = usePickedProject(projects)
  const keys = shortcut({ kind: 'open-folder' })
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>Projects</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={picked} onValueChange={pick}>
          {projectsToPick(projects, picked).map((project) => (
            <DropdownMenuRadioItem key={project.id} value={project.id} closeOnClick>
              <span className="min-w-0 truncate">{project.name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => store.setOpeningFolder(true)}>
        <Icon name="folder" size={14} />
        Open a folder…
        {keys && <DropdownMenuShortcut>{keys}</DropdownMenuShortcut>}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => store.go('#/projects/all')}>
        <Icon name="list" size={14} />
        All projects
      </DropdownMenuItem>
    </>
  )
}
