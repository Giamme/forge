// History (G4, board 8, bottom right): what the app did to the harnesses, newest first. An update from
// which version to which, an install, forge linked, and how each ended: forge doctor's word after it, or
// why it failed. A failed update left the version it had in place, and says so.
import { Lamp, type LampState } from '@/components/forge/lamp'
import { ScrollBox } from '@/components/scroll-pre'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { useHarnessHistory, type HistoryRecord } from '@/lib/harnesses'
import type { PanelProps } from '@/workbench/panels'
import { whatText } from './harness-logic'

function lampOf(record: HistoryRecord): LampState {
  switch (record.result) {
    case 'done':
      return 'green'
    case 'failed':
    case 'error':
      return 'red'
  }
  return 'hollow-amber'
}

function day(at: number): string {
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: '2-digit' })
}

export default function HarnessHistoryPanel(_props: PanelProps) {
  const records = useHarnessHistory()
  return (
    <ScrollBox label="What the app did to the harnesses" data-slot="harness-history" className="h-full min-h-0 overflow-auto" aria-busy={!records || undefined}>
      {records && records.length === 0 ? (
        <Empty className="min-h-full">
          <EmptyIcon name="kit:history" />
          <EmptyTitle>Nothing done yet</EmptyTitle>
          <EmptyDescription>Each update, install and forge install the app runs is kept here: from which version, to which, and how it ended.</EmptyDescription>
        </Empty>
      ) : (
        <ul aria-label="History" className="m-0 list-none p-0">
          {(records ?? []).map((record, index) => (
            <li
              key={`${record.at}-${index}`}
              className="flex min-h-8 items-center gap-3 border-b border-rule px-3 py-1 mono-meta"
              title={`${new Date(record.at).toLocaleString()}${record.line ? `\n${record.line}` : ''}`}
            >
              <span className="w-12 flex-none text-muted-foreground">{day(record.at)}</span>
              <Lamp state={lampOf(record)} label={record.result} />
              <span className="w-24 flex-none text-ink">{record.harness}</span>
              <span className="min-w-0 flex-1 text-muted-foreground [overflow-wrap:anywhere]">{whatText(record)}</span>
            </li>
          ))}
        </ul>
      )}
    </ScrollBox>
  )
}
