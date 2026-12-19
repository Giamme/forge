// shadcn's Toggle Group (Base UI build), as Forge's bank: one choice out of two to five, or a set of
// on/off switches (`multiple`). The pressed button is raised.
import * as React from 'react'
import { Toggle as TogglePrimitive } from '@base-ui/react/toggle'
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group'
import { type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { toggleVariants } from './toggle'

type Size = VariantProps<typeof toggleVariants>['size']

const ToggleGroupContext = React.createContext<{ size: Size }>({ size: 'default' })

function ToggleGroup<Value extends string>({
  className,
  size = 'default',
  children,
  ...props
}: ToggleGroupPrimitive.Props<Value> & { size?: Size }) {
  return (
    <ToggleGroupPrimitive
      data-slot="toggle-group"
      data-size={size}
      className={cn(
        'inline-flex w-fit flex-wrap items-center gap-0.5 rounded-key border border-rule-2 bg-module-2 p-0.5 data-[size=sm]:p-px',
        className,
      )}
      {...props}
    >
      <ToggleGroupContext.Provider value={{ size }}>{children}</ToggleGroupContext.Provider>
    </ToggleGroupPrimitive>
  )
}

function ToggleGroupItem<Value extends string>({ className, size, ...props }: TogglePrimitive.Props<Value> & { size?: Size }) {
  const context = React.useContext(ToggleGroupContext)
  return (
    <TogglePrimitive
      data-slot="toggle-group-item"
      className={cn(toggleVariants({ size: size ?? context.size }), 'focus-visible:z-10', className)}
      {...props}
    />
  )
}

export { ToggleGroup, ToggleGroupItem }
