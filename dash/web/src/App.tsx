// The page: the live connection and the settings around the desk (area bar, sidebar, page header,
// workbench, status bar),
// or, in a development build at #/gallery, the gallery of parts. Without a forge to read runs with, a
// page that says what to do takes the bar's and the workbench's place (ForgeStates). The first time
// the app opens, the setup's steps come before the desk (workbench/Setup.tsx).
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefCallback } from 'react'
import { Backdrop } from '@/backdrop/Backdrop'
import { CommandDialogProvider } from '@/components/command-dialog'
import { TitleTip } from '@/components/title-tip'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/toast'
import { beatAsOne } from '@/lib/beat'
import { keepComposing } from '@/lib/composing'
import { mendDrags } from '@/lib/drags'
import { working as isWorking } from '@/lib/forge'
import { LiveProvider, useAppStatus, useRuns, useSocketState } from '@/lib/live'
import { heedMenuKey } from '@/lib/menu-key'
import { inAll, needsOf, useAside, useFailedPlans } from '@/lib/needs'
import { readOn } from '@/lib/page-keys'
import { mendPastes } from '@/lib/pastes'
import { mendPinches } from '@/lib/pinches'
import { PrefsProvider, PrefsStore, usePref, usePrefsLoaded, usePrefsStore } from '@/lib/prefs'
import { heedPresses } from '@/lib/pressed'
import { newestFirst, useProjects, useProjectsAgain } from '@/lib/projects'
import { isDone, SETUP_DONE_KEY } from '@/lib/setup'
import type { Socket } from '@/lib/socket'
import { useStartingAgain } from '@/lib/start-again'
import { runState } from '@/lib/status'
import { nameTab } from '@/lib/tab-key'
import { useNow } from '@/lib/time'
import { watchTitles } from '@/lib/tips'
import { api } from '@/lib/api'
import { useAppGone, type Gone } from '@/lib/app-gone'
import { useAsk } from '@/lib/ask'
import { useExtensionPanels, usePickedRoot } from '@/lib/extensions'
import { extensionsOff } from '@/lib/extensions-off'
import { useSocket } from '@/lib/live'
import { usePalettes } from '@/theme/palettes'
import { useAppearance, useTheme } from '@/theme/theme'
import { AppGone } from '@/workbench/AppGone'
import { AppUpdated } from '@/workbench/AppUpdated'
import { AppBoundary } from '@/workbench/AppStopped'
import { PageEnded } from '@/workbench/PageEnded'
import { QuitDialog } from '@/workbench/Quit'
import { blockerOf } from '@/workbench/blockers'
import { useWorkbench, WorkbenchProvider } from '@/workbench/context'
import { BAR_LABELS_KEY } from '@/workbench/bar-views'
import { BackgroundFrames, ProbeFrames } from '@/workbench/BackgroundFrames'
import { ExtensionMenu } from '@/components/extension-menu'
import { ExtensionPrompts } from '@/components/extension-prompts'
import { ChatsAtWork } from '@/workbench/ChatsAtWork'
import { LiveTools } from '@/workbench/LiveTools'
import { ToolAsks } from '@/workbench/ToolAsks'
import { BlockedPage, DataBanner, NoExtensionsBanner, ReadOnlyBanner } from '@/workbench/ForgeStates'
import { AreaBar } from '@/workbench/AreaBar'
import { AppMenu } from '@/workbench/AppMenu'
import { Bell } from '@/workbench/Bell'
import { PageHeader } from '@/workbench/PageHeader'
import { narrowWindow, useNarrow } from '@/workbench/narrow'
import { Sidebar } from '@/workbench/Sidebar'
import { Tour } from '@/workbench/TourCard'
import { WindowControls } from '@/workbench/WindowControls'
import { Brand } from '@/components/forge/mark'
import { aboutPanel, goesOn, heldByDialog, match, toNoPanel } from '@/workbench/keys'
import { markHere } from '@/workbench/mark-here'
import { markWithin } from '@/workbench/mark-within'
import { KeysSheet } from '@/workbench/KeysSheet'
import { OpenFolder } from '@/workbench/OpenFolder'
import { WhatMoved } from '@/workbench/WhatMoved'
import { RunLooksViewer } from '@/panels/looks'
import { TerminalAsks } from '@/panels/terminal-asks'
import { Palette } from '@/workbench/Palette'
import { SetupPage } from '@/workbench/Setup'
import { StatusBar } from '@/workbench/StatusBar'
import { LayoutsStore } from '@/workbench/saved-layouts'
import { WorkbenchStore } from '@/workbench/store'
import { extensionCommandFor, runExtensionCommand, type CommandPlace } from '@/workbench/extension-commands'
import { useWindowMenu } from '@/workbench/window-menu'
import { FindBar } from '@/workbench/FindBar'
import { Workbench } from '@/workbench/Workbench'

