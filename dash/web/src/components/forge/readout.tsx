// The readout: numerals behind dark glass, the counts and clocks of the thing in view. The number is
// bold, its unit dim. Glass stays dark in the light theme, and lamps on it take the glass colours.
import { cn } from '@/lib/utils'

export function Readout({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="readout"
      data-glass=""
      className={cn('inline-flex items-center gap-3 rounded-key px-3 py-1.5 font-mono text-[12px]', className)}
      {...props}
    />
  )
}

export interface ReadoutValueProps extends React.ComponentProps<'span'> {
  value: React.ReactNode
  unit?: string
}

export function ReadoutValue({ value, unit, className, children, ...props }: ReadoutValueProps) {
  return (
    <span data-slot="readout-value" className={cn('inline-flex items-baseline gap-1.5', className)} {...props}>
      {children}
      <b className="mono-readout">{value}</b>
      {unit && <span className="text-glass-dim">{unit}</span>}
    </span>
  )
}

// Glass is a small count on glass, as in a panel header (the Needs you count).
export function Glass({ className, ...props }: React.ComponentProps<'span'>) {
  return <span data-slot="glass" data-glass="" className={cn('rounded-key px-2 py-px font-mono text-[13px]', className)} {...props} />
}
