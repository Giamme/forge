// What the menu of a run's row has.
import { describe, expect, it, vi } from 'vitest'
import { runSummary } from '@/test/runs'
import { runEntries } from './row-entries'
import type { WorkbenchStore } from './store'

describe('the menu of a run', () => {
  it('leads to the chat that started it, where one did', () => {
    const openRun = vi.fn()
    const entries = (over: Parameters<typeof runSummary>[0]) => runEntries({ openRun } as unknown as WorkbenchStore, runSummary({ counts: { MERGED: 2 }, ...over }))
    const titles = (over: Parameters<typeof runSummary>[0]) => entries(over).map((entry) => entry.title)
    expect(titles({ origin: { kind: 'session', harness: 'claude', session: 's-1' } })).toEqual(['Open', 'Its chat', 'Copy its id'])
    expect(titles({ origin: { kind: 'hand' } })).toEqual(['Open', 'Copy its id'])
    expect(titles({})).toEqual(['Open', 'Copy its id'])
    void entries({ origin: { kind: 'chat', key: 'c1' } })
      .find((entry) => entry.title === 'Its chat')!
      .run!()
    expect(openRun).toHaveBeenCalledWith('k1', 'chat')
  })
})
