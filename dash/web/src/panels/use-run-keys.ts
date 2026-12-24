// The keyboard of a list of runs whose container holds the focus (aria-activedescendant).
import { useCallback, useId, type KeyboardEvent } from 'react'
import type { RunSummary } from '@/lib/forge'

// useRunKeys moves the picked run through runs with the arrow keys, Home and End, and opens it with
// Enter: the keyboard of a list of runs whose container holds the focus (aria-activedescendant).
export function useRunKeys(runs: RunSummary[], picked: string | null, onPick: (key: string) => void, onOpen: (key: string) => void) {
  const base = useId().replace(/:/g, '')
  const optionId = useCallback((key: string) => `${base}-run-${key}`, [base])
  const index = picked ? runs.findIndex((run) => run.key === picked) : -1
  const go = (to: number) => {
    const run = runs[Math.max(0, Math.min(runs.length - 1, to))]
    if (!run) return
    onPick(run.key)
    document.getElementById(optionId(run.key))?.scrollIntoView?.({ block: 'nearest' })
  }
  const onKeyDown = (event: KeyboardEvent) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        go(index + 1)
        break
      case 'ArrowUp':
      case 'ArrowLeft':
        go(index < 0 ? 0 : index - 1)
        break
      case 'Home':
        go(0)
        break
      case 'End':
        go(runs.length - 1)
        break
      case 'Enter':
        if (index >= 0) onOpen(runs[index].key)
        break
      default:
        return
    }
    event.preventDefault()
  }
  return { optionId, onKeyDown, active: index >= 0 ? optionId(runs[index].key) : undefined }
}
