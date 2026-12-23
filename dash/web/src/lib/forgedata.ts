// forge's data for the page, kept once for every panel. The run list and each run a panel shows come
// live over the app's socket (internal/live): a topic's first message is the whole answer and later
// ones the changes to it, which are applied so that what did not change keeps its identity. A topic one comes back
// to starts from what it had last, until the app answers, so a page seen before shows at once. What a
// panel reads on demand (a task, an execution, its checks) goes through one cache, so two panels that
// ask for the same thing make one request, and there is never a second one beside it: a browser has six
// connections to the app, which a few slow answers, asked for again and again, would hold. So would the answers to
// what the pages asked that one has left, going down a list of runs: only the newest of those are waited for. What was
// asked while forge's data server was not there yet is asked again once it is. Every answer is checked against
// its shape (lib/forge.ts): what does not match is listed for the status bar, and a stand-in takes its
// place, so the panels go on (lib/shape.ts).
import { api, RequestError, type AppStatus } from './api'
import { applyOps, PatchError, share, type Op } from './patch'
import { OTHER, problemsOf, type Shape } from './shape'
import type { Socket } from './socket'

// Live is one answer as a panel sees it.
export interface Live<T> {
  value?: T
  error?: string // the run is gone ("not found"), or why the last read failed
  loading: boolean // nothing has come yet
}

// Mismatch: an answer, by its topic or path, that does not have the shape the app expects.
export interface Mismatch {
  source: string
  problems: string[]
}

// A stream message (internal/live.Message).
interface Message {
  seq: number
  at: number
  full?: unknown
  ops?: Op[]
  error?: string
}

function asMessage(data: unknown): Message | null {
  if (typeof data !== 'object' || data === null) return null
  const m = data as Record<string, unknown>
  if (typeof m.seq !== 'number' || typeof m.at !== 'number') return null
  if (m.ops !== undefined && !Array.isArray(m.ops)) return null
  if (m.error !== undefined && typeof m.error !== 'string') return null
  return m as unknown as Message
}

const LOADING: Live<never> = Object.freeze({ loading: true })
export const NOTHING: Live<never> = Object.freeze({ loading: false })

// What a panel says of an answer that is of another kind altogether.
const UNREADABLE = 'forge gave an answer this app cannot read'

interface Stream {
  shape: Shape<unknown>
  live: Live<unknown>
  raw?: unknown // the answer as it came: the changes apply to this one
  seq: number
  at?: number
  whole: boolean // has a whole answer that changes apply to
  asked: number // when it last asked for the whole answer again
  listeners: Set<() => void>
  stop: () => void // ends the socket subscription
  release?: ReturnType<typeof setTimeout>
}

interface Read {
  shape?: Shape<unknown>
  live: Live<unknown>
  raw?: unknown // the answer as it came
  version: unknown // what the answer in live was read for
  reading: unknown // what is being read now
  request?: AbortController // the one on its way
  again: boolean // somebody came back while it was: read once more after it
  asked: number // when it was asked, epoch ms
  followed: unknown // the version that a panel which follows it last read it for
  pending?: Promise<void> // until it ends, or the one that took its place
  lost: boolean // nobody was there to answer it: read again once somebody is
  more?: ReturnType<typeof setTimeout> // the answer was not whole yet: read again after a moment
  listeners: Set<() => void>
  left: boolean // the last panel that showed it is gone
  used: number
}

const NEVER = Symbol('never read')
const NONE = Symbol('not reading')

// How long a page waits before it asks again for an answer that was not whole yet.
const MORE = 1500

// How many answers nobody looks at any more are waited for all the same, for who comes back, and how long a panel has to
// come back before that is decided, in ms.
const LEFT = 2
const BACK = 250

// unfinished is whether forge answered before it had read everything (counting): the project list does not wait
// for the findings of hundreds of runs, and has them when it is asked again.
function unfinished(answer: unknown): boolean {
  return (answer as { counting?: unknown } | null | undefined)?.counting === true
}

// nobodyThere is whether a read failed because nobody was there to answer it: the app says 503 while forge's data
// server is not running and 502 when it went in the middle, and there is no answer at all while the app is away.
function nobodyThere(error: unknown): boolean {
  return error instanceof RequestError ? error.status === 502 || error.status === 503 : error instanceof TypeError
}

