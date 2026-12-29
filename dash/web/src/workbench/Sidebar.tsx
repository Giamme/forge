// The sidebar (Z5): the items of the open area, by name, beside the area bar. Rows are links (the
// address shows on hover and can be copied); one click opens the item. Up and Down move between rows,
// Enter opens, typing goes to the filter field. Groups fold, and what is open stays in sight. The width (200 to
// 420 px), the folds and the scroll are kept per area. Ctrl B hides it; Home has none.
import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Icon, type IconName } from '@/components/icons'
import { SearchField } from '@/components/search-field'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useChats, chatTitle } from '@/lib/chats'
import { extensionIcon } from '@/lib/extension-icons'
import { extensionBySlug, manageAddress, useExtensions, useInstalledExtensions, usePickedRoot, type Extension } from '@/lib/extensions'
import { repoName, repoOf, type RunSummary } from '@/lib/forge'
import { PICKED_KEY as HARNESS_PICKED, useHarnessUpdates } from '@/lib/harnesses'
import { useKeysHome } from '@/lib/keys-home'
import { arrowsGo, oneStop, plain } from '@/lib/one-stop'
import { useRun, useRuns, useTopic } from '@/lib/live'
import { stoppedOnYou, useAside } from '@/lib/needs'
import { findTask } from '@/lib/parts'
import { PLAN_LOOKS, planHref, planTitle, usePlans, useUnlistedPlans, type Plan } from '@/lib/plans'
import { usePref } from '@/lib/prefs'
import { useProjectNow, useProjects, workFirst } from '@/lib/projects'
import { runTag, runTitle } from '@/lib/runview'
import { useSettled } from '@/lib/settled'
import { SECTIONS, settingAddress, settingId, settingsNamed, TAB_SETTINGS, useSectionRead, type SettingName } from '@/lib/settings'
import { countTasks, runLook, runState, taskLook, type RunState } from '@/lib/status'
import { nowText } from '@/lib/tasknow'
import { namesOf } from '@/lib/terminal-names'
import { sessionOf, terminalLamp, turnSeconds, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { span, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { TerminalEntries } from '@/panels/terminal-entries'
import { zoomNow } from '@/theme/theme'
import { format } from './address'
import { AreaEmpty } from './AreaEmpty'
import { useSelection, useWorkbench } from './context'
import { carry } from './drag-picture'
import { intoFront } from './go-into'
import { useNarrow } from './narrow'
import { shortcut } from './keys'
import { AREA_BY_ID, PAGE_BY_ID, pageAddress, projectHref, runHref, type AreaId } from './pages'
import type { Scope } from './panels'
import { PointMenu } from './PieceMenu'
import { isExtensionPanel, useApps, usePanels } from './registry'
import { useSideBlocks } from './side-blocks'
import { NewTerminalKey } from './tile-chrome'
import { NewWorkspaceKey } from './NewWorkspace'
import { endSessionDrag, goneNames, SESSION_DRAG_TYPE, startSessionDrag, tileId, type Tile } from './tiles'
import { pointOf, type Point } from './use-pieces'
import type { WorkbenchStore } from './store'

const MIN = 200
const MAX = 420
const WIDTH = 264

const fit = (width: number) => Math.round(Math.min(MAX, Math.max(MIN, width)))
const isWidths = (value: unknown): value is Record<string, number> => !!value && typeof value === 'object' && !Array.isArray(value)
const isFolds = (value: unknown): value is Record<string, boolean> => !!value && typeof value === 'object' && !Array.isArray(value)

// scrolls keeps each area's scroll while the page lives, and the address that was open when one scrolled.
const scrolls = new Map<string, { top: number; at: string }>()

// Filter is what one looks for in the list, for its groups: '' for nothing.
const Filter = createContext('')

// The rows and the heads of their groups are one stop of the Tab key.
const HEAD = '[data-slot="side-head"]'
const ROWS = `[data-slot="side-row"], ${HEAD}`
const asOneStop = oneStop(ROWS)

export function Sidebar() {
  const store = useWorkbench()
  const area = store.area()
  const [widths, setWidths] = usePref<Record<string, number>>('sidebar.widths', {}, isWidths)
  const [dragged, setDragged] = useState<number | null>(null) // its width while its edge is dragged
  const [filter, setFilter] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  // A new area starts with an empty filter.
  const [filterArea, setFilterArea] = useState(area)
  if (filterArea !== area) {
    setFilterArea(area)
    setFilter('')
    setDragged(null)
  }
  useLayoutEffect(() => {
    const el = list.current
    if (el && area) el.scrollTop = scrolls.get(area)?.top ?? 0
  }, [area])
  // In a narrow window the sidebar lays over the page (Z28): it closes after a choice, which moves the
  // app to another address, or on Esc, or on a click beside it.
  const narrow = useNarrow()
  const over = narrow.sidebarOver()
  const shown = !!area && store.regionShown('sidebar')
  const addressNow = format(store.address())
  const close = () => {
    if (store.regionShown('sidebar')) store.toggleRegion('sidebar')
  }
  const openedAt = useRef<string | null>(null)
  useEffect(() => {
    if (!(over && shown)) {
      openedAt.current = null
      return
    }
    if (openedAt.current === null) {
      // Opened over the page: the keyboard goes there, to the filter.
      openedAt.current = addressNow
      field.current?.focus()
    } else if (openedAt.current !== addressNow) {
      close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- close reads the store as it is now
  }, [over, shown, addressNow])
  if (!area || !shown) return null
  const width = dragged ?? fit(widths[area] ?? WIDTH)
  const keepWidth = (w: number) => {
    setDragged(null)
    setWidths({ ...widths, [area]: fit(w) })
  }
  const title = AREA_BY_ID[area].title
  const looked = filter.trim().toLowerCase()

  // The arrow keys go through the list as through a tree: Left goes from a row to the head of its group and folds it,
  // Right opens it.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (arrowsGo(event, ROWS)) return
    if (plain(event) && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const at = document.activeElement
      const head = at?.closest('[data-slot="side-group"]')?.querySelector<HTMLElement>(HEAD)
      if (!head) return
      event.preventDefault()
      if (at !== head) {
        if (event.key === 'ArrowLeft') head.focus()
      } else if ((head.getAttribute('aria-expanded') === 'true') === (event.key === 'ArrowLeft')) head.click()
      return
    }
    // Typing a letter goes to the filter.
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.currentTarget.contains(event.target as Node) && /\S/.test(event.key)) {
      field.current?.focus()
    }
  }

  const body = (
    <aside
      aria-label={`${title} sidebar`}
      data-slot="sidebar"
      data-over={over || undefined}
      style={{ width }}
      className={cn(
        'flex flex-none flex-col bg-desk box-border',
        // Over the page: from where it would sit (after the bar), above the workbench.
        over ? 'absolute top-0 bottom-0 left-0 z-30 shadow-float' : 'relative',
      )}
      onKeyDownCapture={(event) => {
        if (over && event.key === 'Escape' && !filter) {
          event.preventDefault()
          close()
        }
      }}
      onClickCapture={(event) => {
        // A row that opens no other address (a terminal in this view) is a choice too.
        if (over && (event.target as Element).closest('[data-slot=side-row]')) queueMicrotask(close)
      }}
    >
      <div data-window-drag className="flex h-11 flex-none items-center gap-1.5 pr-2 pl-[max(14px,var(--corner))]">
        <h2 className="m-0 min-w-0 flex-1 truncate label-plate text-[14px] text-ink-strong">{title}</h2>
        {area === 'terminals' && <NewTerminalKey />}
        {area === 'workspaces' && <NewWorkspaceKey store={store} />}
        <Tip label="Hide the sidebar" shortcut={shortcut({ kind: 'region', region: 'sidebar' })}>
          <Button variant="ghost" size="icon-sm" aria-label="Hide the sidebar" onClick={() => store.toggleRegion('sidebar')}>
            <Icon name="dock-l" size={15} />
          </Button>
        </Tip>
      </div>
      <div className="flex-none px-2">
        <SearchField
          ref={field}
          label={`Filter ${title.toLowerCase()}`}
          value={filter}
          onValue={setFilter}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown') return
            event.preventDefault()
            list.current?.querySelector<HTMLElement>('[data-slot="side-row"]')?.focus()
          }}
          className="max-w-none"
        />
      </div>
      <div
        ref={list}
        className="min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-3"
        onScroll={(event) => scrolls.set(area, { top: event.currentTarget.scrollTop, at: addressNow })}
        onKeyDown={onKeyDown}
      >
        <nav ref={asOneStop} aria-label={`${title}: items`}>
          <Filter value={looked}>
            <AreaList area={area} store={store} filter={looked} />
          </Filter>
        </nav>
      </div>
      <Resizer width={width} onDrag={(w) => setDragged(fit(w))} onWidth={keepWidth} />
    </aside>
  )
  if (!over) return body
  return (
    // A place of no width after the bar, which the sidebar and its scrim hang from.
    <div className="relative w-0 flex-none">
      {/* A click beside the sidebar closes it, and only that: the page under it does not act. */}
      <div aria-hidden data-slot="sidebar-scrim" data-scrim className="absolute top-0 bottom-0 left-0 z-30 w-[200vw] bg-scrim" onPointerDown={close} />
      {body}
    </div>
  )
}

