// The planning chat: Start a run's talk with a model before forge plans (Chat, Chats), and the Markdown its
// answers are drawn with. A message is a read-only model call (POST /app/chats/<key>/say); planning the
// drafted goal goes through the confirm dialog like any plan.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Markdown } from '@/components/forge/markdown'
import { changeDesk, clearDesk, deskAt, talkPlace } from '@/lib/chat-desk'
import type { Chat, ChatStep } from '@/lib/chats'
import type { CommandState } from '@/lib/commands'
import { chatPlace } from '@/lib/extension-chats'
import { syncPanels } from '@/lib/extensions'
import { CI, DESIGN, OFF } from '@/test/agents'
import { FakeWebSocket } from '@/test/fakes'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import { findModel } from '@/test/pick-model'
import { runSummary } from '@/test/runs'
import { focusPanel } from '@/workbench/panel-focus'
import ChatPanel from './chat'
import { Composer } from './chat-parts'
import ChatsPanel from './chats'

// What is drawn as Markdown is counted: a long talk is not drawn anew for a letter typed below it.
vi.mock('@/components/forge/markdown', async (original) => {
  const { Markdown } = await original<typeof import('@/components/forge/markdown')>()
  return { Markdown: vi.fn(Markdown) }
})

afterEach(() => {
  clearDesk('talk\nc1') // a desk outlives the panel that shows it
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

const say = (text: string): ChatStep => ({ kind: 'say', title: '', text })

// standing is what stands in an answer, from top to bottom: in the newest one, where none is named.
const standing = (answer: Element = screen.getByRole('log').firstElementChild!.lastElementChild!) => [...answer.children].map((part) => part.textContent)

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
      '/app/models': SCAN,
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
    await waitFor(() => expect(posts).toEqual([{ path: 'say', body: { text: 'Cursor, please.\nKeep the API stable.', repo: '/src/shop' } }]))
    expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveValue('')
  })

  it('says that you look at the chat while its window is in front, so that no notice tells of its answer', async () => {
    const looks = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const { h } = await panel(<ChatPanel />)
    // What the page is subscribed to, as the app has it: internal/chats Looked.
    const looked = () => (h.ws.sent as { type: string; topics?: string[] }[]).filter((m) => m.topics?.includes('chat:c1')).at(-1)?.type
    await waitFor(() => expect(looked()).toBe('subscribe'))
    looks.mockReturnValue(false) // another window
    fireEvent(window, new Event('blur'))
    await waitFor(() => expect(looked()).toBe('unsubscribe'))
    looks.mockReturnValue(true)
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(looked()).toBe('subscribe'))
    act(() => h.store.openChat('c2')) // another chat
    await waitFor(() => expect(looked()).toBe('unsubscribe'))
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
    // One line says what it does now; the rest is a press away.
    const line = screen.getByRole('button', { name: /^2 steps/ })
    expect(line).toHaveTextContent('2 stepsReadapi/search.py')
    await userEvent.click(line)
    expect(within(screen.getByRole('list', { name: 'What it did' })).getAllByRole('listitem').map((step) => step.textContent)).toEqual(['Ranrg -n cursor api/', 'Readapi/search.py'])
    expect(screen.getByRole('button', { name: 'Draft the goal' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Stop the answer' }))
    // Its key gives way to Send, so the keys go to the next message.
    expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveFocus()
    await waitFor(() => expect(posts).toEqual([{ path: 'stop', body: {} }]))
  })

  it('draws what was said once, while you write below it and while the next answer grows', async () => {
    let text = 'One'
    const answering = () => chat({ state: 'replying', turn: { n: 3, kind: 'reply', model: 'opus:high', started: NOW - 3, events: [], steps: [say('I look first.')], text } })
    const { h } = await panel(<ChatPanel />, { routes: { [`GET ${PATH}`]: answering } })
    await screen.findByText('One')
    const drawn = vi.mocked(Markdown).mockClear()
    await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'By page')
    text = 'One page'
    h.send('chats', { at: 2, key: 'c1' })
    await screen.findByText('One page')
    expect(new Set(drawn.mock.calls.map(([{ text }]) => text))).toEqual(new Set(['One page']))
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
        say('It counts the pages.'),
      ],
      text: 'Use a **cursor**',
    }
    await panel(<ChatPanel />, { routes: { [PATH]: chat({ state: 'replying', turn }) } })
    expect(await screen.findByText('Writing')).toBeInTheDocument()
    const writing = document.querySelector('[data-slot="chat-writing"]')!
    expect(writing).toHaveTextContent('Use a cursor')
    expect(writing).toHaveAttribute('aria-hidden', 'true')
    expect(writing.querySelector('strong')).toHaveTextContent('cursor')
    // What it said before stands above it. It reads nothing now: the line of its steps only says how many there were.
    expect(standing().slice(0, -1)).toEqual(['1 step', 'It counts the pages.', 'Use a cursor'])
  })

  it('leaves each thing that the model says where it came, as it goes on to something else', async () => {
    const [look, run] = [
      { kind: 'read', title: 'Read', text: 'api/search.py' },
      { kind: 'command', title: 'Ran', text: 'make test' },
    ]
    const ways = 'Two ways:\n\n1. cache the count\n2. use a cursor'
    const said = [...chat().messages, { n: 3, role: 'user' as const, kind: 'message' as const, text: 'By page', at: NOW - 9 }]
    const answering = (text: string, ...steps: ChatStep[]) =>
      chat({ state: 'replying', messages: said, turn: { n: 2, kind: 'reply', model: 'opus:high', started: NOW - 3, events: [], steps, text } })
    let now = answering('I look first.')
    const { h } = await panel(<ChatPanel />, { routes: { [`GET ${PATH}`]: () => now } })
    await screen.findByText('I look first.')
    let at = 1
    const goesOn = async (next: Chat, word: string, ...parts: string[]) => {
      now = next
      h.send('chats', { at: ++at, key: 'c1' })
      await waitFor(() => expect(standing()).toEqual([...parts, expect.stringContaining(word)]))
    }
    await goesOn(answering('', say('I look first.'), look), 'Thinking', 'I look first.', '1 stepReadapi/search.py')
    const first = screen.getByText('I look first.')
    await goesOn(answering(ways, say('I look first.'), look), 'Writing', 'I look first.', '1 step', 'Two ways:cache the countuse a cursor')
    const steps = [say('I look first.'), look, say(ways), run]
    await goesOn(answering('', ...steps), 'Thinking', 'I look first.', '1 step', 'Two ways:cache the countuse a cursor', '1 stepRanmake test')
    const whole = chat({ messages: [...said, { n: 4, role: 'assistant', kind: 'message', text: 'The second.', at: NOW, model: 'opus:high', steps, seconds: 9 }] })
    await goesOn(whole, '', 'I look first.', '1 step', 'Two ways:cache the countuse a cursor', '1 step · 9s in all', 'The second.')
    expect(screen.getByText('I look first.')).toBe(first)
  })

  it('leaves an answer where it is as it lands, with the steps that one opened', async () => {
    const steps = [{ kind: 'read', title: 'Read', text: 'api/search.py' }]
    const said = [...chat().messages, { n: 3, role: 'user' as const, kind: 'message' as const, text: 'By page', at: NOW - 9 }]
    let now = chat({ state: 'replying', messages: said, turn: { n: 2, kind: 'reply', model: 'opus:high', started: NOW - 3, events: [], steps, text: 'Use a cur' } })
    const { h } = await panel(<ChatPanel />, { routes: { [`GET ${PATH}`]: () => now } })
    await userEvent.click(await screen.findByRole('button', { name: /^1 step/ }))
    const line = screen.getByRole('button', { name: '1 step' }) // what it does now stands in the list
    now = chat({ messages: [...said, { n: 4, role: 'assistant', kind: 'message', text: 'Use a cursor.', at: NOW, model: 'opus:high', steps, seconds: 5 }] })
    h.send('chats', { at: 2, key: 'c1' })
    expect(await screen.findByText('Use a cursor.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '1 step · 5s' })).toBe(line)
    expect(line).toHaveAttribute('aria-expanded', 'true')
    expect(document.querySelector('[data-slot="chat-writing"]')).toBeNull()
  })

  it('writes a goal into its card from the first word on, without the fence that a model puts around it', async () => {
    const drafting = (text: string) => chat({ state: 'drafting', turn: { n: 2, kind: 'goal', model: 'opus:high', started: NOW - 3, events: [], text } })
    let now = drafting('')
    const { h } = await panel(<ChatPanel />, { routes: { [`GET ${PATH}`]: () => now } })
    expect(await screen.findByText('Drafting the goal')).toBeInTheDocument()
    expect(screen.queryByText('The goal for the planner')).toBeNull()
    now = drafting('```markdown\n# Paginate the search\n\nCursor')
    h.send('chats', { at: 2, key: 'c1' })
    const card = (await screen.findByText('The goal for the planner')).closest('[data-slot="goal"]') as HTMLElement
    expect(card.querySelector('[data-slot="chat-writing"]')).toHaveTextContent(/^Paginate the searchCursor$/)
    expect(within(card).getByRole('status')).toHaveTextContent('Drafting the goal')
    now = chat({ messages: [...chat().messages, { n: 3, role: 'assistant', kind: 'goal', text: '# Paginate the search\n\nCursor pagination.\n', at: NOW, model: 'opus:high' }] })
    h.send('chats', { at: 3, key: 'c1' })
    await waitFor(() => expect(within(card).getByRole('button', { name: /Plan it/ })).toBeInTheDocument()) // in the same card
    expect(within(card).queryByRole('status')).toBeNull()
  })

  it('keeps what the model says beside the goal out of its card, and a goal that you stopped in it', async () => {
    const drafting = (text: string, ...steps: ChatStep[]) => chat({ state: 'drafting', turn: { n: 2, kind: 'goal', model: 'opus:high', started: NOW - 3, events: [], text, steps } })
    let now = drafting('I check one name first.')
    const { h } = await panel(<ChatPanel />, { routes: { [`GET ${PATH}`]: () => now } })
    expect(await screen.findByText('I check one name first.')).toBeInTheDocument()
    expect(screen.queryByText('The goal for the planner')).toBeNull()
    now = drafting('# Paginate the sea', say('I check one name first.'))
    h.send('chats', { at: 2, key: 'c1' })
    const card = (await screen.findByText('The goal for the planner')).closest('[data-slot="goal"]') as HTMLElement
    expect(card).not.toHaveTextContent('I check one name first.')
    expect(screen.getByText('I check one name first.')).toBeInTheDocument()
    const stopped = { n: 3, role: 'assistant' as const, kind: 'stopped' as const, asked: 'goal' as const, text: 'Stopped before it answered.', wrote: '# Paginate the sea', at: NOW, model: 'opus:high' }
    now = chat({ messages: [...chat().messages, { ...stopped, steps: [say('I check one name first.')] }] })
    h.send('chats', { at: 3, key: 'c1' })
    const left = await screen.findByText('You stopped it here.')
    expect(left.closest('[data-slot="goal"]')).toHaveTextContent(/^The goal for the planner.*Paginate the seaYou stopped it here\.Try again$/)
    expect(standing()[0]).toBe('I check one name first.')
  })

  it('drafts the goal with the model picked for the next message', async () => {
    const { posts } = await panel(<ChatPanel />)
    await findModel(await screen.findByRole('button', { name: /^Model\s*opus\s*high/ }), 'sol')
    await userEvent.click(screen.getByRole('button', { name: 'Draft the goal' }))
    await waitFor(() => expect(posts).toEqual([{ path: 'goal', body: { model: 'sol:medium' } }]))
  })

  it('has another repository join it from the next message on, and the goal planned in all of them', async () => {
    const both = ['shop', 'api'].map((name) => ({ name, path: `/src/${name}` }))
    const talk = [...chat().messages, { n: 3, role: 'user', kind: 'message', text: 'The API too.', at: NOW } as const]
    let now = chat()
    const { h, posts, commands } = await panel(<ChatPanel />, {
      routes: {
        [`GET ${PATH}`]: () => now,
        'POST /app/chats/c1/say': (body: unknown) => {
          posts.push({ path: 'say', body })
          return (now = chat({ repos: both, state: 'replying', updated: NOW, messages: talk, turn: { n: 2, kind: 'reply', model: 'opus:high', started: NOW, events: [] } }))
        },
      },
    })
    h.send('runs', { runs: [runSummary({ key: 'k1', repo: '/src/api', repo_root: '/src/api' })] })
    // The one that it began in stays: it has no key.
    expect(await screen.findByRole('button', { name: 'Another repository' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Repository/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Another repository' }))
    await userEvent.click(await screen.findByRole('option', { name: 'api' }))
    expect(await screen.findByRole('button', { name: 'Leave out api' })).toBeInTheDocument()
    expect(posts).toEqual([])
    await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'The API too.{Enter}')
    await waitFor(() => expect(posts).toEqual([{ path: 'say', body: { text: 'The API too.', repo: '/src/shop', also: ['/src/api'] } }]))
    expect(await screen.findByText('shop + api')).toBeInTheDocument()
    // The next message is about the same ones, and need not say so.
    now = chat({ repos: both, updated: NOW + 1, messages: [...talk, { n: 4, role: 'assistant', kind: 'goal', text: 'Cursors in both.', at: NOW + 1, model: 'opus:high' }] })
    h.event('chats', { at: NOW + 1, key: 'c1' })
    const card = (await screen.findByText('The goal for the planner')).closest('[data-slot="goal"]') as HTMLElement
    await userEvent.click(within(card).getByRole('button', { name: /Plan it/ }))
    await waitFor(() => expect(commands).toEqual([{ kind: 'run.plan', repo: '/src/shop', also: ['/src/api'], goal: 'Cursors in both.', chat: 'c1', chat_goal: 4, gate: 'always' }]))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'Good.{Enter}')
    await waitFor(() => expect(posts[1]).toEqual({ path: 'say', body: { text: 'Good.', repo: '/src/shop' } }))
  })

  describe('with an extension', () => {
    const about = { extension: 'design', key: DESIGN.key, chat: 'designer', title: 'Design with AI', name: 'Design' }
    const on = (h: Awaited<ReturnType<typeof panel>>['h'], extensions = [DESIGN, CI, OFF]) => h.event('extensions', { dir: '/x', extensions })
    afterEach(() => syncPanels([]))

    it('gives the chat to one that is picked, and goes on beside its page', async () => {
      const { h, posts } = await panel(<ChatPanel />, {
        routes: {
          '/api/projects': { projects: [{ id: 'p1', name: 'Shop', root: '/src/shop', exists: true, runs: 0, archived: 0, latest: null }] },
          'POST /app/chats/c1/hand': (body: unknown) => {
            posts.push({ path: 'hand', body })
            return chat({ about })
          },
        },
      })
      syncPanels([DESIGN])
      on(h)
      const goes = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
      await userEvent.type(await screen.findByRole('textbox', { name: 'Your message' }), 'Draw it')
      await userEvent.click(screen.getByRole('button', { name: /^Who answers/ }))
      await userEvent.click(await screen.findByRole('option', { name: /^Design/ }))
      await waitFor(() => expect(goes.mock.calls.map(([id]) => id)).toEqual(['ext.design.main', 'ext.design.designer']))
      expect(posts).toEqual([{ path: 'hand', body: { repo: '/src/shop', extension: { key: DESIGN.key, chat: 'designer' } } }])
      expect(deskAt(chatPlace('design', 'designer', '/src/shop'))).toMatchObject({ chat: 'c1', text: 'Draw it' })
      clearDesk(chatPlace('design', 'designer', '/src/shop'))
    })

    describe('that Forge suggests', () => {
      const PLACE = chatPlace('design', 'designer', '/src/shop')
      const suggests = (extension: string) => `Guests first.\n\n\`\`\`forge-suggest\nextension: ${extension}\ntitle: Draw the three screens first\ntext: Nothing is built yet.\nkey: Draw it in Design\nask: Draw the cart.\n\`\`\``
      const talk = (extension = 'design') => chat({ messages: [...chat().messages.slice(0, 1), { n: 2, role: 'assistant', kind: 'message', text: suggests(extension), at: NOW - 590, model: 'opus:high' }] })
      const hand = (posts: unknown[]) => ({
        '/api/projects': { projects: [{ id: 'p1', name: 'Shop', root: '/src/shop', exists: true, runs: 0, archived: 0, latest: null }] },
        'POST /app/chats/c1/hand': (body: unknown) => {
          posts.push(body)
          return { ...talk(), about }
        },
      })
      afterEach(() => clearDesk(PLACE))

      it('takes the chat with one key, and is asked what Forge said at once', async () => {
        const handed: unknown[] = []
        const { h } = await panel(<ChatPanel />, { routes: { [PATH]: talk(), ...hand(handed) } })
        syncPanels([DESIGN])
        on(h)
        vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
        const card = await screen.findByRole('region', { name: 'Forge suggests Design' })
        expect(card).toHaveTextContent('Draw the three screens firstNothing is built yet.')
        expect(screen.getByRole('log')).not.toHaveTextContent('forge-suggest')
        await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'And then')
        await userEvent.click(within(card).getByRole('button', { name: 'Draw it in Design' }))
        await waitFor(() => expect(deskAt(PLACE)).toMatchObject({ chat: 'c1', send: 'Draw the cart.', text: 'And then' }))
        expect(handed).toEqual([{ repo: '/src/shop', extension: { key: DESIGN.key, chat: 'designer' } }])
      })

      it('is left alone for the rest of the chat after "Not now", which Forge is told', async () => {
        const { h, posts } = await panel(<ChatPanel />, { routes: { [PATH]: talk() } })
        on(h)
        await userEvent.click(await screen.findByRole('button', { name: 'Not now' }))
        expect(screen.queryByRole('region', { name: 'Forge suggests Design' })).toBeNull()
        expect(screen.getByText(/Left for now/)).toBeVisible()
        expect(screen.getByRole('button', { name: 'Draw it in Design' })).toBeEnabled() // for who thinks again
        await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'Go on.{Enter}')
        await waitFor(() => expect(posts).toEqual([{ path: 'say', body: { text: 'Go on.', repo: '/src/shop', declined: ['design'] } }]))
      })

      it('is turned on first where it is not', async () => {
        const turned: unknown[] = []
        const { h } = await panel(<ChatPanel />, {
          routes: {
            [PATH]: talk('speak'),
            ...hand([]),
            'POST /app/extensions/enable': (body: unknown) => {
              turned.push(body)
              return { extensions: [] }
            },
          },
        })
        on(h)
        const card = await screen.findByRole('region', { name: 'Forge suggests Speak' })
        expect(card).toHaveTextContent('This turns Speak on.')
        await userEvent.click(within(card).getByRole('button', { name: 'Draw it in Design' }))
        await waitFor(() => expect(turned).toHaveLength(1))
      })

      it('shows no card for one that is not there', async () => {
        const { h } = await panel(<ChatPanel />, { routes: { [PATH]: talk('nobody') } })
        on(h)
        expect(await screen.findByText('Guests first.')).toBeVisible()
        expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull()
      })
    })

    it('says who answers from where, and has each message answered by who has the chat now', async () => {
      const { h, posts } = await panel(<ChatPanel />, { routes: { [PATH]: chat({ about, began: null }) } })
      on(h)
      expect(await screen.findByText(/answers from here/)).toHaveTextContent('Design answers from here, and has read all of the above')
      expect(screen.queryByRole('button', { name: 'Draft the goal' })).toBeNull()
      await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'For a phone.{Enter}')
      await waitFor(() => expect(posts).toEqual([{ path: 'say', body: { text: 'For a phone.', repo: '/src/shop', extension: { key: DESIGN.key, chat: 'designer' } } }]))
    })

    it('sends nothing while the one that has it is not on, and says so', async () => {
      const { h, posts } = await panel(<ChatPanel />, { routes: { [PATH]: chat({ about: { ...about, extension: 'speak', key: OFF.key, chat: 'speaker', name: 'Speak' } }) } })
      on(h)
      const box = await screen.findByPlaceholderText('Speak is not on: pick who answers.')
      await userEvent.type(box, 'Hello{Enter}')
      expect(posts).toEqual([])
      expect(box).toHaveValue('Hello')
    })

    it('plans the goal that an extension wrote as it stands, and lets one send it to the model instead', async () => {
      const { h, commands, posts } = await panel(<ChatPanel />)
      on(h)
      const box = await screen.findByRole('textbox', { name: 'Your message' })
      act(() => changeDesk(talkPlace('c1'), { text: 'Build the board "Checkout"', goal: true }))
      await userEvent.click(screen.getByRole('button', { name: /^Plan it/ }))
      await waitFor(() => expect(commands).toEqual([expect.objectContaining({ kind: 'run.plan', repo: '/src/shop', goal: 'Build the board "Checkout"', chat: 'c1' })]))
      await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
      await userEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(posts).toEqual([{ path: 'say', body: { text: 'Build the board "Checkout"', repo: '/src/shop' } }]))
      expect(box).toHaveValue('')
      expect(screen.getByRole('button', { name: 'Draft the goal' })).toBeInTheDocument()
    })
  })

  // The key that asked for it is off meanwhile, and a browser then gives the keys to nothing.
  it('has the keys on Plan it once the goal is there, unless one went to write meanwhile', async () => {
    let time = NOW - 100
    let now = chat()
    const drafts = () => (now = { ...now, state: 'drafting', turn: { n: 2, kind: 'goal', model: 'opus:high', started: ++time, events: [], text: '' } })
    const { h } = await panel(<ChatPanel />, { routes: { [`GET ${PATH}`]: () => now, 'POST /app/chats/c1/goal': drafts } })
    const comes = () => {
      const goal = { n: now.messages.length + 1, role: 'assistant', kind: 'goal', text: 'Cursor pagination.', at: ++time, model: 'opus:high' } as const
      now = chat({ messages: [...now.messages, goal] })
      h.event('chats', { at: time, key: 'c1' })
    }
    const draft = await screen.findByRole('button', { name: 'Draft the goal' })
    const press = async () => {
      draft.focus()
      await userEvent.keyboard('{Enter}')
      await waitFor(() => expect(draft).toBeDisabled())
    }
    await press()
    comes()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Plan it' })).toHaveFocus())

    await press()
    const field = screen.getByRole('textbox', { name: 'Your message' })
    await userEvent.type(field, 'And')
    comes()
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Plan it' })).toHaveLength(2))
    expect(field).toHaveFocus()
  })

  it('plans the drafted goal through the confirm dialog, in the chat\'s repository', async () => {
    const goal = '# Paginate the search\n\nCursor pagination in `api/search.py`.\n'
    const talk = chat({ messages: [...chat().messages, { n: 3, role: 'assistant', kind: 'goal', text: goal, at: NOW, model: 'opus:high' }] })
    const { h, commands } = await panel(<ChatPanel />, { routes: { [PATH]: talk } })
    const card = (await screen.findByText('The goal for the planner')).closest('[data-slot="goal"]') as HTMLElement
    expect(within(card).getByRole('heading', { name: 'Paginate the search' })).toBeInTheDocument()
    await userEvent.click(within(card).getByRole('button', { name: /Plan it/ }))
    expect(await screen.findByText('Plan this run?')).toBeInTheDocument()
    expect(commands).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal, chat: 'c1', chat_goal: 3 }]) // the run will know its chat
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Plan it' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'x' }), state: 'done', exit: 0, plan: 'p1' })
    await waitFor(() => expect(h.store.selection.getPlan()).toBe('p1'))
  })

  it('lists the runs that were planned from a goal below it, and edits the goal where it stands', async () => {
    const goal = (n: number, text: string) => ({ n, role: 'assistant', kind: 'goal', text, at: NOW, model: 'opus:high' }) as const
    const talk = chat({ messages: [...chat().messages, goal(3, '# Paginate the search'), goal(4, '# Paginate the search by cursor')] })
    const { h, commands } = await panel(<ChatPanel />, { routes: { [PATH]: talk } })
    const cards = (await screen.findAllByText('The goal for the planner')).map((card) => card.closest<HTMLElement>('[data-n]')!)
    const plans = () => cards.map((card) => within(card).getByRole('button', { name: 'Plan it' }))
    const looks = plans().map((key) => key.className)
    expect(looks[0]).toBe(looks[1])
    const from = (key: string, message: number, over = {}) => runSummary({ key, goal: `The run ${key}`, origin: { kind: 'chat', key: 'c1', message }, ...over })
    h.send('runs', { runs: [from('k1', 3), from('k2', 3, { counts: {}, planning: { state: 'waiting' } }), runSummary({ key: 'k3' })] })
    expect(within(cards[0]).getAllByRole('link').map((link) => link.textContent)).toEqual(['The run k1', 'The run k2'])
    expect(within(cards[1]).queryByRole('link')).toBeNull()
    // It can be planned again, but that is not what comes next: its key is a quiet one now.
    expect(plans()[0].className).not.toBe(looks[0])
    expect(plans()[1].className).toBe(looks[1])

    // It is changed where it stands, and planned as it is then.
    const last = within(cards[1])
    await userEvent.click(last.getByRole('button', { name: 'Edit the goal' }))
    const text = last.getByRole('textbox', { name: 'The goal' })
    expect(text).toHaveFocus()
    await userEvent.type(text, ', newest first')
    await userEvent.click(last.getByRole('button', { name: 'Done' }))
    expect(last.getByRole('heading', { name: 'Paginate the search by cursor, newest first' })).toBeInTheDocument()
    await userEvent.click(plans()[1])
    await waitFor(() => expect(commands).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal: '# Paginate the search by cursor, newest first', chat: 'c1', chat_goal: 4 }]))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await userEvent.click(last.getByRole('button', { name: 'As it was drafted' }))
    expect(last.getByRole('heading', { name: 'Paginate the search by cursor' })).toBeInTheDocument()
    expect(last.queryByRole('button', { name: 'As it was drafted' })).toBeNull()
  })

  // What failed, or was stopped, after the user's last message.
  const ended = (message: Partial<Chat['messages'][number]>) =>
    chat({ messages: [chat().messages[0], { n: 2, role: 'assistant', kind: 'error', text: 'Claude stopped with an error.', at: NOW - 30, model: 'opus:high', ...message }] })

  it('an answer that failed says why, and Try again asks the same with the model picked by then', async () => {
    const failed = ended({ failure: { code: 4, harness: 'claude', words: 'The connection was closed', log: 'Error: the connection was closed\nforge: claude exited 1' } })
    let answer = (_: Chat) => {}
    const bodies: unknown[] = []
    const { h } = await panel(<ChatPanel />, {
      routes: {
        [PATH]: failed,
        'POST /app/chats/c1/retry': (body: unknown) => {
          bodies.push(body)
          return new Promise<Chat>((done) => (answer = done))
        },
      },
    })
    const said = (await screen.findByText('Claude stopped with an error.')).closest('[data-slot="chat-failed"]') as HTMLElement
    expect(said).toHaveTextContent('The connection was closed')
    // The end of the log is there for who asks.
    expect(said).not.toHaveTextContent('claude exited 1')
    fireEvent.click(within(said).getByText('What it said'))
    expect(await within(said).findByRole('group', { name: 'The end of its log' })).toHaveTextContent('forge: claude exited 1')

    await findModel(screen.getByRole('button', { name: /^Model\s*opus\s*high/ }), 'sol')
    await userEvent.click(within(said).getByRole('button', { name: 'Try again' }))
    // At once, though forge takes a moment: the failure is gone, the message is not said twice, the model thinks.
    expect(screen.queryByText('Claude stopped with an error.')).toBeNull()
    expect(screen.getByText('Thinking')).toBeInTheDocument()
    expect(within(screen.getByRole('log')).getAllByText('Paginate the search')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Stop the answer' })).toBeDisabled()
    expect(bodies).toEqual([{ model: 'sol:medium', repo: '/src/shop' }])
    // The chat as the try answered it stands until it is read again.
    answer(chat({ state: 'replying', model: 'sol:medium', messages: failed.messages.slice(0, 1), turn: { n: 2, kind: 'reply', model: 'sol:medium', started: NOW, events: [] } }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop the answer' })).toBeEnabled())
    expect(screen.queryByText('Claude stopped with an error.')).toBeNull()
    h.event('status', { read_only: true })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Your message' })).toBeDisabled())
  })

  it('a try that forge refuses leaves the failure where it was, with why', async () => {
    const refused = () => new Response(JSON.stringify({ error: 'refused', detail: 'the repository /src/shop is not there any more' }), { status: 409 })
    await panel(<ChatPanel />, { routes: { [PATH]: ended({}), 'POST /app/chats/c1/retry': refused } })
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('It could not be tried again: the repository /src/shop is not there any more')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })

  it('a usage limit says when it lifts and that another model can answer; read-only mode has no Try again', async () => {
    const { h } = await panel(<ChatPanel />, { routes: { [PATH]: ended({ text: "Claude's usage limit is reached.", failure: { code: 8, cause: 'usage_limit', harness: 'claude', reset_at: NOW + 7230 } }) } })
    const said = (await screen.findByText("Claude's usage limit is reached.")).closest('[data-slot="chat-failed"]') as HTMLElement
    // In the evening it lifts on the next day, and the day is said too: "Dec 24 00:04".
    expect(said).toHaveTextContent(/It lifts at (\d{1,2} \w{3} )?\d\d:\d\d, in 2h00m\. Another model can answer meanwhile: pick it below\./)
    h.event('status', { read_only: true })
    await waitFor(() => expect(within(said).queryByRole('button', { name: 'Try again' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Draft the goal' })).toBeDisabled()
  })

  it('an answer that failed for want of an account opens a terminal to sign in', async () => {
    const asked: unknown[] = []
    await panel(<ChatPanel />, {
      routes: {
        [PATH]: ended({ text: 'Claude is not signed in.', failure: { code: 8, cause: 'auth', harness: 'claude', hint: 'log in to claude again' } }),
        'POST /app/terminals': (body: unknown) => {
          asked.push(body)
          return { id: 't1', title: 'Sign in to Claude', command: ['sh'], dir: '/r', opener: 'you', cols: 80, rows: 24, pid: 1, started: '', running: true, attached: 0 }
        },
      },
    })
    const said = (await screen.findByText('Claude is not signed in.')).closest('[data-slot="chat-failed"]') as HTMLElement
    expect(within(said).getByRole('button', { name: 'Try again' })).toBeEnabled()
    await userEvent.click(within(said).getByRole('button', { name: 'Sign in to Claude' }))
    await waitFor(() => expect(asked).toEqual([{ typed: 'claude auth login', title: 'Sign in to Claude' }]))
  })

  it('an answer you stopped keeps what it had written, and only the newest has a Try again', async () => {
    const talk = ended({ kind: 'stopped', text: 'Stopped before it answered.' })
    talk.messages.push(
      { n: 3, role: 'user', kind: 'message', text: 'Go on', at: NOW - 20 },
      { n: 4, role: 'assistant', kind: 'stopped', text: 'Stopped before it answered.', wrote: 'Use a **cursor**, bec', at: NOW - 10 },
    )
    await panel(<ChatPanel />, { routes: { [PATH]: talk } })
    expect((await screen.findByText('cursor')).tagName).toBe('STRONG')
    expect(screen.getByText('You stopped it here.')).toBeInTheDocument()
    expect(screen.getByText('You stopped it before it answered.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
    expect(within(screen.getByText('You stopped it here.').parentElement!).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('an answer that failed, or that you stopped as it read, keeps what was said before', async () => {
    const steps = [say('I look **first**.'), { kind: 'read', title: 'Read', text: 'api/search.py' }]
    const talk = ended({ steps, seconds: 4 })
    talk.messages.push(
      { n: 3, role: 'user', kind: 'message', text: 'Go on', at: NOW - 20 },
      { n: 4, role: 'assistant', kind: 'stopped', text: 'Stopped before it answered.', steps, seconds: 2, at: NOW - 10 },
    )
    await panel(<ChatPanel />, { routes: { [PATH]: talk } })
    const failed = (await screen.findByText('Claude stopped with an error.')).closest<HTMLElement>('[data-n]')!
    expect(standing(failed)).toEqual(['I look first.', '1 step · 4s', expect.stringContaining('Claude stopped with an error.')])
    expect(standing()).toEqual(['I look first.', '1 step · 2s', 'You stopped it here.Try again'])
  })

  it('reads a failure an older forge wrote, with its log below the sentence', async () => {
    const text = 'No answer: the model failed (forge-dispatch exit 4).\n\n```\nError: closed\nforge: claude exited 1\n```'
    await panel(<ChatPanel />, { routes: { [PATH]: ended({ text }) } })
    expect(await screen.findByText('No answer: the model failed.')).toBeInTheDocument()
    expect(screen.getByText('What it said')).toBeInTheDocument()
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
        '/app/chats/c2?events=40': chat({ key: 'c2' }),
      },
    })
    expect(await screen.findByText('What should we make?')).toBeInTheDocument()
    await screen.findByRole('button', { name: /^Model\s*opus\s*high/ })
    await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'Add rate limits{Enter}')
    await waitFor(() => expect(h.store.selection.getChat()).toBe('c2'))
    expect(made).toEqual([{ repo: '/src/shop', model: 'opus:high', text: 'Add rate limits' }])
    // One writes on there.
    await screen.findByRole('button', { name: 'Draft the goal' })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveFocus())
  })

  it('has the keys in its field once it is read, for who went to it', async () => {
    focusPanel('chat') // as its page does, before the panel is drawn
    await panel(<ChatPanel />)
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveFocus())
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
    expect(box()).toHaveStyle({ height: '900px' })
    expect(box()).toHaveClass('max-h-[240px]')
  })

  it('has the keys in its field once Send was pressed, which turns into the key that stops the answer', async () => {
    const send = vi.fn()
    render(<Composer value="Cursor" onChange={() => {}} onSend={send} label="Your message" placeholder="Reply…" />)
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(send).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveFocus()
  })

  it('takes a picture that is pasted, and the words where what was copied has some', () => {
    const took: string[] = []
    render(<Composer value="" onChange={() => {}} onSend={() => {}} label="What should forge build?" placeholder="" onPictures={(files) => took.push(...files.map((file) => file.name))} />)
    const paste = (markup: string, words = '') => {
      const said: Record<string, string> = { 'text/html': markup, 'text/plain': words }
      return !fireEvent.paste(box(), { clipboardData: { files: [new File(['a'], 'image.png', { type: 'image/png' })], getData: (type: string) => said[type] ?? '' } })
    }
    expect([paste('<img src="https://example.com/a.png">'), took]).toEqual([true, ['image.png']]) // copied in a browser
    expect([paste('', 'shot.png'), took.length]).toEqual([true, 2]) // a file, copied in its folder
    // The cells of a table bring a picture of themselves along: the browser puts their words into the box.
    expect([paste('<table><tr><td>Rate</td><td>12</td></tr></table>', 'Rate\t12'), took.length]).toEqual([false, 2])
  })
})

describe('Chats', () => {
  it('lists the chats, opens one, and removes one after asking', async () => {
    const summary = { key: 'c1', chat_dir: '/d/c1', repo: '/src/shop', model: 'opus:high', title: 'Paginate the search', made: NOW, updated: NOW, state: 'idle', count: 4 }
    const removed: string[] = []
    const { h } = await panel(<ChatsPanel />, {
      values: { 'newrun.chat': null },
      routes: {
        '/app/chats': { chats: [summary, { ...summary, key: 'c2', title: null, state: 'replying', count: 1, repos: ['shop', 'api'].map((name) => ({ name, path: `/src/${name}` })) }] },
        'DELETE /app/chats/c2': () => {
          removed.push('c2')
          return { removed: true }
        },
      },
    })
    expect(await screen.findByText('2 chats')).toBeInTheDocument()
    expect(screen.getByText('A new chat')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /A new chat.*shop \+ api.*1 message/ })).toHaveAttribute('href', '#/chats/c2')
    expect(screen.getByRole('img', { name: 'Answering' })).toBeInTheDocument()
    await userEvent.click(screen.getByText('Paginate the search'))
    expect(h.store.selection.getChat()).toBe('c1')
    await userEvent.click(screen.getByRole('button', { name: 'Remove A new chat' }))
    expect(removed).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(removed).toEqual(['c2']))
  })

  it('has those with an extension among them, by its name too, and finds one by its words', async () => {
    const summary = { key: 'c1', chat_dir: '/d/c1', repo: '/src/shop', model: 'opus:high', title: 'Paginate the search', made: NOW, updated: NOW, state: 'idle', count: 4 }
    const about = { extension: 'design', key: 'built-in:design', chat: 'designer', title: 'Designer' }
    await panel(<ChatsPanel />, { routes: { '/app/chats': { chats: [summary, { ...summary, key: 'c2', title: 'A settings page', about }] } } })
    const links = () => within(screen.getByRole('list', { name: 'Chats' })).getAllByRole('link').map((a) => a.getAttribute('href'))
    await screen.findByText('2 chats')
    expect(links()).toEqual(['#/chats/c1', '#/chats/c2'])
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a chat' }), 'designer')
    expect(links()).toEqual(['#/chats/c2'])
    expect(screen.getByText('1 of 2 chats')).toBeInTheDocument()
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
