// The user's own views on the bar (Z25): their tiles after the areas, "+" to add one, and the dialog
// "Add a view to the bar" (also from "Pin to the bar" in a page's menu). A view's menu (right click, or
// the menu key) renames it, changes its icon, moves it, or takes it off the bar; a drag reorders.
import { useState, type DragEvent, type FormEvent } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { toast } from '@/components/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { usePref } from '@/lib/prefs'
import { useProjects } from '@/lib/projects'
import { cn } from '@/lib/utils'
import { format } from './address'
import { BAR_TILE } from './bar-tile'
import { BAR_VIEWS_KEY, barViewsOf, isShowing, MAX_VIEW_NAME, RUN_FILTERS, runFilterAddress, VIEW_ICONS, viewNameProblem, type BarView } from './bar-views'
import { useWorkbench } from './context'
import { shortcut } from './keys'
import type { WorkbenchStore } from './store'

const VIEW_DRAG = 'application/x-forge-bar-view'

export function BarViewTiles({ labels }: { labels: boolean }) {
  const store = useWorkbench()
  // The views as the setting has them now (another window may change them).
  const [kept] = usePref<unknown>(BAR_VIEWS_KEY, null)
  const views = barViewsOf(kept)
  const shown = store.address()
  const [menu, setMenu] = useState<string | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const drop = (event: DragEvent, index: number) => {
    const id = event.dataTransfer.getData(VIEW_DRAG)
    setOver(null)
    if (!id) return
    event.preventDefault()
    const from = views.findIndex((v) => v.id === id)
    store.moveBarView(id, from >= 0 && from < index ? index - 1 : index)
  }
  return (
    <>
      {views.map((view, index) => {
        const current = isShowing(view, shown)
        return (
          <div
            key={view.id}
            className={cn('relative flex flex-none', over === index && 'before:absolute before:-top-0.5 before:right-1 before:left-1 before:h-0.5 before:rounded-full before:bg-route')}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(VIEW_DRAG)) return
              event.preventDefault()
              setOver(index)
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(event) => drop(event, index)}
          >
            <Tip side="right" label={view.name} shortcut={index < 2 ? shortcut({ kind: 'view', index }) : undefined}>
              <a
                href={view.address}
                data-slot="bar-tile"
                aria-label={view.name}
                aria-current={current ? 'page' : undefined}
                data-current={current || undefined}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(VIEW_DRAG, view.id)
                  event.dataTransfer.effectAllowed = 'move'
                }}
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  store.openBarView(view.id)
                }}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu(view.id)
                }}
                className={cn(BAR_TILE, labels && 'h-auto w-14 flex-col gap-0.5 px-0.5 py-1.5', 'no-underline')}
              >
                <Icon name={view.icon} size={18} />
                {labels && (
                  <span aria-hidden="true" className="line-clamp-2 w-full text-center text-[10px] leading-[12px] break-words">
                    {view.name}
                  </span>
                )}
              </a>
            </Tip>
            <ViewMenu store={store} view={view} index={index} count={views.length} open={menu === view.id} onOpenChange={(open) => setMenu(open ? view.id : null)} />
          </div>
        )
      })}
      <Tip side="right" label={store.canAddBarView() ? 'Add a view to the bar' : 'The bar holds 12 views at most'}>
        <button
          type="button"
          data-slot="bar-tile"
          aria-label="Add a view to the bar"
          disabled={!store.canAddBarView()}
          onClick={() => store.setBarDialog({ mode: 'add' })}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes(VIEW_DRAG)) event.preventDefault()
          }}
          onDrop={(event) => drop(event, views.length)}
          className={cn(BAR_TILE, 'text-muted-foreground disabled:cursor-default disabled:opacity-50')}
        >
          <Icon name="plus" size={16} />
        </button>
      </Tip>
      <BarViewDialog store={store} />
    </>
  )
}

