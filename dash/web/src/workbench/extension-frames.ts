// The frames of the extensions open in this window: panels, sections and background pages, each with its
// bridge. Through here the frames of one extension hear each other (bus.message, store.changed), a panel
// hears what it was opened with, and the app asks a background page (a live tool's call, the marks of a
// slot). The app's other windows hear the first two as well, over a BroadcastChannel: only a page of the
// app's own origin can open one, and a frame's origin is opaque.
import type { BridgeHost } from '@/lib/bridge-host'

// BACKGROUND is the panel name of a background page.
export const BACKGROUND = 'background'

export interface OpenFrame {
  key: string // the extension's key
  panel: string // the panel's id in the extension, or BACKGROUND
  host: BridgeHost
}

const CHANNEL = 'forge-extension-frames'

const frames = new Map<string, Set<OpenFrame>>()
const waiting = new Map<string, Set<(frame: OpenFrame) => void>>()
let channel: BroadcastChannel | null = null
let open = 0

const place = (key: string, panel: string) => `${key}\n${panel}`

// joined counts a frame in once its page has its port; it answers the function that counts it out.
export function joined(frame: OpenFrame): () => void {
  const mine = frames.get(frame.key) ?? new Set<OpenFrame>()
  mine.add(frame)
  frames.set(frame.key, mine)
  if (open++ === 0) listen()
  const at = place(frame.key, frame.panel)
  for (const tell of [...(waiting.get(at) ?? [])]) tell(frame)
  return () => {
    if (!mine.delete(frame)) return
    if (mine.size === 0) frames.delete(frame.key)
    if (--open === 0) {
      channel?.close()
      channel = null
    }
  }
}

interface Said {
  key: string
  event: string
  params: unknown
}

function listen() {
  if (typeof BroadcastChannel !== 'function') return
  channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = (event: MessageEvent) => {
    const said = event.data as Partial<Said> | null
    if (typeof said?.key === 'string' && typeof said.event === 'string') tellHere(said.key, said.event, said.params)
  }
}

// tellHere sends an event to every frame of the extension in this window, but the one it comes from: what
// each window finds out for itself.
export function tellHere(key: string, event: string, params: unknown, except?: BridgeHost) {
  for (const frame of [...(frames.get(key) ?? [])]) if (frame.host !== except) frame.host.emit(event, params)
}

// tellFrames sends an event to every frame of the extension but the one it comes from, in this window
// and in the app's others.
export function tellFrames(key: string, event: string, params: unknown, except?: BridgeHost) {
  tellHere(key, event, params, except)
  try {
    channel?.postMessage({ key, event, params } satisfies Said)
  } catch {
    // Something no message can carry: the bridge took it as JSON, so this does not happen for a frame's.
  }
}

// frameOf is the open frame of a panel (the first, when a page shows it more than once), waiting ms for
// one whose page still loads; null when none came.
export function frameOf(key: string, panel: string, ms = 0): Promise<OpenFrame | null> {
  const found = [...(frames.get(key) ?? [])].find((f) => f.panel === panel)
  if (found || ms <= 0) return Promise.resolve(found ?? null)
  const at = place(key, panel)
  return new Promise((resolve) => {
    const mine = waiting.get(at) ?? new Set<(frame: OpenFrame) => void>()
    const done = (frame: OpenFrame | null) => {
      clearTimeout(timer)
      mine.delete(tell)
      if (mine.size === 0) waiting.delete(at)
      resolve(frame)
    }
    const tell = (frame: OpenFrame) => done(frame)
    const timer = setTimeout(() => done(null), ms)
    mine.add(tell)
    waiting.set(at, mine)
  })
}

// ---- what a panel was opened with

interface Opened {
  context: unknown
  from: string
  at: number
}

const opened = new Map<string, Opened>()
const KEPT = 30_000

// openedWith tells a panel what it is opened with: at once when it is open (opened), else in its hello,
// when it opens in the next half minute.
export function openedWith(key: string, panel: string, context: unknown, from: string) {
  const mine = [...(frames.get(key) ?? [])].filter((f) => f.panel === panel)
  if (mine.length) {
    for (const frame of mine) frame.host.emit('opened', { context, from })
    return
  }
  opened.set(place(key, panel), { context, from, at: Date.now() })
}

// contextOf is what the panel that opens now was opened with, once.
export function contextOf(key: string, panel: string): unknown {
  const at = place(key, panel)
  const found = opened.get(at)
  opened.delete(at)
  return found && Date.now() - found.at < KEPT ? found.context : undefined
}
