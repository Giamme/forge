// What gives way in a page header with no room for all its words.
import { act, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useHeadRoom } from './head-room'

const tell: (() => void)[] = []
class Sizes {
  constructor(told: () => void) {
    tell.push(told)
  }
  observe() {}
  disconnect() {}
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  tell.length = 0
})

// The page has no layout here. The row is as wide as it is told; at each step its things take less, and what is left of
// it is for the name of where one is, which takes 200.
const TAKES: Record<string, number> = { '': 700, search: 500, 'search keys guests': 440, 'search keys guests main': 380, 'search keys rows': 300 }
let width = 0
const row = () => screen.getByTestId('row')
const left = () => width - TAKES[row().dataset.short!]
function laidOut() {
  vi.stubGlobal('ResizeObserver', Sizes)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    if (this === row()) return width
    return this.tagName === 'NAV' || this.className === 'truncate' ? Math.max(0, left()) : 0
  })
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
    if (this === row()) return Math.max(width, TAKES[row().dataset.short!])
    return this.className === 'truncate' ? 200 : 0
  })
}

function Row({ names = 0, children }: { names?: number; children: ReactNode }) {
  const { row, width } = useHeadRoom(names)
  return (
    <div ref={row} data-testid="row">
      <span ref={width} style={{ position: 'absolute' }} />
      <nav>{children}</nav>
    </div>
  )
}

function Head({ names, title = 'Runs' }: { names: number; title?: string }) {
  return (
    <Row names={names}>
      <span className="truncate">{title}</span>
    </Row>
  )
}

const at = (to: number) => {
  width = to
  act(() => tell.forEach((told) => told()))
  return row().dataset.short
}

