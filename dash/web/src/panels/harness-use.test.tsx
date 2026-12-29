// In use and History (G4): what uses each harness and where it opens, and what the app did to the harnesses.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HistoryRecord } from '@/lib/harnesses'
import { wantedTerminal } from '@/lib/terminals'
import { FakeWebSocket } from '@/test/fakes'
import { report, harnessUse } from '@/test/harnesses'
import { renderPanel } from '@/test/panel'
import type { PanelDef } from '@/workbench/panels'
import HarnessHistoryPanel from './harness-history'
import { whatText } from './harness-logic'
import HarnessUsePanel from './harness-use'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const DEF = { id: 'x' } as PanelDef

describe('In use', () => {
  const uses = [
    harnessUse(),
    harnessUse({ harness: 'claude', kind: 'agent', title: 'docs · dwarf', detail: 'add auth', model: 'opus', since: Date.now() - 380_000, run: 'k1', task: 'docs', session: undefined }),
  ]

  it('lists the sessions and agents using a harness, all or those of one', async () => {
    const m = await renderPanel(<HarnessUsePanel def={DEF} />, { routes: { '/app/harnesses/usage': { uses } } })
    m.event('harnesses', report())
    expect(await screen.findByText("1 session of yours and 1 of forge's agents at work")).toBeInTheDocument()
    const codex = screen.getByRole('region', { name: 'codex' })
    expect(within(codex).getByRole('button', { name: /^open codex · forge · sol Your session/ })).toBeInTheDocument()
    // a forge agent by its task and its role, in the words the runs' pages use
    const claude = screen.getByRole('region', { name: 'claude' })
    expect(within(claude).getByRole('button', { name: 'running docs Implementer add auth opus 6m' })).toBeInTheDocument()
    const which = within(screen.getByRole('group', { name: 'Which harness' }))
    expect(which.getAllByRole('button').map((key) => key.textContent)).toEqual(['All2', 'codex1', 'claude1'])
    fireEvent.click(which.getByRole('button', { name: /codex/ }))
    expect(screen.queryByRole('region', { name: 'claude' })).toBeNull()
    expect(screen.getByText('1 session of yours at work')).toBeInTheDocument()
  })

  it('asks for no harness while only one is at work', async () => {
    await renderPanel(<HarnessUsePanel def={DEF} />, { routes: { '/app/harnesses/usage': { uses: uses.slice(0, 1) } } })
    expect(await screen.findByText('1 session of yours at work')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Which harness' })).toBeNull()
  })

  it('opens a session in Terminals and an agent in Session', async () => {
    const m = await renderPanel(<HarnessUsePanel def={DEF} />, { routes: { '/app/harnesses/usage': { uses } } })
    const open = vi.spyOn(m.store, 'openPanel')
    m.event('harnesses', report())
    fireEvent.click(await screen.findByRole('button', { name: /codex · forge · sol/ }))
    expect(open).toHaveBeenCalledWith('terminals')
    expect(wantedTerminal()?.id).toBe('t1')
    fireEvent.click(screen.getByRole('button', { name: /docs Implementer/ }))
    expect(open).toHaveBeenLastCalledWith('session')
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 'docs' })
  })

  it('says when nothing uses a harness, and when forge agents could not be read', async () => {
    const m = await renderPanel(<HarnessUsePanel def={DEF} />, { routes: { '/app/harnesses/usage': { uses: [], detail: "forge's agents could not be read: down" } } })
    m.event('harnesses', report())
    expect(await screen.findByText('Nothing uses a harness now')).toBeInTheDocument()
    expect(screen.getByText("forge's agents could not be read: down")).toBeInTheDocument()
  })
})

describe('History', () => {
  const at = new Date(2026, 11, 14, 10, 0).getTime()
  const records: HistoryRecord[] = [
    { at, harness: 'claude', action: 'update', from: '2.1.312', to: '2.1.349', result: 'done', detail: 'forge doctor finds it' },
    { at, harness: 'codex', action: 'update', from: '0.178.0', to: '0.178.0', result: 'failed', detail: 'npm error EACCES' },
    { at, harness: 'forge', action: 'link', result: 'done', detail: 'forge install linked forge into the harnesses it found' },
    { at, harness: 'antigravity', action: 'install', to: '1.2.0', result: 'done', detail: 'forge doctor finds it' },
  ]

  it('says what each record did, the failed ones too', () => {
    expect(records.map(whatText)).toEqual([
      '2.1.312 → 2.1.349, forge doctor finds it',
      'update failed, 0.178.0 stays: npm error EACCES',
      'forge install linked forge into the harnesses it found',
      'installed 1.2.0, forge doctor finds it',
    ])
  })

  it('reads the history, then follows it live', async () => {
    const m = await renderPanel(<HarnessHistoryPanel def={DEF} />, { routes: { '/app/harnesses/history': { records } } })
    const list = await screen.findByRole('list', { name: 'History' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(4)
    expect(within(list).getAllByRole('img', { name: 'failed' })).toHaveLength(1)
    m.event('harness-history', [{ at, harness: 'grok', action: 'update', from: '0.4.1', to: '0.4.2', result: 'done' }, ...records])
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(5))
    expect(within(list).getByText('0.4.1 → 0.4.2')).toBeInTheDocument()
  })

  it('says so when nothing was done yet', async () => {
    await renderPanel(<HarnessHistoryPanel def={DEF} />, { routes: { '/app/harnesses/history': { records: [] } } })
    expect(await screen.findByText('Nothing done yet')).toBeInTheDocument()
  })
})
