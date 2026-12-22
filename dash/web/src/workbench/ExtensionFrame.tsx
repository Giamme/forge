// An extension's panel page, in a sandboxed frame (Contract 2 of the extensions plan). The frame's origin
// is opaque: it reaches nothing of the app's, no cookie, no /app/ route, no storage, and its page comes
// from /ext/<id>/<key>/, whose key opens only that extension's files. It talks to the app over one
// MessagePort, sent with the hello when the page's kit asks for it (forge-kit.js posts {forge: 'ready',
// nonce} to its parent until it is answered); a new page, after a reload or a move to another window,
// asks with a new nonce and gets a new port, and the old one closes. Nothing secret goes in the hello,
// and nothing the frame sends on the window is read but that one request, and only from this frame.
// Calls on the port go to a BridgeHost (lib/bridge-host.ts): the broker decides what needs a permission,
// the workbench's methods (extension-methods.ts) do the rest. Theme, visibility, settings, project and
// selection changes go to the frame as events, and the frames of an extension reach each other through
// extension-frames.ts. An extension's background page (BackgroundFrames) is the same, unseen, with no
// panel; it answers the extension's live tools (LiveTools.tsx).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { allowOf, helloFor, readyNonce, sandboxOf } from '@/lib/bridge'
import { RUN_EVENTS, type ErrorKind } from '@/lib/bridge-api'
import { BridgeHost } from '@/lib/bridge-host'
import { brokerCall } from '@/lib/extension-broker'
import { frameTheme, watchTheme } from '@/lib/bridge-theme'
import { clearStatus } from '@/lib/extension-status'
import { useExtensions, type Extension } from '@/lib/extensions'
import { lastInputIn, watchInput } from '@/lib/frame-input'
import { useAppStatus, useForgeData, useSocket, useTopic } from '@/lib/live'
import { clearFace } from '@/lib/panel-face'
import { usePrefsStore } from '@/lib/prefs'
import { sameFolder, usePickedProject, useProjects } from '@/lib/projects'
import { useAsk } from '@/lib/ask'
import { useCommands } from './context'
import { BACKGROUND, joined, tellFrames } from './extension-frames'
import { frameMethods, helloParams, type FrameEnv, type FrameProject } from './extension-methods'
import { extensionPanelId, type ExtensionPanelDef } from './registry'
import { FOCUS_ENTER } from './frame-tab'

// RUN_EVENTS_TOPIC is the app's topic of the run events (internal/notify EventsTopic).
const RUN_EVENTS_TOPIC = 'run-events'

// The frames open now, per extension: its status item goes when the last one closes.
const openFrames = new Map<string, number>()

// The page's own refusals are reported once in a while, not at every call of a frame that loops. A
// script error goes each time: each is its own, and a page tells ten at most (BridgeHost).
const reported = new Map<string, number>()

function report(key: string, method: string, kind: ErrorKind | 'script', problem: string) {
  if (kind !== 'script') {
    const at = `${key} ${method} ${kind}`
    const now = Date.now()
    if ((reported.get(at) ?? 0) > now - 5000) return
    reported.set(at, now)
  }
  void fetch('/app/extensions/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ key, method, kind, problem }),
  }).catch(() => {})
}

// useFrameProject is the picked project, as the Projects panels pick it, whether its folder is there, and
// how to find another by its root.
function useFrameProject(): [FrameProject | null, boolean, (root: string) => FrameProject | null] {
  const [projects] = useProjects()
  const list = projects.value?.projects
  const [picked] = usePickedProject(list)
  const row = list?.find((p) => p.id === picked)
  const id = row?.id
  const name = row?.name
  const root = row?.root
  const project = useMemo(() => (id && name !== undefined && root ? { id, name, root } : null), [id, name, root])
  const all = useRef(list)
  useEffect(() => {
    all.current = list
  }, [list])
  const projectAt = useCallback((at: string) => {
    const found = all.current?.find((p) => sameFolder(p.root, at))
    return found ? { id: found.id, name: found.name, root: found.root } : null
  }, [])
  return [project, !!row?.exists, projectAt]
}

