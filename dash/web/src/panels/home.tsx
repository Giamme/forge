// Home (Z11, the Main board): one feed, no sidebar. A short composer for the next run's goal and the
// project it is in, what waits for the user, the runs at work and the recent results, and the cards of
// the registry (workbench/home-cards.ts). Every item is a link to its address. With no run yet, the
// feed shows three ways to start.
import type { FormEvent, MouseEvent, ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Strip } from '@/components/forge/strip'
import { Icon, type IconName } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { repoName, repoOf, waitingOnYou, waitsForApproval, type RunSummary } from '@/lib/forge'
import { PICKED_KEY, useHarnessUpdates } from '@/lib/harnesses'
import { useKept } from '@/lib/kept'
import { usePref } from '@/lib/prefs'
import { useAppStatus, useRuns } from '@/lib/live'
import { PLAN_LOOKS, planHref, planTitle, useDraft, useUnlistedPlans, type Plan } from '@/lib/plans'
import { runAge, runTag, runTitle } from '@/lib/runview'
import { RUN_STATES, runState, stripOf } from '@/lib/status'
import { span, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { registerHomeCard, useHomeCards } from '@/workbench/home-cards'
import { runHref } from '@/workbench/pages'
import type { WorkbenchStore } from '@/workbench/store'
import { RepoChip } from './chat-parts'
import NeedsYouPanel from './needs-you'

// How many recent results the feed lists; the Runs area has them all.
const RECENT = 5

export default function HomePanel() {
  const runs = useRuns()
  const now = useNow(60_000)
  const cards = useHomeCards()
  const list = runs.value?.runs
  // Plans being made: forge works on them, and its run list does not hold them yet.
  const planning = useUnlistedPlans().filter((plan) => plan.state === 'planning')
  const none = !!list && list.length === 0 && planning.length === 0
  const waiting = (list ?? []).reduce((sum, run) => sum + waitingOnYou(run) + (waitsForApproval(run, now / 1000) ? 1 : 0), 0)
  const working = (list ?? []).filter((run) => runState(run) === 'running').sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
  const recent = (list ?? [])
    .filter((run) => ['finished', 'failed', 'stopped'].includes(runState(run)))
    .sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
    .slice(0, RECENT)
  return (
    <div data-slot="home" className="h-full min-h-0 overflow-auto p-1.5">
      <div className="flex flex-wrap content-start items-start gap-1.5">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-1.5">
          <Composer />
          {none ? (
            <WaysToStart />
          ) : (
            <Section title="Needs you" count={list ? waiting : undefined}>
              <NeedsYouPanel />
            </Section>
          )}
        </div>
        {!none && (
          <div className="flex max-w-[440px] min-w-0 flex-[1_1_340px] flex-col gap-1.5">
            <Section title="At work" count={list ? planning.length + working.length : undefined} action={<AddressLink href="#/runs/all" className="text-[12px] text-ink-2">All runs</AddressLink>}>
              <RunLinks runs={working} plans={planning} now={now} empty={list ? 'No run is at work.' : "Reading forge's runs."} />
            </Section>
            <Section title="Recent results">
              <RunLinks runs={recent} now={now} empty={list ? 'No run has ended yet.' : "Reading forge's runs."} />
            </Section>
            {cards.map(({ id, Card }) => (
              <Card key={id} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Section is one block of the feed, with its heading, a count and a key on the right.
export function Section({ title, count, action, children }: { title: string; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex-none overflow-hidden rounded-panel border border-rule bg-module">
      <header className="flex min-h-9 items-center gap-2 border-b border-rule pr-2 pl-3">
        <h2 className="m-0 text-[13px] font-semibold text-ink-strong">{title}</h2>
        {count !== undefined && (
          <span data-glass="" className="rounded-small px-2 font-mono text-[12px]">
            {count}
          </span>
        )}
        <span className="flex-1" />
        {action}
      </header>
      {children}
    </section>
  )
}

// AddressLink is a link to an address of the app: a plain click goes there, a modified one is the
// browser's (a new tab).
export function AddressLink({ href, onOpen, className, children, ...props }: { href: string; onOpen?: () => void; className?: string; children: ReactNode; title?: string }) {
  const store = useCommands()
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (onOpen) onOpen()
    else store.go(href)
  }
  return (
    <a href={href} onClick={click} className={cn('no-underline hover:text-ink-strong hover:underline', className)} {...props}>
      {children}
    </a>
  )
}

// Composer is the goal of the next run and the project it is in. Start goes to New run with the goal
// written in, where it is planned or talked over.
function Composer() {
  const store = useCommands()
  const [draft, change] = useDraft()
  const status = useAppStatus()
  const [goal, setGoal] = useKept('home.goal', '')
  const readOnly = status?.read_only ?? false
  const start = (event: FormEvent) => {
    event.preventDefault()
    if (goal.trim()) change({ goal: goal.trim() })
    setGoal('')
    store.go('#/new/describe')
  }
  return (
    <section aria-label="Start a run" className="flex-none rounded-panel border border-rule bg-module">
      <form onSubmit={start} className="flex flex-wrap items-center gap-2 px-3.5 py-3">
        <Input
          aria-label="Goal for a new run"
          placeholder={readOnly ? 'The app is read-only: turn it off in Settings to start a run.' : 'What should Forge build?'}
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          disabled={readOnly}
          className="h-10 min-w-0 flex-[1_1_300px] text-[15px]"
        />
        <Button type="submit" disabled={readOnly} className="h-10 px-4">
          Start
          <Icon name="arrow" size={14} />
        </Button>
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="label-small text-muted-foreground">In</span>
          <RepoChip repo={draft.repo} onPick={(repo) => change({ repo })} />
        </div>
      </form>
    </section>
  )
}

// RunLinks lists runs, each a link to its page, after the plans being made.
function RunLinks({ runs, plans = [], now, empty }: { runs: RunSummary[]; plans?: Plan[]; now: number; empty: string }) {
  const store = useCommands()
  if (!runs.length && !plans.length) return <p className="m-0 px-3 py-3 text-[13px] text-muted-foreground">{empty}</p>
  return (
    <ul className="m-0 flex list-none flex-col p-1.5">
      {plans.map((plan) => (
        <li key={plan.key}>
          <PlanLink plan={plan} now={now} />
        </li>
      ))}
      {runs.map((run) => (
        <li key={run.key}>
          <RunLink run={run} now={now} store={store} />
        </li>
      ))}
    </ul>
  )
}

// PlanLink is a plan being made, a link to New run where it is followed and approved.
function PlanLink({ plan, now }: { plan: Plan; now: number }) {
  const look = PLAN_LOOKS[plan.state]
  return (
    <AddressLink href={planHref(plan.key)} className="flex flex-col gap-1 rounded-small px-2 py-1.5 text-ink hover:bg-key-hover hover:no-underline" title={planTitle(plan)}>
      <span className="flex min-w-0 items-center gap-2">
        <Lamp state={look.lamp} label={look.word} />
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{planTitle(plan)}</span>
      </span>
      <span className="flex min-w-0 items-center gap-2.5 pl-[17px]">
        <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground">{plan.repo ? repoName(plan.repo) : ''}</span>
        <span className="label-small whitespace-nowrap text-ink-2">Being planned</span>
        {plan.made ? <span className="mono-meta whitespace-nowrap text-muted-foreground">{span(Math.max(0, now / 1000 - plan.made))}</span> : null}
      </span>
    </AddressLink>
  )
}

function RunLink({ run, now, store }: { run: RunSummary; now: number; store: WorkbenchStore }) {
  const state = runState(run)
  const look = RUN_STATES[state]
  const tag = runTag(run)
  return (
    <AddressLink
      href={runHref(run.key)}
      onOpen={() => store.openRun(run.key)}
      className="flex flex-col gap-1 rounded-small px-2 py-1.5 text-ink hover:bg-key-hover hover:no-underline"
      title={runTitle(run)}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Lamp state={look.lamp} label={look.word} />
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{runTitle(run)}</span>
      </span>
      <span className="flex min-w-0 items-center gap-2.5 pl-[17px]">
        <Strip tasks={stripOf(run)} wrap />
        <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground">{repoName(repoOf(run))}</span>
        {tag && <span className={cn('label-small whitespace-nowrap', tag.alert ? 'text-alert-ink' : 'text-ink-2')}>{tag.text}</span>}
        <span className="mono-meta whitespace-nowrap text-muted-foreground">{runAge(run, state === 'running', now)}</span>
      </span>
    </AddressLink>
  )
}

// WaysToStart is the feed with no run yet: three ways to start one.
const WAYS: { href: string; icon: IconName; title: string; text: string }[] = [
  { href: '#/new/describe', icon: 'plus', title: 'Describe a goal', text: 'Write what the run should do; forge plans it and waits for your approval.' },
  { href: '#/new/chat', icon: 'chat', title: 'Talk it through first', text: 'A model reads the repository with you and drafts the goal when you are ready.' },
  { href: '#/terminals', icon: 'term', title: 'From your agent', text: 'In a terminal, your agent starts one with forge run. It shows here as it works.' },
]

function WaysToStart() {
  return (
    <Section title="No runs yet">
      <ul aria-label="Ways to start" className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-1.5 p-1.5">
        {WAYS.map((way) => (
          <li key={way.href}>
            <AddressLink href={way.href} className="flex h-full flex-col gap-1 rounded-small border border-rule-2 bg-module-2 px-3 py-2.5 text-ink hover:bg-key-hover hover:no-underline">
              <span className="flex items-center gap-2 text-[14px] font-semibold text-ink-strong">
                <Icon name={way.icon} size={15} />
                {way.title}
              </span>
              <span className="text-[13px] leading-5 text-ink-2">{way.text}</span>
            </AddressLink>
          </li>
        ))}
      </ul>
    </Section>
  )
}

// The app's own card: harness updates that are ready, each linking to its harness.
function UpdatesCard() {
  const store = useCommands()
  const [, pick] = usePref<string | null>(PICKED_KEY, null, isPicked)
  const ready = useHarnessUpdates()
  if (!ready.length) return null
  return (
    <Section title="Updates" count={ready.length}>
      <ul className="m-0 flex list-none flex-col p-1.5">
        {ready.map((h) => (
          <li key={h.id}>
            <AddressLink
              href="#/library/harnesses/installed"
              onOpen={() => {
                pick(h.id)
                store.go('#/library/harnesses/installed')
              }}
              className="flex items-center gap-2 rounded-small px-2 py-1.5 text-[13px] text-ink hover:bg-key-hover hover:no-underline">
              <Lamp state="hollow-green" decorative />
              <span className="min-w-0 flex-1 truncate">
                <span className="font-semibold text-ink-strong">
                  {h.id} {h.version}
                </span>{' '}
                is out
              </span>
              <span className="text-[12px] text-ink-2">Update</span>
            </AddressLink>
          </li>
        ))}
      </ul>
    </Section>
  )
}

const isPicked = (value: unknown): value is string | null => value === null || typeof value === 'string'

registerHomeCard({ id: 'updates', order: 100, Card: UpdatesCard })
