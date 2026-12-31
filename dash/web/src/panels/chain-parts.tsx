// Where a run comes from: the links between runs that go on from one another (lib/chain.ts), and to the chat that started
// one (lib/run-chat.ts). Each is named where a run is told of, and stands among its facts.
import { KeyValue } from '@/components/key-value'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import type { RunSummary } from '@/lib/forge'
import { useChain, type Link } from '@/lib/chain'
import { PLAN_LOOKS, planHref } from '@/lib/plans'
import { chatOf } from '@/lib/run-chat'
import { RUN_STATES } from '@/lib/status'
import { cn } from '@/lib/utils'
import { upper } from '@/lib/words'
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

// FromChat says which chat a run comes from: a link to it, on the run's page unless another place is given. Nothing for a run
// that none started.
export function FromChat({ run, href = runHref(run.key, null, 'chat'), className }: { run: Pick<RunSummary, 'key' | 'origin'>; href?: string; className?: string }) {
  const chat = chatOf(run.origin)
  if (!chat) return null
  return (
    <span className={cn('inline-flex max-w-full min-w-0 items-baseline gap-1', className)}>
      <span className="flex-none">from</span>
      <AddressLink href={href} title={chat.named ? `${chat.about}: ${chat.title}` : chat.about} className={cn(TO, 'max-w-[44ch]')}>
        {chat.title}
      </AddressLink>
    </span>
  )
}

// RunChain is the chat that a run comes from and the runs before and after it, among its facts.
export function RunChain({ run }: { run: Pick<RunSummary, 'key' | 'after' | 'origin'> }) {
  const { before, then } = useChain(run)
  const chat = chatOf(run.origin)
  return (
    <>
      {chat && (
        <KeyValue name="Chat">
          <Icon name="chat" size={13} className="flex-none text-muted-foreground" />
          <AddressLink href={runHref(run.key, null, 'chat')} title={chat.about} className={cn(TO, 'flex-1')}>
            {chat.named ? chat.title : upper(chat.title)}
          </AddressLink>
        </KeyValue>
      )}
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
