import { act, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePickToDraw } from '@/workbench/context'
import { renderPanel } from '@/test/panel'
import { runDetail, task } from '@/test/runs'
import { HOLD, useRun } from './live'

afterEach(() => {
  vi.useRealTimers()
})

// Drawn is a panel that draws the picked run: how often it said that it reads one is what counts here.
const said: string[] = []
function Drawn() {
  const [picked] = usePickToDraw()
  const run = useRun(picked.run).value
  const words = run ? `${run.key}, ${picked.task ?? 'no task'}` : `reading ${picked.run ?? 'nothing'}`
  if (said.at(-1) !== words) said.push(words)
  return <p>{words}</p>
}

const run = (key: string) => runDetail({ key, tasks: [task({ id: 'login' })] })

async function drawn(picked: { run: string | null; task: string | null }) {
  said.length = 0
  return renderPanel(<Drawn />, { values: { selection: picked } })
}

describe('the pick a panel draws', () => {
  it('stays the run before until the next one was read, and then changes at once', async () => {
    const h = await drawn({ run: 'k1', task: 'login' })
    h.send('run:k1', run('k1'))
    act(() => h.store.selection.pickRun('k2'))
    expect(screen.getByText('k1, login')).toBeInTheDocument()
    h.send('run:k2', run('k2'))
    expect(screen.getByText('k2, no task')).toBeInTheDocument()
    expect(said).toEqual(['reading k1', 'k1, login', 'k2, no task'])
  })

  it('says that it reads a run that takes long, and draws it when it comes', async () => {
    const h = await drawn({ run: 'k1', task: null })
    h.send('run:k1', run('k1'))
    vi.useFakeTimers()
    act(() => h.store.selection.pickRun('k2'))
    act(() => void vi.advanceTimersByTime(HOLD - 1))
    expect(screen.getByText('k1, no task')).toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.getByText('reading k2')).toBeInTheDocument()
    h.send('run:k2', run('k2'))
    expect(screen.getByText('k2, no task')).toBeInTheDocument()
  })

  it('is the last run picked when they are picked quickly, and no run at once', async () => {
    const h = await drawn({ run: 'k1', task: null })
    h.send('run:k1', run('k1'))
    act(() => h.store.selection.pickRun('k2'))
    act(() => h.store.selection.pickRun('k3'))
    h.send('run:k3', run('k3'))
    expect(said).toEqual(['reading k1', 'k1, no task', 'k3, no task'])
    act(() => h.store.selection.pickRun(null))
    expect(screen.getByText('reading nothing')).toBeInTheDocument()
  })

  it('follows a task of the same run, and a run that cannot be read, without waiting', async () => {
    const h = await drawn({ run: 'k1', task: null })
    h.send('run:k1', run('k1'))
    act(() => h.store.selection.pickTask('login'))
    expect(screen.getByText('k1, login')).toBeInTheDocument()
    act(() => h.store.selection.pickRun('k2'))
    h.event('run:k2', { seq: 1, at: 0, error: 'not found' })
    expect(screen.getByText('reading k2')).toBeInTheDocument()
  })
})
