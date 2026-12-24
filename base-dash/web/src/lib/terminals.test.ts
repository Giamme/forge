import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { busyWith, MAX_FRAME, terminalLamp, TerminalStream, terminalStreamURL, turnSeconds, type StreamSink, type StreamState, type TerminalInfo } from './terminals'

// A socket the test drives: what the page sent (text as parsed JSON, bytes as arrays), and the app's
// side: hello, output, the other messages, a drop.
class Wire {
  static all: Wire[] = []
  readyState = 0
  binaryType = 'blob'
  sent: unknown[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  closed = false
  constructor(readonly url: string) {
    Wire.all.push(this)
  }
  send(data: string | Uint8Array) {
    if (this.readyState !== 1) throw new Error('send on a socket that is not open')
    this.sent.push(typeof data === 'string' ? JSON.parse(data) : [...data])
  }
  close() {
    this.closed = true
    this.readyState = 3
  }
  hello(offset = 0, more: { answered?: number; answer?: boolean; state?: string } = { answer: true }) {
    this.readyState = 1
    this.message({ type: 'hello', session: 't1', offset, ...more })
  }
  message(value: object) {
    this.onmessage?.({ data: JSON.stringify(value) })
  }
  output(text: string) {
    this.onmessage?.({ data: new TextEncoder().encode(text).buffer })
  }
  drop() {
    this.readyState = 3
    this.onclose?.()
  }
  // json is what the page sent as messages; bytes what it sent as input, joined.
  json() {
    return this.sent.filter((item) => !Array.isArray(item))
  }
  bytes(): string {
    return new TextDecoder().decode(new Uint8Array(this.sent.filter(Array.isArray).flat() as number[]))
  }
  static last(): Wire {
    return Wire.all[Wire.all.length - 1]
  }
}

// A sink that draws at once, or holds each write until the test says it is drawn. log has the
// writes and the answer switches in the order the terminal gets them.
function sink(drawAtOnce = true) {
  const log: string[] = []
  const written: string[] = []
  const held: (() => void)[] = []
  const states: StreamState[] = []
  const events: string[] = []
  const answers: boolean[] = []
  const decoder = new TextDecoder()
  const value: StreamSink = {
    write(data, done) {
      written.push(decoder.decode(data))
      log.push(decoder.decode(data))
      if (drawAtOnce) done()
      else held.push(done)
    },
    reset: (state) => events.push(state ? `reset ${state}` : 'reset'),
    exited: (code) => events.push(`exit ${code}`),
    closed: () => events.push('closed'),
    notice: (text) => events.push(`notice ${text}`),
    state: (state) => states.push(state),
    answer: (on) => {
      answers.push(on)
      log.push(on ? '[answering]' : '[not answering]')
    },
  }
  return { value, written, held, states, events, answers, log }
}

function stream(s = sink()) {
  const created = new TerminalStream('t1', s.value, (url) => new Wire(url) as unknown as WebSocket, [100, 200])
  return created
}

beforeEach(() => {
  Wire.all = []
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', { OPEN: 1 })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the stream URL', () => {
  it('is the page origin, wss behind https, from an offset', () => {
    expect(terminalStreamURL('t 1', 42, { protocol: 'http:', host: '127.0.0.1:7000' } as Location)).toBe('ws://127.0.0.1:7000/app/terminals/t%201/stream?from=42')
    expect(terminalStreamURL('t1', 0, { protocol: 'https:', host: 'localhost:7000' } as Location)).toBe('wss://localhost:7000/app/terminals/t1/stream?from=0')
  })
})

describe('a terminal stream', () => {
  it('opens once the app says hello, and draws the output that follows', () => {
    const s = sink()
    const terminal = stream(s)
    terminal.start()
    const wire = Wire.last()
    expect(wire.url).toContain('/app/terminals/t1/stream?from=0')
    expect(wire.binaryType).toBe('arraybuffer')
    expect(terminal.state).toBe('connecting')
    wire.output('too early') // before hello: not this socket's stream yet
    wire.hello(0)
    expect(terminal.state).toBe('open')
    wire.output('$ ')
    wire.output('ls\r\n')
    expect(s.written).toEqual(['$ ', 'ls\r\n'])
    expect(s.states).toEqual(['connecting', 'open'])
  })

  it('acknowledges output only once it is drawn', () => {
    const s = sink(false)
    const terminal = stream(s)
    terminal.start()
    const wire = Wire.last()
    wire.hello(0)
    wire.output('abc')
    wire.output('defg')
    expect(wire.json()).toEqual([])
    s.held[0]()
    expect(wire.json()).toEqual([{ type: 'ack', offset: 3 }])
    s.held[1]()
    expect(wire.json()).toEqual([
      { type: 'ack', offset: 3 },
      { type: 'ack', offset: 7 },
    ])
  })

  it('sends typing as bytes, in frames the app takes', () => {
    const terminal = stream()
    terminal.start()
    const wire = Wire.last()
    wire.hello(0)
    terminal.input('ls ✓\r')
    expect(wire.bytes()).toBe('ls ✓\r')
    terminal.input(new Uint8Array([0x1b, 0x5b, 0x4d]))
    expect(wire.sent.at(-1)).toEqual([0x1b, 0x5b, 0x4d])
    const paste = 'x'.repeat(MAX_FRAME * 2 + 10)
    wire.sent = []
    terminal.input(paste)
    expect(wire.sent.map((frame) => (frame as number[]).length)).toEqual([MAX_FRAME, MAX_FRAME, 10])
    terminal.input('')
    expect(wire.sent).toHaveLength(3)
  })

  it('keeps typing while it reconnects, up to a limit, and sends it once back', () => {
    const s = sink()
    const terminal = stream(s)
    terminal.start()
    Wire.last().hello(0)
    Wire.last().drop()
    expect(terminal.state).toBe('closed')
    terminal.input('echo hi\r')
    terminal.input('y'.repeat(70 << 10)) // past the 64 KiB that wait: dropped whole, not cut
    terminal.input('ls\r')
    expect(s.events).toEqual(['notice Not connected: that input was not sent'])
    vi.advanceTimersByTime(100)
    const wire = Wire.last()
    expect(Wire.all).toHaveLength(2)
    wire.hello(0)
    expect(wire.bytes() === 'echo hi\rls\r').toBe(true)
  })

  it('keeps the order of what is typed as it opens', () => {
    const terminal = stream()
    terminal.start()
    const wire = Wire.last()
    terminal.input('a')
    wire.readyState = 1 // open, and not greeted yet
    terminal.input('b')
    wire.hello(0)
    terminal.input('c')
    expect(wire.bytes()).toBe('abc')
  })

  it('says its size and how the page shows it, once each, and again to a new socket', () => {
    const terminal = stream()
    terminal.start()
    terminal.resize(100, 30) // before hello: kept for it
    const first = Wire.last()
    first.hello(0)
    terminal.resize(100, 30)
    terminal.resize(120, 40)
    terminal.see({ hidden: false, looked: true, held: true })
    terminal.see({ hidden: false, looked: true, held: true })
    terminal.see({ hidden: false, looked: true, held: false })
    expect(first.json()).toEqual([
      { type: 'resize', cols: 100, rows: 30 },
      { type: 'resize', cols: 120, rows: 40 },
      { type: 'visibility', hidden: false, looked: true, held: true },
      { type: 'resize', cols: 120, rows: 40 }, // another window may have given it another size
      { type: 'visibility', hidden: false, looked: true, held: false },
    ])
    first.drop()
    vi.advanceTimersByTime(100)
    const second = Wire.last()
    second.hello(0)
    expect(second.json()).toEqual([
      { type: 'resize', cols: 120, rows: 40 },
      { type: 'visibility', hidden: false, looked: true, held: false },
    ])
  })

  it('says nothing of its size where the page does not show it, for another window may', () => {
    const terminal = stream()
    terminal.start()
    terminal.see({ hidden: true, looked: false, held: false })
    terminal.resize(187, 1) // a drawer that is closed, or a tab of the browser behind another
    const wire = Wire.last()
    wire.hello(0)
    terminal.resize(114, 1)
    expect(wire.json()).toEqual([{ type: 'visibility', hidden: true, looked: false, held: false }])
    terminal.resize(114, 12)
    terminal.see({ hidden: false, looked: true, held: false })
    expect(wire.json().slice(1)).toEqual([
      { type: 'visibility', hidden: false, looked: true, held: false },
      { type: 'resize', cols: 114, rows: 12 },
    ])
  })

  it('comes back from where it was, with waits that grow', () => {
    const s = sink()
    const terminal = stream(s)
    terminal.start()
    const first = Wire.last()
    first.hello(0)
    first.output('hello\r\n')
    first.drop()
    vi.advanceTimersByTime(99)
    expect(Wire.all).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(Wire.last().url).toContain('?from=7')
    Wire.last().drop() // refused again: the next wait is longer
    vi.advanceTimersByTime(199)
    expect(Wire.all).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(Wire.all).toHaveLength(3)
    Wire.last().hello(7)
    Wire.last().output('again')
    expect(s.written).toEqual(['hello\r\n', 'again'])
    expect(s.events).toEqual([]) // nothing missed: no reset
    expect(s.states).toEqual(['connecting', 'open', 'closed', 'connecting', 'closed', 'connecting', 'open'])
  })

  it('starts afresh when the app no longer has what the page drew up to', () => {
    const s = sink()
    const terminal = stream(s)
    terminal.start()
    Wire.last().hello(0)
    Wire.last().output('0123456789')
    Wire.last().drop()
    vi.advanceTimersByTime(100)
    const wire = Wire.last()
    wire.hello(4096, { answer: true, state: '\x1b[?1049h' }) // the ring moved on while the page was away
    expect(s.events).toEqual(['reset \x1b[?1049h']) // and what the program had set before is told
    wire.output('ab')
    expect(wire.json()).toEqual([{ type: 'ack', offset: 4098 }])
  })

  it('clears the screen on a reset, and counts from there', () => {
    const s = sink()
    const terminal = stream(s)
    terminal.start()
    const wire = Wire.last()
    wire.hello(0)
    wire.output('lost')
    wire.message({ type: 'reset', offset: 100, state: '\x1b[?2004h' })
    wire.output('xy')
    expect(s.events).toEqual(['reset \x1b[?2004h'])
    expect(wire.json()).toEqual([
      { type: 'ack', offset: 4 },
      { type: 'ack', offset: 102 },
    ])
  })

  it('reports the exit and notices, and stops for good once the terminal is closed', () => {
    const s = sink()
    const terminal = stream(s)
    terminal.start()
    const wire = Wire.last()
    wire.hello(0)
    wire.message({ type: 'notice', detail: 'Output came too fast: part of it was skipped' })
    wire.message({ type: 'exit', code: 3 })
    wire.message({ type: 'closed' })
    wire.drop()
    vi.advanceTimersByTime(10_000)
    expect(Wire.all).toHaveLength(1)
    expect(s.events).toEqual(['notice Output came too fast: part of it was skipped', 'exit 3', 'closed'])
    expect(terminal.state).toBe('closed')
  })

  it('stops when the view goes, and a late message from the old socket does nothing', () => {
    const s = sink(false)
    const terminal = stream(s)
    terminal.start()
    const wire = Wire.last()
    wire.hello(0)
    wire.output('abc')
    terminal.stop()
    expect(wire.closed).toBe(true)
    s.held[0]() // drawn after the stop: no ack on a closed socket
    wire.output('late')
    wire.drop()
    vi.advanceTimersByTime(10_000)
    expect(Wire.all).toHaveLength(1)
    expect(s.written).toEqual(['abc'])
  })

  it('answers the questions in new output when it is the page that answers', () => {
    const s = sink()
    const terminal = stream(s)
    terminal.start()
    Wire.last().hello(0, { answered: 0, answer: true })
    Wire.last().output('\x1b[c')
    expect(s.log).toEqual(['[answering]', '\x1b[c'])
  })

  it('draws output other pages drew without answering it, and answers what follows', () => {
    const s = sink()
    const terminal = stream(s)
    terminal.start()
    const wire = Wire.last()
    wire.hello(0, { answered: 9, answer: true }) // a reload: the page before drew 9 bytes
    wire.output('vim\x1b[>c')
    wire.output('ab\x1b[6n') // 2 bytes of replay, then new output
    wire.output('\x1b[c')
    expect(s.log).toEqual(['[not answering]', 'vim\x1b[>c', 'ab', '[answering]', '\x1b[6n', '\x1b[c'])
    expect(wire.json().filter((message) => (message as { type: string }).type === 'ack').at(-1)).toEqual({ type: 'ack', offset: 16 })
  })

  it('leaves the answers to the page the app names, until it names this one', () => {
    const s = sink()
    const terminal = stream(s)
    terminal.start()
    const wire = Wire.last()
    wire.hello(0, { answered: 0, answer: false })
    wire.output('\x1b[c')
    wire.message({ type: 'answer', on: true })
    wire.output('\x1b[c')
    wire.message({ type: 'answer', on: false })
    expect(s.log).toEqual(['[not answering]', '\x1b[c', '[answering]', '\x1b[c', '[not answering]'])
  })

  it("does not acknowledge on a new socket what an old one sent", () => {
    const s = sink(false)
    const terminal = stream(s)
    terminal.start()
    const first = Wire.last()
    first.hello(0)
    first.output('abc')
    first.drop()
    vi.advanceTimersByTime(100)
    const second = Wire.last()
    second.hello(3)
    s.held[0]() // the old socket's output, drawn now
    expect(second.json()).toEqual([])
    second.output('d')
    s.held[1]()
    expect(second.json()).toEqual([{ type: 'ack', offset: 4 }])
  })
})

const session = (over: Partial<TerminalInfo> = {}): TerminalInfo => ({ id: 't', title: 'zsh', command: ['zsh'], dir: '/w', opener: 'you', cols: 80, rows: 24, pid: 1, started: '', running: true, attached: 0, ...over })

describe('what a terminal is at', () => {
  it('is said by its lamp: at work, waiting for the person, or neither', () => {
    expect(terminalLamp(session())).toEqual({ state: 'off', word: 'open' })
    expect(terminalLamp(session({ turn: 'work' }))).toEqual({ state: 'amber', word: 'at work' })
    expect(terminalLamp(session({ turn: 'asks' }))).toEqual({ state: 'hollow-red', word: 'asks you something' })
    // One that finished lights up until the person was in it.
    expect(terminalLamp(session({ turn: 'you', unseen: true }))).toEqual({ state: 'hollow-red', word: 'waits for you' })
    expect(terminalLamp(session({ turn: 'you' }))).toEqual({ state: 'off', word: 'waits for you' })
    expect(terminalLamp(session({ running: false, exit_code: 0, turn: 'work' }))).toEqual({ state: 'green', word: 'ended' })
    expect(terminalLamp(session({ running: false, exit_code: 3 }))).toEqual({ state: 'red', word: 'ended with exit 3' })
  })

  it('has been so for some time, while it runs', () => {
    const since = '2026-12-23T03:00:00Z'
    const now = Date.parse('2026-12-23T03:01:30Z')
    expect(turnSeconds(session({ turn: 'work', turn_since: since }), now)).toBe(90)
    expect(turnSeconds(session({ turn: 'work', turn_since: '2026-12-23T03:02:00Z' }), now)).toBe(0) // this machine's clock is behind
    expect(turnSeconds(session({ turn_since: since }), now)).toBeNull()
    expect(turnSeconds(session({ turn: 'work', turn_since: since, running: false }), now)).toBeNull()
  })

  it('is stopped by ending it: a harness, or what its shell runs, and nothing at a prompt', () => {
    expect(busyWith(session())).toBeNull()
    expect(busyWith(session({ runs: 'npm run dev' }))).toBe('npm run dev')
    expect(busyWith(session({ harness: 'claude' }))).toBe('claude')
    expect(busyWith(session({ harness: 'claude', running: false }))).toBeNull()
  })
})