// Resizer is the sidebar's right edge: drag it, or use the arrow keys on it. The width is kept once, when
// the drag ends.
function Resizer({ width, onDrag, onWidth }: { width: number; onDrag: (w: number) => void; onWidth: (w: number) => void }) {
  const drag = useRef<{ x: number; from: number; zoom: number; now?: number } | null>(null)
  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { x: event.clientX, from: width, zoom: zoomNow() }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    d.now = d.from + (event.clientX - d.x) / d.zoom
    onDrag(d.now)
  }
  const up = () => {
    if (drag.current?.now !== undefined) onWidth(drag.current.now)
    drag.current = null
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={down}
      onMouseDown={(event) => event.preventDefault()} // the keys stay where they are
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => onWidth(WIDTH)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          onWidth(width + (event.key === 'ArrowRight' ? 16 : -16))
        }
      }}
      className="absolute top-0 -right-1 bottom-0 z-10 w-2 cursor-col-resize outline-none hover:bg-rule-2/40 focus-visible:bg-route/40"
    />
  )
}

// ---- rows and groups

interface RowProps {
  href: string
  label: string
  about?: string // a second line, in quieter ink
  current?: boolean
  lamp?: LampState // in the place of the icon, if the row has one
  lampLabel?: string
  icon?: IconName
  meta?: string
  metaLabel?: string // what meta says in full, when it is a number: "3 open findings"
  alert?: boolean
  indent?: boolean
  onOpen?: () => void
  onDragStart?: (event: DragEvent<HTMLAnchorElement>) => void
  onDragEnd?: () => void
  onContextMenu?: (event: MouseEvent<HTMLAnchorElement>) => void
}

