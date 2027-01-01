// Start a run's planning chat: a talk with a model the user picks about what a run should do, before forge
// plans it (`forge run chat`, through GET/POST /app/chats). Each answer is one read-only model call in the
// repository, written in the background, so closing the app while the model answers loses nothing. When
// the talk is done the model drafts the run's goal from it, which plans as any goal (run.plan).
//
// An extension's chat is one of these too (lib/extension-chats.ts): its `about` says whose it is, an agent of
// the extension's answers it, with the extension's tools, and a message carries what it is about and pictures.
import { useCallback, useState } from 'react'
import { api } from './api'
import { CallFailure } from './failure'
import { repoName, TranscriptEvent } from './forge'
import { useFollow, useForgeData, useTopic } from './live'
import { usePref } from './prefs'
import { arr, bool, int, literal, nullable, num, obj, optional, str, type Infer, type Shape } from './shape'
import { useProfiles, useDraft } from './plans'

export const MAX_MESSAGE = 32000 // characters (forge_chat.MAX_TEXT)

// What a message is about, as its chip shows it.
const ChatItem = obj('chat item', { title: str, text: optional(str), icon: optional(str) })
export type ChatItem = Infer<typeof ChatItem>

// A step of the model on the way to its answer: a tool of the extension's it called, a file it read, a
// command it ran, or (say) what it wrote before it went on, all of it in text.
const ChatStep = obj('chat step', { kind: str, title: str, text: str, tool: optional(str), error: optional(bool), running: optional(bool) })
export type ChatStep = Infer<typeof ChatStep>

// Who answers in it, or gave one answer: an extension's agent, by the chat's id in its manifest. None is forge itself.
const ChatAbout = obj('chat about', { extension: optional(str), key: optional(str), chat: optional(str), title: optional(str), name: optional(str) })
export type ChatAbout = Infer<typeof ChatAbout>

const ChatRead = obj('folder that a message points into', { name: str, path: str })

export const ChatMessage = obj('chat message', {
  n: int,
  role: literal('user', 'assistant'),
  kind: literal('message', 'goal', 'error', 'stopped'),
  text: str, // of an error, why no answer came, in a sentence
  failure: optional(CallFailure), // lib/chat-failure.ts puts it in words
  wrote: optional(str), // what a stopped answer had written
  asked: optional(str), // goal: what failed or was stopped was a draft of the goal
  at: num,
  model: optional(str),
  context: optional(arr(ChatItem)),
  images: optional(arr(str)), // its pictures, by their names in the chat's folder (pictureUrl)
  reads: optional(arr(ChatRead)), // outside of the chat's repositories
  steps: optional(arr(ChatStep)),
  seconds: optional(num), // how long the answer took
  by: optional(ChatAbout), // who gave the answer; none: forge itself
})
export type ChatMessage = Infer<typeof ChatMessage>

const STATES = ['idle', 'replying', 'drafting'] as const
export type ChatState = (typeof STATES)[number]

// The repositories of a talk about a run in several, the first of which is repo; none in any other.
const ChatRepos = arr(obj('repository of a chat', { name: str, path: str }))

export const Chat = obj('chat', {
  key: str,
  chat_dir: str,
  id: str,
  repo: nullable(str),
  repos: optional(ChatRepos),
  model: nullable(str),
  title: nullable(str),
  made: nullable(num),
  updated: nullable(num),
  state: literal(...STATES),
  about: optional(nullable(ChatAbout)),
  began: optional(nullable(ChatAbout)), // who answered first
  hands: optional(int), // how often it was handed on
  messages: arr(ChatMessage),
  turn: nullable(
    obj('turn', {
      n: int,
      kind: literal('reply', 'goal'),
      model: nullable(str),
      started: nullable(num),
      events: arr(TranscriptEvent),
      steps: optional(arr(ChatStep)),
      text: optional(str), // what the model is writing now, '' while it does something else (forge run chat show)
    }),
  ),
})
export type Chat = Infer<typeof Chat>

export const ChatSummary = obj('chat summary', {
  key: str,
  chat_dir: str,
  repo: nullable(str),
  repos: optional(ChatRepos),
  model: nullable(str),
  title: nullable(str),
  made: nullable(num),
  updated: nullable(num),
  state: literal(...STATES),
  about: optional(nullable(ChatAbout)),
  began: optional(nullable(ChatAbout)),
  count: int,
})
export type ChatSummary = Infer<typeof ChatSummary>

const ChatList = obj('chat list', { chats: arr(ChatSummary) })

// EVENTS: how much of the model's work on an answer the chat shows while it works.
export const EVENTS = 40

