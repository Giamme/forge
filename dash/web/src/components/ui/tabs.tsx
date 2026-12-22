// shadcn's Tabs (Base UI build), as Forge's: a row of text tabs inside a panel, the shown one underlined
// in route. For views inside one panel (the inspector's Task, Run and Prompts); panels themselves are
// tabbed by the workbench.
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { cn } from '@/lib/utils'

function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('flex min-h-0 flex-col', className)} {...props} />
}

function TabsList({ className, ...props }: TabsPrimitive.List.Props) {
  return <TabsPrimitive.List data-slot="tabs-list" className={cn('flex flex-none items-end gap-1 border-b border-rule px-2', className)} {...props} />
}

function TabsTab({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-tab"
      className={cn(
        '-mb-px inline-flex h-8 cursor-default items-center border-b-2 border-transparent px-2 text-[13px] text-ink-2 hover:text-ink-strong data-active:border-route data-active:text-ink-strong',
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
