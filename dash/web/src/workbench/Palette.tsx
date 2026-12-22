// The command palette (#309, board 19; by destination since Z27): Ctrl K (Cmd K) or the header's search
// field. Go to holds the places (the areas, the sidebars' items, the user's own views, the addresses
// visited last), Do the commands, and the items follow (runs, tasks, projects, skills, models). Every
// place shows its address, and one name always goes to one address. Enter goes there or runs the
// command; Ctrl Enter opens it beside (an area's panel next to the active one, a run or a task picked
// without leaving the page). Every command of the keyboard map is here, with its keys.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { Icon, type IconName } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { useAsk } from '@/lib/ask'
import type { CommandRequest } from '@/lib/commands'
import { canRetry, useControls } from '@/lib/controls'
import { manageAddress, useExtensions } from '@/lib/extensions'
import { useRuns } from '@/lib/live'
import { useModelFacts, useModelStats } from '@/lib/models'
import { usePanelFaces } from '@/lib/panel-face'
import { useProjects } from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { useCatalogue } from '@/lib/skills'
import { cn } from '@/lib/utils'
import { usePalettes } from '@/theme/palettes'
import { useTheme } from '@/theme/theme'
import { useSelection, useWorkbench } from './context'
import { askQuit } from '@/lib/quit'
import { available, KEYMAP, shortcut, words, type Command } from './keys'
import { isExtensionPanel, registry, useApps, usePanels } from './registry'
import { usePickedRoot } from '@/lib/extensions'
import { format } from './address'
import { runExtensionCommand } from './extension-commands'
import { destinations } from './palette-destinations'
import { search, type PaletteItem, type PaletteSection } from './palette-search'
import { appAddress, AREAS, pageOfPanel, regionOf, type AreaId } from './pages'
import { recentAddresses, track } from './recent'
import { tour } from './tour'
import type { WorkbenchStore } from './store'

const MOST_RUNS = 300 // runs searched, newest first
const TASK_RUNS = 60 // the runs whose tasks are searched

