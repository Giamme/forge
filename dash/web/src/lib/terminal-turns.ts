// The terminals of a window share its time. xterm.js reads and draws what a program prints as fast as it can, each
// terminal for itself: eight that print without end, or eight agents on a slow computer, left the window 8 frames a
// second, and a key took a third of a second to show. So what is printed is handed on in turns. While one terminal
// prints, and while all that is printed fits in the frame, nothing waits. When it does not, each frame draws as much as
// it has time for: the terminal with the keys first, then the others one after the other. What waits here is not
// acknowledged, so a program that prints faster than the window draws is held back by the app (internal/term, Window).

// The part of a frame that the terminals may take, in milliseconds: to read their output, and to draw the page after it.
const SHARE = 11
// Where a frame takes long whatever they do (a window drawn without a graphics card), a terminal that is drawn in it may
// read for this part of its time. A piece to a frame would hold the programs back ten times as long, and go on with what
// they said for minutes after they were stopped.
const PART = 1 / 3
// What that takes until it was measured: the milliseconds to read a byte, and to draw the page for one terminal.
const READ = 1 / (10 << 10)
const DRAW = 1
// Where no frame is drawn (a window that nobody sees and that does not say so), the turns go on after this many ms.
const NO_FRAME = 500

// Writer is what draws: a terminal of xterm.js. done is called once data is read.
export interface Writer {
  write(data: Uint8Array | string, done?: () => void): void
}

interface Line {
  to: Writer
  held: () => boolean
  waiting: { data: Uint8Array | string; done?: () => void }[]
  read: number // the milliseconds a byte of its output takes: a wall of text is read ten times as fast as short lines
}

export class TerminalTurns {
  private readonly lines = new Set<Line>() // whose turn it is, first
  private readonly drew = new Set<Line>() // in this frame
  private first: Line | null = null // who had the first turn in the last frame
  private used = 0 // the milliseconds that take what this frame handed on, as far as one can tell
  private reading = 0 // and of them, those to read it
  private long = 0 // how long a frame takes, while one follows the other at once
  private began = 0 // this frame
  private goesOn = false // the next frame follows this one at once
  private draw = DRAW // to draw the page, for each terminal that changed
  private frame = 0
  private timer: ReturnType<typeof setTimeout> | undefined

  // join adds a terminal; held says whether the person types in it. What is written is drawn in the order it is written.
  join(to: Writer, held: () => boolean): { write: Writer['write']; leave: () => void } {
    const line: Line = { to, held, waiting: [], read: READ }
    this.lines.add(line)
    return {
      write: (data, done) => {
        line.waiting.push({ data, done })
        if (line.waiting.length === 1) this.hand(line)
        this.next()
      },
      leave: () => void this.lines.delete(line),
    }
  }

  // fits: the first of what waits for a terminal goes on now. One that prints alone needs no turns: xterm.js leaves the
  // page time between its pieces.
  private fits(line: Line): boolean {
    if (this.used === 0 || document.hidden || this.used + this.cost(line) <= SHARE) return true
    if (this.drew.has(line) && this.reading + this.toRead(line) <= this.long * PART) return true
    for (const other of this.lines) if (other !== line && (other.waiting.length > 0 || this.drew.has(other))) return false
    return true
  }

  private toRead(line: Line): number {
    return line.waiting[0].data.length * line.read
  }

  private cost(line: Line): number {
    return this.toRead(line) + (this.drew.has(line) ? 0 : this.draw)
  }

  // hand gives a terminal what waits for it, as far as it fits, and says whether it got any.
  private hand(line: Line): boolean {
    let size = 0
    const pieces: Line['waiting'] = []
    while (line.waiting.length > 0 && this.fits(line)) {
      this.used += this.cost(line)
      this.reading += this.toRead(line)
      this.drew.add(line)
      size += line.waiting[0].data.length
      pieces.push(line.waiting.shift()!)
    }
    const last = pieces.pop()
    if (!last) return false
    // xterm.js reads it in a timer of its own, right after this one.
    let from = performance.now()
    setTimeout(() => (from = performance.now()))
    for (const { data, done } of pieces) line.to.write(data, done)
    line.to.write(last.data, () => {
      if (size >= 1 << 10) line.read = near(line.read, READ, (performance.now() - from) / size)
      last.done?.()
    })
    return true
  }

  private next() {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => this.turn(true))
    this.timer = setTimeout(() => this.turn(false), NO_FRAME)
  }

  private turn(drawn: boolean) {
    cancelAnimationFrame(this.frame)
    clearTimeout(this.timer)
    this.frame = 0
    if (drawn && this.drew.size > 0) this.time(this.drew.size)
    const now = performance.now()
    this.long = drawn && this.goesOn ? near(this.long, 0, now - this.began) : 0
    this.began = now
    this.used = 0
    this.reading = 0
    this.drew.clear()
    const waiting = [...this.lines].filter((line) => line.waiting.length > 0)
    // The terminal with the keys goes first, but not every time: the others would never have a turn while it prints.
    const held = waiting.find((line) => line !== this.first && line.held())
    if (held) waiting.unshift(...waiting.splice(waiting.indexOf(held), 1))
    this.first = waiting[0] ?? null
    for (const line of waiting) {
      if (!this.hand(line)) break
      this.lines.delete(line)
      this.lines.add(line) // it is the last one now
    }
    this.goesOn = waiting.length > 0
    if (this.goesOn) this.next()
  }

  // time measures the frame that draws what the last one handed on to so many terminals.
  private time(terminals: number) {
    const from = performance.now()
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      this.draw = near(this.draw, DRAW, (performance.now() - from) / terminals)
    }
    port2.postMessage(null) // it comes once the frame is drawn
  }
}

// near is what something takes, now that it took so long again: the first time stands for the guess.
const near = (known: number, guess: number, now: number) => (known === guess ? now : (3 * known + now) / 4)

// The turns of this window.
export const turns = new TerminalTurns()
