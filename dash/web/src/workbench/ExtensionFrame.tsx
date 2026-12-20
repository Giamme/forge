// An extension's panel page, in a sandboxed frame (Contract 2 of the extensions plan). The frame's origin
// is opaque: it reaches nothing of the app's, no cookie, no /app/ route, no storage, and its page comes
// from /ext/<id>/<key>/, whose key opens only that extension's files. It talks to the app over one
// MessagePort, sent with the hello when the page's kit asks for it (forge-kit.js posts {forge: 'ready',
// nonce} to its parent until it is answered); a new page, after a reload or a move to another window,
// asks with a new nonce and gets a new port, and the old one closes. Nothing secret goes in the hello,
// and nothing the frame sends on the window is read but that one request, and only from this frame.
// Calls on the port go to a BridgeHost (lib/bridge-host.ts): the broker decides what needs a permission,
// the workbench's methods (extension-methods.ts) do the rest. Theme, visibility, settings, project and
// selection changes go to the frame as events.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { FRAME_SANDBOX, helloFor, readyNonce } from '@/lib/bridge'
import type { ErrorKind } from '@/lib/bridge-api'
import { BridgeError, BridgeHost, type BrokerAnswer } from '@/lib/bridge-host'
import { frameTheme, watchTheme } from '@/lib/bridge-theme'
import { clearStatus } from '@/lib/extension-status'
import { useExtensions, type Extension } from '@/lib/extensions'
import { useForgeData } from '@/lib/live'
import { usePrefsStore } from '@/lib/prefs'
import { usePickedProject, useProjects } from '@/lib/projects'
import { useCommands } from './context'
import { frameMethods, helloParams, type FrameEnv, type FrameProject } from './extension-methods'
import type { ExtensionPanelDef } from './registry'

// The frames open now, per extension: its status item goes when the last one closes.
const openFrames = new Map<string, number>()

// The page's own refusals are reported once in a while, not at every call of a frame that loops.
const reported = new Map<string, number>()

function report(key: string, method: string, kind: ErrorKind, problem: string) {
  const at = `${key} ${method} ${kind}`
  const now = Date.now()
  if ((reported.get(at) ?? 0) > now - 5000) return
  reported.set(at, now)
  void fetch('/app/extensions/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ key, method, kind, problem }),
  }).catch(() => {})
}

async function broker(key: string, project: string, method: string, params: unknown, signal: AbortSignal): Promise<BrokerAnswer> {
  const response = await fetch('/app/extensions/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ key, project, method, params }),
    signal,
  })
  const answer = (await response.json().catch(() => null)) as (BrokerAnswer & { detail?: string }) | null
  if (!response.ok || !answer) throw new BridgeError('unavailable', answer?.detail ?? `the app answered ${response.status}`)
  return answer
}

