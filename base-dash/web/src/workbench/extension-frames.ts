// The frames of the extensions open in this window: panels, sections and background pages, each with its
// bridge. Through here the frames of one extension hear each other (bus.message, store.changed), a panel
// hears what it was opened with, and the app asks a background page (a live tool's call, the marks of a
// slot). One of the app's open pages runs the background pages; the others, in whichever browser, hear the
// frames and ask those pages through the app (lib/windows.ts).
import { ERRORS, type ErrorKind } from '@/lib/bridge-api'
import { BridgeError, type BridgeHost } from '@/lib/bridge-host'
import { hearWindows, tellWindows } from '@/lib/windows'

// BACKGROUND is the panel name of a background page.
export const BACKGROUND = 'background'

export interface OpenFrame {
  key: string // the extension's key
  panel: string // the panel's id in the extension, or BACKGROUND; <panel>:<key> for a document's tab (documents.ts)
  host: BridgeHost
}

const NAME = 'frames' // what the windows say here goes by

const frames = new Map<string, Set<OpenFrame>>()
const waiting = new Map<string, Set<(frame: OpenFrame | null) => void>>()
// The pages that did not start, by their place: why, and how to stop hearing the other windows, which may ask for one.
const stopped = new Map<string, { why: string; leave: () => void }>()

const place = (key: string, panel: string) => `${key}\n${panel}`

// joined counts a frame in once its page has its port; it answers the function that counts it out.
export function joined(frame: OpenFrame): () => void {
  const mine = frames.get(frame.key) ?? new Set<OpenFrame>()
  mine.add(frame)
  frames.set(frame.key, mine)
  const leave = hearWindows(NAME, heard)
  const at = place(frame.key, frame.panel)
  didNotStart(frame.key, frame.panel, null)
  for (const tell of [...(waiting.get(at) ?? [])]) tell(frame)
  // A background page that comes, or comes again after its files changed, has new things to say.
  if (frame.panel === BACKGROUND) tellApp(frame.key, 'pieces.changed', {})
  return () => {
    if (!mine.delete(frame)) return
    if (mine.size === 0) frames.delete(frame.key)
    leave()
  }
}

// didNotStart keeps why a page did not start, until it is loaded again (null): who waits for it hears that at once.
export function didNotStart(key: string, panel: string, why: string | null) {
  const at = place(key, panel)
  stopped.get(at)?.leave()
  stopped.delete(at)
  if (why === null) return
  stopped.set(at, { why, leave: hearWindows(NAME, heard) })
  for (const tell of [...(waiting.get(at) ?? [])]) tell(null)
}

// backgroundError is why an extension's background page answers nothing: it did not start, or is not open.
export function backgroundError(key: string): BridgeError {
  const found = stopped.get(place(key, BACKGROUND))
  return new BridgeError('unavailable', found ? `its background page did not start: ${found.why}` : 'its background page is not open')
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
  const reply = (answer: Omit<Answered, 'answer'>) => {
    if (tellWindows(NAME, { answer: ask, ...answer } satisfies Answered)) return
    tellWindows(NAME, { answer: ask, error: { kind: 'too_large', message: 'the answer is too large for another window' } } satisfies Answered)
  }
  if (!frame) {
    if (stopped.has(place(key, BACKGROUND))) reply({ error: { kind: 'unavailable', message: backgroundError(key).message } })
    return
  }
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
  tellWindows(NAME, { key, event, params } satisfies Said)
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
  tellWindows(NAME, { key, event, params, app: true } satisfies Said)
}

// appHears calls listener with what the extensions tell the app; it answers the function that stops it.
export function appHears(listener: Listener): () => void {
  listeners.add(listener)
  const leave = hearWindows(NAME, heard)
  return () => {
    listeners.delete(listener)
    leave()
  }
}

const openFrame = (key: string, panel: string) => [...(frames.get(key) ?? [])].find((f) => f.panel === panel)

// frameOf is the open frame of a panel (the first, when a page shows it more than once), waiting ms for
// one whose page still loads; null when none came, or its page did not start.
export function frameOf(key: string, panel: string, ms = 0): Promise<OpenFrame | null> {
  const found = openFrame(key, panel)
  const at = place(key, panel)
  if (found || ms <= 0 || stopped.has(at)) return Promise.resolve(found ?? null)
  return new Promise((resolve) => {
    const mine = waiting.get(at) ?? new Set<(frame: OpenFrame | null) => void>()
    const done = (frame: OpenFrame | null) => {
      clearTimeout(timer)
      mine.delete(done)
      if (mine.size === 0) waiting.delete(at)
      resolve(frame)
    }
    const timer = setTimeout(() => done(null), ms)
    mine.add(done)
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
  const leave = hearWindows(NAME, heard)
  const id = crypto.randomUUID()
  return new Promise<unknown>((resolve, reject) => {
    const nobody = setTimeout(() => reject(backgroundError(key)), Math.max(LOADING, timeout))
    asking.set(id, ({ result, error }) => {
      clearTimeout(nobody)
      if (error) reject(new BridgeError(error.kind in ERRORS ? (error.kind as ErrorKind) : 'unavailable', error.message))
      else resolve(result)
    })
    tellWindows(NAME, { ask: id, key, method, params, project, timeout } satisfies Asked)
    void frameOf(key, BACKGROUND, LOADING).then((frame) => {
      if (!asking.has(id) || (!frame && !stopped.has(place(key, BACKGROUND)))) return
      clearTimeout(nobody)
      if (frame) here(frame).then(resolve, reject)
      else reject(backgroundError(key))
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
