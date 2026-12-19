// The severity chip: a review finding's P0 to P3, the only use of the severity colours.
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const TONE = ['text-sev-p0', 'text-sev-p1', 'text-sev-p2', 'text-sev-p3'] as const

export interface SeverityProps extends React.ComponentProps<'span'> {
  p: 0 | 1 | 2 | 3
}

export function Severity({ p, className, ...props }: SeverityProps) {
  return (
    <Badge data-slot="severity" data-p={p} className={cn(TONE[p], className)} {...props}>
      <span className="sr-only">severity </span>P{p}
    </Badge>
  )
}
