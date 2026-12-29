// Extensions for the tests of Manage: one as the app lists it, and its pages drawn as the workbench does, each
// panel under the address that shows it.
import type { ReactNode } from 'react'
import type { Extension, ExtensionList } from '@/lib/extensions'
import ExtensionActivityPanel from '@/panels/extension-activity'
import ExtensionOverviewPanel from '@/panels/extension-overview'
import ExtensionPermissionsPanel from '@/panels/extension-permissions'
import ExtensionProblemsPanel from '@/panels/extension-problems'
import ExtensionsPanel from '@/panels/extensions'
import { useAddress } from '@/workbench/context'
import { act } from '@testing-library/react'
import { renderPanel, type PanelHarness } from './panel'

export const MANIFEST = {
  forge_dash_extension: 1,
  id: 'github',
  name: 'GitHub',
  permissions: { runs: 'read' as const, programs: ['gh'] },
  actions: { view: { title: 'View a pull request', run: ['gh', 'pr', 'view', '{number}'] } },
  settings: {
    state: { type: 'choice' as const, title: 'Show', options: ['open', 'closed'], default: 'open' },
    limit: { type: 'number' as const, title: 'How many', default: 30, min: 1, max: 100 },
    drafts: { type: 'switch' as const, title: 'Drafts', default: false },
  },
}

export function extension(over: Partial<Extension> = {}): Extension {
  return {
    key: 'user:github',
    id: 'github',
    name: 'GitHub',
    version: '0.1.0',
    source: 'user',
    trust: 'folder',
    dir: '/home/me/.config/forge/dash/extensions/github',
    state: 'consent',
    hash: 'sha256:x',
    digest: 'abc',
    asks: { permissions: MANIFEST.permissions, actions: MANIFEST.actions },
    programs: { gh: '/usr/bin/gh' },
    manifest: MANIFEST,
    problems: [],
    ...over,
  }
}

// Manage is what the pages under Extensions > Manage show: the list, or one extension with its permissions beside.
function Manage() {
  const { path } = useAddress()
  if (!path[2]) return <ExtensionsPanel />
  const Tab = path[3] === 'problems' ? ExtensionProblemsPanel : path[3] === 'activity' ? ExtensionActivityPanel : ExtensionOverviewPanel
  return (
    <>
      <Tab />
      <aside aria-label="Permissions">
        <ExtensionPermissionsPanel />
      </aside>
    </>
  )
}

export interface ManageHarness extends PanelHarness {
  list(extensions: Extension[], project?: string): void
  posted(path: string): unknown[] // the bodies posted to path, in order
}

export async function showManage(
  extensions: Extension[],
  { at = '#/extensions/manage', routes = {}, status, beside }: { at?: string; routes?: Record<string, unknown>; status?: { read_only: boolean }; beside?: ReactNode } = {},
): Promise<ManageHarness> {
  const h = await renderPanel(
    <>
      <Manage />
      {beside}
    </>,
    { routes: { 'POST /app/extensions/allow': {}, 'POST /app/extensions/enable': {}, 'POST /app/extensions/disable': {}, 'POST /app/extensions/remove': {}, 'POST /app/extensions/settings': {}, ...routes } },
  )
  const list = (all: Extension[], project?: string) =>
    h.event('extensions', { dir: '/home/me/.config/forge/dash/extensions', extensions: all, ...(project ? { project } : {}) } satisfies ExtensionList)
  act(() => void h.store.go(at))
  if (status) h.event('status', status)
  list(extensions)
  return {
    ...h,
    list,
    posted: (path) => h.fetch.mock.calls.filter(([p, init]) => p === path && init?.method === 'POST').map(([, init]) => JSON.parse(String(init!.body))),
  }
}
