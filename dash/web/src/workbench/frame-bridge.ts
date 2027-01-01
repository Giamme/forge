// The app's end of an extension's page, whichever it is: a panel (ExtensionFrame), a piece in one of the
// app's own panels (PieceFrame) or a page nobody sees (BackgroundFrames). The page is in a sandboxed frame
// (Contract 2 of the extensions plan) whose origin is opaque: it reaches nothing of the app's, no cookie, no
// /app/ route, no storage, and it comes from /ext/<id>/<key>/, whose key opens only that extension's files, where it can
// under a name of the extension's own (lib/frame-names.ts).
// It talks to the app over one MessagePort, sent with the hello when the page's kit asks for it
// (forge-kit.js posts {forge: 'ready', nonce} to its parent until it is answered); a new page, after a
// reload or a move to another window, asks with a new nonce and gets a new port, and the old one closes.
// Nothing secret goes in the hello, and nothing the frame sends on the window is read but that one request, what came of
// its page (whole-page.ts), what is wrong with a page whose kit does not run ({forge: 'broken'}, the kit's watch.js), and
// that somebody pressed something in it (lib/frame-input.ts, lib/sounds.ts, and what the app's own script says, with its
// word, lib/frame-heads.ts), and only from this frame. Calls on the port go to a BridgeHost (lib/bridge-host.ts): the
// broker decides what needs a permission, the workbench's methods (extension-methods.ts) do the rest. Theme, settings,
// project and selection changes go to the frame as events, and the frames of an extension reach each other through
// extension-frames.ts.
import { useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { toast } from '@/components/ui/toast'
import type { AskFunction } from '@/lib/ask'
import { brokenOf, helloFor, isKey, isPress, readyNonce, type Broken } from '@/lib/bridge'
import { RUN_EVENTS, type ErrorKind } from '@/lib/bridge-api'
import { BridgeHost } from '@/lib/bridge-host'
import { onThemeWords, themeWords } from '@/lib/bridge-theme'
import { brokerCall } from '@/lib/extension-broker'
import { useInstalledExtensions, type Extension } from '@/lib/extensions'
import { headWord, hearHead, heedFrame, watchKeys } from '@/lib/frame-heads'
import { activated, inSight, isWith, lastInputIn, pressedIn, watchInput } from '@/lib/frame-input'
import { pressedAgain } from '@/lib/keeps-asking'
import { useAppStatus, useForgeData, useSocket, useSocketState } from '@/lib/live'
import { clearFace } from '@/lib/panel-face'
import { usePrefsStore } from '@/lib/prefs'
import { sameFolder, usePickedProject, useProjects } from '@/lib/projects'
import { hearPresses, pressedInFrame } from '@/lib/sounds'
import { ask } from '@/lib/token'
import { typedIn } from '@/lib/unasked'
import { useCommands } from './context'
import { frameName } from './documents'
import { didNotStart, joined, tellFrames } from './extension-frames'
import { appKeys, frameMethods, helloParams, openersNow, stateOf, type FrameEnv, type FramePiece, type FrameProject } from './extension-methods'
import { PAGE_HERE } from './frame-tab'
import { lastMoment } from './last-moment'
import { PastProjects } from './past-projects'
import { FramePlace, Pulse } from './pulse'
import { extensionPanelId, registry } from './registry'
import { useStrayPresses, type PassedPress } from './stray-press'
import { WatchedFolders } from './watched-folders'
import { WholePage, type PageLoss } from './whole-page'

// RUN_EVENTS_TOPIC is the app's topic of the run events (internal/notify EventsTopic).
const RUN_EVENTS_TOPIC = 'run-events'

// The page's own refusals are reported once in a while, not at every call of a frame that loops. A
// script error goes each time: each is its own, and a page tells ten at most (BridgeHost, useHello).
const reported = new Map<string, number>()

function report(key: string, method: string, kind: ErrorKind | 'script' | 'stopped', problem: string) {
  if (kind !== 'script' && kind !== 'stopped') {
    const at = `${key} ${method} ${kind}`
    const now = Date.now()
    if ((reported.get(at) ?? 0) > now - 5000) return
    reported.set(at, now)
  }
  void ask('/app/extensions/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ key, method, kind, problem }),
  }).catch(() => {})
}

