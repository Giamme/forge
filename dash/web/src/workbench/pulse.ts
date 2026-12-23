// A browser ends the page in a frame when the memory runs out, and tells nobody: the panel is a grey box with a sad face,
// and a page that nobody sees is gone for good, so every AI that calls its tools waits in vain. A page that is stuck in its
// own work looks the same from here. So the app asks each page now and then whether it is there, with {forge: 'there?'},
// and the script that the server puts at its head (internal/server/watch.js) answers {forge: 'there'} between two pieces
// of whatever else the page does. One that stays silent is gone.
//
// In Chrome the pages of all extensions share one process, in all windows of the app, so they crash together and are stuck
// together. Once one is gone the others are asked, and those that are silent then are gone too. A process that is stuck
// ends only when no frame of it is left, and a new page of an extension waits for it as long as it is there. So the frames
// of all silent pages leave their windows together, and new ones come a moment later (Renewed.tsx).
import { createContext } from 'react'
import { hearWindows, tellWindows } from '@/lib/windows'

const EVERY = 30_000 // ms between two questions
const PATIENCE = 4 // questions in a row without an answer: the page is gone
const SOON = 10_000 // ms for an answer where there is a reason to doubt
const OVER = 2500 // ms after which a question counts as not answered
const AWAY = 1000 // ms between the old frames and the new ones

const NAME = 'pulse' // what the windows say here goes by

// FramePlace takes the frame that is in it out of the app's page (false), and puts a new one in (true).
export const FramePlace = createContext<(there: boolean) => void>(() => {})

export interface PulseOptions {
  seen: boolean // whether the page is one that somebody looks at
  ask: () => void // sends the question
  gone: () => boolean // the page does not answer any more; says whether to load it again at once, if nobody looks at it
  back: () => void // it does after all
  frame: (there: boolean) => void // what FramePlace gives
}

// A Pulse is of one frame, from when it is put in until it is taken out.
export class Pulse {
  private static readonly all = new Set<Pulse>()
  private static quiet: (() => void) | undefined // ends the questions, while there are any
  private static call: ReturnType<typeof setTimeout> | undefined // while the answers to a question to all are awaited

  private readonly options: PulseOptions
  private came = false // its page said a word
  private asked = 1 // questions since its last word. A page that has not come yet owes its first one
  private since = performance.now() // when the first of them was asked
  private over: number | null = null // when the pointer came over the frame itself; null after a word of its page
  private gone = false

  constructor(options: PulseOptions) {
    this.options = options
  }

  // start has the page asked from now on, until what it returns is called.
  start(): () => void {
    Pulse.all.add(this)
    Pulse.quiet ??= Pulse.askNowAndThen()
    return () => {
      Pulse.all.delete(this)
      if (Pulse.all.size) return
      Pulse.quiet?.()
      Pulse.quiet = undefined
    }
  }

  // heard is for what the frame says on the window: any word of its page will do.
  heard(said: unknown) {
    if (typeof (said as { forge?: unknown } | null)?.forge !== 'string') return
    this.came = true
    this.asked = 0
    this.over = null
    if (!this.gone) return
    this.gone = false
    this.options.back()
  }

  // moved is for the pointer over the frame itself. The browser gives it to the page in the frame, but for a moment while
  // other frames come and go, and for good once the frame has no page.
  moved() {
    const now = performance.now()
    if (this.over === null) {
      this.over = now
      this.ask()
    } else if (now - this.over > OVER) this.end()
  }

  // doubt is for a page that is to be loaded again because its files changed: if the one before it is stuck, it cannot come.
  doubt() {
    this.ask()
    setTimeout(() => this.silent && this.end(), SOON)
  }

  // bringBack puts a new frame in the place of each one, in every window, whose page does not answer or has not come yet.
  static bringBack() {
    tellWindows(NAME, {})
    Pulse.bringBackHere()
  }

  private get silent() {
    return Pulse.all.has(this) && this.asked > 0 && performance.now() - this.since > OVER
  }

  private ask() {
    if (!this.asked++) this.since = performance.now()
    this.options.ask()
  }

  private beat() {
    if (this.asked >= PATIENCE) this.end()
    this.ask()
  }

  private end() {
    if (this.gone) return
    this.gone = true
    if (this.options.seen) this.options.gone()
    Pulse.askAll()
  }

  private static bringBackHere() {
    Pulse.renew([...Pulse.all].filter((page) => page.silent || !page.came))
  }

  private static askNowAndThen(): () => void {
    const clock = setInterval(() => Pulse.all.forEach((page) => page.beat()), EVERY)
    const leave = hearWindows(NAME, Pulse.bringBackHere)
    return () => {
      clearInterval(clock)
      clearTimeout(Pulse.call)
      Pulse.call = undefined
      leave()
    }
  }

  private static askAll() {
    if (Pulse.call) return
    Pulse.all.forEach((page) => page.ask())
    Pulse.call = setTimeout(() => {
      const silent = [...Pulse.all].filter((page) => page.silent)
      silent.forEach((page) => page.end())
      Pulse.call = undefined
      Pulse.renew(silent.filter((page) => !page.options.seen && page.options.gone()))
    }, SOON)
  }

  private static renew(pages: Pulse[]) {
    const frames = pages.map((page) => page.options.frame)
    for (const frame of frames) frame(false)
    setTimeout(() => {
      for (const frame of frames) frame(true)
    }, AWAY)
  }
}
