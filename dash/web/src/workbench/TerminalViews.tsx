// The Terminals page's row under the page header (Z21): its views as tabs, "Scratch", "Deploys", each
// an address of its own (#/terminals/<view>); New view; the view's menu (Rename, Duplicate, Delete);
// and the six tilings, each a change with Undo.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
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
import { Glide } from '@/components/ui/glide'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { working } from '@/lib/forge'
import { useRun, useRuns } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { runTitle } from '@/lib/runview'
import { atWork } from '@/lib/transcript'
import { cn } from '@/lib/utils'
import { format } from './address'
import { PAGE_BY_ID, pageAddress } from './pages'
import type { WorkbenchStore } from './store'
import { MAX_VIEW_NAME, PRESETS, viewNameProblem, viewsOf, VIEWS_KEY, type TerminalViewDef } from './terminal-views'

const anything = (value: unknown): value is unknown => value !== undefined

type Asking = { kind: 'new' } | { kind: 'rename'; view: TerminalViewDef } | { kind: 'delete'; view: TerminalViewDef } | null

export function TerminalViewTabs({ store }: { store: WorkbenchStore }) {
  // The views as the setting has them now (another window may change them).
  const [kept] = usePref<unknown>(VIEWS_KEY, null, anything)
  const views = viewsOf(kept)
  const current = store.terminalView()
  const [asking, setAsking] = useState<Asking>(null)
  const locked = store.locked()
  const tiles = store.tilesHere().length
  return (
    <div data-slot="page-tabs-row" className="flex flex-wrap items-center gap-x-2 px-2 pb-1.5">
      <div className="flex min-w-0 flex-[1_1_200px] items-center gap-0.5">
        <div role="tablist" aria-label="Views" data-slot="page-tabs" className="relative flex min-w-0 items-center gap-0.5 overflow-x-auto p-0.5">
          <Glide on="[role=tab][aria-selected=true]" className="tab-shown" />
          {views.map((view) => {
            const on = view.id === current?.id
            const href = format(pageAddress(PAGE_BY_ID.terminals, { view: view.id }))
            return (
              <a
                key={view.id}
                href={href}
                role="tab"
                aria-selected={on}
                aria-current={on ? 'page' : undefined}
                data-tab={view.id}
                tabIndex={on ? 0 : -1}
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  store.go(href)
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
                  event.preventDefault()
                  const tabs = [...(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])]
                  const at = tabs.indexOf(event.currentTarget)
                  tabs[(at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]?.focus()
                }}
                className={cn(
                  'relative inline-flex h-key-small flex-none cursor-pointer items-center gap-1.5 rounded-small px-2.5 label-plate text-[13px] whitespace-nowrap text-ink-2 no-underline outline-none transition-colors box-border hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route',
                  on && 'font-(--fd-tab-active-weight) text-ink-strong',
                )}
              >
                {view.follows && <Icon name="pulse" size={12} />}
                {view.name}
              </a>
            )
          })}
        </div>
        <Tip label="New view: an empty one">
          <Button variant="ghost" size="icon-sm" aria-label="New view" onClick={() => setAsking({ kind: 'new' })}>
            <Icon name="plus" size={14} />
          </Button>
        </Tip>
        {current && (
          <DropdownMenu>
            <Tip label={`More for ${current.name}`}>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More for the view ${current.name}`} />}>
                <Icon name="more" size={14} />
              </DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => setAsking({ kind: 'rename', view: current })}>Rename…</DropdownMenuItem>
              <DropdownMenuItem onClick={() => store.duplicateTerminalView(current.id)}>Duplicate</DropdownMenuItem>
              <DropdownMenuItem disabled={views.length === 1} onClick={() => setAsking({ kind: 'delete', view: current })}>
                Delete…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {current?.follows && <FollowSync store={store} view={current} />}
      <span className="flex flex-none items-center gap-1.5">
        <span className="label-small text-muted-foreground" id="tile-layout-label">
          Tiles
        </span>
        <span role="group" aria-labelledby="tile-layout-label" className="inline-flex gap-0.5">
          {PRESETS.map((preset) => (
            <Tip key={preset.id} label={locked ? 'This page is locked' : tiles ? `${preset.label}: the tiles in their order` : 'No tile to lay out'}>
              <Button variant="ghost" size="icon-sm" aria-label={preset.label} disabled={locked || !tiles} onClick={() => store.tileAs(preset.id)}>
                <Icon name={preset.icon} size={15} />
              </Button>
            </Tip>
          ))}
        </span>
        <FollowMenu store={store} />
      </span>
      <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <AlertDialogContent>
          {asking?.kind === 'delete' ? (
            <DeleteView store={store} view={asking.view} onDone={() => setAsking(null)} />
          ) : asking ? (
            <NameView store={store} views={views} view={asking.kind === 'rename' ? asking.view : null} onDone={() => setAsking(null)} />
          ) : null}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// NameView names a new view, or a view anew.
function NameView({ store, views, view, onDone }: { store: WorkbenchStore; views: TerminalViewDef[]; view: TerminalViewDef | null; onDone(): void }) {
  const [name, setName] = useState(view?.name ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const wrong = viewNameProblem(name, views, view?.id)
    if (wrong) return setProblem(wrong)
    if (view) store.renameTerminalView(view.id, name)
    else store.addTerminalView(name)
    onDone()
  }
  return (
    <form onSubmit={submit} className="contents">
      <AlertDialogBody>
        <AlertDialogTitle>{view ? `Rename ${view.name}` : 'New view'}</AlertDialogTitle>
        <AlertDialogDescription>
          {view ? 'The view keeps its tiles and its address.' : 'A view of its own: its tiles, arranged as you leave them. It starts empty.'}
        </AlertDialogDescription>
        <label className="label-small text-muted-foreground" htmlFor="view-name">
          Name
        </label>
        <Input
          id="view-name"
          autoFocus
          value={name}
          maxLength={MAX_VIEW_NAME}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? 'view-name-problem' : undefined}
          onChange={(event) => {
            setName(event.target.value)
            setProblem(null)
          }}
        />
        {problem && <FieldError id="view-name-problem">{problem}</FieldError>}
      </AlertDialogBody>
      <AlertDialogFooter>
        <span className="flex-1" />
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <Button type="submit">{view ? 'Rename' : 'Make the view'}</Button>
      </AlertDialogFooter>
    </form>
  )
}

function DeleteView({ store, view, onDone }: { store: WorkbenchStore; view: TerminalViewDef; onDone(): void }) {
  return (
    <>
      <AlertDialogBody>
        <AlertDialogTitle>Delete the view {view.name}?</AlertDialogTitle>
        <AlertDialogDescription>Its tiles go with it. Its terminals keep running: the sidebar lists them.</AlertDialogDescription>
      </AlertDialogBody>
      <AlertDialogFooter>
        <span className="flex-1" />
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <Button
          variant="destructive"
          onClick={() => {
            store.deleteTerminalView(view.id)
            toast.add({ title: `Deleted the view ${view.name}` })
            onDone()
          }}
        >
          Delete the view
        </Button>
      </AlertDialogFooter>
    </>
  )
}

// FollowMenu is "Follow a run": the runs at work first, then the latest; a pick shows the view that
// follows that run, made when there is none.
function FollowMenu({ store }: { store: WorkbenchStore }) {
  const runs = useRuns()
  const list = useMemo(() => {
    const all = runs.value?.runs ?? []
    const busy = all.filter((r) => working(r))
    const rest = all.filter((r) => !working(r)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
    return [...busy, ...rest].slice(0, 12)
  }, [runs.value])
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
        Follow a run
        <Icon name="chev-d" size={12} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel>A view whose tiles are the run's tasks at work</DropdownMenuLabel>
          {list.length === 0 && <DropdownMenuItem disabled>{runs.loading ? 'Reading the runs.' : 'forge lists no run.'}</DropdownMenuItem>}
          {list.map((run) => (
            <DropdownMenuItem key={run.key} onClick={() => store.followRun(run.key, runTitle(run))}>
              <span className="min-w-0 flex-1 truncate">{runTitle(run)}</span>
              {working(run) && <DropdownMenuShortcut>at work</DropdownMenuShortcut>}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// FollowSync keeps the view up with the run it follows, and has the switch that hides ended tasks.
function FollowSync({ store, view }: { store: WorkbenchStore; view: TerminalViewDef }) {
  const run = view.follows!
  const live = useRun(run)
  const tasks = useMemo(() => (live.value?.tasks ?? []).map((t) => ({ id: t.id, atWork: atWork(t) })), [live.value])
  const shape = tasks.map((t) => `${t.id}:${t.atWork ? 1 : 0}`).join(' ')
  useEffect(() => {
    if (live.value) store.syncFollow(view.id, run, tasks)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the tasks' states, not the list's identity
  }, [store, view.id, run, shape, view.hideEnded, !!live.value])
  return (
    <span className="flex flex-none items-center gap-1.5">
      <span className="mono-meta text-muted-foreground">{live.value ? `${tasks.filter((t) => t.atWork).length} at work` : live.error ? 'run not found' : 'reading the run'}</span>
      <Tip label={view.hideEnded ? 'Show the tasks no longer at work' : 'Hide the tasks no longer at work'}>
        <Button variant="ghost" size="sm" aria-pressed={!!view.hideEnded} onClick={() => store.setHideEnded(view.id, !view.hideEnded)}>
          Hide ended
        </Button>
      </Tip>
    </span>
  )
}
