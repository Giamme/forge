// The chat that started a run (ui/docs/api.md RunChat). A planning chat is the app's own, which reads it by its key
// (lib/chats.ts). The session of an agent in a terminal is read by forge where its harness keeps it, up to PAGE messages at
// once: first from a little before the run on, then what is before and after that as one asks for it. The end of it is
// followed while one looks: the agent goes on with its talk after the run began.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChatMessage } from './chats'
import type { RunOrigin } from './forge'
import { useLookAgain } from './fresh'
import { useKept } from './kept'
import { useFollow, useForgeData, useRead, useReads } from './live'
import { arr, bool, int, literal, nullable, num, obj, oneOf, optional, str, union, type Infer } from './shape'
import { HARNESSES } from './stops'
import type { TerminalInfo, TerminalList } from './terminals'

const PAGE = 300 // messages of one answer (ui/forge_ui/origins.py)
const FEW = 20 // that are left after those shown: they come by themselves
const AT_WORK = 2000 // ms from one answer to the next while the agent is at work, and else
const STILL = 10_000

const found = optional(literal('noted', 'looked')) // looked: found by what the chats say, for a run that does not name one
const at = optional(num)

const RunSession = obj('the session of a run', {
  kind: literal('session'),
  found,
  at,
  harness: str,
  session: optional(str),
  terminal: optional(str), // of the app, that it was in
  home: optional(str), // the harness's own folder, when it was not the usual one
  dir: optional(nullable(str)), // where the harness goes on with it, and whether that is there
  there: optional(bool),
  state: literal('read', 'unread', 'unnamed', 'gone'),
  title: nullable(str),
  open: nullable(union(bool, str)), // in some terminal: 'idle', 'busy'...; false: in none; null: nobody can tell
  busy: optional(bool),
  cut: optional(bool), // only the end of a very long one was read
  messages: arr(obj('a message of a session', { ...ChatMessage.fields, since: num })), // since: when it began
  before: int,
  after: int,
  starts: arr(obj('where a run started', { run: str, message: int })), // the run asked for first
})
export type RunSession = Infer<typeof RunSession>

export const RunChat = oneOf('kind', {
  chat: obj('the planning chat of a run', { kind: literal('chat'), found, at, key: str, title: optional(nullable(str)), message: optional(int), there: bool }),
  session: RunSession,
  hand: obj('no chat: by hand', { kind: literal('hand'), found, at, terminal: optional(str) }),
  unknown: obj('no chat found', { kind: literal('unknown') }),
})
export type RunChat = Infer<typeof RunChat>

const talkIn = (chat: RunChat | undefined): RunSession | undefined => (chat?.kind === 'session' && chat.state === 'read' ? chat : undefined)

const FIRST: readonly number[] = []

// More is what there is of a session before or after what is shown of it.
export interface More {
  count: number
  read(): void
  reading: boolean
}

export interface RunChatLive {
  chat?: RunChat // of a session, all the messages that were read
  error?: string // none came, or, with a chat, it could not be read again
  before?: More
  after?: More
}

