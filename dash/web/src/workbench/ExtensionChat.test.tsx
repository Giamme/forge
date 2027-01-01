// An extension's chat: the panel the app draws for an agent the extension brings. What it is about comes
// from the extension's page and goes with each message, as do pictures; the extension's tile and header
// say that the agent is at work.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { IDockviewPanelProps } from 'dockview-react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import type { Chat, ChatSummary } from '@/lib/chats'
import { changeDesk, clearDesk, deskAt, showChat, talkPlace } from '@/lib/chat-desk'
import { answeringIn, besideNow, chatPlace, pageClosed, setAbout } from '@/lib/extension-chats'
import { syncPanels, type Extension } from '@/lib/extensions'
import { FakeWebSocket } from '@/test/fakes'
import { noDock, renderPanel } from '@/test/panel'
import { ChatsAtWork } from './ChatsAtWork'
import { ExtensionPanel } from './ExtensionPanel'
import { joined } from './extension-frames'
import { AtWork } from './HeaderKeys'
import { registry } from './registry'
import { focusPanel } from './panel-focus'
import { keepLast } from './section-last'

const NOW = Math.floor(Date.now() / 1000)
const KEY = 'built-in:design'
const PLACE = chatPlace('design', 'designer', '/src/shop')

const DESIGN: Extension = {
  key: KEY,
  id: 'design',
  name: 'Design',
  source: 'built-in',
  trust: 'built-in',
  state: 'on',
  hash: 'h',
  problems: [],
  frame: '/ext/design/k/',
  manifest: {
    forge_dash_extension: 1,
    id: 'design',
    name: 'Design',
    app: { icon: 'palette', open: 'canvas', detail: ['designer'] },
    panels: [{ id: 'canvas', title: 'Canvas', page: 'canvas.html', role: 'main' }],
    tools: { add: { handler: 'page', description: 'Adds a frame', changes: 'document' } },
    agents: { designer: { title: 'Designer', about: 'Draws with you', file: 'agents/designer.md' } },
    chats: [{ id: 'designer', title: 'Design with AI', agent: 'designer', tools: ['add'], hello: 'Tell me what to draw.', starters: ['Draw a login page'] }],
  },
}

const about = { extension: 'design', key: KEY, chat: 'designer', title: 'Design with AI' }

function chat(over: Partial<Chat> = {}): Chat {
  return {
    key: 'c1',
    chat_dir: '/d/c1',
    id: 'c1',
    repo: '/src/shop',
    model: 'opus:high',
    title: 'Draw a login page',
    made: NOW - 60,
    updated: NOW - 30,
    state: 'idle',
    about,
    messages: [
      { n: 1, role: 'user', kind: 'message', text: 'Draw a login page', at: NOW - 60, context: [{ title: 'Page: Shop', text: 'id=p1', icon: 'frame' }], images: ['turns/1/picture-1.png'] },
      {
        n: 2,
        role: 'assistant',
        kind: 'message',
        text: 'It has a **form** now.',
        at: NOW - 30,
        model: 'opus:high',
        seconds: 34,
        by: about,
        steps: [
          { kind: 'tool', title: 'Add a frame', text: 'name: Login', tool: 'design__add' },
          { kind: 'command', title: 'Ran', text: 'git log', error: true },
        ],
      },
    ],
    turn: null,
    ...over,
  }
}

const summary = (over: Partial<ChatSummary> = {}): ChatSummary => ({ key: 'c1', chat_dir: '/d/c1', repo: '/src/shop', model: 'opus:high', title: 'Draw a login page', made: NOW, updated: NOW, state: 'idle', about, count: 2, ...over })

