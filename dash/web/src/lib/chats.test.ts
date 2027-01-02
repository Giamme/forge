// What the page knows of a chat beside what forge says: which answers a try again takes back, and whether what a key
// answered is ahead of the chat as it was read.
import { describe, expect, it } from 'vitest'
import { alsoIn, chatRepos, isNewer, others, partsOf, saidIn, type Chat, type ChatMessage } from './chats'

const user = (n: number, at = n): ChatMessage => ({ n, role: 'user', kind: 'message', text: 'hi', at })
const answer = (n: number, kind: ChatMessage['kind'] = 'message', at = n): ChatMessage => ({ n, role: 'assistant', kind, text: 'yes', at })
const turn = (n: number, started: number) => ({ n, kind: 'reply' as const, model: 'sol', started, events: [] })

function chat(messages: ChatMessage[], over: Partial<Chat> = {}): Chat {
  return { key: 'c1', chat_dir: '/c', id: 'c', repo: '/r', model: 'sol', title: 'hi', made: 1, updated: 1, state: over.turn ? 'replying' : 'idle', messages, turn: null, ...over }
}

describe('a chat', () => {
  it('is taken back to the last thing said when what failed is tried again', () => {
    expect(saidIn([user(1), answer(2), user(3), answer(4, 'stopped'), answer(5, 'error')]).map((m) => m.n)).toEqual([1, 2, 3])
    expect(saidIn([user(1), answer(2, 'error'), user(3), answer(4, 'goal')]).map((m) => m.n)).toEqual([1, 2, 3, 4])
    expect(saidIn([])).toEqual([])
  })

  it('has an answer in parts: each thing that the model said, and between them what it did', () => {
    const [look, find, run] = ['read', 'search', 'command'].map((kind) => ({ kind, title: kind, text: '' }))
    const say = (text: string) => ({ kind: 'say', title: '', text })
    expect(partsOf([look, find, say('One'), say('Two'), run])).toEqual([
      { from: 0, did: [look, find] },
      { from: 2, said: 'One' },
      { from: 3, said: 'Two' },
      { from: 4, did: [run] },
    ])
    expect(partsOf()).toEqual([])
  })

  it('about several repositories names them, and says of a message only where others were picked', () => {
    const both = chat([], { repo: '/src/web', repos: ['web', 'api'].map((name) => ({ name, path: `/src/${name}` })) })
    expect([alsoIn(both), chatRepos(both)]).toEqual([['/src/api'], 'web + api'])
    const one = chat([], { repo: '/src/web' })
    expect([alsoIn(one), chatRepos(one), chatRepos({ repo: null })]).toEqual([[], 'web', ''])
    expect([others(both, null), others(both, ['/src/api']), others(both, []), others(both, ['/src/api', '/src/docs']), others(one, ['/src/api'])]).toEqual([undefined, undefined, [], ['/src/api', '/src/docs'], ['/src/api']])
  })

  it('as a key answered it stands until it is read again', () => {
    const failed = chat([user(1), answer(2, 'error', 20)])
    // A message sent: one more than was read.
    expect(isNewer(chat([...failed.messages, user(3)], { turn: turn(2, 30) }), failed)).toBe(true)
    expect(isNewer(failed, undefined)).toBe(true)
    // Another try, and a draft of the goal, add no message: the answer that failed is older than their start.
    const again = chat([user(1)], { turn: turn(2, 30) })
    expect(isNewer(again, failed)).toBe(true)
    expect(isNewer(again, chat([user(1)], { turn: turn(2, 30) }))).toBe(false)
    expect(isNewer(again, chat([user(1), answer(2, 'message', 45)]))).toBe(false)
    // An answer stopped: a message more, and then the same once it was read.
    const stopped = chat([user(1), answer(2, 'stopped', 40)])
    const given = { ...failed, hands: 1 }
    expect(isNewer(given, failed)).toBe(true) // nothing is said as a chat changes hands
    expect(isNewer(failed, given)).toBe(false)
    expect(isNewer(stopped, again)).toBe(true)
    expect(isNewer(stopped, chat([...stopped.messages]))).toBe(false)
  })
})
