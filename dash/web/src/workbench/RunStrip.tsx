// The run page's strip (Z12, the Run board): the run's name and state, where it works, and the stage strip Goal,
// Plan, Approval, Work, Review, Shipped, of which a run of one task has four. It stands over the page's tabs, so it stays
// on screen whichever tab shows. A light passes along the bar of the stage that is at work, and the clock stands on a tile
// while the run works.
// Follow in Terminals shows the Terminals view that follows the run (Z22).
import { useEffect, type CSSProperties } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Lamp } from '@/components/forge/lamp'
import { useLanding } from '@/lib/acts'
import { useChain } from '@/lib/chain'
import { useChanges } from '@/lib/changes'
import { aboutRun } from '@/lib/extension-pieces'
import { reposText, working, type RunSummary } from '@/lib/forge'
import { useRun, useRuns, useSteady } from '@/lib/live'
import { findTask } from '@/lib/parts'
import { startedFrom } from '@/lib/run-repos'
import { runAge, runTitle } from '@/lib/runview'
import { SOLO_STAGES, soloStage } from '@/lib/solo'
import { STAGE_TITLES, STAGES, stageOf, type Stage, type StageOf } from '@/lib/stage'
import { mayWork, runLook } from '@/lib/status'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { FromChat, GoesOnFrom } from '@/panels/chain-parts'
import { NextToCome, RunNext } from '@/panels/run-next'
import { WorkClock } from '@/panels/run-parts'
import { useCommands } from './context'
import { useKeptHeight } from './kept-height'
import { PieceKeys, PieceMarks } from './Pieces'
import { StripToCome } from './StripToCome'
import { usePlaced } from './use-pieces'

export function RunStrip({ runKey: picked }: { runKey: string }) {
  // From one run to the next the strip changes when the panels under it do, all at once.
  const runKey = useSteady(picked, picked)
  const commands = useCommands()
  const runs = useRuns()
  const live = useRun(runKey)
  // The list's answer has what the strip needs; the run's own answer comes when the list has not.
  const detail = live.value
  const landing = useLanding(detail)
  const listed = runs.value?.runs.find((r) => r.key === runKey)
  // A run the list does not hold is newer than the list, or gone: its own answer says which.
  const gone = !listed && live.error === 'not found'
  useEffect(() => {
    if (gone) commands.runGone(runKey)
  }, [gone, commands, runKey])
  // The plan of a task that was split belongs on the page of its run, once that has its tasks.
  const parent = detail?.parent
  const above = useRun(parent?.key).value
  const whole = parent && above && findTask(above, parent.task)?.decomposition?.tasks ? parent : null
  const [wholeRun, wholeTask] = [whole?.key, whole?.task]
  useEffect(() => {
    if (wholeRun && wholeTask) commands.openWhole(wholeRun, wholeTask)
  }, [wholeRun, wholeTask, commands])
  const summary: RunSummary | undefined = listed ?? (detail ? { ...detail, final_review: detail.final_review?.published ? detail.final_review.verdict : null } : undefined)
  const { before } = useChain(summary)
  const now = useNow(30_000)
  const placed = usePlaced('run.header', summary ? aboutRun(summary) : null)
  const [kept, keep] = useKeptHeight(runKey)
  if (!summary) {
    const reading = runs.loading || live.loading
    return (
      <StripToCome slot="run-strip" reading={reading} words={reading ? 'Reading the run.' : 'forge does not list this run.'} height={reading ? kept : undefined}>
        <Stages />
        {reading && <NextToCome />}
      </StripToCome>
    )
  }
  // Work a person took in by hand is found when git is asked, which the page does while it shows (RunNext).
  const there = landing?.has ? landing.branch : landing?.remote?.branch
  const taken = there && !summary.landed ? { ...summary, landed: { branch: there, at: null } } : summary
  const look = runLook(taken)
  const solo = summary.kind === 'solo'
  const at = solo ? soloStage(summary, detail?.tasks[0], landing) : stageOf(taken, landing?.change?.files)
  const atWork = working(summary)
  // A run held by a person is still up. What they asked for stands in place of its state.
  const asked = detail?.scheduler?.live ? detail.scheduler : null
  const paused = !!asked?.drained && !summary.counts.RUNNING
  const word = asked?.stopping ? 'Stopping' : paused ? 'Paused' : look.word
  return (
    <section
      ref={keep}
      data-slot="run-strip"
      aria-label="This run"
      // The name is there before what comes next has been read: the strip keeps its height for that moment too.
      style={kept ? ({ '--kept': `${kept}px` } as CSSProperties) : undefined}
      className={cn('flex flex-col gap-3 px-4 pt-1 pb-3', kept && 'has-[[data-slot=next-to-come]]:h-(--kept) has-[[data-slot=next-to-come]]:overflow-hidden')}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Lamp of={runKey} state={look.lamp} label={look.word} className="ml-0.5" />
            <h1 className="m-0 min-w-0 truncate text-screen text-ink-strong" title={runTitle(summary)}>
              {runTitle(summary)}
            </h1>
            {/* The title gives way to what the extensions mark the run with, up to the larger part of the line. */}
            <PieceMarks placed={placed} className="-m-1 max-w-[60%] flex-none overflow-hidden p-1" />
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 pl-5 mono-meta text-muted-foreground">
            <span className="text-ink-2">{word}</span>
            <Places run={summary} />
            {summary.run_id && <span className="mono-code">{summary.run_id}</span>}
            {before && <GoesOnFrom run={before} />}
            <FromChat run={summary} />
          </div>
        </div>
        {atWork ? <WorkClock run={summary} className="px-2 py-0.5" /> : <span className="mono-meta text-muted-foreground">{runAge(summary, false, now)}</span>}
        <PieceKeys placed={placed} look="words" />
        {mayWork(summary) && (
          <Tip label="A Terminals view whose tiles are this run's tasks at work">
            <Button variant="outline" size="sm" onClick={() => commands.followRun(runKey, runTitle(summary))}>
              <Icon name="term" size={14} />
              Follow in Terminals
            </Button>
          </Tip>
        )}
      </div>
      <Stages key={runKey} run={runKey} stages={solo ? SOLO_STAGES : STAGES} at={at} atWork={atWork && !paused} />
      {/* A screen reader says it when the run asks something, stops or ends. */}
      <div aria-live="polite" className="empty:-mt-3">
        <RunNext key={runKey} runKey={runKey} expected={solo ? !summary.removed : !atWork && !summary.parent} />
      </div>
    </section>
  )
}

