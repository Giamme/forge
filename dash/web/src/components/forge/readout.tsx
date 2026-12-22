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

// Stats is a readout with a column for each number: the number over its label, in as many columns as fit,
// so a long one (1h18m) is never cut in a narrow pane.
export function Stats({ className, ...props }: React.ComponentProps<'dl'>) {
  return (
    <dl
      data-slot="stats"
      data-glass=""
      className={cn('m-0 grid grid-cols-[repeat(auto-fit,minmax(52px,1fr))] gap-x-2 gap-y-2.5 rounded-key px-3 py-2.5', className)}
      {...props}
    />
  )
}

export function Stat({ label, value, title }: { label: string; value: React.ReactNode; title?: string }) {
  return (
    <div data-slot="stat" className="flex min-w-0 flex-col-reverse justify-end gap-0.5" title={title}>
      <dt className="text-[12px] leading-4 text-glass-dim">{label}</dt>
      <dd className="m-0 flex items-center gap-1.5 mono-readout whitespace-nowrap">{value}</dd>
    </div>
  )
}
