// The app's terminals (internal/term): the list comes on the "terminals" topic; each terminal's bytes
// come on a websocket of its own (/app/terminals/<id>/stream, internal/server/terminals.go). The page
// says how much it has drawn, and the app never sends far beyond that: fast output slows the program,
// not the page.
//
// A program asks its terminal things (its colours, where the cursor is) and reads the answers as
// input, so one page answers: the app says which. A page that draws output again (a reload, another
// window) does not answer the questions in it: a page drew them before, and answered.
import { api } from './api'
import { openSocket } from './token'

export interface TerminalInfo {
  id: string
  title: string
  command: string[]
  dir: string
  harness?: string // the agent harness it runs, itself or in its shell now (codex, claude...)
  opener: string // "you": opened from a page
  cols: number
  rows: number
  pid: number
  started: string
  running: boolean
  ended?: string
  exit_code?: number
  attached: number // pages showing it
  name?: string // the person's own name for it
  nth?: number // tells it from the others with its title: 2, 3 and so on
  said?: string // the title its program gave its window, without the sign in front of it
  turn?: Turn
  turn_since?: string
  unseen?: boolean // it had something to say since the person was last in it
  runs?: string // the command its shell runs now, "npm run dev"
  folder?: string // where it is now, when it went elsewhere than dir
}

// Turn is whose turn it is, when its program says so or a command runs: it works, it did its part and waits
// for the person, or it stopped on a question.
export type Turn = 'work' | 'you' | 'asks'

// GET /app/terminals and the "terminals" topic.
export interface TerminalList {
  sessions: TerminalInfo[]
  max: number
  read_only: boolean
  blind?: boolean // nobody can tell here what a shell runs: on Windows
}

export interface OpenTerminal {
  command?: string[]
  dir?: string
  title?: string
  typed?: string // one line typed into the user's shell, not run (an extension's terminal.open)
  cols?: number
  rows?: number
}

// The shell a terminal runs when it is opened with no command (term.Shells): the setting holds its
// path; none, or a shell that is gone, is the user's own.
export const SHELL_KEY = 'terminal.shell'

export interface Shell {
  path: string
  name: string
  command: string[]
  default?: boolean // the user's own shell
}

export function listShells(): Promise<{ shells: Shell[] }> {
  return api.get<{ shells: Shell[] }>('/app/terminals/shells')
}

export function openTerminal(request: OpenTerminal = {}): Promise<TerminalInfo> {
  return api.post<TerminalInfo>('/app/terminals', request)
}

export function closeTerminal(id: string): Promise<unknown> {
  return api.delete(`/app/terminals/${encodeURIComponent(id)}`)
}

// renameTerminal gives a terminal the person's own name; '' takes it back.
export function renameTerminal(id: string, name: string): Promise<TerminalInfo> {
  return api.post<TerminalInfo>(`/app/terminals/${encodeURIComponent(id)}/name`, { name })
}

// Terminals this page opened that the app's list does not have yet: a tile shows one at once. Once the
// list has had a terminal, only the list says whether it is still there.
const opened = new Map<string, TerminalInfo>()

export function noteOpened(info: TerminalInfo) {
  opened.set(info.id, info)
}

// sessionOf is a terminal as the list has it, or as it was opened here while the list has not.
export function sessionOf(list: TerminalList | undefined, id: string): TerminalInfo | undefined {
  const listed = list?.sessions.find((session) => session.id === id)
  if (listed) {
    opened.delete(id)
    return listed
  }
  return opened.get(id)
}

// busyWith is what ending a terminal would stop: the harness in it, or the command its shell runs. A shell
// that waits at its prompt stops nothing.
export function busyWith(session: TerminalInfo): string | null {
  return session.running ? (session.harness ?? session.runs ?? null) : null
}

