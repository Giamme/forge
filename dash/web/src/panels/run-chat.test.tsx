// The Chat tab of a run: the talk that started it, a planning chat's or that of an agent in a terminal, where the run began
// in it, and the way on: its own page, its terminal in the app, or a new one that goes on with it.
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chat } from '@/lib/chats'
import type { RunSession } from '@/lib/run-chat'
import type { TerminalInfo } from '@/lib/terminals'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runDetail, runSummary } from '@/test/runs'
import RunChatPanel from './run-chat'

const T0 = 1_765_900_000
const PATH = '/api/runs/k1/chat'
const START = 'POST /app/harnesses/claude/sessions'

beforeEach(() => {
  // Where a browser draws, these scroll and measure: here they do nothing.
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => {
  delete (Element.prototype as Partial<Element>).scrollIntoView
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

type Said = RunSession['messages'][number]
const you = (n: number, text: string): Said => ({ n, role: 'user', kind: 'message', text, at: T0 + n * 10, since: T0 + n * 10 })
const agent = (n: number, text: string, over: Partial<Said> = {}): Said => ({ n, role: 'assistant', kind: 'message', text, at: T0 + n * 10 + 5, since: T0 + n * 10, model: 'claude-opus-5-6', ...over })

function session(over: Partial<RunSession> = {}): RunSession {
  return {
    kind: 'session',
    found: 'noted',
    at: T0 + 22,
    harness: 'claude',
    session: 's-1',
    terminal: 't-1',
    dir: '/src/shop',
    there: true,
    state: 'read',
    title: 'Dark mode for the shop',
    open: false,
    busy: false,
    cut: false,
    messages: [
      you(1, 'Add a dark theme'),
      agent(2, 'I plan it with forge.', { steps: [{ kind: 'command', title: 'Ran', text: 'forge run plan --repo .' }], seconds: 14 }),
    ],
    before: 0,
    after: 0,
    starts: [{ run: 'k1', message: 2 }],
    ...over,
  }
}

// PLANNED is what forge says of a run that comes from a planning chat, and PLANNING what the page of such a chat reads.
const PLANNED = { kind: 'chat', found: 'noted', at: T0, key: 'c1', title: 'Pay in two parts', message: 2, there: true }
const PLANNING = {
  '/app/chats/c1?events=40': { key: 'c1', repo: '/src/shop', title: 'Pay in two parts', model: 'opus:high', messages: [], turn: null },
  '/app/setup': { profiles: { default: { name: 'balanced' }, profiles: [] } },
  '/app/models': { models: [] },
}

const terminal = (over: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id: 't-1',
  title: 'claude · shop',
  command: ['/usr/bin/claude'],
  dir: '/src/shop',
  opener: 'you',
  cols: 80,
  rows: 24,
  pid: 1,
  started: '2026-12-31T20:00:00Z',
  running: true,
  attached: 0,
  harness: 'claude',
  ...over,
})

// open shows the Chat tab of k1. chat answers for the chat that started it, each time that it is read.
async function open(chat: () => unknown, routes: Record<string, unknown> = {}, runs = [runSummary()]) {
  const h = await renderPanel(<RunChatPanel />, {
    at: '#/runs/k1/chat',
    values: { selection: { run: 'k1', task: null } },
    routes: { [`GET ${PATH}`]: chat, [`GET ${PATH}/1`]: chat, ...routes },
  })
  // The app answers each topic once the page subscribes to it.
  const topics: Record<string, unknown> = { runs: { runs }, 'run:k1': runDetail() }
  const tell = (message: { type?: string; topics?: string[] }) => {
    if (message.type === 'subscribe') for (const topic of message.topics ?? []) if (topic in topics) h.send(topic, topics[topic])
  }
  const send = h.ws.send.bind(h.ws)
  h.ws.send = (data) => {
    send(data)
    queueMicrotask(() => tell(JSON.parse(data)))
  }
  h.ws.sent.forEach((message) => tell(message as { type?: string; topics?: string[] }))
  return h
}

const asked = (h: Awaited<ReturnType<typeof open>>, path: string) => h.fetch.mock.calls.filter(([at]) => at === path).length
const posted = (h: Awaited<ReturnType<typeof open>>, path: string) =>
  h.fetch.mock.calls.filter(([at, init]) => at === path && init?.method === 'POST').map(([, init]) => JSON.parse(String(init!.body)) as unknown)

describe('the chat with an agent in a terminal', () => {
  it('shows what both said, and marks where the run began', async () => {
    await open(() => session({ starts: [{ run: 'k1', message: 2 }, { run: 'k2', message: 2 }] }), {}, [runSummary(), runSummary({ key: 'k2', goal: 'Sort the price list' })])
    const talk = await screen.findByRole('log', { name: 'The chat' })
    expect(within(talk).getByText('Add a dark theme')).toBeInTheDocument()
    expect(within(talk).getByText('I plan it with forge.')).toBeInTheDocument()
    expect(within(talk).getByRole('button', { name: /^1 step · 14s/ })).toBeInTheDocument()
    expect(screen.getByText('Dark mode for the shop')).toBeInTheDocument()
    expect(screen.getByText('Claude · shop')).toHaveAttribute('title', '/src/shop')
    // In the message in which it began: this run, and the other one as a link.
    const began = talk.querySelector<HTMLElement>('[data-n="2"]')!
    expect(within(began).getByText('This run started here')).toBeInTheDocument()
    expect(within(began).getByRole('link', { name: 'Sort the price list' })).toHaveAttribute('href', '#/runs/k2/tasks')
    expect(screen.queryByText(/^open/)).toBeNull() // it is in no terminal
  })

  it('marks it between what the agent had said by then and what it said after', async () => {
    const say = (text: string) => ({ kind: 'say', title: '', text })
    const steps = [say('I look first.'), { kind: 'command', title: 'Ran', text: 'forge run auto' }, say('It is under way.'), { kind: 'command', title: 'Ran', text: 'forge run show' }]
    await open(() => session({ messages: [you(1, 'Add a dark theme'), agent(2, 'It is done.', { steps, seconds: 90 })], starts: [{ run: 'k1', message: 2, step: 2 }] }))
    const began = (await screen.findByText('This run started here')).closest<HTMLElement>('[data-n]')!
    expect([...began.children].map((part) => part.textContent)).toEqual([
      'I look first.',
      '1 step',
      expect.stringContaining('This run started here'),
      'It is under way.',
      '1 step · 1m30s in all',
      'It is done.',
      expect.stringContaining('opus'),
    ])
  })

  it('goes on with it in a terminal of the app, as its harness does', async () => {
    const h = await open(() => session({ home: '/work/.claude' }), { [START]: terminal({ id: 't-9', command: ['/usr/bin/claude', '--resume', 's-1'] }) })
    const moved = vi.spyOn(h.store, 'openInTerminals').mockReturnValue()
    await userEvent.click(await screen.findByRole('button', { name: 'Open in a terminal' }))
    await waitFor(() => expect(moved).toHaveBeenCalledTimes(1))
    const launch = { dir: '/src/shop', session: 's-1', home: '/work/.claude' }
    expect(posted(h, '/app/harnesses/claude/sessions')).toEqual([launch])
    // Where its harness keeps it goes with the tile: a terminal started again finds it there.
    expect(moved.mock.calls[0]).toEqual([expect.objectContaining({ id: 't-9' }), expect.objectContaining(launch)])
  })

  it('leaves out a folder that is gone: the harness goes on in the usual one', async () => {
    const h = await open(() => session({ there: false }), { [START]: terminal({ id: 't-9' }) })
    vi.spyOn(h.store, 'openInTerminals').mockReturnValue()
    await userEvent.click(await screen.findByRole('button', { name: 'Open in a terminal' }))
    await waitFor(() => expect(posted(h, '/app/harnesses/claude/sessions')).toEqual([{ session: 's-1' }]))
  })

  it('asks first when it is open in a terminal elsewhere, as it is told right then', async () => {
    let open_: RunSession['open'] = false
    const h = await open(() => session({ open: open_ }), { [START]: terminal({ id: 't-9' }) })
    const moved = vi.spyOn(h.store, 'openInTerminals').mockReturnValue()
    const key = await screen.findByRole('button', { name: 'Open in a terminal' })
    open_ = 'idle' // since the page read it
    await userEvent.click(key)
    const question = await screen.findByRole('alertdialog', { name: 'This chat is open in another terminal' })
    expect(screen.getByText('open in another terminal')).toBeInTheDocument()
    expect(posted(h, '/app/harnesses/claude/sessions')).toEqual([])
    await userEvent.click(within(question).getByRole('button', { name: 'Open it here too' }))
    await waitFor(() => expect(moved).toHaveBeenCalledTimes(1))
  })

  it('leads to its terminal while the app has it, and says how it stands there', async () => {
    let open_: RunSession['open'] = 'idle'
    const h = await open(() => session({ open: open_ }))
    h.event('terminals', { sessions: [terminal({ turn: 'you' })], max: 32, read_only: false })
    const shown = vi.spyOn(h.store, 'showTile').mockReturnValue(true)
    await userEvent.click(await screen.findByRole('button', { name: 'Go to its terminal' }))
    expect(shown).toHaveBeenCalledWith('t-1')
    expect(screen.queryByRole('button', { name: 'Open in a terminal' })).toBeNull()
    // It is closed there: at once it can be opened again.
    const before = asked(h, `${PATH}/1`)
    open_ = false
    h.event('terminals', { sessions: [], max: 32, read_only: false })
    expect(await screen.findByRole('button', { name: 'Open in a terminal' })).toBeInTheDocument()
    await waitFor(() => expect(asked(h, `${PATH}/1`)).toBeGreaterThan(before))
    await waitFor(() => expect(screen.queryByText('open in another terminal')).toBeNull())
  })

  it('shows the answer that the agent works on, and what it asks', async () => {
    let now = session({ open: 'busy', busy: true, messages: [you(1, 'Add a dark theme'), agent(2, '', { steps: [{ kind: 'read', title: 'Read', text: 'README.md' }] })] })
    await open(() => now)
    expect(await screen.findByText('Thinking')).toBeInTheDocument()
    expect(screen.getByText('at work')).toBeInTheDocument()
    expect(screen.getByText('This run started here')).toBeInTheDocument() // in it, before it is done
    now = session({ open: 'waiting' }) // it is read again every two seconds while the agent works
    expect(await screen.findByText('asks you something', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByText('Thinking')).toBeNull()
  })

  it('opens no terminal in read-only mode', async () => {
    const h = await open(() => session())
    h.event('status', { read_only: true })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open in a terminal' })).toBeDisabled())
  })

  // part is what forge answers of a long one: the messages from one to another, of so many.
  const part = (from: number, to: number, of = 900) =>
    session({
      messages: Array.from({ length: to - from + 1 }, (_, i) => (i % 2 ? agent : you)(from + i, `Message ${from + i}`)),
      before: from - 1,
      after: of - to,
      starts: [{ run: 'k1', message: 402 }],
    })

  it('reads what came before and after a part of a long one, as one asks for it', async () => {
    const h = await open(() => part(381, 680), { [`GET ${PATH}/381`]: () => part(381, 680), [`GET ${PATH}/81`]: () => part(81, 380), [`GET ${PATH}/681`]: () => part(681, 900) })
    await userEvent.click(await screen.findByRole('button', { name: '380 earlier messages' }))
    expect(await screen.findByText('Message 81')).toBeInTheDocument()
    expect(screen.getByRole('log')).toHaveFocus() // its key goes with the last of them
    expect(screen.getByRole('button', { name: '80 earlier messages' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '220 later messages' }))
    expect(await screen.findByText('Message 900')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /later message/ })).toBeNull()
    expect([...screen.getByRole('log').querySelectorAll<HTMLElement>('[data-n]')].map((message) => Number(message.dataset.n))).toEqual(Array.from({ length: 820 }, (_, i) => 81 + i))
    // Another page and back: all of it is there, though it was only asked for once.
    h.comeBack()
    expect(await screen.findByText('Message 81')).toBeInTheDocument()
  }, 20_000)

  it('reads the few that came after that part by itself', async () => {
    await open(() => part(1, 300, 302), { [`GET ${PATH}/301`]: () => part(301, 302, 302) })
    expect(await screen.findByText('Message 302')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /message/ })).toBeNull()
  })

  it('starts anew when the person took back what is shown of it', async () => {
    let now = part(281, 300, 300)
    await open(() => now, {
      [`GET ${PATH}/281`]: () => {
        now = part(1, 100, 100)
        return session({ messages: [], before: 0, after: 0 })
      },
    })
    expect(await screen.findByText('Message 100')).toBeInTheDocument()
    expect(screen.queryByText('Message 281')).toBeNull()
  })

  it('says that only the end of a very long one is there', async () => {
    await open(() => session({ cut: true }))
    expect(await screen.findByText('This chat is very long: only the end of it is shown.')).toBeInTheDocument()
  })

  it('says that nothing was said in it yet', async () => {
    await open(() => session({ messages: [], starts: [] }))
    expect(await screen.findByText('Nothing was said in it yet.')).toBeInTheDocument()
  })
})

