// The command palette (#309, board 19; by destination since Z27): Ctrl K (Cmd K) or the header's search
// field. It opens with a short list: the places visited last, a few commands and the terminals. Typing finds the
// rest. Go to holds the places (the areas, the tabs of the run and the project picked, the sidebars' items, the
// user's own views), Do the commands, with what the extensions offer for the run, the task and the project picked,
// and the items follow (terminals, runs, tasks, projects, skills, agents, models, harnesses). One name always goes
// to one address, which the foot shows for the result marked. Enter goes there or runs the command; Ctrl Enter
// opens it beside (an area's panel next to the active one, a run or a task picked without leaving the page). Every
// command of the keyboard map is here, with its keys. A sentence can be the goal of a new run.
import { useEffect, useId, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { Icon, type IconName } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { agentKey, useAgents, useAgentsVersion } from '@/lib/agents'
import { useAsk } from '@/lib/ask'
import type { CommandRequest } from '@/lib/commands'
import { canRetry, useControls } from '@/lib/controls'
import { aboutProject, aboutRun, aboutTask } from '@/lib/extension-pieces'
import { manageAddress, useExtensions } from '@/lib/extensions'
import { extensionsOff, start } from '@/lib/extensions-off'
import { repoOf } from '@/lib/forge'
import { useHarnesses } from '@/lib/harnesses'
import { useLaunchDir, useLaunchHarness, useLaunchModels } from '@/lib/launch'
import { useRuns, useTopic } from '@/lib/live'
import { useModelFacts, useModelStats } from '@/lib/models'
import { useNotifications } from '@/lib/notifications'
import { usePanelFaces } from '@/lib/panel-face'
import { usePrefsStore } from '@/lib/prefs'
import { useProjectNow, useProjects } from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { runState } from '@/lib/status'
import { useCatalogue } from '@/lib/skills'
import { showTerminal, type TerminalList } from '@/lib/terminals'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { waitingNow } from '@/lib/waiting'
import { harnessLamp } from '@/panels/harness-logic'
import { takeGoal } from '@/panels/take-goal'
import { usePalettes } from '@/theme/palettes'
import { useTheme } from '@/theme/theme'
import { useSelection, useWorkbench } from './context'
import { askQuit } from '@/lib/quit'
import { available, describe, KEYMAP, shortcut, words, type Command } from './keys'
import { extensionOf, isExtensionPanel, registry, useApps, usePanels } from './registry'
import { usePickedRoot } from '@/lib/extensions'
import { format } from './address'
import { runExtensionCommand, worksIn } from './extension-commands'
import { intoFront } from './go-into'
import { SaveDialog } from './PageHeader'
import { OFFER, pageCommands, terminalCommands, terminalResults, viewCommands, type PaletteAsk } from './palette-commands'
import { destinations, nameOf, type PaletteData } from './palette-destinations'
import { addressIn, isGoal, offered, search, type PaletteItem, type PaletteSection } from './palette-search'
import { appAddress, AREAS, pageOfPanel, regionOf, type AreaId } from './pages'
import { pressPiece } from './press-piece'
import { recentAddresses, track, usedCommands } from './recent'
import { showWhereItIs } from './terminal-for'
import { NameViewDialog } from './TerminalViews'
import { isTile } from './tiles'
import { tour } from './tour'
import { pressable, titleOf, usePlaced } from './use-pieces'
import { useNoTerminal } from './use-tile'
import type { WorkbenchStore } from './store'
import { NameDialog } from './WorkspaceHeader'

const MOST_RUNS = 300 // runs searched, newest first
const TASK_RUNS = 60 // the runs whose tasks are searched

export function Palette() {
  const store = useWorkbench()
  const [asking, setAsking] = useState<PaletteAsk | null>(null) // the name a command asks for, once the palette is gone
  const done = () => setAsking(null)
  // The addresses visited last, for Go to: kept from the start, open or not.
  useEffect(() => track(recentAddresses, store), [store])
  return (
    <>
      <Dialog open={store.paletteOpen} onOpenChange={(open) => store.setPalette(open)}>
        <DialogContent top aria-label="Search or run a command" className="w-[min(620px,100%)]">
          {store.paletteOpen && <PaletteBody store={store} onAsk={setAsking} />}
        </DialogContent>
      </Dialog>
      <NameDialog store={store} naming={asking?.kind === 'workspace' ? asking.naming : null} onDone={done} />
      <NameViewDialog store={store} asking={asking?.kind === 'view' ? asking : null} onDone={done} />
      <SaveDialog store={store} open={asking?.kind === 'save'} onClose={done} />
    </>
  )
}

// PaletteBody has the results: what is typed and what is marked change below it, so that they are not made anew then.
function PaletteBody({ store, onAsk }: { store: WorkbenchStore; onAsk(about: PaletteAsk): void }) {
  const [items, data] = usePaletteItems(store, onAsk)
  return <PaletteList store={store} items={items} data={data} />
}

function PaletteList({ store, items, data }: { store: WorkbenchStore; items: PaletteItem[]; data: PaletteData }) {
  const [query, setQuery] = useState('')
  const [mark, setMark] = useState<string | undefined>() // the id of the result marked
  const hint = useId()
  const prefs = usePrefsStore()
  const root = usePickedRoot()
  const typed = query.trim() !== ''
  const { recent, current } = data
  const found = useMemo(
    () => (typed ? search(items, query) : { sections: offered(items, { recent, current, used: usedCommands.all() }), total: 0 }),
    [items, recent, current, typed, query],
  )
  // An address pasted whole goes to what it shows, also when no result does: the app's own window has no address
  // bar to put it in.
  const address = typed && found.total === 0 ? addressIn(query) : null
  const name = address && nameOf(address, data)
  const there: PaletteItem | null = name ? { id: 'typed:address', group: 'Go to', title: name, icon: 'arrow', address, act: () => store.go(address) } : null
  // What was typed may be a goal: the last result writes it in New run, where it is read before it is planned.
  const goal: PaletteItem | null = isGoal(query)
    ? {
        id: 'new:goal',
        group: 'New run',
        title: `Start a run: ${query.trim()}`,
        meta: data.project && `in ${data.project.name}`,
        icon: 'plus',
        act: () => {
          takeGoal(prefs, { goal: query.trim(), repo: root })
          store.go('#/new/describe')
        },
      }
    : null
  const more = [there, goal].filter((item) => item !== null)
  const sections: PaletteSection[] = [...found.sections, ...more.map((item) => ({ value: item.group, items: [item] }))]
  const total = found.total + more.length
  const marked = sections.flatMap((section) => section.items).find((item) => item.id === mark)
  const choose = (item: PaletteItem | undefined, beside: boolean) => {
    if (!item) return
    if (item.group === 'Do') usedCommands.use(item.id)
    flushSync(() => store.setPalette(false)) // an open dialog takes back the keys that a pick gives to a page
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
      onItemHighlighted={(item: PaletteItem | undefined) => setMark(item?.id)}
      autoHighlight="always"
      keepHighlight
    >
      <DialogTitle className="sr-only">Search or run a command</DialogTitle>
      <div className="flex flex-none items-center gap-2.5 border-b border-rule-2 px-4 py-3">
        <Icon name="search" size={18} className="text-muted-foreground" />
        <Autocomplete.Input
          aria-label="Search or run a command"
          aria-describedby={hint}
          placeholder="Find a run, a terminal, a setting, or something to do…"
          className="min-w-0 flex-1 border-0 bg-transparent text-[17px] text-ink-strong outline-none placeholder:text-muted-foreground"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventBaseUIHandler()
              event.preventDefault()
              choose(marked, true)
            }
          }}
        />
        <Kbd>Esc</Kbd>
      </div>
      <div className="min-h-0 flex-[0_1_auto] overflow-y-auto overscroll-contain">
        <Autocomplete.Empty>
          {typed && <p className="m-0 px-4 py-4 text-body text-muted-foreground">Nothing matches “{query.trim()}”. Write a goal in a few words to start a run with it.</p>}
        </Autocomplete.Empty>
        <Autocomplete.List className="pb-1.5">
          {(section: PaletteSection) => (
            <Autocomplete.Group key={section.value} items={section.items}>
              <div className="flex items-baseline gap-2 px-4 pt-3 pb-1 label-small text-muted-foreground">
                <Autocomplete.GroupLabel>{section.value}</Autocomplete.GroupLabel>
                {section.all && (
                  <span aria-hidden="true">
                    {section.items.length} of {section.all}
                  </span>
                )}
              </div>
              <Autocomplete.Collection>
                {(item: PaletteItem) => (
                  <Autocomplete.Item
                    key={item.id}
                    value={item}
                    onClick={(event) => choose(item, event.ctrlKey || event.metaKey)}
                    className="mx-1.5 flex min-h-[34px] cursor-pointer items-center gap-2.5 rounded-key px-2.5 outline-none select-none data-highlighted:bg-key-hover"
                  >
                    <span className="flex w-4 flex-none justify-center text-muted-foreground">
                      {item.lamp ? <Lamp state={item.lamp} decorative /> : item.icon ? <Icon name={item.icon} size={16} /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="text-item text-ink-strong">{item.title}</span>{' '}
                      {item.meta && <span className="ml-1.5 mono-meta text-muted-foreground">{item.meta}</span>}
                    </span>{' '}
                    {item.note && <span className={cn('flex-none text-[12px]', item.note.alert ? 'text-alert-ink' : 'text-muted-foreground')}>{item.note.text}</span>}{' '}
                    {item.keys && <Kbd className="flex-none">{item.keys}</Kbd>}
                  </Autocomplete.Item>
                )}
              </Autocomplete.Collection>
            </Autocomplete.Group>
          )}
        </Autocomplete.List>
      </div>
      <div className="flex min-h-9 flex-none items-center gap-x-3.5 border-t border-rule-2 px-4 py-1.5 mono-meta text-muted-foreground">
        <span data-slot="palette-address" className="min-w-0 flex-1 truncate mono-code">
          {marked?.address}
        </span>
        <span id={hint} className="contents">
          <span className="inline-flex flex-none items-center gap-1.5">
            <Kbd>Enter</Kbd>
            {marked?.group === 'Do' ? 'do it' : 'open'}
          </span>
          {marked?.beside && (
            <span className="inline-flex flex-none items-center gap-1.5">
              <Kbd>{describe({ code: 'Enter', ctrl: true })}</Kbd>
              {marked.beside}
            </span>
          )}
        </span>
        <span aria-live="polite" className="sr-only">
          {typed && (total === 1 ? '1 result' : `${total} results`)}
        </span>
      </div>
    </Autocomplete.Root>
  )
}

