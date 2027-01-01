import { act, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { renderPanel } from '@/test/panel'
import { inTwo, runSummary } from '@/test/runs'
import { useRepos } from './repos'

const List = ({ current = '' }) => <output>{useRepos(current).map(({ label }) => label).join(' ')}</output>

it('a run may start where one worked last, in a project that none worked in, and last in one that is a plain folder still', async () => {
  const row = (name: string, over = {}) => ({ id: name, name, root: `/w/${name}`, exists: true, runs: 0, live: 0, opened: 1, ...over })
  const projects = [row('opened', { git: true }), row('notes', { git: false }), row('older'), row('gone', { exists: false, runs: 1 }), row('shop', { runs: 2, git: true })]
  const h = await renderPanel(<List current="/w/typed" />, { routes: { '/api/projects': { projects } } })
  const run = (name: string, updated: number) => runSummary({ key: `${name}${updated}`, repo: `/w/${name}`, repo_root: `/w/${name}`, updated })
  h.send('runs', { runs: [run('gone', 9), run('shop', 5), run('site', 7)] })
  await act(async () => {})
  expect(await screen.findByText('typed site shop opened older notes')).toBeInTheDocument()
})

it('has each repository of a run that worked in several', async () => {
  const h = await renderPanel(<List />, { routes: { '/api/projects': { projects: [] } } })
  h.send('runs', { runs: [runSummary({ ...inTwo(), key: 'both', updated: 9 }), runSummary({ key: 'shop', repo: '/src/shop', repo_root: '/src/shop', updated: 5 })] })
  await act(async () => {})
  expect(await screen.findByText('web api shop')).toBeInTheDocument()
})

it('names a repository once on Windows, where git writes its folder with / and the system does not', async () => {
  const projects = [{ id: 'shop', name: 'shop', root: 'C:/code/shop', exists: true, runs: 0, live: 0, git: true }]
  const h = await renderPanel(<List current={'C:\\code\\shop'} />, { routes: { '/api/projects': { projects } } })
  h.send('runs', { runs: [] })
  await act(async () => {})
  expect(await screen.findByText('shop')).toBeInTheDocument()
})
