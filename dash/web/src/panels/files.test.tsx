// Files (E10): the files a run touched by tasks, tries and findings, as forge-ui's heatmap counts them;
// sorted, filtered, and each opening the diff at it.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FilesAnswer, RunFindings } from '@/lib/files'
import { findingsByFile, level, pathOfLocation } from '@/lib/files'
import type { RunDetail } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runDetail } from '@/test/runs'
import FilesPanel from './files'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

function filesAnswer(): FilesAnswer {
  return {
    run: 'k1',
    files: [
      { path: 'auth/tokens.py', dir: 'auth', planned_by: ['token-model'], touched_by: ['token-model', 'tests'], drift_by: [], conflict_by: [] },
      { path: 'tests/test_tokens.py', dir: 'tests', planned_by: ['tests'], touched_by: ['tests'], drift_by: [], conflict_by: [] },
      { path: 'README.md', dir: '', planned_by: [], touched_by: [], drift_by: ['tests'], conflict_by: [] },
      { path: 'docs/auth.md', dir: 'docs', planned_by: ['token-model'], touched_by: [], drift_by: [], conflict_by: [] },
    ],
    planned_dirs: [],
    tasks: [
      {
        id: 'token-model',
        wave: 1,
        status: 'MERGED',
        planned: ['auth/tokens.py', 'docs/auth.md'],
        planned_all: false,
        attempts: [
          { attempt: 1, execution: 'qa-1', files: ['auth/tokens.py'] },
          { attempt: 2, execution: 'qa-2', files: ['auth/tokens.py'] },
        ],
        current: ['auth/tokens.py'],
        drift: [],
        conflicts: [],
      },
      {
        id: 'tests',
        wave: 2,
        status: 'RUNNING',
        planned: ['tests/test_tokens.py'],
        planned_all: false,
        attempts: [{ attempt: 1, execution: 'qa-3', files: ['tests/test_tokens.py', 'auth/tokens.py'] }],
        current: ['tests/test_tokens.py'],
        drift: ['README.md'],
        conflicts: [],
      },
    ],
    truncated: false,
    warnings: [],
  }
}

function runFindings(): RunFindings {
  const listed = (id: string, severity: string, location: string) => ({ id, severity, status: 'CONFIRMED', location, summary: `- [${severity}][CONFIRMED] ${location} — a finding.` })
  return {
    run: 'k1',
    available: true,
    tasks: [
      {
        id: 'token-model',
        reviews: [
          { kind: 'primary', execution: 'qa-1', attempt: 1, spec: 'opus', verdict: 'FAIL', findings: [listed('qa-1:0', 'P2', 'auth/tokens.py:10'), listed('qa-1:1', 'P1', './auth/tokens.py:42')] },
        ],
      },
    ],
    final_reviews: [{ name: 'final-review-1-2', execution: 'qa-f', spec: 'opus', verdict: 'PASS', outdated: false, findings: [listed('qa-f:0', 'P3', 'tests/test_tokens.py:3')] }],
    truncated: [],
    warnings: [],
  }
}

async function open(run: RunDetail = runDetail()) {
  const h = await renderPanel(<FilesPanel />, {
    values: { selection: { run: 'k1', task: null } },
    routes: { '/api/runs/k1/files': filesAnswer(), '/api/runs/k1/findings': runFindings() },
  })
  h.send('run:k1', run)
  await screen.findByRole('list', { name: 'Files the run touched' })
  await waitFor(() => expect(screen.getAllByText(/finding/).length).toBeGreaterThan(0))
  return h
}

const rows = () => within(screen.getByRole('list', { name: 'Files the run touched' })).getAllByRole('button')
const paths = () => rows().map((row) => row.firstElementChild?.textContent)

