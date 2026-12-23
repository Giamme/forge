// A row of facts in a panel: a small label on the left, the value beside it (board 10's Difficulty,
// Moves up, Gate, Files). Rows are ruled between them, never around.
import type { ReactNode } from 'react'

export function KeyValue({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div data-slot="key-value" className="flex min-h-[30px] items-baseline gap-2 border-b border-rule py-1.5 last:border-b-0">
      <span className="w-[72px] flex-none label-small text-muted-foreground">{name}</span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-ink">{children}</span>
    </div>
  )
}
