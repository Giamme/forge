// What extensions keep for themselves on this computer: how much it is, under Manage and in Storage, and deleting it
// after a word that nothing brings it back.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OwnFilesList } from '@/lib/extension-own-files'
import type { Extension } from '@/lib/extensions'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from '@/workbench/context'
import { ExtensionOwnFiles, KeptOwnFiles } from './extension-own-files'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const E: Extension = {
  key: 'user:imagine',
  id: 'imagine',
  name: 'Imagine',
  source: 'user',
  trust: 'folder',
  state: 'on',
  hash: 'h',
  problems: [],
  manifest: { forge_dash_extension: 1, id: 'imagine', name: 'Imagine', capabilities: ['own-files'] },
}

const KEPT: OwnFilesList = {
  own: [
    { id: 'imagine', extension: 'user:imagine', name: 'Imagine', files: 1214, bytes: 312_000_000 },
    { id: 'gone', files: 1, bytes: 40_000 },
  ],
  read_only: false,
}
const PATH = '/app/extensions/own-files'

function show(ui: React.ReactElement, own: OwnFilesList, after?: OwnFilesList) {
  const fetch = stubFetch({ '/app/prefs': {}, [PATH]: own, [`POST ${PATH}`]: after ?? { own: [], read_only: false } })
  mounted = mountWorkbench()
  render(
    <Providers socket={fakeSocket()} prefs={mounted.prefs}>
      <WorkbenchProvider store={mounted.store}>{ui}</WorkbenchProvider>
    </Providers>,
  )
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  const told = (topic: string, data: unknown) => act(() => ws.deliver({ type: 'event', topic, data }))
  told('extensions', { dir: '/x', extensions: [E] })
  const asked = (method: string) => fetch.mock.calls.filter(([path, init]) => path === PATH && (init?.method ?? 'GET') === method)
  return { asked, told }
}

describe('the files an extension keeps for itself', () => {
  it('are on its page with their size, and go after a question', async () => {
    const h = show(<ExtensionOwnFiles extension={E} />, KEPT)
    const section = within(await screen.findByRole('region', { name: 'Its own files' }))
    expect(section.getByText(/in 1,214 files/)).toHaveTextContent('312 MB in 1,214 files.')
    await userEvent.click(section.getByRole('button', { name: 'Delete the files of Imagine' }))
    const dialog = within(await screen.findByRole('alertdialog'))
    expect(dialog.getByText(/1,214 files, 312 MB: .* This cannot be undone\./)).toBeInTheDocument()
    expect(h.asked('POST')).toHaveLength(0)
    await userEvent.click(dialog.getByRole('button', { name: 'Delete them' }))
    expect(JSON.parse(String(h.asked('POST')[0][1]?.body))).toEqual({ id: 'imagine' })
    expect(await section.findByText('None so far.')).toBeInTheDocument()
  })

  it('are not spoken of on the page of one that keeps none', async () => {
    const h = show(<ExtensionOwnFiles extension={{ ...E, key: 'user:other', id: 'other', manifest: { ...E.manifest!, capabilities: [] } }} />, KEPT)
    await waitFor(() => expect(h.asked('GET')).toHaveLength(1))
    expect(screen.queryByRole('region', { name: 'Its own files' })).toBeNull()
  })

  it('are counted again when it writes one, and not when a file of a project changes', async () => {
    const h = show(<ExtensionOwnFiles extension={E} />, KEPT)
    await screen.findByRole('region', { name: 'Its own files' })
    h.told('extension-files', { key: E.key, project: '/src/shop', folder: 'design', paths: ['a.html'] })
    expect(h.asked('GET')).toHaveLength(1)
    h.told('extension-files', { key: E.key, project: '', folder: '~own', paths: ['made/a.png'] })
    await waitFor(() => expect(h.asked('GET')).toHaveLength(2))
  })

  it('stand in Storage for every extension, a removed one too', async () => {
    show(<KeptOwnFiles />, KEPT, { own: [KEPT.own[0]], read_only: false })
    const group = within(await screen.findByRole('region', { name: 'Files that extensions keep' }))
    expect(await group.findByRole('link', { name: 'Imagine' })).toBeInTheDocument()
    expect(group.getByText('1 file · the extension was removed')).toBeInTheDocument()
    await userEvent.click(group.getByRole('button', { name: 'Delete the files of gone' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete them' }))
    await waitFor(() => expect(group.queryByText(/was removed/)).toBeNull())
    expect(group.getByText('312 MB')).toBeInTheDocument()
  })

  it('of a project’s own extension are its own, whatever another project’s with the same id keeps', async () => {
    const key = (root: string) => `project:${root}/.forge/extensions/deploys`
    const own = (root: string, hash: string, files: number) => ({ id: `deploys.${hash}`, extension: key(root), name: 'deploys', project: root, files, bytes: files * 1000 })
    const kept = { own: [own('/src/shop', 'a'.repeat(16), 3), own('/src/other', 'b'.repeat(16), 2)], read_only: false }
    const other: Extension = { ...E, key: key('/src/other'), id: 'deploys', name: 'Deploys', source: 'project' }
    const h = show(
      <>
        <ExtensionOwnFiles extension={other} />
        <KeptOwnFiles />
      </>,
      kept,
    )
    expect((await screen.findByRole('region', { name: 'Its own files' })).textContent).toContain('2 KB in 2 files.')
    const group = within(screen.getByRole('region', { name: 'Files that extensions keep' }))
    expect(group.getByText('3 files · of the project shop')).toBeInTheDocument()
    expect(group.getByText('2 files · of the project other')).toBeInTheDocument()
    await userEvent.click(group.getAllByRole('button', { name: 'Delete the files of deploys' })[0])
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete them' }))
    await waitFor(() => expect(h.asked('POST')).toHaveLength(1))
    expect(JSON.parse(String(h.asked('POST')[0][1]?.body))).toEqual({ id: `deploys.${'a'.repeat(16)}` })
  })

  it('cannot be deleted by an app that is read-only', async () => {
    show(<KeptOwnFiles />, { ...KEPT, read_only: true })
    expect(await screen.findByRole('button', { name: 'Delete the files of gone' })).toBeDisabled()
  })
})
