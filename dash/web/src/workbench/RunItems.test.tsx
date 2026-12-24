// The menus that pick a run: runs that share a goal are told apart by their project and by when they last changed.
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { testPrefs } from '@/test/prefs'
import { runSummary, whole } from '@/test/runs'
import { RunItems } from './RunItems'

afterEach(() => vi.unstubAllGlobals())

const now = Date.now() / 1000

describe('the runs of a menu', () => {
  it('has those at work first, then the latest, twelve at most', async () => {
    stubFetch({ '/app/prefs': {} })
    const pick = vi.fn()
    render(
      <Providers socket={fakeSocket()} prefs={testPrefs().prefs}>
        <DropdownMenu open>
          <DropdownMenuContent>
            <RunItems onPick={pick} />
          </DropdownMenuContent>
        </DropdownMenu>
      </Providers>,
    )
    expect(await screen.findByRole('menuitem')).toHaveTextContent('Reading the runs.')
    const old = Array.from({ length: 12 }, (_, i) => runSummary({ key: `o${i}`, goal: 'Older one', repo: 'shop', repo_root: '/src/shop', updated: now - 86400 * (5 + i), counts: { MERGED: 1 }, task_count: 1 }))
    const runs = [
      ...old,
      runSummary({ key: 'a', goal: 'Add a retry', repo: 'api', repo_root: '/src/api', updated: now - 2 * 3600 - 5, counts: { MERGED: 1 }, task_count: 1 }),
      runSummary({ key: 'b', goal: 'Add a retry', repo: 'web', repo_root: '/src/web', updated: now - 3 * 86400 - 5, counts: { RUNNING: 1 }, task_count: 1 }),
    ]
    const ws = FakeWebSocket.last()
    act(() => {
      ws.open()
      ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs }, 1) })
    })
    const items = screen.getAllByRole('menuitem')
    expect(items).toHaveLength(12)
    expect(items[0]).toHaveTextContent(/Add a retry\s*web · 3 d ago/)
    expect(items[1]).toHaveTextContent(/Add a retry\s*api · 2 h ago/)
    expect(items[2]).toHaveTextContent('shop · 5 d ago')
    await userEvent.click(items[1])
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ key: 'a' }))
  })
})