function useLocation(api: DockviewPanelApi): string {
  return useSyncExternalStore(
    (changed) => {
      const subscription = api.onDidLocationChange(changed)
      return () => subscription.dispose()
    },
    () => api.location.type,
  )
}

type Connection = { host: BridgeHost; nonce: string; leave: () => void }
type Latest = { entry?: Extension; project: FrameProject | null; there: boolean; readOnly: boolean }

// useLatest keeps what the methods read as this render saw it last, and tells the frame's listeners
// when the picked project changes.
function useLatest(entry: Extension | undefined, project: FrameProject | null, there: boolean) {
  const latest = useRef<Latest>({ project: null, there: false, readOnly: false })
  const projectListeners = useRef(new Set<() => void>())
  const readOnly = useAppStatus()?.read_only === true
  useEffect(() => {
    latest.current = { entry, project, there, readOnly }
  }, [entry, project, there, readOnly])
  useEffect(() => {
    for (const listener of [...projectListeners.current]) listener()
  }, [project])
  const onProject = useCallback((listener: () => void) => {
    projectListeners.current.add(listener)
    return () => {
      projectListeners.current.delete(listener)
    }
  }, [])
  return { latest, onProject }
}

// A value one frame of an extension stores is news to its others (store.changed), so its panels can
// follow one another (a list and its detail panel).
function storeChanged(key: string, from: BridgeHost, params: unknown) {
  const p = (params && typeof params === 'object' ? params : {}) as { key?: unknown; scope?: unknown }
  tellFrames(key, 'store.changed', { key: p.key, scope: p.scope === 'project' ? 'project' : 'global' }, from)
}

// useHello answers the kit's request for the hello in the window the frame is in: the app's, or a
// popout's. A request is answered once: the same page asking again gets nothing new. Dockview moves a
// panel's frame into a popout's document after telling the panel it moved (where), so the window is
// looked for again now and then while mounted.
function useHello(
  frameNow: () => HTMLIFrameElement | null,
  connectionRef: RefObject<Connection | null>,
  key: string,
  env: FrameEnv,
  latest: RefObject<Latest>,
  activated: (element: HTMLIFrameElement) => boolean,
  where: string,
) {
  const listening = useRef(new Map<Window, (event: MessageEvent) => void>())

  // disconnect closes the page's end: what it said of its panel goes with it.
  const disconnect = useCallback(() => {
    const was = connectionRef.current
    connectionRef.current = null
    was?.leave()
    was?.host.close()
    clearFace(extensionPanelId(env.id, env.panel))
  }, [connectionRef, env.id, env.panel])

  const listen = useCallback(() => {
    const element = frameNow()
    const view = element?.ownerDocument.defaultView
    if (!element || !view || listening.current.has(view)) return
    const receive = (event: MessageEvent) => {
      const target = element.contentWindow
      const nonce = readyNonce(event.data)
      if (!target || event.source !== target || !nonce || connectionRef.current?.nonce === nonce) return
      disconnect()
      const channel = new MessageChannel()
      const host: BridgeHost = new BridgeHost(channel.port1, {
        key,
        broker: async (method, params, signal, scope) => {
          const now = latest.current
          const root = scope ? scope.project : now.there && now.project ? now.project.root : ''
          const answer = await brokerCall(key, root, method, params, { signal, tool: !!scope })
          if ((method === 'store.set' || method === 'store.remove') && !answer.error) storeChanged(key, host, params)
          return answer
        },
        report: (method, kind, problem) => report(key, method, kind, problem),
        methods: frameMethods(env),
        activated: () => activated(element),
      })
      target.postMessage(helloFor(helloParams(env, nonce), nonce), '*', [channel.port2])
      connectionRef.current = { host, nonce, leave: joined({ key, panel: env.panel, host }) }
    }
    view.addEventListener('message', receive)
    listening.current.set(view, receive)
  }, [frameNow, connectionRef, disconnect, key, env, latest, activated])

  useEffect(() => {
    const views = listening.current
    listen()
    const looking = window.setInterval(listen, 500)
    return () => {
      window.clearInterval(looking)
      for (const [view, receive] of views) view.removeEventListener('message', receive)
      views.clear()
    }
  }, [listen, where])

  useEffect(() => disconnect, [disconnect])
  return listen
}

