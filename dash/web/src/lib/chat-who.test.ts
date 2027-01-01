// Who can answer in a chat, who has it, and where in a talk somebody else went on.
import { describe, expect, it } from 'vitest'
import { AGENTS, CI, DESIGN, OFF } from '@/test/agents'
import { agentOf, answererOf, answerers, FORGE_ANSWERS, handedIn, notOn, whoIn } from './chat-who'
import type { Chat, ChatMessage } from './chats'

const by = (extension: string, chat: string) => ({ extension, key: `built-in:${extension}`, chat, title: `${extension} with AI`, name: 'As it was called then' })
const said = (...who: (object | null | 'user')[]): ChatMessage[] => who.map((one, i) => ({ n: i + 1, kind: 'message', text: 'x', at: 1, ...(one === 'user' ? { role: 'user' } : { role: 'assistant', by: one }) }) as ChatMessage)
const talk = (messages: ChatMessage[], about: object | null = null) => ({ messages, about }) as Pick<Chat, 'messages' | 'about'>
const places = (chat: ReturnType<typeof talk>) => handedIn(chat, AGENTS).map(({ before, who }) => [before, who.name])

describe('who can answer', () => {
  it('is Forge, then what a piece of work begins with most often, then the others by their names', () => {
    expect(answerers(AGENTS).map((one) => one.name)).toEqual(['Forge', 'Design', 'CI', 'Atlas', 'Zoo'])
    expect(answerers(undefined)).toEqual([FORGE_ANSWERS])
  })

  it('says what one would pick it for, and by its chat’s name where its extension says nothing of that', () => {
    const [, design, , atlas] = answerers(AGENTS)
    expect(design).toMatchObject({ agent: 'Designer', at: { key: 'built-in:design', chat: 'designer' }, does: 'Draws the screens', start: 'Draw a screen', hint: 'Say what to draw' })
    expect(atlas).toMatchObject({ start: 'Ask the map', hint: 'Say what Cartographer should do' })
  })

  it('leaves those out that are not on, which can be turned on; one without an agent or that is broken is neither', () => {
    expect(notOn(AGENTS).map((e) => e.name)).toEqual(['Speak'])
    expect(notOn([{ ...OFF, state: 'consent' }, { ...CI, state: 'changed' }]).map((e) => e.name)).toEqual(['CI', 'Speak'])
  })

  it('is Forge in a chat whose extension is not on', () => {
    const about = by('speak', 'speaker')
    expect(answererOf(agentOf(about), answerers(AGENTS))).toBe(FORGE_ANSWERS)
    expect(whoIn({ about }, AGENTS).name).toBe('Speak')
    expect(whoIn({ about: by('gone', 'x') }, AGENTS).name).toBe('As it was called then')
    expect(agentOf(null)).toBe(null)
  })
})

describe('the places where somebody else answers', () => {
  it('stand before what was said to them, and there is none for who began', () => {
    expect(places(talk(said('user', null, 'user', null)))).toEqual([])
    expect(places(talk(said('user', by('design', 'designer')), by('design', 'designer')))).toEqual([])
    expect(places(talk(said('user', null, 'user', by('design', 'designer'), 'user', by('design', 'designer'), 'user', null)))).toEqual([
      [3, 'Design'],
      [7, 'Forge'],
    ])
  })

  it('are at the end where nobody has said anything to them yet', () => {
    expect(places(talk(said('user', null), by('design', 'designer')))).toEqual([[null, 'Design']])
    expect(places(talk(said('user', null, 'user'), by('ci', 'mechanic')))).toEqual([[3, 'CI']])
    expect(places(talk(said('user', by('design', 'designer')), null))).toEqual([[null, 'Forge']])
  })

  it('has a goal that was drafted with who drafted it', () => {
    expect(places(talk(said('user', by('design', 'designer'), null), null))).toEqual([[3, 'Forge']])
  })
})

it('calls an extension by the name of its app', () => {
  const named = { ...DESIGN, manifest: { ...DESIGN.manifest!, app: { title: 'Design Studio', icon: 'palette', open: 'canvas' } } }
  expect(answerers([named])[1].name).toBe('Design Studio')
})
