// The dialogs the app owns for its extensions (Contract 3): confirming a request that changes something
// (net.fetch with any method but GET and HEAD, and a call to a local program marked so), typing a secret in, a question of the page's own
// (ui.confirm), a line of text (ui.prompt) and fetching a model (models.get). A frame or a panel asks; the
// one dialog host (components/extension-prompts.tsx) shows them one at a time, oldest first, and says
// which extension asks. A secret typed here goes to the app's server and nowhere else: the extension is
// only told whether it is set.
import { useSyncExternalStore } from 'react'
import { api } from './api'
import type { ModelState } from './extension-models'

export interface FetchPrompt {
  kind: 'fetch'
  extension: string // its name
  method: string
  url: string
  body?: string
  secret?: string // the title of the secret it sends
  program?: { title: string; does?: string } // the program of this computer it goes to, and what the call does there
}

export interface SecretPrompt {
  kind: 'secret'
  extension: string
  key: string // the extension's key
  project: string // the picked project's root, for a project's own extension
  name: string
  title: string
  header: string
  place: string // where it goes, in words (secretPlace)
  set: boolean // a value is kept already
}

export interface ConfirmPrompt {
  kind: 'confirm'
  extension: string
  title: string
  text?: string
  confirm: string // the word on its key
  cancel: string
  danger?: boolean
}

export interface LinePrompt {
  kind: 'line'
  extension: string
  title: string
  text?: string
  label: string
  value: string
  placeholder?: string
  confirm: string
}

export interface ModelPrompt {
  kind: 'model'
  extension: string
  model: ModelState
}

// unasked: the person's last click or key was not in the extension that asks.
interface Unasked {
  unasked?: boolean
}

type Asked = (FetchPrompt | SecretPrompt | ConfirmPrompt | LinePrompt | ModelPrompt) & Unasked
export type Prompt = Asked & { id: number }

// Answer is what ends a prompt: yes or no, or the line typed (null when the user gave none).
type Answer = boolean | string | null

interface Waiting {
  prompt: Prompt
  end: (answer: Answer) => void
}

let queue: Waiting[] = []
let next = 1
const listeners = new Set<() => void>()

function changed() {
  for (const listener of listeners) listener()
}

function open(prompt: Asked, signal?: AbortSignal): Promise<Answer> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(false)
    const waiting: Waiting = {
      prompt: { ...prompt, id: next++ },
      end: (answer) => {
        queue = queue.filter((w) => w !== waiting)
        signal?.removeEventListener('abort', abort)
        changed()
        resolve(answer)
      },
    }
    // A frame that went away, or a call it cancelled, takes its question with it.
    const abort = () => waiting.end(false)
    signal?.addEventListener('abort', abort, { once: true })
    queue = [...queue, waiting]
    changed()
  })
}

// askFetch shows the request and answers whether the user sends it.
export async function askFetch(prompt: Omit<FetchPrompt, 'kind'> & Unasked, signal?: AbortSignal): Promise<boolean> {
  return (await open({ kind: 'fetch', ...prompt }, signal)) === true
}

// askSecret lets the user type the secret in, and answers whether one was kept.
export async function askSecret(prompt: Omit<SecretPrompt, 'kind'>, signal?: AbortSignal): Promise<boolean> {
  return (await open({ kind: 'secret', ...prompt }, signal)) === true
}

// askConfirm asks a question of the page's own, with the words it chose.
export async function askConfirm(prompt: Omit<ConfirmPrompt, 'kind'> & Unasked, signal?: AbortSignal): Promise<boolean> {
  return (await open({ kind: 'confirm', ...prompt }, signal)) === true
}

// askLine asks for a line of text; null when the user gave none.
export async function askLine(prompt: Omit<LinePrompt, 'kind'> & Unasked, signal?: AbortSignal): Promise<string | null> {
  const answer = await open({ kind: 'line', ...prompt }, signal)
  return typeof answer === 'string' ? answer : null
}

// askModel shows what a model is, its size, its licence and where it comes from, and answers whether
// the app may fetch it.
export async function askModel(prompt: Omit<ModelPrompt, 'kind'> & Unasked, signal?: AbortSignal): Promise<boolean> {
  return (await open({ kind: 'model', ...prompt }, signal)) === true
}

// endPrompt answers the prompt shown.
export function endPrompt(id: number, answer: boolean | string | null) {
  queue.find((w) => w.prompt.id === id)?.end(answer)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// isGuarded says whether a prompt takes nothing that the person can have meant for something else (lib/unasked.ts):
// one whose yes goes out of the extension's page, and any that comes while they are busy elsewhere.
export function isGuarded(prompt: Prompt): boolean {
  return prompt.kind === 'fetch' || prompt.kind === 'model' || !!prompt.unasked
}

// usePrompt is the prompt to show now.
export function usePrompt(): Prompt | undefined {
  return useSyncExternalStore(subscribe, () => queue[0]?.prompt)
}

// saveSecret keeps a secret ('' forgets it) and answers the names set now.
export async function saveSecret(key: string, project: string, name: string, value: string): Promise<string[]> {
  const answer = await api.post<{ secrets_set?: string[] }>('/app/extensions/secret', { key, project, name, value })
  return answer.secrets_set ?? []
}

// For the tests.
export function resetPrompts() {
  for (const w of queue) w.end(false)
  queue = []
}
