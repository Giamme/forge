// The body of a panel that is not built yet: it says what the panel will show. Slice 1 has the
// workbench but not the panels' content. In a short panel (the start-a-run strip) it keeps to one line.
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import type { PanelDef } from './panels'

export function Placeholder({ def }: { def: PanelDef }) {
  return (
    <div data-slot="placeholder" className="h-full overflow-auto [container-type:size]">
      <Empty className="min-h-full [@container(max-height:140px)]:hidden">
        <EmptyTitle>{def.title}</EmptyTitle>
        <EmptyDescription>{def.summary}</EmptyDescription>
        <p className="m-0 mono-meta text-muted-foreground">Not built yet.</p>
      </Empty>
      <p className="m-0 hidden px-4 py-3 text-body text-ink-2 [@container(max-height:140px)]:block">
        <span className="text-ink-strong">{def.title}:</span> {def.summary}{' '}
        <span className="mono-meta text-muted-foreground">Not built yet.</span>
      </p>
    </div>
  )
}