// useFrameEvents sends what a frame gets unasked: theme.changed, and settings.changed after the user
// changed them. A save in the extension's folder (forge dash ext dev, or an edit in place) changes its
// hash: the frame loads its page again (reload), and the page asks for a new hello.
function useFrameEvents(connection: RefObject<Connection | null>, entry: Extension | undefined, reload: () => void) {
  useEffect(() => {
    let last = JSON.stringify(frameTheme())
    let pending = 0
    const stop = watchTheme(() => {
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(() => {
        const theme = frameTheme()
        const text = JSON.stringify(theme)
        if (text === last) return
        last = text
        connection.current?.host.emit('theme.changed', theme)
      })
    })
    return () => {
      cancelAnimationFrame(pending)
      stop()
    }
  }, [connection])

  const settings = JSON.stringify(entry?.settings ?? {})
  const lastSettings = useRef(settings)
  useEffect(() => {
    if (settings === lastSettings.current) return
    lastSettings.current = settings
    connection.current?.host.emit('settings.changed', { settings: JSON.parse(settings) as unknown })
  }, [settings, connection])

  const hash = entry?.hash
  const lastHash = useRef(hash)
  useEffect(() => {
    const was = lastHash.current
    if (!hash || hash === was) return
    lastHash.current = hash
    if (was) reload()
  }, [hash, reload])
}

// useFrameElement is the frame's element, a getter for it, and reload, which loads its page again.
function useFrameElement(src: string) {
  const frame = useRef<HTMLIFrameElement>(null)
  const frameNow = useCallback(() => frame.current, [])
  const reload = useCallback(() => {
    const element = frame.current
    if (element) element.src = src
  }, [src])
  return { frame, frameNow, reload }
}

// RunEvent is one event of the run-events stream (Contract 5), as frames get it.
export interface RunEvent {
  seq: number
  event: string
  at: number
  data: Record<string, unknown>
}

// useRunEvents hands a frame whose extension may read the runs each run event as it comes: the same
// stream as the bell, numbered, so a page that was not open catches up with runs.events. What came
// before the frame opened is not sent again.
function useRunEvents(connection: RefObject<Connection | null>, latest: RefObject<Latest>) {
  const socket = useSocket()
  useEffect(() => {
    let seen: number | null = null
    return socket.subscribe(RUN_EVENTS_TOPIC, (message) => {
      const { last, events } = (message ?? {}) as { last?: number; events?: RunEvent[] }
      if (seen === null) {
        seen = typeof last === 'number' ? last : 0
        return
      }
      const runs = !!latest.current.entry?.manifest?.permissions?.runs
      for (const e of Array.isArray(events) ? events : []) {
        if (typeof e?.seq !== 'number' || e.seq <= seen || !RUN_EVENTS.has(e.event)) continue
        seen = e.seq
        if (runs) connection.current?.host.emit(e.event, e)
      }
      if (typeof last === 'number' && last > seen) seen = last
    })
  }, [socket, connection, latest])
}

// useFileEvents hands a frame files.changed for the folders its extension watches (files.watch, X20),
// in the project the frame shows: the app's server looks at the folders and tells every page.
const FILES_TOPIC = 'extension-files'
function useFileEvents(connection: RefObject<Connection | null>, latest: RefObject<Latest>) {
  const socket = useSocket()
  useEffect(
    () =>
      socket.subscribe(FILES_TOPIC, (message) => {
        const change = (message ?? {}) as { key?: unknown; project?: unknown; folder?: unknown; paths?: unknown }
        const { entry, project } = latest.current
        if (typeof change.key !== 'string' || change.key !== entry?.key || typeof change.folder !== 'string') return
        if (!entry.manifest?.permissions?.folders?.includes(change.folder) || change.project !== (project?.root ?? '')) return
        connection.current?.host.emit('files.changed', { folder: change.folder, paths: Array.isArray(change.paths) ? change.paths : [] })
      }),
    [socket, connection, latest],
  )
}