// isUp is whether the app's status says that forge's data server runs.
function isUp(status: unknown): boolean {
  return (status as Partial<AppStatus> | null | undefined)?.data_server?.state === 'up'
}

export interface ForgeDataOptions {
  get?: (path: string, signal: AbortSignal) => Promise<unknown>
  linger?: number // how long a topic nobody watches is kept, in ms
  last?: number // of how many topics, once let go, the last answer is kept
  keep?: number // how many answers nobody watches are kept for a panel that comes back
  now?: () => number
}

export class ForgeData {
  private readonly socket: Socket
  private readonly get: (path: string, signal: AbortSignal) => Promise<unknown>
  private readonly linger: number
  private readonly most: number
  private readonly keep: number
  private readonly now: () => number
  private streams = new Map<string, Stream>()
  private last = new Map<string, Live<unknown>>() // what topics nobody watches had last, the newest at the end
  private reads = new Map<string, Read>()
  private found = new Map<string, string[]>()
  private mismatchList: readonly Mismatch[] = []
  private mismatchListeners = new Set<() => void>()
  private uses = 0
  private follows = false // hears the app's status
  private up: unknown // the last status that said forge's data server runs

  constructor(socket: Socket, options: ForgeDataOptions = {}) {
    this.socket = socket
    this.get = options.get ?? ((path, signal) => api.get<unknown>(path, signal))
    this.linger = options.linger ?? 1000
    this.most = options.last ?? 12
    this.keep = options.keep ?? 64
    this.now = options.now ?? Date.now
  }

  // stream is a topic's answer as it stands.
  stream(topic: string): Live<unknown> {
    return this.streams.get(topic)?.live ?? this.last.get(topic) ?? LOADING
  }

  // answer is a topic's answer as forge gave it since it is watched, and undefined until it did: what the page had of
  // it the last time is for a panel to start from, not for one who acts on it.
  answer(topic: string): Live<unknown> | undefined {
    const stream = this.streams.get(topic)
    return stream?.at === undefined ? undefined : stream.live
  }

  // updatedAt is when the app last read the topic's data from forge, epoch ms.
  updatedAt(topic: string): number | undefined {
    return this.streams.get(topic)?.at
  }

  // watch subscribes to a stream topic: listener is called whenever its answer changes. The function it
  // returns ends that; the topic stays a moment for a panel that comes straight back.
  watch(topic: string, shape: Shape<unknown>, listener: () => void): () => void {
    let stream = this.streams.get(topic)
    if (!stream) {
      const created: Stream = { shape, live: this.last.get(topic) ?? LOADING, seq: 0, whole: false, asked: -Infinity, listeners: new Set(), stop: () => {} }
      this.streams.set(topic, created)
      this.last.delete(topic)
      created.stop = this.socket.subscribe(topic, (data) => this.receive(topic, created, data))
      stream = created
    }
    const mine = stream
    clearTimeout(mine.release)
    mine.listeners.add(listener)
    return () => {
      if (!mine.listeners.delete(listener) || mine.listeners.size > 0) return
      clearTimeout(mine.release)
      mine.release = setTimeout(() => {
        if (mine.listeners.size > 0 || this.streams.get(topic) !== mine) return
        this.streams.delete(topic)
        mine.stop()
        this.note(topic, [])
        this.keepLast(topic, mine.live)
      }, this.linger)
    }
  }

  private keepLast(topic: string, live: Live<unknown>) {
    if (live.value === undefined) return
    this.last.set(topic, live)
    for (const oldest of this.last.keys()) {
      if (this.last.size <= this.most) break
      this.last.delete(oldest)
    }
  }

  private receive(topic: string, stream: Stream, data: unknown) {
    const message = asMessage(data)
    if (!message) {
      this.note(topic, ['a message the app cannot read'])
      return
    }
    if (message.full !== undefined) {
      stream.whole = true
      this.settle(topic, stream, share(stream.raw, message.full), message)
    } else if (message.error !== undefined) {
      // The run is gone: what comes next, if it comes back, is a whole answer.
      stream.whole = false
      stream.seq = message.seq
      stream.at = message.at
      stream.raw = undefined
      if (stream.live.error !== message.error || stream.live.value !== undefined) {
        stream.live = { error: message.error, loading: false }
        this.note(topic, [])
        this.tell(stream.listeners)
      }
    } else if (stream.whole && message.seq === stream.seq + 1 && message.ops?.length) {
      let value: unknown
      try {
        value = applyOps(stream.raw, message.ops)
      } catch (error) {
        if (!(error instanceof PatchError)) throw error
        this.again(topic, stream)
        return
      }
      this.settle(topic, stream, value, message)
    } else if (stream.whole && message.seq === stream.seq && !message.ops?.length) {
      stream.at = message.at // nothing changed: the data is only newer
    } else {
      this.again(topic, stream) // a change was missed, or came before the whole answer
    }
  }