// SideRow is one item: a link that goes to its address.
export function SideRow({ href, label, about, current, lamp, lampLabel, icon, meta, metaLabel, alert, indent, onOpen, onDragStart, onDragEnd, onContextMenu }: RowProps) {
  const store = useWorkbench()
  const row = useRef<HTMLAnchorElement>(null)
  useKeysHome(row)
  // What was just opened comes in sight, also when it was opened from the palette or by a link. If one has scrolled the
  // list since, it stays where it is.
  const opened = useEffectEvent(() => {
    if (scrolls.get(store.area() ?? '')?.at !== format(store.address())) row.current?.scrollIntoView?.({ block: 'nearest' })
  })
  useEffect(() => {
    if (current) opened()
  }, [current])
  const lampSays = lampLabel?.toLowerCase() === meta?.toLowerCase() ? undefined : lampLabel // once is enough
  return (
    <a
      ref={row}
      href={href}
      data-slot="side-row"
      draggable={onDragStart ? true : undefined}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onContextMenu={onContextMenu}
      aria-current={current ? 'page' : undefined}
      data-current={current || undefined}
      title={[label, about, metaLabel].filter(Boolean).join('\n')}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        if (onOpen) onOpen()
        else store.go(href)
        if (event.detail) intoFront(store) // as a tile of the bar
      }}
      className={cn(
        'flex min-h-[30px] scroll-my-8 items-center gap-2 rounded-small px-2 text-[13px] text-ink-2 no-underline hover:bg-key-hover hover:text-ink-strong focus-visible:-outline-offset-1',
        'data-current:tile-raised',
        !lamp && !icon && 'pl-6', // the words stand under those of the group's head, as they do behind a lamp
        indent && 'pl-[30px]',
        about && 'py-1',
      )}
    >
      {/* The spaces are for a screen reader: a row's name is its lamp, its label and its number in words. */}
      {lamp ? (
        <span className={cn('grid flex-none place-items-center', icon && 'size-[15px]')}>
          <Lamp state={lamp} label={lampSays} decorative={!lampSays} />
        </span>
      ) : icon ? (
        <Icon name={icon} size={15} className="flex-none" />
      ) : null}{' '}
      {about ? (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{label}</span> <span className="truncate text-[12px] leading-4 text-muted-foreground">{about}</span>
        </span>
      ) : (
        <span className="min-w-0 flex-1 truncate">{label}</span>
      )}{' '}
      {meta && (
        <span className={cn('flex-none text-[12px] tabular-nums', alert ? 'text-alert-ink' : 'text-muted-foreground')}>
          <span aria-hidden={metaLabel ? true : undefined}>{meta}</span>
          {metaLabel && <span className="sr-only">{metaLabel}</span>}
        </span>
      )}
    </a>
  )
}

// SideGroup is a foldable group of rows; its fold is kept per area. Folded, it still shows the row of what is open. What
// the filter finds shows in a folded group too: its head then folds it for these words only.
export function SideGroup({ id, title, children, count }: { id: string; title: string; children: ReactNode; count?: number }) {
  const filter = useContext(Filter)
  const [folds, setFolds] = usePref<Record<string, boolean>>('sidebar.folds', {}, isFolds)
  const [foldedFor, setFoldedFor] = useState('')
  const folded = filter ? foldedFor === filter : folds[id] === true
  const fold = () => (filter ? setFoldedFor(folded ? '' : filter) : setFolds({ ...folds, [id]: !folded }))
  const all = Children.toArray(children)
  const rows = folded ? all.filter((row) => isValidElement<{ current?: boolean }>(row) && row.props.current) : all
  return (
    <div role="group" aria-label={title} data-slot="side-group">
      <button
        type="button"
        data-slot="side-head"
        aria-expanded={!folded}
        onClick={fold}
        className="flex w-full cursor-pointer items-center gap-1 border-0 bg-transparent px-2 pt-3 pb-1 text-left label-small text-muted-foreground hover:text-ink"
      >
        <Icon name={folded ? 'chev-r' : 'chev-d'} size={12} />
        <span className="flex-1">{title}</span>
        {count !== undefined && <span className="tabular-nums">{count}</span>}
      </button>
      {rows.length > 0 && <div className="flex flex-col gap-px">{rows}</div>}
    </div>
  )
}

function Say({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p className="m-0 px-2 py-3 text-[12px] leading-5 text-muted-foreground" aria-busy={busy || undefined}>
      {children}
    </p>
  )
}

