// The one long job an extension's frame runs in this window (jobs.*), such as a model at work: the status
// bar shows it with a Stop key. One at a time, because two models at once take the memory of the whole
// computer.
import { useSyncExternalStore } from 'react'

export interface Job {
  id: string
  extension: string // the extension's key
  name: string // its name
  title: string
  text?: string
  done?: number // 0 to 1, when it is known
  at: number // when it started, epoch ms
  stopping?: boolean
}

let job: Job | null = null
let stop: (() => void) | null = null
let next = 1
const listeners = new Set<() => void>()

function set(value: Job | null) {
  job = value
  if (!value) stop = null
  for (const listener of [...listeners]) listener()
}

// startJob puts the job in the bar and answers it; null while another runs.
export function startJob(start: Omit<Job, 'id' | 'at'>, onStop: () => void): Job | null {
  if (job) return null
  const started = { ...start, id: `job-${next++}`, at: Date.now() }
  set(started)
  stop = onStop
  return started
}

export function progressJob(id: string, change: Pick<Job, 'done' | 'text'>): boolean {
  if (job?.id !== id) return false
  set({ ...job, ...change })
  return true
}

export function endJob(id: string): boolean {
  if (job?.id !== id) return false
  set(null)
  return true
}

// stopJob is the user's Stop: the frame is asked to stop, and says itself when it has.
export function stopJob(id: string) {
  if (job?.id !== id || job.stopping) return
  const ask = stop
  set({ ...job, stopping: true })
  stop = ask
  ask?.()
}

export function jobNow(): Job | null {
  return job
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useJob(): Job | null {
  return useSyncExternalStore(subscribe, jobNow)
}