  private settle(topic: string, stream: Stream, value: unknown, message: Message) {
    stream.seq = message.seq
    stream.at = message.at
    if (value === stream.raw && !stream.live.loading && stream.live.error === undefined) return
    stream.raw = value
    stream.live = this.fit(topic, stream.shape, value, stream.live.value)
    this.tell(stream.listeners)
  }

  // fit is an answer as the panels get it: as it came, or, where it is not what the app expects, mended. before is the
  // one they have: what is the same in both keeps its identity.
  private fit(source: string, shape: Shape<unknown>, value: unknown, before: unknown): Live<unknown> {
    const problems = problemsOf(shape, value)
    this.note(source, problems)
    if (!problems.length) return { value, loading: false }
    const mended = shape.mend(value)
    return mended === OTHER ? { value: before, error: UNREADABLE, loading: false } : { value: share(before, mended), loading: false }
  }

  // again asks for the topic's whole answer, at most every two seconds.
  private again(topic: string, stream: Stream) {
    stream.whole = false
    const now = this.now()
    if (now - stream.asked < 2000) return
    stream.asked = now
    this.socket.resubscribe(topic)
  }

  // readState is what the cache has for path.
  readState(path: string): Live<unknown> {
    return this.reads.get(path)?.live ?? LOADING
  }

  // watchRead calls listener whenever the answer for path changes; the function it returns ends that.
  watchRead(path: string, listener: () => void): () => void {
    const read = this.entry(path)
    read.listeners.add(listener)
    read.left = false
    return () => {
      read.listeners.delete(listener)
      read.used = ++this.uses
      this.evict()
      if (read.listeners.size) return
      read.left = true
      if (read.request) setTimeout(() => this.letGo(), BACK)
    }
  }

  // read makes sure the answer for path is the one read for version, or on its way. A panel passes as
  // version what the answer depends on: the task's summary in its live run, say, which keeps its
  // identity until that task changes. Without a version an answer is read once; force reads it again. The
  // newest takes the place of the one on its way, whose answer is of something that changed since.
  // What it returns settles once that read ended, well or not (at once when there is nothing to read).
  read(path: string, shape: Shape<unknown>, version: unknown = undefined, force = false): Promise<void> {
    this.follow()
    const read = this.entry(path)
    read.shape = shape
    if (!force && read.reading === version) return read.pending ?? Promise.resolve()
    if (!force && read.reading === NONE && read.version === version) return Promise.resolve()
    read.request?.abort()
    const request = new AbortController()
    read.request = request
    if (!read.listeners.size) read.left = false // who asks without a panel waits for it
    read.reading = version
    read.again = false
    read.asked = this.now()
    const up = this.up
    const ended = (take: () => void) => {
      if (read.request !== request) return read.pending // of the one that took its place
      read.request = undefined
      read.reading = NONE
      read.version = version
      if (this.reads.get(path) !== read) return
      take()
      if (!read.again) return
      if (read.listeners.size) return this.read(path, shape, version, true)
      read.version = NEVER // a panel that comes later asks again
    }
    read.pending = this.get(path, request.signal).then(
      (answer) =>
        ended(() => {
          read.lost = false
          clearTimeout(read.more)
          if (unfinished(answer)) {
            read.version = NEVER // nobody may look at it by then: a panel that comes later asks again
            read.more = setTimeout(() => {
              if (read.listeners.size && read.reading === NONE && this.reads.get(path) === read) void this.read(path, shape, version, true)
            }, MORE)
          }
          const value = share(read.raw, answer)
          if (value === read.raw && read.live.error === undefined && !read.live.loading) return
          read.raw = value
          read.live = this.fit(path, shape, value, read.live.value)
          this.tell(read.listeners)
        }),
      (error: unknown) =>
        ended(() => {
          const message =
            error instanceof RequestError && error.status === 404
              ? 'not found'
              : error instanceof Error
                ? error.message
                : String(error)
          read.live = { value: read.live.value, error: message, loading: false }
          read.lost = nobodyThere(error)
          this.tell(read.listeners)
          // It may have come up between the question and this refusal: that was heard already then.
          if (this.up !== up) this.retry(path, read)
        }),
    )
    return read.pending
  }

