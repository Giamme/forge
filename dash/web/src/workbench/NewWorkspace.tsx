// NewWorkspaceKey is the Workspaces sidebar's New workspace: a blank one under a name, one of the ready ones at once, or
// one from a file. The page of all workspaces offers the same, with a picture of each.
import { useRef, useState, type RefObject } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { importWorkspaceFile, READ_ONLY, useMakeWorkspace, WAYS } from './new-workspace'
import type { WorkbenchStore } from './store'
import { JOB_TEMPLATES } from './templates'
import { NameDialog, type Naming } from './WorkspaceHeader'

export function NewWorkspaceKey({ store }: { store: WorkbenchStore }) {
  const [naming, setNaming] = useState<Naming>(null)
  const file = useRef<HTMLInputElement>(null)
  const { make, making } = useMakeWorkspace(store)
  const readOnly = store.saved.readOnly
  return (
    <>
      <DropdownMenu>
        <Tip label={readOnly ? READ_ONLY : 'New workspace'}>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="New workspace" disabled={readOnly || making} />}>
            <Icon name="plus" size={15} />
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuItem onClick={() => setNaming({ kind: 'blank' })}>
            <Icon name="plus" size={14} />
            Blank…
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Icon name="layout" size={14} />
              From a template
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-60">
              {JOB_TEMPLATES.map((template) => (
                <DropdownMenuItem key={template.id} onClick={() => make(template)}>
                  {template.name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => store.go(WAYS)}>See them all as pictures</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onClick={() => file.current?.click()}>
            <Icon name="folder" size={14} />
            Import a file…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <WorkspaceFile input={file} store={store} />
      <NameDialog store={store} naming={naming} onDone={() => setNaming(null)} />
    </>
  )
}

// WorkspaceFile is the unseen field a key opens to choose a workspace's file.
export function WorkspaceFile({ input, store }: { input: RefObject<HTMLInputElement | null>; store: WorkbenchStore }) {
  return (
    <input
      ref={input}
      type="file"
      accept=".json,application/json"
      className="hidden"
      aria-label="A workspace file to import"
      onChange={(event) => {
        const chosen = event.target.files?.[0]
        event.target.value = ''
        if (chosen) void importWorkspaceFile(store, chosen)
      }}
    />
  )
}
