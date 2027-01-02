// The chats of extensions (Contract 8): a panel the app draws beside an extension's page, where an agent of
// the extension's own answers, with the extension's tools. Each has a desk (lib/chat-desk.ts), which the
// extension's frames reach over the bridge (chat.open, chat.send). Here is what its page says the chat is
// about now and what its agent asks (chat.context), which chats there are, and the agents at work.
import { useMemo, useSyncExternalStore } from 'react'
import { toast } from '@/components/ui/toast'
import { changeDesk, deskAt, showChat, type ContextItem } from './chat-desk'
import { useChats, type ChatAbout, type ChatSummary } from './chats'
import { sameFolder } from './projects'

// chatPlace names a chat panel's desk in a project: what is written there stays there.
export function chatPlace(extension: string, chat: string, project: string): string {
  return `${extension}\n${chat}\n${project}`
}

// What writeFor wrote last at each place.
const written = new Map<string, string>()

// writeFor writes words in a chat's composer for the person, who sends them, and gives it the keys. What they were
// writing there comes back with Undo; other words that stand there as they were written for them are no loss.
export function writeFor(place: string, words: string) {
  const { text } = deskAt(place)
  const write = (next: string) => changeDesk(place, { text: next, focus: deskAt(place).focus + 1 })
  const theirs = text !== written.get(place)
  write(words)
  written.set(place, words)
  if (!theirs || !text.trim() || text.trim() === words.trim()) return
  toast.add({ title: 'These words took the place of what you were writing', actionProps: { children: 'Undo', onClick: () => write(text) } })
}

// Question is what the agent of a chat asks, with answers to press. It stands at the end of the talk it was asked in until
// somebody says something there.
export interface Question {
  talk: string // that chat's key
  title: string
  text?: string
  options: readonly { title: string; text?: string }[]
}

// Talk is what an extension's page says of its chat besides what it is about: what its agent asks, and which of the chats
// belongs to what the page shows (null for a new one, undefined where the page leaves that to the person), at which desk.
export interface Talk {
  asks?: readonly Question[]
  talk?: string | null
  place?: string
}

// About is what the extension's page says a chat is about, and what of it the user took off: off stays off
// while the page still says it.
export interface About extends Talk {
  items: readonly ContextItem[]
  off: readonly string[]
}

const NOTHING: About = { items: [], off: [] }

// Each page of an extension says it for itself, and several may be open: a chat is about the one that was in use last.
const abouts = new Map<string, Map<string, About>>()
let used: readonly string[] = [] // the pages by their panels, the one in use last at the end
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const aboutKey = (extension: string, chat: string) => `${extension}\n${chat}`

function tell() {
  for (const listener of [...listeners]) listener()
}

// pageOf is the page that a chat is about: of those that said something of it, the one that was in use last.
function pageOf(extension: string, chat: string): string | undefined {
  const said = abouts.get(aboutKey(extension, chat))
  return said && (used.findLast((page) => said.has(page)) ?? [...said.keys()].at(-1))
}

function change(extension: string, chat: string, page: string, about: About) {
  const key = aboutKey(extension, chat)
  abouts.set(key, new Map(abouts.get(key)).set(page, about))
  tell()
}

// PRESSED stands for no page: what somebody pressed in one of the app's own panels to ask about it. It is what the chat is
// about until a page of the extension says something.
const PRESSED = ''

// setAbout is a page of the extension saying what a chat is about now, in place of what it said before. The panel turns to
// the talk that it names when that is another than before: one that the person opened there since stays until then.
export function setAbout(extension: string, chat: string, items: readonly ContextItem[], page = PRESSED, more: Talk = {}) {
  const said = abouts.get(aboutKey(extension, chat))
  const { off, talk } = said?.get(page) ?? NOTHING
  if (page === PRESSED) pageUsed(page)
  else said?.delete(PRESSED)
  change(extension, chat, page, { ...more, items, off: off.filter((id) => items.some((i) => i.id === id)) })
  if (more.talk !== talk && pageOf(extension, chat) === page) turnTo(more, page)
}

// kept are the chats that somebody brought to a place themselves, each with the talk that every page named for it by then. It
// stays there until a page names another than that: what a page says as it opens is not what they came for.
const kept = new Map<string, { named: Map<string, string | null> }>()
const brought = new Map<string, string>()

