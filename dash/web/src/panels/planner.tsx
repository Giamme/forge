// Planner (E13, board 4, bottom): what the planner reads, says and does while it plans a new run, read
// from its log the way the Session panel reads a dwarf's, and how the planning ended: the plan it wrote,
// or why there is none. The view follows the end of the log until the user scrolls up. When the
// planner's log holds nothing yet, forge's own lines about the planning show instead.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { LogRow } from '@/components/forge/log-row'
import { Spec } from '@/components/forge/spec'
import { Button } from '@/components/ui/button'
import { plannerLines, plannerOf, usePlan, type Plan } from '@/lib/plans'
import { duration, useNow } from '@/lib/time'
import { usePickedPlan } from '@/workbench/context'
import { Note } from './controls-parts'

export default function PlannerPanel() {
  const [key] = usePickedPlan()
  if (!key) return <Note>When you plan a goal, what the planner reads and decides shows here, as it works.</Note>
  return <PlannerView key={key} planKey={key} />
}

const HEADS: Record<Plan['state'], { lamp: LampState; word: string }> = {
  planning: { lamp: 'amber', word: 'Planning' },
  waiting: { lamp: 'green', word: 'Planned' },
  failed: { lamp: 'red', word: 'No plan' },
  stopped: { lamp: 'hollow-amber', word: 'Stopped' },
  unknown: { lamp: 'red', word: 'Cannot be read' },
  started: { lamp: 'green', word: 'Planned, and started' },
}

function PlannerView({ planKey }: { planKey: string }) {
  const live = usePlan(planKey)
  const plan = live.value
  if (live.error === 'not found') return <Note>This plan is gone: it was discarded, or its folder was removed.</Note>
  if (!plan) return <Note busy={live.loading}>{live.error ? `forge could not read the plan: ${live.error}.` : 'Reading the plan.'}</Note>
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Head plan={plan} />
      <PlannerLog plan={plan} />
    </div>
  )
}

function Head({ plan }: { plan: Plan }) {
  const planning = plan.state === 'planning'
  const now = useNow(planning ? 1000 : 60_000)
  const head = HEADS[plan.state]
  const started = plan.plan?.started
  const spec = plannerOf(plan)
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-rule px-3 py-1.5">
      <Lamp state={head.lamp} decorative />
      <span className="label-small text-ink-2">{head.word}</span>
      {planning && started ? <span className="mono-meta text-muted-foreground">{duration(now / 1000 - started)}</span> : null}
      <span className="flex-1" />
      {spec ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="mono-meta text-muted-foreground">planner</span>
          <Spec spec={spec} />
        </span>
      ) : null}
    </div>
  )
}

function PlannerLog({ plan }: { plan: Plan }) {
  const box = useRef<HTMLDivElement>(null)
  const planning = plan.state === 'planning'
  const lines = useMemo(() => plannerLines(plan), [plan])
  // Following the end: on until the user scrolls up, on again at the end or with the key.
  const [follow, setFollow] = useState(true)
  useLayoutEffect(() => {
    const element = box.current
    if (follow && element) element.scrollTop = element.scrollHeight
  }, [lines, follow])
  const scrolled = () => {
    const element = box.current
    if (element) setFollow(element.scrollHeight - element.scrollTop - element.clientHeight < 24)
  }
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={box}
        role="log"
        aria-label="The planner's log"
        tabIndex={0}
        data-glass=""
        onScroll={scrolled}
        className="min-h-0 flex-1 overflow-auto px-3.5 py-2.5 font-mono text-[12px] leading-[1.5] outline-none focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset"
      >
        {lines.map((line) => (
          <LogRow key={line.key} line={line} />
        ))}
        {lines.length === 0 && <p className="m-0 text-glass-dim">{planning ? 'Nothing logged yet: the planner has just started.' : 'The planner logged nothing.'}</p>}
        {planning && <span aria-hidden="true" className="mt-0.5 inline-block h-[14px] w-[7px] bg-glass-ink align-middle" />}
      </div>
      {planning && !follow && (
        <Button variant="outline" size="sm" className="absolute right-4 bottom-2" onClick={() => setFollow(true)}>
          Follow
        </Button>
      )}
    </div>
  )
}