// ViewMenu is a view's menu, opened by a right click or the menu key on its tile; its anchor sits over the
// tile and takes no clicks.
function ViewMenu({ store, view, index, count, open, onOpenChange }: { store: WorkbenchStore; view: BarView; index: number; count: number; open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger nativeButton={false} render={<span aria-hidden="true" tabIndex={-1} className="pointer-events-none absolute inset-0" />} />
      <DropdownMenuContent side="right" align="start" className="w-56">
        <DropdownMenuItem onClick={() => store.setBarDialog({ mode: 'edit', id: view.id })}>Rename or change icon…</DropdownMenuItem>
        <DropdownMenuItem disabled={index === 0} onClick={() => store.moveBarView(view.id, index - 1)}>
          Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={index === count - 1} onClick={() => store.moveBarView(view.id, index + 1)}>
          Move down
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => store.removeBarView(view.id)}>
          Take off the bar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function BarViewDialog({ store }: { store: WorkbenchStore }) {
  const asked = store.barDialog
  return (
    <Dialog open={asked !== null} onOpenChange={(open) => !open && store.setBarDialog(null)}>
      <DialogContent className="w-[min(360px,100%)]">{asked && <ViewForm key={JSON.stringify(asked)} store={store} />}</DialogContent>
    </Dialog>
  )
}

// What a view can open, as the select lists it: a value, its name, the icon it suggests.
interface Choice {
  value: string
  label: string
  name: string
  icon: BarView['icon']
}

function ViewForm({ store }: { store: WorkbenchStore }) {
  const asked = store.barDialog!
  const editing = asked.mode === 'edit' ? store.barViews().find((v) => v.id === asked.id) : undefined
  const [projects] = useProjects()
  const here = format(store.address())
  const page = asked.mode === 'add' && asked.fromPage
  const workspaces = store.workspaces()
  const shownWorkspace = store.workspaceShown()
  const groups: { label: string; choices: Choice[] }[] = [
    ...(page
      ? [
          {
            label: 'This page',
            choices: shownWorkspace
              ? []
              : [
                  { value: `address:${here}`, label: `This page: ${here}`, name: store.viewName(), icon: 'pin' as const },
                  { value: 'as-is', label: 'This page, as it is now (kept as a workspace)', name: store.viewName(), icon: 'layout' as const },
                ],
          },
        ]
      : []),
    {
      label: 'Workspaces',
      choices: workspaces.map((w) => ({
        value: `address:#/workspaces/${w.id}`,
        label: w.extension ? `Extension: ${w.name}` : `Workspace: ${w.name}`,
        name: w.name,
        icon: w.extension ? ('blocks' as const) : ('layout' as const),
      })),
    },
    { label: 'Runs', choices: RUN_FILTERS.map((f) => ({ value: `address:${runFilterAddress(f.show)}`, label: f.name, name: f.name, icon: f.icon })) },
    {
      label: 'Projects',
      choices: (projects.value?.projects ?? []).map((p) => ({ value: `address:#/projects/${encodeURIComponent(p.id)}`, label: `Project: ${p.name}`, name: p.name, icon: 'folder' as const })),
    },
  ].filter((g) => g.choices.length)
  const all = groups.flatMap((g) => g.choices)
  const first = shownWorkspace && page ? all.find((c) => c.value === `address:#/workspaces/${shownWorkspace}`) : all[0]
  const [opens, setOpens] = useState(first?.value ?? '')
  const [name, setName] = useState(editing?.name ?? first?.name ?? '')
  const [named, setNamed] = useState(!!editing)
  const [icon, setIcon] = useState<BarView['icon']>(editing?.icon ?? first?.icon ?? 'star')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const choose = (value: string) => {
    setOpens(value)
    const choice = all.find((c) => c.value === value)
    if (!choice) return
    if (!named) setName(choice.name)
    setIcon(choice.icon)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const wrong = viewNameProblem(name)
    if (wrong) return setProblem(wrong)
    if (editing) {
      store.editBarView(editing.id, { name, icon })
      store.setBarDialog(null)
      return
    }
    if (!opens) return setProblem('Pick what the view opens.')
    setBusy(true)
    try {
      const address = opens === 'as-is' ? `#/workspaces/${await store.saveAsWorkspace(store.freeName(name), false)}` : opens.replace(/^address:/, '')
      store.addBarView({ name, icon, address })
      toast.add({ title: `${name.trim()} is on the bar`, description: address, data: { lamp: 'green' } })
      store.setBarDialog(null)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3 p-4">
      <DialogTitle>{editing ? `Change ${editing.name}` : 'Add a view to the bar'}</DialogTitle>
      <DialogDescription>{editing ? editing.address : 'A view opens the same address every time. Taking it off the bar deletes nothing.'}</DialogDescription>
      <div className="flex flex-col gap-1">
        <label className="label-small text-muted-foreground" htmlFor="bar-view-name">
          Name
        </label>
        <Input
          id="bar-view-name"
          autoFocus
          value={name}
          maxLength={MAX_VIEW_NAME}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? 'bar-view-problem' : undefined}
          onChange={(event) => {
            setName(event.target.value)
            setNamed(true)
            setProblem(null)
          }}
        />
      </div>
      {!editing && (
        <div className="flex flex-col gap-1">
          <label className="label-small text-muted-foreground" htmlFor="bar-view-opens">
            It opens
          </label>
          <NativeSelect id="bar-view-opens" className="w-full" value={opens} onChange={(event) => choose(event.target.value)}>
            {groups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.choices.map((c) => (
                  <NativeSelectOption key={c.value} value={c.value}>
                    {c.label}
                  </NativeSelectOption>
                ))}
              </optgroup>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <span className="label-small text-muted-foreground" id="bar-view-icon">
          Icon
        </span>
        <ToggleGroup aria-labelledby="bar-view-icon" size="sm" value={[icon]} onValueChange={(value) => value[0] && setIcon(value[0] as BarView['icon'])}>
          {VIEW_ICONS.map((name) => (
            <ToggleGroupItem key={name} value={name} aria-label={`Icon: ${name}`} className="size-8 p-0">
              <Icon name={name} size={16} />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {problem && <FieldError id="bar-view-problem">{problem}</FieldError>}
      <p className="m-0 text-body text-muted-foreground">Drag a view on the bar to move it; a right click renames it or takes it off.</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => store.setBarDialog(null)}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {editing ? 'Save' : 'Add to the bar'}
        </Button>
      </div>
    </form>
  )
}
