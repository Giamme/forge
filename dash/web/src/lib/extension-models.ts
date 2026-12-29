// The models extensions bring (Contract 11 of the extensions plan; internal/extensions ModelStore): what
// each is, how much of it is here, and getting, pausing and removing one. The app's server fetches them,
// checks them by hash and keeps them once for every extension that names the same file.
import { useEffect, useMemo, useState } from 'react'
import { api } from './api'
import { useTopic } from './live'

export type ModelPhase = 'missing' | 'waiting' | 'getting' | 'paused' | 'ready' | 'failed'

export interface ModelState {
  extension: string // the extension's key
  id: string
  title: string
  about?: string
  license: string
  home?: string
  needs?: string[]
  memory?: number // MB
  hosts?: string[] // where it comes from
  size: number // bytes the app fetches
  have: number
  rate?: number // bytes a second, while it comes
  state: ModelPhase
  problem?: string
  files: string[]
}

export interface ModelList {
  models: ModelState[] | null
  unused: { files: number; bytes: number }
  memory?: number // GB the computer has, 0 where that is not known
  read_only: boolean
}

export const MODELS_TOPIC = 'extension-models'

export function listModels(): Promise<ModelList> {
  return api.get<ModelList>('/app/extensions/models')
}

// changeModel gets, pauses or removes one model; clean deletes the files no extension names any more.
export function changeModel(change: { key: string; model: string; do: 'get' | 'pause' | 'remove' } | { do: 'clean' }): Promise<ModelList> {
  return api.post<ModelList>('/app/extensions/models', change)
}

const NONE_UNUSED: ModelList['unused'] = { files: 0, bytes: 0 }

// useModels is every model of the extensions that are on, and what the app keeps for none of them any more:
// read once, then as the app tells of each change. Undefined until the first answer. The topic has the models
// alone, so the rest is read again when a model came or went.
export function useModels(): ModelList | undefined {
  const told = useTopic<Pick<ModelList, 'models'>>(MODELS_TOPIC)
  const [read, setRead] = useState<ModelList>()
  const states = (told?.models ?? []).map((m) => `${m.extension} ${m.id} ${m.state}`).join('\n')
  useEffect(() => {
    let live = true
    listModels().then(
      (list) => live && setRead(list),
      () => {},
    )
    return () => {
      live = false
    }
  }, [states])
  return useMemo(() => (told ? { unused: NONE_UNUSED, read_only: false, ...read, models: told.models } : read), [told, read])
}

// useComing are the models the app is fetching now.
export function useComing(): ModelState[] {
  const told = useTopic<ModelList>(MODELS_TOPIC)
  return (told?.models ?? []).filter((m) => m.state === 'getting' || m.state === 'waiting')
}

// modelFacts are what one needs to know of a model beside its size: whose it is, what it takes, where it comes from.
export function modelFacts(model: { license: string; needs?: string[]; memory?: number; hosts?: string[] }): string[] {
  return [
    model.license,
    model.needs?.includes('gpu') ? 'needs a graphics card the browser can use (WebGPU)' : '',
    model.memory ? `takes about ${sizeText(model.memory * 1e6)} of memory while it works` : '',
    model.hosts?.length ? `from ${model.hosts.join(', ')}` : '',
  ].filter(Boolean)
}

// sizeText writes bytes as a person reads them: 2.6 GB, 480 MB, 12 KB.
export function sizeText(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`
}

// timeLeft is how long the rest takes at the present rate, in words; '' when it is not known.
export function timeLeft(model: Pick<ModelState, 'size' | 'have' | 'rate'>): string {
  if (!model.rate || model.rate < 1000) return ''
  const seconds = (model.size - model.have) / model.rate
  if (seconds < 60) return 'under a minute left'
  if (seconds < 3600) return `${Math.round(seconds / 60)} min left`
  return `${(seconds / 3600).toFixed(1)} h left`
}
