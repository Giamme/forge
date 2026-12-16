// Stand-ins for the app server in component tests: a WebSocket the test drives, a fetch that answers
// the app's endpoints from a table, and the page's providers around a component.
import type { ReactNode } from 'react'
import { vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { LiveProvider } from '@/lib/live'
import { PrefsProvider, PrefsStore } from '@/lib/prefs'
import { Socket } from '@/lib/socket'

export class FakeWebSocket {
  static all: FakeWebSocket[] = []
  readyState = 0
  sent: unknown[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  constructor(readonly url: string) {
    FakeWebSocket.all.push(this)
  }
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  close() {
    this.readyState = 3
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  deliver(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
  drop() {
    this.readyState = 3
    this.onclose?.()
  }
  static last(): FakeWebSocket {
    return FakeWebSocket.all[FakeWebSocket.all.length - 1]
  }
}

export function fakeSocket(): Socket {
  vi.stubGlobal('WebSocket', { OPEN: 1 })
  return new Socket('ws://127.0.0.1/app/ws', (url) => new FakeWebSocket(url) as unknown as WebSocket, [10], 0)
}

// stubFetch answers GET path from routes, and every write with {}; it returns the mock, whose calls
// are [path, init].
export function stubFetch(routes: Record<string, unknown> = {}) {
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method === 'GET' && !(path in routes)) return new Response('{"error":"not found"}', { status: 404 })
    return new Response(JSON.stringify(method === 'GET' ? routes[path] : {}), { status: 200 })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

export function Providers({ socket, prefs, children }: { socket: Socket; prefs: PrefsStore; children: ReactNode }) {
  return (
    <LiveProvider socket={socket}>
      <PrefsProvider store={prefs}>
        <TooltipProvider delay={0}>{children}</TooltipProvider>
      </PrefsProvider>
    </LiveProvider>
  )
}
