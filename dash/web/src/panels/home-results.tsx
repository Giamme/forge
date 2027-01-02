// Recent results (Home): how the last runs ended. Closed, a lamp for each of them; open, each with its tasks, what the
// final review and the checks said, and when, then how many ended on each day of the last weeks.
import { Lamp } from '@/components/forge/lamp'
import { Strip } from '@/components/forge/strip'
import { Icon } from '@/components/icons'
import { Reading, Say } from '@/components/say'
import { reposText, type RunSummary } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { endingOf, reviewOf, verificationOf, type Verdict } from '@/lib/results'
import { runAge, runTitle, takenIn } from '@/lib/runview'
import { notIn, runLook, stripOf } from '@/lib/status'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { runHref } from '@/workbench/pages'
import { AddressLink, More, ROW } from './home-parts'
import { EndedTip, RunLine } from './home-run-tip'
import { Tipped, TipPart } from './home-tips'
import { Widget } from './home-widgets'
import { RunActivity } from './run-activity'

const RECENT = 6 // how many the card has; the Runs area has them all
const LAMPS = 8 // and how many lamps a tile has
const TIPPED = 5

export function ResultsWidget({ open }: { open: boolean }) {
  const list = useRuns().value?.runs
  const now = useNow(60_000)
  const runs = list?.filter((run) => endingOf(run)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
  const last = runs?.slice(0, LAMPS) ?? []
  const good = last.filter((run) => runLook(run).lamp === 'green').length
  const glance = last.length ? (
    <>
      <span className="inline-flex flex-none items-center gap-1" aria-hidden="true">
        {[...last].reverse().map((run) => (
          <Lamp key={run.key} state={runLook(run).lamp} decorative />
        ))}
      </span>
      <span className="truncate">{last.length === 1 ? runLook(last[0]).word : `${good} of ${last.length} went well`}</span>
    </>
  ) : (
    <span className="truncate text-muted-foreground">{runs ? 'No run has ended yet' : ''}</span>
  )
  const says = last.length ? (
    <TipPart title="How the last runs ended">
      {last.slice(0, TIPPED).map((run) => (
        <RunLine key={run.key} run={run} end={runAge(run, false, now)} />
      ))}
    </TipPart>
  ) : undefined
  return (
    <Widget id="results" name="Recent results" open={open} wide glance={glance} says={says} action={<More href="#/runs/all">All runs</More>}>
      {!runs?.length ? (
        runs ? <Say>No run has ended yet.</Say> : <Reading what="the runs" />
      ) : (
        <>
          <ul className="m-0 grid list-none grid-cols-1 p-1.5 @[760px]/section:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto_auto] @[760px]/section:gap-x-5">
            {runs.slice(0, RECENT).map((run) => (
              <Tipped
                key={run.key}
                beside
                says={<EndedTip run={run} />}
                render={<li className="group/result relative @[760px]/section:col-span-full @[760px]/section:grid @[760px]/section:grid-cols-subgrid" />}
              >
                <ResultLink run={run} now={now} />
                <AddressLink
                  href={runHref(run.key, null, 'changes')}
                  className="absolute right-2 bottom-1.5 inline-flex h-6 items-center gap-1 rounded-small border border-rule-2 bg-key px-1.5 text-[12px] text-ink-2 opacity-0 group-hover/result:opacity-100 hover:bg-key-hover hover:text-ink-strong hover:no-underline focus-visible:opacity-100 @[760px]/section:inset-y-0 @[760px]/section:my-auto"
                >
                  <Icon name="kit:file-diff" size={13} />
                  <span>
                    Changes <span className="sr-only">of {runTitle(run)}</span>
                  </span>
                </AddressLink>
              </Tipped>
            ))}
          </ul>
          <RunActivity runs={runs} now={now} className="border-t border-rule" />
        </>
      )}
    </Widget>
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
      className={cn(ROW, 'grid grid-cols-1 items-center gap-y-1 px-2 py-2 @[760px]/section:col-span-full @[760px]/section:grid-cols-subgrid @[760px]/section:py-1.5')}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Lamp state={look.lamp} label={look.word} />
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{runTitle(run)}</span>
      </span>
      {/* Under the title in a narrow feed; the row's other columns in a wide one. */}
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pl-[17px] @[760px]/section:contents">
        <Strip tasks={stripOf(run)} wrap />
        <span className="min-w-0 truncate mono-meta text-muted-foreground">{reposText(run)}</span>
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
