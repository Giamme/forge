// What a plan's page shows where no plan came of a goal: why, in a sentence, what helps, what the planner said instead, and
// Plan again, which takes the place of the planning that failed. Below it, what the planner did until then.
import { useState } from 'react'
import { Clamp } from '@/components/clamp'
import { Markdown } from '@/components/forge/markdown'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { noPlan } from '@/lib/no-plan'
import type { Plan } from '@/lib/plans'
import { useNow } from '@/lib/time'
import { useReadyForRuns } from '@/workbench/ready-for-runs'
import { SignInKey, WhyNot } from './failure'
import { ByHandKey } from './harness-parts'
import { DiscardKey } from './plan-keys'
import { PlannerLog } from './planner'
import { usePlanAgain } from './use-next-run'

// What is made of a folder that no run can start in, by the cause that forge names (scripts/forge_failure.py).
const MAKES: Record<string, string> = { not_git: 'Make it a repository', no_commit: 'Make the first commit' }

export function PlanFailed({ plan }: { plan: Plan }) {
  const again = usePlanAgain(plan)
  const makeReady = useReadyForRuns()
  const [ready, setReady] = useState(false)
  const cause = plan.failure?.cause ?? ''
  const folder = plan.failure?.repo ?? plan.repo // of several repositories the one that stands in the way
  const make = !ready && folder ? MAKES[cause] : undefined
  const trust = cause === 'not_yours' ? plan.failure?.words : undefined // has git read a folder of another user's
  const failure = noPlan(plan, useNow(30_000) / 1000)
  const worked = (plan.planner_events ?? []).some((event) => event.kind !== 'text')
  const before = make || trust || failure.account // what to do first: planned again as it is, it fails again
  return (
    <>
      <section aria-label="Why there is no plan" data-needs={plan.key} className="flex max-h-[60%] flex-none flex-col overflow-auto px-3.5 py-4">
        <WhyNot failure={worked ? { ...failure, log: undefined } : failure} name={`plan-log:${plan.key}`} log="What it said" large>
          {failure.said && (
            <Clamp lines={7} className="mt-2 w-full max-w-[80ch]">
              <div className="rounded-small bg-groove px-3 py-2.5">
                <Markdown text={failure.said} className="text-body text-ink" />
              </div>
            </Clamp>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <SignInKey failure={failure} first />
            {make && (
              <Button onClick={() => makeReady(folder!, { commit: cause === 'no_commit', onDone: () => setReady(true), goOn: () => again?.() })} data-goes-on>
                {make}
                <Icon name="arrow" size={13} />
              </Button>
            )}
            <ByHandKey manual={{ note: '', copy: trust, runs: true }} title="Trust this folder" />
            <Button variant={before ? 'outline' : 'default'} disabled={!again} onClick={() => again?.()} data-goes-on>
              Plan again
              {!before && <Icon name="arrow" size={13} />}
            </Button>
            <DiscardKey plan={plan} />
          </div>
        </WhyNot>
      </section>
      {worked && <PlannerLog plan={plan} />}
    </>
  )
}
