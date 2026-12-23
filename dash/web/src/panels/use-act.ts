// What the keys of lib/next.ts do. One that changes something asks first, with the exact forge command; the others show a
// page. The run's page and Needs you have them as keys (run-acts.tsx), the command palette by their names.
import { askOfAct } from '@/lib/acts'
import { useAsk } from '@/lib/ask'
import type { Chain } from '@/lib/chain'
import { diffURL, FIRST } from '@/lib/diff'
import type { RunDetail, RunLanding } from '@/lib/forge'
import type { Act } from '@/lib/next'
import { useCommands, useSelection } from '@/workbench/context'
import { mergeByHand } from '@/workbench/merge-by-hand'
import { useGoOnFrom, usePlanStage } from './use-next-run'

export function useAct() {
  const ask = useAsk()
  const commands = useCommands()
  const [, selection] = useSelection()
  const goOnFrom = useGoOnFrom()
  const planStage = usePlanStage()
  return (act: Act, run: RunDetail, landing?: RunLanding | null, chain?: Chain) => {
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
}