describe('a chat that cannot be read', () => {
  it('is told of by who it was with, and that harness opens in its folder', async () => {
    const h = await open(() => session({ harness: 'opencode', session: undefined, terminal: undefined, state: 'unread', title: null, messages: [], starts: [] }), {
      'POST /app/harnesses/opencode/sessions': terminal({ id: 't-9', harness: 'opencode' }),
    })
    vi.spyOn(h.store, 'openInTerminals').mockReturnValue()
    expect(await screen.findByText('A chat with OpenCode started this run')).toBeInTheDocument()
    expect(screen.getByText(/^The chat was with OpenCode in shop\./)).toHaveTextContent('Forge cannot read the chats of OpenCode yet.')
    await userEvent.click(screen.getByRole('button', { name: 'Open OpenCode' }))
    await waitFor(() => expect(posted(h, '/app/harnesses/opencode/sessions')).toEqual([{ dir: '/src/shop' }]))
  })

  it('says so when its harness did not say which of its chats it was', async () => {
    await open(() => session({ harness: 'openclaude', session: undefined, terminal: undefined, state: 'unnamed', title: null, messages: [], starts: [] }))
    expect(await screen.findByText(/does not say which of its chats it was, and none that Forge looked in names this run\./)).toBeInTheDocument()
  })

  it('says so when it is gone, and why Claude Code has it no more', async () => {
    await open(() => session({ state: 'gone', title: null, messages: [], starts: [] }))
    expect(await screen.findByText('The chat that started this run is gone')).toBeInTheDocument()
    expect(screen.getByText(/clears its chats after 30 days/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('a run that no chat started', () => {
  it('says that somebody did by hand, and leads to the terminal that it was in', async () => {
    const h = await open(() => ({ kind: 'hand', found: 'noted', at: T0, terminal: 't-1' }))
    expect(await screen.findByText('No chat started this run')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go to its terminal' })).toBeNull()
    h.event('terminals', { sessions: [terminal({ harness: undefined, command: ['/bin/bash'] })], max: 32, read_only: false })
    expect(await screen.findByRole('button', { name: 'Go to its terminal' })).toBeInTheDocument()
  })

  it('says that nobody knows, for a run of an older forge whose chat was not found', async () => {
    await open(() => ({ kind: 'unknown' }))
    expect(await screen.findByText('No chat is known for this run')).toBeInTheDocument()
  })

  it('asks for a newer Forge where the one that is there cannot say', async () => {
    await open(() => new Response('{"error":"not found"}', { status: 404 }))
    expect(await screen.findByText('This Forge cannot say which chat started a run')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Update Forge' })).toBeInTheDocument()
  })
})

describe('a planning chat', () => {
  const CHAT: Chat = {
    key: 'c1',
    chat_dir: '/chats/shop-1',
    id: 'shop-1',
    repo: '/src/shop',
    model: 'opus:high',
    title: 'Let people pay in two parts',
    made: T0 - 600,
    updated: T0,
    state: 'idle',
    messages: [
      { n: 1, role: 'user', kind: 'message', text: 'Let people pay in two parts', at: T0 - 600 },
      { n: 2, role: 'assistant', kind: 'goal', text: '# Pay in two parts\n\nHalf now, half on delivery.', at: T0 - 300, model: 'opus:high' },
      { n: 3, role: 'user', kind: 'message', text: 'And a receipt', at: T0 - 200 },
      { n: 4, role: 'assistant', kind: 'goal', text: '# Pay in two parts, with a receipt', at: T0 - 100, model: 'opus:high' },
    ],
    turn: null,
  }
  const from = (key: string, message: number, over = {}) => runSummary({ key, origin: { kind: 'chat', key: 'c1', title: CHAT.title, message }, ...over })
  const routes = { ...PLANNING, '/app/chats/c1?events=40': CHAT }
  const answer = (over = {}) => ({ ...PLANNED, title: CHAT.title, ...over })

  it('goes on here, with each goal’s runs below it, and opens on its own page', async () => {
    const h = await open(() => answer(), routes, [from('k1', 2), from('k2', 4, { goal: 'Pay in two parts, with a receipt' })])
    expect(await screen.findByRole('textbox', { name: 'Your message' })).toBeInTheDocument()
    const goals = screen.getAllByText('The goal for the planner').map((goal) => goal.closest<HTMLElement>('[data-n]')!)
    expect(goals.map((goal) => goal.dataset.n)).toEqual(['2', '4'])
    expect(within(goals[0]).getByText('This run started here')).toBeInTheDocument()
    expect(within(goals[1]).getByRole('link', { name: 'Pay in two parts, with a receipt' })).toHaveAttribute('href', '#/runs/k2/tasks')
    const opened = vi.spyOn(h.store, 'openChat').mockReturnValue()
    await userEvent.click(screen.getByRole('button', { name: 'Open the chat' }))
    expect(opened).toHaveBeenCalledWith('c1')
    expect(screen.queryByRole('button', { name: 'New chat' })).toBeNull()
  })

  it('says so when it was deleted', async () => {
    const h = await open(() => answer({ there: false }), routes)
    expect(await screen.findByText('The chat that this run comes from is gone')).toBeInTheDocument()
    expect(asked(h, '/app/chats/c1?events=40')).toBe(0)
  })
})

describe('the tab', () => {
  // sight says whether the tab is in front, as the browser does.
  function sight() {
    const watching = new Set<(entries: { isIntersecting: boolean }[]) => void>()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(readonly tell: (entries: { isIntersecting: boolean }[]) => void) {}
        observe = () => watching.add(this.tell)
        disconnect = () => watching.delete(this.tell)
      },
    )
    return (isIntersecting: boolean) => act(() => [...watching].forEach((tell) => tell([{ isIntersecting }])))
  }

  it('reads the chat once somebody opens it: the page of a run builds all its tabs', async () => {
    const shows = sight()
    const h = await open(() => session())
    shows(false)
    expect(asked(h, PATH)).toBe(0)
    shows(true)
    expect(await screen.findByText('Add a dark theme')).toBeInTheDocument()
    expect(asked(h, PATH)).toBe(1)
  })

  // The bell is quiet about an answer in a chat that one looks at (lib/looked-at.ts).
  it('has its planning chat looked at only while it is in front', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const shows = sight()
    const h = await open(() => PLANNED, PLANNING, [runSummary({ origin: { kind: 'chat', key: 'c1', message: 2 } })])
    const looks = () => (h.ws.sent as { type: string; topics?: string[] }[]).filter(({ topics }) => topics?.includes('chat:c1')).map(({ type }) => type)
    shows(true)
    await waitFor(() => expect(looks()).toEqual(['subscribe']))
    shows(false)
    await waitFor(() => expect(looks()).toEqual(['subscribe', 'unsubscribe']))
  })
})