// terminalLamp is a terminal's lamp and its word: lit while its program works, hollow red while it waits for
// the person and they were not in it since, or asks them something; unlit else, until it ends.
export function terminalLamp(session: Pick<TerminalInfo, 'running' | 'exit_code' | 'turn' | 'unseen'>): { state: 'off' | 'amber' | 'hollow-red' | 'green' | 'red'; word: string } {
  if (!session.running) return session.exit_code === 0 ? { state: 'green', word: 'ended' } : { state: 'red', word: `ended with exit ${session.exit_code ?? '?'}` }
  if (session.turn === 'work') return { state: 'amber', word: 'at work' }
  if (session.turn === 'asks') return { state: 'hollow-red', word: 'asks you something' }
  if (session.turn === 'you') return { state: session.unseen ? 'hollow-red' : 'off', word: 'waits for you' }
  return { state: 'off', word: 'open' }
}

// waitsForYou says whether a terminal waits for the person, as its lamp shows it.
export function waitsForYou(session: Pick<TerminalInfo, 'running' | 'exit_code' | 'turn' | 'unseen'>): boolean {
  return terminalLamp(session).state === 'hollow-red'
}

// turnSeconds is how long it has been whose turn it is, or null when nobody's is told.
export function turnSeconds(session: Pick<TerminalInfo, 'running' | 'turn' | 'turn_since'>, now: number): number | null {
  const since = session.running && session.turn ? Date.parse(session.turn_since ?? '') : NaN
  return Number.isFinite(since) ? Math.max(0, (now - since) / 1000) : null
}

// showTerminal asks the Terminals panel to show a terminal and to give it the keys (not with keys: false): another
// panel opened it, or lists it. The panel takes the request once it is open and the terminal is on its list.
const SHOW = 'forge:show-terminal'

export interface WantedTerminal {
  id: string
  keys: boolean
}

let wanted: WantedTerminal | null = null

export function showTerminal(id: string, keys = true) {
  wanted = { id, keys }
  window.dispatchEvent(new CustomEvent(SHOW, { detail: wanted }))
}

// wantedTerminal is the terminal last asked for and not shown yet.
export function wantedTerminal(): WantedTerminal | null {
  return wanted
}

export function terminalShown(id: string) {
  if (wanted?.id === id) wanted = null
}

export function onShowTerminal(listener: (asked: WantedTerminal) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<WantedTerminal>).detail)
  window.addEventListener(SHOW, handle)
  return () => window.removeEventListener(SHOW, handle)
}

// The most input one message carries (term.MaxFrame).
export const MAX_FRAME = 32 << 10
// How much input waits for a socket that is reconnecting; past it, typing is dropped.
const MAX_PENDING = 64 << 10
// Waits between reconnects, in milliseconds; the last one repeats.
const DELAYS = [250, 500, 1000, 2000, 5000]

export type StreamState = 'connecting' | 'open' | 'closed'

// Bytes the page owns (a socket sends no view of shared memory).
export type Bytes = Uint8Array<ArrayBuffer>

// What a stream does with what the app sends: a terminal view (panels/terminal-view.tsx).
export interface StreamSink {
  // write draws output; done is called once it is drawn, and only then is it acknowledged.
  write(data: Uint8Array, done: () => void): void
  // reset clears the screen: the output that follows starts afresh. state comes before it: what the program had
  // set in its terminal by then.
  reset(state: string): void
  exited(code: number): void
  // closed: the terminal was closed, here or elsewhere; nothing follows.
  closed(): void
  notice(text: string): void
  state(state: StreamState): void
  // answer: from the output written so far on, the terminal answers the program's questions, or not; and that
  // output is what the program says now, or has been drawn before.
  answer(on: boolean, live: boolean): void
}

// Sight is how the page shows a terminal: not at all, where the person sees it (its window is the one in front),
// and with their keys. A hidden page never slows the program; what a terminal has to say is told to a person who
// does not see it.
export interface Sight {
  hidden: boolean
  looked: boolean
  held: boolean
}

interface Message {
  type: string
  offset?: number
  state?: string
  code?: number
  detail?: string
  answered?: number
  answer?: boolean
  on?: boolean
}

