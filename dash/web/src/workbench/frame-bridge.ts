// The app's end of an extension's page, whichever it is: a panel (ExtensionFrame), a piece in one of the
// app's own panels (PieceFrame) or a page nobody sees (BackgroundFrames). The page is in a sandboxed frame
// (Contract 2 of the extensions plan) whose origin is opaque: it reaches nothing of the app's, no cookie, no
// /app/ route, no storage, and it comes from /ext/<id>/<key>/, whose key opens only that extension's files.
// It talks to the app over one MessagePort, sent with the hello when the page's kit asks for it
// (forge-kit.js posts {forge: 'ready', nonce} to its parent until it is answered); a new page, after a
// reload or a move to another window, asks with a new nonce and gets a new port, and the old one closes.
// Nothing secret goes in the hello, and nothing the frame sends on the window is read but that one request,
// what came of its page (whole-page.ts) and that somebody pressed something in it (lib/sounds.ts), and only
// from this frame. Calls on the port go to a BridgeHost (lib/bridge-host.ts): the broker decides what needs a
// permission, the workbench's methods (extension-methods.ts) do the rest. Theme, settings, project and
// selection changes go to the frame as events, and the frames of an extension reach each other through
// extension-frames.ts.
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import type { AskFunction } from '@/lib/ask'
import { helloFor, isPress, readyNonce } from '@/lib/bridge'
import { RUN_EVENTS, type ErrorKind } from '@/lib/bridge-api'
import { BridgeHost } from '@/lib/bridge-host'
import { frameTheme, watchTheme } from '@/lib/bridge-theme'
import { brokerCall } from '@/lib/extension-broker'
import type { Extension } from '@/lib/extensions'
import { lastInputIn, watchInput } from '@/lib/frame-input'
import { useAppStatus, useForgeData, useSocket, useSocketState } from '@/lib/live'
import { clearFace } from '@/lib/panel-face'
import { usePrefsStore } from '@/lib/prefs'
import { sameFolder, usePickedProject, useProjects } from '@/lib/projects'
import { hearPresses, pressedInFrame } from '@/lib/sounds'
import { useCommands } from './context'
import { joined, tellFrames } from './extension-frames'
import { frameMethods, helloParams, type FrameEnv, type FramePiece, type FrameProject } from './extension-methods'
import { PAGE_HERE } from './frame-tab'
import { extensionPanelId } from './registry'
import { WatchedFolders } from './watched-folders'
import { WholePage, type PageLoss } from './whole-page'

// RUN_EVENTS_TOPIC is the app's topic of the run events (internal/notify EventsTopic).
const RUN_EVENTS_TOPIC = 'run-events'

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

// useFrameProject is the project a page is about: the one with the root folder at, else the picked one, as
// the Projects panels pick it; whether its folder is there, how to find another by its root, and how to have
// forge look again whether their folders are there.
function useFrameProject(at?: string): [FrameProject | null, boolean, (root: string) => FrameProject | null, () => void] {
  const [projects, readAgain] = useProjects()
  const list = projects.value?.projects
  const [picked] = usePickedProject(list)
  const row = list?.find((p) => (at ? sameFolder(p.root, at) : p.id === picked))
  const id = row?.id
  const name = row?.name
  const root = row?.root
  const there = !!row?.exists
  const project = useMemo(() => (id && name !== undefined && root ? seen({ id, name, root, exists: there }) : null), [id, name, root, there])
  const all = useRef(list)
  const reads = useRef(readAgain)
  useEffect(() => {
    all.current = list
    reads.current = readAgain
  }, [list, readAgain])
  const projectAt = useCallback((at: string) => {
    const found = all.current?.find((p) => sameFolder(p.root, at))
    return found ? seen(found) : null
  }, [])
  const lookAgain = useCallback(() => reads.current(), [])
  return [project, there, projectAt, lookAgain]
}

const seen = ({ id, name, root, exists }: { id: string; name: string; root: string; exists: boolean }): FrameProject =>
  exists ? { id, name, root } : { id, name, root, missing: true }

export type Connection = { host: BridgeHost; nonce: string; leave: () => void }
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

