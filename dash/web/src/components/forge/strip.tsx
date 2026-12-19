// The strip: a run at a glance, one block per task in plan order, coloured like its lamp, with the count
// beside it in mono. Its name for a screen reader says the counts in words.
import { cn } from '@/lib/utils'
import { stripLabel, type LampState } from './states'

const BLOCK: Record<LampState, string> = {
  off: 'bg-lamp-off',
  green: 'bg-lamp-green',
  amber: 'bg-lamp-amber',
  red: 'bg-lamp-red',
  'hollow-green': 'border-[1.5px] border-lamp-green',
  'hollow-amber': 'border-[1.5px] border-lamp-amber',
  'hollow-red': 'border-[1.5px] border-lamp-red',
  route: 'bg-route',
}

export interface StripProps extends React.ComponentProps<'span'> {
  tasks: LampState[]
  count?: boolean // show "merged/total" beside it
  label?: string
  wrap?: boolean // blocks go on to a second row where the strip has no room: a run with many tasks
}

export function Strip({ tasks, count = true, label, wrap = false, className, ...props }: StripProps) {
  const done = tasks.filter((t) => t === 'green').length
  return (
    <span data-slot="strip" className={cn('inline-flex items-center gap-2', wrap && 'min-w-0', className)} {...props}>
      <span
        role="img"
        aria-label={label ?? stripLabel(tasks)}
        className={cn('inline-flex gap-0.5', wrap ? 'min-w-0 flex-wrap gap-y-1' : 'flex-none')}
      >
        {tasks.map((state, i) => (
          <i key={i} data-state={state} className={cn('box-border block h-[7px] w-[11px] rounded-[1.5px]', BLOCK[state])} />
        ))}
      </span>
      {count && (
        <span aria-hidden="true" className="mono-meta text-muted-foreground">
          {done}/{tasks.length}
        </span>
      )}
    </span>
  )
}
