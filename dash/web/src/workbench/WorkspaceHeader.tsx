// A workspace's own controls (Z24): in the page header the run it shows; in the page's menu, and in its card's on the
// page of all of them, Rename, Duplicate, Keep as it is, Export and Delete with Undo; and the dialog that names one.
import { useMemo, useState, type FormEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { repoName, repoOf, working } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { runTitle } from '@/lib/runview'
import { saveText } from '@/lib/save'
import { RUN_STATES, runState } from '@/lib/status'
import { useSelection } from './context'
import { failed } from './new-workspace'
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
  const list = useMemo(() => {
    const all = runs.value?.runs ?? []
    const busy = all.filter((r) => working(r))
    const rest = all.filter((r) => !working(r)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
    return [...busy, ...rest].slice(0, 12)
  }, [runs.value])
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
        <DropdownMenuContent align="end" className="w-96">
          <DropdownMenuGroup>
            <DropdownMenuLabel>The run this workspace's panels show</DropdownMenuLabel>
            {list.length === 0 && <DropdownMenuItem disabled>{runs.loading ? 'Reading the runs…' : 'forge lists no run.'}</DropdownMenuItem>}
            {list.map((run) => (
              <DropdownMenuItem key={run.key} onClick={() => store.showRunHere(run.key)}>
                <Lamp state={RUN_STATES[runState(run)].lamp} label={RUN_STATES[runState(run)].word} />
                <span className="min-w-0 flex-1 truncate">{runTitle(run)}</span>
                <DropdownMenuShortcut>{repoName(repoOf(run))}</DropdownMenuShortcut>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

export function NameDialog({ store, naming, onDone }: { store: WorkbenchStore; naming: Naming; onDone(): void }) {
  return (
    <AlertDialog open={naming !== null} onOpenChange={(open) => !open && onDone()}>
      <AlertDialogContent>{naming && <NameForm key={JSON.stringify(naming)} store={store} naming={naming} onDone={onDone} />}</AlertDialogContent>
    </AlertDialog>
  )
}

function NameForm({ store, naming, onDone }: { store: WorkbenchStore; naming: NonNullable<Naming>; onDone(): void }) {
  const first = naming.kind === 'rename' ? store.workspaceName(naming.id) : naming.kind === 'copy' ? store.copyNameOf(naming.id) : ''
  const [name, setName] = useState(first)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const words = {
    blank: ['New workspace', 'An empty page of your own: add any panel with Add panel, and arrange it as you like.', 'Make the workspace'],
    copy: ['Duplicate', 'A copy as it is now, kept under its own name.', 'Duplicate'],
    rename: ['Rename', 'It keeps its arrangement, its address and its pins.', 'Rename'],
  }[naming.kind]
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const wrong = store.nameProblem(name, naming.kind === 'rename' ? naming.id : undefined)
    if (wrong) return setProblem(wrong)
    setBusy(true)
    try {
      if (naming.kind === 'rename') await store.renameWorkspace(naming.id, name)
      else await store.newWorkspace(name, naming.kind === 'blank' ? { blank: true } : { copy: naming.id })
      onDone()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="contents">
      <AlertDialogBody>
        <AlertDialogTitle>{words[0]}</AlertDialogTitle>
        <AlertDialogDescription>{words[1]}</AlertDialogDescription>
        <label className="label-small text-muted-foreground" htmlFor="workspace-new-name">
          Name
        </label>
        <Input
          id="workspace-new-name"
          autoFocus
          value={name}
          maxLength={NAME_MAX}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? 'workspace-new-name-problem' : undefined}
          onChange={(event) => {
            setName(event.target.value)
            setProblem(null)
          }}
        />
        {problem && <FieldError id="workspace-new-name-problem">{problem}</FieldError>}
      </AlertDialogBody>
      <AlertDialogFooter>
        <span className="flex-1" />
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <Button type="submit" disabled={busy}>
          {words[2]}
        </Button>
      </AlertDialogFooter>
    </form>
  )
}
