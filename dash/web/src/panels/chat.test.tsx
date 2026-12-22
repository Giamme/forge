// The planning chat: Start a run's talk with a model before forge plans (Chat, Chats), and the Markdown its
// answers are drawn with. A message is a read-only model call (POST /app/chats/<key>/say); planning the
// drafted goal goes through the confirm dialog like any plan.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Markdown } from '@/components/forge/markdown'
import type { Chat } from '@/lib/chats'
import type { CommandState } from '@/lib/commands'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import ChatPanel from './chat'
import { Composer } from './chat-parts'
import ChatsPanel from './chats'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const NOW = Math.floor(Date.now() / 1000)
const PATH = '/app/chats/c1?events=40'
const SETUP = { profiles: { default: { name: 'balanced' }, profiles: [{ name: 'balanced', default: true, body: { routing: { planner: 'opus:high', dwarf: { low: ['sol'] } } } }] } }

function chat(over: Partial<Chat> = {}): Chat {
  return {
    key: 'c1',
    chat_dir: '/home/me/.local/share/forge/chats/shop-1',
    id: 'shop-1',
    repo: '/src/shop',
    model: 'opus:high',
    title: 'Paginate the search',
    made: NOW - 600,
    updated: NOW - 60,
    state: 'idle',
    messages: [
      { n: 1, role: 'user', kind: 'message', text: 'Paginate the search', at: NOW - 600 },
      { n: 2, role: 'assistant', kind: 'message', text: 'Cursor or **page numbers**?\n\n- `api/search.py` has the query', at: NOW - 590, model: 'opus:high' },
    ],
    turn: null,
    ...over,
  }
}

function prepared(body: { kind: string }, more: Partial<CommandState> = {}): CommandState {
  return { id: 'c1', kind: body.kind, line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120, ...more }
}

async function panel(ui: React.ReactNode, { values = {}, routes = {} }: { values?: Record<string, unknown>; routes?: Record<string, unknown> } = {}) {
  const posts: { path: string; body: unknown }[] = []
  const commands: { kind: string }[] = []
  const record = (path: string, answer: unknown) => (body: unknown) => {
    posts.push({ path, body })
    return answer
  }
  const h = await renderPanel(ui, {
    values: { 'newrun.chat': 'c1', ...values },
    routes: {
      '/app/setup': SETUP,
      [PATH]: chat(),
      'POST /app/chats/c1/say': record('say', chat({ state: 'replying' })),
      'POST /app/chats/c1/goal': record('goal', chat({ state: 'drafting' })),
      'POST /app/chats/c1/stop': record('stop', chat()),
      'POST /app/commands': (body: { kind: string }) => {
        commands.push(body)
        return prepared(body)
      },
      'POST /app/commands/c1/run': prepared({ kind: 'x' }, { state: 'running' }),
      ...routes,
    },
  })
  return { h, posts, commands }
}

