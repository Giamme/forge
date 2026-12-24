// Spec is a model spec as forge names it ("sol:high:codex"), on a model plate: the alias and its effort.
// A pool ("sol:high,opus") shows its first and how many more it has; no spec shows empty.
import { specParts } from '@/lib/plans'
import { ModelPlate } from './plate'

export function Spec({ spec, empty = '—' }: { spec: string | null | undefined; empty?: string }) {
  const parts = specParts(spec)
  if (!parts) return <span className="mono-meta text-muted-foreground">{empty}</span>
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1" title={spec ?? undefined}>
      <ModelPlate model={parts.model} effort={parts.effort} />
      {parts.more > 0 && <span className="mono-meta text-muted-foreground">+{parts.more}</span>}
    </span>
  )
}
