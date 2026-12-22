// The chats of extensions (Contract 8): a panel the app draws beside an extension's page, where an agent of
// the extension's own answers, with the extension's tools. Each has a desk (lib/chat-desk.ts), which the
// extension's frames reach over the bridge (chat.open, chat.send). Here is what its page says the chat is
// about now (chat.context), which chats there are, and the agents at work.
import { useMemo, useSyncExternalStore } from 'react'
import type { ContextItem } from './chat-desk'
import { useAllChats, type ChatSummary } from './chats'

// chatPlace names a chat panel's desk in a project: what is written there stays there.
export function chatPlace(extension: string, chat: string, project: string): string {
  return `${extension}\n${chat}\n${project}`
}

// About is what the extension's page says a chat is about, and what of it the user took off: off stays off
// while the page still says it.
export interface About {
  items: readonly ContextItem[]
  off: readonly string[]
}

const NOTHING: About = { items: [], off: [] }

const abouts = new Map<string, About>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const aboutKey = (extension: string, chat: string) => `${extension}\n${chat}`

function change(extension: string, chat: string, about: About) {
  abouts.set(aboutKey(extension, chat), about)
  for (const listener of [...listeners]) listener()
}

// setAbout is the extension's page saying what a chat is about now, in place of what it said before.
export function setAbout(extension: string, chat: string, items: readonly ContextItem[]) {
  change(extension, chat, { items, off: aboutAt(extension, chat).off.filter((id) => items.some((i) => i.id === id)) })
}

export function takeOff(extension: string, chat: string, id: string) {
  const now = aboutAt(extension, chat)
  change(extension, chat, { ...now, off: [...now.off, id] })
}

export function aboutAt(extension: string, chat: string): About {
  return abouts.get(aboutKey(extension, chat)) ?? NOTHING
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
    () => all.value?.filter((c) => c.about?.extension === extension && c.about.chat === chat && c.repo === project),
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
  return answering.some((a) => a.extension === extension && a.chat === chat && a.project === project)
}
