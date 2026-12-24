// What the app's open pages say to each other: its own window, a second one, a tab of another browser. It goes over the
// page's socket, and the app hands it to every other page that listens (internal/server/hub.go, "say"). A
// BroadcastChannel would reach the windows of one browser only. No page of an extension can say anything here: its frame
// has no socket.
import type { Socket } from './socket'

type Handler = (data: unknown) => void

interface Heard {
  handlers: Map<Handler, number> // how many times each was asked to be called: it is called once
  stop: (() => void) | null // unsubscribes at the socket; null while there is none
}

const heard = new Map<string, Heard>()
let socket: Socket | null = null

const topicOf = (name: string) => `windows/${name}`

function follow(name: string, one: Heard) {
  one.stop = socket?.subscribe(topicOf(name), (data) => [...one.handlers.keys()].forEach((handler) => handler(data))) ?? null
}

// talkOver gives what is said here the page's socket; it answers the function that takes it back.
export function talkOver(next: Socket): () => void {
  for (const one of heard.values()) one.stop?.()
  socket = next
  for (const [name, one] of heard) follow(name, one)
  return () => {
    if (socket !== next) return
    for (const one of heard.values()) {
      one.stop?.()
      one.stop = null
    }
    socket = null
  }
}

// tellWindows says something to the app's other pages. It answers false when it cannot be sent.
export function tellWindows(name: string, data: unknown): boolean {
  return socket?.say(topicOf(name), data) ?? false
}

// hearWindows calls handler with what the other pages say under a name, until every function that it answered for that
// handler was called.
export function hearWindows(name: string, handler: Handler): () => void {
  let one = heard.get(name)
  if (!one) {
    one = { handlers: new Map(), stop: null }
    heard.set(name, one)
    follow(name, one)
  }
  const { handlers } = one
  handlers.set(handler, (handlers.get(handler) ?? 0) + 1)
  const mine = one
  let left = false
  return () => {
    if (left) return
    left = true
    const more = (handlers.get(handler) ?? 1) - 1
    if (more > 0) handlers.set(handler, more)
    else handlers.delete(handler)
    if (handlers.size > 0) return
    heard.delete(name)
    mine.stop?.()
  }
}
