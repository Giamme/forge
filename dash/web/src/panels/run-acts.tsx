// The keys of what comes next on a run (lib/next.ts, lib/acts.ts): on the run page under its stages (run-next.tsx), in
// Needs you beside a run that stopped.
import { Button } from '@/components/ui/button'
import { actLabel, askOfAct } from '@/lib/acts'
import { useAsk } from '@/lib/ask'
import { NO_CHAIN, type Chain } from '@/lib/chain'
import { diffURL, FIRST } from '@/lib/diff'
import type { RunDetail, RunLanding } from '@/lib/forge'
import type { Act, Next } from '@/lib/next'
import { useAddress, useCommands, useSelection } from '@/workbench/context'
import { mergeByHand } from '@/workbench/merge-by-hand'
import { useGoOnFrom, usePlanStage } from './use-next-run'

// ActKeys are the keys of what comes next: the first is the one to press, the others stand beside it.
export function ActKeys({ run, next, landing, chain = NO_CHAIN, main = 'default' }: { run: RunDetail; next: Next; landing?: RunLanding | null; chain?: Chain; main?: 'default' | 'outline' }) {
  const ask = useAsk()
  const commands = useCommands()
  const [, selection] = useSelection()
  const goOnFrom = useGoOnFrom()
  const planStage = usePlanStage()
  const [area, shown, tab] = useAddress().path
  // A key to the page that is shown would do nothing.
  const leads = (act: Act) => !(act.do === 'see' && area === 'runs' && shown === run.key && tab === act.tab)
  const first = next.act && leads(next.act) ? next.act : undefined
  const also = next.also.filter(leads)
  const press = (act: Act) => {
    const asked = askOfAct(act, run, landing, chain)
    if (asked) return ask(asked)
    switch (act.do) {
      case 'plan':
        return commands.openPlan(act.run ?? run.key)
      case 'run':
        return commands.openRun(act.run)
      case 'fix':
        return void goOnFrom(run, act.of)
      case 'follow-up':
        return void goOnFrom(run)
      case 'next-stage':
        return planStage(run)
      case 'by-hand':
        return void mergeByHand(commands, run)
      case 'see':
        // The whole of the changes, also when a task's were looked at last; at the first finding, when it is about those.
        if (act.tab === 'changes') selection.pickDiff({ run: run.key, url: diffURL.run(run.key), finding: act.findings ? FIRST : null })
        return commands.openRun(run.key, act.tab)
      case 'task':
        return commands.openTask(run.key, act.task)
    }
  }
  if (!first && !also.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {first && (
        <Button size="sm" variant={main} disabled={next.held} onClick={() => press(first)} className="max-w-[280px]">
          <span className="truncate">{actLabel(first, run, landing)}</span>
        </Button>
      )}
      {also.map((act) => (
        <Button key={act.do === 'see' ? act.tab : act.do} size="sm" variant={first ? 'ghost' : main === 'default' ? 'outline' : main} onClick={() => press(act)} className="max-w-[280px]">
          <span className="truncate">{actLabel(act, run, landing)}</span>
        </Button>
      ))}
    </div>
  )
}