  // keepUp reads path again for a panel that follows it, every so many ms and once version changed. All that follow one
  // answer share each read of it: one for the same version that is on its way, or was asked for less than half as long
  // ago, is theirs too. The four panels of a plan's page would else ask four times each time, and cut each other off.
  keepUp(path: string, shape: Shape<unknown>, version: unknown, every: number): Promise<void> {
    const read = this.entry(path)
    const young = read.reading !== NONE || (read.version !== NEVER && this.now() - read.asked < every / 2)
    if (read.pending && young && read.followed === version) return read.pending
    read.followed = version
    return this.read(path, shape, {}) // no read had that version: it goes to forge
  }

  // refresh reads path again, unless it was asked for at since (epoch ms) or later. The answer that it has stays until the
  // new one is there. One that is on its way comes first: where forge takes long, one who comes and goes would else never
  // see any. See lib/fresh.ts.
  refresh(path: string, since: number) {
    const read = this.reads.get(path)
    if (!read?.shape || read.asked >= since) return
    if (read.reading !== NONE) read.again = true
    else if (read.version !== NEVER) void this.read(path, read.shape, read.version, true) // else the next panel that shows it does
  }

  // follow hears when forge's data server runs. It starts after the app, by seconds on a slow computer, and starts
  // anew when forge is updated: a page that asks meanwhile is refused, and nothing else would make it ask again.
  private follow() {
    if (this.follows) return
    this.follows = true
    this.socket.subscribe('status', (status) => {
      if (!isUp(status)) return
      this.up = status
      for (const [path, read] of this.reads) this.retry(path, read)
    })
  }

  // retry asks again for what nobody was there to answer: now when a panel shows it, else when one does.
  private retry(path: string, read: Read) {
    if (!read.lost || !read.shape || read.reading !== NONE) return
    if (read.listeners.size) void this.read(path, read.shape, read.version, true)
    else read.version = NEVER
  }

  private entry(path: string): Read {
    let read = this.reads.get(path)
    if (!read) {
      read = { live: LOADING, version: NEVER, reading: NONE, followed: NEVER, again: false, asked: -Infinity, lost: false, listeners: new Set(), left: false, used: ++this.uses }
      this.reads.set(path, read)
    }
    return read
  }

  // letGo ends the questions whose answers nobody looks at any more, but for the newest. Who comes back asks again.
  private letGo() {
    const left = [...this.reads.values()].filter((read) => read.request && read.left).sort((a, b) => b.used - a.used)
    for (const read of left.slice(LEFT)) {
      read.request?.abort()
      read.request = undefined
      read.pending = undefined
      read.reading = NONE
      read.version = NEVER
    }
  }

  // evict drops the answers nobody watches, oldest first, past the number kept.
  private evict() {
    const idle = [...this.reads].filter(([, read]) => read.listeners.size === 0)
    if (idle.length <= this.keep) return
    idle.sort((a, b) => a[1].used - b[1].used)
    for (const [path, read] of idle.slice(0, idle.length - this.keep)) {
      read.request?.abort()
      this.reads.delete(path)
      this.note(path, [])
    }
  }

  mismatches(): readonly Mismatch[] {
    return this.mismatchList
  }

  watchMismatches(listener: () => void): () => void {
    this.mismatchListeners.add(listener)
    return () => this.mismatchListeners.delete(listener)
  }

  private note(source: string, problems: string[]) {
    const had = this.found.get(source)
    if (!problems.length && !had) return
    if (had && had.length === problems.length && had.every((p, i) => p === problems[i])) return
    if (problems.length) this.found.set(source, problems)
    else this.found.delete(source)
    this.mismatchList = [...this.found].map(([where, list]) => ({ source: where, problems: list }))
    this.tell(this.mismatchListeners)
  }

  private tell(listeners: Set<() => void>) {
    for (const listener of [...listeners]) listener()
  }
}
