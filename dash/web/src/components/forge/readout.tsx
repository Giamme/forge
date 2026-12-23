// The numbers of the thing in view: how long it has been at work, and its counts, each over its label.
import { cn } from '@/lib/utils'

// Clock is how long something has been at work. It stands on a thin tile, so that a number that moves keeps its place
// apart from the words beside it.
export function Clock({ className, ...props }: React.ComponentProps<'span'>) {
  return <span data-slot="clock" className={cn('shrink-0 rounded-small bg-module-2 px-1.5 mono-readout text-ink', className)} {...props} />
}

// Stats are the numbers of the thing in view, each over its label, in one row, or two where a narrow pane has no room:
// a long one (1h18m) is never cut. They stand on the sheet itself.
export function Stats({ className, ...props }: React.ComponentProps<'dl'>) {
  return (
    <dl
      data-slot="stats"
      className={cn('m-0 flex flex-wrap gap-x-6 gap-y-2.5', className)}
      {...props}
    />
  )
}

export function Stat({ label, value, title }: { label: string; value: React.ReactNode; title?: string }) {
  return (
    <div data-slot="stat" className="flex min-w-0 flex-col-reverse justify-end gap-0.5" title={title}>
      <dt className="text-[12px] leading-4 text-muted-foreground">{label}</dt>
      <dd className="m-0 flex items-center gap-1.5 text-[17px] leading-[1.25] font-semibold tracking-[-0.01em] whitespace-nowrap text-ink-strong tabular-nums">{value}</dd>
    </div>
  )
}
