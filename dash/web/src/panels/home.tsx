// Home (Z11, the Main board): one feed, no sidebar. The composer of the next run, what waits for you, and
// how the last runs ended; beside them the runs at work with what each agent does now, how the runs of the
// last weeks ended, and the cards of the registry (workbench/home-cards.ts). Every item is a link to its
// address. With no run yet, the feed shows three ways to start and how a run goes. The composer is there at
// once; the rest comes together, as high as it stays.
import { useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Strip } from '@/components/forge/strip'
import { Icon, type IconName } from '@/components/icons'
import { Reading, Say } from '@/components/say'
import { repoName, repoOf, type RunSummary } from '@/lib/forge'
import { useRunsRead } from '@/lib/live'
import { inAll, type Need } from '@/lib/needs'
import { useUnlistedPlans } from '@/lib/plans'
import { useProjects } from '@/lib/projects'
import { endingOf, reviewOf, verificationOf, type Verdict } from '@/lib/results'
import { runAge, runTitle, takenIn } from '@/lib/runview'
import { useSettled } from '@/lib/settled'
import { notIn, runLook, runState, stripOf } from '@/lib/status'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { registerHomeCard, useHomeCards } from '@/workbench/home-cards'
import { runHref } from '@/workbench/pages'
import { FirstRun } from './first-run'
import { HarnessesCard, ProjectsCard } from './home-cards'
import { AddressLink, More, ROW, Section } from './home-parts'
import { AtWork, DETAILED } from './home-work'
import { NeedKinds, NeedsYouList } from './needs-you'
import { NextRunComposer } from './next-run'
import { RunActivity } from './run-activity'
import { RunPath } from './run-path'
import { useNeeds, type Needs } from './use-needs'

// How many recent results the feed lists; the Runs area has them all.
const RECENT = 6

const newest = (a: RunSummary, b: RunSummary) => (b.updated ?? 0) - (a.updated ?? 0)

