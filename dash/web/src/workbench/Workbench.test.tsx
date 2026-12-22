// The dock and the box the page gives it. jsdom has no layout: the test says when the box has a new size.
import { act, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PrefsStore } from '@/lib/prefs'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { memoryLayouts } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { History } from './history'
import { WorkbenchStore } from './store'
import { Workbench } from './Workbench'

afterEach(() => vi.unstubAllGlobals())

it('fills its box in the frame that draws it, not a frame later', () => {
  const watched = new Map<Element, ResizeObserverCallback[]>()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(readonly told: ResizeObserverCallback) {}
      observe(element: Element) {
        watched.set(element, [...(watched.get(element) ?? []), this.told])
      }
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', () => 1) // the next frame does not come
  stubFetch({ '/app/prefs': {} })
  window.history.replaceState(null, '', '/#/workspaces')
  const prefs = new PrefsStore(async () => {})
  const store = new WorkbenchStore(prefs, memoryLayouts().store, new History())
  const { container } = render(
    <Providers socket={fakeSocket()} prefs={prefs}>
      <WorkbenchProvider store={store}>
        <Workbench />
      </WorkbenchProvider>
    </Providers>,
  )
  const resize = (width: number, height: number) =>
    act(() => watched.get(container.querySelector('.dv-shell')!)?.forEach((told) => told([{ contentRect: { width, height } } as ResizeObserverEntry], {} as ResizeObserver)))

  resize(1200.4, 700)
  expect([store.api?.width, store.api?.height]).toEqual([1200, 700])
  resize(0, 0) // hidden: it keeps the size it had
  expect([store.api?.width, store.api?.height]).toEqual([1200, 700])
})
