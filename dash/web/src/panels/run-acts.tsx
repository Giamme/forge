// The keys of what comes next on a run (lib/next.ts, lib/acts.ts): on the run page under its stages (run-next.tsx), in
// Needs you beside a run that stopped.
import { Button } from '@/components/ui/button'
import { actLabel, askOfAct } from '@/lib/acts'
import { useAsk } from '@/lib/ask'
import { diffURL, FIRST } from '@/lib/diff'
import type { RunDetail, RunLanding } from '@/lib/forge'
import type { Act, Next } from '@/lib/next'
import { useAddress, useCommands, useSelection } from '@/workbench/context'
import { mergeByHand } from '@/workbench/merge-by-hand'

// ActKeys are the keys of what comes next: the first is the one to press, the others stand beside it.
export function ActKeys({ run, next, landing, main = 'default' }: { run: RunDetail; next: Next; landing?: RunLanding | null; main?: 'default' | 'outline' }) {
  const ask = useAsk()
  const commands = useCommands()
  const [, selection] = useSelection()
  const [area, shown, tab] = useAddress().path
  // A key to the page that is shown would do nothing.
  const also = next.also.filter((act) => !(act.do === 'see' && area === 'runs' && shown === run.key && tab === act.tab))
  const press = (act: Act) => {
    const asked = askOfAct(act, run, landing)
    if (asked) ask(asked)
    else if (act.do === 'plan') commands.openPlan(run.key)
    else if (act.do === 'by-hand') void mergeByHand(commands, run)
    else if (act.do === 'see') {
      // The whole of the changes, also when a task's were looked at last; at the first finding, when it is about those.
      if (act.tab === 'changes') selection.pickDiff({ run: run.key, url: diffURL.run(run.key), finding: next.act === act ? FIRST : null })
      commands.openRun(run.key, act.tab)
    }
    else if (act.do === 'task') commands.openTask(run.key, act.task)
  }
  if (!next.act && !also.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {next.act && (
        <Button size="sm" variant={main} disabled={next.held} onClick={() => press(next.act!)} className="max-w-[280px]">
          <span className="truncate">{actLabel(next.act, run, landing)}</span>
        </Button>
      )}
      {also.map((act) => (
        <Button key={act.do === 'see' ? act.tab : act.do} size="sm" variant={next.act ? 'ghost' : main === 'default' ? 'outline' : main} onClick={() => press(act)} className="max-w-[280px]">
          <span className="truncate">{actLabel(act, run, landing)}</span>
        </Button>
      ))}
    </div>
  )
}
