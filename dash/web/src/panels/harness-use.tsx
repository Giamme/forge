// In use (G4, board 8, bottom left): what uses each harness now, under the harness's name. The terminal sessions
// running one, and forge's agents (the implementer or the reviewer of a task) that run on one. An update waits for these to end. A session
// opens in Terminals; an agent opens in Session, the panel that follows a task's dwarf or reviewer.
import { useRef } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { HARNESS_IDS, useHarnesses, useHarnessUsage, type Use } from '@/lib/harnesses'
import { usePref } from '@/lib/prefs'
import { showTerminal } from '@/lib/terminals'
import { span, useNow } from '@/lib/time'
import { listed } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import type { PanelProps } from '@/workbench/panels'
import { usePicked, whatUses } from './harness-logic'

function isScope(value: unknown): value is 'all' | 'picked' {
  return value === 'all' || value === 'picked'
}

export default function HarnessUsePanel(_props: PanelProps) {
  const report = useHarnesses()
  const box = useRef<HTMLDivElement>(null)
  const usage = useHarnessUsage(box)
  const [picked] = usePicked(report)
  const [scope, setScope] = usePref<'all' | 'picked'>('harness.use.scope', 'all', isScope)
  const commands = useCommands()
  const now = useNow(30_000)
  const all = usage.uses
  const uses = scope === 'picked' && picked ? (all ?? []).filter((use) => use.harness === picked) : (all ?? [])
  // In forge's order, and after them any it does not know.
  const harnesses = [...new Set([...HARNESS_IDS, ...uses.map((use) => use.harness)])].filter((id) => uses.some((use) => use.harness === id))

  const open = (use: Use) => {
    if (use.kind === 'session' && use.session) {
      commands.openPanel('terminals')
      showTerminal(use.session)
    } else if (use.run) {
      commands.openSession(use.run, use.task ?? null)
    }
  }

  return (
    <div ref={box} data-slot="harness-use" className="@container flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 items-center gap-2 border-b border-rule px-2.5 py-1">
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{all ? usedText(uses) : 'Reading what uses them.'}</span>
        <ToggleGroup size="sm" aria-label="Which harness" value={[scope]} onValueChange={(value) => value[0] && setScope(value[0] as 'all' | 'picked')}>
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="picked" disabled={!picked}>
            {picked ?? 'Picked'}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      {usage.detail && (
        <p role="status" className="m-0 border-b border-rule px-3 py-1.5 text-body text-warn-ink">
          {usage.detail}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto" data-scroll-key="harness-use">
        {all && uses.length === 0 ? (
          <Empty className="min-h-full">
            <EmptyIcon name="pulse" />
            <EmptyTitle>Nothing uses {scope === 'picked' && picked ? picked : 'a harness'} now</EmptyTitle>
            <EmptyDescription>Sessions opened in Terminals and forge's running agents show here. An update waits for them to end.</EmptyDescription>
          </Empty>
        ) : (
          harnesses.map((harness) => {
            const here = uses.filter((use) => use.harness === harness)
            return (
              <section key={harness} aria-label={harness}>
                <h3 className="m-0 flex items-baseline gap-2 border-b border-rule bg-module-2 px-3 py-1.5 font-mono text-[12px] font-normal text-ink-strong">
                  {harness}
                  <span className="text-[11px] text-muted-foreground">{here.length}</span>
                </h3>
                <ul className="m-0 list-none p-0">
                  {here.map((use, index) => {
                    const what = whatUses(use)
                    return (
                      <li key={`${use.kind}-${use.session ?? `${use.run}-${use.title}`}-${index}`} className="border-b border-rule/60">
                        <button
                          type="button"
                          className="grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2 text-left outline-none hover:bg-ink/[0.03] focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset @min-[640px]:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.3fr)_88px_72px]"
                          title={use.kind === 'session' ? 'Show it in Terminals' : 'Follow it in Session'}
                          onClick={() => open(use)}
                        >
                          <Lamp state={use.kind === 'agent' ? 'amber' : 'off'} label={use.kind === 'agent' ? 'running' : 'open'} />{' '}
                          <span className="flex min-w-0 items-baseline gap-2">
                            <span className="truncate font-semibold text-ink-strong">{what.name}</span>{' '}
                            <span className="flex-none text-[12px] text-muted-foreground">{what.role}</span>
                          </span>{' '}
                          <span className="hidden truncate text-[13px] text-ink-2 @min-[640px]:block" title={use.detail}>
                            {use.detail}
                          </span>{' '}
                          <span className="hidden truncate font-mono text-[12px] text-ink-2 @min-[640px]:block">{use.model}</span>{' '}
                          <span className="text-right mono-meta text-muted-foreground" title={use.since ? `since ${new Date(use.since).toLocaleString()}` : undefined}>
                            {use.since ? span((now - use.since) / 1000) : use.kind === 'agent' ? 'running' : 'open'}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })
        )}
      </div>
    </div>
  )
}

// usedText counts what uses the harnesses: "2 sessions of yours and 3 of forge's agents".
function usedText(uses: Use[]): string {
  const sessions = uses.filter((use) => use.kind === 'session').length
  const agents = uses.length - sessions
  const parts = [sessions && `${sessions} ${sessions === 1 ? 'session' : 'sessions'} of yours`, agents && `${agents} of forge's agents`].filter((x): x is string => !!x)
  return parts.length ? `${listed(parts)} at work` : 'Nothing at work'
}
