// shadcn's Tabs (Base UI build), as Forge's: the views inside one panel (the inspector's Task, Run and Prompts), as a
// bank: a groove, and a raised tile in it that glides to the shown one. So they are not taken for the tabs of the panel
// group over them, which are the workbench's.
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { cn } from '@/lib/utils'
import { Glide } from './glide'

function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('flex min-h-0 flex-col', className)} {...props} />
}

function TabsList({ className, children, ...props }: TabsPrimitive.List.Props) {
  return (
    <TabsPrimitive.List data-slot="tabs-list" className={cn('relative flex w-fit flex-none items-center gap-0.5 rounded-key bg-groove p-0.5 mx-3 mt-1.5 mb-1 [--bank-edge:--spacing(1)]', className)} {...props}>
      <Glide on="[data-slot=tabs-tab][data-active]" className="tile-raised" />
      {children}
    </TabsPrimitive.List>
  )
}

function TabsTab({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-tab"
      className={cn(
        'relative inline-flex h-[calc(var(--spacing-key-small)-var(--bank-edge))] cursor-default items-center rounded-small px-2.5 label-plate text-ink-2 transition-colors hover:text-ink-strong data-active:text-ink-strong',
        className,
      )}
      {...props}
    />
  )
}

// Each tab keeps the place it was scrolled to (workbench/kept-scroll.ts).
function TabsPanel({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-panel"
      data-scroll-key={String(props.value)}
      className={cn('min-h-0 flex-1 overflow-auto outline-offset-[-2px]', className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsPanel, TabsTab }
