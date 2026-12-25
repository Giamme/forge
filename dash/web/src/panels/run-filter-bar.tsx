// What the toolbar of All runs says of its filter: the states as a bank with their counts, one press for
// one state, and under it each other filter that is on, each with a key that takes it off. The Filters
// panel sets them all (run-filters.tsx).
import { Icon } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { RunSummary } from '@/lib/forge'
import { filterWords, matches, type RunFilter } from '@/lib/runfilter'
import { STATE_ORDER } from '@/lib/rungroups'
import { useSeen } from '@/lib/settled'
import { RUN_STATES, runState, type RunState } from '@/lib/status'

interface FilterBarProps {
  filter: RunFilter
  onChange: (filter: RunFilter) => void
}

// StateBank shows the runs of one state, or all of them; the count is of the runs the other filters keep. A state that had
// runs keeps its key, as runs begin and end and as one sets the other filters.
export function StateBank({ runs, now, filter, onChange }: FilterBarProps & { runs: RunSummary[]; now: number }) {
  const others = runs.filter((run) => matches(run, { ...filter, hiddenStates: [] }, now))
  const counts = new Map<RunState, number>()
  for (const run of others) counts.set(runState(run), (counts.get(runState(run)) ?? 0) + 1)
  const seen = useSeen([...counts.keys()])
  const left = STATE_ORDER.filter((state) => !filter.hiddenStates.includes(state))
  const value = !filter.hiddenStates.length ? 'all' : left.length === 1 ? left[0] : ''
  const show = (state: string) => onChange({ ...filter, hiddenStates: state === 'all' ? [] : STATE_ORDER.filter((s) => s !== state) })
  return (
    <ToggleGroup size="sm" aria-label="Which runs" value={[value]} onValueChange={(v) => show(v[0] ?? 'all')}>
      <ToggleGroupItem value="all">
        All <Count n={others.length} />
      </ToggleGroupItem>
      {STATE_ORDER.filter((state) => seen.has(state) || value === state).map((state) => (
        <ToggleGroupItem key={state} value={state}>
          <Lamp state={RUN_STATES[state].lamp} decorative pulse={false} />
          {RUN_STATES[state].word} <Count n={counts.get(state) ?? 0} />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

const Count = ({ n }: { n: number }) => <span className="mono-meta text-muted-foreground">{n}</span>

// FilterChips are the filters that are on beside a single state, each with the key that takes it off.
export function FilterChips({ filter, onChange }: FilterBarProps) {
  const words = filterWords(filter)
  if (!words.length) return null
  return (
    <ul aria-label="Filters that are on" className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0">
      {words.map(({ text, off }) => (
        <li key={text} className="inline-flex h-6 items-center gap-0.5 rounded-full border border-rule-2 bg-module-2 pl-2.5 text-[12px] text-ink">
          {text}
          <button
            type="button"
            aria-label={`Take off: ${text}`}
            onClick={() => onChange({ ...filter, ...off })}
            className="grid size-6 flex-none place-items-center rounded-full text-muted-foreground hover:bg-key-hover hover:text-ink"
          >
            <Icon name="close" size={9} />
          </button>
        </li>
      ))}
    </ul>
  )
}