export default function HomePanel() {
  const needs = useNeeds()
  const now = useNow(60_000)
  const cards = useHomeCards()
  const list = needs.runs
  // Plans being made: forge works on them, and its run list does not hold them yet.
  const planning = useUnlistedPlans().filter((plan) => plan.state === 'planning')
  const none = !!list && list.length === 0 && planning.length === 0
  const working = (list ?? []).filter((run) => runState(run) === 'running').sort(newest)
  const ended = (list ?? []).filter((run) => endingOf(run)).sort(newest)
  const [projects] = useProjects()
  const workRead = useRunsRead(working.slice(0, DETAILED).map((run) => run.key))
  const settled = useSettled(needs.ready && workRead && !projects.loading)
  return (
    // The pixel at the right is for WebKit: it cuts what scrolls at a whole dot of the screen, and at some widths of the
    // window that took the line at the right edge of each sheet with it.
    <div data-slot="home" className="@container/home h-full min-h-0 overflow-auto pe-px">
      <div className="grid grid-cols-1 items-start gap-1.5 @[900px]/home:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
        <div className="flex min-w-0 flex-col gap-1.5">
          <section aria-label="Start a run" className="flex-none">
            <NextRunComposer label="Goal for a new run" placeholder="What should Forge build? A sentence, or a short spec." />
          </section>
          {!settled ? (
            <Reading what="the runs" className="px-3.5" />
          ) : none ? (
            <>
              <WaysToStart />
              <FirstRun />
            </>
          ) : (
            // On a large screen the two stand side by side, so that a title and what is said of it stay close.
            <div className="grid min-w-0 grid-cols-1 items-start gap-1.5 @[1800px]/home:grid-cols-2">
              <NeedsYou needs={needs} />
              <Results runs={list && ended} now={now} />
            </div>
          )}
        </div>
        {settled && (
          <div className="flex min-w-0 flex-col gap-1.5">
            {none ? (
              <Section title="How a run goes">
                <RunPath className="px-3 py-3" />
              </Section>
            ) : (
              <>
                <AtWork runs={working} plans={planning} loading={!list} now={now} />
                {ended.length > 0 && (
                  <Section title="How runs ended" action={<span className="px-1 text-[12px] text-muted-foreground">Last 4 weeks</span>}>
                    <RunActivity runs={ended} now={now} />
                  </Section>
                )}
              </>
            )}
            {cards.map(({ id, Card }) => (
              <Card key={id} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// NeedsYou is what waits for you, with how much of it and which kind to show.
function NeedsYou({ needs }: { needs: Needs }) {
  const [only, setOnly] = useState<Need | null>(null)
  return (
    <Section title="Needs you" count={needs.runs ? inAll(needs.counts) : undefined} action={<NeedKinds counts={needs.counts} value={only} onChange={setOnly} />}>
      <div data-slot="needs-you">
        <NeedsYouList needs={needs} only={only} />
      </div>
    </Section>
  )
}

// Results is how the last runs ended: each with its tasks, what the final review and the checks said, and
// when. In a wide feed the facts stand in columns.
function Results({ runs, now }: { runs: RunSummary[] | undefined; now: number }) {
  return (
    <Section title="Recent results" action={<More href="#/runs/all">All runs</More>}>
      {!runs?.length ? (
        runs ? <Say>No run has ended yet.</Say> : <Reading what="the runs" />
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 p-1.5 @[760px]/section:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto_auto] @[760px]/section:gap-x-5">
          {runs.slice(0, RECENT).map((run) => (
            <li key={run.key} className="group/result relative @[760px]/section:col-span-full @[760px]/section:grid @[760px]/section:grid-cols-subgrid">
              <ResultLink run={run} now={now} />
              <AddressLink
                href={runHref(run.key, null, 'changes')}
                title="See what changed"
                className="absolute right-2 bottom-1.5 inline-flex h-6 items-center gap-1 rounded-small border border-rule-2 bg-key px-1.5 text-[12px] text-ink-2 opacity-0 group-hover/result:opacity-100 hover:bg-key-hover hover:text-ink-strong hover:no-underline focus-visible:opacity-100 @[760px]/section:inset-y-0 @[760px]/section:my-auto"
              >
                <Icon name="kit:file-diff" size={13} />
                <span>
                  Changes <span className="sr-only">of {runTitle(run)}</span>
                </span>
              </AddressLink>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function ResultLink({ run, now }: { run: RunSummary; now: number }) {
  const store = useCommands()
  const look = runLook(run)
  // Where its work is, or did not get, says more than what the checks said before.
  const out = notIn(run)
  const where = takenIn(run) ?? out?.word
  return (
    <AddressLink
      href={runHref(run.key)}
      onOpen={() => store.openRun(run.key)}
      title={runTitle(run)}
      className={cn(ROW, 'grid grid-cols-1 items-center gap-y-1 px-2 py-2 @[760px]/section:col-span-full @[760px]/section:grid-cols-subgrid @[760px]/section:py-1.5')}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Lamp state={look.lamp} label={look.word} />
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{runTitle(run)}</span>
      </span>
      {/* Under the title in a narrow feed; the row's other columns in a wide one. */}
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pl-[17px] @[760px]/section:contents">
        <Strip tasks={stripOf(run)} wrap />
        <span className="min-w-0 truncate mono-meta text-muted-foreground">{repoName(repoOf(run))}</span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 @[760px]/section:contents">
          <VerdictWords verdict={reviewOf(run)} />
          {where ? (
            <span className={cn('max-w-[24ch] truncate text-[12px]', out?.lamp === 'red' ? 'text-alert-ink' : 'text-ink-2')} title={where}>
              {where}
            </span>
          ) : (
            <VerdictWords verdict={verificationOf(run)} />
          )}
        </span>
        {/* Its column has room for the key that comes in its place. */}
        <span className="ml-auto text-right mono-meta whitespace-nowrap text-muted-foreground group-hover/result:invisible @[760px]/section:min-w-16">{runAge(run, false, now)}</span>
      </span>
    </AddressLink>
  )
}

function VerdictWords({ verdict }: { verdict: Verdict | null }) {
  // A verdict that is missing keeps its column in a wide feed, so that the others stand under each other.
  if (!verdict) return <span className="hidden @[760px]/section:block" />
  return <span className={cn('text-[12px] whitespace-nowrap', verdict.alert ? 'text-alert-ink' : 'text-ink-2')}>{verdict.text}</span>
}

// WaysToStart is the feed with no run yet: three ways to start one.
const WAYS: { href: string; icon: IconName; title: string; text: string }[] = [
  { href: '#/new/describe', icon: 'plus', title: 'Describe a goal', text: 'Write what the run should do; forge plans it and waits for your approval.' },
  { href: '#/new/chat', icon: 'chat', title: 'Talk it over first', text: 'A model reads the repository with you and drafts the goal when you are ready.' },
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

// The app's own cards, after any that wants to come first.
registerHomeCard({ id: 'projects', order: 100, Card: ProjectsCard })
registerHomeCard({ id: 'harnesses', order: 110, Card: HarnessesCard })
