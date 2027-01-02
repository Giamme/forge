// What Forge suggests at the end of an answer: an extension that could take the chat over now, as a card with one key. The
// model writes it as a block that the app told it of (ChatKnows in internal/extensions/planning.go), so it works with every
// agent program. The block never shows as such: while it is being written it is left out, and then the card has it. "Not now"
// leaves that extension alone for the rest of the chat, and Forge is told so with each message.
import { useCallback, useMemo } from 'react'
import type { Who } from './chat-who'
import { partsOf, type Chat, type ChatMessage } from './chats'
import { usePref } from './prefs'

export interface Suggestion {
  extension: string // its id
  title: string
  text: string
  key: string // what the key says, '' where the model left that out
  ask: string // what the extension is asked once it has the chat
}

const FENCE = '```forge-suggest'
const BLOCK = /(?:^|\n)[ \t]*`{3,}[ \t]*forge-suggest[^\n]*(?:\n([\s\S]*?))?(?:\n?[ \t]*`{3,}[ \t]*(?=\n|$)|$)/
const LINE = /^\s*(?:[-*]\s+)?(extension|title|text|key|ask)\s*:\s*(.*)$/i
const LONGEST = { title: 90, text: 300, key: 40, ask: 4000 }

// bare is a value without what some models put around it.
const bare = (value: string) => value.trim().replace(/^(["'`])(.*)\1$/s, '$2').trim()

function read(block: string): Suggestion | null {
  const said: Record<string, string> = {}
  let last = ''
  for (const line of block.split('\n')) {
    const [, name, value] = LINE.exec(line) ?? []
    if (name) said[(last = name.toLowerCase())] = value
    else if (last && line.trim()) said[last] += `\n${line.trim()}` // a value that goes on
  }
  const of = (name: keyof typeof LONGEST) => {
    const value = bare(said[name] ?? '')
    return value.length > LONGEST[name] ? `${value.slice(0, LONGEST[name] - 1).trimEnd()}…` : value
  }
  const extension = bare(said.extension ?? '')
  const ask = bare(said.ask ?? '')
  if (!extension || !of('title') || !ask || ask.length > LONGEST.ask) return null
  return { extension, title: of('title'), text: of('text'), key: of('key'), ask }
}

// apart is an answer without the suggestion in it, and that suggestion. One that cannot be read stays among the words.
export function apart(text: string): { text: string; suggestion: Suggestion | null } {
  const block = text.includes('forge-suggest') ? BLOCK.exec(text) : null
  const suggestion = block && read(block[1] ?? '')
  if (!block || !suggestion) return { text, suggestion: null }
  const words = [text.slice(0, block.index).trim(), text.slice(block.index + block[0].length).trim()]
  return { text: words.filter(Boolean).join('\n\n'), suggestion }
}

// written is an answer on its way, as far as it is to be seen: without the block that has begun in it, or that may have.
export function written(text: string): string {
  const at = text.indexOf(FENCE)
  if (at >= 0) return text.slice(0, at).trimEnd()
  const last = text.lastIndexOf('\n') + 1
  const line = text.slice(last).trim()
  return line && FENCE.startsWith(line) ? text.slice(0, last).trimEnd() : text
}

// suggestionOf is what Forge suggests with a message: in the answer, or in what it said last on the way to it.
export function suggestionOf(message: ChatMessage): Suggestion | null {
  if (message.role !== 'assistant' || message.kind !== 'message' || message.by) return null
  const own = apart(message.text).suggestion
  if (own) return own
  for (const { said } of partsOf(message.steps).reverse()) {
    const found = said === undefined ? null : apart(said).suggestion
    if (found) return found
  }
  return null
}

// How a suggestion stands: to be answered; taken, when that extension has had the chat since; or left, when the person said
// not now or went on without it.
export type Stands = 'open' | 'taken' | 'left'

export interface Suggested {
  after: number // the message's number
  suggestion: Suggestion
  stands: Stands
}

// suggestedIn are the suggestions of a chat. Each extension is suggested once: what comes again after a "Not now" is not shown.
export function suggestedIn({ messages, about }: Pick<Chat, 'messages' | 'about'>, declined: readonly string[]): Suggested[] {
  const all: Suggested[] = []
  messages.forEach((message, i) => {
    const suggestion = suggestionOf(message)
    if (!suggestion) return
    const { extension } = suggestion
    const before = all.find((one) => one.suggestion.extension === extension)
    if (before?.stands === 'left' && declined.includes(extension)) return
    const taken = about?.extension === extension || messages.slice(i + 1).some((later) => later.by?.extension === extension)
    const left = declined.includes(extension) || i < messages.length - 1 || !!about
    all.push({ after: message.n, suggestion, stands: taken ? 'taken' : left ? 'left' : 'open' })
  })
  return all
}

// ---- "Not now"

type Declined = Record<string, string[]> // by the chat

const isDeclined = (value: unknown): value is Declined =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every((ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string'))

const NONE: string[] = []
const NO_CHATS: Declined = {}
const KEPT = 60 // chats

// useDeclined are the extensions that the person does not want in a chat, and how one comes to them and goes again.
export function useDeclined(chat: string): { declined: string[]; decline: (extension: string) => void; allow: (extension: string) => void } {
  const [all, setAll] = usePref<Declined>('chat.declined', NO_CHATS, isDeclined)
  const declined = all[chat] ?? NONE
  const set = useCallback(
    (ids: string[]) => {
      const others = Object.entries(all).filter(([key]) => key !== chat)
      setAll(Object.fromEntries([...others.slice(-KEPT + 1), ...(ids.length ? [[chat, ids] as const] : [])]))
    },
    [all, chat, setAll],
  )
  return useMemo(
    () => ({
      declined,
      decline: (extension: string) => set([...declined.filter((id) => id !== extension), extension]),
      allow: (extension: string) => declined.includes(extension) && set(declined.filter((id) => id !== extension)),
    }),
    [declined, set],
  )
}

// keyOf is what the card's key says.
export const keyOf = ({ key }: Suggestion, who: Who) => key || `Go on in ${who.name}`