// ---- the results

// usePaletteItems is every result, and what the places are named from.
function usePaletteItems(store: WorkbenchStore, onAsk: (about: PaletteAsk) => void): [PaletteItem[], PaletteData] {
  const panels = usePanels()
  const apps = useApps()
  const faces = usePanelFaces()
  const [picked, selection] = useSelection()
  const list = useRuns().value?.runs
  const projects = useProjects()[0].value?.projects
  const nowOf = useProjectNow()
  const extensions = useExtensions()
  const [catalogue] = useCatalogue(0)
  const [agentsVersion] = useAgentsVersion()
  const [agents] = useAgents('', agentsVersion)
  const harnesses = useHarnesses()
  const { stats } = useModelStats()
  const [facts] = useModelFacts()
  const ask = useAsk()
  const root = usePickedRoot()
  const [, setTheme] = useTheme()
  const palettes = usePalettes()
  const { controls, again } = useControls(picked.run)
  const live = controls.value
  const terminals = useTopic<TerminalList>('terminals')
  const noTerminal = useNoTerminal()
  const [lastOpened] = useLaunchHarness()
  const [usualModels] = useLaunchModels()
  const [launchDir] = useLaunchDir()
  const notes = useNotifications()?.notes
  const now = useNow(30_000)
  const waiting = waitingNow({ notes: notes ?? [], runs: list, terminals: terminals?.sessions ?? [], now }).length

  // What the extensions offer for what is picked: the keys and entries of the run's header, of the task and of the
  // project's row.
  const about = list?.find((r) => r.key === picked.run)
  const task = about?.task_statuses.find((t) => t.id === picked.task)
  const ofRun = usePlaced('run.header', about ? aboutRun(about) : null)
  const ofTask = usePlaced('task.actions', about && task ? aboutTask(repoOf(about) ?? '', about.key, task) : null)
  const ofProject = usePlaced('project.row', root ? aboutProject(root) : null)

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
    // An extension's main panel has a page of its own, or is a tab of the run's or project's page it is about
    // (this run, this project); its others open here, in their region (Do).
    if (!isExtensionPanel(def) || regionOf(def.role) !== 'main' || def.scope) continue
    extensionPanels.set(def.extension, [...(extensionPanels.get(def.extension) ?? []), { id: def.id, panel: def.panel, title: def.title, icon: def.icon }])
  }
  const data: PaletteData = {
    runs,
    taskRuns: [...runs.filter((r) => r.key === picked.run), ...runs.filter((r) => r.key !== picked.run)].slice(0, TASK_RUNS),
    run: about,
    project: projects?.find((p) => p.root === root),
    projects: (projects ?? []).map((p) => ({ id: p.id, name: p.name, root: p.root, lamp: nowOf(p).lamp })),
    workspaces: store.workspaces(),
    terminalViews: store.terminalViews(),
    extensions: (extensions?.extensions ?? [])
      .filter((e) => e.state === 'on' && e.id)
      .map((e) => {
        const app = apps.find((a) => a.extension === e.id)
        return {
          id: e.id,
          name: e.name,
          manage: manageAddress(e, extensions?.extensions ?? []),
          panels: extensionPanels.get(e.id) ?? [],
          app: app && { title: app.title, icon: app.icon, address: appAddress(app), open: app.open },
        }
      }),
    ownViews: store.barViews(),
    recent: recentAddresses.all(),
    current: format(store.address()),
    skills: (catalogue.value?.skills ?? []).map((skill) => ({ id: skill.id ?? skill.name, name: skill.name, about: skill.description })),
    agents: (agents.value?.agents ?? []).map((agent) => ({ id: agentKey(agent), name: agent.name, about: agent.description })),
    models,
    harnesses: [...(harnesses?.harnesses ?? [])]
      .sort((a, b) => Number(a.state === 'missing') - Number(b.state === 'missing'))
      .map((h) => ({ id: h.id, lamp: harnessLamp(h).state, about: [h.version, harnessLamp(h).word].filter(Boolean).join(' · ') })),
    terminals: terminalResults(terminals?.sessions ?? []),
    areaPanels,
  }
  const items: PaletteItem[] = destinations(data, {
    go: (address) => {
      store.go(address)
      intoFront(store)
    },
    pickRun: (run) => selection.pickRun(run),
    pickTask: (task, run) => selection.pickTask(task, run),
    openPanelBeside: (id) => store.openPanelBeside(id),
    showTerminal: (id, beside) => {
      if (!beside) return showWhereItIs(store, id)
      showTerminal(id) // before the panel opens, as showWhereItIs does
      store.openPanel('terminals')
    },
  })

  // On this page: what an extension's open panel offers now (commands.set); a background page's is in Do.
  const onPage = new Set<string>()
  for (const [panel, face] of faces) {
    const here = store.hasPanel(panel)
    for (const command of face.commands) {
      if (here) onPage.add(`ext:${extensionOf(panel)?.extension}:${command.id}`)
      items.push({
        id: `frame:${panel}:${command.id}`,
        group: here ? 'On this page' : 'Do',
        title: command.title,
        meta: face.extension,
        icon: registry.get(panel)?.icon ?? 'puzzle',
        words: 'extension',
        act: () => {
          if (!here) return face.run(command.id)
          store.openPanel(panel)
          face.focus()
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
        offer: OFFER.forRun,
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
              offer: OFFER.forRun,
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
  for (const [placed, name] of [
    [ofTask, task?.id],
    [ofRun, about && runTitle(about)],
    [ofProject, data.project?.name],
  ] as const) {
    for (const shown of [...placed.keys, ...placed.more]) {
      const { piece, state } = shown
      if (state.disabled || !pressable(piece)) continue
      items.push({
        id: `piece:${placed.slot}:${piece.id}`,
        group: 'Do',
        title: titleOf(shown),
        meta: [piece.extensionName, name].filter(Boolean).join(' · '),
        icon: piece.icon ?? 'puzzle',
        words: 'extension',
        act: () => void pressPiece(store, piece, placed.context, ask),
      })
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
      ...asItStands(command, store, waiting),
    })
  }
  if (about && runState(about) !== 'planned') {
    items.push({ id: 'command:follow', group: 'Do', title: `Follow ${runTitle(about)} in Terminals`, icon: 'term', words: 'watch tasks at work tiles', act: () => store.followRun(about.key, runTitle(about)) })
  }
  items.push(...pageCommands(store, onAsk), ...viewCommands(store, onAsk))
  if (!noTerminal) {
    const installed = (harnesses?.harnesses ?? []).filter((h) => h.state !== 'missing')
    const openable = installed.map((h) => {
      const usual = usualModels[h.id]
      return { id: h.id, model: h.models?.some((row) => row.alias === usual) ? usual : '' }
    })
    const usual = openable.some((h) => h.id === lastOpened) ? lastOpened : openable[0]?.id
    items.push(...terminalCommands(store, terminals?.sessions ?? [], openable, usual, launchDir))
  }
  // This window without what its extensions add: to see whether one of them is behind what goes wrong.
  if (extensionsOff() || extensions?.extensions?.some((e) => e.state === 'on')) {
    const off = extensionsOff()
    items.push({
      id: 'command:extensions-off',
      group: 'Do',
      title: off ? 'Start this window with extensions again' : 'Start this window without extensions',
      icon: 'refresh',
      words: 'extensions off safe mode broken slow troubleshoot',
      act: () => start({ extensions: off }),
    })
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
      title: store.resetWords().ask,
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

  // The extensions' commands: open one of their panels, or act one of their actions (X8). One that its open
  // page offers itself, under the same id, is there once.
  for (const command of registry.commands()) {
    if (!worksIn(command, root) || onPage.has(command.id)) continue
    items.push({
      id: command.id,
      group: 'Do',
      title: command.title,
      meta: command.extension,
      icon: command.icon,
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
  return [items, data]
}

// asItStands is what a command of the keyboard map says about the page as it is now: what Undo would undo, how much
// waits, and where a key works that does nothing here.
function asItStands(command: Command, store: WorkbenchStore, waiting: number): Partial<PaletteItem> {
  switch (command.kind) {
    case 'undo': {
      const last = store.undoLabel()
      return last ? { title: `Undo: ${last}`, offer: OFFER.undo } : { note: { text: 'nothing to undo' } }
    }
    case 'redo': {
      const last = store.redoLabel()
      return last ? { title: `Redo: ${last}` } : { note: { text: 'nothing to redo' } }
    }
    case 'waiting':
      return waiting ? { offer: OFFER.waiting, note: { text: `${waiting} waiting`, alert: true } } : { note: { text: 'nothing waits' } }
    case 'split':
      return isTile(store.activePanel()?.id ?? '') ? {} : { note: { text: 'in a tile of Terminals' } }
    case 'new-run':
      return { offer: OFFER.run, address: '#/new' }
    case 'terminal':
      return { offer: OFFER.terminal }
    default:
      return {}
  }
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
    case 'waiting':
      return 'bell'
    case 'terminal':
      return 'term'
    case 'split':
      return 'split'
    case 'undo':
      return 'undo'
    case 'keys':
      return 'list'
    case 'move':
      return 'grip'
    default:
      return 'arrow'
  }
}