// useChats is every chat forge keeps, newest first, whoever answers in it: read again when the app changes one, every
// few seconds while one of them is answered, and when again is called.
export function useChats() {
  const data = useForgeData()
  const changed = useTopic<{ at?: number }>('chats')
  const [every, setEvery] = useState<number | null>(null)
  const live = useFollow('/app/chats', ChatList, every, changed?.at ?? 0)
  const want = live.value?.chats.some((c) => c.state !== 'idle') ? 3000 : null
  if (want !== every) setEvery(want)
  const again = useCallback(() => void data.read('/app/chats', ChatList as Shape<unknown>, {}), [data])
  return { value: live.value?.chats, error: live.error, loading: live.loading, again }
}

// useChat is one chat, followed: every second while the model answers (what it reads and runs, as it
// comes), slowly otherwise, and at once when the app changed it.
export function useChat(key: string | null) {
  const changed = useTopic<{ at?: number; key?: string }>('chats')
  const [every, setEvery] = useState(1000)
  const path = key ? `/app/chats/${encodeURIComponent(key)}?events=${EVENTS}` : null
  const live = useFollow(path, Chat, every, changed?.key === key ? changed?.at : undefined)
  const want = !live.value || live.value.state !== 'idle' ? 1000 : 15000
  if (want !== every) setEvery(want)
  return live
}

// alsoIn are the further repositories of a talk, beside its first.
export const alsoIn = ({ repos }: Pick<Chat, 'repos'>): string[] => repos?.slice(1).map(({ path }) => path) ?? []

// others is what a message says of the repositories of a talk beside its first, where the user picked others than it has:
// undefined where they are the same.
export function others(chat: Pick<Chat, 'repos'>, picked: readonly string[] | null): readonly string[] | undefined {
  const has = alsoIn(chat)
  return picked && (picked.length !== has.length || picked.some((path, n) => path !== has[n])) ? picked : undefined
}

// chatRepos names the repositories of a talk, as a list of runs does those of a run.
export const chatRepos = ({ repo, repos }: Pick<Chat, 'repo' | 'repos'>): string => (repos?.length ? repos.map(({ name }) => name).join(' + ') : repo ? repoName(repo) : '')

// ChatMore is what a message carries beside its words: what it is about, pictures in base64, in an extension's chat whose
// agent answers, and in a talk about several repositories those beside the first (also). A message that has them, with the
// first (repo), changes those of the talk.
export interface ChatMore {
  context?: ChatItem[]
  pictures?: { data: string }[]
  extension?: { key: string; chat: string }
  also?: readonly string[]
  reads?: readonly { name: string; path: string }[] // folders outside its repositories that the words point at
  declined?: readonly string[] // the extensions that Forge is not to suggest there again
}

export const chatApi = {
  create: (repo: string, model: string, text: string, more: ChatMore = {}) => api.post<Chat>('/app/chats', { repo, model, ...(text ? { text } : {}), ...more }),
  say: (key: string, text: string, model?: string, more: ChatMore & { repo?: string } = {}) =>
    api.post<Chat>(`/app/chats/${encodeURIComponent(key)}/say`, { text, ...(model ? { model } : {}), ...more }),
  goal: (key: string, model?: string, more: Pick<ChatMore, 'also'> & { repo?: string } = {}) =>
    api.post<Chat>(`/app/chats/${encodeURIComponent(key)}/goal`, { ...(model ? { model } : {}), ...more }),
  // What failed or was stopped last, again: the user's message is not said twice.
  retry: (key: string, model?: string, more: Pick<ChatMore, 'extension' | 'also' | 'declined'> & { repo?: string } = {}) =>
    api.post<Chat>(`/app/chats/${encodeURIComponent(key)}/retry`, { ...(model ? { model } : {}), ...more }),
  // Who answers from now on, forge itself where extension is left out. Nothing is sent.
  hand: (key: string, repo: string, extension?: { key: string; chat: string } | null) => api.post<Chat>(`/app/chats/${encodeURIComponent(key)}/hand`, { repo, ...(extension ? { extension } : {}) }),
  stop: (key: string) => api.post<Chat>(`/app/chats/${encodeURIComponent(key)}/stop`, {}),
  remove: (key: string) => api.delete<{ removed: boolean }>(`/app/chats/${encodeURIComponent(key)}`),
}

// Sending is a message on its way to forge: shown at once, before the chat has it.
export interface Sending {
  text: string
  context: ChatItem[]
  pictures: string[] // addresses
  reads?: readonly { name: string; path: string }[]
  to: string | null // the chat it goes to, null for a new one
}

// pictureUrl is where a picture of one of a chat's messages is.
export function pictureUrl(key: string, name: string): string {
  return `/app/chats/${encodeURIComponent(key)}/picture?name=${encodeURIComponent(name)}`
}

