// Stand-ins for the app server in component tests: a WebSocket the test drives, a fetch that answers
// the app's endpoints from a table, and the page's providers around a component.
import type { ReactNode } from 'react'
import { vi } from 'vitest'
import { CommandDialogProvider } from '@/components/command-dialog'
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

// A route's answer: a value (sent as JSON, 200), a Response, or a function of the request's body that
// returns either.
export type Answer = unknown

// stubFetch answers GET path from routes, a write from its "METHOD path" route, and any other write with
// {}; it returns the mock, whose calls are [path, init].
export function stubFetch(routes: Record<string, Answer> = {}) {
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const key = `${method} ${path}`
    if (key in routes) {
      const route = routes[key]
      const answer = typeof route === 'function' ? await (route as (body: unknown) => unknown)(init?.body ? JSON.parse(String(init.body)) : undefined) : route
      return answer instanceof Response ? answer : new Response(JSON.stringify(answer), { status: 200 })
    }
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
        <TooltipProvider delay={0}>
          <CommandDialogProvider>{children}</CommandDialogProvider>
        </TooltipProvider>
      </PrefsProvider>
    </LiveProvider>
  )
}
