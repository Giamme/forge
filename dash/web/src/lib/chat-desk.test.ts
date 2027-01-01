// What a message carries (lib/chat-desk.ts): what is attached, in the room a message has, and the message
// that did not go out, back on its desk.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubFetch } from '@/test/fakes'
import { attachTo, changeDesk, clearDesk, deskAt, goalWith, MAX_CONTEXT, sendFrom, showChat, type ContextItem } from './chat-desk'

const HERE = 'a desk'
const item = (id: string, text?: string): ContextItem => ({ id, title: `Item ${id}`, text })
const ids = () => deskAt(HERE).attached.map((a) => a.id)

beforeEach(() => clearDesk(HERE))
afterEach(() => vi.unstubAllGlobals())

describe('what is attached', () => {
  it('replaces what was picked before by the same id, and takes the keys to the composer', () => {
    attachTo(HERE, [item('a', 'old'), item('b')])
    attachTo(HERE, [item('a', 'new')])
    expect(deskAt(HERE).attached.map((a) => [a.id, a.text])).toEqual([
      ['b', undefined],
      ['a', 'new'],
    ])
    expect(deskAt(HERE)).toMatchObject({ focus: 2, problem: null })
  })

  it('is eight things at most, with what the page says it is about', () => {
    attachTo(HERE, Array.from({ length: 6 }, (_, i) => item(`i${i}`)), [item('p1'), item('p2'), item('p3')])
    expect(ids()).toEqual(['i0', 'i1', 'i2', 'i3', 'i4'])
    expect(deskAt(HERE).problem).toBe('A message takes 8 things at most.')
  })

  it('is cut to the characters a message still carries, and says so', () => {
    attachTo(HERE, [item('a', 'x'.repeat(MAX_CONTEXT - 100)), item('b', 'y'.repeat(300)), item('c', 'z')], [item('p', 'w'.repeat(50))])
    expect(deskAt(HERE).attached.map((a) => a.text?.length)).toEqual([MAX_CONTEXT - 100, 50, undefined])
    expect(deskAt(HERE).problem).toBe('A message carries 8000 characters of what is attached: the rest was cut.')
  })

  it('is written below a goal: a planner takes words alone', () => {
    expect(goalWith(' Fix the login \n', [])).toBe('Fix the login')
    expect(goalWith('Fix the login', [item('a', 'It fails on Safari'), item('b')])).toBe('Fix the login\n\n---\n\nItem a\n\nIt fails on Safari\n\n---\n\nItem b')
    expect(goalWith('', [item('a')])).toBe('Item a')
  })
})

describe('a message', () => {
  const CHAT = { key: 'c1', chat_dir: '/d', id: 'c1', repo: '/src/api', model: 'opus:high', title: 'x', made: 1, updated: 1, state: 'replying', messages: [], turn: null }

  it('goes with what is on the desk, which is clear again', async () => {
    const fetch = stubFetch({ 'POST /app/chats': CHAT })
    attachTo(HERE, [{ ...item('a', 'It fails on Safari'), icon: 'bug' }, item('b')])
    changeDesk(HERE, { text: 'Look at this' })
    const sent = await sendFrom(HERE, { text: 'Look at this', to: null, model: 'opus:high', project: '/src/api' })
    expect(sent?.key).toBe('c1')
    const body = JSON.parse(String(fetch.mock.calls[0][1]?.body)) as Record<string, unknown>
    expect(body.context).toEqual([{ title: 'Item a', text: 'It fails on Safari', icon: 'bug' }, { title: 'Item b' }])
    expect(body).not.toHaveProperty('pictures')
    expect(body).not.toHaveProperty('extension')
    expect(deskAt(HERE)).toMatchObject({ text: '', attached: [], sending: null, chat: 'c1' })
  })

  it('says with each thing which of its pictures shows it, as far as they go', async () => {
    const fetch = stubFetch({ 'POST /app/chats': CHAT })
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 4, height: 4, close: () => {} }))
    const image = new Blob(['x'], { type: 'image/png' })
    changeDesk(HERE, { pictures: [1, 2].map((id) => ({ id, name: `${id}.png`, url: 'data:image/png;base64,AA==' })) })
    attachTo(HERE, [{ ...item('a', 'The home page'), image }, item('b', 'An issue'), { ...item('c'), image }, { ...item('d', 'One too many'), image }])
    await sendFrom(HERE, { text: 'Look at these', to: null, model: 'opus:high', project: '/src/api' })
    const body = JSON.parse(String(fetch.mock.calls[0][1]?.body)) as { context: { text?: string }[]; pictures: unknown[] }
    expect(body.context.map(({ text }) => text)).toEqual(['picture-3 shows it.\nThe home page', 'An issue', 'picture-4 shows it.', 'One too many'])
    expect(body.pictures).toHaveLength(4)
  })

  it('that does not go out is back on the desk, with the reason', async () => {
    stubFetch({ 'POST /app/chats': () => new Response(JSON.stringify({ error: 'no model answers' }), { status: 503 }) })
    attachTo(HERE, [item('a', 'It fails on Safari')])
    expect(await sendFrom(HERE, { text: 'Look at this', to: null, model: 'opus:high', project: '/src/api' })).toBeNull()
    expect(deskAt(HERE)).toMatchObject({ text: 'Look at this', sending: null, problem: 'The chat could not start: no model answers' })
    expect(ids()).toEqual(['a'])
  })
})

