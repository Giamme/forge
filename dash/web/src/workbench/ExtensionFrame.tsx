// An extension's panel: its page in a sandboxed frame, served by frame-bridge.ts, which hears when the
// panel shows or hides and takes the focus when Tab comes to it. A page that is not there says why in its place
// (NotStarted.tsx).
import { useCallback, useEffect, useSyncExternalStore, type RefObject } from 'react'
import type { DockviewApi, DockviewPanelApi } from 'dockview-react'
import { useAsk } from '@/lib/ask'
import { allowOf, sandboxOf } from '@/lib/bridge'
import { clearStatus } from '@/lib/extension-status'
import { useExtensions } from '@/lib/extensions'
import { usePageAddress } from '@/lib/frame-names'
import { cn } from '@/lib/utils'
import { useCommands } from './context'
import { UNDRESSED, useFrameBridge } from './frame-bridge'
import { FOCUS_ENTER } from './frame-tab'
import { NotStarted } from './NotStarted'
import type { ExtensionPanelDef } from './registry'

// The frames open now, per extension: its status item goes when the last one closes.
const openFrames = new Map<string, number>()

function useLocation(api: DockviewPanelApi): string {
  return useSyncExternalStore(
    (changed) => {
      const subscription = api.onDidLocationChange(changed)
      return () => subscription.dispose()
    },
    () => api.location.type,
  )
}

// useKeysOnItsPage gives the page of an extension that is an app the keys once it shows, as any program has them that one
// opens: R draws a box right after one went to Design. Who went elsewhere meanwhile, or writes in a field, keeps them.
function useKeysOnItsPage(frame: RefObject<HTMLIFrameElement | null>, panel: string) {
  const store = useCommands()
  useEffect(() => {
    const element = frame.current
    if (!element || !store.appShown()?.tabs.includes(panel)) return
    const from = document.activeElement
    const take = () => {
      const at = document.activeElement
      if (at === document.body || (at === from && !at?.matches('input, textarea, select, [contenteditable]'))) element.focus({ preventScroll: true })
    }
    if (element.hasAttribute('data-dressed')) {
      take()
      return
    }
    const watch = new MutationObserver(() => {
      watch.disconnect()
      take()
    })
    watch.observe(element, { attributeFilter: ['data-dressed'] })
    return () => watch.disconnect()
  }, [frame, panel, store])
}

export function ExtensionFrame({ def, page, api, dock }: { def: ExtensionPanelDef; page: string; api: DockviewPanelApi; dock: DockviewApi }) {
  const key = def.extensionKey ?? ''
  const src = usePageAddress(def.host, page)
  const where = useLocation(api)
  const list = useExtensions()
  const extension = list?.extensions?.find((e) => e.key === key)
  // Read from the dock: a panel that came back with its layout has them there, and its own api says it has none
  // until the first change of them (dockview's getParameters).
  const params = useCallback(() => dock.getPanel(api.id)?.params, [dock, api])
  const { frame, connection, listen, stopped, again } = useFrameBridge({ extension, key, id: def.extension, panel: def.panel, src, api, params, ask: useAsk(), where })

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

  useKeysOnItsPage(frame, def.id)

  const title = def.extensionName && def.extensionName !== def.title ? `${def.title}, ${def.extensionName}` : def.title
  return (
    <div className="relative h-full">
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
        className={cn('block h-full w-full border-0 bg-transparent', UNDRESSED, stopped && 'invisible')}
      />
      {stopped && <NotStarted extension={key} name={def.title} stopped={stopped} again={again} />}
    </div>
  )
}