describe('Chat', () => {
  it('shows the talk, and a reply goes out with Enter', async () => {
    const { posts } = await panel(<ChatPanel />)
    expect(await screen.findByText(/Cursor or/)).toBeInTheDocument()
    expect(screen.getByText('page numbers').tagName).toBe('STRONG')
    expect(screen.getByText('api/search.py').tagName).toBe('CODE')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'Cursor, please.{Shift>}{Enter}{/Shift}Keep the API stable.{Enter}')
    await waitFor(() => expect(posts).toEqual([{ path: 'say', body: { text: 'Cursor, please.\nKeep the API stable.' } }]))
    expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveValue('')
  })

  it('keeps a reply you are writing while another page shows', async () => {
    const { h } = await panel(<ChatPanel />)
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your message' }), 'Cursor, ple')
    h.comeBack()
    expect(await screen.findByRole('textbox', { name: 'Your message' })).toHaveValue('Cursor, ple')
  })

  it('shows what the model reads while it answers, and stops it', async () => {
    const steps = [
      { kind: 'command', title: 'Ran', text: 'rg -n cursor api/' },
      { kind: 'read', title: 'Read', text: 'api/search.py', running: true },
    ]
    const turn = { n: 2, kind: 'reply' as const, model: 'opus:high', started: NOW - 12, events: [], steps }
    const { posts } = await panel(<ChatPanel />, { routes: { [PATH]: chat({ state: 'replying', turn }) } })
    expect(await screen.findByText('Thinking')).toBeInTheDocument()
    expect(screen.getByText('rg -n cursor api/')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Draft the goal' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Stop the answer' }))
    await waitFor(() => expect(posts).toEqual([{ path: 'stop', body: {} }]))
  })

  it('shows the answer as the model writes it', async () => {
    const turn = {
      n: 2,
      kind: 'reply' as const,
      model: 'opus:high',
      started: NOW - 3,
      events: [],
      steps: [
        { kind: 'read', title: 'Read', text: 'api/search.py' },
        { kind: 'say', title: '', text: 'Use a **cursor**', running: true },
      ],
      text: 'Use a **cursor**',
    }
    await panel(<ChatPanel />, { routes: { [PATH]: chat({ state: 'replying', turn }) } })
    expect(await screen.findByText('Writing')).toBeInTheDocument()
    const writing = document.querySelector('[data-slot="chat-writing"]')!
    expect(writing).toHaveTextContent('Use a cursor')
    expect(writing).toHaveAttribute('aria-hidden', 'true')
    expect(writing.querySelector('strong')).toHaveTextContent('cursor')
    // The text is not repeated in the lines of what the model did.
    expect(screen.getAllByText(/Use a/)).toHaveLength(1)
    expect(within(screen.getByRole('list', { name: 'What it does' })).getByRole('listitem')).toHaveTextContent('Readapi/search.py')
  })

  it('drafts the goal with the model picked for the next message', async () => {
    const { posts } = await panel(<ChatPanel />)
    await userEvent.click(await screen.findByRole('button', { name: /^Model\s*opus\s*at\s*high/ }))
    await userEvent.type(await screen.findByRole('textbox', { name: 'Another model' }), 'sol{Enter}')
    await userEvent.click(screen.getByRole('button', { name: 'Draft the goal' }))
    await waitFor(() => expect(posts).toEqual([{ path: 'goal', body: { model: 'sol:medium' } }]))
  })

  it('plans the drafted goal through the confirm dialog, in the chat\'s repository', async () => {
    const goal = '# Paginate the search\n\nCursor pagination in `api/search.py`.\n'
    const talk = chat({ messages: [...chat().messages, { n: 3, role: 'assistant', kind: 'goal', text: goal, at: NOW, model: 'opus:high' }] })
    const { h, commands } = await panel(<ChatPanel />, { routes: { [PATH]: talk } })
    const card = (await screen.findByText('The goal for the planner')).closest('[data-slot="goal"]') as HTMLElement
    expect(within(card).getByRole('heading', { name: 'Paginate the search' })).toBeInTheDocument()
    await userEvent.click(within(card).getByRole('button', { name: /Plan it/ }))
    expect(await screen.findByText('Plan this run?')).toBeInTheDocument()
    expect(commands).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal }])
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Plan it' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'x' }), state: 'done', exit: 0, plan: 'p1' })
    await waitFor(() => expect(h.store.selection.getPlan()).toBe('p1'))
  })

  it('an answer that failed says why, and read-only mode sends nothing', async () => {
    const failed = chat({ messages: [...chat().messages, { n: 3, role: 'assistant', kind: 'error', text: 'No answer: the model could not be reached (forge-dispatch exit 8).', at: NOW }] })
    const { h } = await panel(<ChatPanel />, { routes: { [PATH]: failed } })
    expect(await screen.findByText(/the model could not be reached/)).toBeInTheDocument()
    h.event('status', { read_only: true })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Your message' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Draft the goal' })).toBeDisabled()
  })

  it('with no chat picked, a new one starts from the composer', async () => {
    const made: unknown[] = []
    const { h } = await panel(<ChatPanel />, {
      values: { 'newrun.chat': null, 'newrun.draft': { repo: '/src/shop' } },
      routes: {
        '/app/chats': { chats: [] },
        'POST /app/chats': (body: unknown) => {
          made.push(body)
          return chat({ key: 'c2' })
        },
      },
    })
    expect(await screen.findByText('What should the next run do?')).toBeInTheDocument()
    await screen.findByRole('button', { name: /^Model\s*opus\s*at\s*high/ })
    await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'Add rate limits{Enter}')
    await waitFor(() => expect(h.store.selection.getChat()).toBe('c2'))
    expect(made).toEqual([{ repo: '/src/shop', model: 'opus:high', text: 'Add rate limits' }])
  })
})

