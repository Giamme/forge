// Documents in tabs of their own (ui.open with a document): how a tab opens, comes to the front, closes and comes back, what
// its address is, and how it stays about its project.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { watchDesktop } from '@/lib/desktop'
import { syncPanels, type Extension, type Manifest } from '@/lib/extensions'
import { clearFace, setFace } from '@/lib/panel-face'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { format } from './address'
import { WorkbenchProvider } from './context'
import { documentOf, frameName, MOST_DOCUMENTS } from './documents'
import { contextOf } from './extension-frames'
import { PageHeader } from './PageHeader'
import { onPanelFocus } from './panel-focus'
import { openFileWith } from './press-piece'
import { extensionOf, instanceOf, isExtensionPanelId, registry } from './registry'

const PAGE = 'ext.model.studio'
const MANIFEST: Manifest = {
  forge_dash_extension: 1,
  id: 'model',
  name: 'Model',
  app: { title: 'Model', icon: 'box', open: 'studio' },
  panels: [{ id: 'studio', title: 'Model', page: 'index.html', role: 'main', icon: 'box' }],
}
const extension = (manifest: Manifest = MANIFEST): Extension => ({
  key: 'user:model',
  id: 'model',
  name: 'Model',
  source: 'user',
  trust: 'folder',
  state: 'on',
  hash: 'h',
  problems: [],
  frame: '/ext/model/k/',
  manifest,
})

const SHOP = { id: 'aaaa1111', root: '/w/shop' }
const SITE = { id: 'bbbb2222', root: '/w/site' }
const kettle = { document: 'models/kettle', project: SHOP.root }
const lamp = { document: 'models/lamp', project: SHOP.root }

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  syncPanels([])
  registry.clear()
  vi.unstubAllGlobals()
})

function start(hash = '#/extensions/model/studio', values: Record<string, unknown> = { 'projects.picked': SHOP.id }) {
  syncPanels([extension()])
  mounted = mountWorkbench(values, [], hash)
  mounted.store.setProjects([SHOP.id, SITE.id], { [SHOP.id]: SHOP.root, [SITE.id]: SITE.root })
  return mounted
}

const at = (m: Mounted) => format(m.store.address())
const tabs = (m: Mounted) => m.store.tabPanels().map((panel) => panel.title)
const front = (m: Mounted) => m.store.frontPanel()?.title
const keyOf = (id: string) => instanceOf(id)!.key
const later = () => new Promise((resolve) => setTimeout(resolve))

describe('the panel of a document', () => {
  it('is its page’s, under an id of its own', () => {
    syncPanels([extension()])
    const id = `${PAGE}:00000000000000aa`
    expect(extensionOf(id)).toEqual({ extension: 'model', panel: 'studio', key: '00000000000000aa' })
    expect(extensionOf(PAGE)).toEqual({ extension: 'model', panel: 'studio' })
    expect(isExtensionPanelId(id)).toBe(true)
    expect(registry.known(id)).toBe(true)
    expect(registry.get(id)).toMatchObject({ id, title: 'Model', instances: true, closable: true, src: registry.get(PAGE) && '/ext/model/k/index.html' })
    expect(registry.get(id)).toBe(registry.get(id))
    expect(registry.get('ext.model.gone:00000000000000aa')).toBeUndefined()
    expect(registry.nameOf(id, 'Kettle')).toEqual({ title: 'Kettle', icon: 'kit:box' })
    expect(registry.nameOf(PAGE, 'Kettle').title).toBe('Model')
    expect([frameName(PAGE), frameName(id), frameName('runs')]).toEqual(['studio', 'studio:00000000000000aa', undefined])
  })
})