export function terminalStreamURL(id: string, from: number, location: Location = window.location): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${location.host}/app/terminals/${encodeURIComponent(id)}/stream?from=${from}`
}

export class TerminalStream {
  state: StreamState = 'closed'

  private readonly id: string
  private readonly sink: StreamSink
  private readonly open: (url: string) => WebSocket
  private readonly delays: number[]
  private ws: WebSocket | null = null
  private running = false
  private ended = false // the terminal was closed: no reconnect
  private attempts = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  // Offsets in the terminal's output: received is what came (and went to the sink to draw), drawn
  // what the sink has drawn. A new socket asks for the output from received on.
  private received = 0
  private drawn = 0
  private sight: Sight = { hidden: false, looked: false, held: false }
  // The page answers the program's questions when the app says so (answerer), in the output from
  // replayed on: other pages drew what came before and answered it.
  private answerer = false
  private replayed = 0
  private answering: string | null = null // as the sink was last told
  private size: { cols: number; rows: number } | null = null
  private pending: Bytes[] = []
  private pendingBytes = 0
  private readonly encoder = new TextEncoder()

  constructor(id: string, sink: StreamSink, open: (url: string) => WebSocket = openSocket, delays = DELAYS) {
    this.id = id
    this.sink = sink
    this.open = open
    this.delays = delays
  }

  start() {
    if (this.running) return
    this.running = true
    this.connect()
  }

  stop() {
    this.running = false
    clearTimeout(this.timer)
    const ws = this.ws
    this.ws = null
    ws?.close()
    this.setState('closed')
  }

  // input sends what the user typed or pasted: text, or bytes (a mouse report). While the socket is
  // down it waits for the next one, whole or not at all: half a paste could run the wrong command.
  input(data: string | Bytes) {
    const bytes = typeof data === 'string' ? this.encoder.encode(data) : data
    if (bytes.length === 0) return
    if (this.isOpen() && !this.pending.length) {
      this.sendBytes(bytes)
    } else if (this.pendingBytes + bytes.length <= MAX_PENDING) {
      this.pending.push(bytes.slice())
      this.pendingBytes += bytes.length
    } else {
      this.sink.notice('Not connected: that input was not sent')
    }
  }

  resize(cols: number, rows: number) {
    if (this.size?.cols === cols && this.size?.rows === rows) return
    this.size = { cols, rows }
    this.tellSize()
  }

  // see says how the page shows the terminal now. One shown in two windows has the size of the one that the person
  // types in.
  see(sight: Sight) {
    if (this.sight.hidden === sight.hidden && this.sight.looked === sight.looked && this.sight.held === sight.held) return
    const taken = sight.held && !this.sight.held
    const shown = this.sight.hidden && !sight.hidden
    this.sight = { ...sight }
    this.send({ type: 'visibility', ...this.sight })
    if (taken || shown) this.tellSize()
  }

  // tellSize says what size the terminal has here. A page that does not show it says nothing: another window may.
  private tellSize() {
    if (this.size && !this.sight.hidden) this.send({ type: 'resize', ...this.size })
  }

  private isOpen(): boolean {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN
  }

  private send(message: object) {
    if (this.isOpen()) this.ws!.send(JSON.stringify(message))
  }

  private sendBytes(bytes: Bytes) {
    for (let at = 0; at < bytes.length; at += MAX_FRAME) this.ws!.send(bytes.subarray(at, at + MAX_FRAME))
  }

  private connect() {
    this.setState('connecting')
    let ws: WebSocket
    try {
      ws = this.open(terminalStreamURL(this.id, this.received))
    } catch {
      this.retry()
      return
    }
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    let hello = false
    ws.onmessage = (event: MessageEvent) => {
      if (this.ws !== ws) return
      if (typeof event.data !== 'string') {
        if (hello) this.output(new Uint8Array(event.data as ArrayBuffer) as Bytes)
        return
      }
      let message: Message
      try {
        message = JSON.parse(event.data) as Message
      } catch {
        return
      }
      switch (message.type) {
        case 'hello':
          hello = true
          this.attempts = 0
          this.started(message.offset ?? 0, message.state ?? '', message.answered ?? 0, message.answer ?? false)
          break
        case 'answer':
          this.answerer = message.on ?? false
          this.tellAnswering()
          break
        case 'reset':
          this.restart(message.offset ?? 0, message.state ?? '')
          break
        case 'exit':
          this.sink.exited(message.code ?? 0)
          break
        case 'notice':
          this.sink.notice(message.detail ?? '')
          break
        case 'closed':
          this.ended = true
          this.sink.closed()
          break
      }
    }
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.ws = null
      if (this.ended) {
        this.running = false
        this.setState('closed')
        return
      }
      this.retry()
    }
  }

  // started: the socket is up, and its output starts at offset.
  private started(offset: number, state: string, answered: number, answer: boolean) {
    if (offset !== this.received) this.restart(offset, state)
    this.answerer = answer
    this.replayed = answered
    this.tellAnswering()
    this.setState('open')
    // A new socket knows nothing of this page: its size, whether it shows the terminal, what waited.
    this.tellSize()
    if (this.sight.hidden || this.sight.looked) this.send({ type: 'visibility', ...this.sight })
    const pending = this.pending
    this.pending = []
    this.pendingBytes = 0
    for (const bytes of pending) this.sendBytes(bytes)
  }

  // restart: what the page had is not what follows; it clears its screen and goes on from offset.
  private restart(offset: number, state: string) {
    this.sink.reset(state)
    this.received = offset
    this.drawn = offset
    this.tellAnswering()
  }

  private output(data: Bytes) {
    // Output that crosses the end of the replay: the part before it is drawn without answers.
    if (this.received < this.replayed && this.received + data.length > this.replayed) {
      const cut = this.replayed - this.received
      this.draw(data.subarray(0, cut))
      this.tellAnswering()
      data = data.subarray(cut)
    }
    this.draw(data)
    this.tellAnswering()
  }

  private draw(data: Bytes) {
    this.received += data.length
    const end = this.received
    const ws = this.ws
    this.sink.write(data, () => {
      if (end <= this.drawn) return
      this.drawn = end
      if (this.ws === ws) this.send({ type: 'ack', offset: end })
    })
  }

  private tellAnswering() {
    const live = this.received >= this.replayed
    const on = this.answerer && live
    if (this.answering === `${on} ${live}`) return
    this.answering = `${on} ${live}`
    this.sink.answer(on, live)
  }

  private retry() {
    if (!this.running) return
    this.setState('closed')
    const delay = this.delays[Math.min(this.attempts, this.delays.length - 1)]
    this.attempts++
    this.timer = setTimeout(() => this.connect(), delay)
  }

  private setState(state: StreamState) {
    if (this.state === state) return
    this.state = state
    this.sink.state(state)
  }
}

// The terminal settings (Settings in the header): the font size in pixels, how many lines a terminal
// keeps above its screen, and whether a screen reader is told what it prints (xterm.js's screen
// reader mode, off by default: it keeps a copy of the screen in the page for the reader).
export const FONT_SIZE_KEY = 'terminal.font-size'
export const SCROLLBACK_KEY = 'terminal.scrollback'
export const SCREEN_READER_KEY = 'terminal.screen-reader'
export const isScreenReader = (value: unknown): value is boolean => typeof value === 'boolean'
export const FONT_SIZES = [11, 12, 13, 14, 16] as const
export const SCROLLBACKS = [1000, 5000, 10000, 50000] as const
export const DEFAULT_FONT_SIZE = 12 // the component library's terminal: mono 12px
export const DEFAULT_SCROLLBACK = 5000

export function isFontSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 9 && value <= 24
}

export function isScrollback(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 100000
}
