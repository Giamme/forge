// The strip: a run at a glance, one block per task in plan order, coloured like its lamp, with the count
// beside it in mono: of a single task its block says all there is. Its name for a screen reader says the
// counts in words.
import { cn } from '@/lib/utils'
import { isIn, stripLabel, type LampState } from './states'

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
  count?: boolean // show "done/total" beside several
  label?: string
  wrap?: boolean // blocks go on to a second row where the strip has no room: a run with many tasks
  room?: number // px for the blocks beside a count such as 7/7, in one row: they narrow to fit, and past that share it by state
}

const BLOCK_WIDTH = 11
const NARROWEST = 3 // px, a block and its gap
const LETTER = 7.5 // px, one of the count: what is longer than 7/7 takes its place from the blocks

// fitted is what a strip with a room draws: a block a task while each has 3 px, else a segment a state, in
// the order the states come.
function fitted(tasks: LampState[], room: number): { state: LampState; width: number; gap: number }[] {
  const each = Math.floor((room + 2) / Math.max(1, tasks.length))
  if (each >= NARROWEST) {
    const gap = each >= 6 ? 2 : 1
    return tasks.map((state) => ({ state, width: Math.min(BLOCK_WIDTH, each - gap), gap }))
  }
  const counts = new Map<LampState, number>()
  for (const state of tasks) counts.set(state, (counts.get(state) ?? 0) + 1)
  const free = room - 2 * (counts.size - 1)
  return [...counts].map(([state, n]) => ({ state, width: Math.max(2, Math.round((n / tasks.length) * free)), gap: 2 }))
}

export function Strip({ tasks, count = true, label, wrap = false, room, className, ...props }: StripProps) {
  const said = `${tasks.filter(isIn).length}/${tasks.length}`
  const blocks = room ? fitted(tasks, count ? room - LETTER * Math.max(0, said.length - 3) : room) : null
  return (
    <span data-slot="strip" className={cn('inline-flex items-center gap-2', wrap && 'min-w-0', className)} {...props}>
      <span
        role="img"
        aria-label={label ?? stripLabel(tasks)}
        className={cn('inline-flex', blocks?.[0]?.gap === 1 ? 'gap-px' : 'gap-0.5', wrap ? 'min-w-0 flex-wrap gap-y-1' : 'flex-none')}
      >
        {blocks
          ? blocks.map(({ state, width }, i) => <i key={i} data-state={state} style={{ width }} className={cn('box-border block h-[7px] rounded-[1.5px]', BLOCK[state])} />)
          : tasks.map((state, i) => <i key={i} data-state={state} className={cn('box-border block h-[7px] w-[11px] rounded-[1.5px]', BLOCK[state])} />)}
      </span>
      {count && tasks.length > 1 && (
        <span aria-hidden="true" className="mono-meta text-muted-foreground">
          {said}
        </span>
      )}
    </span>
  )
}