describe('a document', () => {
  // WebKit leaves them with the page that went behind until it draws the next picture.
  it.each([
    [false, 1],
    [true, 0],
  ])('has the keys of the page it opened from, unless that is still in sight: %s', async (stays, given) => {
    const m = start()
    const page = document.body.appendChild(document.createElement('iframe'))
    onTestFinished(() => page.remove())
    page.focus()
    page.checkVisibility = () => stays
    const take = vi.fn()
    onTestFinished(onPanelFocus(m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })!, take))
    await later()
    expect(take).toHaveBeenCalledTimes(given)
  })

  it('opens in a tab with its name, and each time in the same one', async () => {
    const m = start()
    const id = m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })!
    expect(tabs(m)).toEqual(['Model', 'Kettle'])
    expect(front(m)).toBe('Kettle')
    expect(documentOf(m.api.getPanel(id))).toEqual(kettle)
    expect(at(m)).toBe(`#/extensions/model/studio?doc=${keyOf(id)}`)
    const other = m.store.openDocument(PAGE, lamp, { title: 'Lamp', beside: id })!
    expect(tabs(m)).toEqual(['Model', 'Kettle', 'Lamp'])
    // It is no change of the page: nothing to reset, nothing to undo.
    await later()
    expect(m.store.customized()).toBe(false)
    expect(m.store.canUndo()).toBe(false)
    expect(m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })).toBe(id)
    expect(front(m)).toBe('Kettle')
    m.store.back()
    await waitFor(() => expect(front(m)).toBe('Lamp'))
    expect(at(m)).toContain(keyOf(other))
    m.store.back()
    await waitFor(() => expect(front(m)).toBe('Kettle'))
    m.store.back()
    await waitFor(() => expect(front(m)).toBe('Model'))
    expect(at(m)).toBe('#/extensions/model/studio')
  })

  it('opens on its page from elsewhere, and beside its page in a workspace', () => {
    const m = start('#/home')
    m.store.openDocument(PAGE, kettle, { title: 'Kettle' })
    expect(tabs(m)).toEqual(['Model', 'Kettle'])
    expect(at(m)).toContain('#/extensions/model/studio?doc=')
  })

  it('shows in the tab that it has when only that will do, and else the page itself does', () => {
    const m = start()
    const id = m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })!
    m.store.go('#/home')
    expect(m.store.openDocument(PAGE, { ...kettle, project: `${SHOP.root}/` }, { only: true })).toBe(id)
    expect([at(m), front(m)]).toEqual([`#/extensions/model/studio?doc=${keyOf(id)}`, 'Kettle'])
    // From beside it, and from elsewhere.
    expect(m.store.openDocument(PAGE, lamp, { only: true, beside: id })).toBeUndefined()
    expect([tabs(m), front(m)]).toEqual([['Model', 'Kettle'], 'Model'])
    m.store.go('#/home')
    expect(m.store.openDocument(PAGE, lamp, { only: true })).toBeUndefined()
    expect([at(m), tabs(m), front(m)]).toEqual(['#/extensions/model/studio', ['Model', 'Kettle'], 'Model'])
  })

  it('comes up from elsewhere where it is, and leaves the rest of the page as it was', async () => {
    const m = start()
    const id = m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })!
    m.store.openDocument(PAGE, lamp, { title: 'Lamp', beside: PAGE })
    m.api.getPanel(id)!.api.moveTo({ group: m.api.addGroup({ direction: 'right' }) })
    m.store.go(m.store.documentAddress(m.store.openDocument(PAGE, lamp)!)!)
    const fronts = () => m.api.groups.map((group) => group.activePanel?.title).filter(Boolean).sort()
    const beside = fronts()
    expect(beside).toEqual(expect.arrayContaining(['Kettle', 'Lamp']))
    m.store.go('#/home')
    expect(m.store.openDocument(PAGE, kettle, { only: true })).toBe(id)
    expect([fronts(), m.api.activePanel?.title]).toEqual([beside, 'Kettle'])
    // From the unseen page of the extension, while its page is before the user.
    m.api.getPanel(PAGE)!.api.group.activePanel!.api.setActive()
    expect(m.store.openDocument(PAGE, kettle, { only: true })).toBe(id)
    expect([fronts(), m.api.activePanel?.title]).toEqual([beside, 'Kettle'])
    // One step back leads to where they were.
    m.store.go('#/home')
    m.store.openDocument(PAGE, kettle, { only: true })
    m.store.back()
    await waitFor(() => expect(at(m)).toBe('#/home'))
  })

  it('is where a file of the project opens, as it is now', async () => {
    const m = start()
    const cup = { document: 'art/cup.glb', project: SHOP.root }
    const id = m.store.openDocument(PAGE, cup, { title: 'cup', beside: PAGE })!
    const opener = { extension: 'model', key: 'user:model', page: 'studio', panel: PAGE, title: 'Model', icon: 'blocks' as const }
    m.store.go('#/home')
    await openFileWith(m.store, opener, { file: 'art/cup.glb' })
    expect(front(m)).toBe('cup')
    expect(contextOf('user:model', frameName(id)!)).toEqual({ context: { file: 'art/cup.glb' }, from: 'file' })
    // As a run left it, it is for the page itself, and so is a file with no tab.
    for (const about of [{ file: 'art/cup.glb', run: 'k1' }, { file: 'art/pan.glb' }]) {
      m.store.go('#/home')
      await openFileWith(m.store, opener, about)
      expect(front(m)).toBe('Model')
      expect(contextOf('user:model', 'studio')).toEqual({ context: about, from: 'file' })
    }
  })

  it('is what its page shows by now, once that says so', () => {
    const m = start()
    const id = m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })!
    const panel = m.api.getPanel(id)!
    panel.api.updateParameters({ ...panel.params, document: 'models/teapot' })
    expect(m.store.openDocument(PAGE, { ...kettle, document: 'models/teapot' }, { title: 'Teapot' })).toBe(id)
    // The one that it showed first gets a tab, and a key, of its own.
    const again = m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })!
    expect(again).toBe(`${id}-2`)
    expect(at(m)).toBe(`#/extensions/model/studio?doc=${keyOf(id)}-2`)
  })

  it('closes, and comes back with Undo as it was', async () => {
    const m = start()
    const id = m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })!
    await later()
    m.api.getPanel(id)!.api.close()
    await later()
    expect(tabs(m)).toEqual(['Model'])
    expect(at(m)).toBe('#/extensions/model/studio')
    expect(m.store.undoLabel()).toBe('Closed Kettle')
    expect(m.store.customized()).toBe(false)
    m.store.undo()
    expect(tabs(m)).toEqual(['Model', 'Kettle'])
    expect(documentOf(m.api.getPanel(id))).toEqual(kettle)
  })

  it('is in front again when the app starts at its address, and an address opens none', () => {
    const m = start()
    const id = m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })!
    m.store.openDocument(PAGE, lamp, { title: 'Lamp', beside: PAGE })
    m.store.saveNow()
    const values = Object.fromEntries(m.saved)
    m.unmount()
    const again = start(`#/extensions/model/studio?doc=${keyOf(id)}`, values)
    expect(tabs(again)).toEqual(['Model', 'Kettle', 'Lamp'])
    expect(front(again)).toBe('Kettle')
    act(() => again.store.go('#/extensions/model/studio?doc=00000000000000aa'))
    expect(front(again)).toBe('Model')
    expect(at(again)).toBe('#/extensions/model/studio')
    expect(tabs(again)).toEqual(['Model', 'Kettle', 'Lamp'])
  })

  it('stays open as its page is reset, and as an update gives its page other panels', () => {
    const m = start()
    m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })
    m.store.resetPage()
    expect(tabs(m)).toEqual(['Model', 'Kettle'])
    expect(front(m)).toBe('Kettle')
    act(() => syncPanels([extension({ ...MANIFEST, panels: [...MANIFEST.panels!, { id: 'list', title: 'List', page: 'list.html', role: 'detail' }], app: { ...MANIFEST.app!, detail: ['list'] } })]))
    expect(m.api.getPanel('ext.model.list')).toBeDefined()
    expect(tabs(m)).toEqual(['Model', 'Kettle'])
    expect(front(m)).toBe('Kettle')
  })

  it('has its own project picked while it is in use, and makes room for another one that is picked', () => {
    const m = start()
    const picked = () => m.prefs.get('projects.picked')
    m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })
    act(() => m.store.pickProject(SITE.id))
    expect(front(m)).toBe('Model')
    expect(at(m)).toBe('#/extensions/model/studio')
    act(() => m.store.tabPanels()[1].api.setActive())
    expect(front(m)).toBe('Kettle')
    expect(picked()).toBe(SHOP.id)
    // Who comes from another page after they picked another project finds that one.
    act(() => m.store.go('#/home'))
    act(() => m.store.pickProject(SITE.id))
    act(() => m.store.goApp('model'))
    expect(front(m)).toBe('Model')
    expect(picked()).toBe(SITE.id)
    expect(tabs(m)).toEqual(['Model', 'Kettle'])
  })

  it('has room for so many', () => {
    const m = start()
    for (let n = 0; n < MOST_DOCUMENTS; n++) {
      expect(m.store.mayOpen(PAGE, { ...kettle, document: `models/${n}` })).toBe(true)
      m.store.openDocument(PAGE, { ...kettle, document: `models/${n}` }, { title: `${n}`, beside: PAGE })
    }
    expect(m.store.mayOpen(PAGE, kettle)).toBe(false)
    expect(m.store.mayOpen(PAGE, { ...kettle, document: 'models/3' })).toBe(true)
  })

  it('is what Cmd W closes, one after the other, before the window', () => {
    const sent: string[] = []
    window._wails = { invoke: (message) => sent.push(message), environment: { OS: 'darwin' } }
    const leave = watchDesktop()
    try {
      const m = start()
      for (const [of, title] of [[kettle, 'Kettle'], [lamp, 'Lamp']] as const) m.store.openDocument(PAGE, of, { title, beside: PAGE })
      const left = [1, 2, 3].map(() => {
        m.store.run({ kind: 'close-front' })
        return [tabs(m), sent.filter((message) => message.endsWith('window:close')).length]
      })
      expect(left).toEqual([[['Model', 'Kettle'], 0], [['Model'], 0], [['Model'], 1]])
    } finally {
      leave()
      delete window._wails
    }
  })

  it('closes in a page that is locked, which nothing else does', () => {
    const m = start()
    const id = m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE })!
    m.store.setLocked(true)
    m.store.run({ kind: 'close' })
    expect(m.api.getPanel(id)).toBeUndefined()
    m.store.run({ kind: 'close' })
    expect(tabs(m)).toEqual(['Model'])
  })
})

