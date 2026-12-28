// The chats of extensions (Contract 8): a panel the app draws beside an extension's page, where an agent of
// the extension's own answers, with the extension's tools. Each has a desk (lib/chat-desk.ts), which the
// extension's frames reach over the bridge (chat.open, chat.send). Here is what its page says the chat is
// about now (chat.context), which chats there are, and the agents at work.
import { useMemo, useSyncExternalStore } from 'react'
import { toast } from '@/components/ui/toast'
import { changeDesk, deskAt, type ContextItem } from './chat-desk'
import { useAllChats, type ChatSummary } from './chats'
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

// About is what the extension's page says a chat is about, and what of it the user took off: off stays off
// while the page still says it.
export interface About {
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

// setAbout is a page of the extension saying what a chat is about now, in place of what it said before.
export function setAbout(extension: string, chat: string, items: readonly ContextItem[], page = PRESSED) {
  const said = abouts.get(aboutKey(extension, chat))
  const { off } = said?.get(page) ?? NOTHING
  if (page === PRESSED) pageUsed(page)
  else said?.delete(PRESSED)
  change(extension, chat, page, { items, off: off.filter((id) => items.some((i) => i.id === id)) })
}

export function takeOff(extension: string, chat: string, id: string) {
  const page = pageOf(extension, chat)
  const now = aboutAt(extension, chat)
  if (page !== undefined) change(extension, chat, page, { ...now, off: [...now.off, id] })
}

export function aboutAt(extension: string, chat: string): About {
  const page = pageOf(extension, chat)
  return page === undefined ? NOTHING : abouts.get(aboutKey(extension, chat))!.get(page)!
}

// pageUsed says that a page of an extension is in use now, by its panel.
export function pageUsed(page: string) {
  if (used.at(-1) === page) return
  used = [...used.filter((one) => one !== page), page]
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

// ---- which chats there are

// useExtensionChats are the chats of one of an extension's panels in a project, newest first.
export function useExtensionChats(extension: string, chat: string, project: string) {
  const all = useAllChats()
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
}

let answering: readonly Answering[] = []

// setAnswering says which chats of extensions are answered now, from the list of all chats (ChatsAtWork).
export function setAnswering(chats: readonly ChatSummary[] | undefined): readonly Answering[] {
  answering = (chats ?? []).flatMap((c) =>
    c.state !== 'idle' && c.about?.extension && c.about.chat ? [{ key: c.key, extension: c.about.extension, chat: c.about.chat, project: c.repo ?? '' }] : [],
  )
  return answering
}

export function isAnswering(extension: string, chat: string, project: string): boolean {
  return answering.some((a) => a.extension === extension && a.chat === chat && sameFolder(a.project, project))
}
