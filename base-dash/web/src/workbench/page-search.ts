// The search within the page, in the app's own window: a browser has one of its own, on the same keys. It goes through the
// panel in use first, and then through what else shows of the page, from left to right. The sidebar has a field of its own,
// and so has a terminal.
//
// An extension's page is another document: its own kit searches it when the app asks (kit/find.js), with the panel in use
// only. What one looks for elsewhere is nothing that a page beside it should hear.
import { Finder, markedWords, MOST_FOUND, type Spot, type To } from '@/lib/finder'
import { drawAll, drawAsUsual, drawnInPart } from '@/lib/finding'
import type { AskFind } from './panel-find'

// Found is what the bar shows.
export interface Found {
  open: boolean
  words: string
  count: number // MOST_FOUND may be more
  at: number // which of them one is at, from 0; -1: at none
  spot: Spot | null // where it stands on the screen, for the bar to leave it free
  part: boolean // a very long list has more rows than it draws even now: there may be more
  silent: boolean // the page of the panel in use is an extension's that does not answer: nobody can search it
  asked: number // counts the times it was asked for: its field takes the keys then
}

// Front is the panel in use: the element its page is in, and how to ask that page when it is an extension's.
export interface Front {
  box: Element | null
  ask: AskFind | null
}

// What the search looks through in the app's own page: the strip about the run or project that it is of, and what holds a
// panel's page (dockview).
const PARTS = '[data-slot="page-header"] > section, .dv-content-container, .dv-render-overlay, .dv-watermark-container'
const FOLLOWS = 1_000 // ms between two looks at an extension's page, which may have changed, and at what is in front

// Searched is what the search goes through: the app's own page, or an extension's.
interface Searched {
  readonly count: number
  readonly at: number
  readonly spot: Spot | null
  look(words: string): void | Promise<unknown>
  go(to: To): boolean | Promise<boolean>
  leave(): void | Promise<unknown>
}

export class PageSearch {
  found: Found = { open: false, words: '', count: 0, at: -1, spot: null, part: false, silent: false, asked: 0 }
  private root: HTMLElement | null = null
  private front: () => Front = () => ({ box: null, ask: null })
  private own: Finder | null = null
  private theirs: TheirPage | null = null
  private last: Promise<unknown> = Promise.resolve()
  private follows: ReturnType<typeof setInterval> | undefined
  private readonly heard = new Set<() => void>()

  readonly subscribe = (tell: () => void) => {
    this.heard.add(tell)
    return () => this.heard.delete(tell)
  }

  // within says where it searches: the element that holds the page, and the panel in use.
  within(root: HTMLElement | null, front: () => Front) {
    this.root = root
    this.front = front
    if (!root) this.close()
  }

  // show opens it, with the words that are marked in the app's page, or those looked for last, and goes to the first place
  // from there that has them. An extension's page with a search of its own opens that one instead. What is marked in such a
  // page stays there: a word of a stranger's would stand in the app's own field.
  async show(to: To = 'here') {
    const { ask } = this.front()
    const theirs = ask && ((await ask({ open: true }).catch(() => null)) as { own?: unknown } | null)
    if (!this.root || theirs?.own === true) return
    const marked = ask ? null : markedWords()
    const words = (to === 'here' && marked?.words) || this.found.words || marked?.words || ''
    const asked = this.found.asked + 1
    if (this.found.open && words === this.found.words) return this.say({ asked })
    if (!this.found.open) {
      this.own = new Finder(this.root, () => partsOf(this.root!, this.front().box), () => this.tell())
      this.follows = setInterval(() => this.follow(), FOLLOWS)
    }
    if (marked) this.own?.from(marked)
    this.say({ open: true, asked })
    await this.look(words, to)
  }

  close() {
    if (!this.found.open) return
    clearInterval(this.follows)
    this.theirs?.close()
    this.own?.close()
    this.theirs = null
    this.own = null
    drawAsUsual()
    this.say({ open: false, count: 0, at: -1, spot: null })
  }

  // look looks for other words, from where one is.
  look(words: string, to: To = 'here') {
    this.say({ words })
    return this.next(async () => {
      if (words !== this.found.words) return // more was typed meanwhile
      if (words.trim()) await drawAll()
      const pages = await this.pages()
      const was = pages.find(({ at }) => at >= 0)
      for (const page of pages) await page.look(words)
      const page = was?.count ? was : pages.find(({ count }) => count)
      await page?.go(to)
    })
  }

