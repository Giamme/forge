// shadcn's Progress (Base UI build), as Forge's thin gauge: how much of a thing is done, on a line. With no
// value it says only that work is going on.
import { Progress as ProgressPrimitive } from '@base-ui/react/progress'
import { cn } from '@/lib/utils'

function Progress({ className, value, ...props }: ProgressPrimitive.Root.Props) {
  return (
    <ProgressPrimitive.Root data-slot="progress" value={value} max={1} format={{ style: 'percent' }} className={cn('block w-full', className)} {...props}>
      <ProgressPrimitive.Track className="block h-1.5 w-full overflow-hidden rounded-full bg-well shadow-[inset_0_0_0_1px_var(--fd-rule)]">
        <ProgressPrimitive.Indicator className="block h-full rounded-full bg-route transition-[width] duration-300 data-indeterminate:w-1/3 data-indeterminate:animate-pulse-lamp" />
      </ProgressPrimitive.Track>
    </ProgressPrimitive.Root>
  )
}

export { Progress }
