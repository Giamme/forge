// A workspace an extension brings (findings 10 and 44 of the review of #451). The app shows its first page
// before it has read the extensions, so such a workspace may come later; and one goes with its extension.
import { render, screen } from '@testing-library/react'
import type { IWatermarkPanelProps } from 'dockview-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { syncAll, type Extension } from '@/lib/extensions'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { Watermark } from './chrome'
import { WorkbenchProvider } from './context'
import { registry } from './registry'
import type { SavedLayout } from './saved-layouts'
import { working } from './store'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  syncAll([], false)
  registry.clear()
  vi.restoreAllMocks()
})

const settled = () => new Promise<void>((resolve) => setTimeout(resolve))
const hash = () => window.location.hash
const panels = (m: Mounted) => m.api.panels.map((panel) => panel.id)

const arrangement = {
  grid: { root: { type: 'branch', data: [{ type: 'leaf', data: { id: 'g1', views: ['tasks', 'diff'], activeView: 'tasks' }, size: 1000 }], size: 800 }, width: 1000, height: 800, orientation: 'HORIZONTAL' },
  panels: { tasks: { id: 'tasks', contentComponent: 'tasks', title: 'Tasks' }, diff: { id: 'diff', contentComponent: 'diff', title: 'Diff' } },
  activeGroup: 'g1',
}
const triage = { id: 'x-github-1', name: 'Triage', extension: 'GitHub', panels: 1, arrangement: arrangement as never }
const own: SavedLayout = { id: 'u-aaaaaaaaaa', name: 'Mine', panels: 1, arrangement, saved: 1797500000 }

function mount(values: Record<string, unknown> = {}, at = '#/workspaces/x-github-1') {
  const said = vi.spyOn(toast, 'add')
  mounted = mountWorkbench(values, [own], at)
  return { m: mounted, said }
}

describe('a workspace of an extension, opened with the app', () => {
  it('is there once its extension is', async () => {
    const { m, said } = mount()
    await settled()
    expect(hash()).toBe('#/workspaces/x-github-1')
    expect(m.store.workspaceName('x-github-1')).toBe("An extension's workspace")
    // The page is empty until then, and is not kept so.
    m.store.saveNow()
    expect(m.saved.has(working('workspace:x-github-1'))).toBe(false)
    render(
      <WorkbenchProvider store={m.store}>
        <Watermark {...({} as IWatermarkPanelProps)} />
      </WorkbenchProvider>,
    )
    expect(screen.getByText('Opening the workspace')).toBeInTheDocument()
    registry.setLayouts([triage], false)
    await settled()
    expect(panels(m)).toEqual(['tasks', 'diff'])
    expect(m.store.workspaceName('x-github-1')).toBe('Triage')
    expect(m.store.isChanged()).toBe(false)
    expect(said).not.toHaveBeenCalled()
  })

  it('shows as the user left it meanwhile', async () => {
    const left = structuredClone(arrangement)
    left.grid.root.data[0].data.views = ['diff']
    left.grid.root.data[0].data.activeView = 'diff'
    const { m } = mount({ [working('workspace:x-github-1')]: { ...left, panels: { diff: left.panels.diff }, forge_panels: 1 } })
    expect(panels(m)).toEqual(['diff'])
    registry.setLayouts([triage])
    await settled()
    expect(panels(m)).toEqual(['diff'])
  })

  it('is gone when no extension has it, once all are in', async () => {
    const { m, said } = mount()
    registry.setLayouts([], false)
    expect(hash()).toBe('#/workspaces/x-github-1')
    registry.setLayouts([])
    expect(hash()).toBe('#/workspaces/u-aaaaaaaaaa')
    expect(said).toHaveBeenCalledTimes(1)
    expect(said.mock.calls[0][0]).toMatchObject({ title: 'That workspace is gone' })
    expect(m.saved.has(working('workspace:x-github-1'))).toBe(false)
  })

  it('waits for the picked project’s own extensions, and for the files of theirs', async () => {
    const extension: Extension = {
      key: 'user:github',
      id: 'github',
      name: 'GitHub',
      source: 'user',
      trust: 'folder',
      state: 'on',
      hash: 'waits',
      problems: [],
      frame: '/ext/github/k/',
      manifest: { forge_dash_extension: 1, id: 'github', name: 'GitHub', layouts: ['triage.json'] },
    }
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ forge_dash_layout: 1, name: 'Triage', panels: 1, arrangement }), { status: 200 }))
    const { m } = mount()
    syncAll([], false) // the list without the project's own
    await settled()
    expect(hash()).toBe('#/workspaces/x-github-1')
    syncAll([extension], true)
    expect(registry.complete).toBe(false)
    await vi.waitFor(() => expect(panels(m)).toEqual(['tasks', 'diff']))
    expect(hash()).toBe('#/workspaces/x-github-1')
    vi.unstubAllGlobals()
  })
})

describe('an extension that goes while its workspace shows', () => {
  it('takes the page to the nearest one, says so, and keeps the arrangement for when it is back', async () => {
    registry.setLayouts([triage])
    const { m, said } = mount()
    m.api.getPanel('diff')!.api.close()
    await settled()
    said.mockClear()
    registry.setLayouts([])
    await settled()
    expect(hash()).toBe('#/workspaces/u-aaaaaaaaaa')
    expect(said.mock.calls.map(([{ title }]) => title)).toEqual(['Triage is gone with its extension'])
    registry.setLayouts([triage])
    m.store.go('#/workspaces/x-github-1')
    expect(panels(m)).toEqual(['tasks'])
    // The bar's Workspaces goes to it no more once it is gone.
    m.store.go('#/home')
    registry.setLayouts([])
    said.mockClear()
    m.store.goArea('workspaces')
    expect(hash()).toBe('#/workspaces/u-aaaaaaaaaa')
    expect(said).not.toHaveBeenCalled()
  })

  it('a workspace of the user’s that another window deletes leaves nothing behind', async () => {
    const { m } = mount({}, '#/workspaces/u-aaaaaaaaaa')
    expect(panels(m)).toEqual(['tasks', 'diff'])
    m.store.saveNow()
    expect(m.saved.has(working('workspace:u-aaaaaaaaaa'))).toBe(true)
    m.store.saved.replace({ layouts: [], read_only: false })
    await settled()
    expect(hash()).toBe('#/workspaces')
    expect(m.saved.has(working('workspace:u-aaaaaaaaaa'))).toBe(false)
  })
})
