// The place each panel was scrolled to. jsdom has no layout: a box here shows 100 px of what it holds
// (20 px a line), scrolls no further than that, and is back at its top when it is put in the page again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetScroll, keepScroll, type ScrollKeeper } from './kept-scroll'
import { mountWorkbench } from '@/test/workbench'

const HEIGHT = 100
const LINE = 20

let keepers: ScrollKeeper[] = []

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0))
})

afterEach(() => {
  for (const keeper of keepers) keeper.stop()
  keepers = []
  forgetScroll()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function box(lines: number, { label, item }: { label?: string; item?: string } = {}): HTMLElement {
  const el = document.createElement('div')
  if (label) el.setAttribute('aria-label', label)
  if (item) el.dataset.scrollKey = item
  fill(el, lines)
  let top = 0
  Object.defineProperties(el, {
    clientHeight: { get: () => (el.isConnected ? HEIGHT : 0) },
    scrollHeight: { get: () => Math.max(HEIGHT, el.childElementCount * LINE) },
    scrollTop: { get: () => (el.isConnected ? top : 0), set: (to: number) => (top = el.isConnected ? Math.max(0, Math.min(to, el.scrollHeight - HEIGHT)) : 0) },
  })
  return el
}

function fill(el: HTMLElement, lines: number) {
  el.replaceChildren(...Array.from({ length: lines }, () => document.createElement('p')))
}

// panel is a panel's content in the page, its place kept for key.
function panel(key: string, ...boxes: HTMLElement[]) {
  const root = document.createElement('div')
  root.append(...boxes)
  document.body.append(root)
  const keeper = keepScroll(root)
  keepers.push(keeper)
  keeper.show(key)
  return { root, keeper, leave: () => (keeper.stop(), root.remove()) }
}

// scroll is the user's, or the panel's own: either way the box tells.
function scroll(el: HTMLElement, top: number) {
  el.scrollTop = top
  el.dispatchEvent(new Event('scroll'))
}

// What the page holds has changed, and the observers have heard.
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the place a panel was scrolled to', () => {
  it('is back when the panel is built again, each of its boxes its own', () => {
    const [log, notes] = [box(50, { label: 'Log' }), box(50, { label: 'Notes' })]
    const page = panel('runs/run/k1 files', log, notes)
    scroll(log, 300)
    scroll(notes, 80)
    page.leave()
    const [log2, notes2] = [box(50, { label: 'Log' }), box(50, { label: 'Notes' })]
    panel('runs/run/k1 files', log2, notes2)
    expect([log2.scrollTop, notes2.scrollTop]).toEqual([300, 80])
  })

  it('is back once what the panel holds has come, however long that takes to grow', async () => {
    const before = box(50)
    const page = panel('home home', before)
    scroll(before, 300)
    page.leave()
    const { root } = panel('home home')
    const after = box(1)
    root.append(after)
    await settled()
    expect(after.scrollTop).toBe(0)
    fill(after, 10)
    await settled()
    expect(after.scrollTop).toBe(100) // as far as it goes
    after.dispatchEvent(new Event('scroll'))
    fill(after, 60)
    await settled()
    expect(after.scrollTop).toBe(300)
  })

  it('is the user’s to change while it comes back, and the panel’s own', async () => {
    const before = box(50)
    const page = panel('home home', before)
    scroll(before, 300)
    page.leave()
    const mine = box(10)
    const again = panel('home home', mine)
    mine.dispatchEvent(new Event('wheel'))
    scroll(mine, 40)
    fill(mine, 60)
    await settled()
    expect(mine.scrollTop).toBe(40)
    again.leave()

    // The panel goes to a place it was asked for (a finding in a diff) once its content is there.
    scroll(before, 300)
    const own = box(1)
    panel('home home', own)
    fill(own, 60)
    own.scrollTop = 700
    await settled()
    expect(own.scrollTop).toBe(700)
  })

  it('is each item’s own in the same box: one not seen yet starts at its top', () => {
    const el = box(50)
    const { keeper } = panel('runs/run/k1 controls', el)
    scroll(el, 300)
    keeper.show('runs/run/k2 controls')
    expect(el.scrollTop).toBe(0)
    scroll(el, 60)
    keeper.show('runs/run/k1 controls')
    expect(el.scrollTop).toBe(300)
    keeper.show('runs/run/k2 controls')
    expect(el.scrollTop).toBe(60)
  })

  it('is not another item’s of the same panel, named in data-scroll-key', () => {
    const one = box(50, { item: '/diff/one' })
    const { root, keeper } = panel('runs/run/k1 diff', one)
    scroll(one, 300)
    const two = box(50, { item: '/diff/two' })
    root.replaceChildren(two)
    keeper.check()
    expect(two.scrollTop).toBe(0)
    keeper.stop()
    root.remove()
    const [two2, one2] = [box(50, { item: '/diff/two' }), box(50, { item: '/diff/one' })]
    panel('runs/run/k1 diff', two2, one2)
    expect([two2.scrollTop, one2.scrollTop]).toEqual([0, 300])
  })

  it('is back when the dock took the panel out of the page for a while, or moved it', () => {
    const el = box(50)
    const { root, keeper } = panel('runs/run/k1 files', el)
    scroll(el, 300)
    root.remove()
    keeper.check()
    document.body.append(root)
    el.scrollTop = 0 // the browser's doing: no scroll event
    keeper.check()
    expect(el.scrollTop).toBe(300)
    scroll(el, 0) // the user's
    keeper.check()
    expect(el.scrollTop).toBe(0)
  })

  it('leaves a log that follows its end alone, and stops waiting after a while', async () => {
    const log = box(50)
    const page = panel('runs/run/k1 session', log)
    scroll(log, 900)
    page.leave()
    const again = box(80)
    again.dataset.follows = ''
    panel('runs/run/k1 session', again)
    expect(again.scrollTop).toBe(0)

    vi.useFakeTimers()
    const late = box(1)
    panel('runs/run/k1 session', late)
    vi.advanceTimersByTime(11_000)
    vi.useRealTimers()
    fill(late, 60)
    await settled()
    expect(late.scrollTop).toBe(0)
  })
})

describe('itemShown', () => {
  it('names the page and its item, not the tab in front', async () => {
    const m = await mountWorkbench({}, [], '#/runs/k1/tasks')
    const item = m.store.itemShown()
    m.store.go('#/runs/k1/changes?task=auth')
    expect(m.store.itemShown()).toBe(item)
    m.store.go('#/runs/k2/changes')
    expect(m.store.itemShown()).not.toBe(item)
    m.store.go('#/library/skills')
    const library = m.store.itemShown()
    m.store.go('#/new/plan?plan=p1')
    const plan = m.store.itemShown()
    m.store.go('#/new/plan?plan=p2')
    expect(new Set([item, library, plan, m.store.itemShown()]).size).toBe(4)
    m.unmount()
  })
})