// useRunChat is the chat that started a run. seen: it is on screen, so it is worth to follow it.
export function useRunChat(run: string, seen: boolean): RunChatLive {
  const data = useForgeData()
  const base = `/api/runs/${encodeURIComponent(run)}/chat`
  const [opening, again] = useRead(base, RunChat)
  const opened = talkIn(opening.value)
  // Each page is asked for by the number of its first message, the one that the run is in too: what is shown stays the
  // same while the talk grows.
  const [asked, ask] = useKept(`run-chat:${run}`, FIRST)
  const first = opened?.messages[0]?.n
  const pages = useMemo(() => (first === undefined ? FIRST : [...new Set([...asked, first])].sort((a, b) => a - b)), [asked, first])
  const last = pages.at(-1)
  const at = useCallback((page: number | undefined) => (page === undefined ? base : `${base}/${page}`), [base])
  const [every, setEvery] = useState(STILL)
  const live = useFollow(opened ? at(last) : null, RunChat, seen ? every : null)
  const newest = talkIn(live.value)
  const want = newest?.busy ? AT_WORK : STILL
  if (want !== every) setEvery(want)
  const above = useReads(useMemo(() => pages.slice(0, -1).map((page) => ({ path: at(page) })), [pages, at]), RunChat)
  // The pages that one had asked for before are there when the talk is: it comes back at the place where it was left.
  const [whole, setWhole] = useState(false)
  if (!whole && opened && above.every((one) => !one.loading)) setWhole(true)

  const talks = useMemo(
    () => [...above.map((one) => talkIn(one.value)), newest ?? (last === first ? opened : undefined)].filter((talk) => talk !== undefined),
    [above, newest, last, first, opened],
  )
  const messages = useMemo(() => [...new Map(talks.flatMap((talk) => talk.messages).map((message) => [message.n, message])).values()], [talks])

  useEffect(() => {
    if (!newest || last === undefined) return
    if (newest.after > 0 && newest.after < FEW) ask((pages) => [...pages, last + PAGE])
    // What the person took back is no part of the talk any more: with it can go the page that was followed.
    else if (last > 1 && !newest.messages.length) {
      ask(FIRST)
      void again()
    }
  }, [newest, last, ask, again])
  // A chat that was not found, or cannot be read, may be there once one comes back.
  useLookAgain((since) => {
    if (!opened) data.refresh(base, since)
  }, base)

  if (!opened) return { chat: opening.value, error: opening.error }
  if (!whole) return {}
  const [top, end] = [talks[0] ?? opened, talks.at(-1) ?? opened]
  const more = (count: number, page: number, one: { loading: boolean } | undefined): More | undefined =>
    count > 0 ? { count, read: () => ask((pages) => [...pages, page]), reading: !!one?.loading } : undefined
  return {
    chat: { ...end, messages },
    error: live.error ?? above.find((one) => one.error)?.error,
    before: more(top.before, Math.max(1, (pages[0] ?? 1) - PAGE), above[0]),
    after: more(end.after, (last ?? 1) + PAGE, live),
  }
}

// startsIn is where each run began in a session: which runs, by the number of the message that began them.
export function startsIn(chat: Pick<RunSession, 'starts'>): ReadonlyMap<number, readonly string[]> {
  const starts = new Map<number, string[]>()
  for (const { run, message } of chat.starts) starts.set(message, [...(starts.get(message) ?? []), run])
  return starts
}

// harnessName is what the app calls a harness in a sentence.
export const harnessName = (harness: string): string => HARNESSES[harness] ?? harness

// chatOf is what a run's chat is called inside a sentence where the run is told of: by the title of a planning chat, which is
// named so, else by who it was with. Null for a run that no chat started, or that does not say.
export function chatOf(origin: RunOrigin | undefined): { title: string; named: boolean; about: string } | null {
  if (origin?.kind === 'chat') {
    const title = origin.title?.trim()
    return { title: title || 'a planning chat', named: !!title, about: 'The planning chat that this run comes from' }
  }
  if (origin?.kind !== 'session') return null
  const who = harnessName(origin.harness)
  return { title: `a chat with ${who}`, named: false, about: `The chat with ${who} that started this run` }
}

// terminalOf is the terminal of the app in which the chat is open now, if there is one: the one it was in when it started
// the run, or one in which the app went on with it. A run started by hand has the terminal it was started in.
export function terminalOf(chat: RunChat, list: TerminalList | undefined): TerminalInfo | undefined {
  if (chat.kind !== 'session' && chat.kind !== 'hand') return undefined
  return list?.sessions.find((one) => {
    if (!one.running) return false
    if (chat.kind === 'hand') return one.id === chat.terminal
    if (chat.session && one.command.includes(chat.session)) return true
    return one.id === chat.terminal && one.harness === chat.harness && chat.open !== false
  })
}