const Gallery = import.meta.env.DEV ? lazy(() => import('@/gallery/Gallery')) : null

function subscribeHash(changed: () => void) {
  window.addEventListener('hashchange', changed)
  return () => window.removeEventListener('hashchange', changed)
}

// ended is how many pages before this one ended by themselves in this window (lib/page-ended.ts).
export function App({ socket, prefs, ended = 0 }: { socket: Socket; prefs: PrefsStore; ended?: number }) {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash)
  return (
    <AppBoundary socket={socket} ended={ended}>
      <LiveProvider socket={socket}>
        <PrefsProvider store={prefs}>
          <TooltipProvider>
            <Toaster>
              <CommandDialogProvider>
                {Gallery && hash === '#/gallery' ? (
                  <Suspense fallback={null}>
                    <Gallery />
                  </Suspense>
                ) : (
                  <Desk ended={ended} />
                )}
              </CommandDialogProvider>
            </Toaster>
            <QuitDialog />
            <WindowControls />
            <TitleTip />
          </TooltipProvider>
        </PrefsProvider>
      </LiveProvider>
    </AppBoundary>
  )
}

// The settings and the user's own layouts are asked for together, and the desk shows once both are here: whole, at the
// place where it was left, and nothing on it moves for what comes a moment later.
function Desk({ ended }: { ended: number }) {
  const [layouts] = useState(() => new LayoutsStore())
  const layoutsLoaded = useFeedLayouts(layouts)
  const loaded = usePrefsLoaded() && layoutsLoaded
  useTheme() // applies light or dark
  usePalettes({ apply: true }) // applies the chosen theme's palette
  useAppearance() // and the text size and motion
  const gone = useAppGone(useSocketState())
  const coming = useStartingAgain()
  if (!loaded) return <div className="h-full bg-desk" data-window-drag aria-busy="true" />
  return (
    <>
      <LoadedDesk layouts={layouts} gone={gone} />
      <AppGone gone={gone} coming={coming} />
      <AppUpdated />
      {ended > 0 && <PageEnded />}
    </>
  )
}

// comeForward has the app's window come to the front as a key in a panel's own window shows something in it. No window
// may do so by itself (focus() does nothing then): the one that has the key asks for it, by its name.
function comeForward(from: Window) {
  window.name ||= `forge-${Math.random().toString(36).slice(2)}`
  const found = from.open('', window.name)
  if (found && found !== window) found.close()
}

