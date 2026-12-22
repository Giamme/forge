// The chats of extensions (Contract 8): a panel the app draws beside an extension's page, where an agent of
// the extension's own answers, with the extension's tools. Here is each panel's desk: which chat it shows,
// what the user is about to send (the words, what they are about, pictures) and the message on its way. It
// outlives the panel, which closes when another page shows, and the extension's frames reach it over the
// bridge (chat.open, chat.send, chat.context). The talk itself is forge's (lib/chats.ts).
import { useMemo, useSyncExternalStore } from 'react'
import { chatApi, useAllChats, type Chat, type ChatItem, type ChatSummary, type Sending } from './chats'

// The most a message carries, as the app's server has it (internal/chats/message.go).
export const MAX_CONTEXT = 8000
export const MAX_ITEMS = 8
export const MAX_PICTURES = 4
const MAX_PICTURE = 5 << 20
const LONGEST = 2048 // px of a picture's longer side: past it a model sees no more

// ContextItem is one thing the extension says the chat is about now: what is selected on its page.
export interface ContextItem extends ChatItem {
  id: string
  image?: Blob // how it looks, sent with the message
}

// Picture is one the user attached, ready to be sent and shown.
export interface Picture {
  id: number
  name: string
  url: string // a data: address, which is what the app's page may show
}

export interface Desk {
  text: string
  pictures: readonly Picture[]
  // chat is the chat shown: undefined for the latest of this project's, null for a new one.
  chat: string | null | undefined
  model: string | null // picked for the next message, where the chat has another
  send: string | null // words the extension's page sends for the user (chat.send), for the panel to send
  focus: number // counts up when the composer is to take the keys
  sending: Sending | null // the message on its way
  answered: Chat | null // the chat as the last thing done with it answered: shown until it is read again
  problem: string | null
}

// About is what the extension's page says a chat is about, and what of it the user took off: off stays off
// while the page still says it.
export interface About {
  items: readonly ContextItem[]
  off: readonly string[]
}

const CLEAR: Desk = { text: '', pictures: [], chat: undefined, model: null, send: null, focus: 0, sending: null, answered: null, problem: null }
const NOTHING: About = { items: [], off: [] }

const desks = new Map<string, Desk>()
const abouts = new Map<string, About>()
const listeners = new Set<() => void>()

function changed() {
  for (const listener of [...listeners]) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// chatPlace names a chat panel in a project: what is written there stays there.
export function chatPlace(extension: string, chat: string, project: string): string {
  return `${extension}\n${chat}\n${project}`
}

export function deskAt(place: string): Desk {
  return desks.get(place) ?? CLEAR
}

export function changeDesk(place: string, part: Partial<Desk>) {
  desks.set(place, { ...deskAt(place), ...part })
  changed()
}

export function useDesk(place: string): Desk {
  return useSyncExternalStore(subscribe, () => deskAt(place))
}

export const wordsOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

// actIn does something with the chat a desk shows, and keeps what it answered or what went wrong with it.
export async function actIn(place: string, what: () => Promise<Chat>, failed: string): Promise<boolean> {
  changeDesk(place, { problem: null })
  try {
    const answered = await what()
    changeDesk(place, { answered, chat: answered.key, model: null })
    return true
  } catch (error) {
    changeDesk(place, { problem: `${failed}: ${wordsOf(error)}` })
    return false
  }
}

export interface Outgoing {
  text: string
  items: readonly ContextItem[]
  to: Chat | null // null starts a chat
  model: string
  project: string
  extension: { key: string; chat: string }
}

// sendFrom sends a message with the pictures on the desk; one that does not go out is back on it.
export async function sendFrom(place: string, { text, items, to, model, project, extension }: Outgoing): Promise<void> {
  const { pictures } = deskAt(place)
  const context = items.map((i) => ({ title: i.title, ...(i.text ? { text: i.text } : {}), ...(i.icon ? { icon: i.icon } : {}) }))
  changeDesk(place, { text: '', pictures: [], sending: { text, context, pictures: pictures.map((p) => p.url) } })
  const sent = await actIn(
    place,
    async () => {
      const looks = items.flatMap((i) => (i.image ? [{ image: i.image, title: i.title }] : [])).slice(0, MAX_PICTURES - pictures.length)
      const all = [...pictures, ...(await Promise.all(looks.map((l) => pictureFrom(l.image, l.title))))]
      const more = { context, pictures: all.map((p) => ({ data: bytesOf(p.url) })), extension }
      if (!to) return chatApi.create(project, model, text, more)
      return chatApi.say(to.key, text, model === to.model ? undefined : model, { ...more, repo: project })
    },
    'The message was not sent',
  )
  changeDesk(place, sent ? { sending: null } : { sending: null, text, pictures })
}

const aboutKey = (extension: string, chat: string) => `${extension}\n${chat}`

// setAbout is the extension's page saying what a chat is about now, in place of what it said before.
export function setAbout(extension: string, chat: string, items: readonly ContextItem[]) {
  const key = aboutKey(extension, chat)
  abouts.set(key, { items, off: (abouts.get(key) ?? NOTHING).off.filter((id) => items.some((i) => i.id === id)) })
  changed()
}

export function takeOff(extension: string, chat: string, id: string) {
  const key = aboutKey(extension, chat)
  const now = abouts.get(key) ?? NOTHING
  abouts.set(key, { ...now, off: [...now.off, id] })
  changed()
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

// ---- pictures

let pictures = 0

// pictureFrom reads a picture to attach, made smaller when it is larger than a model sees.
export async function pictureFrom(file: Blob, name = 'Picture'): Promise<Picture> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error(`${name} is not a PNG, JPEG, WebP or GIF`)
  let picture = file
  const image = await createImageBitmap(file).catch(() => null)
  if (!image) throw new Error(`${name} cannot be read as a picture`)
  const scale = Math.min(1, LONGEST / Math.max(image.width, image.height))
  if (scale < 1 || file.size > MAX_PICTURE) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    const made = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9))
    picture = (await made('image/png')) ?? file
    if (picture.size > MAX_PICTURE) picture = (await made('image/jpeg')) ?? picture
  }
  image.close()
  if (picture.size > MAX_PICTURE) throw new Error(`${name} is over ${MAX_PICTURE >> 20} MB`)
  return { id: ++pictures, name, url: await dataUrl(picture) }
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('the picture cannot be read'))
    reader.readAsDataURL(blob)
  })
}

// bytesOf is the base64 of a data: address.
export const bytesOf = (url: string): string => url.slice(url.indexOf(',') + 1)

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
