// The links between runs that go on from one another (lib/chain.ts): a run named where another one tells of it, and
// the facts of a run that say where it comes from and what came after it.
import { KeyValue } from '@/components/key-value'
import { Lamp } from '@/components/forge/lamp'
import type { RunSummary } from '@/lib/forge'
import { useChain, type Link } from '@/lib/chain'
import { PLAN_LOOKS, planHref } from '@/lib/plans'
import { RUN_STATES } from '@/lib/status'
import { cn } from '@/lib/utils'
import { runHref } from '@/workbench/pages'
import { AddressLink } from './home-parts'

const TO = 'min-w-0 truncate text-ink-2 underline decoration-rule-2 underline-offset-3 hover:text-ink-strong hover:decoration-ink'

// GoesOnFrom says which run another goes on from; the run is a link to its page.
export function GoesOnFrom({ run, className }: { run: { key: string; title: string }; className?: string }) {
  return (
    <span className={cn('inline-flex max-w-full min-w-0 items-baseline gap-1', className)}>
      <span className="flex-none">goes on from</span>
      <AddressLink href={runHref(run.key)} title={run.title} className={cn(TO, 'max-w-[44ch]')}>
        {run.title}
      </AddressLink>
    </span>
  )
}

// RunChain is the runs before and after one, among its facts.
export function RunChain({ run }: { run: Pick<RunSummary, 'key' | 'after'> }) {
  const { before, then } = useChain(run)
  return (
    <>
      {before && <LinkFact name="Goes on from" link={before} />}
      {then && <LinkFact name="Then" link={then} />}
    </>
  )
}

function LinkFact({ name, link }: { name: string; link: Link }) {
  const look = link.state === 'planning' ? PLAN_LOOKS.planning : link.state === 'planned' ? PLAN_LOOKS.waiting : RUN_STATES[link.state]
  return (
    <KeyValue name={name}>
      <Lamp state={look.lamp} label={look.word} />
      <AddressLink href={link.state === 'planning' || link.state === 'planned' ? planHref(link.key) : runHref(link.key)} title={link.title} className={cn(TO, 'flex-1')}>
        {link.title}
      </AddressLink>
    </KeyValue>
  )
}
