// What the user is about to send in a chat, and what goes with it: the words, the things attached (what an
// extension's page says is selected, what was picked from an extension), pictures, and the message on its way.
// Each composer has a desk, by its place: a new run's (NEW_RUN), each planning chat's, each panel of an
// extension's chat (lib/extension-chats.ts). A desk outlives the panel that shows it. The talk itself is
// forge's (lib/chats.ts).
import { useSyncExternalStore } from 'react'
import { chatApi, isNewer, useChat, type Chat, type ChatItem, type Sending } from './chats'

// The most a message carries, as the app's server has it (internal/chats/message.go).
export const MAX_CONTEXT = 8000
export const MAX_ITEMS = 8
export const MAX_PICTURES = 4
const MAX_PICTURE = 5 << 20
const LONGEST = 2048 // px of a picture's longer side: past it a model sees no more

// NEW_RUN is the desk of the next run's goal, which Home, a new chat and Describe share.
export const NEW_RUN = 'new run'

// talkPlace is the desk of a planning chat.
export const talkPlace = (chat: string) => `talk\n${chat}`

// ContextItem is one thing a message is about.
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

// Doing is what a chat's keys ask for beside a message: another try, a draft of the goal, no answer any more, or that
// another one answers from now on.
export type Doing = 'again' | 'goal' | 'stop' | 'hand'

export interface Desk {
  text: string
  goal: boolean // the words are a goal that an extension's page wrote: what comes next is to plan it
  attached: readonly ContextItem[] // picked from extensions, for the next message
  pictures: readonly Picture[]
  // chat is the chat shown: undefined for the latest of this project's, null for a new one.
  chat: string | null | undefined
  model: string | null // picked for the next message, where the chat has another
  who: { key: string; chat: string } | null // the agent of an extension that a new chat begins with; null: forge
  also: readonly string[] | null // likewise the repositories it is about beside its first; null: those that the chat has
  send: string | null // words an extension's page sends for the user (chat.send), for the panel to send
  behind: boolean // whether the panel stays where it is for them, unless they cannot go out
  focus: number // counts up when the composer is to take the keys
  sending: Sending | null // the message on its way
  doing: Doing | null // what a key of the chat asked for, until forge has it
  answered: Chat | null // the chat as the last thing done with it answered: shown until it is read again
  problem: string | null
}

const CLEAR: Desk = { text: '', goal: false, attached: [], pictures: [], chat: undefined, model: null, who: null, also: null, send: null, behind: false, focus: 0, sending: null, doing: null, answered: null, problem: null }

const desks = new Map<string, Desk>()
// What was being written in a chat when its desk was turned to another: it is there again once the desk comes back.
type Draft = Pick<Desk, 'text' | 'attached' | 'pictures'>
const drafts = new Map<string, Draft>()
const draftKey = (place: string, chat: string | null | undefined) => `${place}\n${chat ?? ''}`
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

export function deskAt(place: string): Desk {
  return desks.get(place) ?? CLEAR
}

export function changeDesk(place: string, part: Partial<Desk>) {
  desks.set(place, { ...deskAt(place), ...part })
  changed()
}

// clearDesk takes everything off a desk: its message went out, or its goal is spent.
export function clearDesk(place: string) {
  if (desks.delete(place)) changed()
}

export function useDesk(place: string): Desk {
  return useSyncExternalStore(subscribe, () => deskAt(place))
}

// useDeskChat reads the chat a desk shows; what the last thing done with it answered shows until it is read
// again.
export function useDeskChat(desk: Desk, key: string | null) {
  const live = useChat(key)
  const newer = desk.answered?.key === key && isNewer(desk.answered, live.value)
  return { live, chat: (newer ? desk.answered : live.value) ?? null }
}

export const wordsOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

// showChat turns a desk to another of its chats, or with null to a new one. What was being written there stays with the one
// that it was for.
export function showChat(place: string, chat: string | null) {
  const { chat: was, text, attached, pictures } = deskAt(place)
  if (was === chat) return
  keepDraft(place, was, { text, attached, pictures })
  const key = draftKey(place, chat)
  const own = drafts.get(key) ?? { text: '', attached: [], pictures: [] }
  drafts.delete(key)
  changeDesk(place, { chat, model: null, also: null, problem: null, ...own })
}

