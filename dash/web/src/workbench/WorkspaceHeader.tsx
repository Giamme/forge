// A workspace's own controls (Z24): in the page header the run it shows; in the page's menu, and in its card's on the
// page of all of them, Rename, Duplicate, Keep as it is, Export and Delete with Undo; and the dialog that names one.
import { useState } from 'react'
import { Icon } from '@/components/icons'
import { NameForm } from '@/components/name-form'
import { Tip } from '@/components/tooltip-button'
import { AlertDialog, AlertDialogContent } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { toast } from '@/components/ui/toast'
import { useRuns } from '@/lib/live'
import { runTitle } from '@/lib/runview'
import { saveText } from '@/lib/save'
import { useSelection } from './context'
import { failed } from './new-workspace'
import { RunItems } from './RunItems'
import { fileName, NAME_MAX } from './saved-layouts'
import type { WorkbenchStore } from './store'

// Naming is what the name dialog is for: a blank workspace, a copy, or a workspace's new name.
export type Naming = { kind: 'blank' } | { kind: 'copy'; id: string } | { kind: 'rename'; id: string } | null

// WorkspaceItems are what a workspace's menu offers: in the page's menu while it shows (page), and on its card on the
// page of all of them. onName opens the dialog that names one, which outlives the menu.
export function WorkspaceItems({ store, id, page = false, onName }: { store: WorkbenchStore; id: string; page?: boolean; onName(naming: Naming): void }) {
  const own = !!store.saved.get(id)
  const name = store.workspaceName(id)
  const readOnly = store.saved.readOnly
  const keep = () => {
    const kept = () => toast.add({ title: `${name} keeps this arrangement`, description: 'Reset now brings this one back.', data: { lamp: 'green' } })
    store.saveWorkspace().then(kept, failed(`${name} was not saved`))
  }
  const exportIt = () => {
    const file = store.exportWorkspace(id)
    if (file) saveText(fileName(file.name), file.text)
    else toast.add({ title: `${name} holds no panel to export` })
  }
  return (
    <>
      {own && (
        <DropdownMenuItem disabled={readOnly} onClick={() => onName({ kind: 'rename', id })}>
          <Icon name="kit:pencil" size={14} />
          Rename…
        </DropdownMenuItem>
      )}
      <DropdownMenuItem disabled={readOnly} onClick={() => onName({ kind: 'copy', id })}>
        <Icon name="copy" size={14} />
        {own ? 'Duplicate…' : 'Make a copy of your own…'}
      </DropdownMenuItem>
      {page && own && (
        <DropdownMenuItem disabled={readOnly || !store.isChanged()} onClick={keep}>
          <Icon name="save" size={14} />
          Keep as it is now
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={exportIt}>
        <Icon name="kit:download" size={14} />
        Export…
      </DropdownMenuItem>
      {own && (
        <DropdownMenuItem variant="destructive" disabled={readOnly} onClick={() => void store.deleteWorkspace(id).catch(failed(`${name} was not deleted`))}>
          <Icon name="kit:trash" size={14} />
          Delete
        </DropdownMenuItem>
      )}
    </>
  )
}

// WorkspaceMenu is the menu on a workspace's card.
export function WorkspaceMenu({ store, id, className }: { store: WorkbenchStore; id: string; className?: string }) {
  const [naming, setNaming] = useState<Naming>(null)
  const name = store.workspaceName(id)
  return (
    <>
      <DropdownMenu>
        <Tip label={`More for ${name}`}>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More for the workspace ${name}`} className={className} />}>
            <Icon name="more" size={14} />
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent align="end" className="w-60">
          <WorkspaceItems store={store} id={id} onName={setNaming} />
        </DropdownMenuContent>
      </DropdownMenu>
      <NameDialog store={store} naming={naming} onDone={() => setNaming(null)} />
    </>
  )
}

// WorkspaceShows picks the run the workspace shows: its panels that show a run show this one. A workspace without such
// a panel has no use for it.
export function WorkspaceShows({ store }: { store: WorkbenchStore }) {
  const runs = useRuns()
  const [{ run: shown }] = useSelection()
  const current = runs.value?.runs.find((r) => r.key === shown)
  if (!store.holdsRunPanel()) return null
  return (
    <span className="flex min-w-0 flex-[0_1_auto] items-center gap-1.5">
      <span className="label-small text-muted-foreground" id="workspace-shows">
        Shows
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-labelledby="workspace-shows workspace-shows-run" className="min-w-0 max-w-64" />}>
          <span id="workspace-shows-run" className="min-w-0 truncate">
            {current ? runTitle(current) : shown ? shown : 'No run picked'}
          </span>
          <Icon name="chev-d" size={12} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[440px]">
          <DropdownMenuGroup>
            <DropdownMenuLabel>The run this workspace's panels show</DropdownMenuLabel>
            <RunItems onPick={(run) => store.showRunHere(run.key)} />
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

export function NameDialog({ store, naming, onDone }: { store: WorkbenchStore; naming: Naming; onDone(): void }) {
  return (
    <AlertDialog open={naming !== null} onOpenChange={(open) => !open && onDone()}>
      <AlertDialogContent>{naming && <NameWorkspace key={JSON.stringify(naming)} store={store} naming={naming} onDone={onDone} />}</AlertDialogContent>
    </AlertDialog>
  )
}

function NameWorkspace({ store, naming, onDone }: { store: WorkbenchStore; naming: NonNullable<Naming>; onDone(): void }) {
  const own = naming.kind === 'rename' ? naming.id : undefined
  const words = {
    blank: { title: 'New workspace', about: 'An empty page of your own: add any panel with Add panel, and arrange it as you like.', action: 'Make the workspace' },
    copy: { title: 'Duplicate', about: 'A copy as it is now, kept under its own name.', action: 'Duplicate' },
    rename: { title: 'Rename', about: 'It keeps its arrangement, its address and its pins.', action: 'Rename' },
  }[naming.kind]
  return (
    <NameForm
      {...words}
      name={naming.kind === 'rename' ? store.workspaceName(naming.id) : naming.kind === 'copy' ? store.copyNameOf(naming.id) : ''}
      longest={NAME_MAX}
      problem={(name) => store.nameProblem(name, own)}
      onName={(name) => (own ? store.renameWorkspace(own, name) : store.newWorkspace(name, naming.kind === 'copy' ? { copy: naming.id } : { blank: true }))}
      onDone={onDone}
    />
  )
}
