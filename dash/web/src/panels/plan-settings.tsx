// Plan settings (E13, board 4, right): how forge plans the next run, and how it runs it: the profile and who
// does what in it, the planner, how far to decompose, how much at once. The goal itself is written on
// Describe. Beside a plan that waits, it also holds what can change before the plan starts, the models of
// its tasks by difficulty, and Plan again: a new plan from the same goal with these settings, the first one
// kept until it is discarded. Where no plan came of a goal, the plan's own page has that key.
import { Fragment, useId, type ReactNode } from 'react'
import { Spec } from '@/components/forge/spec'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { FieldDescription } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { talkPlace, useDesk, useDeskChat } from '@/lib/chat-desk'
import { alsoIn, useChatModels } from '@/lib/chats'
import { TIER_NAME, TIERS, useControls } from '@/lib/controls'
import { DEFAULT_DRAFT, gateOf, placesOf, useDraft, usePlan, useProfiles, type Draft, type Level, type Plan, type ProfileChoice } from '@/lib/plans'
import { useSettled } from '@/lib/settled'
import { cn } from '@/lib/utils'
import { useAddress, usePickedPlan } from '@/workbench/context'
import { SpecField } from './chat-parts'
import { Setting } from './library-parts'
import { PlanModels } from './plan-models'
import { usePlanOnce } from './use-next-run'

export default function PlanSettingsPanel() {
  const [key] = usePickedPlan()
  const also = useAlsoInChat()
  return (
    <div data-slot="plan-settings" className="flex h-full min-h-0 flex-col">
      {key ? <BesidePlan key={key} planKey={key} /> : <Settings also={also} />}
    </div>
  )
}

// useAlsoInChat are the further repositories of the chat that is open, for the goal that comes of it is about them all; undefined
// where none is.
function useAlsoInChat(): readonly string[] | undefined {
  const { path, query } = useAddress()
  const key = path[0] === 'new' && path[1] === 'chat' ? (query.chat ?? null) : null
  const desk = useDesk(talkPlace(key ?? ''))
  const { chat } = useDeskChat(desk, key)
  return chat ? (desk.also ?? alsoIn(chat)) : undefined
}

function BesidePlan({ planKey }: { planKey: string }) {
  const read = usePlan(planKey)
  const gone = read.error === 'not found' // discarded, here or in another window
  const plan = gone ? undefined : read.value
  const waiting = plan?.state === 'waiting'
  // The models of a plan that waits come in with the words around them: a moment later they would push the settings away
  // from under the pointer. Until then the panel says what it said while the plan was made.
  const { run, controls } = useControls(waiting ? planKey : null)
  const waits = useSettled(!!controls.value, waiting)
  const known = useSettled(!!read.error || (!!plan && waits === waiting))
  // One that is being made can be planned again once it is there, one that started is a run, and one that is gone is
  // nothing any more: what changes here then is for another goal.
  const next = gone || plan?.state === 'planning' || plan?.state === 'started' || waits !== waiting
  if (!known) return null
  return (
    <>
      <Settings
        title={next ? 'For your next plan' : 'To plan it again'}
        stage={!next && !!plan?.follows?.stage}
        also={!next && plan ? placesOf(plan).also : undefined}
        before={waits ? <PlanModels planKey={planKey} /> : undefined}
      />
      {waits && plan && <PlanAgain plan={plan} request={run.value?.request} />}
    </>
  )
}

function PlanAgain({ plan, request }: { plan: Plan; request?: string | null }) {
  const planOnce = usePlanOnce(plan, request)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-rule px-3 py-2.5">
      <Button variant="outline" disabled={!planOnce} onClick={() => planOnce?.({ again: true })}>
        Plan again
        <Icon name="arrow" size={13} />
      </Button>
      <span className="min-w-0 flex-[1_1_140px] text-[12px] text-muted-foreground">The same goal, with these settings. This plan stays.</span>
    </div>
  )
}