function LoadedDesk({ layouts, gone }: { layouts: LayoutsStore; gone: Gone | null }) {
  const prefs = usePrefsStore()
  const [store] = useState(() => new WorkbenchStore(prefs, layouts))
  const status = useAppStatus()
  const connection = useSocketState()
  const runs = useRuns()
  useExtensionPanels() // the panels of the extensions that are on, in the panel registry
  // Where an extension's key runs its command: the confirm dialog, and the picked project.
  const ask = useAsk()
  const root = usePickedRoot()
  const place = useRef<CommandPlace>({ ask, project: root })
  useEffect(() => {
    place.current = { ask, project: root }
  }, [ask, root])
  const blocker = blockerOf(status)
  const [setupDone] = usePref<boolean | undefined>(SETUP_DONE_KEY, undefined, isDone) // false: asked for again
  const forRun = useSyncExternalStore(store.history.subscribe, () => store.forRun)
  // Counted from the live run list while the data server is up; unknown otherwise.
  const list = status?.data_server.state === 'up' ? runs.value?.runs : undefined
  const now = useNow(3_600_000) / 1000
  const [aside] = useAside()
  const working = list?.filter(isWorking).length
  const failed = useFailedPlans(now)
  const waiting = list && inAll(needsOf(list, now, aside, failed))

  useEffect(() => {
    // While the keyboard drives the workbench (a workbench key, and no click since), the page says so
    // and the active panel's border turns route: it is where the next key goes (dock.css). Tab goes from
    // control to control: with it, the panel that holds the control has that border. A Tab that a field took for itself moves nowhere.
    const root = document.documentElement
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && !event.defaultPrevented) root.dataset.keyboard ??= 'tab'
      const command = match(event)
      if (!command) {
        if (markHere(event)) return
        // An extension's key: never one of the app's (lib/extension-contributions.ts), never in a dialog.
        const own = extensionCommandFor(event)
        if (!own || heldByDialog(event.target)) return
        event.preventDefault()
        runExtensionCommand(store, own, place.current)
        return
      }
      // A dialog keeps the keys to itself: the workbench behind it does not move (Ctrl K still toggles
      // the palette).
      if (heldByDialog(event.target) && command.kind !== 'palette') return
      // With nothing of the page's to undo, and no page of the app's to go back to, the key is the browser's.
      if ((command.kind === 'undo' && !store.canUndo()) || (command.kind === 'redo' && !store.canRedo())) return
      if ((command.kind === 'back' && !store.history.canBack()) || (command.kind === 'forward' && !store.history.canForward())) return
      event.preventDefault()
      if (event.repeat && !goesOn(command)) return
      if (!toNoPanel(command)) root.dataset.keyboard = 'on'
      store.run(command)
      if (event.view && event.view !== window && !aboutPanel(command)) comeForward(event.view)
    }
    const onPointer = () => delete root.dataset.keyboard
    // A panel in a window of its own has the same keys.
    const hear = (win: Window) => {
      const stops = [keepComposing(win), mendDrags(win), mendPastes(win), mendPinches(win), nameTab(win), heedPresses(win), heedMenuKey(win), markWithin(win), watchTitles(win), readOn(win), beatAsOne(win)]
      win.addEventListener('keydown', onKey)
      win.addEventListener('pointerdown', onPointer, true)
      return () => {
        for (const stop of stops) stop()
        win.removeEventListener('keydown', onKey)
        win.removeEventListener('pointerdown', onPointer, true)
      }
    }
    const stopHearing = hear(window)
    store.hearsKeys(hear)
    return () => {
      store.hearsKeys(null)
      stopHearing()
      delete root.dataset.keyboard
    }
  }, [store])

  useEffect(() => () => store.detach(), [store])

  // A narrow window lays the sidebar and the detail pane over the page (Z28): the app's width decides.
  const stopMeasure = useRef<(() => void) | null>(null)
  const measured = useCallback((el: HTMLDivElement | null) => {
    stopMeasure.current?.()
    stopMeasure.current = el ? narrowWindow.measure(el) : null
  }, [])
  useEffect(() => {
    if (list) store.setRuns(list.map((run) => ({ key: run.key, repo: run.repo, repo_root: run.repo_root, state: runState(run) })))
  }, [store, list])
  const page = useRef<HTMLDivElement>(null)
  const projects = useProjects()[0].value?.projects
  useProjectsAgain(projects)
  useEffect(() => {
    if (!projects) return
    const folders = projects.flatMap((project) => (project.exists ? [[project.id, project.root]] : []))
    store.setProjects(newestFirst(projects).map((project) => project.id), Object.fromEntries(folders))
  }, [store, projects])

  // Who opened the app to watch a run sees the run: the setup comes the next time. Not when the settings could not be read
  // either: it would come back on every load.
  const firstSteps = !(setupDone ?? forRun) && !blocker && !prefs.failed
  useWindowMenu(store, { desk: !firstSteps && !blocker, waiting: waiting ?? 0, gone })
  if (firstSteps) {
    return (
      <WorkbenchProvider store={store}>
        <SetupPage />
      </WorkbenchProvider>
    )
  }

  return (
    <WorkbenchProvider store={store}>
      {blocker && status ? (
        <div className="flex h-full flex-col">
          <header
            data-slot="header"
            data-window-drag
            className="flex min-h-11 items-center gap-2.5 bg-desk pr-[max(14px,var(--window-keys))] pl-[max(14px,var(--corner))] box-border"
          >
            <Brand />
            <span className="flex-1" />
            <Bell />
            <AppMenu />
          </header>
          <main className="min-h-0 min-w-0 flex-1" aria-label="forge">
            <BlockedPage status={status} blocker={blocker} />
          </main>
          <StatusBar connection={connection} status={status} working={working} waiting={waiting} address={false} />
        </div>
      ) : (
        <Shell measured={measured}>
          <Backdrop />
          <AreaBar waiting={waiting} working={working} />
          <Sidebar />
          <div ref={page} data-slot="page" className="flex min-w-0 flex-1 flex-col">
            <PageHeader />
            <main className="relative flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Workbench">
              <DataBanner status={status} />
              <ReadOnlyBanner status={status} />
              <NoExtensionsBanner />
              {/* Clipped, not scrolled: dockview's layer for floating panels may reach past it at a text size other
                  than Normal, and a section brought into view must not move the docks. */}
              <div className="min-h-0 flex-1 overflow-clip">
                <Workbench />
              </div>
              <FindBar page={page} />
            </main>
            <StatusBar connection={connection} status={status} working={working} waiting={waiting} />
          </div>
        </Shell>
      )}
      <Palette />
      <OpenFolder />
      <KeysSheet />
      <WhatMoved />
      {blocker ? null : <Tour />}
      <TerminalAsks />
      {blocker || extensionsOff() ? null : <ExtensionsAtWork />}
      <ExtensionPrompts />
      <ExtensionMenu />
      <RunLooksViewer />
      {blocker ? null : <ToolAsks />}
    </WorkbenchProvider>
  )
}

