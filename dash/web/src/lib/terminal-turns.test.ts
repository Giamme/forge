// The terminals of a window share its time (terminal-turns.ts). The window here is a pretended one: to read a piece of
// output and to draw a terminal take the time that a test says, on a clock of its own.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TerminalTurns, type Writer } from './terminal-turns'

const FRAME = 1000 / 60

class Page {
  now = 0
  frames: number[] = [] // the milliseconds of work in each frame
  private work = 0
  private asked = new Map<number, () => void>()
  private timers: { at: number; id: number; run: () => void }[] = []
  private posted: (() => void)[] = []
  private ids = 0
  private changed = new Set<Terminal>()
  drawing = true

  constructor() {
    vi.stubGlobal('performance', { now: () => this.now })
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      this.asked.set(++this.ids, run)
      return this.ids
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => this.asked.delete(id))
    vi.stubGlobal('setTimeout', (run: () => void, ms = 0) => {
      this.timers.push({ at: this.now + ms, id: ++this.ids, run })
      return this.ids
    })
    vi.stubGlobal('clearTimeout', (id: number) => (this.timers = this.timers.filter((timer) => timer.id !== id)))
    const post = (run: () => void) => this.posted.push(run)
    vi.stubGlobal(
      'MessageChannel',
      class {
        port1 = { onmessage: null as (() => void) | null, close() {} }
        port2 = { postMessage: () => post(() => this.port1.onmessage?.()) }
      },
    )
  }

  busy(ms: number) {
    this.now += ms
    this.work += ms
  }

  // go lets time pass: timers as they come due, and a frame every 16.7 ms unless the page is busy for longer.
  go(ms: number) {
    const end = this.now + ms
    let frame = this.now + FRAME
    while (this.now < end) {
      const due = this.timers.filter(({ at }) => at <= this.now).sort((a, b) => a.at - b.at || a.id - b.id)[0]
      if (this.now >= frame && this.drawing) {
        const asked = [...this.asked.values()]
        this.asked.clear()
        for (const run of asked) run()
        for (const terminal of this.changed) this.busy(terminal.draw)
        this.changed.clear()
        this.frames.push(this.work)
        this.work = 0
        frame = Math.max(this.now, frame + FRAME)
        for (const run of this.posted.splice(0)) run()
      } else if (due) {
        this.timers.splice(this.timers.indexOf(due), 1)
        due.run()
      } else this.now = Math.min(end, this.drawing ? frame : Infinity, ...this.timers.map(({ at }) => at))
    }
  }

  drew(terminal: Terminal) {
    this.changed.add(terminal)
  }
}

// Terminal reads as xterm.js does: in timers of its own, twelve milliseconds at a time.
class Terminal implements Writer {
  said: string[] = []
  done = 0
  private waiting: { data: string; done?: () => void }[] = []
  readonly page: Page
  readonly read: number // ms for 1,000 characters
  readonly draw: number

  constructor(page: Page, { read = 0.1, draw = 1 } = {}) {
    this.page = page
    this.read = read
    this.draw = draw
  }

  write(data: Uint8Array | string, done?: () => void) {
    if (this.waiting.push({ data: String(data), done }) === 1) setTimeout(() => this.parse())
  }

  private parse() {
    const from = this.page.now
    while (this.waiting.length > 0 && this.page.now - from < 12) {
      const { data, done } = this.waiting[0]
      this.page.busy((data.length / 1000) * this.read)
      this.said.push(data)
      this.done += data.length
      this.page.drew(this)
      done?.()
      this.waiting.shift()
    }
    if (this.waiting.length > 0) setTimeout(() => this.parse())
  }
}

let page: Page
beforeEach(() => void (page = new Page()))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// flood has a terminal print without end: as many pieces at once as the app sends before one is acknowledged.
function flood(turns: TerminalTurns, terminal: Terminal, { size = 32_000, held = () => false, ahead = 8 } = {}) {
  const line = turns.join(terminal, held)
  let n = 0
  const print = () => line.write(`${n++}`.padEnd(size, '.'), print)
  for (let i = 0; i < ahead; i++) print()
  return line
}
const inOrder = (terminal: Terminal) => terminal.said.every((data, i) => parseInt(data) === i)

