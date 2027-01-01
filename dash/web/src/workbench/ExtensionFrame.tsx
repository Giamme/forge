// An extension's panel: its page in a sandboxed frame, served by frame-bridge.ts, which hears when the
// panel shows or hides and takes the focus when Tab comes to it. In the place of a page that is not there it says why
// (NotStarted.tsx), and of one that is about a project, while there is none, what is missing (WithoutProject.tsx).
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { DockviewApi, DockviewPanelApi } from 'dockview-react'
import { useAsk } from '@/lib/ask'
import { allowOf, sandboxOf } from '@/lib/bridge'
import { useThemeWords } from '@/lib/bridge-theme'
import { pageClosed, pageUsed } from '@/lib/extension-chats'
import { clearStatus } from '@/lib/extension-status'
import { useExtensions } from '@/lib/extensions'
import { intoFrame } from '@/lib/frame-focus'
import { usePageAddress } from '@/lib/frame-names'
import { cn } from '@/lib/utils'
import { useProjectInScope } from './context'
import { documentOf } from './documents'
import { UNDRESSED, useFrameBridge } from './frame-bridge'
import { frameThatFills } from './frame-size'
import { FOCUS_ENTER, PAGE_HERE } from './frame-tab'
import { NotStarted } from './NotStarted'
import { staysOut } from './out-of-sight'
import { onFindAsked } from './panel-find'
import { onPanelFocus } from './panel-focus'
import type { ExtensionPanelDef } from './registry'
import { WithoutProject } from './WithoutProject'

// The frames open now, per extension: its status item goes when the last one closes.
const openFrames = new Map<string, number>()

type Location = DockviewPanelApi['location']

function useLocation<T>(api: DockviewPanelApi, read: (at: Location) => T): T {
  return useSyncExternalStore(
    (changed) => {
      const subscription = api.onDidLocationChange(changed)
      return () => subscription.dispose()
    },
    () => read(api.location),
  )
}
const typeOf = ({ type }: Location) => type
// sideOf is the side of the window where a dock has it: the detail pane's is right.
const sideOf = (at: Location) => (at.type === 'edge' ? at.position : undefined)

// useDocumentTitle is what the tab of a document is called, which its page may change; other panels go by their own name.
function useDocumentTitle({ instances }: ExtensionPanelDef, api: DockviewPanelApi): string | undefined {
  const listen = useCallback(
    (changed: () => void) => {
      const subscription = instances ? api.onDidTitleChange(changed) : undefined
      return () => subscription?.dispose()
    },
    [instances, api],
  )
  return useSyncExternalStore(listen, () => (instances ? api.title : undefined))
}

