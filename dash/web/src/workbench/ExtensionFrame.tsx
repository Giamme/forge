// An extension's panel: its page in a sandboxed frame, served by frame-bridge.ts, which hears when the
// panel shows or hides and takes the focus when Tab comes to it. A page that cannot be had says so in its place.
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { DockviewApi, DockviewPanelApi } from 'dockview-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { useAsk } from '@/lib/ask'
import { allowOf, sandboxOf } from '@/lib/bridge'
import { clearStatus } from '@/lib/extension-status'
import { useExtensions } from '@/lib/extensions'
import { intoFrame } from '@/lib/frame-focus'
import { cn } from '@/lib/utils'
import { UNDRESSED, useFrameBridge } from './frame-bridge'
import { FOCUS_ENTER, PAGE_HERE } from './frame-tab'
import { onPanelFocus } from './panel-focus'
import type { ExtensionPanelDef } from './registry'
import type { PageLoss } from './whole-page'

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

export function ExtensionFrame({ def, src, api, dock }: { def: ExtensionPanelDef; src: string; api: DockviewPanelApi; dock: DockviewApi }) {
  const key = def.extensionKey ?? ''
  const where = useLocation(api)
  const list = useExtensions()
  const extension = list?.extensions?.find((e) => e.key === key)
  // Read from the dock: a panel that came back with its layout has them there, and its own api says it has none
  // until the first change of them (dockview's getParameters).
  const params = useCallback(() => dock.getPanel(api.id)?.params, [dock, api])
  const { frame, connection, listen, lost, again } = useFrameBridge({ extension, key, id: def.extension, panel: def.panel, src, api, params, ask: useAsk(), where })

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

  // The keys go into its page: at the page's first word, or once it has loaded where it says none. In a window of its
  // own, where it loads anew, it has them at once.
  useEffect(() => {
    const element = frame.current
    if (!element) return
    let stop: (() => void) | undefined
    const here = () => {
      stop ??= onPanelFocus(api.id, () => intoFrame(element))
      if (element.ownerDocument !== document) intoFrame(element)
    }
    for (const name of [PAGE_HERE, 'load']) element.addEventListener(name, here)
    return () => {
      for (const name of [PAGE_HERE, 'load']) element.removeEventListener(name, here)
      stop?.()
    }
  }, [api, frame])

  const title = def.extensionName && def.extensionName !== def.title ? `${def.title}, ${def.extensionName}` : def.title
  return (
    <>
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
        className={cn('block h-full w-full border-0 bg-transparent', UNDRESSED, lost && 'invisible')}
      />
      {lost && (
        <div data-slot="panel-error" className="absolute inset-0 overflow-auto">
          <Empty className="min-h-full">
            <EmptyIcon name="refresh" />
            <EmptyTitle>{def.title} did not load</EmptyTitle>
            <EmptyDescription>{whyNot(lost)}</EmptyDescription>
            <Button variant="outline" size="sm" onClick={again}>
              Try again
            </Button>
          </Empty>
        </div>
      )}
    </>
  )
}

function whyNot({ file, gone }: PageLoss) {
  if (!file) return gone ? 'The extension no longer has this page.' : 'Its page did not come.'
  const name = <span className="mono-code wrap-anywhere">{file}</span>
  return gone ? <>Its page asks for {name}, which is not in the extension’s folder.</> : <>{name} did not come, or a script that it imports.</>
}