describe('the terminals of a window', () => {
  it('draw what comes at once while it fits in the frame', () => {
    const turns = new TerminalTurns()
    const eight = Array.from({ length: 8 }, () => new Terminal(page))
    const written = eight.map((terminal) => vi.spyOn(terminal, 'write'))
    const lines = eight.map((terminal) => turns.join(terminal, () => false))
    for (const line of lines) line.write('a line or two of an agent at work')
    for (const write of written) expect(write).toHaveBeenCalledTimes(1)
  })

  it('leave a program that prints alone to xterm.js', () => {
    const turns = new TerminalTurns()
    const [one, other] = [new Terminal(page), new Terminal(page)]
    turns.join(other, () => false)
    const write = vi.spyOn(one, 'write')
    const line = turns.join(one, () => false)
    for (let i = 0; i < 200; i++) line.write('x'.repeat(32_000))
    expect(write).toHaveBeenCalledTimes(200)
  })

  it('take turns when eight print without end, and leave the window its frames', () => {
    const turns = new TerminalTurns()
    const eight = Array.from({ length: 8 }, () => new Terminal(page, { read: 0.25, draw: 2 }))
    for (const terminal of eight) flood(turns, terminal)
    page.go(500) // until it is known what each of them takes
    const before = eight.map(({ done }) => done)
    page.frames = []
    page.go(3000)
    // 8 ms to read a piece and 2 to draw it: one terminal to a frame, not eight pieces of each of the eight.
    expect(Math.max(...page.frames)).toBeLessThan(FRAME)
    expect(page.frames.length).toBeGreaterThan(170)
    const done = eight.map((terminal, i) => terminal.done - before[i])
    expect(Math.min(...done)).toBeGreaterThan(0.9 * Math.max(...done))
    expect(eight.every(inOrder)).toBe(true)
  })

  it('draw fewer of them in a frame on a slow computer, each with all that it has said', () => {
    const turns = new TerminalTurns()
    // Eight agents that say a little twenty times a second, where to draw one takes 9 ms: 1.4 seconds of work each second.
    const eight = Array.from({ length: 8 }, () => new Terminal(page, { read: 0.5, draw: 9 }))
    const lines = eight.map((terminal) => turns.join(terminal, () => false))
    for (let i = 0; i < 60; i++) {
      for (const line of lines) line.write(`${i} an agent says what it does`)
      page.go(50)
    }
    page.go(400)
    expect(Math.max(...page.frames.slice(10))).toBeLessThan(2 * FRAME)
    for (const terminal of eight) expect(terminal.said).toHaveLength(60)
    expect(eight.every(inOrder)).toBe(true)
  })

  it('read more in a frame that takes long whatever they do', () => {
    const turns = new TerminalTurns()
    // To draw one takes a tenth of a second, as in a window without a graphics card, and to read a piece 8 ms.
    const three = Array.from({ length: 3 }, () => new Terminal(page, { read: 0.25, draw: 100 }))
    for (const terminal of three) flood(turns, terminal)
    const done = () => three.reduce((sum, terminal) => sum + terminal.done, 0)
    page.go(1000)
    const before = done()
    page.frames = []
    page.go(4000)
    expect(done() - before).toBeGreaterThan(1_700_000) // a piece to a frame would be 1.2 million
    expect(Math.max(...page.frames)).toBeLessThan(400) // to draw all three is 300
    expect(three.every(inOrder)).toBe(true)
  })

  it('go by how fast each is read: a wall of text beside short lines', () => {
    const turns = new TerminalTurns()
    const [text, lines, more] = [new Terminal(page, { read: 0.04 }), new Terminal(page, { read: 0.3 }), new Terminal(page, { read: 0.3 })]
    for (const terminal of [text, lines, more]) flood(turns, terminal)
    page.go(3000)
    expect(text.done).toBeGreaterThan(3 * lines.done)
    expect(lines.done).toBeGreaterThan(1_000_000)
    expect(Math.max(...page.frames.slice(10))).toBeLessThan(1.5 * FRAME)
  })

  it('answer the keys first, and still draw the others while the one in use prints', () => {
    const turns = new TerminalTurns()
    const used = new Terminal(page, { read: 0.25, draw: 2 })
    const others = Array.from({ length: 6 }, () => new Terminal(page, { read: 0.25, draw: 2 }))
    for (const terminal of others) flood(turns, terminal)
    const line = turns.join(used, () => true)
    page.go(500)
    const waits: number[] = []
    for (let i = 0; i < 20; i++) {
      const from = page.now
      line.write(`${i}`, () => waits.push(page.now - from))
      page.go(100)
    }
    expect(Math.max(...waits)).toBeLessThan(3 * FRAME)
    // Now it prints without end too: it has every other frame, and the six share the rest.
    const before = others.map(({ done }) => done)
    const print = () => line.write('.'.repeat(32_000), print)
    for (let i = 0; i < 8; i++) print()
    page.go(3000)
    others.forEach((terminal, i) => expect(terminal.done - before[i]).toBeGreaterThan(300_000))
    expect(used.done).toBeGreaterThan(2_000_000)
  })

  it('wait for nothing in a window that nobody sees', () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    const turns = new TerminalTurns()
    const three = Array.from({ length: 3 }, () => new Terminal(page))
    const written = three.map((terminal) => vi.spyOn(terminal, 'write'))
    for (const line of three.map((terminal) => turns.join(terminal, () => false))) for (let i = 0; i < 20; i++) line.write('x'.repeat(32_000))
    for (const write of written) expect(write).toHaveBeenCalledTimes(20)
  })

  it('go on where no frame is drawn, and when one of them is closed', () => {
    const turns = new TerminalTurns()
    page.drawing = false
    const [gone, stays] = [new Terminal(page, { read: 0.4 }), new Terminal(page, { read: 0.4 })]
    const [first, second] = [gone, stays].map((terminal) => turns.join(terminal, () => false))
    for (let i = 0; i < 8; i++) for (const line of [first, second]) line.write(`${i}`.padEnd(32_000, '.'))
    first.leave()
    page.go(100)
    const said = gone.said.length
    expect(stays.said.length).toBeLessThan(8)
    page.go(8000)
    expect(gone.said).toHaveLength(said)
    expect(stays.said).toHaveLength(8)
    expect(inOrder(stays)).toBe(true)
  })
})