const matches = (filter: string, ...words: (string | null | undefined)[]) => !filter || words.some((w) => w?.toLowerCase().includes(filter))

// ---- one list per area

function AreaList({ area, store, filter }: { area: AreaId; store: WorkbenchStore; filter: string }) {
  switch (area) {
    case 'runs':
      return <RunsList store={store} filter={filter} />
    case 'new':
      return <NewList store={store} filter={filter} />
    case 'projects':
      return <ProjectsList store={store} filter={filter} />
    case 'terminals':
      return <TerminalsList store={store} filter={filter} />
    case 'library':
      return <LibraryList store={store} filter={filter} />
    case 'extensions':
      return <ExtensionsList store={store} filter={filter} />
    case 'workspaces':
      return <WorkspacesList store={store} filter={filter} />
    case 'settings':
      return <SettingsList store={store} filter={filter} />
    default:
      return null
  }
}

const RUN_GROUPS: { id: string; title: string; states: RunState[] }[] = [
  { id: 'runs.planned', title: 'Plans', states: ['planned'] },
  { id: 'runs.working', title: 'At work', states: ['running'] },
  { id: 'runs.waiting', title: 'Waiting for you', states: ['needs-you'] },
  { id: 'runs.recent', title: 'Recent', states: ['finished', 'failed', 'stopped'] },
]

