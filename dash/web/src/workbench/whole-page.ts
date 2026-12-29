// An extension's frame can load without its page, or with a page that lacks a script or a stylesheet, although the app
// runs (lib/again.ts says when). The app cannot see into the frame, so each page says what came of it: the server puts
// a script at its head (internal/server/watch.js) that tells the window around it
//
//	{forge: 'here'}                 the page came
//	{forge: 'lost', file, sheet}    a script it starts with, or a stylesheet, did not
//
// and a frame that loaded and says nothing has no page. WholePage has the frame load it again once what was lost can be
// had, and says what cannot be.
import { again, WAITS } from '@/lib/again'
import { inSteps } from '@/lib/patience'

const SILENT = 1500 // ms after the frame loaded, for a word of its page
const CALM = 10_000 // ms without a loss, after which the next one is a new one

const wait = (ms: number) => new Promise((over) => setTimeout(over, ms))

// canBeHad waits until the app answers, and says whether it has the file. It is asked at the app's own address, whatever
// name the page comes from: this page may ask nowhere else.
const canBeHad = (file: string) => {
  const { pathname, search } = new URL(file)
  return again(() => fetch(pathname + search, { method: 'HEAD', cache: 'no-store' })).then(
    (answer) => answer.ok,
    () => false,
  )
}

export interface PageLoss {
  file: string // its path in the extension's folder, or "" for the page itself
  gone: boolean // the app has no such file; else it has it, and the page still did not come whole
  sheet: boolean // a stylesheet: the page goes without
}

export interface WholePageOptions {
  page: string // the page's address
  load: () => void // loads it again
  there: () => void // it loaded and is there
  lost: (loss: PageLoss) => void // it cannot be had whole
}

export class WholePage {
  private readonly options: WholePageOptions
  private readonly page: string
  private readonly folder: string // the extension's: no other address that a page names is asked for
  private here = false // the page said so since the frame last loaded
  private missing = new Map<string, boolean>() // what of it did not come, and whether that is a stylesheet
  private gone = new Set<string>() // stylesheets the app does not have: the page goes without
  private tries = 0
  private busy = false // it is about to be loaded again
  private turn = 0 // counts what was begun, so what ends late is dropped
  private silent: (() => void) | undefined // gives up waiting for its word
  private calm: ReturnType<typeof setTimeout> | undefined

  constructor(options: WholePageOptions) {
    this.options = options
    this.page = new URL(options.page, window.location.href).href
    this.folder = /^.*?\/ext\/[^/]+\/[^/]+\//.exec(this.page)?.[0] ?? this.page
  }

  // heard is for what the frame says on the window. The kit's own first word (lib/bridge.ts) is a word of its page too.
  heard(said: unknown) {
    const { forge, file, sheet } = (said && typeof said === 'object' ? said : {}) as { forge?: unknown; file?: unknown; sheet?: unknown }
    if (forge === 'here' || forge === 'ready') this.here = true
    if (forge === 'lost' && typeof file === 'string' && URL.canParse(file)) this.miss(file, sheet === true)
  }

  // loaded is for the frame's load event, which comes for the browser's own error page too.
  loaded() {
    if (this.busy) return
    this.silent?.()
    if (this.here) return this.settle()
    this.silent = inSteps(SILENT, () => (this.here ? this.settle() : this.miss(this.page, false)))
  }

  // again begins anew: the user asks for it, or the app is back.
  again() {
    this.stop()
    this.tries = 0
    this.gone.clear()
    this.options.load()
  }

  stop() {
    this.turn++
    this.here = this.busy = false
    this.missing.clear()
    this.silent?.()
    clearTimeout(this.calm)
  }

  private settle() {
    this.here = false // the next page says so itself
    clearTimeout(this.calm)
    this.calm = setTimeout(() => (this.tries = 0), CALM)
    this.options.there()
  }

  private miss(file: string, sheet: boolean) {
    if (this.gone.has(file)) return
    this.missing.set(file, sheet)
    if (!this.busy) void this.find()
  }

  // find waits until what is missing can be had, and has the page loaded again for it.
  private async find() {
    this.busy = true
    this.silent?.()
    clearTimeout(this.calm)
    const turn = this.turn
    const first = WAITS[this.tries++]
    if (first !== undefined) await wait(first)
    if (turn !== this.turn) return
    const files = await Promise.all([...this.missing].map(async ([file, sheet]) => ({ file, sheet, gone: !(file.startsWith(this.folder) && (await canBeHad(file))) })))
    if (turn !== this.turn) return
    this.stop()
    const gone = files.filter((one) => one.gone)
    const there = files.filter((one) => !one.gone)
    gone.forEach((one) => this.tell(one))
    if (gone.some((one) => !one.sheet)) return // it is nothing without a script
    gone.forEach((one) => this.gone.add(one.file))
    if (!there.length) this.options.there()
    else if (first !== undefined) this.options.load()
    else this.tell(there.find((one) => !one.sheet) ?? there[0])
  }

  private tell({ file, ...loss }: PageLoss) {
    this.options.lost({ file: file === this.page ? '' : file.startsWith(this.folder) ? file.slice(this.folder.length) : file, ...loss })
  }
}
