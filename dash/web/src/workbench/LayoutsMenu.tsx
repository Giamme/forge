// Layouts and panels (board 3): the built-in layouts and the screens, the user's own layouts, what to do
// with the one that is on (save, save as new, rename, delete, reset), one layout per project, the lock,
// the panels of this layout, and a layout as a file (export and import).
import { useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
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
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { toast } from '@/components/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { saveText } from '@/lib/save'
import { cn } from '@/lib/utils'
import { useWorkbench } from './context'
import { shortcut } from './keys'
import { registry, usePanels } from './registry'
import { fileName, NAME_MAX, skippedWords } from './saved-layouts'
import type { LayoutEntry, WorkbenchStore } from './store'

const MAX_FILE = 1 << 20

type Naming = { kind: 'new' } | { kind: 'rename'; id: string; name: string }

export function LayoutsMenu() {
  const store = useWorkbench()
  const panels = usePanels()
  const [open, setOpen] = useState(false)
  const [naming, setNaming] = useState<Naming | null>(null)
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const bank = store.layouts()
  const builtIn = bank.filter((l) => !l.user && !l.extension)
  const yours = bank.filter((l) => l.user)
  const extensions = bank.filter((l) => l.extension)
  const current = store.layout
  const own = store.saved.get(current)
  const readOnly = store.saved.readOnly
  const changed = store.isChanged()

  const failed = (what: string) => (error: unknown) =>
    toast.add({ title: what, description: error instanceof Error ? error.message : String(error), data: { lamp: 'red' } })

  const save = () =>
    store.saveLayout().then(() => toast.add({ title: `Saved ${store.layoutName(current)}`, data: { lamp: 'green' } }), failed('The layout was not saved'))

  const exportLayout = () => {
    const out = store.exportLayout()
    if (out) saveText(fileName(out.name), out.text)
  }

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0]
    event.target.value = '' // the same file can be chosen again
    if (!chosen) return
    if (chosen.size > MAX_FILE) return failed('The layout was not imported')(new Error('This file is larger than a layout can be (1 MB).'))
    try {
      const { name, skipped } = await store.importLayout(await chosen.text())
      setOpen(false)
      toast.add({ title: `Imported ${name}`, description: skippedWords(skipped) || undefined, data: { lamp: skipped.length ? 'amber' : 'green' } })
    } catch (error) {
      failed('The layout was not imported')(error)
    }
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <Tip label="Layouts and panels">
          <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label="Layouts and panels" className="border-rule-2" />}>
            <Icon name="layout" size={15} />
          </PopoverTrigger>
        </Tip>
        <PopoverContent align="end" aria-label="Layouts and panels" className="w-[348px]">
          <Section label="Built in">
            {builtIn.map((layout) => (
              <LayoutRow key={layout.id} store={store} layout={layout} index={bank.indexOf(layout)} />
            ))}
          </Section>
          <Section label="Screens">
            {store.screens().map((layout) => (
              <LayoutRow key={layout.id} store={store} layout={layout} />
            ))}
          </Section>
          <Section label="Yours">
            {yours.length ? (
              yours.map((layout) => <LayoutRow key={layout.id} store={store} layout={layout} index={bank.indexOf(layout)} />)
            ) : (
              <p className="m-0 px-3 pb-1.5 text-[12px] text-muted-foreground">None yet. Save as new keeps this arrangement as one of yours.</p>
            )}
          </Section>
          {extensions.length > 0 && (
            <Section label="From extensions">
              {extensions.map((layout) => (
                <LayoutRow key={layout.id} store={store} layout={layout} index={bank.indexOf(layout)} />
              ))}
            </Section>
          )}
          <div className="mt-1.5 flex flex-wrap gap-1.5 border-t border-rule-2 px-3 py-2.5">
            {own ? (
              <Button disabled={readOnly || !changed} onClick={() => void save()}>
                Save
              </Button>
            ) : (
              <Tip label={`${registry.layout(current) ? 'An extension’s layout' : 'A built-in layout'} keeps its shape by itself: Save as new makes one of yours`}>
                <Button disabled focusableWhenDisabled>
                  Save
                </Button>
              </Tip>
            )}
            <Button variant="outline" disabled={readOnly} onClick={() => setNaming({ kind: 'new' })}>
              Save as new
            </Button>
            <Button variant="outline" disabled={!changed} onClick={() => store.resetLayout()}>
              Reset
            </Button>
            {own && (
              <>
                <Button variant="ghost" disabled={readOnly} onClick={() => setNaming({ kind: 'rename', id: own.id, name: own.name })}>
                  Rename
                </Button>
                <Button variant="ghost" disabled={readOnly} onClick={() => setDeleting({ id: own.id, name: own.name })}>
                  Delete
                </Button>
              </>
            )}
          </div>
          {readOnly && (
            <p className="m-0 px-3 pb-2 text-[12px] text-alert-ink">
              Your layouts were saved by a later dashboard: they are read here, and left as they are.
            </p>
          )}
          <OnOff
            label="One layout per project"
            hint="A run opens in the layout you last used for its project's runs."
            on={store.perProject()}
            onChange={(on) => store.setPerProject(on)}
            first
          />
          <OnOff label="Lock panels in place" hint="No dragging, resizing or moving panels." on={store.locked()} onChange={(on) => store.setLocked(on)} />
          <OnOff label="Names on the rail" hint="Each panel's name under its icon." on={store.railLabels()} onChange={(on) => store.setRailLabels(on)} />
          <div className="border-t border-rule-2 px-3 pt-2.5 pb-1.5 label-small text-muted-foreground" id="layout-panels-label">
            Panels in this layout
          </div>
          <div role="group" aria-labelledby="layout-panels-label" className="flex flex-wrap gap-[5px] px-3 pb-3">
            {panels.map((def) => {
              const on = store.hasPanel(def.id)
              return (
                <button
                  key={def.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => store.togglePanel(def.id)}
                  className={cn(
                    'inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-small border px-2 text-[12px] outline-none focus-visible:border-route',
                    on ? 'border-rule-2 bg-key text-ink-strong' : 'border-rule bg-transparent text-ink-2 hover:text-ink-strong',
                  )}
                >
                  <Lamp state={on ? 'route' : 'off'} decorative />
                  {def.title}
                </button>
              )
            })}
          </div>
          <div className="flex gap-4 border-t border-rule-2 bg-panel-head px-3 py-2">
            <Button variant="link" className="font-mono text-[12px]" onClick={exportLayout}>
              Export layout
            </Button>
            <Button variant="link" className="font-mono text-[12px]" disabled={readOnly} onClick={() => file.current?.click()}>
              Import layout
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label="A layout file to import"
        onChange={(event) => void importFile(event)}
      />
      <NameDialog
        naming={naming}
        store={store}
        onClose={() => setNaming(null)}
        onDone={(name) => {
          setNaming(null)
          setOpen(false)
          toast.add({ title: naming?.kind === 'rename' ? `Renamed it ${name}` : `Saved ${name}, one of yours`, data: { lamp: 'green' } })
        }}
      />
      <DeleteDialog
        target={deleting}
        store={store}
        onClose={() => setDeleting(null)}
        onDone={(name) => {
          setDeleting(null)
          toast.add({ title: `Deleted ${name}`, data: { lamp: 'green' } })
        }}
      />
    </>
  )
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col">
      <div className="px-3 pt-2.5 pb-1 label-small text-muted-foreground" aria-hidden="true">
        {label}
      </div>
      {children}
    </div>
  )
}