// Shell is the window's frame, and says on itself what its parts have to know of each other: whether the sidebar stands beside
// the page or lies over it, and how wide the bar is (index.css, --corner; Backdrop.tsx adds what lies behind). A style that
// looks from one part to those after it instead has the browser reckon the whole page's again whenever the sidebar comes or goes.
function Shell({ measured, children }: { measured: RefCallback<HTMLDivElement>; children: ReactNode }) {
  const store = useWorkbench()
  const narrow = useNarrow()
  const over = narrow.sidebarOver()
  return (
    <div
      ref={measured}
      data-slot="shell"
      data-narrow={narrow.detailOver() ? 'detail' : over ? 'sidebar' : undefined}
      data-beside={(!over && !!store.area() && store.regionShown('sidebar')) || undefined}
      data-labels={usePref<unknown>(BAR_LABELS_KEY, false)[0] === true || undefined}
      className="relative flex h-full min-w-[480px] overflow-hidden select-none"
    >
      {children}
    </div>
  )
}

// ExtensionsAtWork is what the page runs for the extensions with no panel of theirs open. A window whose extensions are
// turned off has none of it, so the app never names that one to run their background pages.
function ExtensionsAtWork() {
  return (
    <>
      <BackgroundFrames />
      <ProbeFrames />
      <LiveTools />
      <ChatsAtWork />
    </>
  )
}

// useFeedLayouts keeps the user's own layouts in step with the app's (/app/layouts and the "layouts"
// topic), and says once they are here, or cannot be read.
function useFeedLayouts(saved: LayoutsStore): boolean {
  const socket = useSocket()
  useEffect(() => {
    let live = true
    api.get<unknown>('/app/layouts').then(
      (body) => {
        if (!live) return
        saved.replace(body)
        saved.giveUp() // where the answer held no layouts to take
      },
      (error: unknown) => {
        console.warn('Your layouts did not load:', error)
        if (live) saved.giveUp()
      },
    )
    const stop = socket.subscribe('layouts', (body) => saved.replace(body))
    return () => {
      live = false
      stop()
    }
  }, [socket, saved])
  return useSyncExternalStore(saved.subscribe, () => saved.loaded)
}