// reportStopped reports what kept the page at an address from starting, under the name the manifest has for the page.
export function reportStopped(key: string, src: string, problem: string) {
  report(key, nameOf(src), 'stopped', problem)
}

const nameOf = (src: string) => src.replace(/^.*?\/ext\/[^/]+\/[^/]+\//, '').replace(/[?#].*$/, '')

// homeOf is where a page comes from: Chrome keeps the pages of one home in one process.
const homeOf = (src: string) => new URL(src, window.location.href).origin

// useFrameProject is the project a page is about: the one at names, by its root folder or its id, else the picked one, as
// the Projects panels pick it; whether its folder is there, how to find another by its root, how to have forge look
// again whether their folders are there, whether the project is known at all yet: null stands for one that is not; and all
// that there are.
function useFrameProject(at?: string | null): [FrameProject | null, boolean, (root: string) => FrameProject | null, () => Promise<unknown>, boolean, () => FrameProject[] | undefined] {
  const [projects, readAgain] = useProjects()
  const list = projects.value?.projects
  const [picked] = usePickedProject(list)
  const row = at === null ? undefined : list?.find((p) => (at ? p.id === at || sameFolder(p.root, at) : p.id === picked))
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
  const listed = useCallback(() => all.current?.map(seen), [])
  return [project, there, projectAt, lookAgain, !!list && at !== null, listed]
}

const seen = ({ id, name, root, exists }: { id: string; name: string; root: string; exists: boolean }): FrameProject =>
  exists ? { id, name, root } : { id, name, root, missing: true }

export type Connection = { host: BridgeHost; nonce: string; leave: () => void; past: PastProjects }
type Latest = { entry?: Extension; project: FrameProject | null; there: boolean; readOnly: boolean; heads?: string }

// useLatest keeps what the methods read as this render saw it last, and tells the frame's listeners
// when the picked project changes.
function useLatest(entry: Extension | undefined, project: FrameProject | null, there: boolean) {
  const latest = useRef<Latest>({ project: null, there: false, readOnly: false })
  const projectListeners = useRef(new Set<() => void>())
  const readOnly = useAppStatus()?.read_only === true
  const heads = useInstalledExtensions()?.heads
  useEffect(() => {
    latest.current = { entry, project, there, readOnly, heads }
  }, [entry, project, there, readOnly, heads])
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

// A page may link its stylesheet only by the kit, and be bare until then. So the frame is not seen until it is dressed: once
// the page said a word after the hello, or a while after that for one that says nothing, or after it loaded for one that
// has no kit. One that lost its page never is.
const QUIET = 300 // ms
const dress = (element: HTMLIFrameElement) => element.setAttribute('data-dressed', '')

// inUse makes a page's panel the one in use once somebody presses something in it. The dock sees no press inside a frame,
// and left the panel that was in use before for the app's keys, the chat beside it and what lies over what.
function inUse(element: HTMLIFrameElement, panel: DockviewPanelApi | undefined) {
  if (panel && !panel.isActive && inSight(element) && element.ownerDocument.activeElement === element) panel.setActive()
}
export const UNDRESSED = 'not-data-dressed:opacity-0'

// useHello answers the kit's request for the hello in the window the frame is in: the app's, or a
// popout's. A request is answered once: the same page asking again gets nothing new. Dockview moves a
// panel's frame into a popout's document after telling the panel it moved (where), so the window is
// looked for again now and then while mounted.
function useHello(
  frameNow: () => HTMLIFrameElement | null,
  connectionRef: RefObject<Connection | null>,
  key: string,
  name: string,
  env: FrameEnv,
  latest: RefObject<Latest>,
  where: string,
  src: string,
  whole: WholePage,
  pulse: Pulse,
  broke: (stopped: Stopped | null) => void,
  stop: (why: string) => void,
) {
  const listening = useRef(new Map<Window, (event: MessageEvent) => void>())
  const broken = useRef<number[]>([]) // when the page last told of errors without its kit

  // disconnect closes the page's end: what it said of its panel goes with it.
  const disconnect = useCallback(() => {
    const was = connectionRef.current
    connectionRef.current = null
    was?.leave()
    was?.past.leave()
    was?.host.close()
    clearFace(env.face ?? extensionPanelId(env.id, env.panel))
  }, [connectionRef, env.id, env.panel, env.face])

  const listen = useCallback(() => {
    const element = frameNow()
    const view = element?.ownerDocument.defaultView
    if (!element || !view || listening.current.has(view)) return
    watchIn(view)
    heedFrame(element, () => stop('it went on taking the keys while somebody was at work elsewhere'))
    // wrong takes what a page tells of itself on the window. One that did not start has no use for the port of the page
    // before it; one that is empty goes on, and only a panel's place says so: nobody sees a background page, and a piece
    // may have nothing to show.
    const wrong = ({ text, stopped, empty }: Broken) => {
      if (empty !== undefined) return void (env.api && broke(empty ? { why: text } : null))
      const now = Date.now()
      broken.current = broken.current.filter((at) => at > now - 10_000)
      if (broken.current.push(now) > 10) return
      if (!stopped) return report(key, 'script', 'script', text)
      reportStopped(key, src, text)
      whole.stop() // what is wrong with it is known: loaded again it is no better
      disconnect()
      broke({ why: text })
    }
    const receive = (event: MessageEvent) => {
      const target = element.contentWindow
      if (!target || event.source !== target) return
      const pressed = (typed: boolean) => {
        pressedAgain(key)
        if (typed) typedIn(element)
        inUse(element, env.api)
      }
      const word = headWord(event.data, latest.current.heads)
      if (word) {
        if (hearHead(element, word)) pressed(word === 'key')
        else if (word === 'focus' && lastInputIn(element)) inUse(element, env.api) // after the press, in WebKit
        return
      }
      if (isPress(event.data)) {
        if (pressedIn(element, event)) pressed(isKey(event.data))
        return pressedInFrame()
      }
      whole.heard(event.data)
      pulse.heard(event.data)
      const problem = brokenOf(event.data)
      if (problem) return wrong(problem)
      const nonce = readyNonce(event.data)
      if (!nonce || connectionRef.current?.nonce === nonce) return
      disconnect()
      broke(null)
      const channel = new MessageChannel()
      const folders = new WatchedFolders(env)
      const past = new PastProjects(env, (id) => (env.extension()?.manifest?.permissions?.projects ? env.projects?.()?.find((one) => one.id === id && !one.missing)?.root : undefined))
      if (env.extension()?.manifest?.capabilities?.includes('sound')) hearPresses()
      const host: BridgeHost = new BridgeHost(channel.port1, {
        key,
        broker: async (method, params, signal, scope) => {
          const now = latest.current
          const root = scope ? scope.project : now.there && now.project ? now.project.root : ''
          const answer = await brokerCall(key, root, method, params, { signal, tool: !!scope })
          // The list has its folder still. The page hears of it once the app says so in its place.
          if (answer.error?.gone) await env.lookAgain?.()
          if ((method === 'store.set' || method === 'store.remove') && !answer.error) storeChanged(key, host, params)
          if (method === 'files.watch' && !answer.error) return { result: folders.add(root, answer.result) }
          return answer
        },
        scopeOf: (project) => past.scopeOf(project),
        report: (method, kind, problem) => report(key, method, kind, problem),
        methods: frameMethods(env),
        activated: () => !!env.ask && clickedIn(element),
        here: () => !!env.ask && element.isConnected && isWith(element),
        heard: () => element.hasAttribute('data-dressed') || requestAnimationFrame(() => dress(element)),
      })
      element.dispatchEvent(new Event(PAGE_HERE))
      target.postMessage(helloFor(helloParams(env, nonce), nonce), '*', [channel.port2])
      const left = joined({ key, panel: name, host })
      const leave = () => {
        left()
        folders.leave()
      }
      connectionRef.current = { host, nonce, leave, past }
      window.setTimeout(dress, QUIET, element)
    }
    view.addEventListener('message', receive)
    listening.current.set(view, receive)
  }, [frameNow, connectionRef, disconnect, key, name, env, latest, src, whole, pulse, broke, stop])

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

// useThemeEvents tells a page that is open of another theme. It had the first one before its first picture, as the name of
// its frame (useThemeWords).
function useThemeEvents(connection: RefObject<Connection | null>) {
  useEffect(() => onThemeWords(() => connection.current?.host.emit('theme.changed', JSON.parse(themeWords()))), [connection])
}

// useFrameEvents sends what a frame gets unasked: keys.changed when an extension with keys of its own came or went,
// openers.changed when any did, and settings.changed after the user changed them. A save in the extension's folder (forge
// dash ext dev, or an edit in place) changes its hash: the frame loads its page again (reload), and the page asks for a
// new hello.
function useFrameEvents(connection: RefObject<Connection | null>, entry: Extension | undefined, reload: () => void) {
  useEffect(() => {
    let last = JSON.stringify(appKeys())
    let openers = openersNow()
    return registry.subscribe(() => {
      const keys = appKeys()
      const text = JSON.stringify(keys)
      if (text !== last) connection.current?.host.emit('keys.changed', { keys })
      last = text
      const now = openersNow()
      if (now !== openers) connection.current?.host.emit('openers.changed', {})
      openers = now
    })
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

// Stopped is why a page is not there: what kept it from starting, or, with loss, what of it did not come, or, with gone,
// that it was there and does not answer any more, or, with ended, that the app ended it for what it did.
export interface Stopped {
  why: string
  loss?: PageLoss
  gone?: boolean
  ended?: boolean
}

const lostWords = ({ file, gone }: PageLoss) => {
  if (!file) return gone ? 'the extension no longer has this page' : 'its page did not come'
  return gone ? `${file} is not in its folder, and a page of it asks for it` : `${file} did not come, or a script that it imports`
}

// useWholePage has a frame that lost its page, or a file of it, load it again. What cannot be had stops the page when it
// is nothing without it: the page itself, or a script of one whose kit never said a word. The kit's watch.js knows more of
// a script that is not there, so what it said of the page stands.
function useWholePage(
  src: string,
  reload: () => void,
  frameNow: () => HTMLIFrameElement | null,
  connection: RefObject<Connection | null>,
  key: string,
  stoppedNow: () => Stopped | null,
  broke: (stopped: Stopped | null) => void,
) {
  const whole = useMemo(
    () =>
      new WholePage({
        page: src,
        load: () => {
          broke(null)
          frameNow()?.removeAttribute('data-dressed')
          reload()
        },
        there: () => {
          const element = frameNow()
          if (element) window.setTimeout(dress, 2 * QUIET, element)
        },
        lost: (loss) => {
          const stopped = stoppedNow()
          if (stopped && !stopped.loss) return
          const why = lostWords(loss)
          if (loss.file) report(key, 'script', 'script', why)
          if (!connection.current && !loss.sheet) broke({ why, loss })
        },
      }),
    [src, reload, frameNow, connection, key, stoppedNow, broke],
  )
  useEffect(() => () => whole.stop(), [whole])
  const back = useSocketState() === 'open'
  const comeBack = useEffectEvent(() => {
    if (stoppedNow()?.loss) whole.again()
  })
  useEffect(() => {
    if (back) comeBack()
  }, [back])
  return whole
}

// usePulse notices that a page does not answer any more (pulse.ts). One that somebody looks at says so in its place, and is
// shown again when it answers after all. One that nobody sees is loaded again by itself, a few times in an hour, and each time
// that somebody waits for its answer, as an AI does whose call was too much for it. But not while its extension is being
// written: a page that waits at a breakpoint does not answer either.
const gone = (alone: boolean) => `it does not answer: it is stuck, ${alone ? '' : 'or the page of another extension is, '}or the browser closed it because the memory ran out`
const RESTARTS = 3
const HOUR = 3_600_000 // ms
const restarts = new Map<string, number[]>() // when a page was loaded again by itself, by its place

function mayRestart(place: string): boolean {
  const now = performance.now()
  const lately = (restarts.get(place) ?? []).filter((at) => at > now - HOUR)
  if (lately.length >= RESTARTS) return false
  restarts.set(place, [...lately, now])
  return true
}

function usePulse(
  frameNow: () => HTMLIFrameElement | null,
  connection: RefObject<Connection | null>,
  { key, panel, ask }: FrameEnv,
  latest: RefObject<Latest>,
  src: string,
  stoppedNow: () => Stopped | null,
  broke: (stopped: Stopped | null) => void,
): Pulse {
  const seen = !!ask
  const frame = useContext(FramePlace)
  const pulse = useMemo(() => {
    const home = homeOf(src)
    const why = gone(home !== window.location.origin)
    return new Pulse({
      home,
      seen,
      ask: () => frameNow()?.contentWindow?.postMessage({ forge: 'there?' }, '*'),
      gone: () => {
        if (stoppedNow()) return false
        const host = connection.current?.host
        host?.dies()
        const anew = !seen && latest.current.entry?.source !== 'dev' && (host?.waited || mayRestart(`${key}\n${panel}`))
        report(key, 'script', 'script', `${nameOf(src)}: ${why}${anew ? '. It was loaded again' : ''}`)
        if (!anew) broke({ why, gone: true })
        return anew
      },
      back: () => {
        if (stoppedNow()?.gone) broke(null)
      },
      frame,
    })
  }, [seen, frameNow, connection, key, panel, latest, src, frame, stoppedNow, broke])
  useEffect(() => pulse.start(), [pulse])
  useEffect(() => {
    const element = frameNow()
    const moved = () => pulse.moved()
    element?.addEventListener('mousemove', moved)
    return () => element?.removeEventListener('mousemove', moved)
  }, [pulse, frameNow])
  return pulse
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
        const change = (message ?? {}) as { key?: unknown; project?: string; folder?: unknown; paths?: unknown }
        const { entry, project } = latest.current
        if (typeof change.key !== 'string' || change.key !== entry?.key || typeof change.folder !== 'string') return
        if (change.folder !== '~own') {
          const { folders, files } = entry.manifest?.permissions ?? {}
          if (!(change.folder === '.' ? files : folders?.includes(change.folder)) || !sameFolder(change.project, project?.root)) return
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
const clickedIn = (element: HTMLIFrameElement) => element.isConnected && activated(element) && lastInputIn(element)

// watchIn has the app know where the user presses and types in one of its windows, and where the keys go there.
function watchIn(view: Window & typeof globalThis) {
  watchInput(view)
  watchKeys(view)
}
if (typeof window !== 'undefined') watchIn(window)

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
  document?: () => string | undefined // what it is about, when it is open for one document (documents.ts)
  // ask opens the confirm dialog, for a page the user looks at. Without it the page is one nobody sees: it is
  // never clicked, and what needs the user is refused there.
  ask?: AskFunction
  // The project it is about, by its root folder or its id: the picked one when left out, and null while it is not known.
  project?: string | null
  where?: string // changes when the frame goes to another window
}

// useFrameBridge serves the page of a frame: put frame on the iframe, and listen on its load. stopped is why its page
// did not start, when it did not, and again loads it once more. stop ends its page, for what it does. leave is for just
// before the place of the frame goes: its page finishes what it has begun.
export function useFrameBridge({ extension, key, id, panel, src, api, params, piece, face, document, ask, project: at, where = '' }: FrameSpec) {
  const name = (api && frameName(api.id)) ?? panel // among the extension's frames
  const { frame, frameNow, reload } = useFrameElement(src)
  const connection = useRef<Connection | null>(null)
  const data = useForgeData()
  const socket = useSocket()
  const store = useCommands()
  const prefs = usePrefsStore()
  const [project, there, projectAt, lookAgain, known, listed] = useFrameProject(at)
  const { latest, onProject } = useLatest(extension, project, there)
  const [stopped, setStopped] = useState<Stopped | null>(null)
  const why = useRef<Stopped | null>(null) // the same, as it is told
  const stoppedNow = useCallback(() => why.current, [])
  const broke = useCallback(
    (now: Stopped | null) => {
      why.current = now
      setStopped(now)
      didNotStart(key, name, now?.why ?? null)
    },
    [key, name],
  )
  useEffect(() => () => didNotStart(key, name, null), [key, name])
  const env = useMemo<FrameEnv>(
    () => ({
      key,
      id,
      panel,
      face,
      document,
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
      projects: listed,
      lookAgain,
      ask,
      host: () => connection.current?.host ?? null,
      socket,
      readOnly: () => latest.current.readOnly,
      onProject,
    }),
    [key, id, panel, face, document, data, socket, store, prefs, api, params, piece, latest, projectAt, listed, lookAgain, onProject, frameNow, ask],
  )
  const whole = useWholePage(src, reload, frameNow, connection, key, stoppedNow, broke)
  const pulse = usePulse(frameNow, connection, env, latest, src, stoppedNow, broke)
  const again = useCallback(() => (stoppedNow()?.gone ? pulse.bringBack() : whole.again()), [stoppedNow, pulse, whole])
  const changed = useCallback(() => {
    pulse.doubt()
    whole.again()
  }, [pulse, whole])
  const stop = useCallback(
    (why: string) => {
      const element = frameNow()
      if (!element || stoppedNow()) return
      report(key, 'script', 'script', `${nameOf(src)}: ${why}`)
      broke({ why, ended: true })
      whole.stop()
      element.src = 'about:blank'
    },
    [frameNow, stoppedNow, key, src, broke, whole],
  )
  const hello = useHello(frameNow, connection, key, name, env, latest, where, src, whole, pulse, broke, stop)
  const listen = useCallback(() => void (stoppedNow()?.ended || hello()), [hello, stoppedNow])
  const leave = useCallback(() => {
    const element = frameNow()
    const was = connection.current
    if (!element || !was || stoppedNow()) return
    const late = () =>
      toast.add({
        title: `${latest.current.entry?.name ?? id} has work that is not saved`,
        description: 'Its page stays open in the background for ten minutes, and may still save it. It ends with this window.',
        data: { lamp: 'hollow-amber' },
      })
    const page = store.key
    const place = api?.id ?? extensionPanelId(id, panel)
    if (!registry.get(place)) return // turned off or taken away, it ends with its panel: the app takes nothing from it any more
    const keep = (params: Record<string, unknown>) => (store.keepState(page, place, stateOf(params)), {})
    if (!lastMoment(element, was.host, late, { 'state.set': keep })) return
    connection.current = null
    was.leave()
  }, [frameNow, stoppedNow, latest, store, api, id, panel])
  useStrayPresses(
    frame,
    useCallback((press: PassedPress) => connection.current?.host.emit('press.passed', press), [connection]),
  )
  useThemeEvents(connection)
  useFrameEvents(connection, extension, changed)
  useRunEvents(connection, latest)
  useFileEvents(connection, latest)
  useActEvents(connection, latest)
  return { frame, connection, listen, stopped, stop, again, leave, within: known ? project : undefined }
}
