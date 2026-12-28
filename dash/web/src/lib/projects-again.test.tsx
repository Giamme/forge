// A project in which no run can start yet: what lets one start happens outside the app, or in one of its terminals.
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderPanel } from '@/test/panel'
import { RAN, YOUNG } from './fresh'
import { PROJECTS, useProjects, useProjectsAgain, type ProjectRow } from './projects'

const NOTES: ProjectRow = { id: '0a1b2c3d', name: 'notes', root: '/src/notes', exists: true, git: true, runs: 0, live: 0, last: null, opened: 5 }

function Listed() {
  const projects = useProjects()[0].value?.projects
  useProjectsAgain(projects)
  return <p>{projects?.map(({ name, exists, git }) => `${name}: ${exists ? (git ? 'ready' : 'no repository') : 'gone'}`).join(', ') ?? 'reading'}</p>
}

async function render(first: Partial<ProjectRow>, said: string, picked: string | null = null) {
  let list = [{ ...NOTES, ...first }]
  const h = await renderPanel(
    <>
      <Listed />
      <div className="xterm">
        <textarea aria-label="Terminal" />
      </div>
    </>,
    { values: { 'projects.picked': picked }, routes: { [`GET ${PROJECTS}`]: () => ({ projects: list }) } },
  )
  h.send('runs', { runs: [] })
  await screen.findByText(said)
  const [start, clock] = [Date.now(), vi.spyOn(Date, 'now')]
  clock.mockReturnValue(start)
  const asked = () => h.fetch.mock.calls.filter(([path]) => path === PROJECTS).length
  const before = asked()
  return {
    becomes: (next: Partial<ProjectRow>) => (list = [{ ...NOTES, ...next }]),
    later: (ms: number) => clock.mockReturnValue(start + ms),
    again: () => asked() - before,
    settled: () => act(() => new Promise((resolve) => setTimeout(resolve, 80))),
  }
}

afterEach(() => vi.restoreAllMocks())

it('is a repository a moment after git init in a terminal of the app', async () => {
  const h = await render({ git: false }, 'notes: no repository')
  h.becomes({ git: true })
  fireEvent.keyDown(screen.getByLabelText('Terminal'), { key: 'Enter' })
  expect(await screen.findByText('notes: ready', undefined, { timeout: RAN + 1000 })).toBeInTheDocument()
  // Then nothing is left to wait for.
  h.later(10 * YOUNG)
  const asked = h.again()
  fireEvent.focus(window)
  await h.settled()
  expect(h.again()).toBe(asked)
})

it('is one when the person comes back from a terminal of their own', async () => {
  const h = await render({ git: false }, 'notes: no repository')
  h.becomes({ git: true })
  h.later(YOUNG + 1)
  fireEvent.focus(window)
  expect(await screen.findByText('notes: ready')).toBeInTheDocument()
})

it('is there again once its folder is back, if it is the picked one', async () => {
  const h = await render({ exists: false, git: null }, 'notes: gone', NOTES.id)
  h.becomes({})
  h.later(YOUNG + 1)
  fireEvent.focus(window)
  expect(await screen.findByText('notes: ready')).toBeInTheDocument()
})

it('is not asked for again and again because the folder of an old one is gone', async () => {
  const h = await render({ exists: false, git: null }, 'notes: gone')
  h.later(YOUNG + 1)
  fireEvent.focus(window)
  await h.settled()
  expect(h.again()).toBe(0)
})
