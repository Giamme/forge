// A folder is made a repository that a run can work in by a question that says what goes in, wherever a run was wanted.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { CommandState, Takes } from '@/lib/commands'
import { draftNow } from '@/lib/plans'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { useWorkbench } from './context'
import { useReadyForRuns, useRunHere } from './ready-for-runs'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const takes = (over: Partial<Takes> = {}): Takes => ({ root: '/w/lemonade', new: true, files: 1204, bytes: 3_400_000, ...over })

// Two keys: one makes the folder a repository, or its first commit, and the other starts a run in it.
function Keys({ commit, git }: { commit?: boolean; git?: boolean }) {
  const makeReady = useReadyForRuns()
  const runHere = useRunHere(useWorkbench())
  return (
    <>
      <button onClick={() => makeReady('/w/lemonade', { commit })}>Make it</button>
      <button onClick={() => runHere({ root: '/w/lemonade', git })}>Run</button>
    </>
  )
}

async function keys(found: Takes, props = {}) {
  const asked: unknown[] = []
  let lists = 0
  const state = (over: Partial<CommandState> = {}): CommandState => ({
    id: 'c1', kind: 'repository.start', line: 'git init /w/lemonade', copy: '', state: 'prepared', output: [], prepared: 1, timeout: 300, takes: found, ...over,
  })
  const h = await renderPanel(<Keys {...props} />, {
    routes: {
      'GET /api/projects': () => ({ projects: [{ id: 'l', name: 'lemonade', root: '/w/lemonade', exists: true, runs: 0, live: 0, git: ++lists > 1 }] }),
      'POST /app/commands': (body: unknown) => {
        asked.push(body)
        return state()
      },
      'POST /app/commands/c1/run': state({ state: 'running' }),
    },
  })
  const press = async (key: string) => {
    await userEvent.click(screen.getByRole('button', { name: key }))
    return screen.findByRole('alertdialog')
  }
  const yes = async (dialog: HTMLElement, key: string) => {
    await waitFor(() => expect(within(dialog).getByRole('button', { name: key })).toBeEnabled())
    fireEvent.click(within(dialog).getByRole('button', { name: key }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', state({ state: 'done', exit: 0 }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  }
  return { h, asked, press, yes }
}

it('says what the first commit takes in, what stays out and which files to look at first', async () => {
  const { asked, press, yes } = await keys(takes({ out: ['node_modules/', '.env'], secrets: ['a.pem', 'b.pem', 'c.pem', 'd.pem', 'e.pem'] }))
  const dialog = await press('Make it')
  expect(within(dialog).getByRole('heading', { name: 'Make lemonade a git repository?' })).toBeInTheDocument()
  expect(await within(dialog).findByText('The first commit takes in 1,204 files, 3 MB, and leaves out node_modules and .env.')).toBeInTheDocument()
  expect(within(dialog).getByText(/^Look at a\.pem, b\.pem, c\.pem and 2 more first/)).toBeInTheDocument()
  expect(asked).toEqual([{ kind: 'repository.start', dir: '/w/lemonade' }])
  await yes(dialog, 'Make it one')
})

it.each([
  [{ files: 0, bytes: 0 }, 'The first commit is empty, as the folder is.'],
  [{ files: 0, bytes: 0, out: ['node_modules/'] }, 'The first commit takes in nothing, and leaves out node_modules.'],
  [{ files: 1, bytes: 900 }, 'The first commit takes in 1 file, 1 KB.'],
])('of %o it says so', async (found, words) => {
  const { press } = await keys(takes(found))
  expect(await within(await press('Make it')).findByText(words)).toBeInTheDocument()
})

it('names the commit where only that is missing', async () => {
  const { press, yes } = await keys(takes({ new: false }), { commit: true })
  const dialog = await press('Make it')
  expect(within(dialog).getByRole('heading', { name: 'Make the first commit in lemonade?' })).toBeInTheDocument()
  await yes(dialog, 'Make the commit')
})

it('starts a run in a project at once, and in a plain folder once that is a repository', async () => {
  const { h, press, yes } = await keys(takes(), { git: false })
  const go = vi.spyOn(h.store, 'go')
  const dialog = await press('Run')
  expect(go).not.toHaveBeenCalled()
  await yes(dialog, 'Make it one')
  expect(go).toHaveBeenCalledWith('#/new/describe')
  expect(draftNow(h.prefs).repo).toBe('/w/lemonade')
})

it('asks nothing where there is a repository', async () => {
  const { h, asked } = await keys(takes(), { git: true })
  const go = vi.spyOn(h.store, 'go')
  await userEvent.click(screen.getByRole('button', { name: 'Run' }))
  expect(go).toHaveBeenCalledWith('#/new/describe')
  expect(asked).toEqual([])
})
