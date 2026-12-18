// The goal of a new run and the settings forge plans it with (E13, boards 1 and 4). Start a run on Home
// shows the short form (the goal, the repository, the profile and its planner), Plan settings all of it:
// how far to decompose, who does what in the chosen profile, and more options. Plan it asks first: the
// confirm dialog shows `forge run plan` with every flag and says that only the planner is called. Once
// forge plans, New run shows the plan; the goal and settings stay for Plan again.
import { Fragment, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Spec } from '@/components/forge/spec'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { useAsk } from '@/lib/ask'
import { repoName, repoOf } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { draftProblem, planRequest, useDraft, useProfiles, type Draft, type Level, type ProfileChoice } from '@/lib/plans'
import { TIERS } from '@/lib/setup'
import { useCommands } from '@/workbench/context'

const OTHER = 'another folder'
const MAX_FILE = 256 << 10 // a goal is a paragraph or a short spec

const LEVELS: { value: Level; label: string }[] = [
  { value: '', label: 'As the planner sees fit' },
  { value: 'low', label: 'Low: 2 to 3 coarse tasks' },
  { value: 'medium', label: 'Medium: about 4 to 6 tasks' },
  { value: 'high', label: 'High: about 7 to 12 tasks' },
]

const GATES: { value: Draft['gate']; label: string }[] = [
  { value: 'auto', label: 'When the goal needs one (forge decides)' },
  { value: 'always', label: 'Always plan it' },
  { value: 'never', label: 'As one task, with no planner' },
]

