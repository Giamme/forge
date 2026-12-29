import { useRef } from 'react'
import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useFrontTabInSight } from './tab-in-sight'

describe('the tab in front of a narrow group', () => {
  afterEach(() => vi.unstubAllGlobals())

  // A strip 200 wide with two tabs, the second in front. jsdom has no layout: the widths are given.
  function strip() {
    const widths = [120, 100]
    const watching: { seen: Set<Element>; tell: ResizeObserverCallback }[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        own = { seen: new Set<Element>(), tell: (() => {}) as ResizeObserverCallback }
        constructor(tell: ResizeObserverCallback) {
          this.own.tell = tell
          watching.push(this.own)
        }
        observe = (el: Element) => void this.own.seen.add(el)
        unobserve = (el: Element) => void this.own.seen.delete(el)
        disconnect = () => this.own.seen.clear()
      },
    )
    const layout = (el: HTMLElement | null, at: number | null) => {
      if (!el) return
      if (at === null) Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => 200 })
      else {
        Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => widths[at] })
        Object.defineProperty(el, 'offsetLeft', { configurable: true, get: () => widths.slice(0, at).reduce((a, b) => a + b, 0) })
      }
    }
    const nothing = () => ({ dispose() {} })
    const Name = ({ front }: { front: boolean }) => {
      const ref = useRef<HTMLSpanElement>(null)
      useFrontTabInSight(ref, { isVisible: front, onDidVisibilityChange: nothing, onDidGroupChange: nothing } as Parameters<typeof useFrontTabInSight>[1])
      return <span ref={ref} />
    }
    const { container } = render(
      <div ref={(el) => layout(el, null)}>
        {[0, 1].map((at) => (
          <div key={at} ref={(el) => layout(el, at)} className={at ? 'dv-tab dv-active-tab' : 'dv-tab'}>
            <Name front={at === 1} />
          </div>
        ))}
      </div>,
    )
    const el = container.firstElementChild as HTMLElement
    return {
      el,
      grow(at: number, by: number) {
        widths[at] += by
        const target = el.children[at]
        for (const one of watching) if (one.seen.has(target)) one.tell([{ target } as unknown as ResizeObserverEntry], undefined as unknown as ResizeObserver)
      },
      scroll(to: number) {
        el.scrollLeft = to
        el.dispatchEvent(new Event('scroll'))
      },
    }
  }

  it('stays whole when its own name grows, and when one before it does', () => {
    const { el, grow } = strip()
    expect(el.scrollLeft).toBe(48) // clear of where the row fades
    grow(1, 7)
    expect(el.scrollLeft).toBe(55)
    grow(0, 30)
    expect(el.scrollLeft).toBe(85)
  })

  it('leaves the strip where a person scrolled it, until the tab is in sight again', () => {
    const { el, grow, scroll } = strip()
    scroll(0)
    grow(0, 30)
    expect(el.scrollLeft).toBe(0)
    scroll(60)
    grow(0, 10)
    expect(el.scrollLeft).toBe(88)
  })
})
