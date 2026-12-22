// A workspace's own controls (Z24): the row under the page header (the run it shows, and its menu:
// Rename, Duplicate, Keep as it is, Export, Delete with Undo) and the sidebar's New workspace (blank, from
// one of today's layouts, from a file).
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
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
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { working } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { runTitle } from '@/lib/runview'
import { saveText } from '@/lib/save'
import { useSelection } from './context'
import { fileName, NAME_MAX } from './saved-layouts'
import type { WorkbenchStore } from './store'
import { TEMPLATES } from './templates'

// Naming is what the name dialog is for: a new workspace (blank, or from a template), a copy, or a
// workspace's new name.
type Naming = { kind: 'blank' } | { kind: 'template'; template: string; name: string } | { kind: 'copy'; id: string } | { kind: 'rename'; id: string } | null

export function NewWorkspaceKey({ store }: { store: WorkbenchStore }) {
  const [naming, setNaming] = useState<Naming>(null)
  const file = useRef<HTMLInputElement>(null)
  const readOnly = store.saved.readOnly
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (!chosen) return
    try {
      const { name, skipped } = await store.importWorkspace(await chosen.text())
      toast.add({ title: `Imported ${name}`, description: skipped.length ? `Left out what this app has no panel for: ${skipped.join(', ')}.` : undefined, data: { lamp: skipped.length ? 'amber' : 'green' } })
    } catch (error) {
      toast.add({ title: `${chosen.name} was not imported`, description: error instanceof Error ? error.message : String(error), data: { lamp: 'red' } })
    }
  }
  return (
    <>
      <DropdownMenu>
        <Tip label={readOnly ? 'Workspaces are read-only here: a later app keeps them' : 'New workspace'}>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="New workspace" disabled={readOnly} />}>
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
            <DropdownMenuSubContent className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Laid out as one of the app's layouts</DropdownMenuLabel>
                {TEMPLATES.map((t) => (
                  <DropdownMenuItem key={t.id} onClick={() => setNaming({ kind: 'template', template: t.id, name: t.name })}>
                    {t.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onClick={() => file.current?.click()}>
            <Icon name="folder" size={14} />
            Import a file…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input ref={file} type="file" accept=".json,application/json" className="hidden" aria-label="A workspace file to import" onChange={(e) => void importFile(e)} />
      <NameDialog store={store} naming={naming} onDone={() => setNaming(null)} />
    </>
  )
}

// failed says in a notice what the app could not keep or delete, and why.
const failed = (title: string) => (error: unknown) => {
  toast.add({ title, description: error instanceof Error ? error.message : String(error), data: { lamp: 'red' } })
}

// WorkspaceRow is the row under the page header on a workspace: the run it shows, and its menu.
export function WorkspaceRow({ store }: { store: WorkbenchStore }) {
  const id = store.workspaceShown()
  const [naming, setNaming] = useState<Naming>(null)
  if (!id) return null
  const own = store.saved.get(id)
  const name = store.workspaceName(id)
  const changed = store.isChanged()
  const readOnly = store.saved.readOnly
  return (
    <div data-slot="page-tabs-row" className="flex min-h-9 flex-wrap items-center gap-x-2 border-t border-rule px-2.5">
      <ShowsMenu store={store} />
      <span className="flex-1" />
      {!own && <span className="mono-meta text-muted-foreground">from {store.workspaces().find((w) => w.id === id)?.extension ?? 'an extension'}</span>}
      <DropdownMenu>
        <Tip label={`More for ${name}`}>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More for the workspace ${name}`} />}>
            <Icon name="more" size={14} />
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent align="end" className="w-64">
          {own && (
            <DropdownMenuItem disabled={readOnly} onClick={() => setNaming({ kind: 'rename', id })}>
              Rename…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={readOnly} onClick={() => setNaming({ kind: 'copy', id })}>
            {own ? 'Duplicate…' : 'Make a copy of your own…'}
          </DropdownMenuItem>
          {own && (
            <DropdownMenuItem
              disabled={readOnly || !changed}
              onClick={() => {
                const kept = () => toast.add({ title: `${name} keeps this arrangement`, description: 'Reset now brings this one back.', data: { lamp: 'green' } })
                store.saveWorkspace().then(kept, failed(`${name} was not saved`))
              }}
            >
              Keep as it is now
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => {
              const page = store.exportPage()
              if (page) saveText(fileName(page.name), page.text)
            }}
          >
            Export…
          </DropdownMenuItem>
          {own && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" disabled={readOnly} onClick={() => void store.deleteWorkspace(id).catch(failed(`${name} was not deleted`))}>
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <NameDialog store={store} naming={naming} onDone={() => setNaming(null)} />
    </div>
  )
}

// ShowsMenu picks the run the workspace shows: its panels that show a run show this one.
function ShowsMenu({ store }: { store: WorkbenchStore }) {
  const runs = useRuns()
  const [{ run: shown }] = useSelection()
  const list = useMemo(() => {
    const all = runs.value?.runs ?? []
    const busy = all.filter((r) => working(r))
    const rest = all.filter((r) => !working(r)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
    return [...busy, ...rest].slice(0, 12)
  }, [runs.value])
  const current = runs.value?.runs.find((r) => r.key === shown)
  return (
    <span className="flex min-w-0 items-center gap-1.5 py-1">
      <span className="label-small text-muted-foreground" id="workspace-shows">
        Shows
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-labelledby="workspace-shows workspace-shows-run" className="min-w-0 max-w-80" />}>
          <span id="workspace-shows-run" className="min-w-0 truncate">
            {current ? runTitle(current) : shown ? shown : 'No run picked'}
          </span>
          <Icon name="chev-d" size={12} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-80">
          <DropdownMenuGroup>
            <DropdownMenuLabel>The run this workspace's panels show</DropdownMenuLabel>
            {list.length === 0 && <DropdownMenuItem disabled>{runs.loading ? 'Reading the runs…' : 'forge lists no run.'}</DropdownMenuItem>}
            {list.map((run) => (
              <DropdownMenuItem key={run.key} onClick={() => store.showRunHere(run.key)}>
                <span className="min-w-0 flex-1 truncate">{runTitle(run)}</span>
                {working(run) && <DropdownMenuShortcut>at work</DropdownMenuShortcut>}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

function NameDialog({ store, naming, onDone }: { store: WorkbenchStore; naming: Naming; onDone(): void }) {
  return (
    <AlertDialog open={naming !== null} onOpenChange={(open) => !open && onDone()}>
      <AlertDialogContent>{naming && <NameForm key={JSON.stringify(naming)} store={store} naming={naming} onDone={onDone} />}</AlertDialogContent>
    </AlertDialog>
  )
}

function NameForm({ store, naming, onDone }: { store: WorkbenchStore; naming: NonNullable<Naming>; onDone(): void }) {
  const first =
    naming.kind === 'rename' ? store.workspaceName(naming.id) : naming.kind === 'copy' ? store.copyNameOf(naming.id) : naming.kind === 'template' ? store.freeName(naming.name) : ''
  const [name, setName] = useState(first)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const words = {
    blank: ['New workspace', 'An empty page of your own: add any panel with Add panel, and arrange it as you like.', 'Make the workspace'],
    template: ['New workspace', 'Laid out as the app laid this out before, then yours to change.', 'Make the workspace'],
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
      else await store.newWorkspace(name, naming.kind === 'blank' ? { blank: true } : naming.kind === 'template' ? { template: naming.template } : { copy: naming.id })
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
