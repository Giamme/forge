// The programs of this computer that extensions talk to (Contract 12 of the extensions plan; internal/extensions
// local.go): how each stands, what the user chose for it, and the calls of an extension's page to one. The app's server
// makes every call itself. The page has a websocket for each, not a request: a browser keeps few of those to one server
// at a time, and a model may write for minutes on end.
import { useEffect } from 'react'
import { api } from './api'
import type { ErrorKind } from './bridge-api'
import { BridgeError } from './bridge-host'
import { useTopic } from './live'
import { openSocket } from './token'

export type LocalPhase = '' | 'running' | 'missing' | 'locked' | 'off'

export interface LocalCallRecord {
  at: number // ms
  method: string
  path: string
  status?: number
  sent: number // bytes
  got: number
  ms: number
  running?: boolean
  problem?: string
  stopped?: boolean // by the page that made it
}

export interface LocalState {
  extension: string // the extension's key
  id: string
  title: string
  about?: string
  optional?: boolean
  port: number // where the app looks for it
  declared: number // where the manifest says it is
  state: LocalPhase // '' while nobody asked yet
  said?: string // what its probe has under its name, such as a version
  problem?: string
  looked?: number // ms
  calls: LocalCallRecord[] // the last ones, newest first
}

export interface LocalList {
  programs: LocalState[]
  read_only: boolean
}

export const LOCAL_TOPIC = 'extension-local'

export type LocalChange = { key: string; do: 'look' } | { key: string; program: string; do: 'on' | 'off' } | { key: string; program: string; do: 'port'; port: number }

// changeLocal looks whether an extension's programs run, switches one on or off for it, or gives one another port (0 for
// the manifest's).
export function changeLocal(change: LocalChange): Promise<LocalList> {
  return api.post<LocalList>('/app/extensions/local', change)
}

// How often a page that shows looks again whether a program runs.
export const LOOK_AGAIN = 5000

// useLocal is every local program of the extensions that are on, as the app tells of them; undefined until it did. While
// it shows, the app looks again and again whether those of the extension with that key run.
export function useLocal(key: string): LocalState[] | undefined {
  const told = useTopic<Pick<LocalList, 'programs'>>(LOCAL_TOPIC)
  const some = !!told?.programs.some((p) => p.extension === key)
  useEffect(() => {
    if (!some) return
    const look = () => {
      if (document.visibilityState === 'visible') changeLocal({ key, do: 'look' }).catch(() => {})
    }
    look()
    const timer = setInterval(look, LOOK_AGAIN)
    return () => clearInterval(timer)
  }, [key, some])
  return told?.programs
}

// ---- a call

export interface LocalAsk {
  key: string
  program: string
  method: string
  path: string
  query: string
  headers: Record<string, string>
  stream: boolean
  confirmed?: boolean // the user said yes to it in the app's dialog
}

export interface LocalAnswer {
  status: number
  headers: Record<string, string>
}

export interface LocalPart {
  text?: string
  event?: string
  id?: string
  bytes?: ArrayBuffer
}

export interface LocalHears {
  answer(answer: LocalAnswer): void
  part(part: LocalPart): void
}

// A body goes in pieces of this size, as the app's answers come (localPiece in the server).
const PIECE = 512 << 10

interface LocalMessage extends Partial<LocalAnswer>, LocalPart {
  type: 'page' | 'answer' | 'part' | 'end' | 'error'
  error?: { kind: ErrorKind; message: string }
}

export function localCallURL(location: Location = window.location): string {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/app/extensions/local/call`
}

// callLocal makes one call and tells of its answer as it comes. It answers whether the call went: false when it changes
// something and the user is to say yes first. Ending the signal ends the call.
export function callLocal(ask: LocalAsk, body: ArrayBuffer | null, hears: LocalHears, signal: AbortSignal, open: (url: string) => WebSocket = openSocket): Promise<boolean> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new BridgeError('cancelled', 'the call was cancelled'))
    const socket = open(localCallURL())
    socket.binaryType = 'arraybuffer'
    const over = (end: () => void) => {
      signal.removeEventListener('abort', cancel)
      socket.onopen = socket.onmessage = socket.onclose = null
      socket.close()
      end()
    }
    const cancel = () => over(() => reject(new BridgeError('cancelled', 'the call was cancelled')))
    signal.addEventListener('abort', cancel, { once: true })
    socket.onopen = () => {
      socket.send(JSON.stringify({ ...ask, body: body?.byteLength ?? 0 }))
      for (let at = 0; body && at < body.byteLength; at += PIECE) socket.send(new Uint8Array(body, at, Math.min(PIECE, body.byteLength - at)))
    }
    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      if (typeof data !== 'string') {
        hears.part({ bytes: data })
        return
      }
      const { type, status = 0, headers = {}, text, event, id, error } = JSON.parse(data) as LocalMessage
      if (type === 'answer') hears.answer({ status, headers })
      else if (type === 'part') hears.part({ text: text ?? '', ...(event ? { event } : {}), ...(id ? { id } : {}) })
      else if (type === 'error') over(() => reject(new BridgeError(error?.kind ?? 'unavailable', error?.message ?? 'the call failed')))
      else if (type === 'end' || type === 'page') over(() => resolve(type === 'end'))
    }
    socket.onclose = () => over(() => reject(new BridgeError('unavailable', 'the app did not answer: the call broke off')))
  })
}
