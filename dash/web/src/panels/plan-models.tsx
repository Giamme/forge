// PlanModels are the models of a plan that waits for approval, by difficulty: who writes and who reviews its
// tasks, and a key to change that before anything starts. A run's Controls holds the same once it runs.
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import { TIER_NAME, TIERS, useAgentList, useControls } from '@/lib/controls'
import { useKept } from '@/lib/kept'
import { useAppStatus } from '@/lib/live'
import { Specs } from './controls-parts'
import { TierEditor } from './tier-editor'

export function PlanModels({ planKey }: { planKey: string }) {
  const data = useControls(planKey)
  const agents = useAgentList(planKey)
  const ask = useAsk()
  const readOnly = useAppStatus()?.read_only ?? false
  const [open, setOpen] = useKept<string | null>(`tier-${planKey}`, null)
  const controls = data.controls.value
  const run = data.run.value
  const tiers = controls ? TIERS.map((name) => ({ name, tier: controls.tiers[name] })).filter(({ tier }) => tier && tier.pending > 0) : []
  if (!controls || !run || !tiers.length) return null
  return (
    <section aria-label="The models of this plan" className="flex flex-col gap-1 border-b border-rule px-3 py-3">
      <h3 className="m-0 text-item text-ink-strong">The models of this plan</h3>
      <ul className="m-0 flex list-none flex-col divide-y divide-rule p-0">
        {tiers.map(({ name, tier }) => {
          const editing = open === name
          return (
            <li key={name} className="flex flex-col gap-2 py-2.5 last:pb-0">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-ink">{TIER_NAME[name]}</span>{' '}
                <span className="mono-meta text-muted-foreground">
                  {tier.pending} {tier.pending === 1 ? 'task' : 'tasks'}
                </span>
                <span className="flex-1" />
                <Button size="sm" variant="outline" disabled={readOnly} aria-expanded={editing} aria-label={`Change the ${name} tasks`} onClick={() => setOpen(editing ? null : name)}>
                  {editing ? 'Close' : 'Change'}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-muted-foreground">
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  Dwarf <Specs specs={tier.dwarf} />
                </span>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  QA <Specs specs={tier.qa} />
                </span>
              </div>
              {editing && (
                <TierEditor
                  controls={controls}
                  run={run}
                  tier={name}
                  pending={tier.pending}
                  agents={agents}
                  current={{ dwarf: tier.dwarf.join(','), qa: tier.qa.join(',') }}
                  change={(request, title, text, action = 'Apply', done) =>
                    ask({
                      title,
                      text,
                      action,
                      request,
                      onDone: () => {
                        done?.()
                        data.again()
                      },
                    })
                  }
                />
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