// carryOver has a chat go on at another desk, with what is being written for it: somebody else answers there.
export function carryOver(from: string, to: string, chat: string, answered: Chat | null) {
  const { text, attached, pictures } = deskAt(from)
  const some = !!text.trim() || attached.length > 0 || pictures.length > 0
  if (from !== to && some) changeDesk(from, { text: '', attached: [], pictures: [] })
  showChat(to, chat)
  changeDesk(to, { ...(answered ? { answered } : {}), problem: null, focus: deskAt(to).focus + 1, ...(some ? { text, attached, pictures } : {}) })
}

function keepDraft(place: string, chat: string | null | undefined, draft: Draft) {
  const key = draftKey(place, chat)
  if (draft.text.trim() || draft.attached.length || draft.pictures.length) drafts.set(key, draft)
  else drafts.delete(key)
}

// actIn does something with the chat a desk shows, and keeps what it answered or what went wrong with it. The chat
// shows doing meanwhile: forge takes a moment to start or stop a model. A desk that was turned to another chat by then
// stays at that one.
export async function actIn(place: string, what: () => Promise<Chat>, failed: string, doing: Doing | null = null): Promise<Chat | null> {
  const shown = deskAt(place).chat
  changeDesk(place, { problem: null, doing })
  try {
    const answered = await what()
    changeDesk(place, { answered, ...(deskAt(place).chat === shown ? { chat: answered.key, model: null, also: null } : {}), doing: null })
    return answered
  } catch (error) {
    changeDesk(place, { problem: `${failed}: ${wordsOf(error)}`, doing: null })
    return null
  }
}

// ---- what goes with a message

const lengthOf = (items: readonly ContextItem[]) => items.reduce((sum, i) => sum + (i.text?.length ?? 0), 0)

// attachTo puts what the user picked on a desk, in the room its next message has left; besides is what goes
// with that message already.
export function attachTo(place: string, picked: readonly ContextItem[], besides: readonly ContextItem[] = []) {
  const before = deskAt(place).attached.filter((a) => !picked.some((p) => p.id === a.id))
  const taken = [...before, ...picked].slice(0, Math.max(0, MAX_ITEMS - besides.length))
  const attached = within(taken, MAX_CONTEXT - lengthOf(besides))
  const problem =
    taken.length < before.length + picked.length
      ? `A message takes ${MAX_ITEMS} things at most.`
      : lengthOf(attached) < lengthOf(taken)
        ? `A message carries ${MAX_CONTEXT} characters of what is attached: the rest was cut.`
        : null
  changeDesk(place, { attached, problem, focus: deskAt(place).focus + 1 })
}

// within cuts the items' texts to what a message still carries of them.
function within(items: readonly ContextItem[], room: number): ContextItem[] {
  let left = Math.max(0, room)
  return items.map((item) => {
    const text = item.text?.slice(0, left)
    left -= text?.length ?? 0
    return text === item.text ? item : { ...item, text: text || undefined }
  })
}

// goalWith is a goal with what is attached to it written below it: a planner takes words alone.
export function goalWith(goal: string, items: readonly ContextItem[]): string {
  return [goal.trim(), ...items.map((i) => (i.text ? `${i.title}\n\n${i.text}` : i.title))].filter(Boolean).join('\n\n---\n\n')
}

export interface Outgoing {
  text: string
  items?: readonly ContextItem[] // what it is about, besides what is on the desk
  to: Chat | null // null starts a chat
  model: string
  project: string
  also?: readonly string[] // further repositories it is about, where that is new to the chat
  reads?: readonly { name: string; path: string }[] // folders outside of them that the words point at (lib/pointing.ts)
  extension?: { key: string; chat: string }
  declined?: readonly string[] // the extensions that Forge is not to suggest in this chat again (lib/suggested.ts)
}