function LayoutRow({ store, layout, index }: { store: WorkbenchStore; layout: LayoutEntry; index?: number }) {
  const on = layout.id === store.layout
  const keys = index !== undefined && index < 9 ? shortcut({ kind: 'layout', index }) : ''
  return (
    <button
      type="button"
      aria-current={on ? 'true' : undefined}
      onClick={() => store.switchLayout(layout.id)}
      className={cn(
        'flex min-h-[30px] cursor-pointer items-center gap-2 border-0 bg-transparent px-3 text-left text-[13px] text-ink-strong outline-none hover:bg-key-hover focus-visible:bg-key-hover focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset',
        on && 'bg-key',
      )}
    >
      <Lamp state={on ? 'route' : 'off'} decorative />
      <span className={cn('min-w-0 flex-1 truncate', on && 'font-semibold')}>{layout.name}</span>
      {layout.extension && <span className="max-w-28 truncate mono-meta text-muted-foreground">{layout.extension}</span>}
      {store.isChanged(layout.id) && <span className="text-[11px] text-lamp-amber">Changed</span>}
      {keys && <span className="mono-meta text-muted-foreground">{keys}</span>}
    </button>
  )
}

function OnOff({ label, hint, on, onChange, first }: { label: string; hint: string; on: boolean; onChange: (on: boolean) => void; first?: boolean }) {
  const id = useId()
  return (
    <div className={cn('flex min-h-[34px] items-center gap-2 px-3', first && 'border-t border-rule-2')}>
      <span className="flex-1 text-[13px] text-ink" id={`${id}-label`}>
        {label}
      </span>
      <span className="sr-only" id={`${id}-hint`}>
        {hint}
      </span>
      <ToggleGroup
        size="sm"
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        value={[on ? 'on' : 'off']}
        onValueChange={(value) => value[0] && onChange(value[0] === 'on')}
      >
        <ToggleGroupItem value="on">On</ToggleGroupItem>
        <ToggleGroupItem value="off">Off</ToggleGroupItem>
      </ToggleGroup>
    </div>
  )
}

