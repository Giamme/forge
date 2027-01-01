// Needs you (Home): what waits for you, with how much of it. Closed, how much of each kind; open, the list with its keys.
import { useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import type { LampState } from '@/components/forge/states'
import { reposText, type RunSummary } from '@/lib/forge'
import { inAll, itemsOf, NEEDS, useAside, waitsOnYou, type Need } from '@/lib/needs'
import { planTitle, placesText } from '@/lib/plans'
import { runAge, runTitle } from '@/lib/runview'
import { runLook, statusesOf } from '@/lib/status'
import { useNow } from '@/lib/time'
import { counted } from '@/lib/words'
import { TipLine, TipPart } from './home-tips'
import { Widget } from './home-widgets'
import { NeedKinds, NeedsYouList } from './needs-you'
import { useNeeds } from './use-needs'

const ONE: Record<Need, string> = { question: 'question', decision: 'decision', step: 'step', stopped: 'stopped run', plan: 'plan' }
const LAMP: Record<Need, LampState> = { question: 'hollow-red', decision: 'hollow-red', step: 'hollow-red', stopped: 'red', plan: 'hollow-red' }
const TIPPED = 4

export function NeedsWidget({ open }: { open: boolean }) {
  const needs = useNeeds()
  const now = useNow(60_000)
  const [aside] = useAside()
  const [only, setOnly] = useState<Need | null>(null)
  const all = inAll(needs.counts)
  const glance = all ? (
    NEEDS.filter(({ need }) => needs.counts[need] > 0).map(({ need }) => (
      <span key={need} className="inline-flex flex-none items-center gap-1.5 text-ink">
        <Lamp state={LAMP[need]} decorative />
        {counted(needs.counts[need], ONE[need])}
      </span>
    ))
  ) : (
    <span className="truncate text-muted-foreground">{needs.runs ? 'Nothing waits for you' : ''}</span>
  )
  const { waiting, stopped, failed, plans } = itemsOf(needs.runs ?? [], now / 1000, aside, needs.failed)
  const where = (run: RunSummary) => [reposText(run), runAge(run, false, now)].filter(Boolean).join(', ')
  const says = all ? (
    <>
      {waiting.slice(0, TIPPED).map((run) => (
        <TipPart key={run.key} title={runTitle(run)} where={where(run)}>
          {statusesOf(run)
            .filter((task) => waitsOnYou(task.status))
            .map((task) => (
              <TipLine key={task.id} sign={<Lamp state="hollow-red" decorative />} end={ENDS[task.status]}>
                {task.title}
              </TipLine>
            ))}
        </TipPart>
      ))}
      {plans.length + failed.length > 0 && (
        <TipPart title={plans.length ? 'To approve' : 'No plan came of it'}>
          {plans.slice(0, TIPPED).map((run) => (
            <TipLine key={run.key} sign={<Lamp state="hollow-red" decorative />} end={counted(run.task_count, 'task')}>
              {runTitle(run)}
            </TipLine>
          ))}
          {failed.slice(0, TIPPED).map((plan) => (
            <TipLine key={plan.key} sign={<Lamp state="red" decorative />} end={placesText(plan)}>
              {planTitle(plan)}
            </TipLine>
          ))}
        </TipPart>
      )}
      {stopped.length > 0 && (
        <TipPart title="Stopped">
          {stopped.slice(0, TIPPED).map((run) => (
            <TipLine key={run.key} sign={<Lamp state={runLook(run).lamp} decorative />} end={runAge(run, false, now)}>
              {runTitle(run)}
            </TipLine>
          ))}
        </TipPart>
      )}
    </>
  ) : undefined
  return (
    <Widget
      id="needs"
      name="Needs you"
      open={open}
      count={needs.runs ? all : undefined}
      glance={glance}
      says={says}
      action={<NeedKinds counts={needs.counts} value={only} onChange={setOnly} />}
    >
      <div data-slot="needs-you">
        <NeedsYouList needs={needs} only={only} />
      </div>
    </Widget>
  )
}

const ENDS: Record<string, string> = { NEEDS_INPUT: 'a question', NEEDS_DECISION: 'a decision', EXTERNAL: 'a step' }