describe('the tabs of the page', () => {
  it('name the documents, go to them, and close them with the middle key', async () => {
    const values = { 'projects.picked': SHOP.id }
    stubFetch({ '/app/prefs': values, '/api/projects': { projects: [] } })
    const m = start()
    render(
      <Providers socket={fakeSocket()} prefs={m.prefs}>
        <WorkbenchProvider store={m.store}>
          <PageHeader />
        </WorkbenchProvider>
      </Providers>,
    )
    expect(screen.queryByRole('tablist')).toBeNull()
    act(() => void m.store.openDocument(PAGE, kettle, { title: 'Kettle', beside: PAGE }))
    const row = screen.getByRole('tablist', { name: 'Tabs of this page' })
    const tab = (name: string) => within(row).getByRole('tab', { name })
    expect(within(row).getAllByRole('tab').map((one) => one.textContent)).toEqual(['Model', 'Kettle'])
    expect(tab('Kettle').getAttribute('href')).toBe(at(m))
    await userEvent.click(tab('Model'))
    expect(at(m)).toBe('#/extensions/model/studio')
    await userEvent.click(tab('Kettle'))
    expect(front(m)).toBe('Kettle')
    // The extension's name before that of the document leads to its page, unless the document's own page has it lead back.
    // The document's name is there before its page has said one.
    const { id } = m.store.frontPanel()!
    const press = vi.fn()
    const face = { title: 'Kettle', keys: [], commands: [], extension: 'Model', press, run: vi.fn(), focus: vi.fn() }
    const trail = screen.getByRole('navigation', { name: 'Where you are' })
    expect(trail).toHaveTextContent(/^Model.*Kettle$/)
    const name = () => within(trail).getByRole('link', { name: 'Model' })
    act(() => setFace(id, face))
    await userEvent.click(name())
    expect(at(m)).toBe('#/extensions/model/studio')
    expect(trail).toHaveTextContent(/^Model$/)
    await userEvent.click(tab('Kettle'))
    act(() => setFace(id, { ...face, home: true }))
    await userEvent.click(name())
    expect([front(m), press.mock.calls]).toEqual(['Kettle', [['home']]])
    act(() => clearFace(id))
    fireEvent(tab('Model'), new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
    fireEvent(tab('Kettle'), new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
    expect(tabs(m)).toEqual(['Model'])
    expect(screen.queryByRole('tablist')).toBeNull()
  })
})