function turnTo({ talk, place }: Talk, page: string) {
  if (talk === undefined || !place) return
  const named = kept.get(place)?.named
  if (named && (!named.has(page) || named.get(page) === talk)) return void named.set(page, talk)
  kept.delete(place)
  showChat(place, talk)
}

// bring has the chats of an extension at a place show this one of them, which somebody opened elsewhere or gave to it.
export function bring(extension: string, chat: string, place: string, key: string) {
  const named = new Map<string, string | null>()
  for (const [page, { talk, place: at }] of abouts.get(aboutKey(extension, chat)) ?? []) if (talk !== undefined && at === place) named.set(page, talk)
  kept.set(place, { named })
  brought.set(place, key)
  showChat(place, key)
}

// broughtTo is the chat that was brought to a place last.
export const broughtTo = (place: string): string | undefined => brought.get(place)

export function takeOff(extension: string, chat: string, id: string) {
  const page = pageOf(extension, chat)
  const now = aboutAt(extension, chat)
  if (page !== undefined) change(extension, chat, page, { ...now, off: [...now.off, id] })
}

export function aboutAt(extension: string, chat: string): About {
  const page = pageOf(extension, chat)
  return page === undefined ? NOTHING : abouts.get(aboutKey(extension, chat))!.get(page)!
}

// pageUsed says that a page of an extension is in use now, by its panel. Each chat turns to the talk of what it shows.
export function pageUsed(page: string) {
  if (used.at(-1) === page) return
  used = [...used.filter((one) => one !== page), page]
  for (const said of abouts.values()) turnTo(said.get(page) ?? NOTHING, page)
  tell()
}

// pageClosed forgets a page, with what it said.
export function pageClosed(page: string) {
  used = used.filter((one) => one !== page)
  for (const [key, said] of abouts) {
    if (!said.has(page)) continue
    const left = new Map(said)
    left.delete(page)
    if (left.size) abouts.set(key, left)
    else abouts.delete(key)
  }
  tell()
}

export function useAbout(extension: string, chat: string): About {
  return useSyncExternalStore(subscribe, () => aboutAt(extension, chat))
}

// carried are the items that go with the next message.
export function carried(about: About): ContextItem[] {
  return about.items.filter((i) => !about.off.includes(i.id))
}

// Beside is a chat that came from Forge, where it stands beside a page of the extension that has it now.
export interface Beside {
  key: string
  repo: string
  about: ChatAbout
  place: string
}

const besides = new Map<string, Beside>()

// talksBeside notes it for the panel it is in, for as long as it is there.
export function talksBeside(panel: string, chat: Beside): () => void {
  besides.set(panel, chat)
  return () => {
    if (besides.get(panel) === chat) besides.delete(panel)
  }
}

export const besideNow = (panel: string): Beside | undefined => besides.get(panel)

// ---- which chats there are

// useExtensionChats are the chats of one of an extension's panels in a project, newest first.
export function useExtensionChats(extension: string, chat: string, project: string) {
  const all = useChats()
  const value = useMemo(
    () => all.value?.filter((c) => c.about?.extension === extension && c.about.chat === chat && sameFolder(c.repo, project)),
    [all.value, extension, chat, project],
  )
  return { ...all, value }
}

// ---- the agents at work

export interface Answering {
  key: string // the chat
  extension: string // the extension's id
  chat: string // the chat's id in its manifest
  project: string
  at: number // when that began, in ms
  count: number // its messages by then
}

let answering: readonly Answering[] = []

// answeringOf is that of a chat, null where it is none of an extension's.
export function answeringOf({ key, about, repo, updated, count }: ChatSummary): Answering | null {
  return about?.extension && about.chat ? { key, extension: about.extension, chat: about.chat, project: repo ?? '', at: (updated ?? 0) * 1000, count } : null
}

// setAnswering says which chats of extensions are answered now, from the list of all chats (ChatsAtWork).
export function setAnswering(chats: readonly ChatSummary[] | undefined): readonly Answering[] {
  answering = (chats ?? []).flatMap((c) => (c.state === 'idle' ? [] : (answeringOf(c) ?? [])))
  return answering
}

// answeringIn are the keys of those of one of its chats in a project.
export function answeringIn(extension: string, chat: string, project: string): string[] {
  return answering.filter((a) => a.extension === extension && a.chat === chat && sameFolder(a.project, project)).map(({ key }) => key)
}
