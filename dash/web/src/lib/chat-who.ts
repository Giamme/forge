// Who answers in a chat: Forge, or the agent of an extension that has it now (the chat's `about`). Any of them can take a
// chat over from another (forge run chat hand), and has then read all that was said in it. Lists, the chat itself and the
// key that picks who answers show each by its icon and its name.
import type { IconName } from '@/components/icons'
import type { Chat, ChatAbout } from './chats'
import { extensionIcon, iconOf } from './extension-icons'
import type { Extension } from './extensions'

// Agent names one of an extension's chats, as the app's server takes it.
export interface Agent {
  key: string // the extension's
  chat: string // the chat's id in its manifest
}

export interface Who {
  name: string // "Design", "Forge"
  icon: IconName
  extension?: string // its id; none for Forge
  agent?: string // who it is there: "Designer"
}

// Answerer is one that a chat can be given to.
export interface Answerer extends Who {
  at: Agent | null // null for Forge
  does: string // what it is good at, in a line
  start: string // what one would pick it for on Home
  hint: string // what the empty composer asks for then
}

export const FORGE: Who = { name: 'Forge', icon: 'chat' }

export const FORGE_ANSWERS: Answerer = { ...FORGE, at: null, does: 'Plans and starts runs', start: '', hint: 'Describe a change, ask about the code, or start with a drawing' }

// BEFORE has who stands before the others, in this order: what a piece of work begins with most often.
const BEFORE = ['design', 'architecture', 'github', 'ci', 'svg']
const place = ({ id }: Extension) => (BEFORE.includes(id) ? BEFORE.indexOf(id) : BEFORE.length)

const titleOf = (e: Extension) => e.manifest?.app?.title ?? e.name

// whoIn is who answers in a chat, by the extensions there are. One that is gone keeps the name of the chat it had.
export function whoIn({ about }: Pick<Chat, 'about'>, extensions: readonly Extension[] = []): Who {
  if (!about || !(about.extension || about.name || about.title)) return FORGE
  const from = about.extension ? extensions.find((e) => (about.key ? e.key === about.key : e.id === about.extension)) : undefined
  if (!from) return { name: about.name ?? about.title ?? about.extension!, icon: 'blocks', extension: about.extension }
  const own = from.manifest?.chats?.find((c) => c.id === about.chat)
  return { name: titleOf(from), icon: extensionIcon(from) ?? iconOf(own?.icon, from.frame), extension: from.id, agent: own && from.manifest?.agents?.[own.agent]?.title }
}

const inOrder = (extensions: readonly Extension[]) => extensions.filter((e) => e.manifest?.chats?.length && e.id).sort((a, b) => place(a) - place(b) || titleOf(a).localeCompare(titleOf(b)))

// answerersOf are the agents of an extension that a chat can be given to: one for each of its chats.
export function answerersOf(e: Extension): Answerer[] {
  const chats = e.manifest?.chats ?? []
  return chats.map((chat) => {
    const agent = e.manifest?.agents?.[chat.agent]
    return {
      name: titleOf(e),
      icon: extensionIcon(e),
      extension: e.id,
      agent: agent?.title ?? chat.title,
      at: { key: e.key, chat: chat.id },
      does: agent?.about ?? chat.title,
      start: chat.start ?? chat.title,
      hint: chat.hint ?? `Say what ${agent?.title ?? chat.title} should do`,
    }
  })
}

// answerers are all that are on, Forge first.
export function answerers(extensions: readonly Extension[] = []): Answerer[] {
  return [FORGE_ANSWERS, ...inOrder(extensions.filter((e) => e.state === 'on')).flatMap(answerersOf)]
}

// notOn are the extensions that could answer too once somebody turns them on.
export function notOn(extensions: readonly Extension[] = []): Extension[] {
  return inOrder(extensions.filter((e) => e.state === 'off' || e.state === 'consent' || e.state === 'changed'))
}

export const sameAgent = (a: Agent | null | undefined, b: Agent | null | undefined) => (a?.key ?? '') === (b?.key ?? '') && (a?.chat ?? '') === (b?.chat ?? '')

// agentOf is who has a chat, as its `about` says: null for Forge.
export const agentOf = (about: ChatAbout | null | undefined): Agent | null => (about?.key && about.chat ? { key: about.key, chat: about.chat } : null)

// answererOf is the one that is on with that name, Forge where there is none.
export const answererOf = (at: Agent | null | undefined, all: readonly Answerer[]): Answerer => all.find((one) => sameAgent(one.at, at)) ?? FORGE_ANSWERS

// Handed is a place in a talk from where somebody else answers: before a message, or at the end of it.
export interface Handed {
  before: number | null // the message's number; null: the end
  who: Who
}

// handedIn are those places. What a person says is for whoever answers it, so it stands below the line that names them. What
// began with one of them needs no line.
export function handedIn(chat: Pick<Chat, 'messages' | 'about'>, extensions: readonly Extension[] = []): Handed[] {
  const places: Handed[] = []
  let last: Who | null = null
  const nameOf = (who: Who) => `${who.extension ?? ''} ${who.agent ?? who.name}`
  const give = (before: number | null, about: ChatAbout | null | undefined) => {
    const who = whoIn({ about }, extensions)
    if (last && nameOf(last) !== nameOf(who)) places.push({ before, who })
    last = who
  }
  chat.messages.forEach((message, i) => {
    if (message.role === 'assistant') {
      if (chat.messages[i - 1]?.role !== 'user') give(message.n, message.by)
      return
    }
    const answer = chat.messages[i + 1]
    if (!answer) give(message.n, chat.about)
    else if (answer.role === 'assistant') give(message.n, answer.by)
  })
  if (chat.messages.at(-1)?.role === 'assistant') give(null, chat.about)
  return places
}
