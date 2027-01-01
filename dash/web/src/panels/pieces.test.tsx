// Every place of the app an extension may add to (workbench/slots.json, Contract 10), in the panel that draws
// it: what an extension adds shows there, and gets what the row, the run or the project is about.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { SlotContext, SlotName } from '@/lib/extension-pieces'
import { syncAll } from '@/lib/extensions'
import { diffDetail } from '@/test/diffs'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { backgroundPage, harbor } from '@/test/pieces'
import { controlsAnswer, runDetail, runSummary, task } from '@/test/runs'
import { contextOf } from '@/workbench/extension-frames'
import { PageHeader } from '@/workbench/PageHeader'
import { registry } from '@/workbench/registry'
import { RunStrip } from '@/workbench/RunStrip'
import slots from '@/workbench/slots.json'
import ChatPanel from './chat'
import DiffPanel from './diff'
import EveryRunPanel from './every-run'
import FindingsPanel from './findings'
import InspectorPanel from './inspector'
import NeedsYouPanel from './needs-you'
import ProjectRunsPanel from './project-runs'
import ProjectsPanel from './projects'
import RunsPanel from './runs'
import SelectedRunPanel from './selected-run'
import StartRunPanel from './start-run'
import TaskControlsPanel from './task-controls'
import TasksPanel from './tasks'

