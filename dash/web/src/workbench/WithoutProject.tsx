// What stands in the place of an extension's page that is about a project (panels[].needs in its manifest), while there is
// none to work in: what is missing, and the keys that help. The page stays loaded behind it, hears of a project as ever
// and goes on once there is one. The keyboard is given to it then, if it was here, and its keys in the header are back.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { repoName } from '@/lib/forge'
import { onComeBack } from '@/lib/fresh'
import { useForgeData } from '@/lib/live'
import { standIn } from '@/lib/panel-face'
import { PROJECTS, ProjectList } from '@/lib/projects'
import { shortPath } from '@/lib/short-path'
import { useWorkbench } from './context'
import type { FrameProject } from './extension-methods'
import { openHere } from './open-folder'
import { ProjectItems } from './ProjectKey'
import type { ExtensionPanelDef } from './registry'

// project is the one whose folder is gone, or null. of is the folder of the project that the page stays with, whichever is
// picked: that of a document, or of the project or the run whose page it is a tab of. panel is what its face is kept under.
export function WithoutProject({ def, project, of, panel, onGone }: { def: ExtensionPanelDef; project: FrameProject | null; of?: string; panel: string; onGone: (hadKeys: boolean) => void }) {
  const keys = useRef(false) // the keyboard is in here, or in the menu that opened from here
  const gone = useRef(onGone)
  useEffect(() => {
    gone.current = onGone
  }, [onGone])
  useLayoutEffect(() => () => gone.current(keys.current), [])
  useLayoutEffect(() => standIn(panel), [panel])
  return (
    <div data-slot="without-project" role="status" className="absolute inset-0 overflow-auto" onFocus={() => (keys.current = true)} onBlur={() => (keys.current = false)}>
      {def.role === 'main' ? (
        <Empty className="min-h-full">
          <EmptyIcon name="folder" />
          {project ? <FolderGone project={project} stays={!!of} /> : of ? <OffTheList root={of} /> : <NoneOpen name={def.extensionName ?? def.title} />}
        </Empty>
      ) : (
        // Beside the extension's own page, which says it whole.
        <Empty compact>
          <EmptyDescription>{project ? `The folder of ${project.name} is gone` : 'No project is open'}</EmptyDescription>
        </Empty>
      )}
    </div>
  )
}

function NoneOpen({ name }: { name: string }) {
  const store = useWorkbench()
  return (
    <>
      <EmptyTitle>Open a folder to work in</EmptyTitle>
      <EmptyDescription>{name} works in a project: a folder of yours, such as a repository.</EmptyDescription>
      <EmptyContent>
        <Button size="sm" onClick={() => store.setOpeningFolder(true)}>
          <Icon name="folder" size={14} />
          Open a folder
        </Button>
      </EmptyContent>
    </>
  )
}

function FolderGone({ project, stays }: { project: FrameProject; stays: boolean }) {
  const data = useForgeData()
  const [looked, setLooked] = useState(false)
  // However new the list is: a folder is put back in a second.
  useEffect(() => onComeBack(() => data.refresh(PROJECTS, Date.now())), [data])
  return (
    <>
      <EmptyTitle>The folder of {project.name} is gone</EmptyTitle>
      <EmptyDescription>
        {looked ? 'It is still not there.' : 'It was moved, renamed or deleted.'} {stays ? 'Once it is back, this goes on.' : 'Put it back, or work in another project.'}
      </EmptyDescription>
      <Path root={project.root} />
      <EmptyContent>
        <Button size="sm" variant="outline" onClick={() => void data.read(PROJECTS, ProjectList, {}, true).then(() => setLooked(true))}>
          Look again
        </Button>
        {!stays && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button size="sm" variant="outline" />}>
              Another project
              <Icon name="chev-d" size={12} />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-60">
              <ProjectItems />
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </EmptyContent>
    </>
  )
}

function OffTheList({ root }: { root: string }) {
  const store = useWorkbench()
  const data = useForgeData()
  return (
    <>
      <EmptyTitle>{repoName(root)} is off the list of projects</EmptyTitle>
      <EmptyDescription>Open its folder again, and this goes on.</EmptyDescription>
      <Path root={root} />
      <EmptyContent>
        <Button size="sm" onClick={() => void openHere(store, data, root)}>
          Open it again
        </Button>
      </EmptyContent>
    </>
  )
}

function Path({ root }: { root: string }) {
  return (
    <span className="max-w-full truncate mono-code text-muted-foreground" title={root}>
      {shortPath(root)}
    </span>
  )
}