// Places is where a run works: its repository and the branch it started from, or each of several, with one branch for all
// where they share it.
function Places({ run }: { run: RunSummary }) {
  const one = startedFrom(run)
  if (!run.repos?.length || one) {
    return (
      <>
        <span>{reposText(run)}</span>
        {one && <span className="mono-code">{one}</span>}
      </>
    )
  }
  return run.repos.map(({ name, branch }) => (
    <span key={name}>
      {name} {branch && <span className="mono-code">{branch}</span>}
    </span>
  ))
}

// Stages is the way of a run in its steps, each with its bar: what is done, where it stands and what it says there. With
// no stage known the bars are there, unlit. Amber is for work alone: the bar of a stage where nothing is at work, since it
// waits, only says that the run is there. While one looks on, the bar of the stage it comes to fills, and once its work is
// in your branch a light passes along them all. They are equally wide, but where a run stands is always said whole: the
// others leave it the room, and in a narrow panel they do without their ticks, since a green bar says done.
function Stages({ run, stages = STAGES, at, atWork = false }: { run?: string; stages?: readonly Stage[]; at?: StageOf; atWork?: boolean }) {
  const here = at ? stages.indexOf(at.stage) : -1
  // Shipped is the end of the way: with nothing left to say of it, it is done.
  const whole = at?.stage === 'shipped' && !at.note
  const arrives = useChanges(run, whole ? 'whole' : 'under way') > 0 && whole
  return (
    <ol aria-label="Stages of this run" className="@container m-0 flex list-none gap-1.5 p-0">
      {stages.map((stage, i) => {
        const done = i < here || whole
        const current = i === here
        const color = done ? 'bg-lamp-green' : at?.alert ? 'bg-lamp-red' : atWork ? 'bg-lamp-amber' : 'bg-ink-2'
        return (
          <li key={stage} aria-current={current ? 'step' : undefined} className={cn('flex flex-1 flex-col gap-1.5', current ? 'min-w-max' : 'min-w-0')}>
            <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-rule-2 forced-colors:border">
              <span
                style={{ '--nth': i } as CSSProperties}
                className={cn(
                  'block size-full origin-left rounded-full transition-transform duration-(--fd-motion-slow)',
                  i <= here ? color : 'scale-x-0',
                  current && !done && !at?.alert && atWork && 'bar-live',
                  arrives && 'bar-arrives',
                )}
              />
            </span>
            <span className={cn('flex items-center gap-1.5 mono-meta whitespace-nowrap', current ? 'font-medium text-ink-strong' : done ? 'text-ink-2' : 'text-muted-foreground')}>
              <span className={current ? undefined : 'truncate'}>{STAGE_TITLES[stage]}</span>
              {done && <Icon name="check" size={12} className="text-lamp-green @max-[560px]:hidden" />}
              {current && at?.note && <span className={cn('font-normal', at.alert ? 'text-alert-ink' : 'text-muted-foreground')}>{at.note}</span>}
              {done && <span className="sr-only">, done</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