afterEach(() => {
  cleanup()
  syncPanels([])
  registry.clear()
  setAbout('design', 'designer', [])
  pageClosed('p')
  changeDesk(PLACE, { text: '', pictures: [], chat: undefined, model: null, send: null, focus: 0, sending: null, answered: null, problem: null })
  clearDesk(talkPlace('c1'))
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const api = { id: 'ext.design.designer', location: { type: 'edge', position: 'right' }, onDidLocationChange: () => ({ dispose() {} }) } as unknown as IDockviewPanelProps['api']

const SHOP = { id: 'aaaaaaaa', name: 'Shop', root: '/src/shop', exists: true, runs: 0, archived: 0, latest: null }

const SETUP = { profiles: { default: { name: 'b' }, profiles: [{ name: 'b', default: true, body: { routing: { planner: 'opus:high', dwarf: { low: ['sol'] } } } }] } }

async function open({ chats = [], one = chat(), projects = [SHOP], design = DESIGN, setup = () => SETUP }: { chats?: ChatSummary[]; one?: Chat; projects?: (typeof SHOP)[]; design?: Extension; setup?: () => unknown } = {}) {
  syncPanels([design])
  const sent: { path: string; body: Record<string, unknown> }[] = []
  let list = chats
  let now = one
  const h = await renderPanel(
    <>
      <ExtensionPanel api={api} containerApi={noDock} params={{}} />
      <ChatsAtWork />
      <AtWork extension={KEY} />
    </>,
    {
      routes: {
        '/api/projects': { projects },
        'GET /app/setup': setup,
        'GET /app/chats': () => ({ chats: list }),
        'GET /app/chats/c1?events=40': () => now,
        // (jsdom reads its own Blob, and a Response's is Node's)
        'GET /app/chats/c1/picture?name=turns%2F1%2Fpicture-1.png': () => Object.assign(new Response(), { blob: async () => new Blob(['pixels'], { type: 'image/png' }) }),
        'POST /app/chats': (body: Record<string, unknown>) => {
          sent.push({ path: 'new', body })
          const images = ((body.pictures ?? []) as unknown[]).map((_, i) => `turns/1/picture-${i + 1}.png`)
          return chat({ state: 'replying', messages: [{ n: 1, role: 'user', kind: 'message', text: String(body.text), at: NOW, images }] })
        },
        'POST /app/chats/c1/say': (body: Record<string, unknown>) => {
          sent.push({ path: 'say', body })
          return chat({ state: 'replying', messages: [...now.messages, { n: 3, role: 'user', kind: 'message', text: String(body.text), at: NOW }] })
        },
        'POST /app/chats/c1/goal': (body: Record<string, unknown>) => {
          sent.push({ path: 'goal', body })
          return chat({ about: null, state: 'drafting' })
        },
        'POST /app/chats/c1/hand': (body: Record<string, unknown>) => {
          sent.push({ path: 'hand', body })
          return chat({ about: null })
        },
      },
    },
  )
  h.event('extensions', { dir: '/x', extensions: [design] })
  let at = 0
  const say = (next: { chats?: ChatSummary[]; one?: Chat }) => {
    list = next.chats ?? list
    now = next.one ?? now
    h.event('chats', { at: ++at, key: 'c1' })
  }
  return { h, sent, say }
}

const box = () => screen.getByRole('textbox', { name: 'Your message to Designer' })

describe("an extension's chat", () => {
  it('starts with who answers and ways to start, and sends the first message with what it is about', async () => {
    const { sent } = await open()
    expect(await screen.findByRole('heading', { name: 'Designer' })).toBeInTheDocument()
    expect(screen.getByText('Tell me what to draw.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Draw a login page' }))
    expect(box()).toHaveValue('Draw a login page')
    expect(box()).toHaveFocus()
    act(() =>
      setAbout('design', 'designer', [
        { id: 'f1', title: 'Frame: Home', text: 'id=f1', icon: 'frame' },
        { id: 'f2', title: 'Frame: Cart', text: 'id=f2' },
      ]),
    )
    const carried = screen.getByRole('list', { name: 'Goes with the message' })
    await userEvent.click(within(carried).getByRole('button', { name: 'Leave out Frame: Cart' }))
    // The page says it again with the next selection: what the user took off stays off.
    act(() =>
      setAbout('design', 'designer', [
        { id: 'f1', title: 'Frame: Home', text: 'id=f1', icon: 'frame' },
        { id: 'f2', title: 'Frame: Cart', text: 'id=f2' },
      ]),
    )
    await screen.findByRole('button', { name: /^Model\s*opus\s*high/ })
    await userEvent.type(box(), '{Enter}')
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({
      path: 'new',
      body: {
        repo: '/src/shop',
        model: 'opus:high',
        text: 'Draw a login page',
        context: [{ title: 'Frame: Home', text: 'id=f1', icon: 'frame' }],
        extension: { key: KEY, chat: 'designer' },
      },
    })
    expect(box()).toHaveValue('')
    expect(within(screen.getByRole('log')).getByText('Draw a login page')).toBeInTheDocument()
  })

  it('has its bar, with the name of the new chat, from the moment the first message goes out', async () => {
    await open()
    expect(await screen.findByRole('heading', { name: 'Designer' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New chat' })).toBeNull()
    act(() => changeDesk(PLACE, { sending: { text: 'Draw a login page\nwith two fields', context: [], pictures: [], to: null } }))
    expect(within(screen.getByRole('log')).getByText(/with two fields/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Draw a login page', expanded: false })).toBeInTheDocument() // the earlier ones are under it
    expect(screen.getByRole('button', { name: 'New chat' })).toBeDisabled()
  })

  it('has room from the start for what a message is about, where the page said something the last time', async () => {
    const page = { id: 'p1', title: 'Page: Shop', text: 'id=p1' }
    const row = () => (screen.queryByRole('list', { name: 'Goes with the message' }) ? 'there' : document.querySelector('[data-slot=carried-room]') ? 'to come' : 'none')
    onTestFinished(() => localStorage.clear())
    await open()
    await screen.findByRole('heading', { name: 'Designer' })
    expect(row()).toBe('none') // never opened before
    cleanup()
    keepLast('ext.design.designer', '/src/shop', { shown: true })
    await open()
    await screen.findByRole('heading', { name: 'Designer' })
    expect(row()).toBe('to come')
    act(() => setAbout('design', 'designer', [page]))
    expect(row()).toBe('there')
    await userEvent.click(screen.getByRole('button', { name: 'Leave out Page: Shop' }))
    expect(row()).toBe('none') // who takes it off gets its room at once
  })

  it('says what its agent may change: with the tools it names, all of them when it names none, or nothing', async () => {
    const manifest = DESIGN.manifest!
    const chatWith = (tools: string[] | undefined, all = manifest.tools): Extension => ({ ...DESIGN, manifest: { ...manifest, tools: all, chats: [{ ...manifest.chats![0], tools }] } })
    const ways = [
      [chatWith(['add']), 'It reads the project, and changes things only with the tools of Design. You see each change at once.'],
      [chatWith(undefined), 'It reads the project, and changes things only with the tools of Design. You see each change at once.'],
      [chatWith([]), 'It reads the project and changes nothing.'],
      [chatWith(undefined, {}), 'It reads the project and changes nothing.'],
    ] as const
    for (const [design, words] of ways) {
      await open({ design })
      expect(await screen.findByText(words)).toBeInTheDocument()
      cleanup()
    }
  })

  it('shows the latest talk of the project with what the agent did, and goes on with it', async () => {
    const { sent, say } = await open({
      chats: [summary({ key: 'x1', about: { ...about, chat: 'other' } }), summary({ key: 'x2', repo: '/src/blog' }), summary({ key: 'x3', about: null }), summary()],
    })
    expect(await screen.findByText('form')).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Picture 1' })).toHaveAttribute('src', `data:image/png;base64,${btoa('pixels')}`)
    expect(screen.getByText('Page: Shop')).toBeInTheDocument()
    // The steps are folded to a line that says one failed.
    expect(screen.queryByText('Add a frame')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '2 steps · 1 failed · 34s' }))
    expect(within(screen.getByRole('list', { name: 'What it did' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Add a framename: Login', 'Rangit log, failed'])

    await userEvent.type(box(), 'Make it blue{Enter}')
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ path: 'say', body: { text: 'Make it blue', repo: '/src/shop', extension: { key: KEY, chat: 'designer' } } })
    expect(sent[0].body).not.toHaveProperty('model') // the chat's own
    expect(within(screen.getByRole('log')).getByText('Make it blue')).toBeInTheDocument()

    // While the agent works, its steps come as it takes them, and the message box waits.
    say({ one: chat({ state: 'replying', messages: [...chat().messages, { n: 3, role: 'user', kind: 'message', text: 'Make it blue', at: NOW }], turn: { n: 3, kind: 'reply', model: 'opus:high', started: NOW, events: [], steps: [{ kind: 'tool', title: 'Set the style', text: 'fill: blue', running: true }] } }) })
    expect(await screen.findByText('Set the style')).toBeInTheDocument()
    expect(box()).toHaveAttribute('placeholder', 'Designer is answering…')
    expect(screen.getByRole('button', { name: 'Stop the answer' })).toBeInTheDocument()
  })

  it('goes back to an earlier talk, starts a new one, and plans a run from the talk on its own page', async () => {
    const { h, sent } = await open({ chats: [summary()] })
    const goes = vi.spyOn(h.store, 'openChat').mockImplementation(() => {})
    await userEvent.click(await screen.findByRole('button', { name: 'New chat' }))
    expect(screen.getByRole('heading', { name: 'Designer' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /New chat/, expanded: false }))
    const earlier = (await screen.findByText('Chats with Designer')).closest<HTMLElement>('[data-slot="popover-content"]')!
    await userEvent.click(within(earlier).getByRole('button', { name: /^Draw a login page/ }))
    expect(await screen.findByText('form')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Plan a run from this talk' }))
    await waitFor(() => expect(sent).toEqual([{ path: 'hand', body: { repo: '/src/shop' } }, { path: 'goal', body: {} }]))
    expect(goes).toHaveBeenCalledWith('c1')
  })

  it('gives the talk back to Forge with one key, and what was being written goes along', async () => {
    const { h, sent } = await open({ chats: [summary()] })
    const goes = vi.spyOn(h.store, 'openChat').mockImplementation(() => {})
    await screen.findByText('form')
    await userEvent.type(box(), 'And now build it')
    await userEvent.click(screen.getByRole('button', { name: 'Back to Forge' }))
    await waitFor(() => expect(goes).toHaveBeenCalledWith('c1'))
    expect(sent).toEqual([{ path: 'hand', body: { repo: '/src/shop' } }])
    expect(deskAt(talkPlace('c1')).text).toBe('And now build it')
    expect(box()).toHaveValue('')
  })

  it('says where the agent took the talk over, and goes back to it only where it came from Forge', async () => {
    const { say } = await open({ chats: [summary()], one: chat({ began: about }) })
    await screen.findByText('form')
    expect(screen.queryByText(/answers from here/)).toBeNull()
    expect(besideNow('ext.design.designer')).toBeUndefined()
    say({ one: chat({ began: null, messages: [...chat().messages.slice(0, 1), { n: 2, role: 'assistant', kind: 'message', text: 'Three steps.', at: NOW }] }) })
    expect(await screen.findByText(/answers from here/)).toHaveTextContent('Design answers from here, and has read all of the above')
    expect(besideNow('ext.design.designer')).toMatchObject({ key: 'c1', repo: '/src/shop', place: PLACE })
  })

  it('has the keys in its box when its panel is gone to, and is drawn over the page in a narrow window', async () => {
    await open({ chats: [summary()] })
    await screen.findByText('form')
    act(() => void focusPanel('ext.design.designer'))
    expect(box()).toHaveFocus()
    expect(box().closest('[data-dock="right"]')).not.toBe(null) // dock.css
  })

  it('sends the words the page sends for the user, or keeps them in the box while the agent answers', async () => {
    const { sent, say } = await open({ chats: [summary()] })
    await screen.findByText('form')
    act(() => changeDesk(PLACE, { send: 'Align these', text: 'Half a thought' }))
    await waitFor(() => expect(sent.map((s) => s.body.text)).toEqual(['Align these']))
    await waitFor(() => expect(box()).toHaveValue('Half a thought'))
    act(() => changeDesk(PLACE, { text: '' }))
    say({ one: chat({ state: 'replying', messages: [...chat().messages, { n: 3, role: 'user', kind: 'message', text: 'Align these', at: NOW }] }) })
    await screen.findByRole('button', { name: 'Stop the answer' })
    act(() => changeDesk(PLACE, { send: 'And centre them' }))
    await waitFor(() => expect(box()).toHaveValue('And centre them'))
    expect(sent).toHaveLength(1)
  })

  it('comes to the front for words that it was to send from behind, where they cannot go out', async () => {
    const { h, sent, say } = await open({ chats: [summary()] })
    const comes = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    await screen.findByText('form')
    act(() => changeDesk(PLACE, { send: 'Align these', behind: true }))
    await waitFor(() => expect(sent.map((s) => s.body.text)).toEqual(['Align these']))
    expect(comes).not.toHaveBeenCalled()
    say({ one: chat({ state: 'replying', messages: [...chat().messages, { n: 3, role: 'user', kind: 'message', text: 'Align these', at: NOW }] }) })
    await screen.findByRole('button', { name: 'Stop the answer' })
    act(() => changeDesk(PLACE, { send: 'And centre them', behind: true }))
    await waitFor(() => expect(box()).toHaveValue('And centre them'))
    expect(comes.mock.calls).toEqual([['ext.design.designer']])
    expect(sent).toHaveLength(1)
  })

  it('sends them once the app knows its models, where they are still being read', async () => {
    let know = (_: unknown) => {}
    const { sent } = await open({ setup: () => new Promise((done) => (know = done)) })
    await screen.findByRole('heading', { name: 'Designer' })
    act(() => changeDesk(PLACE, { send: 'Draw a card' }))
    await new Promise((done) => setTimeout(done, 30))
    expect([sent, (box() as HTMLTextAreaElement).value]).toEqual([[], ''])
    await act(async () => know(SETUP))
    await waitFor(() => expect(sent.map((s) => [s.path, s.body.text, s.body.model])).toEqual([['new', 'Draw a card', 'opus:high']]))
    expect(box()).toHaveValue('')
  })

  it('asks with answers to press at the end of the talk, until somebody says something there', async () => {
    const colour = { talk: 'c1', title: 'Which colour?', text: 'The form has none yet.', options: [{ title: 'Blue', text: 'As the other pages.' }, { title: 'Green' }] }
    const size = { talk: 'c1', title: 'How wide?', options: [{ title: 'Narrow' }, { title: 'Wide' }] }
    const { sent, say } = await open({ chats: [summary()] })
    await screen.findByText('form')
    await screen.findByRole('button', { name: /^Model\s*opus\s*high/ })
    act(() => setAbout('design', 'designer', [], 'p', { asks: [{ ...colour, talk: 'another' }, colour] }))
    const card = screen.getByRole('region', { name: 'A question for you' })
    expect(within(screen.getByRole('log')).getByRole('region')).toBe(card)
    expect(within(card).getAllByRole('button').map((key) => key.textContent)).toEqual(['BlueAs the other pages.', 'Green']) // the other talk's is not here
    await userEvent.click(within(card).getByRole('button', { name: /^Blue/ }))
    await waitFor(() => expect(sent.map((s) => s.body.text)).toEqual(['Which colour?\nBlue']))
    expect(screen.queryByRole('region', { name: 'A question for you' })).toBeNull()

    // Several are answered together, as many as the person has an answer to.
    const said = [...chat().messages, { n: 3, role: 'user', kind: 'message', text: 'Which colour?\nBlue', at: NOW }, { n: 4, role: 'assistant', kind: 'message', text: 'It is blue.', at: NOW, model: 'opus:high' }] as Chat['messages']
    say({ one: chat({ messages: said }) })
    expect(await screen.findByText('It is blue.')).toBeInTheDocument()
    act(() => setAbout('design', 'designer', [], 'p', { asks: [colour, size] }))
    const both = await screen.findByRole('region', { name: 'Questions for you' })
    expect(within(both).getByRole('button', { name: 'Send the answers' })).toBeDisabled()
    await userEvent.click(within(both).getByRole('radio', { name: 'Green' }))
    expect(within(both).getByText('1 still open')).toBeInTheDocument()
    expect(within(both).getByRole('button', { name: 'Send 1 answer' })).toBeEnabled()
    within(both).getByRole('radio', { name: 'Narrow' }).focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(within(both).getByRole('radio', { name: 'Wide' })).toBeChecked()
    await userEvent.click(within(both).getByRole('button', { name: 'Send the answers' }))
    await waitFor(() => expect(sent.at(-1)?.body.text).toBe('Which colour?\nGreen\n\nHow wide?\nWide'))
  })

  it('turns to the talk that belongs to what the page shows, and leaves the one that somebody opens there', async () => {
    const other = chat({ key: 'c2', title: 'Draw a map', messages: [{ n: 1, role: 'user', kind: 'message', text: 'Draw a map', at: NOW }] })
    const { h, sent } = await open({ chats: [summary(), summary({ key: 'c2', title: 'Draw a map' })] })
    const answer = h.fetch.getMockImplementation()!
    h.fetch.mockImplementation(async (path, init) => (String(path).includes('/app/chats/c2') ? new Response(JSON.stringify(other)) : String(path).includes('/app/chats/gone') ? new Response('{"error":"unknown"}', { status: 404 }) : answer(path, init)))
    await screen.findByText('form')
    const shows = (talk?: string | null) => act(() => setAbout('design', 'designer', [], 'p', { talk, place: PLACE }))
    shows('c2')
    expect(await within(screen.getByRole('log')).findByText('Draw a map')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Draw a map/, expanded: false }))
    const earlier = (await screen.findByText('Chats with Designer')).closest<HTMLElement>('[data-slot="popover-content"]')!
    await userEvent.click(within(earlier).getByRole('button', { name: /^Draw a login page/ }))
    expect(await screen.findByText('form')).toBeInTheDocument()
    shows('c2') // the page says it again, with what is picked there: the person is where they went
    expect(screen.getByText('form')).toBeInTheDocument()
    shows(null)
    expect(screen.getByRole('heading', { name: 'Designer' })).toBeInTheDocument()
    shows('gone') // somebody removed it
    expect(await screen.findByRole('heading', { name: 'Designer' })).toBeInTheDocument()
    expect(screen.queryByText(/forge could not read the chat/)).toBeNull()
    await userEvent.type(box(), 'A new one{Enter}')
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: 'new', body: { text: 'A new one' } }))
  })

  it('a message on its way stays in its own talk when the page turns to another', async () => {
    await open({ chats: [summary()] })
    await screen.findByText('form')
    act(() => changeDesk(PLACE, { chat: 'c1', sending: { text: 'Make it blue', context: [], pictures: [], to: 'c1' } }))
    expect(within(screen.getByRole('log')).getByText('Make it blue')).toBeInTheDocument()
    act(() => showChat(PLACE, null))
    expect(screen.queryByText('Make it blue')).toBeNull()
    expect(box()).toHaveAttribute('placeholder', 'Designer is answering…')
  })

  it('gives back what the user was writing when other words take its place', async () => {
    const told = vi.spyOn(toast, 'add').mockReturnValue('t1')
    const undo = () => act(() => (told.mock.calls.at(-1)![0] as { actionProps: { onClick: () => void } }).actionProps.onClick())
    await open()
    await userEvent.type(box(), 'A page with')
    await userEvent.click(await screen.findByRole('button', { name: 'Draw a login page' }))
    expect(box()).toHaveValue('Draw a login page')
    expect(told.mock.calls[0][0]).toMatchObject({ title: 'These words took the place of what you were writing' })
    undo()
    expect(box()).toHaveValue('A page with')
    expect(box()).toHaveFocus()
  })

  it('a message that does not go out is back in the box, with the reason', async () => {
    const { h } = await open()
    await screen.findByRole('button', { name: /^Model\s*opus\s*high/ })
    h.fetch.mockImplementationOnce(async () => new Response(JSON.stringify({ error: 'invalid', detail: 'the agent is gone' }), { status: 400 }))
    await userEvent.type(box(), 'Draw{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('The message was not sent: the agent is gone')
    expect(box()).toHaveValue('Draw')
  })

  it('takes a pasted picture, and says when a file is not one', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 40, height: 20, close() {} }))
    const { sent } = await open()
    await screen.findByRole('button', { name: /^Model\s*opus\s*high/ })
    const paste = (...files: File[]) => fireEvent.paste(box(), { clipboardData: { files, getData: () => '' } })
    paste(new File(['words'], 'notes.txt', { type: 'text/plain' }))
    paste(new File(['pixels'], 'shot.png', { type: 'image/png' }))
    const picture = await screen.findByRole('img', { name: 'shot.png' })
    expect(picture).toHaveAttribute('src', `data:image/png;base64,${btoa('pixels')}`)
    await userEvent.type(box(), 'Like this{Enter}')
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.pictures).toEqual([{ data: btoa('pixels') }])
    expect(within(screen.getByRole('log')).getByRole('button', { name: 'Show picture 1' })).toBeInTheDocument()
  })

  it('names the agent as at work while it answers, and tells the extension’s pages', async () => {
    const emit = vi.fn()
    const left = joined({ key: KEY, panel: 'canvas', host: { emit } as never })
    const { say } = await open({ chats: [summary()] })
    expect(document.querySelector('[data-slot="at-work"]')).toBeNull()
    say({ chats: [summary({ state: 'replying' })] })
    await waitFor(() => expect(document.querySelector('[data-slot="at-work"]')).toHaveTextContent('DesignerAnswering'))
    expect(answeringIn('design', 'designer', '/src/shop')).toEqual(['c1'])
    expect(emit).toHaveBeenLastCalledWith('chat.changed', { chat: 'designer', talk: 'c1', running: true, at: NOW * 1000, project: '/src/shop' })
    say({ chats: [summary()] })
    await waitFor(() => expect(emit).toHaveBeenLastCalledWith('chat.changed', { chat: 'designer', talk: 'c1', running: false, at: NOW * 1000, project: '/src/shop' }))
    expect(document.querySelector('[data-slot="at-work"]')).toHaveTextContent('DesignerAnswered')
    left()
  })

  describe('tells them of each answer', () => {
    // hears is a page of the extension: what it was told so far.
    const hears = () => {
      const emit = vi.fn()
      onTestFinished(joined({ key: KEY, panel: 'canvas', host: { emit } as never }))
      return () => emit.mock.calls.map(([, { talk, running, at }]) => [talk, running, at])
    }

    it('where the next began before the app had looked again', async () => {
      const told = hears()
      const { say } = await open({ chats: [summary({ state: 'replying', count: 1 })] })
      await waitFor(() => expect(told()).toEqual([['c1', true, NOW * 1000]]))
      say({ chats: [summary({ state: 'replying', count: 1, updated: NOW + 1 })] }) // it is still the same one
      say({ chats: [summary({ state: 'replying', count: 3, updated: NOW + 9 })] })
      await waitFor(() => expect(told().slice(1)).toEqual([['c1', false, (NOW + 9) * 1000], ['c1', true, (NOW + 9) * 1000]]))
      expect(document.querySelector('[data-slot="at-work"]')).toHaveTextContent('DesignerAnswering')
      say({ chats: [summary({ count: 4, updated: NOW + 12 })] })
      await waitFor(() => expect(told().slice(3)).toEqual([['c1', false, (NOW + 12) * 1000]]))
    })

    it('where it came and went between two looks, and not of those that were there before', async () => {
      const told = hears()
      const { say } = await open({ chats: [summary({ count: 2 })] })
      await screen.findByText('form')
      say({ chats: [summary({ key: 'c2', count: 2, made: NOW + 3, updated: NOW + 5 }), summary({ count: 4, updated: NOW + 9 })] })
      const both = [['c2', true, (NOW + 3) * 1000], ['c2', false, (NOW + 5) * 1000], ['c1', true, NOW * 1000], ['c1', false, (NOW + 9) * 1000]]
      await waitFor(() => expect(told()).toEqual(both))
      say({ chats: [summary({ count: 4, updated: NOW + 9 })] }) // one look that missed a chat
      say({ chats: [summary({ key: 'c2', count: 2, updated: NOW + 11, title: 'Another name' }), summary({ count: 4, updated: NOW + 9 })] })
      await new Promise((done) => setTimeout(done, 100))
      expect(told()).toEqual(both)
    })
  })

  it('is its project’s own on Windows too, where git writes a folder with / and the system does not', async () => {
    const emit = vi.fn()
    const left = joined({ key: KEY, panel: 'canvas', host: { emit } as never })
    const mine = (over = {}) => summary({ repo: 'C:\\code\\shop', ...over })
    const { say } = await open({ projects: [{ ...SHOP, root: 'C:/code/shop' }], chats: [mine()] })
    expect(await screen.findByText('form')).toBeInTheDocument()
    say({ chats: [mine({ state: 'replying' })] })
    await waitFor(() => expect(answeringIn('design', 'designer', 'C:/code/shop')).toEqual(['c1']))
    expect(emit).toHaveBeenLastCalledWith('chat.changed', { chat: 'designer', talk: 'c1', running: true, at: NOW * 1000, project: 'C:/code/shop' })
    say({ chats: [mine()] })
    await waitFor(() => expect(emit).toHaveBeenLastCalledWith('chat.changed', { chat: 'designer', talk: 'c1', running: false, at: NOW * 1000, project: 'C:/code/shop' }))
    left()
  })

  it('needs a project to work in: it says what is missing, and offers nothing to begin with', async () => {
    await open({ projects: [] })
    await waitFor(() => expect(box()).toHaveAttribute('placeholder', 'Open a folder first.'))
    expect([(box() as HTMLTextAreaElement).disabled, screen.queryByRole('button', { name: 'Draw a login page' })]).toEqual([true, null])
    expect(screen.getByText('Tell me what to draw.')).toBeInTheDocument()
    cleanup()
    await open({ projects: [{ ...SHOP, exists: false }] })
    await waitFor(() => expect(box()).toHaveAttribute('placeholder', 'The folder of Shop is gone.'))
    expect([(box() as HTMLTextAreaElement).disabled, screen.queryByRole('button', { name: 'Draw a login page' })]).toEqual([true, null])
  })

  it('sends nothing in read-only mode', async () => {
    const { h } = await open()
    await waitFor(() => expect(box()).toBeEnabled())
    h.event('status', { read_only: true })
    await waitFor(() => expect(box()).toBeDisabled())
  })
})