describe('a desk that turns to another of its chats', () => {
  const PICTURE = { id: 1, name: 'shot.png', url: 'data:image/png;base64,AA==' }
  beforeEach(() => {
    for (const chat of ['c1', 'c2', null]) {
      showChat(HERE, chat)
      changeDesk(HERE, { text: '', attached: [], pictures: [] })
    }
    showChat(HERE, 'c1')
  })

  it('leaves what was being written with the one that it was for', () => {
    changeDesk(HERE, { text: 'Make it', model: 'sonnet:low', also: ['/src/api'], pictures: [PICTURE], problem: 'The last one failed' })
    attachTo(HERE, [item('a')])
    showChat(HERE, 'c2')
    expect(deskAt(HERE)).toMatchObject({ chat: 'c2', text: '', attached: [], pictures: [], model: null, also: null, problem: null })
    changeDesk(HERE, { text: 'And this' })
    showChat(HERE, 'c1')
    expect(deskAt(HERE)).toMatchObject({ text: 'Make it', pictures: [PICTURE] })
    expect(ids()).toEqual(['a'])
    showChat(HERE, 'c1') // to where it is
    expect(deskAt(HERE).text).toBe('Make it')
    changeDesk(HERE, { text: '', attached: [], pictures: [] }) // it went out
    showChat(HERE, 'c2')
    expect(deskAt(HERE).text).toBe('And this')
    showChat(HERE, 'c1')
    expect(deskAt(HERE)).toMatchObject({ text: '', attached: [], pictures: [] })
  })

  it('keeps a message that does not go out for when it comes back, and not in the other one', async () => {
    let refuse = () => {}
    stubFetch({ 'POST /app/chats/c1/say': () => new Promise<Response>((done) => (refuse = () => done(new Response(JSON.stringify({ error: 'no model answers' }), { status: 503 })))) })
    changeDesk(HERE, { text: 'Look at this' })
    const sent = sendFrom(HERE, { text: 'Look at this', to: { key: 'c1', model: 'opus:high' } as never, model: 'opus:high', project: '/src/api' })
    await vi.waitFor(() => expect(deskAt(HERE).sending).toMatchObject({ to: 'c1' }))
    await Promise.resolve()
    showChat(HERE, 'c2')
    changeDesk(HERE, { text: 'Another thing' })
    await vi.waitFor(() => {
      refuse()
      return sent
    })
    expect(deskAt(HERE)).toMatchObject({ chat: 'c2', text: 'Another thing', sending: null, problem: 'The message was not sent: no model answers' })
    showChat(HERE, 'c1')
    expect(deskAt(HERE).text).toBe('Look at this')
  })
})
