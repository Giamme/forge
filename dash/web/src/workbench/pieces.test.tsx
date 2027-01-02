// What the extensions add to the app's own panels, as the app draws it (Contract 10): marks and keys with
// what the extension says of them, their menus, hiding one, the keys and the menu of a list's row, sections
// and what a composer attaches.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { changeDesk, clearDesk, deskAt, useDesk } from '@/lib/chat-desk'
import { piecesOf, type SlotContext } from '@/lib/extension-pieces'
import { useExtensionPanels, type Extension, type ManifestPiece } from '@/lib/extensions'
import { ChatComposer } from '@/panels/chat-composer'
import { FakeWebSocket } from '@/test/fakes'
import { pressIn } from '@/test/frames'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { backgroundPage, harbor } from '@/test/pieces'
import { PieceKeys, PieceMarks, RowKeys, RowPieces } from './Pieces'
import { PieceSections } from './PieceSections'
import { registry } from './registry'
import { usePlaced, useRowSlot } from './use-pieces'
import { useRowMenu } from './use-row-menu'

const RUN: SlotContext = { project: '/src/api', run: 'k1', status: 'done', branch: '', base: 'main', goal: 'Add auth' }

afterEach(() => {
  cleanup()
  registry.clear()
  clearDesk('here')
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

// Follows is the app's root as far as the pieces need it: the registry follows the extensions and what the
// user hid.
function Follows() {
  useExtensionPanels()
  return null
}

let keys = 0
const PROJECTS = [
  { id: 'web', name: 'web', root: '/src/web', exists: true, runs: 0, last_run: null },
  { id: 'api', name: 'api', root: '/src/api', exists: true, runs: 1, last_run: null },
]

async function draw(ui: React.ReactNode, pieces: ManifestPiece[], answers: Parameters<typeof backgroundPage>[1] = {}, others: Extension[] = []): Promise<PanelHarness & { page: ReturnType<typeof backgroundPage> }> {
  const extension = harbor(pieces, { key: `user:drawn${++keys}` })
  const page = backgroundPage(extension.key, answers)
  onTestFinished(page.leave)
  const h = await renderPanel(
    <>
      <Follows />
      {ui}
    </>,
    { routes: { '/api/projects': { projects: PROJECTS } } },
  )
  h.event('extensions', { dir: '/x', extensions: [extension, ...others] })
  return { ...h, page }
}

function Header({ context = RUN }: { context?: SlotContext }) {
  const placed = usePlaced('run.header', context)
  return (
    <section aria-label="This run">
      <PieceMarks placed={placed} />
      <PieceKeys placed={placed} look="words" />
    </section>
  )
}

const key = (id: string, more: Partial<ManifestPiece> = {}): ManifestPiece => ({ id, slot: 'run.header', kind: 'key', title: `Key ${id}`, open: 'deploys', ...more })

describe('marks', () => {
  const MARK: ManifestPiece = { id: 'out', slot: 'run.header', kind: 'mark', title: 'Its deploy', icon: 'ship' }

  it('show the lamp and the words the extension says, and name it', async () => {
    const { page } = await draw(<Header />, [MARK], { out: () => ({ lamp: 'green', text: 'live', title: 'Deployed at 10:42' }) })
    const mark = await screen.findByTitle('Deployed at 10:42 · Harbor')
    expect(mark).toHaveTextContent('Deployed at 10:42live')
    // One that does nothing is no control.
    expect(within(mark.parentElement!).queryByRole('button')).toBeNull()
    page.says('out', () => ({ lamp: 'red', text: 'down' }))
    page.changed('out')
    expect(await screen.findByTitle('Its deploy · Harbor')).toHaveTextContent('Its deploydown')
  })

  it('show nothing until the extension answered, nor for null or nothing to say', async () => {
    const { page } = await draw(<Header />, [MARK], { out: () => ({ lamp: 'green' }) })
    const answer = page.hold()
    await waitFor(() => expect(page.asked).toHaveLength(1))
    expect(document.querySelector('[data-slot="piece-marks"]')).toBeNull()
    await act(async () => answer())
    expect(await screen.findByTitle('Its deploy · Harbor')).toBeInTheDocument()
    for (const says of [null, { title: 'Words, but no lamp' }, { lamp: 'green', hidden: true }]) {
      page.says('out', () => says)
      page.changed()
      await waitFor(() => expect(document.querySelector('[data-slot="piece-marks"]')).toBeNull())
      page.says('out', () => ({ text: 'back' }))
      page.changed()
      await screen.findByText('back')
    }
  })

  it('are pressed when they lead somewhere', async () => {
    const { store } = await draw(<Header />, [{ ...MARK, open: 'deploys' }], { out: () => ({ lamp: 'green', text: 'live' }) })
    const opened = vi.spyOn(store, 'openPanel')
    await userEvent.click(await screen.findByRole('button', { name: /Its deploy/ }))
    await waitFor(() => expect(opened).toHaveBeenCalledWith('ext.harbor.deploys'))
  })
})

describe('keys in a header', () => {
  it('say their words while there are two, and stand as icons when there are more', async () => {
    const other = harbor([key('c')], { key: 'user:other' })
    const second: Extension = { ...other, id: 'other', name: 'Other', manifest: { ...other.manifest!, id: 'other', name: 'Other' } }
    const h = await draw(<Header />, [key('a'), key('b')])
    expect(screen.getByRole('button', { name: 'Key a' })).toHaveTextContent('Key a')
    h.event('extensions', { dir: '/x', extensions: [harbor([key('a'), key('b')]), second] })
    const a = await screen.findByRole('button', { name: 'Key a' })
    expect(screen.getAllByRole('button')).toHaveLength(3)
    expect(a).not.toHaveTextContent('Key a')
  })

  it('say what the extension says of them: other words, off, or not there', async () => {
    const { page } = await draw(<Header />, [key('a', { state: true })], { a: () => ({ text: 'Ship again', title: 'Shipped at 10:42', lamp: 'green' }) })
    const button = await screen.findByRole('button', { name: 'Ship again' })
    page.says('a', () => ({ disabled: true, title: 'A deploy is on its way' }))
    page.changed()
    await waitFor(() => expect(button).toBeDisabled())
    expect(button).toHaveTextContent('Key a')
    page.says('a', () => ({ hidden: true }))
    page.changed()
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
  })

  it('keep what an extension has past its second key in More, with its entries, under its name', async () => {
    const { store } = await draw(<Header />, [key('a'), key('b'), key('c'), { ...key('d'), kind: 'menu' }])
    expect(screen.queryByRole('button', { name: 'Key c' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'More from extensions' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByText('Harbor')).toBeInTheDocument()
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Key c', 'Key d', 'What extensions add…'])
    const opened = vi.spyOn(store, 'openPanel')
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Key d' }))
    await waitFor(() => expect(opened).toHaveBeenCalledWith('ext.harbor.deploys'))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('are hidden from their own menu, which says whose they are, and Undo brings them back', async () => {
    const added = vi.spyOn(toast, 'add')
    const { store, saved } = await draw(<Header />, [key('a'), key('b')])
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Key a' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByText('From Harbor')).toBeInTheDocument()
    const went = vi.spyOn(store, 'go').mockImplementation(() => {})
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Hide this key' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Key a' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Key b' })).toBeInTheDocument()
    expect(saved.get('extensions.hidden')).toEqual({ harbor: ['piece:a'] })
    const said = added.mock.calls[0][0]
    expect(said).toMatchObject({ title: 'Hid the key Key a', description: 'It is in what Harbor adds, under Extensions.' })
    act(() => (said.actionProps as { onClick: () => void }).onClick())
    expect(await screen.findByRole('button', { name: 'Key a' })).toBeInTheDocument()
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Key a' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'What Harbor adds…' }))
    expect(went).toHaveBeenCalledWith('#/extensions/manage/harbor')
  })

  it('are only where their when is so', async () => {
    const pieces = [key('a', { when: { status: 'done' } }), key('b', { when: { status: 'running' } })]
    await draw(<Header />, pieces)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Key a'])
  })
})

// A list as the app's are: the list holds the focus, its rows are options.
const opened = vi.fn()
function List({ ids = ['k1', 'k2'] }: { ids?: string[] }) {
  const [picked, setPicked] = useState<string>('k1')
  const menu = useRowMenu('runs.row', (id) => ({ context: { ...RUN, run: id }, own: [{ title: 'Open', keys: 'Enter', run: () => opened(id) }] }), picked)
  return (
    <>
      <div role="listbox" aria-label="Runs" tabIndex={0} onContextMenu={menu.onContextMenu}>
        {ids.map((id) => (
          <Row key={id} id={id} picked={picked === id} onPick={() => setPicked(id)} />
        ))}
      </div>
      {menu.menu}
    </>
  )
}

function Row({ id, picked, onPick }: { id: string; picked: boolean; onPick: () => void }) {
  const row = useRef<HTMLDivElement>(null)
  const placed = useRowSlot('runs.row', { ...RUN, run: id }, row)
  return (
    <div ref={row} role="option" aria-selected={picked} data-row={id} onClick={onPick}>
      {id}
      <PieceMarks placed={placed} plain />
      <RowKeys placed={placed} />
    </div>
  )
}

describe('the rows of a list', () => {
  const PIECES: ManifestPiece[] = [
    { id: 'ship', slot: 'runs.row', kind: 'key', title: 'Ship it', open: 'deploys' },
    { id: 'log', slot: 'runs.row', kind: 'menu', title: 'Its log', open: 'deploys' },
    { id: 'out', slot: 'runs.row', kind: 'mark', title: 'Its deploy', open: 'deploys' },
  ]
  const says = { out: () => ({ lamp: 'green', text: 'live' }) }
  const row = (id: string) => screen.getByRole('option', { name: new RegExp(id) })

  it('show their keys under the pointer, for the pointer alone, and a press does not pick the row', async () => {
    const { store } = await draw(<List />, PIECES, says)
    expect(document.querySelector('[data-slot="row-keys"]')).toBeNull()
    fireEvent.pointerEnter(row('k2'))
    const keys = document.querySelector<HTMLElement>('[data-slot="row-keys"]')!
    expect(row('k2')).toContainElement(keys)
    // An option holds no control a reader or Tab would find.
    expect(within(row('k2')).queryByRole('button')).toBeNull()
    const ship = within(keys).getByRole('button', { name: 'Ship it', hidden: true })
    expect(ship).toHaveAttribute('tabindex', '-1')
    const panel = vi.spyOn(store, 'openPanel')
    fireEvent.click(ship)
    await waitFor(() => expect(panel).toHaveBeenCalledWith('ext.harbor.deploys'))
    expect(row('k2')).toHaveAttribute('aria-selected', 'false')
    fireEvent.pointerLeave(row('k2'))
    expect(document.querySelector('[data-slot="row-keys"]')).toBeNull()
  })

  it('show the keys of an extension that answers late under a pointer that rests on the row already', async () => {
    const { page } = await draw(<List />, [{ ...PIECES[0], state: true }], { ship: () => ({}) })
    const first = row('k1')
    Object.defineProperty(first, 'matches', { value: (selector: string) => selector === ':hover' })
    expect(document.querySelector('[data-slot="row-keys"]')).toBeNull()
    await waitFor(() => expect(page.asked).toHaveLength(1))
    await waitFor(() => expect(first).toContainElement(document.querySelector<HTMLElement>('[data-slot="row-keys"]')))
    expect(document.querySelectorAll('[data-slot="row-keys"]')).toHaveLength(1)
  })

  // The end of a row in a table, which has a title of its own to leave room for.
  function End() {
    const cell = useRef<HTMLDivElement>(null)
    const placed = useRowSlot('runs.row', RUN, cell)
    return (
      <div ref={cell} data-row="k1">
        <RowPieces placed={placed} beside={185} />
      </div>
    )
  }

  it('show their keys before their marks in a table, where a mark says its words only beside a whole title', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(34)
    await draw(<End />, PIECES, says)
    const words = await screen.findByText('live')
    const row = words.closest<HTMLElement>('[data-row]')!
    const pieces = row.querySelector('[data-slot="row-pieces"]')
    fireEvent.pointerEnter(row)
    const keys = document.querySelector<HTMLElement>('[data-slot="row-keys"]')!
    expect(keys.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The title gives way to them, for as long as they show.
    expect(pieces).toHaveStyle({ paddingLeft: '38px' })
    fireEvent.pointerLeave(row)
    expect(pieces).toHaveStyle({ paddingLeft: '0px' })
    // How wide the row must be for them; a reader has them at any width.
    expect(words.closest<HTMLElement>('[data-piece]')!.style.getPropertyValue('--room')).toBe('237px')
  })

  it('add nothing to a row nobody has anything for', async () => {
    await draw(<End />, [])
    expect(document.querySelector('[data-slot="row-pieces"]')).toBeNull()
  })

  it('keep their keys while a menu of theirs is open', async () => {
    await draw(<List />, PIECES, says)
    fireEvent.pointerEnter(row('k1'))
    fireEvent.click(within(document.querySelector<HTMLElement>('[data-slot="row-keys"]')!).getByRole('button', { name: 'More from extensions', hidden: true }))
    await screen.findByRole('menuitem', { name: /^Its log/ })
    fireEvent.pointerLeave(row('k1'))
    expect(document.querySelector('[data-slot="row-keys"]')).not.toBeNull()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(document.querySelector('[data-slot="row-keys"]')).toBeNull())
  })

  it('have a menu with what the app does first, then what the extensions add', async () => {
    await draw(<List />, PIECES, says)
    await screen.findAllByText('live')
    fireEvent.contextMenu(row('k2'), { clientX: 0, clientY: 0, button: 2 })
    const menu = await screen.findByRole('menu')
    // A mark that leads somewhere is an entry too: the keyboard cannot press it in the row.
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent?.trim())).toEqual(['OpenEnter', 'Its deploy', 'Ship it', 'Its log', 'What extensions add…'])
    await userEvent.click(within(menu).getByRole('menuitem', { name: /Open/ }))
    expect(opened).toHaveBeenCalledWith('k2')
  })

  it('open the picked row’s menu for the keyboard, and leave a field its own', async () => {
    await draw(<List />, PIECES, says)
    const list = screen.getByRole('listbox', { name: 'Runs' })
    list.focus()
    fireEvent.contextMenu(list, { button: 0 })
    await userEvent.click(await screen.findByRole('menuitem', { name: /Open/ }))
    expect(opened).toHaveBeenLastCalledWith('k1')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    // A right click beside the rows is not about one of them.
    expect(fireEvent.contextMenu(list, { button: 2 })).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('sections', () => {
  const CHECKS: ManifestPiece = { id: 'checks', slot: 'run.sections', kind: 'section', title: 'Deploys', page: 'section.html' }

  function Sections() {
    const [status, setStatus] = useState('running')
    const [run, setRun] = useState(RUN.run)
    return (
      <>
        <button onClick={() => setStatus('done')}>finish</button>
        <button onClick={() => setRun(`${run}+`)}>another run</button>
        <PieceSections slot="run.sections" context={{ ...RUN, run, status }} />
      </>
    )
  }

  // joins does the kit's part for the section's page: it gets the hello, and says what comes.
  function joins(frame: HTMLIFrameElement) {
    const target = frame.contentWindow!
    const posted = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 's1' }, source: target })))
    const [hello, , [port]] = posted.mock.calls[0] as unknown as [{ params: Record<string, unknown> }, string, MessagePort[]]
    const heard: { method?: string; params?: unknown }[] = []
    port.onmessage = (event) => void heard.push(event.data as { method?: string })
    onTestFinished(() => port.close())
    return { hello: hello.params, heard, call: (id: number, method: string, params: unknown) => port.postMessage({ jsonrpc: '2.0', id, method, params }) }
  }

  it('show the extension’s page, as high as it is, and tell it when the run moves on', async () => {
    await draw(<Sections />, [CHECKS])
    const section = screen.getByRole('region', { name: 'Deploys' })
    const frame = within(section).getByTitle('Deploys, Harbor') as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe('/ext/harbor/KEY/section.html')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    const { hello, heard, call } = joins(frame)
    expect(hello).toMatchObject({ piece: { id: 'checks', slot: 'run.sections', kind: 'section', fit: true }, context: { ...RUN, status: 'running' } })
    call(1, 'pieces.resize', { height: 141.4 })
    await waitFor(() => expect(frame.parentElement).toHaveStyle({ height: '141px' }))
    call(2, 'pieces.resize', { height: 4000 })
    await waitFor(() => expect(frame.parentElement).toHaveStyle({ height: '320px' }))
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))
    await waitFor(() => expect(heard).toContainEqual({ jsonrpc: '2.0', method: 'context.changed', params: { context: { ...RUN, status: 'done' } } }))
    expect(within(section).getByTitle('Deploys, Harbor')).toBe(frame)
  })

  it('show their page once it has drawn, and take less room only when it stays lower', async () => {
    await draw(<Sections />, [CHECKS])
    const frame = screen.getByTitle('Deploys, Harbor') as HTMLIFrameElement
    const box = frame.parentElement!
    expect(box).toHaveStyle({ height: '72px' })
    expect(frame).toHaveClass('opacity-0')
    expect(within(box).getByText('Loading.')).toHaveAttribute('aria-busy', 'true')
    const { call } = joins(frame)
    call(1, 'pieces.resize', { height: 200 })
    await waitFor(() => expect(box).toHaveStyle({ height: '200px' }))
    expect(frame).not.toHaveClass('opacity-0')
    expect(within(box).queryByText('Loading.')).toBeNull()
    // A page that turns to another run is almost empty for a moment, then as high as that run's part is.
    call(2, 'pieces.resize', { height: 40 })
    await new Promise((done) => setTimeout(done, 60))
    expect(box).toHaveStyle({ height: '200px' })
    call(3, 'pieces.resize', { height: 260 })
    await waitFor(() => expect(box).toHaveStyle({ height: '260px' }))
    call(4, 'pieces.resize', { height: 120 })
    await waitFor(() => expect(box).toHaveStyle({ height: '120px' }))
  })

  it('take less room only once the pointer has left them: it may be about to press', async () => {
    const h = await draw(<Sections />, [CHECKS])
    const box = () => screen.getByTitle('Deploys, Harbor').parentElement!
    const all = screen.getByRole('region', { name: 'Deploys' }).parentElement!
    const over = vi.spyOn(all, 'matches').mockImplementation((selector) => selector === ':hover')
    joins(screen.getByTitle('Deploys, Harbor')).call(1, 'pieces.resize', { height: 46 })
    await new Promise((done) => setTimeout(done, 400))
    expect(box()).toHaveStyle({ height: '72px' })
    over.mockRestore()
    act(() => void all.dispatchEvent(new MouseEvent('pointerleave')))
    expect(box()).toHaveStyle({ height: '46px' })
    // The next time it has that room at once, also where the pointer never left before the panel went.
    joins(screen.getByTitle('Deploys, Harbor')).call(1, 'pieces.resize', { height: 40 })
    vi.spyOn(all, 'matches').mockImplementation((selector) => selector === ':hover')
    await new Promise((done) => setTimeout(done, 400))
    expect(box()).toHaveStyle({ height: '46px' })
    h.comeBack()
    expect(box()).toHaveStyle({ height: '40px' })
  })

  it('take less room only once the pointer rests: it may be on its way to a press', async () => {
    await draw(<Sections />, [CHECKS])
    const box = screen.getByTitle('Deploys, Harbor').parentElement!
    joins(screen.getByTitle('Deploys, Harbor')).call(1, 'pieces.resize', { height: 46 })
    for (let i = 0; i < 12; i++) {
      await new Promise((done) => setTimeout(done, 50))
      act(() => void document.body.dispatchEvent(new MouseEvent('pointermove', { bubbles: true })))
    }
    expect(box).toHaveStyle({ height: '72px' })
    await waitFor(() => expect(box).toHaveStyle({ height: '46px' }))
  })

  it('keep the room that they had while the page still waits for what it shows', async () => {
    const h = await draw(<Sections />, [CHECKS])
    const heightOf = () => screen.getByTitle('Deploys, Harbor').parentElement!.style.height
    const first = joins(screen.getByTitle('Deploys, Harbor'))
    first.call(1, 'pieces.resize', { height: 90, busy: true }) // the first time all that is known
    await waitFor(() => expect(heightOf()).toBe('90px'))
    first.call(2, 'pieces.resize', { height: 200 })
    await waitFor(() => expect(heightOf()).toBe('200px'))
    h.comeBack()
    const { call } = joins(screen.getByTitle('Deploys, Harbor'))
    const { setTimeout: real } = globalThis
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms = 0) => real(run, ms > 1000 ? ms / 10 : ms)) as typeof setTimeout)
    const after = (ms: number) => new Promise((done) => real(done, ms))
    call(1, 'pieces.resize', { height: 40, busy: true })
    await after(350)
    expect(heightOf()).toBe('200px')
    call(2, 'pieces.resize', { height: 230, busy: true })
    await after(200)
    expect(heightOf()).toBe('200px')
    await waitFor(() => expect(heightOf()).toBe('230px')) // it waits for long, which is a tenth of it here
    call(3, 'pieces.resize', { height: 40 })
    await waitFor(() => expect(heightOf()).toBe('40px'))
  })

  const names = () => screen.queryAllByRole('region').map((section) => section.getAttribute('aria-label'))
  const TWO: ManifestPiece[] = [{ ...CHECKS, state: true }, { ...CHECKS, id: 'sounds', title: 'Sounds' }]

  it('come in together, in the order of their extensions', async () => {
    const { page } = await draw(<Sections />, TWO, { checks: () => ({ text: '4' }) })
    const answer = page.hold()
    await waitFor(() => expect(page.asked).toHaveLength(1))
    expect(names()).toEqual([])
    await act(async () => answer())
    await waitFor(() => expect(names()).toEqual(['Deploys', 'Sounds']))
  })

  it('stay where they are when another comes later, which has its own place the next time', async () => {
    const h = await draw(<Sections />, TWO, { checks: () => ({ text: '4' }) })
    const answer = h.page.hold()
    await waitFor(() => expect(names()).toEqual(['Sounds']), { timeout: 3000 })
    await act(async () => answer())
    await waitFor(() => expect(names()).toEqual(['Sounds', 'Deploys']))
    h.comeBack()
    expect(names()).toEqual(['Deploys', 'Sounds'])
  })

  it('come in below the others for another run when the one before had nothing for them', async () => {
    const h = await draw(<Sections />, TWO, { checks: (row) => (row.run === `${RUN.run}+` ? null : { text: '4' }) })
    await waitFor(() => expect(names()).toEqual(['Deploys', 'Sounds']))
    const sounds = screen.getByTitle('Sounds, Harbor')
    fireEvent.click(screen.getByRole('button', { name: 'another run' }))
    await waitFor(() => expect(names()).toEqual(['Sounds']))
    fireEvent.click(screen.getByRole('button', { name: 'another run' }))
    await waitFor(() => expect(names()).toEqual(['Sounds', 'Deploys']))
    expect(screen.getByTitle('Sounds, Harbor')).toBe(sounds) // and its page did not load again
    h.comeBack()
    await waitFor(() => expect(names()).toEqual(['Deploys', 'Sounds']))
  })

  it('show a page that never says how high it is a moment after it loaded', async () => {
    await draw(<Sections />, [CHECKS])
    const frame = screen.getByTitle('Deploys, Harbor')
    vi.useFakeTimers()
    fireEvent.load(frame)
    act(() => void vi.advanceTimersByTime(100))
    expect(frame).toHaveClass('opacity-0')
    act(() => void vi.advanceTimersByTime(600))
    expect(frame).not.toHaveClass('opacity-0')
  })

  it('say that they load for as long as their page says that there is nothing in it yet', async () => {
    await draw(<Sections />, [CHECKS])
    const frame = screen.getByTitle('Deploys, Harbor') as HTMLIFrameElement
    const { call } = joins(frame)
    call(1, 'pieces.resize', { height: 0, busy: true })
    fireEvent.load(frame)
    await new Promise((done) => setTimeout(done, 700)) // longer than a page has that says nothing
    expect(screen.getByText('Loading.')).toBeInTheDocument()
    expect(frame).toHaveClass('opacity-0')
    expect(frame.parentElement).toHaveStyle({ height: '72px' })
    call(2, 'pieces.resize', { height: 96 })
    await waitFor(() => expect(frame).not.toHaveClass('opacity-0'))
    expect(screen.queryByText('Loading.')).toBeNull()
    expect(frame.parentElement).toHaveStyle({ height: '96px' })
  })

  it('come back as high as they were', async () => {
    const h = await draw(<Sections />, [CHECKS])
    joins(screen.getByTitle('Deploys, Harbor')).call(1, 'pieces.resize', { height: 222 })
    await waitFor(() => expect(screen.getByTitle('Deploys, Harbor').parentElement).toHaveStyle({ height: '222px' }))
    h.comeBack()
    expect(screen.getByTitle('Deploys, Harbor').parentElement).toHaveStyle({ height: '222px' })
  })

  it('fold, stay folded, and are as high as their manifest says', async () => {
    const { saved } = await draw(<Sections />, [{ ...CHECKS, id: 'fixed', height: 90 }])
    const head = screen.getByRole('button', { name: 'Deploys' })
    expect(head).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTitle('Deploys, Harbor').parentElement).toHaveStyle({ height: '90px' })
    await userEvent.click(head)
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTitle('Deploys, Harbor')).toBeNull()
    expect(saved.get('pieces.folded')).toEqual(['harbor/fixed'])
    await userEvent.click(screen.getByRole('button', { name: 'More for Deploys' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Hide this section' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Deploys' })).toBeNull())
  })

  it('open the extension’s panel in the project they are about', async () => {
    const { store } = await draw(<Sections />, [CHECKS])
    store.pickProject('web')
    const opened = vi.spyOn(store, 'openPanel').mockImplementation(() => {})
    const picked = vi.spyOn(store, 'pickProject')
    const { hello, call } = joins(screen.getByTitle('Deploys, Harbor'))
    expect(hello).toMatchObject({ context: { project: '/src/api' } })
    pressIn(screen.getByTitle('Deploys, Harbor'))
    call(1, 'ui.open', { panel: 'deploys', context: { deploy: 7 } })
    await waitFor(() => expect(opened).toHaveBeenCalledWith('ext.harbor.deploys'))
    expect(picked).toHaveBeenCalledWith('api')
    expect(picked.mock.invocationCallOrder[0]).toBeLessThan(opened.mock.invocationCallOrder[0])
  })

  it('show only where the extension has something to show, when they have a state', async () => {
    const says = (status: string) => (status === 'done' ? { title: 'Deploys of v1.4', lamp: 'red', text: '2 failed' } : null)
    const { page } = await draw(<Sections />, [{ ...CHECKS, state: true }], { checks: (row) => says(row.status) })
    await waitFor(() => expect(page.asked).toHaveLength(1))
    expect(document.querySelector('[data-slot="piece-sections"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))
    const section = await screen.findByRole('region', { name: 'Deploys of v1.4' })
    expect(within(section).getByRole('button', { name: /^Deploys of v1\.4/ })).toHaveTextContent('Deploys of v1.42 failed')
    expect(within(section).getByTitle('Deploys, Harbor')).toBeInTheDocument()
    page.says('checks', () => ({ hidden: true }))
    page.changed('checks')
    await waitFor(() => expect(document.querySelector('[data-slot="piece-sections"]')).toBeNull())
  })
})