describe('Composer', () => {
  // jsdom has no layout: a box in a tab behind another measures 0 both ways, a shown one what its text needs.
  function layout() {
    const at = { width: 0, height: 0 }
    const resized: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized.push(callback)
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => at.width)
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => at.height)
    return (width: number, height: number) => {
      Object.assign(at, { width, height })
      for (const callback of resized) callback()
    }
  }
  const box = () => screen.getByRole('textbox', { name: 'What should forge build?' })
  const composer = (value: string) => <Composer value={value} onChange={() => {}} onSend={() => {}} label="What should forge build?" placeholder="" />

  it('takes the height of its text once its tab is shown, when it started behind another', () => {
    const resize = layout()
    render(composer(''))
    expect(box()).toHaveStyle({ height: 'auto' }) // its rows, not the 0 px a hidden box measures
    resize(600, 62)
    expect(box()).toHaveStyle({ height: '62px' })
    // A narrower panel wraps the text on more lines; hidden again, it keeps its rows.
    resize(300, 104)
    expect(box()).toHaveStyle({ height: '104px' })
    resize(0, 0)
    expect(box()).toHaveStyle({ height: 'auto' })
  })

  it('grows with its text, up to where it scrolls', () => {
    const resize = layout()
    const { rerender } = render(composer('one line'))
    resize(600, 62)
    resize(600, 900)
    rerender(composer('many\n'.repeat(60)))
    expect(box()).toHaveStyle({ height: '240px' })
  })
})

describe('Chats', () => {
  it('lists the chats, opens one, and removes one after asking', async () => {
    const summary = { key: 'c1', chat_dir: '/d/c1', repo: '/src/shop', model: 'opus:high', title: 'Paginate the search', made: NOW, updated: NOW, state: 'idle', count: 4 }
    const removed: string[] = []
    const { h } = await panel(<ChatsPanel />, {
      values: { 'newrun.chat': null },
      routes: {
        '/app/chats': { chats: [summary, { ...summary, key: 'c2', title: null, state: 'replying', count: 1 }] },
        'DELETE /app/chats/c2': () => {
          removed.push('c2')
          return { removed: true }
        },
      },
    })
    expect(await screen.findByText('2 chats')).toBeInTheDocument()
    expect(screen.getByText('A new chat')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Answering' })).toBeInTheDocument()
    await userEvent.click(screen.getByText('Paginate the search'))
    expect(h.store.selection.getChat()).toBe('c1')
    await userEvent.click(screen.getByRole('button', { name: 'Remove A new chat' }))
    expect(removed).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(removed).toEqual(['c2']))
  })
})

describe('Markdown', () => {
  it('draws what a model writes, and a link only to http or https', () => {
    render(
      <Markdown
        text={'## Plan\n\n1. Read `a.py`\n2. Change **b**\n\n```py\nx = 1\n```\n\n| file | why |\n| --- | --- |\n| a.py | the query |\n\n[docs](https://example.com) and [bad](javascript:alert(1))\n\n> a quote'}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Read a.py', 'Change b'])
    expect(screen.getByText('x = 1').tagName).toBe('CODE')
    expect(screen.getByRole('table')).toHaveTextContent('a.pythe query')
    expect(screen.getByRole('link', { name: 'docs' })).toHaveAttribute('href', 'https://example.com')
    expect(screen.queryByRole('link', { name: 'bad' })).toBeNull()
    expect(screen.getByText('bad')).toBeInTheDocument()
    expect(screen.getByText('a quote').tagName).toBe('BLOCKQUOTE')
  })
})
