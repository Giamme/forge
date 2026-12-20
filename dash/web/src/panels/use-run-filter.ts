// The run filter of the current layout, shared by the Filters panel and Every run.
import { usePref } from '@/lib/prefs'
import { filterKey, isRunFilter, NO_FILTER, type RunFilter } from '@/lib/runfilter'
import { useLayoutId } from '@/workbench/context'

export function useRunFilter(): [RunFilter, (filter: RunFilter) => void] {
  return usePref(filterKey(useLayoutId()), NO_FILTER, isRunFilter)
}
