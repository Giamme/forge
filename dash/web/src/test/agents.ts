// Extensions that bring an agent, for tests of who answers in a chat.
import type { Extension } from '@/lib/extensions'

export function withAgent(id: string, name: string, chat: { id: string; title: string; agent: string; start?: string; hint?: string }, about: string, over: Partial<Extension> = {}): Extension {
  return {
    key: `built-in:${id}`,
    id,
    name,
    source: 'built-in',
    trust: 'built-in',
    state: 'on',
    hash: 'h',
    problems: [],
    frame: `/ext/${id}/k/`,
    manifest: {
      forge_dash_extension: 1,
      id,
      name,
      panels: [{ id: 'main', title: name, page: 'index.html', role: 'main' }],
      agents: { [chat.id]: { title: chat.agent, about, file: 'agents/one.md' } },
      chats: [{ ...chat, agent: chat.id }],
    },
    ...over,
  } as Extension
}

export const DESIGN = withAgent('design', 'Design', { id: 'designer', title: 'Design with AI', agent: 'Designer', start: 'Draw a screen', hint: 'Say what to draw' }, 'Draws the screens')
export const CI = withAgent('ci', 'CI', { id: 'mechanic', title: 'Mechanic', agent: 'Mechanic', start: 'Why did CI fail?', hint: 'Say which check' }, 'Finds why a check failed')
const ATLAS = withAgent('atlas', 'Atlas', { id: 'mapper', title: 'Ask the map', agent: 'Cartographer' }, 'Reads maps')
const ZOO = withAgent('zoo', 'Zoo', { id: 'keeper', title: 'The keeper', agent: 'Keeper' }, 'Feeds them')
export const OFF = withAgent('speak', 'Speak', { id: 'speaker', title: 'Speak with AI', agent: 'Speaker', start: 'Say it aloud', hint: 'Say what to read' }, 'Reads aloud', { state: 'off' })
const BROKEN = withAgent('broken', 'Broken', { id: 'b', title: 'B', agent: 'B' }, 'B', { state: 'problems' })
const PLAIN = { ...withAgent('plain', 'Plain', { id: 'p', title: 'P', agent: 'P' }, 'P'), manifest: { forge_dash_extension: 1, id: 'plain', name: 'Plain' } } as Extension

export const AGENTS: Extension[] = [ZOO, CI, OFF, ATLAS, BROKEN, PLAIN, DESIGN]