describe('sections with a state', () => {
  const STATED: ManifestPiece = { id: 'checks', slot: 'run.sections', kind: 'section', title: 'Deploys', page: 'section.html', state: true }

  function Runs() {
    const [run, setRun] = useState('k1')
    return (
      <>
        {['k1', 'k2', 'k3', 'k4'].map((key) => (
          <button key={key} onClick={() => setRun(key)}>
            {key}
          </button>
        ))}
        <PieceSections slot="run.sections" context={{ ...RUN, run }} />
      </>
    )
  }

  it('have the room for a run at once that they had there the last time, and none where there was nothing', async () => {
    const { page } = await draw(<Runs />, [STATED], { checks: ({ run }) => (run === 'k3' ? null : { text: '1' }) })
    const goes = (run: string) => fireEvent.click(screen.getByRole('button', { name: run }))
    const box = () => screen.queryByTitle('Deploys, Harbor')?.parentElement?.style.height
    await waitFor(() => expect(box()).toBe('72px'))
    const target = (screen.getByTitle('Deploys, Harbor') as HTMLIFrameElement).contentWindow!
    const posted = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 's1' }, source: target })))
    const [, , [port]] = posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]]
    onTestFinished(() => port.close())
    const tells = (id: number, height: number) => port.postMessage({ jsonrpc: '2.0', id, method: 'pieces.resize', params: { height } })
    tells(1, 140)
    await waitFor(() => expect(box()).toBe('140px'))
    goes('k2')
    expect(box()).toBe('140px') // nothing is known of this one: as for the last
    tells(2, 210)
    await waitFor(() => expect(box()).toBe('210px'))
    goes('k1')
    expect(box()).toBe('140px')
    goes('k3')
    await waitFor(() => expect(box()).toBeUndefined())
    goes('k2')
    await waitFor(() => expect(box()).toBe('210px'))
    page.hold()
    goes('k3')
    expect(box()).toBeUndefined()
    goes('k1')
    expect(box()).toBe('140px')
  })

  it('stay as they are, without the words, until the extension answered for another run', async () => {
    const says: Record<string, unknown> = { k1: { lamp: 'red', text: '2 failed' }, k2: { lamp: 'green', text: 'all live' }, k3: null, k4: { text: 'one' } }
    const { page } = await draw(<Runs />, [STATED], { checks: (row) => says[row.run ?? ''] })
    const head = await screen.findByRole('button', { name: /^Deploys/ })
    expect(head).toHaveTextContent('Deploys2 failed')
    const frame = screen.getByTitle('Deploys, Harbor')
    let answer = page.hold()
    fireEvent.click(screen.getByRole('button', { name: 'k2' }))
    expect(head).toHaveTextContent(/^Deploys$/)
    await act(async () => answer())
    await waitFor(() => expect(head).toHaveTextContent('Deploysall live'))
    // The same page all along: it is told of the other run, not loaded again.
    expect(screen.getByTitle('Deploys, Harbor')).toBe(frame)
    // A run with nothing to show takes the section away, and the next one waits for the answer again.
    fireEvent.click(screen.getByRole('button', { name: 'k3' }))
    await waitFor(() => expect(document.querySelector('[data-slot="piece-sections"]')).toBeNull())
    answer = page.hold()
    fireEvent.click(screen.getByRole('button', { name: 'k4' }))
    expect(document.querySelector('[data-slot="piece-sections"]')).toBeNull()
    await act(async () => answer())
    expect(await screen.findByRole('button', { name: /^Deploys/ })).toHaveTextContent('Deploysone')
  })
})

