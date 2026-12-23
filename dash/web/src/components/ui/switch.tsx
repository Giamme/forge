// shadcn's Switch (Base UI build), as Forge's lever: something that is on or off and changes at once. Its name is
// the label it stands in, or the one aria-labelledby points at. The extensions' kit has the same (fd-switch).
import { Switch as SwitchPrimitive } from '@base-ui/react/switch'
import { cn } from '@/lib/utils'

function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'group/switch inline-flex h-[18px] w-8 flex-none cursor-pointer items-center rounded-full border border-rule-2 bg-field p-0 outline-none transition-colors duration-(--fd-motion-base) focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-offset-2 focus-visible:ring-offset-module not-data-disabled:hover:border-muted-foreground data-checked:border-route data-checked:bg-route data-checked:not-data-disabled:hover:border-route data-checked:not-data-disabled:hover:brightness-95 data-disabled:cursor-not-allowed data-disabled:opacity-60',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="ml-0.5 block size-3 rounded-full bg-muted-foreground transition-[translate,background-color] duration-(--fd-motion-base) ease-out data-checked:translate-x-[14px] data-checked:bg-(--fd-route-ink)" />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