function RunsList({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const runs = useRuns()
  const all = runs.value?.runs
  const now = useNow(3_600_000) / 1000
  const [aside] = useAside()
  // A run that stopped before its work was done, or that did not get into your branch, waits for you for as long as Home
  // says so.
  const placeOf = (run: RunSummary): RunState => (stoppedOnYou(run, now, aside) ? 'needs-you' : runState(run))
  // Being made: a run once it is planned and approved, so it is listed here from the start.
  const making = useUnlistedPlans().filter((plan) => plan.state === 'planning' && planMatches(plan, filter))
  const r = store.resolved
  const current = r?.page.id === 'runs/run' ? r.params.run : undefined
  const tab = r?.page.id === 'runs/run' ? (r.tab?.id ?? 'tasks') : 'tasks'
  const page = PAGE_BY_ID['runs/run']
  const shown = useMemo(() => (all ?? []).filter((run) => matches(filter, runTitle(run), repoName(repoOf(run)), run.key)), [all, filter])
  return (
    <>
      <SideRow href="#/runs/all" label="All runs" icon="list" current={r?.page.id === 'runs/all'} meta={all ? String(all.length) : undefined} />
      {!all ? (
        <Say busy={runs.loading}>{runs.loading ? 'Reading the runs.' : 'No runs to list.'}</Say>
      ) : !all.length && !making.length ? (
        <AreaEmpty area="runs" compact />
      ) : (
        RUN_GROUPS.map((group) => {
          const plans = group.id === 'runs.planned' ? making : []
          // The newest 30 of what has ended, and the one that is open, however old it is.
          const rows = shown
            .filter((run) => group.states.includes(placeOf(run)))
            .sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
            .filter((run, index) => group.id !== 'runs.recent' || filter || index < 30 || run.key === current)
          if (!rows.length && !plans.length) return null
          return (
            <SideGroup key={group.id} id={group.id} title={group.title} count={rows.length + plans.length}>
              {plans.map((plan) => (
                <PlanRow key={plan.key} plan={plan} store={store} />
              ))}
              {rows.map((run) =>
                // A run being planned is New run's: its plan, where it is approved.
                group.id === 'runs.planned' ? (
                  <RunRow key={run.key} run={run} href={planHref(run.key)} current={false} onOpen={() => store.openPlan(run.key)} />
                ) : (
                  <RunRow key={run.key} run={run} href={format(pageAddress(page, { run: run.key }, tab))} current={run.key === current} />
                ),
              )}
            </SideGroup>
          )
        })
      )}
    </>
  )
}

function RunRow({ run, href, current, onOpen }: { run: RunSummary; href: string; current: boolean; onOpen?: () => void }) {
  const look = runLook(run)
  // A plan that waits stands under Plans, and its lamp says so: its size tells it from another plan of the same goal.
  const tasks = run.approval === 'waiting' ? countTasks(run).total : 0
  const tag = tasks ? { text: `${tasks} ${tasks === 1 ? 'task' : 'tasks'}`, alert: false } : runTag(run)
  return <SideRow href={href} label={runTitle(run)} lamp={look.lamp} lampLabel={look.word} current={current} meta={tag?.text} alert={tag?.alert} onOpen={onOpen} />
}

const planMatches = (plan: Plan, filter: string) => matches(filter, planTitle(plan), plan.repo ? repoName(plan.repo) : null, plan.key)

// PlanRow is a plan forge's run list does not hold: being made, or ended with none.
function PlanRow({ plan, store, current = false }: { plan: Plan; store: WorkbenchStore; current?: boolean }) {
  const { lamp, word } = PLAN_LOOKS[plan.state]
  return <SideRow href={planHref(plan.key)} label={planTitle(plan)} lamp={lamp} meta={word} current={current} onOpen={() => store.openPlan(plan.key)} />
}

function NewList({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const runs = useRuns()
  const unlisted = useUnlistedPlans().filter((plan) => planMatches(plan, filter))
  const plans = usePlans()
  const chats = useChats()
  const settled = useSettled(!runs.loading && !plans.loading && !chats.loading)
  const r = store.resolved
  const a = store.address()
  const planned = (runs.value?.runs ?? []).filter((run) => runState(run) === 'planned' && matches(filter, runTitle(run)))
  const talks = (chats.value ?? []).filter((c) => matches(filter, chatTitle(c)))
  return (
    <>
      <SideRow href="#/new/describe" label="A new goal" icon="plus" current={r?.page.id === 'new' && r.tab?.id === 'describe' && !a.query.plan} />
      <SideRow href="#/new/chat" label="Talk it over first" icon="chat" current={r?.page.id === 'new' && r.tab?.id === 'chat' && !a.query.chat} />
      {settled && planned.length + unlisted.length > 0 && (
        <SideGroup id="new.plans" title="Plans" count={planned.length + unlisted.length}>
          {unlisted.map((plan) => (
            <PlanRow key={plan.key} plan={plan} store={store} current={a.query.plan === plan.key} />
          ))}
          {planned.map((run) => (
            <RunRow key={run.key} run={run} href={planHref(run.key)} current={a.query.plan === run.key} onOpen={() => store.openPlan(run.key)} />
          ))}
        </SideGroup>
      )}
      {settled && talks.length > 0 && (
        <SideGroup id="new.chats" title="Chats" count={talks.length}>
          {talks.map((c) => (
            <SideRow
              key={c.key}
              href={`#/new/chat?chat=${encodeURIComponent(c.key)}`}
              label={chatTitle(c)}
              icon="chat"
              {...(c.state !== 'idle' && { lamp: 'amber', lampLabel: 'The model is answering' })}
              current={a.query.chat === c.key}
              onOpen={() => store.openChat(c.key)}
            />
          ))}
        </SideGroup>
      )}
    </>
  )
}

function ProjectsList({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const [list] = useProjects()
  const nowOf = useProjectNow()
  const projects = list.value?.projects
  const r = store.resolved
  const current = r?.page.id === 'projects/project' ? r.params.project : undefined
  const tab = r?.page.id === 'projects/project' ? (r.tab?.id ?? null) : null
  const page = PAGE_BY_ID['projects/project']
  if (!projects) return <Say busy={list.loading}>{list.loading ? 'Reading the projects.' : 'No projects to list.'}</Say>
  if (!projects.length) return <AreaEmpty area="projects" compact />
  const sorted = [...projects].sort(workFirst).filter((p) => matches(filter, p.name, p.root))
  return (
    <>
      <SideRow href="#/projects/all" label="All projects" icon="list" current={r?.page.id === 'projects/all'} meta={String(projects.length)} />
      <SideGroup id="projects.all" title="Projects" count={sorted.length}>
        {sorted.map((p) => (
          <SideRow
            key={p.id}
            href={format(pageAddress(page, { project: p.id }, tab ?? 'runs'))}
            label={p.name}
            lamp={nowOf(p).lamp}
            lampLabel={nowOf(p).word}
            current={p.id === current}
            meta={p.open_findings ? String(p.open_findings) : undefined}
            metaLabel={p.open_findings ? `${p.open_findings} open ${p.open_findings === 1 ? 'finding' : 'findings'}` : undefined}
          />
        ))}
      </SideGroup>
    </>
  )
}

// endedToday says whether a terminal ended today (by this computer's clock).
function endedToday(t: TerminalInfo, now = new Date()): boolean {
  const at = new Date(t.ended ?? t.started)
  return at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() && at.getDate() === now.getDate()
}

// TaskRow is the tile of a task of the run the view follows, with its lamp and what it does now.
function TaskRow({ run, task, ...row }: { run: string; task: string } & RowProps) {
  const { value } = useRun(run)
  const found = value && findTask(value, task)
  const look = found && taskLook(found)
  const now = useNow(60_000)
  return <SideRow {...row} about={found?.now ? nowText(found, now / 1000).text : undefined} lamp={look?.lamp ?? 'off'} lampLabel={look?.word} />
}

// TerminalsList (Z21): the tiles of this view, in their order: terminals, and the tasks of a run it
// follows; the other sessions the app has; those that ended today. A click shows the tile, or goes to the
// view that holds it, or tiles the terminal here; a session dragged onto the view tiles it where it lands. A row
// says how long its terminal has been at work, or waiting for the person.
function TerminalsList({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const list = useTopic<TerminalList>('terminals')
  const now = useNow(30_000)
  const [menu, setMenu] = useState<{ session: TerminalInfo; tile?: Tile; point: Point } | null>(null)
  const href = format(store.address())
  const here = store.tilesHere()
  const focused = store.activePanel()?.id
  const fits = (t: TerminalInfo) => {
    const { name, about, folder } = namesOf(t)
    return matches(filter, name, about, folder, t.said, t.runs, t.title, t.dir)
  }
  // A tile whose terminal is gone (ended elsewhere, or the app restarted) is still in the view.
  const inView = here
    .map((tile) => ({ tile, session: tile.terminal ? sessionOf(list, tile.terminal) : undefined }))
    .filter(({ session, tile }) => (session ? fits(session) : matches(filter, tile.title)))
  const sessions = (list?.sessions ?? []).filter((t) => !here.some((tile) => tile.terminal === t.id) && fits(t))
  const other = sessions.filter((t) => t.running)
  const ended = sessions.filter((t) => !t.running && endedToday(t))
  const drag = (t: TerminalInfo) => (event: DragEvent<HTMLAnchorElement>) => {
    if (store.locked()) return event.preventDefault()
    startSessionDrag(t)
    event.dataTransfer.setData(SESSION_DRAG_TYPE, t.id)
    event.dataTransfer.effectAllowed = 'move' // WebKit on Linux never ends a drag that may do more than one thing
    carry(event, namesOf(t).name)
  }
  // A view's name can be as long as a goal: it stands after what the session does, where it can be cut.
  const row = (t: TerminalInfo, tile?: Tile) => {
    const lamp = terminalLamp(t)
    const { name, about } = namesOf(t)
    const view = tile ? null : store.viewHolding(t.id)
    const turn = turnSeconds(t, now)
    return (
      <SideRow
        key={t.id}
        href={href}
        label={name}
        about={view ? `${about} · in ${view.name}` : about}
        lamp={lamp.state}
        lampLabel={lamp.word}
        meta={!t.running ? `exit ${t.exit_code ?? '?'}` : turn === null ? undefined : span(turn)}
        current={!!tile && tile.panel === focused}
        onOpen={() => (tile ? store.focusTile(tile.panel) : store.showSession(t))}
        onDragStart={drag(t)}
        onDragEnd={endSessionDrag}
        onContextMenu={(event) => {
          event.preventDefault()
          setMenu({ session: t, tile, point: pointOf(event) })
        }}
      />
    )
  }
  if (!list) return <Say busy>Reading the terminals.</Say>
  return (
    <>
      <SideGroup id="terminals.view" title="In this view" count={inView.length}>
        {inView.length ? (
          inView.map(({ tile, session }) => {
            if (session) return row(session, tile)
            const own = { href, label: tile.title, current: tile.panel === focused, onOpen: () => store.focusTile(tile.panel) }
            if (tile.task) return <TaskRow key={tile.panel} {...own} {...tile.task} />
            const { name, about } = goneNames(tile.title, tile.launch)
            return <SideRow key={tile.panel} {...own} label={name} about={about} lamp="off" lampLabel="gone" meta="Gone" />
          })
        ) : (
          <Say>{filter ? 'No tile is named so.' : 'No tile yet.'}</Say>
        )}
      </SideGroup>
      {other.length > 0 && (
        <SideGroup id="terminals.other" title="Other sessions" count={other.length}>
          {other.map((t) => row(t))}
          {!filter && <Say>A click shows a session. Drag one onto the view to tile it there.</Say>}
        </SideGroup>
      )}
      {ended.length > 0 && (
        <SideGroup id="terminals.ended" title="Ended today" count={ended.length}>
          {ended.map((t) => row(t))}
        </SideGroup>
      )}
      {menu && (
        <PointMenu point={menu.point} onClose={() => setMenu(null)}>
          {menu.tile && (
            <DropdownMenuItem disabled={store.locked()} onClick={() => store.api?.getPanel(menu.tile!.panel)?.api.close()}>
              Take it off this view
            </DropdownMenuItem>
          )}
          <TerminalEntries session={menu.session} onEnded={() => store.tileEnded(tileId(menu.session.id))} />
        </PointMenu>
      )}
    </>
  )
}

const LIBRARY: { page: string; title: string; icon: IconName }[] = [
  { page: 'library/models', title: 'Models', icon: 'chipset' },
  { page: 'library/skills', title: 'Skills', icon: 'book' },
  { page: 'library/agents', title: 'Agents', icon: 'person' },
  { page: 'library/harnesses', title: 'Harnesses', icon: 'blocks' },
]

function LibraryList({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const r = store.resolved
  const updates = useHarnessUpdates().filter((u) => matches(filter, u.id, 'updates'))
  const [, pickHarness] = usePref<string | null>(HARNESS_PICKED, null, isPickedHarness)
  const harnesses = PAGE_BY_ID['library/harnesses']
  return (
    <>
      {LIBRARY.map((group) => {
        const page = PAGE_BY_ID[group.page]
        const tabs = page.tabs.filter((t) => matches(filter, t.title, group.title))
        if (!tabs.length) return null
        // A count where updates are ready.
        const count = group.page === 'library/harnesses' && updates.length ? updates.length : undefined
        return (
          <SideGroup key={group.page} id={group.page} title={group.title} count={count}>
            {tabs.map((t) => (
              <SideRow key={t.id} href={format(pageAddress(page, {}, t.id))} label={t.title} current={r?.page.id === page.id && (store.frontTab()?.id ?? page.tabs[0].id) === t.id} />
            ))}
          </SideGroup>
        )
      })}
      {updates.length > 0 && (
        <SideGroup id="library.updates" title="Updates" count={updates.length}>
          {updates.map((u) => (
            <SideRow
              key={u.id}
              href={format(pageAddress(harnesses, {}, 'installed'))}
              label={`${u.id}${u.version ? ` ${u.version}` : ''}`}
              lamp="hollow-green"
              lampLabel="Update ready"
              meta="Harness"
              onOpen={() => {
                pickHarness(u.id)
                store.go(format(pageAddress(harnesses, {}, 'installed')))
              }}
            />
          ))}
        </SideGroup>
      )}
    </>
  )
}

const isPickedHarness = (value: unknown): value is string | null => value === null || typeof value === 'string'

type ExtMode = 'views' | 'manage'

// ExtensionsList (Z17) is the Extensions sidebar: Views, a block per extension that is on with links
// to its panels (and what the app's own code adds for it), or Manage, the extensions by state with
// Get more. It shows Manage under Manage and Views elsewhere, until the user picks the other.
function ExtensionsList({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const pageId = store.resolved?.page.id
  const [chosen, setChosen] = useState<{ page?: string; mode: ExtMode } | null>(null)
  const mode: ExtMode = chosen && chosen.page === pageId ? chosen.mode : pageId === 'extensions' || pageId === 'extensions/extension' ? 'manage' : 'views'
  return (
    <>
      <div className="px-0.5 pt-1 pb-1.5">
        <ToggleGroup
          aria-label="The sidebar shows"
          size="sm"
          value={[mode]}
          onValueChange={(value) => (value[0] === 'views' || value[0] === 'manage') && setChosen({ page: pageId, mode: value[0] })}
        >
          <ToggleGroupItem value="views">Views</ToggleGroupItem>
          <ToggleGroupItem value="manage">Manage</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {mode === 'views' ? <ExtensionViews store={store} filter={filter} /> : <ExtensionManage store={store} filter={filter} />}
    </>
  )
}

function ExtensionViews({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const list = useExtensions()
  const panels = usePanels()
  const blocks = useSideBlocks()
  const r = store.resolved
  const apps = useApps()
  const [picked] = useSelection()
  const run = useRuns().value?.runs.find((r) => r.key === picked.run && runState(r) !== 'planned')?.key
  const root = usePickedRoot()
  const project = useProjects()[0].value?.projects.find((p) => p.root === root)?.id
  const byExtension = new Map<string, { name: string; panels: { id: string; href: string; title: string; icon: IconName; scope?: Scope }[] }>()
  for (const e of list?.extensions ?? []) if (e.state === 'on' && e.id && !byExtension.has(e.id)) byExtension.set(e.id, { name: e.name, panels: [] })
  for (const def of panels) {
    if (!isExtensionPanel(def)) continue
    const entry = byExtension.get(def.extension) ?? { name: def.extensionName ?? def.extension, panels: [] }
    // One about a run or a project is a tab of its page: that of the picked one.
    const tab = `${def.extension}.${def.panel}`
    const href = def.scope === 'run' ? run && runHref(run, null, tab) : def.scope === 'project' ? project && projectHref(project, tab) : `#/extensions/${def.extension}/${def.panel}`
    if (!href) continue
    // An app's first panel is the app: its name and its icon.
    const app = apps.find((a) => a.open === def.id)
    entry.panels.push({ id: def.id, href, title: app?.title ?? def.title, icon: app?.icon ?? def.icon, scope: def.scope })
    byExtension.set(def.extension, entry)
  }
  const shown = [...byExtension.entries()].filter(([id, e]) => (e.panels.length || blocks.some((b) => b.extension === id)) && matches(filter, e.name, ...e.panels.map((p) => p.title)))
  if (!shown.length && !list) return <Say busy>Reading the extensions.</Say>
  if (!shown.length) return filter ? <Say>No view is named so.</Say> : <AreaEmpty area="extensions" compact />
  return (
    <>
      {shown.map(([id, e]) => (
        <SideGroup key={id} id={`extensions.views.${id}`} title={e.name}>
          {blocks
            .filter((b) => b.extension === id)
            .map(({ id: block, Block }) => (
              <div key={block} data-slot="side-block" className="px-1 pb-1">
                <Block />
              </div>
            ))}
          {e.panels.map((p) => (
            <SideRow
              key={p.id}
              href={p.href}
              label={p.title}
              icon={p.icon}
              meta={p.scope && `This ${p.scope}`}
              current={r?.page.id === 'extensions/panel' && r.tab?.panel === p.id}
              onOpen={p.scope ? undefined : () => store.openPanel(p.id)}
            />
          ))}
        </SideGroup>
      ))}
    </>
  )
}

const EXT_STATE: Record<Extension['state'], string> = { on: 'On', off: 'Off', consent: 'Asks', changed: 'Asks again', problems: 'Problems', replaced: 'Stands back' }

function ExtensionManage({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const list = useInstalledExtensions()
  usePanels() // the workspaces they bring come with their panels
  const r = store.resolved
  const slug = r?.page.id === 'extensions/extension' ? r.params.extension : undefined
  const get = r?.page.id === 'extensions' ? store.address().query.get : undefined
  const all = list?.extensions ?? []
  const extensions = all.filter((e) => matches(filter, e.name, e.id))
  const building = extensions.filter((e) => e.draft || e.source === 'dev')
  const installed = extensions.filter((e) => !building.includes(e))
  const workspaces = store.workspaces().filter((w) => !w.user)
  const row = (e: Extension) => (
    <SideRow
      key={e.key}
      href={manageAddress(e, all)}
      label={e.name}
      icon={extensionIcon(e)}
      meta={e.draft ? 'Draft' : EXT_STATE[e.state]}
      alert={e.state === 'problems' || e.state === 'consent' || e.state === 'changed'}
      current={slug !== undefined && extensionBySlug(all, slug)?.key === e.key}
    />
  )
  return (
    <>
      <SideGroup id="extensions.installed" title="Installed" count={installed.length}>
        {installed.map((e) => [
          row(e),
          ...workspaces
            .filter((w) => w.extension === e.name)
            .map((w) => <SideRow key={w.id} href={`#/workspaces/${w.id}`} label={w.name} icon="layout" meta="Workspace" indent />),
        ])}
        {!installed.length && <Say busy={!list}>{!list ? 'Reading the extensions.' : filter ? 'No extension is named so.' : 'None yet.'}</Say>}
      </SideGroup>
      {building.length > 0 && (
        <SideGroup id="extensions.building" title="Being built" count={building.length}>
          {building.map(row)}
        </SideGroup>
      )}
      <SideGroup id="extensions.more" title="Get more">
        <SideRow href="#/extensions/manage?get=index" label="From the index" icon="search" current={get === 'index'} />
        <SideRow href="#/extensions/manage?get=from" label="From a repository" icon="branch" current={get === 'from'} />
        <SideRow href="#/extensions/manage?get=new" label="New extension" icon="plus" current={get === 'new'} />
      </SideGroup>
    </>
  )
}

function WorkspacesList({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const r = store.resolved
  const current = r?.page.id === 'workspaces' ? r.params.workspace : undefined
  const all = store.workspaces().filter((w) => matches(filter, w.name, w.extension))
  const mine = all.filter((w) => w.user)
  const theirs = all.filter((w) => !w.user)
  const pinned = new Set(store.barViews().map((view) => view.address.replace(/\?.*$/, '')))
  return (
    <>
      <SideRow href="#/workspaces" label="All workspaces" icon="list" current={r?.page.id === 'workspaces' && !current} meta={String(store.workspaces().length)} />
      <SideGroup id="workspaces.mine" title="Yours" count={mine.length}>
        {mine.map((w) => (
          <SideRow key={w.id} href={`#/workspaces/${w.id}`} label={w.name} icon="layout" meta={pinned.has(`#/workspaces/${w.id}`) ? 'on the bar' : undefined} current={w.id === current} />
        ))}
        {!mine.length && <Say>{filter ? 'None of yours is named so.' : 'None yet.'}</Say>}
      </SideGroup>
      {theirs.length > 0 && (
        <SideGroup id="workspaces.extensions" title="From extensions" count={theirs.length}>
          {theirs.map((w) => (
            <SideRow key={w.id} href={`#/workspaces/${w.id}`} label={w.name} icon="blocks" meta={w.extension} current={w.id === current} />
          ))}
        </SideGroup>
      )}
    </>
  )
}

function SettingsList({ store, filter }: { store: WorkbenchStore; filter: string }) {
  const r = store.resolved
  const read = useSectionRead()
  // The section the address names, else the tab in front ('app' for the app's own settings, which begin with Appearance).
  // One can scroll from one section of the app to the next, so there it is the one that is read.
  const named = r?.page.id === 'settings' ? (r.params.section ?? store.frontTab()?.id ?? 'app') : undefined
  const section = named === 'app' || SECTIONS.some((s) => s.id === named) ? (read ?? (named === 'app' ? 'appearance' : named)) : named
  const page = PAGE_BY_ID.settings
  const setting = store.address().query.setting
  // A filter finds the settings themselves, each with where it is, beside the sections whose name has its words.
  const app = SECTIONS.map((s) => ({ ...s, shown: matches(filter, s.title), found: settingsNamed(filter, s.settings) })).filter((s) => s.shown || s.found.length)
  const other = page.tabs
    .slice(1)
    .map((t) => ({ ...t, shown: matches(filter, t.title), found: settingsNamed(filter, TAB_SETTINGS[t.id] ?? []) }))
    .filter((t) => t.shown || t.found.length)
  if (!app.length && !other.length) return <Say>No setting is named so.</Say>
  // The setting one was led to is marked while the filter lists it, else its section.
  const led = [...app, ...other].some((s) => s.id === named && s.found.some(({ name }) => settingId(name) === setting))
  const rows = ({ id, title, shown, found }: { id: string; title: string; shown: boolean; found: SettingName[] }) => [
    shown && <SideRow key={id} href={`#/settings/${id}`} label={title} current={!led && section === id} />,
    ...found.map(({ name }) => <SideRow key={`${id} ${name}`} href={settingAddress(id, name)} label={name} about={title} current={named === id && setting === settingId(name)} />),
  ]
  return (
    <>
      {app.length > 0 && (
        <SideGroup id="settings.app" title="The app">
          {app.flatMap(rows)}
        </SideGroup>
      )}
      {other.length > 0 && (
        <SideGroup id="settings.more" title="forge and storage">
          {other.flatMap(rows)}
        </SideGroup>
      )}
    </>
  )
}
