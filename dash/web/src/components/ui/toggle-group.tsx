// shadcn's Toggle Group (Base UI build), as Forge's bank: one choice out of two to five, or a set of
// on/off switches (`multiple`). It is a groove in its sheet, and a raised tile in it shows what is on: with one choice
// the tile glides from one to the next.
import * as React from 'react'
import { Toggle as TogglePrimitive } from '@base-ui/react/toggle'
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group'
import { type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { Glide } from './glide'
import { toggleVariants } from './toggle'

type Size = VariantProps<typeof toggleVariants>['size']

const ToggleGroupContext = React.createContext<{ size: Size; glides: boolean }>({ size: 'default', glides: false })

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
      className={cn('relative inline-flex w-fit flex-wrap items-center gap-0.5 rounded-key bg-groove p-0.5 [--bank-edge:--spacing(1)]', className)}
      {...props}
    >
      {!props.multiple && <Glide on="[data-slot=toggle-group-item][data-pressed]" className="tile-raised" />}
      <ToggleGroupContext.Provider value={{ size, glides: !props.multiple }}>{children}</ToggleGroupContext.Provider>
    </ToggleGroupPrimitive>
  )
}

function ToggleGroupItem<Value extends string>({ className, size, ...props }: TogglePrimitive.Props<Value> & { size?: Size }) {
  const context = React.useContext(ToggleGroupContext)
  return (
    <TogglePrimitive
      data-slot="toggle-group-item"
      className={cn(toggleVariants({ variant: context.glides ? 'bank' : 'default', size: size ?? context.size }), 'focus-visible:z-10', className)}
      {...props}
    />
  )
}

export { ToggleGroup, ToggleGroupItem }
