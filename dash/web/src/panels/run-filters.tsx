// The Filters panel (board 13, left): which runs Every run brings forward, by state, repository, start,
// kind, model and final review. Each state and repository says how many runs it has. The filters
// belong to the layout and are kept with it.
import { useId, useMemo } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { repoName, repoOf } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { filtering, matches, NO_FILTER, type Age, type Kind, type Review, type RunFilter } from '@/lib/runfilter'
import { RUN_STATES, runState, type RunState } from '@/lib/status'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useRunFilter } from './use-run-filter'

const STATE_ORDER: RunState[] = ['running', 'needs-you', 'planned', 'stopped', 'finished', 'failed']

// toggle hides item when it shows (on), and shows it again when it is hidden.
function toggle<T>(hidden: T[], item: T, on: boolean): T[] {
  return on ? [...hidden, item] : hidden.filter((x) => x !== item)
}

export default function RunFiltersPanel() {
  const runs = useRuns()
  const [filter, setFilter] = useRunFilter()
  const now = useNow(60_000)
  const all = useMemo(() => runs.value?.runs ?? [], [runs.value])
  const base = useId().replace(/:/g, '')

  const counts = useMemo(() => {
    const states = new Map<RunState, number>()
    const repos = new Map<string, number>()
    const models = new Set<string>()
    for (const run of all) {
      const state = runState(run)
      states.set(state, (states.get(state) ?? 0) + 1)
      const repo = repoName(repoOf(run))
      repos.set(repo, (repos.get(repo) ?? 0) + 1)
      for (const model of run.models) models.add(model)
    }
    return {
      states,
      repos: [...repos].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
      models: [...models].sort(),
    }
  }, [all])
  const matching = useMemo(() => all.filter((run) => matches(run, filter, now)).length, [all, filter, now])
  const set = (change: Partial<RunFilter>) => setFilter({ ...filter, ...change })

  return (
    <div data-slot="run-filters" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        <div role="group" aria-labelledby={`${base}-states`} className="flex flex-col gap-1 border-b border-rule p-3">
          <span id={`${base}-states`} className="mb-1 label-small text-muted-foreground">
            State
          </span>
          {STATE_ORDER.map((state) => {
            const id = `${base}-state-${state}`
            const on = !filter.hiddenStates.includes(state)
            return (
              <div key={state} className="flex min-h-[26px] items-center gap-2">
                <input
                  id={id}
                  type="checkbox"
                  checked={on}
                  onChange={() => set({ hiddenStates: toggle(filter.hiddenStates, state, on) })}
                  className="m-0 accent-[var(--fd-route)]"
                />
                <label htmlFor={id} className={on ? 'flex flex-1 items-center gap-2 text-ink' : 'flex flex-1 items-center gap-2 text-muted-foreground'}>
                  <Lamp state={RUN_STATES[state].lamp} decorative />
                  {RUN_STATES[state].word}
                </label>
                <span className="mono-meta text-muted-foreground">{counts.states.get(state) ?? 0}</span>
              </div>
            )
          })}
        </div>
        <div role="group" aria-labelledby={`${base}-repos`} className="flex flex-col gap-1 border-b border-rule p-3">
          <span id={`${base}-repos`} className="mb-1 label-small text-muted-foreground">
            Repository
          </span>
          {counts.repos.length === 0 && <span className="mono-meta text-muted-foreground">No runs yet.</span>}
          {counts.repos.map(([repo, count], index) => {
            const id = `${base}-repo-${index}`
            const on = !filter.hiddenRepos.includes(repo)
            return (
              <div key={repo} className="flex min-h-[26px] items-center gap-2">
                <input
                  id={id}
                  type="checkbox"
                  checked={on}
                  onChange={() => set({ hiddenRepos: toggle(filter.hiddenRepos, repo, on) })}
                  className="m-0 accent-[var(--fd-route)]"
                />
                <label htmlFor={id} className={on ? 'min-w-0 flex-1 truncate text-ink' : 'min-w-0 flex-1 truncate text-muted-foreground'}>
                  {repo}
                </label>
                <span className="mono-meta text-muted-foreground">{count}</span>
              </div>
            )
          })}
        </div>
        <div className="flex flex-col gap-3 p-3">
          <Choice<Age>
            label="Started"
            value={filter.age}
            onChange={(age) => set({ age })}
            options={[
              ['today', 'Today'],
              ['7d', '7 days'],
              ['30d', '30 days'],
              ['all', 'All'],
            ]}
          />
          <Choice<Kind>
            label="Kind"
            value={filter.kind}
            onChange={(kind) => set({ kind })}
            options={[
              ['any', 'Any'],
              ['plan', 'Plan'],
              ['solo', 'Solo'],
            ]}
          />
          <div className="flex flex-col gap-1">
            <label htmlFor={`${base}-model`} className="label-small text-muted-foreground">
              Model
            </label>
            <NativeSelect wide size="sm" id={`${base}-model`} value={filter.model ?? ''} onChange={(event) => set({ model: event.target.value || null })} className={cn(filter.model && 'font-mono')}>
              <NativeSelectOption value="">Any</NativeSelectOption>
              {filter.model !== null && !counts.models.includes(filter.model) && (
                <NativeSelectOption value={filter.model}>{filter.model.includes(':') ? filter.model : `${filter.model}, any effort`}</NativeSelectOption>
              )}
              {counts.models.map((model) => (
                <NativeSelectOption key={model} value={model}>
                  {model}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <Choice<Review>
            label="Final review"
            value={filter.review}
            onChange={(review) => set({ review })}
            options={[
              ['any', 'Any'],
              ['pass', 'Pass'],
              ['fail', 'Fail'],
              ['none', 'None'],
            ]}
          />
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-rule px-3 py-2 mono-meta text-muted-foreground">
        <span aria-live="polite">
          {matching} of {all.length} match
        </span>
        <span className="flex-1" />
        <Button variant="ghost" size="sm" disabled={!filtering(filter)} onClick={() => setFilter(NO_FILTER)}>
          Clear
        </Button>
      </div>
    </div>
  )
}

function Choice<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: T
  onChange: (value: T) => void
  options: [T, string][]
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="label-small text-muted-foreground">{label}</span>
      <ToggleGroup size="sm" aria-label={label} value={[value]} onValueChange={(v) => v[0] && onChange(v[0] as T)}>
        {options.map(([key, text]) => (
          <ToggleGroupItem key={key} value={key}>
            {text}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}