// sendFrom sends a message with what is on the desk; one that does not go out is back on it, or waits for the desk to come
// back to its chat where that was turned to another meanwhile. It answers the chat, or null.
export async function sendFrom(place: string, { text, items = [], to, model, project, also, reads, extension, declined }: Outgoing): Promise<Chat | null> {
  const { goal, pictures, attached, chat: shown } = deskAt(place)
  const about = [...items, ...attached].slice(0, MAX_ITEMS)
  const looks = about.flatMap((item) => (item.image ? [{ item, image: item.image }] : [])).slice(0, MAX_PICTURES - pictures.length)
  // Each says first which of the pictures shows it, by the name that forge gives them.
  const told = about.map((item) => {
    const n = looks.findIndex((look) => look.item === item)
    return n < 0 ? item : { ...item, text: [`picture-${pictures.length + n + 1} shows it.`, item.text].filter(Boolean).join('\n') }
  })
  const all = within(told, MAX_CONTEXT)
  const context = all.map((i) => ({ title: i.title, ...(i.text ? { text: i.text } : {}), ...(i.icon ? { icon: i.icon } : {}) }))
  changeDesk(place, { text: '', goal: false, attached: [], pictures: [], sending: { text, context, pictures: pictures.map((p) => p.url), reads, to: to?.key ?? null } })
  const sent = await actIn(
    place,
    async () => {
      const images = [...pictures, ...(await Promise.all(looks.map(({ item, image }) => pictureFrom(image, item.title))))].map((p) => ({ data: bytesOf(p.url) }))
      const more = { ...(context.length ? { context } : {}), ...(images.length ? { pictures: images } : {}), ...(also ? { also } : {}), ...(reads?.length ? { reads } : {}), ...(extension ? { extension } : declined?.length ? { declined } : {}) }
      if (!to) return chatApi.create(project, model, text, more)
      return chatApi.say(to.key, text, model === to.model ? undefined : model, { ...more, repo: project })
    },
    to || extension ? 'The message was not sent' : 'The chat could not start',
  )
  const isHere = deskAt(place).chat === shown
  if (!sent && !isHere) keepDraft(place, shown, { text, attached, pictures })
  changeDesk(place, sent || !isHere ? { sending: null } : { sending: null, text, goal, attached, pictures })
  return sent
}

// ---- pictures

let pictures = 0

// addPictures puts pictures on a desk, as many as a message takes.
export async function addPictures(place: string, files: readonly File[]) {
  const room = Math.max(0, MAX_PICTURES - deskAt(place).pictures.length)
  changeDesk(place, { problem: files.length > room ? `A message takes ${MAX_PICTURES} pictures at most.` : null })
  try {
    const more = await Promise.all(files.slice(0, room).map((f) => pictureFrom(f, f.name)))
    changeDesk(place, { pictures: [...deskAt(place).pictures, ...more] })
  } catch (error) {
    changeDesk(place, { problem: wordsOf(error) })
  }
}

// pictureFrom reads a picture to attach, made smaller when it is larger than a model sees.
async function pictureFrom(file: Blob, name = 'Picture'): Promise<Picture> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error(`${name} is not a PNG, JPEG, WebP or GIF`)
  let url = await dataUrl(file)
  const image = await createImageBitmap(file).catch(() => null)
  if (!image) throw new Error(`${name} cannot be read as a picture`)
  const scale = Math.min(1, LONGEST / Math.max(image.width, image.height))
  if (scale < 1 || file.size > MAX_PICTURE) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    // Not toBlob: it waits until the browser has nothing else to do, which can be seconds away.
    url = canvas.toDataURL('image/png')
    if (weightOf(url) > MAX_PICTURE) url = canvas.toDataURL('image/jpeg', 0.9)
  }
  image.close()
  if (weightOf(url) > MAX_PICTURE) throw new Error(`${name} is over ${MAX_PICTURE >> 20} MB`)
  return { id: ++pictures, name, url }
}

export function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('the picture cannot be read'))
    reader.readAsDataURL(blob)
  })
}

// bytesOf is the base64 of a data: address, weightOf how many bytes it stands for.
const bytesOf = (url: string): string => url.slice(url.indexOf(',') + 1)
const weightOf = (url: string): number => Math.floor((bytesOf(url).replace(/=+$/, '').length * 3) / 4)
