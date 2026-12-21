// The dialogs the app owns for its extensions (Contract 3): confirming a request that changes something
// (net.fetch with any method but GET and HEAD), and typing a secret in. A frame or a panel asks; the
// one dialog host (components/extension-prompts.tsx) shows them one at a time, oldest first. A secret
// typed here goes to the app's server and nowhere else: the extension is only told whether it is set.
import { useSyncExternalStore } from 'react'
import { api } from './api'

export interface FetchPrompt {
  kind: 'fetch'
  extension: string // its name
  method: string
  url: string
  body?: string
  secret?: string // the title of the secret it sends
}

export interface SecretPrompt {
  kind: 'secret'
  extension: string
  key: string // the extension's key
  project: string // the picked project's root, for a project's own extension
  name: string
  title: string
  header: string
  hosts: string[]
  set: boolean // a value is kept already
}

export type Prompt = (FetchPrompt | SecretPrompt) & { id: number }

interface Waiting {
  prompt: Prompt
  end: (answer: boolean) => void
}

let queue: Waiting[] = []
let next = 1
const listeners = new Set<() => void>()

function changed() {
  for (const listener of listeners) listener()
}

function open(prompt: FetchPrompt | SecretPrompt, signal?: AbortSignal): Promise<boolean> {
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
export function askFetch(prompt: Omit<FetchPrompt, 'kind'>, signal?: AbortSignal): Promise<boolean> {
  return open({ kind: 'fetch', ...prompt }, signal)
}

// askSecret lets the user type the secret in, and answers whether one was kept.
export function askSecret(prompt: Omit<SecretPrompt, 'kind'>, signal?: AbortSignal): Promise<boolean> {
  return open({ kind: 'secret', ...prompt }, signal)
}

// endPrompt answers the prompt shown.
export function endPrompt(id: number, answer: boolean) {
  queue.find((w) => w.prompt.id === id)?.end(answer)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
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
