// The pages that a run's tasks have pictures of (lib/looks.ts), as the app shows them of the whole run: beside the run's
// own page, and at its finish line, where a key opens the viewer over whatever is there (panels/looks.tsx).
import { useMemo, useSyncExternalStore } from 'react'
import { TaskDetail, type RunDetail } from './forge'
import { useReads } from './live'
import { pictured, screensOfRun, type Screen } from './looks'
import { homeOf } from './parts'

const MOST = 24 // tasks: of a run with more, those that were merged last

const enc = encodeURIComponent

export interface RunLooks {
  screens: Screen[]
  reading: boolean // not all of them are read
  error?: string
}

export function useRunLooks(run: RunDetail | undefined): RunLooks {
  const tasks = useMemo(() => (run ? pictured(run).slice(-MOST) : []), [run])
  const asks = tasks.map((task) => {
    const home = homeOf(run!, task)
    return { path: `/api/runs/${enc(home.run)}/tasks/${enc(home.task)}`, version: task }
  })
  const reads = useReads(asks, TaskDetail)
  return useMemo(() => {
    const details = new Map(tasks.flatMap((task, i) => (reads[i]?.value ? [[task.id, reads[i].value] as const] : [])))
    return {
      screens: run ? screensOfRun(run, details) : [],
      reading: tasks.some((_, i) => reads[i]?.loading ?? true),
      error: reads.find((read) => read.error)?.error,
    }
  }, [run, tasks, reads])
}

// ---- the viewer over the page: one for the whole app, for the run it was asked for

let asked: string | null = null
const listeners = new Set<() => void>()

export function showRunLooks(run: string | null) {
  asked = run
  for (const listener of listeners) listener()
}

const listen = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useAskedLooks = (): string | null => useSyncExternalStore(listen, () => asked)