export function ExtensionFrame({ def, page, api, dock }: { def: ExtensionPanelDef; page: string; api: DockviewPanelApi; dock: DockviewApi }) {
  const key = def.extensionKey ?? ''
  const src = usePageAddress(def.host, page)
  const where = useLocation(api, typeOf)
  const side = useLocation(api, sideOf)
  const list = useExtensions()
  const extension = list?.extensions?.find((e) => e.key === key)
  // Read from the dock: a panel that came back with its layout has them there, and its own api says it has none
  // until the first change of them (dockview's getParameters).
  const params = useCallback(() => dock.getPanel(api.id)?.params, [dock, api])
  const about = useCallback(() => documentOf({ id: api.id, params: params() }), [api, params])
  const named = useCallback(() => about()?.document, [about])
  // A document's page is about the project that the document is in, and a tab of a run's page, or of a project's, about that
  // one's, whichever is picked.
  const [project] = useState(() => (def.instances && about()?.project) || undefined)
  const scoped = useProjectInScope(def.instances ? undefined : def.scope)
  const own = def.instances ? { face: api.id, document: named, project } : { project: scoped }
  const { frame, connection, listen, stopped, stop, again, leave, within } = useFrameBridge({ extension, key, id: def.extension, panel: def.panel, src, api, params, ask: useAsk(), where, ...own })

  // Which of the extension's pages is in use: a chat with its agent is about that one.
  useEffect(() => {
    if (api.isActive) pageUsed(api.id)
    const active = api.onDidActiveChange(({ isActive }) => isActive && pageUsed(api.id))
    return () => {
      active.dispose()
      pageClosed(api.id)
    }
  }, [api])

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

  // The dock says so while the panel's element is still in the app's page: when it closes, and when another page comes.
  useEffect(() => {
    const removed = dock.onDidRemovePanel((panel) => panel.id === api.id && leave())
    return () => removed.dispose()
  }, [dock, api, leave])

  // The frame must not move in the page once it has loaded: see rendererOf.
  useEffect(() => {
    if (api.renderer !== 'always') api.setRenderer('always')
  }, [api])

  // A page behind another tab leaves the keys to what is in front.
  useEffect(() => {
    let inSight: (() => void) | undefined
    const visibility = api.onDidVisibilityChange(({ isVisible }) => {
      connection.current?.host.emit('visible.changed', { visible: isVisible })
      inSight?.()
      inSight = isVisible || !frame.current ? undefined : staysOut(frame.current, () => stop('it went on taking the keys while its panel was behind another one'))
    })
    return () => {
      visibility.dispose()
      inSight?.()
    }
  }, [api, connection, frame, stop])

  // Tab brought the focus into the frame (frame-tab.ts): its page puts it on its first or last control.
  useEffect(() => {
    const element = frame.current
    if (!element) return
    const entered = (event: Event) => connection.current?.host.emit('focus.entered', { from: (event as CustomEvent<{ from: string }>).detail.from })
    element.addEventListener(FOCUS_ENTER, entered)
    return () => element.removeEventListener(FOCUS_ENTER, entered)
  }, [frame, connection])

  // The keys go into its page: at the page's first word, or once it has loaded where it says none. In a window of its
  // own, where it loads anew, it has them at once, and again when they come to that window with nothing chosen in it:
  // a browser may give a new window the keys only after its page got them, and dockview gives them to the window alone.
  useEffect(() => {
    const element = frame.current
    if (!element) return
    let stop: (() => void) | undefined
    let own: Window | null = null
    // Once the window has told everybody of them: until then Chrome does not pass them on.
    const pass = () =>
      own?.setTimeout(() => {
        const doc = element.ownerDocument
        if (api.isActive && doc.activeElement === doc.body) intoFrame(element)
      })
    const follow = (next: Window | null) => {
      if (next === own) return
      own?.removeEventListener('focus', pass)
      own = next
      own?.addEventListener('focus', pass)
    }
    const here = () => {
      stop ??= onPanelFocus(api.id, () => intoFrame(element))
      const away = element.ownerDocument !== document
      follow(away ? element.ownerDocument.defaultView : null)
      if (away) intoFrame(element)
    }
    for (const name of [PAGE_HERE, 'load']) element.addEventListener(name, here)
    return () => {
      for (const name of [PAGE_HERE, 'load']) element.removeEventListener(name, here)
      follow(null)
      stop?.()
    }
  }, [api, frame])

  const without = !stopped && def.needs === 'project' && within !== undefined && (!within || !!within.missing)
  // The folder of the project that the page stays with. One that is off the list is known by its run alone.
  const stays = project ?? (def.scope && (within?.root ?? (def.scope === 'run' ? scoped : undefined)))
  const goesOn = useCallback((hadKeys: boolean) => void (hadKeys && setTimeout(() => intoFrame(frame.current))), [frame])

  // The search within the page asks its kit, which reads it. It has the keys first, for a search of its own to take them. A
  // page without the kit, or one that hangs, never answers. What the app says in the page's place it finds by itself.
  const shows = !stopped && !without
  useEffect(() => {
    if (!shows) return
    return onFindAsked(api.id, async (what) => {
      if (what.open) intoFrame(frame.current)
      return connection.current?.host.ask('page.find', what, { timeout: 1000 })
    })
  }, [api, connection, frame, shows])

  // Who goes from frame to frame hears first which document it is.
  const names = [useDocumentTitle(def, api), def.title, def.extensionName].filter((name, i, all) => name && all.indexOf(name) === i)
  return (
    <div className="relative h-full" data-dock={side}>
      <iframe
        ref={frame}
        data-slot="extension-frame"
        data-extension={def.extension}
        title={names.join(', ')}
        name={useThemeWords()}
        src={src}
        sandbox={sandboxOf(def.capabilities)}
        allow={allowOf(def.capabilities)}
        referrerPolicy="no-referrer"
        onLoad={listen}
        className={cn('block border-0 bg-transparent', frameThatFills(), UNDRESSED, (stopped || without) && 'invisible')}
      />
      {stopped && <NotStarted extension={key} name={def.title} stopped={stopped} again={again} />}
      {without && <WithoutProject def={def} project={within} of={stays ?? undefined} panel={own.face ?? def.id} onGone={goesOn} />}
    </div>
  )
}
