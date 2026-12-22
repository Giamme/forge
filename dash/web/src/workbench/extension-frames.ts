// The frames of the extensions open in this window: panels, sections and background pages, each with its
// bridge. Through here the frames of one extension hear each other (bus.message, store.changed), a panel
// hears what it was opened with, and the app asks a background page (a live tool's call, the marks of a
// slot). One of the app's windows runs the background pages; the others hear the frames and ask those pages
// over a BroadcastChannel: only a page of the app's own origin can open one, and a frame's origin is opaque.
import { ERRORS, type ErrorKind } from '@/lib/bridge-api'
import { BridgeError, type BridgeHost } from '@/lib/bridge-host'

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
let open = 0 // the frames open, and what else needs the channel

const place = (key: string, panel: string) => `${key}\n${panel}`

// joined counts a frame in once its page has its port; it answers the function that counts it out.
export function joined(frame: OpenFrame): () => void {
  const mine = frames.get(frame.key) ?? new Set<OpenFrame>()
  mine.add(frame)
  frames.set(frame.key, mine)
  const leave = listening()
  const at = place(frame.key, frame.panel)
  for (const tell of [...(waiting.get(at) ?? [])]) tell(frame)
  // A background page that comes, or comes again after its files changed, has new things to say.
  if (frame.panel === BACKGROUND) tellApp(frame.key, 'pieces.changed', {})
  return () => {
    if (!mine.delete(frame)) return
    if (mine.size === 0) frames.delete(frame.key)
    leave()
  }
}

// What the windows say to each other: an event for an extension's frames or for the app itself, a question
// for the window that runs its background page, and the answer.
interface Said {
  key: string
  event: string
  params: unknown
  app?: boolean
}

interface Asked {
  ask: string // names the question
  key: string
  method: string
  params: unknown
  project: string
  timeout: number
}

interface Answered {
  answer: string
  result?: unknown
  error?: { kind: string; message: string }
}

// listening keeps the channel open until the function it answers is called.
function listening(): () => void {
  if (open++ === 0 && typeof BroadcastChannel === 'function') {
    channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = (event: MessageEvent) => heard(event.data)
  }
  let left = false
  return () => {
    if (left) return
    left = true
    if (--open > 0) return
    channel?.close()
    channel = null
  }
}

function heard(data: unknown) {
  const said = data as Partial<Said & Asked & Answered> | null
  if (typeof said?.answer === 'string') return asking.get(said.answer)?.(said as Answered)
  if (typeof said?.key !== 'string') return
  if (typeof said.event === 'string') return said.app ? tellListeners(said.key, said.event, said.params) : tellHere(said.key, said.event, said.params)
  if (typeof said.ask === 'string' && typeof said.method === 'string') answerWindow(said as Asked)
}

// answerWindow answers another window's question, when this one runs the background page it is for.
function answerWindow({ ask, key, method, params, project, timeout }: Asked) {
  const frame = openFrame(key, BACKGROUND)
  if (!frame) return
  const reply = (answer: Omit<Answered, 'answer'>) => channel?.postMessage({ answer: ask, ...answer } satisfies Answered)
  frame.host.ask(method, params, { timeout, scope: { project } }).then(
    (result) => reply({ result }),
    (error: unknown) => reply({ error: { kind: error instanceof BridgeError ? error.kind : 'unavailable', message: error instanceof Error ? error.message : String(error) } }),
  )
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

// ---- what an extension tells the app

type Listener = (key: string, event: string, params: unknown) => void
const listeners = new Set<Listener>()

function tellListeners(key: string, event: string, params: unknown) {
  for (const listener of [...listeners]) listener(key, event, params)
}

// tellApp says something of an extension's to the app itself, in every window.
export function tellApp(key: string, event: string, params: unknown) {
  tellListeners(key, event, params)
  channel?.postMessage({ key, event, params, app: true } satisfies Said)
}

// appHears calls listener with what the extensions tell the app; it answers the function that stops it.
export function appHears(listener: Listener): () => void {
  listeners.add(listener)
  const leave = listening()
  return () => {
    listeners.delete(listener)
    leave()
  }
}

const openFrame = (key: string, panel: string) => [...(frames.get(key) ?? [])].find((f) => f.panel === panel)

// frameOf is the open frame of a panel (the first, when a page shows it more than once), waiting ms for
// one whose page still loads; null when none came.
export function frameOf(key: string, panel: string, ms = 0): Promise<OpenFrame | null> {
  const found = openFrame(key, panel)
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

// ---- asking a background page

// The questions asked of other windows and not answered yet.
const asking = new Map<string, (answer: Answered) => void>()

// How long a question waits for a background page that is still loading.
const LOADING = 10_000

// askBackground asks an extension's background page something (REQUESTS of lib/bridge-api.ts), for one
// project, whichever of the app's windows runs the page.
export function askBackground(key: string, method: string, params: unknown, { project, timeout = 30_000 }: { project: string; timeout?: number }): Promise<unknown> {
  const here = (frame: OpenFrame) => frame.host.ask(method, params, { timeout, scope: { project } })
  const found = openFrame(key, BACKGROUND)
  if (found) return here(found)
  // Asked of the other windows, and of a page that opens in this one meanwhile.
  const leave = listening()
  const id = crypto.randomUUID()
  return new Promise<unknown>((resolve, reject) => {
    const nobody = setTimeout(() => reject(new BridgeError('unavailable', 'its background page is not open')), Math.max(LOADING, timeout))
    asking.set(id, ({ result, error }) => {
      clearTimeout(nobody)
      if (error) reject(new BridgeError(error.kind in ERRORS ? (error.kind as ErrorKind) : 'unavailable', error.message))
      else resolve(result)
    })
    channel?.postMessage({ ask: id, key, method, params, project, timeout } satisfies Asked)
    void frameOf(key, BACKGROUND, LOADING).then((frame) => {
      if (!frame || !asking.has(id)) return
      clearTimeout(nobody)
      here(frame).then(resolve, reject)
    })
  }).finally(() => {
    asking.delete(id)
    leave()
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

// contextOf is what the panel that opens now was opened with, and by whom, once.
export function contextOf(key: string, panel: string): Pick<Opened, 'context' | 'from'> | undefined {
  const at = place(key, panel)
  const found = opened.get(at)
  opened.delete(at)
  return found && Date.now() - found.at < KEPT ? { context: found.context, from: found.from } : undefined
}