describe('Files', () => {
  it('lists the files the run touched, by how many tasks, tries and findings, as forge-ui counts them', async () => {
    await open()
    expect(paths()).toEqual(['auth/tokens.py', 'tests/test_tokens.py', 'README.md']) // docs/auth.md was only planned
    expect(rows()[0]).toHaveTextContent('2 tasks · 3 tries2 findings')
    expect(within(rows()[0]).getByRole('img')).toHaveAccessibleName('tasks: 4 of 4')
    expect(rows()[1]).toHaveTextContent('1 task · 1 try1 finding')
    expect(within(rows()[1]).getByRole('img')).toHaveAccessibleName('tasks: 2 of 4')
    expect(rows()[2]).toHaveTextContent('drift1 task · 0 tries—')
    expect(screen.getByText('3 files')).toBeInTheDocument()
  })

  it('sorts by tasks, tries, findings or path, keeps the choice, and filters by path', async () => {
    const h = await open()
    const heat = screen.getByRole('combobox', { name: 'Heat by' })
    await userEvent.selectOptions(heat, 'By path')
    expect(paths()).toEqual(['README.md', 'auth/tokens.py', 'tests/test_tokens.py'])
    expect(h.saved.get('files.sort')).toBe('path')
    await userEvent.selectOptions(heat, 'By tries')
    expect(paths()).toEqual(['auth/tokens.py', 'tests/test_tokens.py', 'README.md'])
    expect(within(rows()[1]).getByRole('img')).toHaveAccessibleName('tries: 2 of 4') // 1 of 3
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter files by path' }), 'TEST')
    expect(paths()).toEqual(['tests/test_tokens.py'])
    expect(screen.getByText('1 of 3 files')).toBeInTheDocument()
  })

  it("opens the whole run's diff at a file, or that of the last task that touched it when nothing merged yet", async () => {
    const h = await open()
    const openPanel = vi.spyOn(h.store, 'openPanel')
    await userEvent.click(rows()[0])
    expect(h.store.selection.getDiff()).toMatchObject({ run: 'k1', url: '/api/runs/k1/diff', file: 'auth/tokens.py' })
    expect(openPanel).toHaveBeenCalledWith('diff')
    cleanup()
    const early = await open(runDetail({ tasks: runDetail().tasks.map((task) => ({ ...task, status: 'RUNNING', merged_at: null })) }))
    await userEvent.click(rows()[0])
    expect(early.store.selection.getDiff()).toMatchObject({ url: '/api/runs/k1/tasks/tests/diff', file: 'auth/tokens.py' })
  })
})

describe('files helpers', () => {
  it('reads the file a location names, and counts findings by file', () => {
    expect(pathOfLocation('ui/reader.py:42')).toBe('ui/reader.py')
    expect(pathOfLocation('a/ui/reader.py:10-12')).toBe('ui/reader.py')
    expect(pathOfLocation('.\\ui\\reader.py')).toBe('ui/reader.py')
    expect(pathOfLocation(null)).toBeNull()
    expect(Object.fromEntries(findingsByFile(runFindings()))).toEqual({
      'auth/tokens.py': { count: 2, worst: 'P1' },
      'tests/test_tokens.py': { count: 1, worst: 'P3' },
    })
  })

  it('counts those of a run in several repositories by the names that its files have there', () => {
    const { tasks, final_reviews, ...rest } = runFindings()
    const both: RunFindings = { ...rest, final_reviews, tasks: tasks.map((one) => ({ ...one, repo: 'api' })) }
    const ofRun = final_reviews.flatMap(({ findings }) => findings.map(({ location }) => pathOfLocation(location)))
    const counted = [...findingsByFile(both).keys()]
    expect(counted).toContain('api/auth/tokens.py')
    expect(counted.filter((path) => !path.startsWith('api/')).every((path) => ofRun.includes(path))).toBe(true)
  })

  it('steps a value out of four against the largest', () => {
    expect([0, 1, 2, 3, 4, 8].map((n) => level(n, 8))).toEqual([0, 1, 1, 2, 2, 4])
    expect(level(3, 0)).toBe(0)
  })
})
