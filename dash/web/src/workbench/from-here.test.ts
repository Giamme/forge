// What ends after the person has gone elsewhere takes them nowhere: a notice says so, with a key that goes.
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { fromHere } from './from-here'
import { useMakeWorkspace } from './new-workspace'
import type { WorkbenchStore } from './store'
import { TEMPLATE_BY_ID } from './templates'
import { terminalFor, tileFor } from './terminal-for'

vi.mock('@/lib/live', async (original) => ({ ...(await original<typeof import('@/lib/live')>()), useRuns: () => ({ value: { runs: [] } }) }))

let m: Mounted
const notices = () => vi.mocked(toast.add).mock.calls.map(([notice]) => notice)

function open(hash: string): WorkbenchStore {
  vi.spyOn(toast, 'add').mockReturnValue('')
  m = mountWorkbench({}, [], hash)
  return m.store
}

afterEach(() => {
  m.api.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('what a person waits for', () => {
  it('goes on at once while they are still there, also with another run picked', () => {
    const store = open('#/projects/p1/worktrees')
    const way = fromHere(store)
    act(() => void store.go('#/projects/p1/worktrees?run=k2&task=T1'))
    const on = vi.fn()
    way.go(on, 'It is there')
    expect(on).toHaveBeenCalledTimes(1)
    way.failed('It is not there', 'no space left')
    expect(notices()).toEqual([]) // the page itself says why
  })

  it('takes them nowhere from another page: a notice says so, and its key goes', () => {
    const store = open('#/projects/p1/worktrees')
    const way = fromHere(store)
    act(() => void store.go('#/runs/all'))
    const on = vi.fn()
    way.go(on, 'It is there')
    expect(on).not.toHaveBeenCalled()
    way.failed('It is not there', 'no space left')
    expect(notices()).toMatchObject([
      { title: 'It is there', actionProps: { children: 'Show' } },
      { title: 'It is not there', description: 'No space left.', data: { lamp: 'red' } },
    ])
    notices()[0].actionProps!.onClick!(undefined as never)
    expect(on).toHaveBeenCalledTimes(1)
  })
})

// late is a route that answers once the test says so.
function late(answer: unknown) {
  let give = () => {}
  const wait = new Promise<void>((resolve) => (give = resolve))
  return { route: () => wait.then(() => answer), give: () => give() }
}

describe('a terminal that starts late', () => {
  const claude = { id: 't1', title: 'claude', dir: '/shop', running: true }

  it('opens no drawer on the page they went to', async () => {
    const store = open('#/projects/p1/worktrees')
    const started = late(claude)
    stubFetch({ 'POST /app/terminals': started.route })
    const openPanel = vi.spyOn(store, 'openPanel').mockImplementation(() => {})
    const opening = terminalFor(store, { dir: '/shop' })
    act(() => void store.go('#/runs/all'))
    started.give()
    await opening
    expect(openPanel).not.toHaveBeenCalled()
    expect(notices()).toMatchObject([{ title: 'claude is open' }])
    notices()[0].actionProps!.onClick!(undefined as never)
    expect(openPanel).toHaveBeenCalledWith('terminals')
  })

  it('does not take them to Terminals', async () => {
    const store = open('#/library/harnesses/installed')
    const started = late(claude)
    stubFetch({ 'POST /app/terminals': started.route })
    const opening = tileFor(store, { dir: '/shop' })
    act(() => void store.go('#/runs/all'))
    started.give()
    await opening
    expect(store.address().path).toEqual(['runs', 'all'])
    expect(notices()).toMatchObject([{ title: 'claude is open in Terminals' }])
  })
})

describe('a workspace that is made late', () => {
  it('waits in Workspaces when they went elsewhere', async () => {
    const store = open('#/workspaces?get=new')
    const { result } = renderHook(() => useMakeWorkspace(store))
    const template = Object.values(TEMPLATE_BY_ID).find((t) => t && !t.run)!
    act(() => result.current.make(template))
    act(() => void store.go('#/runs/all'))
    await vi.waitFor(() => expect(notices()).toMatchObject([{ title: `${template.name} is in Workspaces` }]))
    expect(store.address().path).toEqual(['runs', 'all'])
    act(() => notices()[0].actionProps!.onClick!(undefined as never))
    expect(store.address().path[0]).toBe('workspaces')
    expect(store.address().path).toHaveLength(2)
  })
})
