// The one websocket to the app (/app/ws, internal/server/hub.go). Live data comes on topics; the page
// subscribes to what it shows, and the server sends each topic's last event at once, so a page that
// reconnects is up to date without asking again.

import { openSocket } from './token'

export type SocketState = 'connecting' | 'open' | 'closed'
type Handler = (data: unknown) => void

interface Message {
  type: string
  topic?: string
  data?: unknown
}

// Waits between reconnects, in milliseconds; the last one repeats.
const DELAYS = [250, 500, 1000, 2000, 5000]

// How many characters of JSON a page can say to the others at once: the app reads messages of up to 1 MB
// (internal/server/hub.go), and a character takes three bytes at most.
export const MOST_SAID = 300_000

// How long a topic nobody reads stays subscribed: a component that re-subscribes at once (a re-render,
// a panel moving to another dock) finds the last event still there, and the server is not asked again.
const LINGER = 1000

// This page's own mark, for as long as it lives. The app knows by it whether a page that lost its connection is back, still at
// what it was at, or another one is there in its place (internal/server/hub.go).
const MARK = crypto.randomUUID()

export class Socket {
  state: SocketState = 'closed'
  hello: unknown = null // the app's first word on this connection: its version and build
  came: unknown = null // the same on the page's first connection: the app that the page came from

  private readonly url: string
  private readonly open: (url: string) => WebSocket
  private readonly delays: number[]
  private readonly linger: number
  private ws: WebSocket | null = null
  private topics = new Map<string, Set<Handler>>()
  private last = new Map<string, unknown>()
  private listeners = new Set<() => void>()
  private releasing = new Map<string, ReturnType<typeof setTimeout>>()
  private attempts = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private running = false
  private hidden = false

  constructor(url: string, open: (url: string) => WebSocket = openSocket, delays = DELAYS, linger = LINGER) {
    this.url = url
    this.open = open
    this.delays = delays
    this.linger = linger
  }

  start() {
    if (this.running) return
    this.running = true
    this.connect()
  }

  stop() {
    this.running = false
    clearTimeout(this.timer)
    for (const timer of this.releasing.values()) clearTimeout(timer)
    this.releasing.clear()
    const ws = this.ws
    this.ws = null
    ws?.close()
    this.setState('closed')
  }

  // subscribe calls handler with every event on topic, starting with the last one if there was one;
  // the function it returns unsubscribes. The topic stays subscribed for a moment after its last
  // handler goes (LINGER).
  subscribe(topic: string, handler: Handler): () => void {
    let handlers = this.topics.get(topic)
    if (!handlers) {
      handlers = new Set()
      this.topics.set(topic, handlers)
      this.send({ type: 'subscribe', topics: [topic] })
    }
    clearTimeout(this.releasing.get(topic))
    this.releasing.delete(topic)
    handlers.add(handler)
    if (this.last.has(topic)) handler(this.last.get(topic))
    const mine = handlers
    return () => {
      if (!mine.delete(handler) || mine.size > 0 || this.topics.get(topic) !== mine) return
      clearTimeout(this.releasing.get(topic))
      this.releasing.set(
        topic,
        setTimeout(() => {
          this.releasing.delete(topic)
          if (mine.size > 0 || this.topics.get(topic) !== mine) return
          this.topics.delete(topic)
          this.last.delete(topic)
          this.send({ type: 'unsubscribe', topics: [topic] })
        }, this.linger),
      )
    }
  }

  // lastEvent is the last event seen on topic, if any.
  lastEvent(topic: string): unknown {
    return this.last.get(topic)
  }

  // say hands data to the app's other pages that are subscribed to topic (lib/windows.ts); none is kept for pages
  // to come. It answers false when it cannot go out: nothing is connected, or it is too much.
  say(topic: string, data: unknown): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false
    const message = JSON.stringify({ type: 'say', topic, data })
    if (message.length > MOST_SAID + topic.length + 100) return false
    this.ws.send(message)
    return true
  }

  // resubscribe asks the server for topic's last event again, as a page that just subscribed gets it:
  // a stream topic's reader that missed a change starts again from the snapshot.
  resubscribe(topic: string) {
    if (!this.topics.has(topic)) return
    this.last.delete(topic)
    this.send({ type: 'unsubscribe', topics: [topic] })
    this.send({ type: 'subscribe', topics: [topic] })
  }

  // setHidden tells the server whether the page's tab is hidden: it reads forge's data less often
  // while every page is.
  setHidden(hidden: boolean) {
    if (this.hidden === hidden) return
    this.hidden = hidden
    this.send({ type: 'visibility', hidden })
  }

  // onChange is called when the connection's state changes; the function it returns stops that.
  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private connect() {
    this.setState('connecting')
    let ws: WebSocket
    try {
      ws = this.open(this.url)
    } catch {
      this.retry()
      return
    }
    this.ws = ws
    ws.onopen = () => {
      if (this.ws !== ws) return
      this.attempts = 0
      this.setState('open')
      // A new connection starts shown and with no topics: say what this page is and wants.
      if (this.hidden) this.send({ type: 'visibility', hidden: true })
      const topics = [...this.topics.keys()]
      if (topics.length) this.send({ type: 'subscribe', topics })
    }
    ws.onmessage = (event: MessageEvent) => {
      if (this.ws !== ws || typeof event.data !== 'string') return
      let message: Message
      try {
        message = JSON.parse(event.data) as Message
      } catch {
        return
      }
      if (message.type === 'hello') {
        this.hello = message.data ?? null
        this.came ??= this.hello
        this.notify()
      } else if (message.type === 'event' && message.topic) {
        const handlers = this.topics.get(message.topic)
        if (!handlers) return
        this.last.set(message.topic, message.data)
        for (const handler of [...handlers]) handler(message.data)
      } else if (message.type === 'said' && message.topic) {
        for (const handler of [...(this.topics.get(message.topic) ?? [])]) handler(message.data)
      }
    }
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.ws = null
      this.retry()
    }
  }

  private retry() {
    if (!this.running) return
    this.setState('closed')
    const delay = this.delays[Math.min(this.attempts, this.delays.length - 1)]
    this.attempts++
    this.timer = setTimeout(() => this.connect(), delay)
  }

  private send(message: { type: 'subscribe' | 'unsubscribe'; topics: string[] } | { type: 'visibility'; hidden: boolean }) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message))
  }

  private setState(state: SocketState) {
    if (this.state === state) return
    this.state = state
    this.notify()
  }

  private notify() {
    for (const listener of [...this.listeners]) listener()
  }
}

// The page's socket, to this server's /app/ws.
export function appSocketURL(location: Location = window.location): string {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/app/ws?page=${MARK}`
}
