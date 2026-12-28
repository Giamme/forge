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

// The websocket of an extension's long call (lib/extension-broker.ts onSocket): the app answers on it what the
// request would have answered, so a test gives the one answer, 'POST /app/extensions/call', and finds the call
// among those of its fetch. Closing it ends the call, as it does in the app.
class CallSocket {
  static OPEN = 1
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  readonly #ended = new AbortController()
  constructor(readonly url: string) {
    if (!url.endsWith('/app/extensions/call')) throw new Error(`a websocket to ${url} in a test`)
    queueMicrotask(() => this.onopen?.())
  }
  send(call: string) {
    void fetch('/app/extensions/call', { method: 'POST', body: call, signal: this.#ended.signal }).then(
      async (answer) => this.onmessage?.({ data: JSON.stringify({ status: answer.status, body: await answer.json() }) }),
      () => this.onclose?.(),
    )
  }
  close() {
    this.#ended.abort()
  }
}

export function fakeSocket(): Socket {
  vi.stubGlobal('WebSocket', CallSocket)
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
  vi.stubGlobal('WebSocket', CallSocket)
  return fetch
}

// pngAnswer is an answer that is a picture. Its blob is jsdom's own, which jsdom's FileReader can read.
export const pngAnswer = (bytes: string) => Object.assign(new Response(null), { blob: async () => new Blob([bytes], { type: 'image/png' }) })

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
