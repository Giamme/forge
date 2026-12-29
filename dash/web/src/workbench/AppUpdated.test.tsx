// Forge updated under an open window: the window says so once the app that answers is another build, for as long as it
// is one, and has the way to the new version.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { fakeSocket, FakeWebSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { AppUpdated } from './AppUpdated'
import { WorkbenchProvider } from './context'
import { StatusBar } from './StatusBar'

let mounted: Mounted | undefined
afterEach(() => {
  cleanup()
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
})

function renderBar() {
  stubFetch({})
  mounted = mountWorkbench({}, [], '')
  render(
    <Providers socket={fakeSocket()} prefs={mounted.prefs}>
      <WorkbenchProvider store={mounted.store}>
        <Toaster>
          <StatusBar connection="open" />
          <AppUpdated />
        </Toaster>
      </WorkbenchProvider>
    </Providers>,
  )
  // answers has the app of a build answer: the first time as the page loads, then after it was away.
  return async (build?: string) => {
    const before = FakeWebSocket.last()
    if (before.sent.length || before.readyState) {
      act(() => before.drop())
      await waitFor(() => expect(FakeWebSocket.last()).not.toBe(before))
    }
    act(() => {
      FakeWebSocket.last().open()
      FakeWebSocket.last().deliver({ type: 'hello', data: { app: 'forge-dash', version: '0.25', build } })
    })
  }
}
const notice = () => screen.queryByText('Forge was updated')
const item = () => screen.queryByRole('button', { name: 'Updated, load again' })

describe('forge updated under an open window', () => {
  it('says so, in a notice that stays and in the status bar, until the page’s own build answers', async () => {
    const answers = renderBar()
    await answers('one')
    await answers('one') // the app started again
    expect(notice()).toBeNull()
    expect(item()).toBeNull()
    await answers('two')
    expect(await screen.findByText('Forge was updated')).toBeInTheDocument()
    const toast = screen.getByText('Forge was updated').closest<HTMLElement>('[data-slot=toast]')!
    expect(within(toast).getByRole('button', { name: 'Load it again' })).toBeInTheDocument()
    fireEvent.click(toast.querySelector('[data-slot=toast-close]')!)
    await waitFor(() => expect(notice()).toBeNull())
    expect(item()).toBeInTheDocument()
    await answers('one')
    expect(item()).toBeNull()
  })

  it('says nothing where a build is not known', async () => {
    const answers = renderBar()
    await answers('unknown')
    await answers('two')
    await answers()
    expect(notice()).toBeNull()
    expect(item()).toBeNull()
  })
})
