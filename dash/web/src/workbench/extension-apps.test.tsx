// An extension that is an app of its own (manifest app): its page without Forge's sidebar, its detail pane
// as the manifest says, its tile on the bar, its name and keys in the page header, and its commands in the
// palette.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { problemsOf, syncContributions } from '@/lib/extension-contributions'
import { syncAll, syncPanels, type Extension, type Manifest } from '@/lib/extensions'
import { atWork } from '@/lib/extension-activity'
import { clearFace, setFace, type PanelFace } from '@/lib/panel-face'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { parse } from './address'
import { AreaBar } from './AreaBar'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'
import { crumbs, resolve } from './pages'
import { Palette } from './Palette'
import { onPanelFocus } from './panel-focus'
import { registry } from './registry'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  clearFace('ext.design.canvas')
  syncPanels([])
  registry.clear()
  vi.unstubAllGlobals()
})

const MANIFEST: Manifest = {
  forge_dash_extension: 1,
  id: 'design',
  name: 'Design board',
  app: { title: 'Design', icon: 'palette', open: 'canvas', detail: ['inspect'], detail_open: true },
  panels: [
    { id: 'canvas', title: 'Canvas', page: 'canvas.html', role: 'main' },
    { id: 'inspect', title: 'Inspect', page: 'inspect.html', role: 'detail' },
    { id: 'frames', title: 'Frames of a run', page: 'frames.html', role: 'main', scope: 'run' },
  ],
}

const extension = (over: Partial<Extension> = {}, manifest: Manifest = MANIFEST): Extension => ({
  key: `built-in:${manifest.id}`,
  id: manifest.id,
  name: manifest.name,
  source: 'built-in',
  trust: 'built-in',
  state: 'on',
  hash: 'h',
  problems: [],
  frame: `/ext/${manifest.id}/k/`,
  manifest,
  ...over,
})

const SVG: Manifest = {
  forge_dash_extension: 1,
  id: 'svg',
  name: 'SVG studio',
  app: { icon: 'shapes', open: 'gallery' },
  panels: [{ id: 'gallery', title: 'Gallery', page: 'gallery.html', role: 'main' }],
}

function face(over: Partial<PanelFace> = {}): PanelFace {
  return { keys: [], commands: [], extension: 'Design board', press: vi.fn(), run: vi.fn(), focus: vi.fn(), ...over }
}

function renderShell(hash: string, values: Record<string, unknown> = {}, palette = false) {
  stubFetch({ '/app/prefs': values, '/api/projects': { projects: [] } })
  mounted = mountWorkbench(values, [], hash)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <AreaBar />
        <PageHeader />
        {palette && <Palette />}
      </WorkbenchProvider>
    </Providers>,
  )
  return m
}

const bar = () => screen.getByRole('navigation', { name: 'Areas' })
const crumbNames = () => [...screen.getByRole('navigation', { name: 'Where you are' }).children].map((c) => c.textContent)

