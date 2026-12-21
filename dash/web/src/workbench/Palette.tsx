// The command palette (#309, board 19): Ctrl K (Cmd K) or the header's search field. It finds runs and
// their tasks, projects, panels, layouts and commands; Enter opens a result (a run or a task in its
// layout, as Open does), Ctrl Enter opens it beside (a panel next to the active one, a run or task
// picked without leaving the layout). Every command of the keyboard map is here, with its keys.
import { useId, useMemo, useRef, useState } from 'react'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { Icon } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { useAsk } from '@/lib/ask'
import type { CommandRequest } from '@/lib/commands'
import { canRetry, useControls } from '@/lib/controls'
import type { RunSummary } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { usePrefsStore } from '@/lib/prefs'
import { useProjects } from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { RUN_STATES, runState, runWaitingWord, taskLook } from '@/lib/status'
import { cn } from '@/lib/utils'
import { usePalettes } from '@/theme/palettes'
import { useTheme } from '@/theme/theme'
import { useSelection, useWorkbench } from './context'
import { askQuit } from '@/lib/quit'
import { available, KEYMAP, shortcut, words, type Command } from './keys'
import { registry, usePanels } from './registry'
import { usePickedRoot } from '@/lib/extensions'
import { runExtensionCommand } from './extension-commands'
import { search, type PaletteItem, type PaletteSection } from './palette-search'
import { AREAS, BAR_AREAS, pageOfPanel } from './pages'
import type { WorkbenchStore } from './store'

const MOST_RUNS = 300 // runs searched, newest first
const TASK_RUNS = 60 // the runs whose tasks are searched

export function Palette() {
  const store = useWorkbench()
  return (
    <Dialog open={store.paletteOpen} onOpenChange={(open) => store.setPalette(open)}>
      <DialogContent top aria-label="Search or run a command" className="w-[min(640px,100%)]">
        {store.paletteOpen && <PaletteBody store={store} />}
      </DialogContent>
    </Dialog>
  )
}

function PaletteBody({ store }: { store: WorkbenchStore }) {
  const [query, setQuery] = useState('')
  const highlighted = useRef<PaletteItem | undefined>(undefined)
  const hint = useId()
  const items = usePaletteItems(store)
  const { sections, total } = useMemo(() => search(items, query), [items, query])
  const choose = (item: PaletteItem | undefined, beside: boolean) => {
    if (!item) return
    store.setPalette(false)
    item.act(beside)
  }
  return (
    <Autocomplete.Root
      open
      inline
      items={sections}
      filter={null}
      value={query}
      onValueChange={(value, details) => details.reason !== 'item-press' && setQuery(value)}
      itemToStringValue={(item: PaletteItem) => item.title}
      onItemHighlighted={(item: PaletteItem | undefined) => (highlighted.current = item)}
      autoHighlight="always"
      keepHighlight
    >
      <DialogTitle className="sr-only">Search or run a command</DialogTitle>
      <div className="flex items-center gap-2.5 border-b border-rule-2 px-3.5 py-3">
        <Icon name="search" size={18} className="text-muted-foreground" />
        <Autocomplete.Input
          aria-label="Search or run a command"
          aria-describedby={hint}
          placeholder="A run, a task, a panel, a command…"
          className="min-w-0 flex-1 border-0 bg-transparent text-[18px] text-ink-strong outline-none placeholder:text-muted-foreground"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventBaseUIHandler()
              event.preventDefault()
              choose(highlighted.current, true)
            }
          }}
        />
        <Kbd>Esc</Kbd>
      </div>
      <div className="min-h-0 flex-[0_1_auto] overflow-y-auto overscroll-contain">
        <Autocomplete.Empty>
          <p className="m-0 px-3.5 py-4 text-[13px] text-muted-foreground">Nothing matches “{query.trim()}”.</p>
        </Autocomplete.Empty>
        <Autocomplete.List className="pb-1.5">
          {(section: PaletteSection) => (
            <Autocomplete.Group key={section.value} items={section.items}>
              <Autocomplete.GroupLabel className="px-3.5 pt-2.5 pb-1 label-small text-muted-foreground">{section.value}</Autocomplete.GroupLabel>
              <Autocomplete.Collection>
                {(item: PaletteItem) => (
                  <Autocomplete.Item
                    key={item.id}
                    value={item}
                    onClick={(event) => choose(item, event.ctrlKey || event.metaKey)}
                    className="flex min-h-[38px] cursor-pointer items-center gap-2.5 px-3.5 outline-none select-none data-highlighted:bg-key data-highlighted:shadow-[inset_0_0_0_1px_var(--fd-rule-2)]"
                  >
                    <span className="flex w-4 flex-none justify-center text-muted-foreground">
                      {item.lamp ? <Lamp state={item.lamp} decorative /> : item.icon ? <Icon name={item.icon} size={16} /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="text-[14px] font-semibold text-ink-strong">{item.title}</span>{' '}
                      {item.meta && <span className="ml-2 mono-meta text-muted-foreground">{item.meta}</span>}
                    </span>
                    {item.note && <span className={cn('flex-none text-[11px]', item.note.alert ? 'text-alert-ink' : 'text-muted-foreground')}>{item.note.text}</span>}
                    {item.keys && <Kbd className="flex-none">{item.keys}</Kbd>}
                  </Autocomplete.Item>
                )}
              </Autocomplete.Collection>
            </Autocomplete.Group>
          )}
        </Autocomplete.List>
      </div>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-rule-2 bg-panel-head px-3.5 py-2 mono-meta text-muted-foreground">
        <span id={hint} className="contents">
          <span className="inline-flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>move
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Kbd>Enter</Kbd>open
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Kbd>Ctrl Enter</Kbd>open beside
          </span>
        </span>
        <span className="flex-1" />
        <span aria-live="polite">{total === 1 ? '1 result' : `${total} results`}</span>
      </div>
    </Autocomplete.Root>
  )
}