// A page has the app's theme from its hello on. Before that it is in the kit's own colours, which are light where the
// app is dark, so the frame is not seen until it is dressed: once the page said a word after the hello, or a while after
// that for one that says nothing, or after it loaded for one that has no kit. One that lost its page never is.
const QUIET = 300 // ms
const dress = (element: HTMLIFrameElement) => element.setAttribute('data-dressed', '')
export const UNDRESSED = 'not-data-dressed:opacity-0'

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
  where: string,
  whole: WholePage,
) {
  const listening = useRef(new Map<Window, (event: MessageEvent) => void>())

  // disconnect closes the page's end: what it said of its panel goes with it.
  const disconnect = useCallback(() => {
    const was = connectionRef.current
    connectionRef.current = null
    was?.leave()
    was?.host.close()
    clearFace(env.face ?? extensionPanelId(env.id, env.panel))
  }, [connectionRef, env.id, env.panel, env.face])

  const listen = useCallback(() => {
    const element = frameNow()
    const view = element?.ownerDocument.defaultView
    if (!element || !view || listening.current.has(view)) return
    const receive = (event: MessageEvent) => {
      const target = element.contentWindow
      if (!target || event.source !== target) return
      if (isPress(event.data)) return pressedInFrame()
      whole.heard(event.data)
      const nonce = readyNonce(event.data)
      if (!nonce || connectionRef.current?.nonce === nonce) return
      disconnect()
      const channel = new MessageChannel()
      const folders = new WatchedFolders(env)
      if (env.extension()?.manifest?.capabilities?.includes('sound')) hearPresses()
      const host: BridgeHost = new BridgeHost(channel.port1, {
        key,
        broker: async (method, params, signal, scope) => {
          const now = latest.current
          const root = scope ? scope.project : now.there && now.project ? now.project.root : ''
          const answer = await brokerCall(key, root, method, params, { signal, tool: !!scope })
          if ((method === 'store.set' || method === 'store.remove') && !answer.error) storeChanged(key, host, params)
          if (method === 'files.watch' && !answer.error) return { result: folders.add(root, answer.result) }
          return answer
        },
        report: (method, kind, problem) => report(key, method, kind, problem),
        methods: frameMethods(env),
        activated: () => !!env.ask && clickedIn(element),
        heard: () => element.hasAttribute('data-dressed') || requestAnimationFrame(() => dress(element)),
      })
      element.dispatchEvent(new Event(PAGE_HERE))
      target.postMessage(helloFor(helloParams(env, nonce), nonce), '*', [channel.port2])
      const left = joined({ key, panel: env.panel, host })
      const leave = () => {
        left()
        folders.leave()
      }
      connectionRef.current = { host, nonce, leave }
      window.setTimeout(dress, QUIET, element)
    }
    view.addEventListener('message', receive)
    listening.current.set(view, receive)
  }, [frameNow, connectionRef, disconnect, key, env, latest, whole])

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
  // loaded is for the frame's load event.
  return useCallback(() => {
    listen()
    whole.loaded()
  }, [listen, whole])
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

// useWholePage has a frame that lost its page, or a file of it, load it again. lost is what cannot be had, when the page
// is nothing without it: the page itself, or a script of one whose kit never said a word.
function useWholePage(src: string, reload: () => void, frameNow: () => HTMLIFrameElement | null, connection: RefObject<Connection | null>, key: string) {
  const [lost, setLost] = useState<PageLoss | null>(null)
  const whole = useMemo(
    () =>
      new WholePage({
        page: src,
        load: () => {
          setLost(null)
          frameNow()?.removeAttribute('data-dressed')
          reload()
        },
        there: () => {
          const element = frameNow()
          if (element) window.setTimeout(dress, 2 * QUIET, element)
        },
        lost: (loss) => {
          const { file, gone, sheet } = loss
          if (file) report(key, 'script', 'script', gone ? `${file} is not in its folder, and a page of it asks for it` : `${file} did not come, or a script that it imports`)
          if (!connection.current && !sheet) setLost(loss)
        },
      }),
    [src, reload, frameNow, connection, key],
  )
  useEffect(() => () => whole.stop(), [whole])
  const back = useSocketState() === 'open'
  const comeBack = useEffectEvent(() => {
    if (lost) whole.again()
  })
  useEffect(() => {
    if (back) comeBack()
  }, [back])
  return { whole, lost }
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

// useFileEvents hands a frame files.changed for the folders its extension watches (files.watch, X20), or for the
// whole project's files of its kinds, in the project the frame shows, or among the files it keeps for itself (~own),
// whatever that project is: the app's server looks at the folders and tells every page.
const FILES_TOPIC = 'extension-files'
function useFileEvents(connection: RefObject<Connection | null>, latest: RefObject<Latest>) {
  const socket = useSocket()
  useEffect(
    () =>
      socket.subscribe(FILES_TOPIC, (message) => {
        const change = (message ?? {}) as { key?: unknown; project?: unknown; folder?: unknown; paths?: unknown }
        const { entry, project } = latest.current
        if (typeof change.key !== 'string' || change.key !== entry?.key || typeof change.folder !== 'string') return
        if (change.folder !== '~own') {
          const { folders, files } = entry.manifest?.permissions ?? {}
          if (!(change.folder === '.' ? files : folders?.includes(change.folder)) || change.project !== (project?.root ?? '')) return
        }
        connection.current?.host.emit('files.changed', { folder: change.folder, paths: Array.isArray(change.paths) ? change.paths : [] })
      }),
    [socket, connection, latest],
  )
}

// useActEvents hands a frame action.ended: an action of its extension that changes something ran, whoever asked for
// it. The app's server tells every page.
const ACTS_TOPIC = 'extension-acts'
function useActEvents(connection: RefObject<Connection | null>, latest: RefObject<Latest>) {
  const socket = useSocket()
  useEffect(
    () =>
      socket.subscribe(ACTS_TOPIC, (message) => {
        const { key, ...end } = (message ?? {}) as { key?: unknown }
        if (typeof key === 'string' && key === latest.current.entry?.key) connection.current?.host.emit('action.ended', end)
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

// FrameSpec is whose page a frame shows, and what it is there.
export interface FrameSpec {
  extension: Extension | undefined // as the list has it now
  key: string
  id: string
  panel: string // the panel's id in the extension, BACKGROUND, or a piece's name
  src: string
  api?: DockviewPanelApi // a panel's
  params?: () => Record<string, unknown> | undefined // what the layout keeps with that panel
  piece?: FramePiece // a piece's
  face?: string // what the page's face is kept under, when that is not the panel's own id
  // ask opens the confirm dialog, for a page the user looks at. Without it the page is one nobody sees: it is
  // never clicked, and what needs the user is refused there.
  ask?: AskFunction
  project?: string // the root folder of the project it is about; the picked one's when left out
  where?: string // changes when the frame goes to another window
}

// useFrameBridge serves the page of a frame: put frame on the iframe, and listen on its load.
export function useFrameBridge({ extension, key, id, panel, src, api, params, piece, face, ask, project: at, where = '' }: FrameSpec) {
  const { frame, frameNow, reload } = useFrameElement(src)
  const connection = useRef<Connection | null>(null)
  const data = useForgeData()
  const socket = useSocket()
  const store = useCommands()
  const prefs = usePrefsStore()
  const [project, there, projectAt, lookAgain] = useFrameProject(at)
  const { latest, onProject } = useLatest(extension, project, there)
  const env = useMemo<FrameEnv>(
    () => ({
      key,
      id,
      panel,
      face,
      extension: () => latest.current.entry,
      data,
      store,
      prefs,
      api,
      params,
      piece,
      frame: frameNow,
      project: () => latest.current.project,
      projectRoot: () => (latest.current.there && latest.current.project ? latest.current.project.root : ''),
      projectAt,
      lookAgain,
      ask,
      host: () => connection.current?.host ?? null,
      socket,
      readOnly: () => latest.current.readOnly,
      onProject,
    }),
    [key, id, panel, face, data, socket, store, prefs, api, params, piece, latest, projectAt, lookAgain, onProject, frameNow, ask],
  )
  const { whole, lost } = useWholePage(src, reload, frameNow, connection, key)
  const listen = useHello(frameNow, connection, key, env, latest, where, whole)
  useFrameEvents(connection, extension, reload)
  useRunEvents(connection, latest)
  useFileEvents(connection, latest)
  useActEvents(connection, latest)
  return { frame, connection, listen, lost, again: () => whole.again() }
}