describe('an extension that is an app of its own', () => {
  it('has a page of its own: no sidebar, its detail pane, and a trail that starts at the app', () => {
    syncPanels([extension()])
    const r = resolve(parse('#/extensions/design/canvas')!)!
    expect(r.page).toMatchObject({ id: 'extensions/panel', title: 'Design', sidebar: false, detail: ['ext.design.inspect'], drawer: [] })
    expect(r.page.detailOpen).toBeUndefined()
    // The panel with a scope is a tab of a run's page, not of the app's.
    expect(r.tabs.map((t) => t.panel)).toEqual(['ext.design.canvas'])
    expect(r.key).toBe('app:design')
    expect(crumbs(r, 'Design board')).toEqual([{ label: 'Design', href: '#/extensions/design/canvas' }])
    // An address of a panel the app no longer has is the app's; one of its detail pane is no tab.
    expect(resolve(parse('#/extensions/design/gone')!)!.tab?.panel).toBe('ext.design.canvas')
    expect(resolve(parse('#/extensions/design/inspect')!)!.tab).toBeNull()
    expect(resolve(parse('#/extensions/design/frames')!)!.tabs.map((t) => t.panel)).toEqual(['ext.design.canvas', 'ext.design.frames'])
  })

  it('takes its page once the extensions’ list has come, and gives it back when it is turned off', () => {
    mounted = mountWorkbench({}, [], '#/extensions/design/canvas')
    const m = mounted
    expect(m.store.key).toBe('ext:design')
    act(() => syncPanels([extension()]))
    expect(m.store.key).toBe('app:design')
    expect(m.store.hasSidebar()).toBe(false)
    expect(where(m.api, 'ext.design.canvas')).toBe('grid')
    expect(where(m.api, 'ext.design.inspect')).toBe('right')
    expect(m.store.dockVisible('right')).toBe(true)
    expect(m.store.pageName()).toBe('the Design page')
    act(() => syncPanels([extension({ state: 'off' })]))
    expect(m.store.key).toBe('ext:design')
    expect(m.saved.has('page.ext.design')).toBe(false) // a page that was only a placeholder is not kept
  })

  it('keeps its page’s name and icon while it is off, and one that nothing knows is named in words', () => {
    registry.setLayouts([]) // the list has been read
    const m = renderShell('#/extensions/design/canvas')
    // Its page has tabs once it holds another panel beside its own.
    const tab = (id: string) => {
      act(() => void m.api.addPanel({ id: 'findings', component: 'findings', title: 'Findings', position: { referencePanel: id } }))
      return within(screen.getByRole('tablist')).getAllByRole('tab')[0]
    }
    act(() => syncPanels([extension({ state: 'off' }, { ...MANIFEST, panels: [{ ...MANIFEST.panels![0], icon: 'palette' }] })]))
    const known = tab('ext.design.canvas')
    expect(known.textContent).toBe('Canvas')
    expect(known.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('kit:palette')
    act(() => m.store.go('#/extensions/other/kit-gallery'))
    const unknown = tab('ext.other.kit-gallery')
    expect(unknown.textContent).toBe('Kit gallery')
    expect(unknown.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('blocks')
  })

  it('opens at its bare address, also one that came before the extensions’ list', () => {
    mounted = mountWorkbench({}, [], '#/extensions/design')
    const m = mounted
    expect(window.location.hash).toBe('#/extensions/design')
    expect(m.api.panels).toHaveLength(0)
    act(() => syncPanels([extension()]))
    expect(window.location.hash).toBe('#/extensions/design/canvas')
    expect(m.store.key).toBe('app:design')
    expect(where(m.api, 'ext.design.canvas')).toBe('grid')
    act(() => m.store.go('#/home'))
    act(() => m.store.go('#/extensions/design'))
    expect(window.location.hash).toBe('#/extensions/design/canvas')
  })

  it('has its first panel at the bare address of an extension that is no app', () => {
    mounted = mountWorkbench({}, [], '#/extensions/notes')
    const m = mounted
    const notes: Manifest = {
      forge_dash_extension: 1,
      id: 'notes',
      name: 'Notes',
      panels: [
        { id: 'side', title: 'Beside', page: 'side.html', role: 'detail' },
        { id: 'all', title: 'All notes', page: 'all.html', role: 'main' },
      ],
    }
    act(() => syncPanels([extension({}, notes)]))
    expect(window.location.hash).toBe('#/extensions/notes/all')
    expect(where(m.api, 'ext.notes.all')).toBe('grid')
  })

  it('is on its page under Manage, which says why, where it shows no page of its own', () => {
    mounted = mountWorkbench({}, [], '#/extensions/design')
    act(() => syncPanels([extension({ state: 'off' })]))
    expect(window.location.hash).toBe('#/extensions/design') // more may still come
    act(() => registry.setLayouts([]))
    expect(window.location.hash).toBe('#/extensions/manage/design')
  })

  it('opens where the user was in it, and not in something its name is of every object', () => {
    mounted = mountWorkbench({}, [], '#/home')
    const m = mounted
    const named = extension({ key: 'user:constructor', id: 'constructor' }, { ...MANIFEST, id: 'constructor' })
    act(() => syncPanels([named]))
    act(() => m.store.goApp('constructor'))
    expect(m.store.address().path).toEqual(['extensions', 'constructor', 'canvas'])
  })

  it('that the app stumbles over is left out, and says so on its page; the others are there', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const odd = extension({ key: 'user:odd', id: 'odd', name: 'Odd' }, { ...MANIFEST, id: 'odd', panels: [null as never] })
    mounted = mountWorkbench({}, [], '#/home')
    act(() => syncAll([odd, extension()], true))
    expect(registry.apps().map((a) => a.extension)).toEqual(['design'])
    expect(problemsOf('user:odd').takenIn[0]).toContain('The app could not take in its panels')
    expect(problemsOf(extension().key).takenIn).toEqual([])
    expect(said).toHaveBeenCalled()
    // Once its files are other ones, it is taken in like any other.
    act(() => syncAll([extension({ key: 'user:odd', id: 'odd', name: 'Odd' }, { ...MANIFEST, id: 'odd' })], true))
    expect(registry.apps().map((a) => a.extension)).toEqual(['odd'])
    expect(problemsOf('user:odd').takenIn).toEqual([])
  })

  it('is laid out anew when the extension changed its panels, unless the user arranged it', async () => {
    mounted = mountWorkbench({}, [], '#/extensions/design/canvas')
    const m = mounted
    act(() => syncPanels([extension()]))
    m.store.saveNow()
    const more: Manifest = {
      ...MANIFEST,
      app: { ...MANIFEST.app!, detail: ['inspect', 'notes'] },
      panels: [...MANIFEST.panels!, { id: 'notes', title: 'Notes', page: 'notes.html', role: 'detail' }],
    }
    act(() => syncPanels([extension({}, more)]))
    expect(where(m.api, 'ext.design.notes')).toBe('right')
    // Arranged by the user: it stays as it is.
    await new Promise((resolve) => setTimeout(resolve))
    m.store.openPanelBeside('worktrees')
    await vi.waitFor(() => expect(m.store.isChanged()).toBe(true))
    act(() => syncPanels([extension()]))
    expect(where(m.api, 'worktrees')).toBe('grid')
  })

  it('has a tile on the bar: a click goes where the user last was in it, and Extensions keeps its own place', async () => {
    const m = renderShell('#/home')
    act(() => syncPanels([extension(), extension({}, SVG)]))
    act(() => m.store.go('#/extensions/manage/github'))
    const tile = (name: string) => within(bar()).getByRole('link', { name })
    await userEvent.click(tile('Design'))
    expect(window.location.hash).toBe('#/extensions/design/canvas')
    expect(tile('Design')).toHaveAttribute('aria-current', 'page')
    expect(tile('Extensions')).not.toHaveAttribute('aria-current')
    act(() => m.store.go('#/extensions/design/inspect'))
    await userEvent.click(tile('Extensions'))
    expect(window.location.hash).toBe('#/extensions/manage/github')
    await userEvent.click(tile('Design'))
    expect(window.location.hash).toBe('#/extensions/design/inspect')
    expect(m.store.shows('ext.design.inspect')).toBe(true)
  })

  it('has the keys once one went to it with the pointer, as soon as its page can take them; from the keyboard they stay on the bar', async () => {
    const m = renderShell('#/home')
    act(() => syncPanels([extension(), extension({}, SVG)]))
    const bar = within(screen.getByRole('navigation', { name: 'Areas' }))
    await userEvent.click(bar.getByRole('link', { name: 'Design' }))
    const [design, svg] = [vi.fn(), vi.fn()]
    const leave = [onPanelFocus('ext.design.canvas', design), onPanelFocus('ext.svg.gallery', svg)]
    await waitFor(() => expect(design).toHaveBeenCalledOnce())
    act(() => m.store.go('#/home'))
    const tile = bar.getByRole('link', { name: 'SVG studio' })
    tile.focus()
    await userEvent.keyboard('{Enter}')
    expect(window.location.hash).toBe('#/extensions/svg/gallery')
    expect(svg).not.toHaveBeenCalled()
    expect(tile).toHaveFocus()
    await userEvent.click(tile) // it is in front already
    expect(svg).toHaveBeenCalledOnce()
    leave.forEach((undo) => undo())
  })

  it('has its tile where the user puts it, or not at all', () => {
    const m = renderShell('#/home')
    act(() => syncPanels([extension(), extension({}, SVG)]))
    const names = () =>
      within(bar())
        .getAllByRole('link')
        .map((a) => a.getAttribute('data-app'))
        .filter(Boolean)
    expect(names()).toEqual(['design', 'svg'])
    act(() => m.store.moveBarApp('svg', 0))
    expect(names()).toEqual(['svg', 'design'])
    act(() => m.store.setBarApp('svg', false))
    expect(m.prefs.get('extensions.hidden')).toEqual({ svg: ['bar'] })
    act(() => m.store.setBarApp('svg', true))
    expect(m.prefs.get('extensions.hidden')).toEqual({})
  })

  it('says on its tile and in the header which AI is at work in it', async () => {
    renderShell('#/extensions/design/canvas')
    act(() => syncPanels([extension()]))
    let done = () => {}
    act(() => {
      done = atWork({ extension: 'built-in:design', by: 'Claude Code', title: 'Add a frame', changes: true })
    })
    expect(within(bar()).getByRole('link', { name: 'Design, Claude Code is at work' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot=at-work]')).toHaveTextContent('Claude CodeAdd a frame')
    act(() => done())
    expect(within(bar()).getByRole('link', { name: 'Design' })).toBeInTheDocument()
  })

  it('has its document’s name, its unsaved mark and its keys in the page header', async () => {
    renderShell('#/extensions/design/canvas')
    act(() => syncPanels([extension()]))
    expect(crumbNames()).toEqual(['Design'])
    // One tab is no row of tabs, and Add panel is in the page's menu.
    expect(document.querySelector('[data-slot=page-tabs]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add panel' })).toBeNull()
    const f = face({
      title: 'Landing page',
      dirty: true,
      keys: [
        { id: 'play', title: 'Play the prototype', icon: 'eye' },
        { id: 'share', title: 'Export', label: 'Export', primary: true, menu: [{ id: 'png', title: 'As PNG' }] },
      ],
    })
    act(() => setFace('ext.design.canvas', f))
    expect(crumbNames()).toEqual(['Design', 'Landing page', ''])
    expect(screen.getByRole('img', { name: 'Not saved' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Play the prototype' }))
    expect(f.press).toHaveBeenLastCalledWith('play', undefined, undefined)
    await userEvent.click(screen.getByRole('button', { name: 'Export' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'As PNG' }))
    expect(f.press).toHaveBeenLastCalledWith('share', 'png', undefined)
  })

  it('goes back to where its page begins by a press on its name in the header, if the page has said so', async () => {
    renderShell('#/extensions/design/canvas')
    act(() => syncPanels([extension()]))
    const name = () => within(screen.getByRole('navigation', { name: 'Where you are' })).queryByRole('link', { name: 'Design' })
    const f = face({ title: 'Landing page' })
    act(() => setFace('ext.design.canvas', f))
    expect([crumbNames().slice(0, 2), name()]).toEqual([['Design', 'Landing page'], null]) // it would lead to where one is
    act(() => setFace('ext.design.canvas', { ...f, home: true }))
    expect(name()).toHaveAttribute('href', '#/extensions/design/canvas')
    await userEvent.click(name()!)
    expect(f.press).toHaveBeenCalledExactlyOnceWith('home')
  })

  it('has its panel’s commands at the head of the palette, and itself among the places', async () => {
    const m = renderShell('#/extensions/design/canvas', {}, true)
    act(() => syncPanels([extension()]))
    const f = face({ commands: [{ id: 'tidy', title: 'Tidy the frames' }] })
    act(() => setFace('ext.design.canvas', f))
    act(() => m.store.setPalette(true))
    const dialog = await screen.findByRole('dialog', { name: 'Search or run a command' })
    expect(within(dialog).getAllByRole('group')[0]).toHaveAccessibleName('On this page')
    await userEvent.click(within(dialog).getByRole('option', { name: /Tidy the frames/ }))
    expect(f.focus).toHaveBeenCalled()
    expect(f.run).toHaveBeenCalledWith('tidy')
    await waitFor(() => expect(m.store.paletteOpen).toBe(false))
  })

  it('has a command of the manifest in the palette where it can work, and once when its open page offers it too', async () => {
    const m = renderShell('#/extensions/design/canvas', {}, true)
    const commands = ['new', 'tidy', 'import'].map((id) => ({ id, title: `Design: ${id}`, open: 'canvas', context: { begin: id }, ...(id === 'import' ? { needs: 'project' as const } : {}) }))
    const e = extension({}, { ...MANIFEST, commands })
    act(() => {
      syncPanels([e])
      syncContributions([e])
      setFace('ext.design.canvas', face({ commands: [{ id: 'tidy', title: 'Design: tidy' }] }))
      m.store.setPalette(true)
    })
    const dialog = await screen.findByRole('dialog', { name: 'Search or run a command' })
    await userEvent.type(within(dialog).getByRole('combobox'), 'design:')
    const names = within(dialog)
      .getAllByRole('option')
      .map((option) => /Design: (new|tidy|import)/.exec(option.textContent ?? '')?.[1])
      .filter(Boolean)
    expect(names.sort()).toEqual(['new', 'tidy'])
    act(() => syncContributions([]))
  })
})