// NameDialog asks for a layout's name: a new one's (Save as new) or a new name (Rename).
function NameDialog({ naming, store, onClose, onDone }: { naming: Naming | null; store: WorkbenchStore; onClose: () => void; onDone: (name: string) => void }) {
  return (
    <AlertDialog open={!!naming} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>{naming && <NameForm key={naming.kind} naming={naming} store={store} onDone={onDone} />}</AlertDialogContent>
    </AlertDialog>
  )
}

function NameForm({ naming, store, onDone }: { naming: Naming; store: WorkbenchStore; onDone: (name: string) => void }) {
  const renaming = naming.kind === 'rename' ? naming : null
  const [name, setName] = useState(renaming ? renaming.name : '')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const wrong = store.nameProblem(name, renaming?.id)
    if (wrong) return setProblem(wrong)
    setBusy(true)
    try {
      if (renaming) await store.renameLayout(renaming.id, name)
      else await store.saveAsNew(name)
      onDone(store.layoutName(renaming ? renaming.id : store.layout))
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="contents">
      <AlertDialogBody>
        <AlertDialogTitle>{renaming ? `Rename ${renaming.name}` : 'Save as a new layout'}</AlertDialogTitle>
        <AlertDialogDescription>
          {renaming ? 'Its panels stay as they were saved.' : `The panels as they are now, as one of your layouts, with its own key.`}
        </AlertDialogDescription>
        <label className="label-small text-muted-foreground" htmlFor="layout-name">
          Name
        </label>
        <Input
          id="layout-name"
          autoFocus
          value={name}
          maxLength={NAME_MAX}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? 'layout-name-problem' : undefined}
          onChange={(event) => {
            setName(event.target.value)
            setProblem(null)
          }}
        />
        {problem && <FieldError id="layout-name-problem">{problem}</FieldError>}
      </AlertDialogBody>
      <AlertDialogFooter>
        <span className="flex-1" />
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <Button type="submit" disabled={busy}>
          {renaming ? 'Rename' : 'Save'}
        </Button>
      </AlertDialogFooter>
    </form>
  )
}

function DeleteDialog({
  target,
  store,
  onClose,
  onDone,
}: {
  target: { id: string; name: string } | null
  store: WorkbenchStore
  onClose: () => void
  onDone: (name: string) => void
}) {
  const [problem, setProblem] = useState<string | null>(null)
  const remove = async () => {
    if (!target) return
    try {
      await store.deleteLayout(target.id)
      setProblem(null)
      onDone(target.name)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <AlertDialog
      open={!!target}
      onOpenChange={(open) => {
        if (!open) {
          setProblem(null)
          onClose()
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogBody>
          <AlertDialogTitle>Delete {target?.name}?</AlertDialogTitle>
          <AlertDialogDescription>The layout is gone for good: export it first to keep a copy. Home takes its place if it is on.</AlertDialogDescription>
          {problem && <FieldError>{problem}</FieldError>}
        </AlertDialogBody>
        <AlertDialogFooter>
          <span className="flex-1" />
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={() => void remove()}>
            Delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
