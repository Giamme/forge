// In use (G4, board 8, bottom left): what uses each harness now. The terminal sessions running one, and
// forge's agents (a dwarf, a reviewer) that run on one. An update waits for these to end. A session
// opens in Terminals; an agent opens in Session, the panel that follows a task's dwarf or reviewer.
import { useRef } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useHarnesses, useHarnessUsage, type Use } from '@/lib/harnesses'
import { usePref } from '@/lib/prefs'
import { showTerminal } from '@/lib/terminals'
import { span, useNow } from '@/lib/time'
import { useCommands, useSelection } from '@/workbench/context'
import type { PanelProps } from '@/workbench/panels'
import { usePicked } from './harness-logic'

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
  const [, selection] = useSelection()
  const now = useNow(30_000)
  const all = usage.uses
  const uses = scope === 'picked' && picked ? (all ?? []).filter((use) => use.harness === picked) : (all ?? [])

  const open = (use: Use) => {
    if (use.kind === 'session' && use.session) {
      commands.openPanel('terminals')
      showTerminal(use.session)
    } else if (use.run) {
      selection.pickTask(use.task ?? null, use.run)
      commands.openPanel('session')
    }
  }

  return (
    <div ref={box} data-slot="harness-use" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 items-center gap-2 border-b border-rule px-2.5 py-1">
        <span className="min-w-0 flex-1 mono-meta text-muted-foreground">
          {all ? `${uses.length} ${uses.length === 1 ? 'use' : 'uses'}` : 'reading…'}
        </span>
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
      <div className="min-h-0 flex-1 overflow-auto">
        {all && uses.length === 0 ? (
          <Empty>
            <EmptyTitle>Nothing uses {scope === 'picked' && picked ? picked : 'a harness'} now</EmptyTitle>
            <EmptyDescription>Sessions opened in Terminals and forge's running agents show here. An update waits for them to end.</EmptyDescription>
          </Empty>
        ) : (
          <ul aria-label="In use" className="m-0 list-none p-0">
            {uses.map((use, index) => (
              <li key={`${use.kind}-${use.session ?? `${use.run}-${use.title}`}-${index}`} className="border-b border-rule">
                <button
                  type="button"
                  className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-3 py-1 text-left outline-none hover:bg-module-2 focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset"
                  title={use.kind === 'session' ? 'Show it in Terminals' : 'Follow it in Session'}
                  onClick={() => open(use)}
                >
                  <Lamp state={use.kind === 'agent' ? 'amber' : 'off'} label={use.kind === 'agent' ? 'running' : 'open'} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[14px] font-semibold text-ink-strong">{use.title}</span>
                    <span className="truncate mono-meta text-muted-foreground">
                      {use.harness}
                      {use.detail ? ` · ${use.detail}` : ''}
                    </span>
                  </span>
                  {use.model && <span className="mono-meta text-ink">{use.model}</span>}
                  <span className="w-24 text-right mono-meta text-muted-foreground">
                    {use.kind === 'session' ? 'opened by you' : use.since ? `running ${span((now - use.since) / 1000)}` : 'running'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