  // step goes to the next match, or the one before, round at the end. While it is closed, it opens with the last words.
  step(by: 1 | -1) {
    if (!this.found.open) return this.show(by > 0 ? 'next' : 'before')
    return this.next(async () => {
      const pages = await this.pages()
      const all = pages.length
      const here = Math.max(0, pages.findIndex(({ at }) => at >= 0))
      if (await pages[here].go(by > 0 ? 'next' : 'before')) return
      // Past the last one in there one goes on in the next page that has some, which may be the same again.
      for (let i = 1; i <= all; i++) {
        const page = pages[(here + (all + by) * i) % all]
        if (!page.count) continue
        if (page !== pages[here]) await pages[here].leave()
        await page.go(by > 0 ? 'first' : 'last')
        return
      }
    })
  }

  // next has each step wait for the one before it: an extension's page takes a moment to answer.
  private next(step: () => Promise<void>) {
    this.last = this.last.then(async () => {
      if (!this.found.open) return
      await step()
      if (this.found.open) this.tell()
    })
    return this.last
  }

  // pages are what one goes through now: the page of the panel in use, when it is an extension's, and the app's own.
  private async pages(): Promise<Searched[]> {
    const { box, ask } = this.front()
    if (ask !== (this.theirs?.ask ?? null)) {
      this.theirs?.close()
      this.theirs = box && ask ? new TheirPage(box, ask) : null
      await this.theirs?.look(this.found.words)
    }
    return [this.theirs, this.own].filter((page) => page !== null)
  }

  // follow hears what became of an extension's page, and goes on in another panel once that is the one in use.
  private follow() {
    if (!this.theirs && !this.front().ask) return
    void this.next(async () => {
      await this.pages()
      await this.theirs?.look(this.found.words)
    })
  }

  // tell says what was found in all of them together.
  private tell() {
    let before = 0
    let [at, spot]: [number, Spot | null] = [-1, null]
    for (const page of [this.theirs, this.own]) {
      if (page && page.at >= 0) [at, spot] = [before + page.at, page.spot]
      before += page?.count ?? 0
    }
    this.say({ count: Math.min(before, MOST_FOUND), at, spot, part: drawnInPart(), silent: !!this.theirs?.silent })
  }

  private say(more: Partial<Found>) {
    this.found = { ...this.found, ...more }
    for (const tell of this.heard) tell()
  }
}

// partsOf are the parts of the app's page that show, in the order that one goes through them. A drawer that is put away has
// no room left, and still its words.
function partsOf(root: HTMLElement, front: Element | null): Element[] {
  const parts = [...root.querySelectorAll(PARTS)].map((part) => ({ part, box: part.getBoundingClientRect() })).filter(({ box }) => box.width && box.height)
  parts.sort((a, b) => Number(b.part === front) - Number(a.part === front) || a.box.left - b.box.left || a.box.top - b.box.top)
  return parts.map(({ part }) => part)
}

// TheirPage is an extension's page, which answers for itself. Its answers are taken as a stranger's: numbers, and no other
// than can be.
class TheirPage implements Searched {
  count = 0
  at = -1
  spot: Spot | null = null
  silent = false
  private words = ''

  constructor(
    private readonly box: Element,
    readonly ask: AskFind,
  ) {}

  async look(words: string) {
    this.words = words
    await this.hear({ words })
  }

  async go(to: To) {
    return (await this.hear({ words: this.words, to })).went === true
  }

  async leave() {
    await this.hear({ words: this.words, to: 'none' })
  }

  close() {
    this.ask({ over: true }).catch(() => {})
  }

  private async hear(what: Parameters<AskFind>[0]) {
    const answer = await this.ask(what).catch(() => null)
    const said = (answer ?? {}) as { count?: unknown; at?: unknown; went?: unknown; spot?: Partial<Record<keyof Spot, unknown>> | null }
    this.silent = !answer
    this.count = Math.trunc(between(said.count, 0, MOST_FOUND))
    this.at = Math.trunc(between(said.at ?? -1, -1, this.count - 1))
    const { left, top, width, height } = this.box.getBoundingClientRect()
    const { spot } = said
    this.spot = spot
      ? {
          left: left + width * between(spot.left, 0, 1),
          right: left + width * between(spot.right, 0, 1),
          top: top + height * between(spot.top, 0, 1),
          bottom: top + height * between(spot.bottom, 0, 1),
        }
      : null
    return said
  }
}

const between = (value: unknown, least: number, most: number) => (typeof value === 'number' && value >= least ? Math.min(value, most) : least)
