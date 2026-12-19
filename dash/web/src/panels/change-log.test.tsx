// Change log (E11): the run's control.log, newest first, with who made each change.
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { controlsAnswer, runDetail } from '@/test/runs'
import ChangeLogPanel from './change-log'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

describe('Change log', () => {
  it("lists the run's changes with who made each, and reads them again when the run moves", async () => {
    const at = new Date(2026, 11, 16, 10, 44).getTime() / 1000
    const log = [
      { at: at + 480, actor: 'ui', action: 'set', task: null, key: 'max-parallel', value: '4', previous: '2' },
      { at, actor: 'ayoub', action: 'pin', task: 'tests', key: 'pin', value: 'opus:high', previous: null },
    ]
    const h = await renderPanel(<ChangeLogPanel />, {
      values: { selection: { run: 'k1', task: null } },
      routes: { '/api/runs/k1/controls': controlsAnswer({ log }) },
    })
    h.send('run:k1', runDetail())
    const list = await screen.findByRole('list', { name: 'Changes, newest first' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([expect.stringContaining('ui'), expect.stringContaining('ayoub')])
    expect(within(items[0]).getByText('At once')).toBeInTheDocument()
    expect(within(items[0]).getByText('· 2 → 4')).toBeInTheDocument()
    expect(within(items[1]).getByText('Pin · tests')).toBeInTheDocument()
    expect(within(items[1]).getByText('· no pin → opus:high')).toBeInTheDocument()
    const reads = () => h.fetch.mock.calls.filter(([path]) => path === '/api/runs/k1/controls').length
    const before = reads()
    h.send('run:k1', runDetail({ updated: runDetail().updated! + 30 })) // a change made in a terminal
    await vi.waitFor(() => expect(reads()).toBe(before + 1))
  })

  it('says so when nothing changed yet', async () => {
    const h = await renderPanel(<ChangeLogPanel />, {
      values: { selection: { run: 'k1', task: null } },
      routes: { '/api/runs/k1/controls': controlsAnswer() },
    })
    h.send('run:k1', runDetail())
    expect(await screen.findByText(/No change yet/)).toBeInTheDocument()
  })
})
