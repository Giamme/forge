// The pages that a run has pictures of (lib/looks.ts), as the app shows them of the whole run: beside the run's own page,
// and at its finish line, where a key opens the viewer over whatever is there (panels/looks.tsx).
import { useMemo, useSyncExternalStore } from 'react'
import { FinalReviewDetail, GroupDetail, TaskDetail, type RunDetail } from './forge'
import { useReads } from './live'
import { pictured, screensOfRun, type Pictures, type Screen, type Source } from './looks'

const MOST = 24 // tasks, groups and reviews: of a run with more, those whose work came in last

const asksOf = (sources: readonly Source[], is: Source['is']) => sources.filter((source) => source.is === is).map(({ path, from }) => ({ path, version: from }))

export interface RunLooks {
  screens: Screen[]
  reading: boolean // not all of them are read
  error?: string
}

export function useRunLooks(run: RunDetail | undefined): RunLooks {
  const sources = useMemo(() => (run ? pictured(run).slice(-MOST) : []), [run])
  const asks = [asksOf(sources, 'task'), asksOf(sources, 'group'), asksOf(sources, 'run')] as const
  const tasks = useReads(asks[0], TaskDetail)
  const groups = useReads(asks[1], GroupDetail)
  const reviews = useReads(asks[2], FinalReviewDetail)
  const paths = asks.flat().map(({ path }) => path).join('\n')
  return useMemo(() => {
    const reads = [...tasks, ...groups, ...reviews]
    const each = paths ? paths.split('\n') : []
    const details = new Map(each.flatMap((path, i): [string, Pictures][] => (reads[i]?.value ? [[path, reads[i].value]] : [])))
    return {
      screens: run ? screensOfRun(run, details) : [],
      reading: each.some((_, i) => reads[i]?.loading ?? true),
      error: reads.find((read) => read.error)?.error,
    }
  }, [run, paths, tasks, groups, reviews])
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