describe('what a composer attaches from an extension', () => {
  const ATTACH: ManifestPiece = { id: 'attach', slot: 'composer', kind: 'provider', title: 'From a deploy', icon: 'ship', open: 'pick' }

  function Compose({ disabled }: { disabled?: boolean }) {
    const { text } = useDesk('here')
    return <ChatComposer place="here" project="/src/api" label="Your message" placeholder="" value={text} onChange={(text) => changeDesk('here', { text })} onSend={() => {}} disabled={disabled} />
  }
  const sign = () => screen.getByRole('button', { name: /^Point at / })
  const box = () => screen.getByRole('textbox', { name: 'Your message' })

  it('is picked in the extension’s own page, and comes as chips that can be taken off', async () => {
    await draw(<Compose />, [ATTACH])
    await userEvent.type(box(), 'Why did ')
    await userEvent.click(sign())
    expect(box()).toHaveValue('Why did @')
    await userEvent.click(await screen.findByRole('option', { name: 'From a deployHarbor' }))
    // The sign was for the list alone.
    expect(box()).toHaveValue('Why did ')
    const dialog = await screen.findByRole('dialog', { name: 'From a deploy' })
    const frame = within(dialog).getByTitle('From a deploy, Harbor') as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe('/ext/harbor/KEY/pick.html')
    const target = frame.contentWindow!
    const posted = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'p1' }, source: target })))
    const [hello, , [port]] = posted.mock.calls[0] as unknown as [{ params: Record<string, unknown> }, string, MessagePort[]]
    onTestFinished(() => port.close())
    expect(hello.params).toMatchObject({ panel: 'pick', piece: { id: 'attach', slot: 'composer', kind: 'provider' }, context: { project: '/src/api' } })
    port.postMessage({ jsonrpc: '2.0', id: 1, method: 'pieces.pick', params: { items: [{ id: 'd7', title: 'Deploy 7', text: 'failed at the smoke test' }] } })
    const chips = await screen.findByRole('list', { name: 'Goes with the message' })
    expect(chips).toHaveTextContent('Deploy 7')
    expect(deskAt('here').attached).toEqual([{ id: 'harbor/attach:d7', title: 'Deploy 7', text: 'failed at the smoke test', icon: 'ship' }])
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'From a deploy' })).toBeNull())
    // A press on the chip shows what the model will read.
    await userEvent.click(within(chips).getByRole('button', { name: 'Deploy 7' }))
    expect(within(await screen.findByRole('dialog', { name: 'Deploy 7' })).getByRole('group', { name: 'What the model reads' })).toHaveTextContent('failed at the smoke test')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(within(chips).getByRole('button', { name: 'Leave out Deploy 7' }))
    expect(deskAt('here').attached).toEqual([])
  })

  it('is found by what it is called, or its extension, each beside its extension’s name', async () => {
    const of = (name: string) => harbor([{ ...ATTACH, title: `From the ${name.toLowerCase()}` }], { key: `user:${name}`, id: name.toLowerCase(), name })
    await draw(<Compose />, [ATTACH], {}, [of('Maps'), of('Boards')])
    await userEvent.type(box(), '@')
    const offered = () => screen.getAllByRole('option').map((one) => one.textContent)
    await waitFor(() => expect(offered()).toEqual(['web', 'From a deployHarbor', 'From the mapsMaps', 'From the boardsBoards']))
    await userEvent.type(box(), 'board')
    await waitFor(() => expect(offered()).toEqual(['From the boardsBoards']))
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('dialog', { name: 'From the boards' })).toBeInTheDocument()
    expect(box()).toHaveValue('')
  })

  it('is a piece like any other: hidden from its own menu, and off while the composer is', async () => {
    const { saved } = await draw(<Compose />, [ATTACH])
    await userEvent.click(sign())
    fireEvent.contextMenu(await screen.findByRole('option', { name: 'From a deployHarbor' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Hide this key' }))
    await waitFor(() => expect(saved.get('extensions.hidden')).toEqual({ harbor: ['piece:attach'] }))
    cleanup()
    await draw(<Compose disabled />, [ATTACH])
    expect(sign()).toBeDisabled()
  })
})

it('what the user hides leaves every slot at once, with the panel it would open', async () => {
  const pieces: ManifestPiece[] = [key('a'), { id: 'attach', slot: 'composer', kind: 'provider', title: 'From a deploy', open: 'pick' }]
  const h = await draw(<Header />, pieces)
  expect(registry.pieces('composer')).toHaveLength(1)
  await act(async () => void (await h.prefs.set('extensions.hidden', { harbor: ['panel:pick'] })))
  expect(registry.pieces('composer')).toEqual([])
  expect(registry.pieces('run.header')).toHaveLength(1)
  expect(piecesOf(harbor(pieces)).map((p) => p.piece)).toEqual(['a'])
})
