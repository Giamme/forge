// The panel registry (#359): the app's own panels and the ones extensions add, in one list; a layout keeps
// an extension's panel while the extension is not installed, and the panel says so.
import { act, cleanup, screen } from '@testing-library/react'
import type { IDockviewPanelProps } from 'dockview-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionState } from '@/lib/extensions'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { harbor } from '@/test/pieces'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { ExtensionPanel } from './ExtensionPanel'
import { PANELS } from './panels'
import { EXTENSION_COMPONENT, extensionOf, isExtensionPanelId, registry } from './registry'
import { migrate } from './saved-layouts'

const PRS = { panel: 'prs', title: 'Pull requests', icon: 'branch' as const, role: 'main' as const, rail: true, closable: false, needsRun: false, summary: 'The open pull requests.' }

let mounted: Mounted | undefined
afterEach(() => {
  cleanup()
  mounted?.unmount()
  mounted = undefined
  registry.clear()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

describe('the registry', () => {
  it('lists the app’s panels first, then each extension’s, and finds any by id', () => {
    expect(registry.panels()).toEqual(PANELS.filter((p) => !p.instances))
    let told = 0
    const stop = registry.subscribe(() => told++)
    registry.setExtension('github', [PRS, { ...PRS, panel: 'issues', title: 'Issues', rail: false }])
    registry.setExtension('ci', [{ ...PRS, panel: 'runs', title: 'Workflow runs' }])
    stop()
    expect(told).toBe(2)
    expect(registry.panels().slice(PANELS.filter((p) => !p.instances).length).map((p) => p.id)).toEqual(['ext.ci.runs', 'ext.github.prs', 'ext.github.issues'])
    expect(registry.get('ext.github.prs')).toMatchObject({ title: 'Pull requests', extension: 'github', panel: 'prs' })
    expect(registry.get('runs')).toBe(PANELS.find((p) => p.id === 'runs'))
    expect(registry.component('runs')).toBe('runs')
    expect(registry.component('ext.github.prs')).toBe(EXTENSION_COMPONENT)
    registry.setExtension('github', [])
    expect(registry.get('ext.github.prs')).toBeUndefined()
    expect(registry.known('ext.github.prs')).toBe(true) // a layout may still hold it
  })

  it('takes only ids of an extension’s shape', () => {
    expect(isExtensionPanelId('ext.github.prs')).toBe(true)
    for (const id of ['ext.GitHub.prs', 'ext.g.prs', 'ext.github', 'ext.github.prs.x', 'runs', 'ext..prs']) expect(isExtensionPanelId(id)).toBe(false)
    expect(extensionOf('ext.ci.job-log')).toEqual({ extension: 'ci', panel: 'job-log' })
    registry.setExtension('Bad Id', [PRS])
    expect(registry.panels()).toEqual(PANELS.filter((p) => !p.instances))
  })
})

describe('a layout with an extension’s panel', () => {
  it('keeps it when its extension is not installed, drawn by the extension component', () => {
    const arrangement = {
      grid: { root: { type: 'leaf', data: { id: '1', views: ['runs', 'ext.github.prs', 'ext.Bad.x'], activeView: 'ext.github.prs' } }, width: 800, height: 600, orientation: 'HORIZONTAL' },
      panels: {
        runs: { id: 'runs', contentComponent: 'runs', title: 'Runs' },
        'ext.github.prs': { id: 'ext.github.prs', contentComponent: 'ext.github.prs', title: 'Pull requests' },
        'ext.Bad.x': { id: 'ext.Bad.x', contentComponent: 'x', title: 'X' },
      },
    }
    const migrated = migrate(arrangement, 1)!
    expect(migrated.skipped).toEqual(['ext.Bad.x'])
    const panels = (migrated.arrangement as unknown as { panels: Record<string, { contentComponent: string; title: string }> }).panels
    expect(panels['ext.github.prs']).toMatchObject({ contentComponent: EXTENSION_COMPONENT, title: 'Pull requests' })
  })

  it('opens from the store, and comes back after a restart while its extension is gone', () => {
    registry.setExtension('github', [PRS])
    mounted = mountWorkbench()
    mounted.store.openPanel('ext.github.prs')
    expect(where(mounted.api, 'ext.github.prs')).toBe('grid')
    expect(mounted.store.hasPanel('ext.github.prs')).toBe(true)
    registry.clear()
    mounted.unmount() // saves the arrangement
    const saved = Object.fromEntries(mounted.saved)
    mounted = mountWorkbench(saved)
    expect(where(mounted.api, 'ext.github.prs')).toBe('grid')
    mounted.store.openPanel('ext.github.issues') // not installed: nothing opens
    expect(mounted.api.getPanel('ext.github.issues')).toBeUndefined()
  })

  const panel = (id: string) => <ExtensionPanel api={{ id, isVisible: true, location: { type: 'grid' }, onDidLocationChange: () => ({ dispose() {} }) } as unknown as IDockviewPanelProps['api']} containerApi={undefined as never} params={{}} />

  it('says when its extension is not installed, once the extensions are read', async () => {
    await renderPanel(panel('ext.github.prs'))
    expect(screen.queryByText('Extension not installed')).toBeNull()
    act(() => registry.setLayouts([]))
    expect(screen.getByText('Extension not installed')).toBeInTheDocument()
    expect(screen.getByText('github')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Look in the index' })).toHaveAttribute('href', '#/extensions/manage?get=index')
    act(() => registry.setExtension('github', [PRS]))
    expect(screen.getByText('Pull requests')).toBeInTheDocument()
  })

  it.each<[ExtensionState, string, string]>([
    ['off', 'Harbor is turned off', 'Turn it on'],
    ['consent', 'Harbor waits for your OK', 'Read what it asks'],
    ['changed', 'Harbor changed what it asks for', 'Read what changed'],
    ['problems', 'Harbor cannot run', 'See its problems'],
    ['on', 'Harbor has no such panel', 'Open its page'],
  ])('says why an extension that is here shows none: %s', async (state, words, key) => {
    const h = await renderPanel(panel('ext.harbor.deploys'))
    act(() => registry.setLayouts([]))
    h.event('extensions', { dir: '/x', extensions: [harbor([], { state })] })
    expect(await screen.findByText(words)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: key })).toHaveAttribute('href', '#/extensions/manage/harbor')
  })
})
