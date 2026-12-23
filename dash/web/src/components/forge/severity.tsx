// The severity chip: a review finding's P0 to P3, the only use of the severity colours. And how many there are of each.
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const TONE = ['text-sev-p0', 'text-sev-p1', 'text-sev-p2', 'text-sev-p3'] as const

export interface SeverityProps extends React.ComponentProps<'span'> {
  p: 0 | 1 | 2 | 3 | null // null: its reviewer gave it none
}

export function Severity({ p, className, ...props }: SeverityProps) {
  if (p === null)
    return (
      <Badge data-slot="severity" title="Its reviewer gave no severity" className={cn('text-muted-foreground', className)} {...props}>
        <span className="sr-only">no severity given</span>
        <span aria-hidden="true">P?</span>
      </Badge>
    )
  return (
    <Badge data-slot="severity" data-p={p} className={cn(TONE[p], className)} {...props}>
      <span className="sr-only">severity </span>P{p}
    </Badge>
  )
}

// SeverityCounts is a chip for each severity that was found, with its number where that is more than one.
export function SeverityCounts({ counts, className }: { counts: readonly (readonly [SeverityProps['p'], number])[]; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      {counts.map(([p, n]) => (
        <span key={p} className="inline-flex items-center gap-0.5">
          <Severity p={p} />
          {n > 1 && <span className="mono-meta">{n}</span>}
        </span>
      ))}
    </span>
  )
}
