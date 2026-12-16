// How many runs are at work, for the status bar: forge's run list, read every few seconds while the
// data server is up. (The runs panel, in slice 2, gets live updates; this is only a count.)
import { useEffect, useState } from 'react'
import { api, type DataServerState } from './api'

interface RunSummary {
  counts?: Record<string, number>
}

export function countWorking(runs: RunSummary[]): number {
  return runs.filter((run) => (run.counts?.RUNNING ?? 0) > 0).length
}

export function useRunsWorking(dataServer: DataServerState | undefined, every = 10_000): number | undefined {
  const [working, setWorking] = useState<number | undefined>(undefined)
  const up = dataServer === 'up'
  useEffect(() => {
    if (!up) return
    let live = true
    const read = () =>
      api.get<{ runs: RunSummary[] }>('/api/runs').then(
        (body) => live && setWorking(countWorking(body?.runs ?? [])),
        () => live && setWorking(undefined),
      )
    void read()
    const timer = setInterval(read, every)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [up, every])
  return up ? working : undefined
}