// useFrameProject is the picked project, as the Projects panels pick it, and whether its folder is there.
function useFrameProject(): [FrameProject | null, boolean] {
  const [projects] = useProjects()
  const list = projects.value?.projects
  const [picked] = usePickedProject(list)
  const row = list?.find((p) => p.id === picked)
  const id = row?.id
  const name = row?.name
  const root = row?.root
  const project = useMemo(() => (id && name !== undefined && root ? { id, name, root } : null), [id, name, root])
  return [project, !!row?.exists]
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

export function ExtensionFrame({ def, src, api }: { def: ExtensionPanelDef; src: string; api: DockviewPanelApi }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const connection = useRef<{ host: BridgeHost; nonce: string } | null>(null)
  const listening = useRef(new Map<Window, (event: MessageEvent) => void>())
  const location = useLocation(api)
  const data = useForgeData()
  const store = useCommands()
  const prefs = usePrefsStore()
  const list = useExtensions()
  const key = def.extensionKey ?? ''
  const entry = list?.extensions?.find((e) => e.key === key)
  const [project, projectThere] = useFrameProject()

  // What the methods read is what this render saw last.
  const latest = useRef<{ entry?: Extension; project: FrameProject | null; there: boolean }>({ project: null, there: false })
  const projectListeners = useRef(new Set<() => void>())
  useEffect(() => {
    latest.current = { entry, project, there: projectThere }
  }, [entry, project, projectThere])
  useEffect(() => {
    for (const listener of [...projectListeners.current]) listener()
  }, [project])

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
      frame: () => frame.current,
      project: () => latest.current.project,
      onProject: (listener) => {
        projectListeners.current.add(listener)
        return () => projectListeners.current.delete(listener)
      },
    }),
    [key, def.extension, def.panel, data, store, prefs, api],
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

  // listen hears the kit's request for the hello in the window the frame is in: the app's, or a
  // popout's. A request is answered once: the same page asking again gets nothing new.
  const listen = useCallback(() => {
    const element = frame.current
    const view = element?.ownerDocument.defaultView
    if (!element || !view || listening.current.has(view)) return
    const receive = (event: MessageEvent) => {
      const target = element.contentWindow
      const nonce = readyNonce(event.data)
      if (!target || event.source !== target || !nonce || connection.current?.nonce === nonce) return
      connection.current?.host.close()
      const channel = new MessageChannel()
      const host = new BridgeHost(channel.port1, {
        key,
        broker: (method, params, signal) => {
          const now = latest.current
          return broker(key, now.there && now.project ? now.project.root : '', method, params, signal)
        },
        report: (method, kind, problem) => report(key, method, kind, problem),
        methods: frameMethods(env),
        // The user's click or key was in the frame: the page's activation is the frame's too (it reaches the
        // frame's parents), and the focus is in the frame, not somewhere else in the app.
        activated: () =>
          !!(navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive &&
          !!element.isConnected &&
          element.ownerDocument.activeElement === element,
      })
      connection.current = { host, nonce }
      target.postMessage(helloFor(helloParams(env), nonce), '*', [channel.port2])
    }
    view.addEventListener('message', receive)
    listening.current.set(view, receive)
  }, [key, env])

  // Dockview moves the frame into a popout's document after telling the panel it moved: look for a new
  // window now and then while mounted.
  useEffect(() => {
    const views = listening.current
    listen()
    const looking = window.setInterval(listen, 500)
    return () => {
      window.clearInterval(looking)
      for (const [view, receive] of views) view.removeEventListener('message', receive)
      views.clear()
    }
  }, [listen, location])

  useEffect(
    () => () => {
      connection.current?.host.close()
      connection.current = null
    },
    [],
  )

  // The events the frame gets unasked: the theme and whether it shows.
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
    const visibility = api.onDidVisibilityChange((event) => connection.current?.host.emit('visible.changed', { visible: event.isVisible }))
    return () => {
      cancelAnimationFrame(pending)
      stop()
      visibility.dispose()
    }
  }, [api])

  // settings.changed, after the user changed them.
  const settings = JSON.stringify(entry?.settings ?? {})
  const lastSettings = useRef(settings)
  useEffect(() => {
    if (settings === lastSettings.current) return
    lastSettings.current = settings
    connection.current?.host.emit('settings.changed', { settings: JSON.parse(settings) as unknown })
  }, [settings])

  // A save in the extension's folder (forge dash ext dev, or an edit in place) changes its hash: the
  // frame loads its page again, and the page asks for a new hello.
  const hash = entry?.hash
  const lastHash = useRef(hash)
  useEffect(() => {
    const was = lastHash.current
    if (!hash || hash === was) return
    lastHash.current = hash
    if (was && frame.current) frame.current.src = src
  }, [hash, src])

  const title = def.extensionName && def.extensionName !== def.title ? `${def.title}, ${def.extensionName}` : def.title
  return (
    <iframe
      ref={frame}
      data-slot="extension-frame"
      data-extension={def.extension}
      title={title}
      src={src}
      sandbox={FRAME_SANDBOX}
      allow=""
      referrerPolicy="no-referrer"
      onLoad={listen}
      className="block h-full w-full border-0 bg-transparent"
    />
  )
}
