// What New run shows where no plan came of a goal: why, in a sentence, what helps, what the planner said instead, and
// Plan again, which takes the place of the planning that failed. Below it, what the planner did until then.
import { Clamp } from '@/components/clamp'
import { Markdown } from '@/components/forge/markdown'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { noPlan } from '@/lib/no-plan'
import type { Plan } from '@/lib/plans'
import { useNow } from '@/lib/time'
import { SignInKey, WhyNot } from './failure'
import { DiscardKey } from './plan-keys'
import { PlannerLog } from './planner'
import { usePlanAgain } from './use-next-run'

export function PlanFailed({ plan }: { plan: Plan }) {
  const again = usePlanAgain(plan)
  const failure = noPlan(plan, useNow(30_000) / 1000)
  const worked = (plan.planner_events ?? []).some((event) => event.kind !== 'text')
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
            <SignInKey failure={failure} size="default" />
            <Button disabled={!again} onClick={() => again?.()} data-goes-on>
              Plan again
              <Icon name="arrow" size={13} />
            </Button>
            <DiscardKey plan={plan} />
          </div>
        </WhyNot>
      </section>
      {worked && <PlannerLog plan={plan} />}
    </>
  )
}
