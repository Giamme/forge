// The run filter of the page shown, shared by the panels that list the runs. All runs' address may name one
// (a view on the bar, a model's runs): it is laid over the page's own, which it does not change. Once the
// user changes it, what they left is the page's own, and the address names none.
import { useCallback, useMemo } from 'react'
import { usePref } from '@/lib/prefs'
import { filterKey, isRunFilter, NO_FILTER, type RunFilter } from '@/lib/runfilter'
import { runFilterAt } from '@/workbench/bar-views'
import { useAddress, useCommands, usePageKey } from '@/workbench/context'

export function useRunFilter(): [RunFilter, (filter: RunFilter) => void] {
  const store = useCommands()
  const page = usePageKey()
  const { query } = useAddress()
  const [own, setOwn] = usePref(filterKey(page), NO_FILTER, isRunFilter)
  const laid = useMemo(() => (page === 'runs/all' ? runFilterAt(query) : null), [page, query])
  const change = useCallback(
    (filter: RunFilter) => {
      setOwn(filter)
      store.leaveRunFilter()
    },
    [store, setOwn],
  )
  return [laid ?? own, change]
}
