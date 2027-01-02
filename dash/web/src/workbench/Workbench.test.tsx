// The dock and the box the page gives it, and who has the keys as the app starts. jsdom has no layout: the test says when
// the box has a new size.
import { act, render, waitFor } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { PrefsStore } from '@/lib/prefs'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { memoryLayouts } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { History } from './history'
import { WorkbenchStore } from './store'
import { Workbench } from './Workbench'

afterEach(() => vi.unstubAllGlobals())

function setUp(address: string, beside?: ReactNode) {
  stubFetch({ '/app/prefs': {} })
  window.history.replaceState(null, '', `/${address}`)
  const prefs = new PrefsStore(async () => {})
  const store = new WorkbenchStore(prefs, memoryLayouts().store, new History())
  const page = (
    <Providers socket={fakeSocket()} prefs={prefs}>
      <WorkbenchProvider store={store}>
        {beside}
        <Workbench />
      </WorkbenchProvider>
    </Providers>
  )
  return { store, page }
}

// box is the one that the dock fills: the test says when it has another size.
function box() {
  const watched = new Map<Element, Set<ResizeObserverCallback>>()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private elements: Element[] = []
      constructor(readonly told: ResizeObserverCallback) {}
      observe(element: Element) {
        this.elements.push(element)
        watched.set(element, (watched.get(element) ?? new Set()).add(this.told))
      }
      unobserve() {}
      disconnect() {
        for (const element of this.elements) watched.get(element)?.delete(this.told)
      }
    },
  )
  vi.stubGlobal('requestAnimationFrame', () => 1) // the next frame does not come
  return {
    of: (container: HTMLElement) => (width: number, height: number) =>
      act(() => watched.get(container.querySelector('.dv-shell')!)?.forEach((told) => told([{ contentRect: { width, height } } as ResizeObserverEntry], {} as ResizeObserver))),
  }
}

it('fills its box in the frame that draws it, not a frame later', () => {
  const dock = box()
  const { store, page } = setUp('#/workspaces')
  const { container } = render(page)
  const resize = dock.of(container)

  resize(1200.4, 700)
  expect([store.api?.width, store.api?.height]).toEqual([1200, 700])
  resize(0, 0) // hidden: it keeps the size it had
  expect([store.api?.width, store.api?.height]).toEqual([1200, 700])
})

// A page that took the room of the one before had its panels drawn twice, and its table show a column more for a moment.
it('has the size of each page before anything is in it, once it knows it', () => {
  const dock = box()
  const { store, page } = setUp('#/workspaces')
  const { container } = render(page)
  const resize = dock.of(container)
  const size = () => [store.api?.width, store.api?.height]
  const go = (address: string) => act(() => void store.go(address))

  resize(1200, 700)
  go('#/settings/general')
  expect(size()).toEqual([1200, 700])
  resize(900, 660)
  go('#/workspaces')
  expect(size()).toEqual([1200, 700])
  go('#/settings/general')
  expect(size()).toEqual([900, 660])
  // The box has another size by now: its page is asked again, and says so.
  resize(880, 660)
  expect(size()).toEqual([880, 660])
  go('#/workspaces')
  go('#/settings/general')
  expect(size()).toEqual([880, 660])
  // In a window of another size nothing is known yet.
  vi.stubGlobal('innerWidth', 1500)
  go('#/workspaces')
  expect(size()).toEqual([880, 660])
})

// The page from its sources (serve --dev) runs in StrictMode, where React undoes and does each effect again.
it('keeps the store on its dock in StrictMode, so that the page follows its address', () => {
  const { store, page } = setUp('#/workspaces')
  const { unmount } = render(<StrictMode>{page}</StrictMode>)
  expect(store.api).toBeTruthy()
  act(() => void store.go('#/library'))
  expect(store.resolved?.page.id).toBe('library/models')
  unmount()
  expect(store.api).toBeFalsy()
})

// Page Down, Space and Tab would do nothing until the first press.
it('gives the keys to the panel of the first page, but never takes them from what has them', async () => {
  const first = setUp('#/home')
  const { container, unmount } = render(first.page)
  await waitFor(() => expect(container.querySelector('.dv-active-group')).toContainElement(document.activeElement as HTMLElement))
  unmount()

  const second = setUp('#/home', <input aria-label="Name" autoFocus />)
  const { getByRole } = render(second.page)
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  expect(getByRole('textbox', { name: 'Name' })).toHaveFocus()
})