describe('the room of the page header', () => {
  it('lets words go in their order as the window gets narrower, and takes them back', () => {
    laidOut()
    width = 1000
    render(<Head names={260} />)
    expect(row().dataset.short).toBe('')
    expect(at(900)).toBe('') // the name is whole
    expect(at(899)).toBe('') // a pixel is rounding's
    expect(at(890)).toBe('search')
    expect(at(650)).toBe('search keys guests')
    expect(at(600)).toBe('search keys guests main')
    // The name alone is short of room: a second row would not help it.
    expect(at(450)).toBe('search keys guests main')
    expect(at(370)).toBe('search keys rows')
    expect(at(1200)).toBe('')
  })

  it("keeps clear of the window's own keys", () => {
    // They stand in the last 148 of the row, and a browser does not say that the row's things run in there.
    laidOut()
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(() => 0)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'NAV' ? TAKES[row().dataset.short!] : width - 148
    })
    width = 1000
    render(<Head names={0} />)
    expect(row().dataset.short).toBe('')
    expect(at(849)).toBe('')
    expect(at(840)).toBe('search')
    expect(at(600)).toBe('search keys guests')
  })

  it('gives a name no more than its share', () => {
    laidOut()
    width = 840 // 140 are left for a name of 200
    render(<Head names={140} />)
    expect(row().dataset.short).toBe('')
    expect(at(830)).toBe('search')
  })

  it("makes a second row before the page's own name is lost", () => {
    // Beside the keys of one row 40 pixels are left for a name of 200, and the row is not too wide.
    laidOut()
    width = 420
    const own = (name: string) => (
      <Row names={260}>
        <span className="truncate" aria-current={name === 'Runs' ? 'page' : undefined}>
          {name}
        </span>
      </Row>
    )
    const { unmount } = render(own('Runs'))
    expect(row().dataset.short).toBe('search keys rows')
    expect(at(440)).toBe('search keys guests main') // 60 are enough to know it by
    unmount()
    width = 420
    render(own('Of another'))
    expect(row().dataset.short).toBe('search keys guests main')
  })

  it('lets the names of where one is go from the front, where nothing of one could be read', async () => {
    // The first name keeps its width, what stands between it and the last has what is left, and the last is whole.
    const WIDE: Record<string, number> = { Library: 60, Skills: 50, 'Every last page of the marketplace': 300, Installed: 80 }
    vi.stubGlobal('ResizeObserver', Sizes)
    const shown = () => [...screen.getByRole('navigation').querySelectorAll<HTMLElement>('span')].filter((name) => !name.hasAttribute('data-gone'))
    const takes = () => shown().reduce((sum, name) => sum + WIDE[name.textContent], 0)
    const has = (name: HTMLElement) => {
      const all = shown()
      if (!all.includes(name)) return 0
      const whole = WIDE[name.textContent]
      const over = Math.max(0, takes() - width)
      if (all.length === 1) return Math.min(whole, width)
      return name === all.at(-1) || name === screen.queryByText('Library') ? whole : Math.max(0, whole - over)
    }
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.className === 'truncate' ? has(this) : width
    })
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.className === 'truncate') return has(this) && WIDE[this.textContent!]
      return this.tagName === 'NAV' ? Math.max(width, shown().reduce((sum, name) => sum + has(name), 0)) : 0
    })
    const Trail = ({ on = 'Skills' }) => (
      <Row>
        <span className="truncate" data-goes="">
          Library
        </span>
        <span className="truncate" data-goes="">
          {on}
        </span>
        <span className="truncate">Installed</span>
      </Row>
    )
    const reads = () => shown().map((name) => name.textContent)
    width = 190
    const { rerender } = render(<Trail />)
    expect(reads()).toEqual(['Library', 'Skills', 'Installed'])
    at(180)
    expect(reads()).toEqual(['Skills', 'Installed']) // of Skills 40 would be left, beside the area
    at(120)
    expect(reads()).toEqual(['Installed'])
    at(30)
    expect(reads()).toEqual(['Installed']) // the page's own name never goes
    at(190)
    expect(reads()).toEqual(['Library', 'Skills', 'Installed'])
    // A long one is shortened, as long as enough of it is left.
    rerender(<Trail on="Every last page of the marketplace" />)
    await act(async () => {})
    expect(reads()).toEqual(['Library', 'Every last page of the marketplace', 'Installed'])
    at(187)
    expect(reads()).toEqual(['Every last page of the marketplace', 'Installed'])
  })

  it('shows what comes and goes by itself only where there is room to spare, and moves nothing for it', async () => {
    // It takes 180 with all its words, and 110 without the last of them. The name takes 200.
    const TAKEN: Record<string, number> = { '': 180, words: 110, whole: 0 }
    laidOut()
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute('data-spare')) return TAKEN[this.dataset.gone!]
      return this.tagName === 'NAV' ? 0 : width // the line is as long as the row
    })
    const said = () => screen.queryByTestId('said')?.dataset.gone
    const taken = () => TAKEN[said() ?? 'whole']
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      if (this === row()) return width
      return this.className === 'truncate' ? Math.max(0, left() - taken()) : 0
    })
    const Working = ({ on = true }) => (
      <Row names={260}>
        <span className="truncate">Release plan</span>
        {on && <i data-spare="" data-testid="said" />}
      </Row>
    )
    width = 1080
    const { rerender } = render(<Working />)
    expect([row().dataset.short, said()]).toEqual(['', ''])
    expect([at(1079), said()]).toEqual(['', '']) // a pixel is rounding's
    expect([at(1070), said()]).toEqual(['', 'words'])
    expect([at(1000), said()]).toEqual(['', 'whole'])
    // Whatever gives way in a narrower one does so without it too.
    for (const narrow of [899, 890, 650, 600, 450, 370]) {
      const step = at(narrow)
      rerender(<Working on={false} />)
      await act(async () => {})
      expect(row().dataset.short).toBe(step)
      rerender(<Working />)
      await act(async () => {})
      expect(row().dataset.short).toBe(step)
    }
  })

  it('looks again as what stands in it changes', async () => {
    laidOut()
    width = 1000
    const { rerender } = render(<Head names={260} />)
    width = 600
    rerender(<Head names={260} title="All runs" />)
    await act(async () => {})
    expect(row().dataset.short).toBe('search keys guests main')
  })
})