// ---- the model to talk with

const SPEC = /^[A-Za-z0-9][A-Za-z0-9._@/+:-]{0,199}$/

export function validSpec(spec: string): boolean {
  return SPEC.test(spec.trim())
}

// specWithEffort is what forge talks with: a spec with no effort gets medium (forge_chat.spec_of).
export function specWithEffort(spec: string): string {
  const parts = spec.trim().split(':')
  if (parts.length === 1) parts.push('medium')
  else if (parts[1] === '') parts[1] = 'medium'
  return parts.join(':')
}

const isString = (value: unknown): value is string => typeof value === 'string'

// useChatModels are the models to offer, from forge's profiles: the planners first (a plan is what the
// talk is for), then each dwarf and reviewer, each once. The chosen one is kept (pref chat.model, or for
// an extension's chats one of its own, until then the same); with none chosen, the plan's planner, or the profile's.
export function useChatModels(extension?: string): { models: string[]; model: string; reading: boolean; choose: (spec: string) => void } {
  const profiles = useProfiles()
  const [draft] = useDraft()
  const [picked] = usePref<string>('chat.model', '', isString)
  const [own, choose] = usePref<string>(extension ? `chat.model.${extension}` : 'chat.model', '', isString)
  const chosen = own || picked
  const seen = new Set<string>()
  const add = (spec: string | undefined) => {
    for (const one of (spec ?? '').split(',')) {
      const s = one.trim()
      if (s && validSpec(s)) seen.add(s)
    }
  }
  add(draft.planner)
  const list = profiles.value ?? []
  const ordered = [...list.filter((p) => p.default), ...list.filter((p) => !p.default)]
  for (const p of ordered) add(p.routing?.planner)
  for (const p of ordered) {
    for (const tier of Object.values(p.routing?.dwarf ?? {})) tier.forEach(add)
    for (const tier of Object.values(p.routing?.qa ?? {})) tier.forEach(add)
  }
  const models = [...seen]
  const model = chosen && validSpec(chosen) ? chosen : (models[0] ?? '')
  return { models, model, reading: !profiles.value && !profiles.error, choose }
}

// ---- reading a chat

const ended = (message: ChatMessage) => message.kind === 'error' || message.kind === 'stopped'

// Part is a piece of what a model did on the way to an answer: something it said, or all that it did until it said
// something again. from is the place of its first step among them all.
export type Part = { from: number } & ({ said: string; did?: undefined } | { said?: undefined; did: ChatStep[] })

// partsOf are the steps of an answer in parts, in their order. More come at the end alone, so a part is known by its place.
export function partsOf(steps: readonly ChatStep[] = []): Part[] {
  const parts: Part[] = []
  steps.forEach((step, from) => {
    const did = parts.at(-1)?.did
    if (step.kind === 'say') parts.push({ from, said: step.text })
    else if (did) did.push(step)
    else parts.push({ from, did: [step] })
  })
  return parts
}

// saidIn is the talk without the answers at its end that failed or were stopped: what a try again answers.
export function saidIn(messages: ChatMessage[]): ChatMessage[] {
  let end = messages.length
  while (end > 0 && ended(messages[end - 1])) end--
  return messages.slice(0, end)
}

// isNewer says whether a chat, as something done with it answered, is ahead of the chat as it was read. Another try
// starts with a message less than it: the answer that failed is gone.
export function isNewer(answered: Chat, read: Chat | undefined): boolean {
  if (!read || answered.messages.length > read.messages.length) return true
  if ((answered.hands ?? 0) !== (read.hands ?? 0)) return (answered.hands ?? 0) > (read.hands ?? 0) // who answers is no message
  if (!answered.turn || read.turn) return false
  const last = read.messages[read.messages.length - 1]
  return !!last && last.at < (answered.turn.started ?? 0)
}

// lastGoal is the newest goal the model drafted, if the talk went on no further than it.
export function lastGoal(chat: Pick<Chat, 'messages'>): ChatMessage | null {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i]
    if (m.kind === 'goal') return m
    if (m.role === 'user') return null
  }
  return null
}

// modelBefore is the model of the answer before message i: an answer names its model only when it changed.
export function modelBefore(messages: readonly Pick<ChatMessage, 'role' | 'model'>[], i: number): string | undefined {
  for (let j = i - 1; j >= 0; j--) if (messages[j].role === 'assistant' && messages[j].model) return messages[j].model
  return undefined
}

export function chatTitle(chat: Pick<ChatSummary, 'title'>): string {
  return chat.title?.trim() || 'A new chat'
}