// ---- the results

function runMeta(run: RunSummary): string {
  const merged = (run.counts.MERGED ?? 0) + (run.counts.PASS ?? 0)
  const state = RUN_STATES[runState(run)].word.toLowerCase()
  return [run.repo ?? 'no repository', merged ? `${merged} merged` : state].join(' · ')
}

const TASK_NOTES: Record<string, string> = {
  NEEDS_INPUT: 'Needs input',
  NEEDS_DECISION: 'Needs decision',
  EXTERNAL: 'Waiting on a person',
  IMPLEMENTED: 'Needs group review',
}

function usePaletteItems(store: WorkbenchStore): PaletteItem[] {
  const panels = usePanels()
  const [picked, selection] = useSelection()
  const list = useRuns().value?.runs
  const projects = useProjects()[0].value?.projects
  const prefs = usePrefsStore()
  const ask = useAsk()
  const root = usePickedRoot()
  const [, setTheme] = useTheme()
  const palettes = usePalettes()
  const { controls, again } = useControls(picked.run)
  const live = controls.value

  const runs = useMemo(
    () => [...(list ?? [])].sort((a, b) => (b.updated ?? b.created ?? 0) - (a.updated ?? a.created ?? 0)).slice(0, MOST_RUNS),
    [list],
  )

  const items: PaletteItem[] = []
  const change = (request: CommandRequest, title: string, text: string, action: string, destructive = false) =>
    ask({ title, text, action, request, destructive, onDone: () => again() })

  // Tasks: the picked run's first, then the newest runs'.
  const taskRuns = [...runs.filter((r) => r.key === picked.run), ...runs.filter((r) => r.key !== picked.run)].slice(0, TASK_RUNS)
  for (const run of taskRuns) {
    for (const task of run.task_statuses) {
      const note = TASK_NOTES[task.status]
      items.push({
        id: `task:${run.key}:${task.id}`,
        group: 'Tasks',
        title: task.id,
        meta: task.title,
        lamp: taskLook(task).lamp,
        note: note ? { text: note, alert: true } : undefined,
        words: `${runTitle(run)} ${run.repo ?? ''} ${taskLook(task).word}`,
        act: (beside) => {
          if (!beside) store.openRun(run.key)
          selection.pickTask(task.id, run.key)
        },
      })
    }
  }

  // Commands: what forge can do to the picked run and task now, then the workbench's and the app's.
  const pickedRun = runs.find((r) => r.key === picked.run)
  if (pickedRun && live?.live) {
    const name = runTitle(pickedRun)
    if (picked.task && canRetry(live, picked.task)) {
      const task = picked.task
      items.push({
        id: 'command:retry',
        group: 'Commands',
        title: `Retry ${task} now`,
        meta: 'forge control retry',
        icon: 'refresh',
        act: () =>
          change(
            { kind: 'control.retry', run: pickedRun.key, task },
            `Retry ${task} now?`,
            'It is queued into the live run: the scheduler starts it, or says why not, at its next pass. The escalation policy chooses its model.',
            'Retry',
          ),
      })
    }
    if (!live.run.stopping) {
      items.push(
        live.run.drained
          ? {
              id: 'command:resume',
              group: 'Commands',
              title: `Resume ${name}`,
              meta: 'forge control resume',
              icon: 'refresh',
              act: () => change({ kind: 'control.resume', run: pickedRun.key }, 'Resume the run?', 'The scheduler starts tasks again at its next pass.', 'Resume'),
            }
          : {
              id: 'command:drain',
              group: 'Commands',
              title: `Drain ${name}`,
              meta: 'forge control drain',
              icon: 'minus',
              act: () =>
                change({ kind: 'control.drain', run: pickedRun.key }, 'Drain the run?', 'Running tasks finish, and nothing new starts until you resume it.', 'Drain'),
            },
        {
          id: 'command:stop',
          group: 'Commands',
          title: `Stop ${name} once its running tasks finish`,
          meta: 'forge control stop',
          icon: 'close',
          act: () =>
            change(
              { kind: 'control.stop', run: pickedRun.key },
              'Stop the run once its running tasks finish?',
              'Nothing new starts, and the run ends without its verification, unless every task has merged by then.',
              'Stop',
            ),
        },
        {
          id: 'command:stop-now',
          group: 'Commands',
          title: `Stop ${name} now`,
          meta: 'forge control stop --now',
          icon: 'close',
          act: () =>
            change(
              { kind: 'control.stop', run: pickedRun.key, now: true },
              'Stop the run now?',
              'Running tasks are interrupted, as Ctrl-C does, and the run ends without its verification.',
              'Stop now',
              true,
            ),
        },
      )
    }
  }
  for (const [, command] of KEYMAP) {
    if (command.kind === 'area' || command.kind === 'view' || command.kind === 'palette' || !available(command)) continue
    const id = `key:${JSON.stringify(command)}`
    if (items.some((item) => item.id === id)) continue
    items.push({
      id,
      group: 'Commands',
      title: words(command),
      keys: shortcut(command),
      icon: commandIcon(command),
      act: () => store.run(command),
    })
  }
  if (store.canUndoClose()) {
    items.push({
      id: 'command:undo-close',
      group: 'Commands',
      title: 'Reopen the panel just closed',
      words: 'undo close',
      icon: 'refresh',
      act: () => store.undoClose(),
    })
  }
  items.push(
    {
      id: 'command:bar-labels',
      group: 'Commands',
      title: store.barLabels() ? 'Hide the names on the bar' : 'Show the names on the bar',
      words: 'labels icons',
      icon: 'list',
      act: () => store.setBarLabels(!store.barLabels()),
    },
    {
      id: 'command:reset-page',
      group: 'Commands',
      title: `Reset ${store.pageName()}`,
      icon: 'refresh',
      act: () => store.resetPage(),
    },
    {
      id: 'command:lock',
      group: 'Commands',
      title: store.locked() ? 'Unlock this page' : 'Lock this page',
      icon: 'lock',
      act: () => store.setLocked(!store.locked()),
    },
    {
      id: 'command:per-project',
      group: 'Commands',
      title: store.perProject() ? 'Stop keeping one arrangement per project' : 'Keep one arrangement per project',
      icon: 'layout',
      act: () => store.setPerProject(!store.perProject()),
    },
    { id: 'command:quit', group: 'Commands', title: 'Quit the app', icon: 'close', words: 'exit stop close shut down', act: () => askQuit() },
    { id: 'theme:dark', group: 'Commands', title: 'Go dark', icon: 'moon', words: 'appearance theme dark mode', act: () => setTheme('dark') },
    { id: 'theme:light', group: 'Commands', title: 'Go light', icon: 'sun', words: 'appearance theme light mode', act: () => setTheme('light') },
    { id: 'theme:system', group: 'Commands', title: 'Light or dark as the system is', icon: 'monitor', words: 'appearance theme mode', act: () => setTheme('system') },
    ...palettes.all
      .filter((theme) => theme.id !== palettes.id)
      .map((theme) => ({
        id: `palette:${theme.id}`,
        group: 'Commands' as const,
        title: `Use the ${theme.name} theme`,
        icon: 'sliders' as const,
        words: `appearance colours palette ${theme.about ?? ''}`,
        act: () => palettes.setId(theme.id),
      })),
  )

  // Runs, newest first.
  for (const run of runs) {
    const waiting = runWaitingWord(run)
    items.push({
      id: `run:${run.key}`,
      group: 'Runs',
      title: runTitle(run),
      meta: runMeta(run),
      lamp: RUN_STATES[runState(run)].lamp,
      note: waiting ? { text: waiting, alert: true } : undefined,
      words: `${run.run_id ?? ''} ${run.key} ${run.repo_branch ?? ''}`,
      act: (beside) => (beside ? selection.pickRun(run.key) : store.openRun(run.key)),
    })
  }

  for (const project of projects ?? []) {
    items.push({
      id: `project:${project.id}`,
      group: 'Projects',
      title: project.name,
      meta: project.root,
      lamp: project.live > 0 ? 'amber' : 'off',
      act: () => {
        void prefs.set('projects.picked', project.id)
        store.openProject(project.id)
      },
    })
  }

  // The extensions' commands: open one of their panels, or act one of their actions (X8).
  for (const command of registry.commands()) {
    items.push({
      id: command.id,
      group: 'Commands',
      title: command.title,
      meta: command.extension,
      icon: 'puzzle',
      keys: command.keys,
      words: 'extension',
      act: (beside) => runExtensionCommand(store, command, { ask, project: root }, beside),
    })
  }

  // Places: the areas (with their keys), the workspaces, then every panel. One result per name: an area
  // that has a panel of its name (Projects, Extensions...) is the one result for both; Enter goes to the
  // area, Ctrl Enter opens the panel beside. A panel opens where it belongs: its page, or this one.
  const byName = new Map(panels.map((def) => [def.title.toLowerCase(), def]))
  const merged = new Set<string>()
  const area = store.area()
  for (const def of AREAS) {
    const panel = byName.get(def.title.toLowerCase())
    if (panel) merged.add(panel.id)
    const index = BAR_AREAS.indexOf(def)
    items.push({
      id: `area:${def.id}`,
      group: 'Places',
      title: `Go to ${def.title}`,
      meta: panel ? `${def.root} · Ctrl Enter: the panel beside` : def.root,
      icon: def.icon,
      lamp: def.id === area ? 'route' : undefined,
      keys: index >= 0 ? shortcut({ kind: 'area', index }) : def.id === 'new' ? shortcut({ kind: 'new-run' }) : undefined,
      words: panel ? 'area panel' : 'area',
      act: (beside) => (beside && panel ? store.openPanelBeside(panel.id) : store.goArea(def.id)),
    })
  }
  for (const w of store.workspaces()) {
    items.push({
      id: `workspace:${w.id}`,
      group: 'Places',
      title: `Open the ${w.name} workspace`,
      meta: `#/workspaces/${w.id}`,
      icon: w.extension ? 'blocks' : 'layout',
      words: `workspace ${w.extension ?? ''}`,
      act: () => store.go(`#/workspaces/${w.id}`),
    })
  }
  for (const def of panels) {
    if (merged.has(def.id)) continue
    const open = store.hasPanel(def.id)
    const home = pageOfPanel(def.id)
    items.push({
      id: `panel:${def.id}`,
      group: 'Places',
      title: open ? `Go to the ${def.title} panel` : `Open the ${def.title} panel`,
      meta: open || !home ? 'on this page' : `on ${home.page.title}`,
      icon: def.icon,
      act: (beside) => (beside ? store.openPanelBeside(def.id) : store.openPanel(def.id)),
    })
  }
  return items
}

function commandIcon(command: Command): PaletteItem['icon'] {
  switch (command.kind) {
    case 'region':
      return command.region === 'sidebar' ? 'dock-l' : command.region === 'detail' ? 'dock-r' : 'dock-b'
    case 'back':
      return 'chev-l'
    case 'forward':
      return 'chev-r'
    case 'maximize':
      return 'max'
    case 'float':
      return 'float'
    case 'popout':
      return 'popout'
    case 'close':
      return 'close'
    case 'new-run':
      return 'plus'
    case 'keys':
      return 'list'
    case 'move':
      return 'grip'
    default:
      return 'arrow'
  }
}