export function RunForm({ compact = false, again = false }: { compact?: boolean; again?: boolean }) {
  const [draft, change] = useDraft()
  const ask = useAsk()
  const store = useCommands()
  const [problem, setProblem] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const profiles = useProfiles()
  const repos = useRepos(draft.repo)
  const [other, setOther] = useState(() => draft.repo !== '' && !repos.some((r) => r.path === draft.repo))
  const file = useRef<HTMLInputElement>(null)
  const id = useId()
  const profile = chosenProfile(profiles.value, draft.profile)
  const planner = draft.planner.trim() || profile?.routing?.planner || ''
  // No profile picked, none is the default, and forge routes no models of its own: say so before forge
  // stops at a plan whose tasks have no dwarf.
  const unrouted = profiles.value !== undefined && !profile && !profiles.routed

  const plan = (event: FormEvent) => {
    event.preventDefault()
    const why = draftProblem(draft)
    setProblem(why)
    if (why) return
    ask({
      title: 'Plan this run?',
      text: 'forge calls the planner alone, in the background, and stops at the plan for you to approve: nothing else runs before you do. Closing the app loses nothing.',
      action: 'Plan it',
      closeOnDone: true,
      request: planRequest(draft),
      onDone: (state) => {
        if (state.plan) store.openPlan(state.plan)
      },
    })
  }

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (!chosen) return
    if (chosen.size > MAX_FILE) {
      setProblem(`${chosen.name} is over 256 KB: a goal is a paragraph or a short spec.`)
      return
    }
    const text = await chosen.text()
    change({ goal: text })
    setProblem(null)
  }

  const pickRepo = (value: string) => {
    if (value === OTHER) {
      setOther(true)
      change({ repo: '' })
      return
    }
    setOther(false)
    change({ repo: value })
  }

  const goal = (
    <Field className={compact ? 'min-w-0 flex-1' : undefined}>
      <div className="flex items-center gap-2">
        <FieldLabel htmlFor={`${id}-goal`} className={compact ? 'sr-only' : undefined}>
          Goal
        </FieldLabel>
        <span className="flex-1" />
        {!compact && (
          <>
            <input
              ref={file}
              type="file"
              accept=".md,.markdown,.txt,text/plain,text/markdown"
              className="hidden"
              aria-label="The goal from a file"
              onChange={(event) => void readFile(event)}
            />
            <Button type="button" variant="link" size="sm" onClick={() => file.current?.click()}>
              From a file
            </Button>
          </>
        )}
      </div>
      <Textarea
        id={`${id}-goal`}
        rows={compact ? 2 : 5}
        placeholder={compact ? 'What should this run do?' : 'What should this run do? A sentence, or a short spec.'}
        value={draft.goal}
        onChange={(event) => change({ goal: event.target.value })}
        className={compact ? 'min-h-key text-[14px]' : 'text-[14px]'}
      />
    </Field>
  )

  const repo = (
    <Field className={compact ? 'min-w-[180px] flex-[1_1_180px]' : 'flex-[2_1_160px]'} orientation={compact ? 'horizontal' : 'vertical'}>
      <FieldLabel htmlFor={`${id}-repo`}>In</FieldLabel>
      <NativeSelect id={`${id}-repo`} className="w-full" value={other ? OTHER : draft.repo} onChange={(event) => pickRepo(event.target.value)}>
        {!other && draft.repo === '' && <NativeSelectOption value="">Pick a repository</NativeSelectOption>}
        {repos.map((r) => (
          <NativeSelectOption key={r.path} value={r.path} title={r.path}>
            {r.label}
          </NativeSelectOption>
        ))}
        <NativeSelectOption value={OTHER}>Another folder…</NativeSelectOption>
      </NativeSelect>
    </Field>
  )

  const folder = other && (
    <Field className="w-full">
      <FieldLabel htmlFor={`${id}-folder`}>Folder of the repository</FieldLabel>
      <Input
        id={`${id}-folder`}
        className="font-mono"
        placeholder="/home/you/src/shop"
        value={draft.repo}
        onChange={(event) => change({ repo: event.target.value })}
      />
    </Field>
  )

  const profileField = (
    <Field className={compact ? 'min-w-[150px] flex-[1_1_150px]' : 'flex-[1_1_120px]'} orientation={compact ? 'horizontal' : 'vertical'}>
      <FieldLabel htmlFor={`${id}-profile`}>Profile</FieldLabel>
      <NativeSelect id={`${id}-profile`} className="w-full" value={draft.profile} onChange={(event) => change({ profile: event.target.value })}>
        <NativeSelectOption value="">{defaultLabel(profiles.value, profiles.routed)}</NativeSelectOption>
        {(profiles.value ?? []).map((p) => (
          <NativeSelectOption key={p.name} value={p.name}>
            {p.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  )

  const submit = (
    <Button type="submit" size={compact ? 'lg' : 'default'} className={compact ? 'self-start' : undefined}>
      {again ? 'Plan again' : 'Plan it'}
      <Icon name="arrow" size={13} />
    </Button>
  )

  if (compact) {
    return (
      <form data-slot="run-form" aria-label="Start a run" className="flex h-full min-h-0 flex-col gap-2 overflow-auto px-3 py-2.5 *:shrink-0" onSubmit={plan}>
        <div className="flex items-start gap-2">
          {goal}
          {submit}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {repo}
          {profileField}
          {planner && (
            <span className="flex items-center gap-1.5">
              <span className="label-small text-muted-foreground">Planner</span>
              <Spec spec={planner} empty="the profile's" />
            </span>
          )}
        </div>
        {folder}
        {unrouted && <FieldDescription>{UNROUTED}</FieldDescription>}
        <FieldError>{problem}</FieldError>
      </form>
    )
  }

  return (
    <form data-slot="run-form" aria-label="Plan settings" className="flex h-full min-h-0 flex-col" onSubmit={plan}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 py-3 *:shrink-0">
        {goal}
        <div className="flex flex-wrap gap-2">
          {repo}
          {profileField}
        </div>
        {folder}
        <Field>
          <FieldLabel htmlFor={`${id}-planner`}>Planner</FieldLabel>
          <Input
            id={`${id}-planner`}
            className="font-mono"
            placeholder={profile?.routing?.planner ? `${profile.routing.planner}, the profile's` : "the profile's"}
            value={draft.planner}
            onChange={(event) => change({ planner: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-level`}>How far to decompose</FieldLabel>
          <NativeSelect id={`${id}-level`} className="w-full" value={draft.level} onChange={(event) => change({ level: event.target.value as Level })}>
            {LEVELS.map((l) => (
              <NativeSelectOption key={l.value} value={l.value}>
                {l.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <WhoDoesWhat
          profile={profile}
          planner={planner}
          note={profiles.error ? "forge's profiles could not be read: the plan uses the profile you pick." : unrouted ? UNROUTED : undefined}
        />
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start"
            aria-expanded={more}
            aria-controls={`${id}-more`}
            onClick={() => setMore(!more)}
          >
            <Icon name={more ? 'chev-d' : 'chev-r'} size={13} />
            <span className="normal-case tracking-normal font-sans text-[13px] text-ink">More options</span>
            <span className="flex-1" />
            <span className="mono-meta normal-case tracking-normal text-muted-foreground">
              {draft.parallel} at once · {draft.timeout} s
            </span>
          </Button>
          {more && (
            <div id={`${id}-more`} className="flex flex-col gap-3 pl-1">
              <Field>
                <FieldLabel htmlFor={`${id}-gate`}>Plan</FieldLabel>
                <NativeSelect id={`${id}-gate`} className="w-full" value={draft.gate} onChange={(event) => change({ gate: event.target.value as Draft['gate'] })}>
                  {GATES.map((g) => (
                    <NativeSelectOption key={g.value} value={g.value}>
                      {g.label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <div className="flex flex-wrap gap-2">
                <Field className="flex-[1_1_100px]">
                  <FieldLabel htmlFor={`${id}-parallel`}>Tasks at once</FieldLabel>
                  <Input
                    id={`${id}-parallel`}
                    type="number"
                    min={1}
                    max={64}
                    value={draft.parallel}
                    onChange={(event) => change({ parallel: clamp(event.target.valueAsNumber, 1, 64, draft.parallel) })}
                  />
                </Field>
                <Field className="flex-[1_1_100px]">
                  <FieldLabel htmlFor={`${id}-timeout`}>Timeout (s)</FieldLabel>
                  <Input
                    id={`${id}-timeout`}
                    type="number"
                    min={60}
                    max={86400}
                    step={60}
                    value={draft.timeout}
                    onChange={(event) => change({ timeout: clamp(event.target.valueAsNumber, 60, 86400, draft.timeout) })}
                  />
                </Field>
              </div>
              <FieldDescription>Each dispatch may run this long; 2700 s is forge&apos;s default.</FieldDescription>
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-2 border-t border-rule px-3 py-2.5">
        <FieldError>{problem}</FieldError>
        <div className="flex items-center gap-2">
          {submit}
          <span className="mono-meta text-muted-foreground">Only the planner is called.</span>
        </div>
      </div>
    </form>
  )
}

function clamp(value: number, low: number, high: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(high, Math.max(low, Math.round(value)))
}

function chosenProfile(profiles: ProfileChoice[] | undefined, name: string): ProfileChoice | undefined {
  if (!profiles) return undefined
  return name ? profiles.find((p) => p.name === name) : profiles.find((p) => p.default)
}

const UNROUTED = 'No profile is the default: pick one, or forge stops before the table.'

function defaultLabel(profiles: ProfileChoice[] | undefined, routed: boolean): string {
  const named = profiles?.find((p) => p.default)?.name
  if (named) return `Default (${named})`
  if (profiles === undefined) return 'Default'
  return routed ? 'None: forge config routes the models' : 'Pick a profile'
}

// WhoDoesWhat is the chosen profile's routing: the planner, and the dwarf and QA of each difficulty. With
// no profile and no planner there is nothing to show but the note.
function WhoDoesWhat({ profile, planner, note }: { profile: ProfileChoice | undefined; planner: string; note?: string }) {
  const routing = profile?.routing
  const head = 'label-small text-muted-foreground'
  return (
    <Field>
      <span className="label-small text-muted-foreground">Who does what</span>
      {!routing && !planner ? null : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 rounded-small border border-rule px-2.5 py-2">
          <span />
          <span className={head}>Dwarf</span>
          <span className={head}>QA</span>
          <span className={head}>Planner</span>
          <span className="col-span-2">
            <Spec spec={planner} empty="the profile's" />
          </span>
          {TIERS.map((tier) => (
            <Fragment key={tier}>
              <span className={`${head} capitalize`}>{tier}</span>
              <span>
                <span className="sr-only">dwarf </span>
                <Spec spec={routing?.dwarf?.[tier]?.join(',')} />
              </span>
              <span>
                <span className="sr-only">QA </span>
                <Spec spec={routing?.qa?.[tier]?.join(',')} />
              </span>
            </Fragment>
          ))}
        </div>
      )}
      {!routing && !planner && !note && <FieldDescription>The profile you pick routes each task.</FieldDescription>}
      {note && <FieldDescription>{note}</FieldDescription>}
    </Field>
  )
}

// useRepos are the repositories runs worked in, the most recent first, and the draft's own.
function useRepos(current: string): { path: string; label: string }[] {
  const runs = useRuns()
  const latest = new Map<string, number>()
  for (const run of runs.value?.runs ?? []) {
    const path = repoOf(run)
    if (path) latest.set(path, Math.max(latest.get(path) ?? 0, run.updated ?? 0))
  }
  if (current && !latest.has(current)) latest.set(current, Infinity)
  const paths = [...latest.entries()].sort((a, b) => b[1] - a[1]).map(([path]) => path)
  const names = new Map<string, number>()
  for (const path of paths) names.set(repoName(path), (names.get(repoName(path)) ?? 0) + 1)
  return paths.map((path) => ({ path, label: (names.get(repoName(path)) ?? 0) > 1 ? path : repoName(path) }))
}