const LEVELS: { value: Level; label: string }[] = [
  { value: '', label: 'As the planner sees fit' },
  { value: 'low', label: 'Low: 2 to 3 tasks' },
  { value: 'medium', label: 'Medium: 4 to 6 tasks' },
  { value: 'high', label: 'High: 7 to 12 tasks' },
]

const GATES: { value: Draft['gate']; label: string }[] = [
  { value: 'auto', label: 'Only for a very long goal' },
  { value: 'always', label: 'Always' },
  { value: 'never', label: 'Never, as one task' },
]

interface SettingsProps {
  title?: string
  stage?: boolean // what is planned again is a stage of a larger goal: its models are those of the run before it
  also?: readonly string[] // the further repositories of what is planned again, or talked over; else those of the goal that is written
  before?: ReactNode
}

function Settings({ title, stage = false, also, before }: SettingsProps) {
  const [draft, change] = useDraft()
  const several = (also ?? draft.also).length > 0
  const profiles = useProfiles()
  const { models } = useChatModels()
  const id = useId()
  // A plan is what gets split: picking how finely asks for one, and doing without one leaves nothing to split. A stage of a
  // larger goal has no such choice.
  const pickLevel = (level: Level) => change(stage ? { level } : { level, gate: level ? 'always' : draft.gate })
  const pickGate = (gate: Draft['gate']) => change({ gate, level: gate === 'always' ? draft.level : '' })
  const profile = chosenProfile(profiles.value, draft.profile)
  const standard = profile?.routing?.planner ?? ''
  // No profile picked, none is the default, and forge routes no models of its own: say so before forge
  // stops at a plan whose tasks have no dwarf.
  const unrouted = profiles.value !== undefined && !profile && !profiles.routed
  const note = profiles.error
    ? "forge's profiles could not be read: the plan uses the profile you pick."
    : !draft.profile && profiles.stops
      ? profiles.stops
      : unrouted
        ? 'No profile is the default: pick one, or forge stops before the plan’s table.'
        : undefined
  return (
    <div className="min-h-0 flex-1 overflow-auto" data-scroll-key="plan-settings">
      {before}
      <form aria-label="Plan settings" onSubmit={(event) => event.preventDefault()} className="flex flex-col">
        <div className="flex flex-col gap-2.5 px-3 py-3">
          {title && <h3 className="m-0 mb-0.5 text-item text-ink-strong">{title}</h3>}
          {stage ? (
            <p className="m-0 text-body text-ink-2">Its models are those of the run before it. What you pick here is used in their place.</p>
          ) : (
            <>
              <Setting label="Profile" htmlFor={`${id}-profile`}>
                <NativeSelect id={`${id}-profile`} wide value={draft.profile} onChange={(event) => change({ profile: event.target.value })}>
                  <NativeSelectOption value="">{defaultLabel(profiles.value, profiles.routed)}</NativeSelectOption>
                  {(profiles.value ?? []).map((p) => (
                    <NativeSelectOption key={p.name} value={p.name} disabled={p.odd}>
                      {p.odd ? `${p.name} (cannot be used)` : p.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Setting>
              {note && <FieldDescription className="pl-[100px]">{note}</FieldDescription>}
            </>
          )}
          <Setting label="Planner" htmlFor={`${id}-planner`}>
            <SpecField
              id={`${id}-planner`}
              label="Planner"
              value={draft.planner}
              standard={stage ? '' : standard}
              whose={stage ? 'the same as before' : undefined}
              models={models}
              onPick={(planner) => change({ planner })}
            />
          </Setting>
          <Setting label="Split" htmlFor={`${id}-level`}>
            <NativeSelect id={`${id}-level`} wide value={draft.level} onChange={(event) => pickLevel(event.target.value as Level)}>
              {LEVELS.map((l) => (
                <NativeSelectOption key={l.value} value={l.value}>
                  {l.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Setting>
          {!stage && (
            <Setting label="Make a plan" htmlFor={`${id}-gate`}>
              <NativeSelect
                id={`${id}-gate`}
                wide
                disabled={several}
                aria-describedby={several ? `${id}-gate-why` : undefined}
                value={several ? 'always' : gateOf({ ...draft, also: [] })}
                onChange={(event) => pickGate(event.target.value as Draft['gate'])}
              >
                {GATES.map((g) => (
                  <NativeSelectOption key={g.value} value={g.value}>
                    {g.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Setting>
          )}
          {!stage && several && (
            <FieldDescription id={`${id}-gate-why`} className="pl-[100px]">
              Each task changes one repository, so a goal for several is always split.
            </FieldDescription>
          )}
        </div>
        {!stage && <WhoDoesWhat routing={profile?.routing} repairs={!!profile?.repairs} reading={!profiles.value && !profiles.error} />}
        <section aria-label="While it runs" className="flex flex-col gap-2.5 border-t border-rule px-3 py-3">
          <h3 className="m-0 mb-0.5 text-item text-ink-strong">While it runs</h3>
          <Setting label="Tasks at once" htmlFor={`${id}-parallel`}>
            <Input
              id={`${id}-parallel`}
              type="number"
              min={1}
              max={64}
              className="w-[72px] font-mono"
              value={draft.parallel}
              onChange={(event) => change({ parallel: clamp(event.target.valueAsNumber, 1, 64, draft.parallel) })}
            />
          </Setting>
          <Setting label="Time limit" htmlFor={`${id}-timeout`}>
            <Input
              id={`${id}-timeout`}
              type="number"
              min={1}
              max={1440}
              className="w-[72px] font-mono"
              value={Math.round(draft.timeout / 6) / 10}
              onChange={(event) => change({ timeout: clamp(event.target.valueAsNumber * 60, 60, 86400, draft.timeout) })}
            />
            <span className="min-w-0 text-[12px] text-muted-foreground">minutes a model call{draft.timeout === DEFAULT_DRAFT.timeout ? ', forge’s default' : ''}</span>
          </Setting>
        </section>
      </form>
    </div>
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

function defaultLabel(profiles: ProfileChoice[] | undefined, routed: boolean): string {
  const named = profiles?.find((p) => p.default)?.name
  if (named) return `Default (${named})`
  if (profiles === undefined) return 'Default'
  return routed ? 'None: forge config routes the models' : 'Pick a profile'
}

// WhoDoesWhat is the chosen profile's routing: the dwarf and the QA of each difficulty. It has its place while forge
// says the profiles.
function WhoDoesWhat({ routing, repairs, reading }: { routing: ProfileChoice['routing']; repairs: boolean; reading: boolean }) {
  const head = 'text-[12px] text-muted-foreground'
  if (!routing && !reading) return null
  const who = (specs: string[] | undefined) => <Spec spec={specs?.join(',')} empty={reading ? '' : undefined} />
  return (
    <section aria-label="Who does what" aria-busy={reading || undefined} className="flex flex-col gap-2.5 border-t border-rule px-3 py-3">
      <h3 className="m-0 flex items-baseline justify-between gap-2 text-item text-ink-strong">
        Who does what
        <a href="#/library/models/profiles" className="text-[12px] font-normal text-ink-2 no-underline hover:text-ink-strong hover:underline">
          Change the profile
        </a>
      </h3>
      <div className="grid grid-cols-[56px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-2.5 gap-y-2">
        <span className={head}>Difficulty</span>
        <span className={head}>Dwarf</span>
        <span className={head}>Reviewer</span>
        {TIERS.map((tier) => (
          <Fragment key={tier}>
            <span className="text-[13px] leading-5 text-ink-2">{TIER_NAME[tier]}</span>
            <span>
              <span className="sr-only">dwarf </span>
              {who(routing?.dwarf?.[tier])}
            </span>
            <span>
              <span className="sr-only">reviewer </span>
              {who(routing?.qa?.[tier])}
            </span>
          </Fragment>
        ))}
      </div>
      {repairs && <p className={cn(head, 'm-0')}>The reviewer repairs small findings itself.</p>}
    </section>
  )
}
