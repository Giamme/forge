// The Terminals page's row under the page header (Z21): its views as tabs, "Scratch", "Deploys", each
// an address of its own (#/terminals/<view>), which scroll when there are more than fit; New view; the view's menu
// (Rename, Duplicate, its place in the row, Delete), which a right click on its tab opens too, as a double click
// renames it; and the six tilings, each a change with Undo.
import { useEffect, useMemo, useState } from 'react'
import { Icon } from '@/components/icons'
import { NameForm } from '@/components/name-form'
import { useTabRow } from '@/components/tab-row'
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
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Glide } from '@/components/ui/glide'
import { toast } from '@/components/ui/toast'
import { useRun } from '@/lib/live'
import { everyTask } from '@/lib/parts'
import { usePref } from '@/lib/prefs'
import { runTitle } from '@/lib/runview'
import { atWorkIn } from '@/lib/transcript'
import { cn } from '@/lib/utils'
import { format } from './address'
import { PAGE_BY_ID, pageAddress } from './pages'
import { PointMenu } from './PieceMenu'
import { RunItems } from './RunItems'
import type { WorkbenchStore } from './store'
import { MAX_VIEW_NAME, PRESETS, viewNameProblem, viewsOf, VIEWS_KEY, type TerminalViewDef } from './terminal-views'
import { pointOf, type Point } from './use-pieces'

const anything = (value: unknown): value is unknown => value !== undefined

type Asking = { kind: 'new' } | { kind: 'rename'; view: TerminalViewDef } | { kind: 'delete'; view: TerminalViewDef } | null

export function TerminalViewTabs({ store }: { store: WorkbenchStore }) {
  // The views as the setting has them now (another window may change them).
  const [kept] = usePref<unknown>(VIEWS_KEY, null, anything)
  const views = viewsOf(kept)
  const current = store.terminalView()
  const [asking, setAsking] = useState<Asking>(null)
  const [menu, setMenu] = useState<{ view: TerminalViewDef; point: Point } | null>(null)
  const { ref: row, className: scrolls } = useTabRow<HTMLDivElement>([current?.id, ...views.map((view) => view.name)].join('\n'))
  const locked = store.locked()
  const tiles = store.tilesHere().length
  const entries = (view: TerminalViewDef) => (
    <>
      <DropdownMenuItem onClick={() => setAsking({ kind: 'rename', view })}>Rename…</DropdownMenuItem>
      <DropdownMenuItem onClick={() => store.duplicateTerminalView(view.id)}>Duplicate</DropdownMenuItem>
      <DropdownMenuItem disabled={view.id === views[0]?.id} onClick={() => store.moveTerminalView(view.id, -1)}>
        Move left
      </DropdownMenuItem>
      <DropdownMenuItem disabled={view.id === views.at(-1)?.id} onClick={() => store.moveTerminalView(view.id, 1)}>
        Move right
      </DropdownMenuItem>
      <DropdownMenuItem disabled={views.length === 1} onClick={() => setAsking({ kind: 'delete', view })}>
        Delete…
      </DropdownMenuItem>
    </>
  )
  return (
    <div data-slot="page-tabs-row" className="flex flex-wrap items-center gap-x-2 px-2 pb-1.5">
      <div className="flex min-w-0 flex-[1_1_200px] items-center gap-0.5">
        <div ref={row} role="tablist" aria-label="Views" data-slot="page-tabs" className={cn(scrolls, 'flex min-w-0 items-center gap-0.5 p-0.5')}>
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
                data-chosen={on || undefined}
                tabIndex={on ? 0 : -1}
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  store.go(href)
                }}
                onDoubleClick={() => setAsking({ kind: 'rename', view })}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu({ view, point: pointOf(event) })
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
            <DropdownMenuContent align="start">{entries(current)}</DropdownMenuContent>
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
      {menu && (
        <PointMenu point={menu.point} onClose={() => setMenu(null)}>
          {entries(menu.view)}
        </PointMenu>
      )}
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

// NameViewDialog is the dialog alone, for the palette: a new view (view null), or a view's new name.
export function NameViewDialog({ store, asking, onDone }: { store: WorkbenchStore; asking: { view: TerminalViewDef | null } | null; onDone(): void }) {
  return (
    <AlertDialog open={asking !== null} onOpenChange={(open) => !open && onDone()}>
      <AlertDialogContent>{asking && <NameView store={store} views={store.terminalViews()} view={asking.view} onDone={onDone} />}</AlertDialogContent>
    </AlertDialog>
  )
}

// NameView names a new view, or a view anew.
function NameView({ store, views, view, onDone }: { store: WorkbenchStore; views: TerminalViewDef[]; view: TerminalViewDef | null; onDone(): void }) {
  return (
    <NameForm
      title={view ? `Rename ${view.name}` : 'New view'}
      about={view ? 'The view keeps its tiles and its address.' : 'A view of its own: its tiles, arranged as you leave them. It starts empty.'}
      action={view ? 'Rename' : 'Make the view'}
      name={view?.name}
      longest={MAX_VIEW_NAME}
      problem={(name) => viewNameProblem(name, views, view?.id)}
      onName={(name) => {
        if (view) store.renameTerminalView(view.id, name)
        else store.addTerminalView(name)
      }}
      onDone={onDone}
    />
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
        <AlertDialogCancel>Cancel</AlertDialogCancel>
      </AlertDialogFooter>
    </>
  )
}

// FollowMenu is "Follow a run": a pick shows the view that follows that run, made when there is none.
function FollowMenu({ store }: { store: WorkbenchStore }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
        Follow a run
        <Icon name="chev-d" size={12} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[440px]">
        <DropdownMenuGroup>
          <DropdownMenuLabel>A view whose tiles are the run's tasks at work</DropdownMenuLabel>
          <RunItems onPick={(run) => store.followRun(run.key, runTitle(run))} />
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// FollowSync keeps the view up with the run it follows, and has the switch that hides ended tasks.
function FollowSync({ store, view }: { store: WorkbenchStore; view: TerminalViewDef }) {
  const run = view.follows!
  const live = useRun(run)
  const tasks = useMemo(() => {
    const all = live.value?.tasks ?? []
    const busy = atWorkIn(all)
    return everyTask(all).map((task) => ({ id: task.id, atWork: busy.includes(task) }))
  }, [live.value])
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
