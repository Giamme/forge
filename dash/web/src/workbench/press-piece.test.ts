// What a press on a piece does (Contract 10): an action with its fields filled from the slot, asked first
// when it changes something, or a panel or a chat of the extension's, told what the slot is about.
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Ask } from '@/lib/ask'
import { aboutAt, carried, setAbout } from '@/lib/extension-chats'
import { piecesOf, type SlotContext } from '@/lib/extension-pieces'
import { syncPanels, type Extension, type ManifestPiece } from '@/lib/extensions'
import { stubFetch } from '@/test/fakes'
import { harbor } from '@/test/pieces'
import { mountWorkbench } from '@/test/workbench'
import { contextOf } from './extension-frames'
import { pressPiece } from './press-piece'
import { registry } from './registry'

const RUN: SlotContext = { project: '/src/api', run: 'k1', status: 'done', branch: 'forge/x-integration', base: 'main', goal: 'Add auth' }
const PROJECTS = { projects: [{ id: 'aaaaaaaa', name: 'api', root: '/src/api', exists: true, runs: 1, archived: 0, latest: null }] }

afterEach(() => {
  syncPanels([])
  registry.clear()
  setAbout('harbor', 'pilot', [])
  vi.unstubAllGlobals()
})

function setUp(piece: ManifestPiece, answer: unknown = {}, more: Partial<NonNullable<Extension['manifest']>> = {}) {
  const plain = harbor([piece])
  const extension = { ...plain, manifest: { ...plain.manifest!, ...more } }
  syncPanels([extension])
  const w = mountWorkbench({ 'projects.picked': 'bbbbbbbb' })
  onTestFinished(w.unmount)
  const fetch = stubFetch({ '/api/projects': PROJECTS, 'POST /app/extensions/call': answer })
  const asked: Ask[] = []
  const press = (context: SlotContext = RUN) => pressPiece(w.store, piecesOf(extension)[0], context, (ask) => void asked.push(ask))
  const called = () => fetch.mock.calls.filter(([path]) => path === '/app/extensions/call').map(([, init]) => JSON.parse(String(init?.body)) as unknown)
  return { ...w, asked, press, called }
}

describe('a press on a piece', () => {
  const SHIP: ManifestPiece = { id: 'ship', slot: 'runs.row', kind: 'key', title: 'Ship it', act: 'ship', fields: { branch: '{context.branch}' } }

  it('runs its action in the slot’s project, a change after the confirm dialog', async () => {
    const { press, called, asked } = setUp(SHIP, { page: true })
    await press()
    expect(called()).toEqual([{ key: 'user:harbor', project: '/src/api', method: 'act', params: { name: 'ship', fields: { branch: 'forge/x-integration' } } }])
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({
      title: 'Ship this branch?',
      request: { kind: 'extension.act', extension: 'user:harbor', project: '/src/api', action: 'ship', fields: { branch: 'forge/x-integration' } },
    })
  })

  it('opens a panel of the extension, about the slot’s project, and tells it what the slot is about', async () => {
    const { press, store, prefs, called } = setUp({ id: 'look', slot: 'runs.row', kind: 'key', title: 'See it', open: 'deploys' })
    const opened = vi.spyOn(store, 'openPanel')
    await press()
    expect(called()).toEqual([])
    expect(prefs.get('projects.picked')).toBe('aaaaaaaa')
    expect(opened).toHaveBeenCalledWith('ext.harbor.deploys')
    expect(contextOf('user:harbor', 'deploys')?.context).toEqual(RUN)
  })

  it('opens the panel all the same when forge does not list the project', async () => {
    const { press, store, prefs } = setUp({ id: 'look', slot: 'runs.row', kind: 'key', title: 'See it', open: 'deploys' })
    const opened = vi.spyOn(store, 'openPanel')
    await press({ ...RUN, project: '/src/elsewhere' })
    expect(prefs.get('projects.picked')).toBe('bbbbbbbb')
    expect(opened).toHaveBeenCalledWith('ext.harbor.deploys')
  })

  it('opens a chat of the extension about the thing, named by what it is', async () => {
    const chat = { agents: { pilot: { title: 'Pilot', file: 'agents/pilot.md' } }, chats: [{ id: 'pilot', title: 'Ask the pilot', agent: 'pilot' }] }
    const { press, store } = setUp({ id: 'ask', slot: 'runs.row', kind: 'menu', title: 'Ask the pilot', open: 'pilot' }, {}, chat)
    const opened = vi.spyOn(store, 'openPanel')
    await press()
    expect(opened).toHaveBeenCalledWith('ext.harbor.pilot')
    expect(carried(aboutAt('harbor', 'pilot'))).toEqual([
      { id: 'piece:ask', title: 'Add auth', icon: 'target', text: 'project: /src/api\nrun: k1\nstatus: done\nbranch: forge/x-integration\nbase: main\ngoal: Add auth' },
    ])
    await press({ project: '/src/api', run: 'k1', task: 'token-model', status: 'MERGED' })
    expect(carried(aboutAt('harbor', 'pilot'))).toMatchObject([{ title: 'token-model' }])
    await press({ project: '/src/api' })
    expect(carried(aboutAt('harbor', 'pilot'))).toMatchObject([{ title: 'api' }])
  })

  it('does nothing for a mark that only says something', async () => {
    const { press, store, called } = setUp({ id: 'out', slot: 'runs.row', kind: 'mark', title: 'Its deploy' })
    const opened = vi.spyOn(store, 'openPanel')
    await press()
    expect(opened).not.toHaveBeenCalled()
    expect(called()).toEqual([])
  })
})