afterEach(() => {
  cleanup()
  syncAll([], false)
  registry.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const ID = '1a2b3c4d'
const ROOT = '/src/payments-api'
const PROJECTS = { projects: [{ id: ID, name: 'payments-api', root: ROOT, exists: true, runs: 1, live: 0 }] }
const FINDING = { fp: 'aaaaaaaaaaaa', status: 'open', severity: 'P1', summary: 'Refund retries reuse the key', location: 'payments/refunds.py:42', run: 'k1', task: 'tests', at: 1, count: 1 }
const DIFF = '/api/runs/k1/tasks/token-model/diff'

const RUN: SlotContext = {
  project: ROOT,
  run: 'k1',
  status: 'running',
  branch: 'forge/20261216-101744-52e6-integration',
  base: 'main',
  goal: 'Add auth: middleware, token model, login route, and docs',
}

interface Place {
  ui: ReactNode
  about: SlotContext
  shows?: string // the row it is in, by its text; without it, the page
  values?: Record<string, unknown>
  send?: (h: PanelHarness) => void
  ready?: () => Promise<unknown> // what the panel reads first
}

const runs = (h: PanelHarness) => h.send('runs', { runs: [runSummary()] })
const run = (h: PanelHarness) => h.send('run:k1', runDetail())
const picked = (taskId: string | null = null) => ({ selection: { run: 'k1', task: taskId } })

const PLACES: [SlotName, string, Place][] = [
  ['app.header', 'the page header', { ui: <PageHeader />, about: { project: ROOT } }],
  ['runs.row', 'Runs', { ui: <RunsPanel />, about: RUN, shows: 'Add auth', send: runs }],
  ['runs.row', 'Every run', { ui: <EveryRunPanel />, about: RUN, shows: 'Add auth', send: runs }],
  ['runs.row', 'a project’s Runs tab', { ui: <ProjectRunsPanel />, about: RUN, shows: 'Add auth', send: runs }],
  ['run.header', 'a run’s page', { ui: <RunStrip runKey="k1" />, about: RUN, send: runs }],
  ['task.row', 'Tasks', { ui: <TasksPanel />, about: { project: ROOT, run: 'k1', task: 'tests', status: 'RUNNING' }, shows: 'Tests for the token model', values: picked(), send: run }],
  ['task.actions', 'Task controls', { ui: <TaskControlsPanel />, about: { project: ROOT, run: 'k1', task: 'token-model', status: 'MERGED' }, values: picked('token-model'), send: run }],
  [
    'needs-you.item',
    'Needs you',
    {
      ui: <NeedsYouPanel />,
      about: { project: ROOT, run: 'k1', task: 'deploy', status: 'EXTERNAL' },
      send: (h) => {
        h.send('runs', { runs: [runSummary({ counts: { EXTERNAL: 1 }, task_statuses: [{ id: 'deploy', status: 'EXTERNAL', difficulty: null, title: 'Deploy to staging', accepted: false }] })] })
        h.send('run:k1', runDetail({ tasks: [task({ id: 'deploy', title: 'Deploy to staging', status: 'EXTERNAL' })] }))
      },
    },
  ],
  [
    'finding.row',
    'Findings',
    { ui: <FindingsPanel />, about: { project: ROOT, finding: 'aaaaaaaaaaaa', title: 'Refund retries reuse the key', severity: 'P1', file: 'payments/refunds.py:42', status: 'open' }, shows: 'Refund retries' },
  ],
  ['project.row', 'Projects', { ui: <ProjectsPanel />, about: { project: ROOT }, shows: 'payments-api' }],
  ['diff.toolbar', 'a diff', { ui: <DiffPanel />, about: { project: ROOT, run: 'k1', task: 'token-model', file: 'ui/reader.py' }, values: { ...picked(), diff: { run: 'k1', url: DIFF } }, send: run, ready: () => screen.findByRole('region', { name: /^Diff of/ }) }],
]

const SECTIONS: [SlotName, string, Place][] = [
  ['run.sections', 'the Inspector', { ui: <InspectorPanel />, about: RUN, values: { ...picked(), 'inspector.tab': 'run' }, send: run }],
  ['run.sections', 'Selected run', { ui: <SelectedRunPanel />, about: RUN, values: picked(), send: run }],
  ['run.sections', 'Task, while none is picked', { ui: <TaskControlsPanel />, about: RUN, values: picked(), send: (h) => h.send('run:k1', runDetail({ tasks: [task()] })) }],
  ['project.sections', 'a project’s Runs tab', { ui: <ProjectRunsPanel />, about: { project: ROOT }, send: runs }],
]

const COMPOSERS: [SlotName, string, ReactNode][] = [
  ['composer', 'Start a run', <StartRunPanel key="start" />],
  ['composer', 'a planning chat', <ChatPanel key="chat" />],
]

// What an extension said is kept for the rows that come back: each test has one of its own.
let extensions = 0
async function draw({ ui, values = {}, send }: Pick<Place, 'ui' | 'values' | 'send'>, pieces: Parameters<typeof harbor>[0]) {
  const extension = harbor(pieces, { key: `user:harbor${++extensions}` })
  const page = backgroundPage(extension.key, { mark: () => ({ lamp: 'green', text: 'live' }) })
  onTestFinished(page.leave)
  syncAll([extension], true)
  const h = await renderPanel(ui, {
    values: { 'projects.picked': ID, ...values },
    routes: {
      '/api/projects': PROJECTS,
      [`/api/projects/${ID}/findings`]: { id: ID, rows: [FINDING], notes: [] },
      '/app/setup': { profiles: { default: { name: 'b' }, profiles: [{ name: 'b', default: true, body: { routing: { planner: 'opus:high', dwarf: { low: ['sol'] } } } }] } },
      '/api/runs/k1/controls': controlsAnswer(),
      '/api/agents?run=k1': { agents: [] },
      '/api/skills': { skills: [] },
      [DIFF]: diffDetail(),
    },
  })
  h.event('extensions', { dir: '/x', extensions: [extension] })
  send?.(h)
  return { h, page, key: extension.key }
}

describe('an extension’s key', () => {
  it.each(PLACES)('in %s shows in %s, and is told what it is about', async (slot, _where, place) => {
    const kinds = slots.find((s) => s.name === slot)!.kinds
    const { h, page, key } = await draw(place, [
      { id: 'key', slot, kind: 'key', title: 'Ship it', open: 'deploys' },
      ...(kinds.includes('mark') ? [{ id: 'mark', slot, kind: 'mark' as const, title: 'Its deploy' }] : []),
      ...(kinds.includes('menu') ? [{ id: 'entry', slot, kind: 'menu' as const, title: 'Its log', open: 'deploys' }] : []),
    ])
    const opened = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    await place.ready?.()
    if (place.shows) {
      const name = new RegExp(place.shows)
      const row = await waitFor(() => screen.getAllByText(name)[0].closest<HTMLElement>('[data-row]')!)
      expect(row).not.toBeNull()
      fireEvent.pointerEnter(row)
      fireEvent.click(within(row).getByRole('button', { name: 'Ship it', hidden: true }))
      // The keyboard finds the same in the row's menu, after what the app does.
      fireEvent.contextMenu(row)
      const menu = await screen.findByRole('menu')
      const items = within(menu).getAllByRole('menuitem').map((item) => item.textContent ?? '')
      expect(items.indexOf('Ship it')).toBeGreaterThan(0)
      expect(items).toContain('Its log')
    } else fireEvent.click(await screen.findByRole('button', { name: 'Ship it' }))
    await waitFor(() => expect(opened).toHaveBeenCalledWith('ext.harbor.deploys'))
    expect(contextOf(key, 'deploys')?.context).toEqual(place.about)
    if (!kinds.includes('mark')) return
    expect((await screen.findAllByTitle('Its deploy · Harbor'))[0]).toHaveTextContent('live')
    expect(page.asked[0]).toMatchObject({ piece: 'mark', rows: expect.arrayContaining([place.about]) as unknown, project: ROOT })
  })
})

describe('an extension’s section', () => {
  it.each(SECTIONS)('in %s shows below %s’s own, about the same', async (slot, _where, place) => {
    await draw(place, [{ id: 'section', slot, kind: 'section', title: 'Deploys', page: 'section.html' }])
    const frame = (await screen.findByTitle('Deploys, Harbor')) as HTMLIFrameElement
    const target = frame.contentWindow!
    const posted = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'n' }, source: target })))
    const [hello, , [port]] = posted.mock.calls[0] as unknown as [{ params: Record<string, unknown> }, string, MessagePort[]]
    onTestFinished(() => port.close())
    expect(hello.params.context).toEqual(place.about)
  })
})

describe('what an extension can attach', () => {
  it.each(COMPOSERS)('in %s is behind "@" in %s', async (slot, _where, ui) => {
    await draw({ ui }, [{ id: 'attach', slot, kind: 'provider', title: 'From a deploy', open: 'pick' }])
    fireEvent.click(await screen.findByRole('button', { name: /^Point at .* attach from an extension$/ }))
    fireEvent.click(await screen.findByRole('option', { name: /^From a deploy/ }))
    expect(await screen.findByTitle('From a deploy, Harbor')).toHaveAttribute('src', '/ext/harbor/KEY/pick.html')
  })
})

it('has a test for every slot', () => {
  expect(new Set([...PLACES, ...SECTIONS, ...COMPOSERS].map(([slot]) => slot))).toEqual(new Set(slots.map((s) => s.name)))
})