// The user's click or key was in the frame: the page's activation is the frame's too (it reaches the
// frame's parents), and the user's last input went to the frame, not somewhere else in the app
// (lib/frame-input.ts).
function clickedIn(element: HTMLIFrameElement): boolean {
  return !!(navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive && element.isConnected && lastInputIn(element)
}
if (typeof window !== 'undefined') watchInput()

export function ExtensionFrame({ def, src, api }: { def: ExtensionPanelDef; src: string; api: DockviewPanelApi }) {
  const { frame, frameNow, reload } = useFrameElement(src)
  const connection = useRef<Connection | null>(null)
  const location = useLocation(api)
  const data = useForgeData()
  const socket = useSocket()
  const store = useCommands()
  const prefs = usePrefsStore()
  const list = useExtensions()
  const key = def.extensionKey ?? ''
  const entry = list?.extensions?.find((e) => e.key === key)
  const [project, projectThere, projectAt] = useFrameProject()
  const { latest, onProject } = useLatest(entry, project, projectThere)
  const ask = useAsk()

  const env = useMemo<FrameEnv>(
    () => ({
      key,
      id: def.extension,
      panel: def.panel,
      extension: () => latest.current.entry,
      data,
      store,
      prefs,
      api,
      frame: frameNow,
      project: () => latest.current.project,
      projectRoot: () => (latest.current.there && latest.current.project ? latest.current.project.root : ''),
      projectAt,
      ask,
      host: () => connection.current?.host ?? null,
      socket,
      readOnly: () => latest.current.readOnly,
      onProject,
    }),
    [key, def.extension, def.panel, data, socket, store, prefs, api, latest, projectAt, onProject, frameNow, ask],
  )

  // The frames of the extension open now, for its status item.
  useEffect(() => {
    openFrames.set(key, (openFrames.get(key) ?? 0) + 1)
    return () => {
      const left = (openFrames.get(key) ?? 1) - 1
      if (left > 0) openFrames.set(key, left)
      else {
        openFrames.delete(key)
        clearStatus(key)
      }
    }
  }, [key])

  // The frame must not move in the page once it has loaded: see rendererOf.
  useEffect(() => {
    if (api.renderer !== 'always') api.setRenderer('always')
  }, [api])

  const listen = useHello(frameNow, connection, key, env, latest, clickedIn, location)
  useFrameEvents(connection, entry, reload)
  useRunEvents(connection, latest)
  useFileEvents(connection, latest)

  useEffect(() => {
    const visibility = api.onDidVisibilityChange((event) => connection.current?.host.emit('visible.changed', { visible: event.isVisible }))
    return () => visibility.dispose()
  }, [api, connection])

  // Tab brought the focus into the frame (frame-tab.ts): its page puts it on its first or last control.
  useEffect(() => {
    const element = frame.current
    if (!element) return
    const entered = (event: Event) => connection.current?.host.emit('focus.entered', { from: (event as CustomEvent<{ from: string }>).detail.from })
    element.addEventListener(FOCUS_ENTER, entered)
    return () => element.removeEventListener(FOCUS_ENTER, entered)
  }, [frame, connection])

  const title = def.extensionName && def.extensionName !== def.title ? `${def.title}, ${def.extensionName}` : def.title
  return (
    <iframe
      ref={frame}
      data-slot="extension-frame"
      data-extension={def.extension}
      title={title}
      src={src}
      sandbox={sandboxOf(def.capabilities)}
      allow={allowOf(def.capabilities)}
      referrerPolicy="no-referrer"
      onLoad={listen}
      className="block h-full w-full border-0 bg-transparent"
    />
  )
}

// A background page is never clicked: what needs the user's click is refused there.
const never = () => false

// BackgroundFrame is an extension's one page nobody sees (manifest background): it watches and tells,
// through the same bridge as a panel's page, with no panel and no panel state. It runs while the extension
// is on. A probe (forge dash ext check --live) loads each panel's page the same way, with its panel's
// name, for a few seconds.
function BackgroundFrame({ entry, page, panel = BACKGROUND }: { entry: Extension; page?: string; panel?: string }) {
  const src = `${entry.frame}${page ?? entry.manifest?.background ?? ''}`
  const { frame, frameNow, reload } = useFrameElement(src)
  const connection = useRef<Connection | null>(null)
  const data = useForgeData()
  const socket = useSocket()
  const store = useCommands()
  const prefs = usePrefsStore()
  const [project, projectThere, projectAt] = useFrameProject()
  const { latest, onProject } = useLatest(entry, project, projectThere)
  const key = entry.key
  const env = useMemo<FrameEnv>(
    () => ({
      key,
      id: entry.id,
      panel,
      extension: () => latest.current.entry,
      data,
      store,
      prefs,
      frame: frameNow,
      project: () => latest.current.project,
      projectRoot: () => (latest.current.there && latest.current.project ? latest.current.project.root : ''),
      projectAt,
      host: () => connection.current?.host ?? null,
      socket,
      readOnly: () => latest.current.readOnly,
      onProject,
    }),
    [key, entry.id, panel, data, socket, store, prefs, latest, projectAt, onProject, frameNow],
  )
  const listen = useHello(frameNow, connection, key, env, latest, never, 'background')
  useFrameEvents(connection, entry, reload)
  useRunEvents(connection, latest)
  useFileEvents(connection, latest)
  return (
    <iframe
      ref={frame}
      data-slot={panel === BACKGROUND ? 'extension-background' : 'extension-probe'}
      data-extension={entry.id}
      title={panel === BACKGROUND ? `${entry.name}, background` : `${entry.name}, ${panel} (a check)`}
      src={src}
      sandbox={sandboxOf(entry.manifest?.capabilities)}
      allow=""
      referrerPolicy="no-referrer"
      tabIndex={-1}
      onLoad={listen}
      className="absolute top-0 left-0 block h-[900px] w-[1440px] border-0"
    />
  )
}

// UNSEEN holds the pages nobody sees. They are laid out as a page on screen is, at a desktop's size, so
// one can measure what it lays out and draw a picture of it for an AI (a hidden page has no layout at
// all); they show nothing, take no click and no focus.
const UNSEEN = 'pointer-events-none fixed inset-0 -z-10 overflow-hidden opacity-0'

// RUNNER_TOPIC says whether this page runs the background pages: of the app's open pages (windows, tabs)
// the server names one, so each background page runs once (internal/server/hub.go).
const RUNNER_TOPIC = 'background-runner'

// BackgroundFrames holds the background page of each extension that is on and has one, in the one page
// the app names their runner.
export function BackgroundFrames() {
  const list = useExtensions()
  const runner = useTopic<{ on?: boolean }>(RUNNER_TOPIC)?.on === true
  const pages = (list?.extensions ?? []).filter((e) => e.state === 'on' && e.frame && e.manifest?.background)
  if (!runner || pages.length === 0) return null
  return (
    <div inert aria-hidden data-slot="extension-backgrounds" className={UNSEEN}>
      {pages.map((e) => (
        <BackgroundFrame key={e.key} entry={e} />
      ))}
    </div>
  )
}

const PROBE_TOPIC = 'extensions-probe'

// ProbeFrames loads every panel of an extension in frames nobody sees when forge dash ext check --live asks
// (POST /app/extensions/probe), for the seconds it names: the pages' script errors and refusals reach
// the extension's Problems list, which the command then reads.
export function ProbeFrames() {
  const socket = useSocket()
  const list = useExtensions()
  const [probe, setProbe] = useState<{ key: string; at: number } | null>(null)
  useEffect(() => {
    let seen: number | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = socket.subscribe(PROBE_TOPIC, (message) => {
      const { last, key, seconds } = (message ?? {}) as { last?: number; key?: unknown; seconds?: unknown }
      if (seen === null || typeof key !== 'string') {
        if (typeof last === 'number') seen = last
        return
      }
      if (typeof last !== 'number' || last <= seen) return
      seen = last
      setProbe({ key, at: last })
      clearTimeout(timer)
      timer = setTimeout(() => setProbe(null), Math.min(30, typeof seconds === 'number' ? seconds : 6) * 1000)
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [socket])
  const entry = probe ? (list?.extensions ?? []).find((e) => e.key === probe.key && e.state === 'on' && e.frame) : undefined
  if (!probe || !entry) return null
  return (
    <div inert aria-hidden data-slot="extension-probes" className={UNSEEN}>
      {(entry.manifest?.panels ?? []).map((p) => (
        <BackgroundFrame key={`${probe.at}:${p.id}`} entry={entry} page={p.page} panel={p.id} />
      ))}
    </div>
  )
}