export function Palette() {
  const store = useWorkbench()
  // The addresses visited last, for Go to: kept from the start, open or not.
  useEffect(() => track(recentAddresses, store), [store])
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
          placeholder="Go to a place, a run, a task, or do something…"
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
                    {item.address && (
                      <span data-slot="palette-address" className="max-w-[40%] flex-none truncate mono-meta text-muted-foreground">
                        {item.address}
                      </span>
                    )}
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

function usePaletteItems(store: WorkbenchStore): PaletteItem[] {
  const panels = usePanels()
  const apps = useApps()
  const faces = usePanelFaces()
  const [picked, selection] = useSelection()
  const list = useRuns().value?.runs
  const projects = useProjects()[0].value?.projects
  const extensions = useExtensions()
  const [catalogue] = useCatalogue(0)
  const { stats } = useModelStats()
  const [facts] = useModelFacts()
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
  const models = useMemo(() => {
    if (!stats || !facts.value) return []
    try {
      return stats.options(facts.value, list).aliases
    } catch {
      return []
    }
  }, [stats, facts.value, list])

  const change = (request: CommandRequest, title: string, text: string, action: string, destructive = false) =>
    ask({ title, text, action, request, destructive, onDone: () => again() })

  // Go to and the items: one result per destination, each with its address.
  const byName = new Map(panels.map((def) => [def.title.toLowerCase(), def]))
  const areaPanels = new Map<AreaId, string>()
  for (const def of AREAS) {
    const panel = byName.get(def.title.toLowerCase())
    if (panel && !isExtensionPanel(panel)) areaPanels.set(def.id, panel.id)
  }
  const extensionPanels = new Map<string, { id: string; panel: string; title: string; icon: IconName }[]>()
  for (const def of panels) {
    // An extension's main panel has a page of its own; its others open here, in their region (Do).
    if (!isExtensionPanel(def) || regionOf(def.role) !== 'main') continue
    extensionPanels.set(def.extension, [...(extensionPanels.get(def.extension) ?? []), { id: def.id, panel: def.panel, title: def.title, icon: def.icon }])
  }
  const items: PaletteItem[] = destinations(
    {
      runs,
      taskRuns: [...runs.filter((r) => r.key === picked.run), ...runs.filter((r) => r.key !== picked.run)].slice(0, TASK_RUNS),
      projects: projects ?? [],
      workspaces: store.workspaces(),
      terminalViews: store.terminalViews(),
      extensions: (extensions?.extensions ?? [])
        .filter((e) => e.state === 'on' && e.id)
        .map((e) => {
          const app = apps.find((a) => a.extension === e.id)
          return {
            id: e.id,
            name: e.name,
            manage: manageAddress(e),
            panels: extensionPanels.get(e.id) ?? [],
            app: app && { title: app.title, icon: app.icon, address: appAddress(app), open: app.open },
          }
        }),
      ownViews: store.barViews(),
      recent: recentAddresses.all(),
      current: format(store.address()),
      skills: (catalogue.value?.skills ?? []).map((skill) => ({ id: skill.id ?? skill.name, name: skill.name, about: skill.description })),
      models,
      areaPanels,
    },
    {
      go: (address) => store.go(address),
      pickRun: (run) => selection.pickRun(run),
      pickTask: (task, run) => selection.pickTask(task, run),
      openPanelBeside: (id) => store.openPanelBeside(id),
    },
  )

  // On this page: what an extension's open panel offers now (commands.set); a background page's is in Do.
  for (const [panel, face] of faces) {
    const here = store.hasPanel(panel)
    for (const command of face.commands) {
      items.push({
        id: `frame:${panel}:${command.id}`,
        group: here ? 'On this page' : 'Do',
        title: command.title,
        meta: face.extension,
        icon: registry.get(panel)?.icon ?? 'puzzle',
        words: 'extension',
        act: () => {
          if (here) store.openPanel(panel)
          face.run(command.id)
        },
      })
    }
  }

  // Do: what forge can do to the picked run and task now, then the workbench's and the app's.
  const pickedRun = runs.find((r) => r.key === picked.run)
  if (pickedRun && live?.live) {
    const name = runTitle(pickedRun)
    if (picked.task && canRetry(live, picked.task)) {
      const task = picked.task
      items.push({
        id: 'command:retry',
        group: 'Do',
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
              group: 'Do',
              title: `Resume ${name}`,
              meta: 'forge control resume',
              icon: 'refresh',
              act: () => change({ kind: 'control.resume', run: pickedRun.key }, 'Resume the run?', 'The scheduler starts tasks again at its next pass.', 'Resume'),
            }
          : {
              id: 'command:drain',
              group: 'Do',
              title: `Drain ${name}`,
              meta: 'forge control drain',
              icon: 'minus',
              act: () =>
                change({ kind: 'control.drain', run: pickedRun.key }, 'Drain the run?', 'Running tasks finish, and nothing new starts until you resume it.', 'Drain'),
            },
        {
          id: 'command:stop',
          group: 'Do',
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
          group: 'Do',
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
    // The areas and the user's views are places: Go to has them, with these keys.
    if (command.kind === 'area' || command.kind === 'view' || command.kind === 'palette' || !available(command)) continue
    const id = `key:${JSON.stringify(command)}`
    if (items.some((item) => item.id === id)) continue
    items.push({
      id,
      group: 'Do',
      title: words(command),
      keys: shortcut(command),
      icon: commandIcon(command),
      act: () => store.run(command),
    })
  }
  // Undo the last change to this page's arrangement (Z26): a move, a split, a close, a Reset...
  const undoLabel = store.canUndo() ? store.undoLabel() : null
  if (undoLabel) {
    items.push({ id: 'command:undo', group: 'Do', title: `Undo: ${undoLabel}`, words: 'undo arrangement move close reopen', icon: 'undo', act: () => store.undo() })
  } else if (store.canUndoClose()) {
    items.push({ id: 'command:undo-close', group: 'Do', title: 'Reopen the panel just closed', words: 'undo close', icon: 'refresh', act: () => store.undoClose() })
  }
  // The shell's tour (Z29), and the sheet of what moved from the earlier app's rail and layouts.
  items.push(
    { id: 'command:tour', group: 'Do', title: 'Take the tour', words: 'help tour bar sidebar header drag first launch', icon: 'flag', act: () => tour.start() },
    { id: 'command:moved', group: 'Do', title: 'Show what moved', words: 'help rail layouts where moved new shell', icon: 'map', act: () => store.setMoved(true) },
  )
  items.push(
    {
      id: 'command:bar-labels',
      group: 'Do',
      title: store.barLabels() ? 'Hide the names on the bar' : 'Show the names on the bar',
      words: 'labels icons',
      icon: 'list',
      act: () => store.setBarLabels(!store.barLabels()),
    },
    {
      id: 'command:reset-page',
      group: 'Do',
      title: `Reset ${store.pageName()}`,
      icon: 'refresh',
      act: () => store.resetPage(),
    },
    {
      id: 'command:lock',
      group: 'Do',
      title: store.locked() ? 'Unlock this page' : 'Lock this page',
      icon: 'lock',
      act: () => store.setLocked(!store.locked()),
    },
    {
      id: 'command:per-project',
      group: 'Do',
      title: store.perProject() ? 'Stop keeping one arrangement per project' : 'Keep one arrangement per project',
      icon: 'layout',
      act: () => store.setPerProject(!store.perProject()),
    },
    { id: 'command:quit', group: 'Do', title: 'Quit the app', icon: 'close', words: 'exit stop close shut down', act: () => askQuit() },
    { id: 'theme:dark', group: 'Do', title: 'Go dark', icon: 'moon', words: 'appearance theme dark mode', act: () => setTheme('dark') },
    { id: 'theme:light', group: 'Do', title: 'Go light', icon: 'sun', words: 'appearance theme light mode', act: () => setTheme('light') },
    { id: 'theme:system', group: 'Do', title: 'Light or dark as the system is', icon: 'monitor', words: 'appearance theme mode', act: () => setTheme('system') },
    ...palettes.all
      .filter((theme) => theme.id !== palettes.id)
      .map((theme) => ({
        id: `palette:${theme.id}`,
        group: 'Do' as const,
        title: `Use the ${theme.name} theme`,
        icon: 'sliders' as const,
        words: `appearance colours palette ${theme.about ?? ''}`,
        act: () => palettes.setId(theme.id),
      })),
  )

  // The extensions' commands: open one of their panels, or act one of their actions (X8).
  for (const command of registry.commands()) {
    items.push({
      id: command.id,
      group: 'Do',
      title: command.title,
      meta: command.extension,
      icon: 'puzzle',
      keys: command.keys,
      words: 'extension',
      act: (beside) => runExtensionCommand(store, command, { ask, project: root }, beside),
    })
  }

  // The panels no page holds (Chats, an extension's detail or stream panel): opened here, in their
  // role's region, or beside the active panel on Ctrl Enter. A panel a page holds is reached by going
  // to that page.
  const atAreas = new Set(areaPanels.values())
  for (const def of panels) {
    if (def.instances || atAreas.has(def.id)) continue
    if (isExtensionPanel(def) ? regionOf(def.role) === 'main' : pageOfPanel(def.id)) continue
    const open = store.hasPanel(def.id)
    items.push({
      id: `panel:${def.id}`,
      group: 'Do',
      title: open ? `Go to the ${def.title} panel` : `Open the ${def.title} panel here`,
      icon: def.icon,
      meta: isExtensionPanel(def) ? (def.extensionName ?? def.extension) : undefined,
      words: 'panel add',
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
