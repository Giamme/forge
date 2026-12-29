// The keys of what comes next on a run (lib/next.ts, lib/acts.ts): on the run page under its stages (run-next.tsx), in
// Needs you beside a run that stopped.
import { Button } from '@/components/ui/button'
import { actLabel } from '@/lib/acts'
import type { Chain } from '@/lib/chain'
import type { RunDetail, RunLanding } from '@/lib/forge'
import type { Act, Next } from '@/lib/next'
import { useAddress } from '@/workbench/context'
import { useAct } from './use-act'

// ActKeys are the keys of what comes next: the first is the one to press, the others stand beside it. Who comes to what
// waits has the keys on the first that is not off (data-goes-on, workbench/go-to-need.ts).
export function ActKeys({ run, next, landing, chain, main = 'default' }: { run: RunDetail; next: Next; landing?: RunLanding | null; chain?: Chain; main?: 'default' | 'outline' }) {
  const press = useAct()
  const [area, shown, tab] = useAddress().path
  // A key to the page that is shown would do nothing.
  const leads = (act: Act) => !(area === 'runs' && shown === run.key && tab === (act.do === 'see' ? act.tab : act.do === 'read' ? 'conversation' : null))
  const first = next.act && leads(next.act) ? next.act : undefined
  const also = next.also.filter(leads)
  if (!first && !also.length) return null
  return (
    <div data-slot="act-keys" className="flex flex-wrap items-center gap-1.5">
      {first && (
        <Button size="sm" variant={main} disabled={next.held} data-goes-on onClick={() => press(first, run, landing, chain)} className="max-w-[280px]">
          <span className="truncate">{actLabel(first, run, landing)}</span>
        </Button>
      )}
      {also.map((act) => (
        <Button key={act.do === 'see' ? act.tab : act.do} data-goes-on size="sm" variant={first ? 'ghost' : main === 'default' ? 'outline' : main} onClick={() => press(act, run, landing, chain)} className="max-w-[280px]">
          <span className="truncate">{actLabel(act, run, landing)}</span>
        </Button>
      ))}
    </div>
  )
}
