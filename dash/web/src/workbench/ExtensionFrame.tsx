// An extension's panel page, in a sandboxed frame (Contract 2 of the extensions plan). The frame's origin
// is opaque: it reaches nothing of the app's, no cookie, no /app/ route, no storage, and its page comes
// from /ext/<id>/<key>/, whose key opens only that extension's files. It talks to the app over one
// MessagePort, sent with the hello when the page's kit asks for it (forge-kit.js posts {forge: 'ready',
// nonce} to its parent until it is answered); a new page, after a reload or a move to another window,
// asks with a new nonce and gets a new port, and the old one closes. Nothing secret goes in the hello, and nothing the frame sends on the window is
// read but that one request, and only from this frame.
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { answerUnavailable, FRAME_SANDBOX, helloFor, readyNonce } from '@/lib/bridge'
import type { ExtensionPanelDef } from './registry'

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
  const connection = useRef<{ port: MessagePort; nonce: string } | null>(null)
  const listening = useRef(new Map<Window, (event: MessageEvent) => void>())
  const location = useLocation(api)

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
      connection.current?.port.close()
      const channel = new MessageChannel()
      connection.current = { port: channel.port1, nonce }
      channel.port1.onmessage = (message) => answerUnavailable(channel.port1, message.data)
      target.postMessage(helloFor(def, nonce), '*', [channel.port2])
    }
    view.addEventListener('message', receive)
    listening.current.set(view, receive)
  }, [def])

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
      connection.current?.port.close()
      connection.current = null
    },
    [],
  )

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
