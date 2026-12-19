// shadcn's Native Select: the platform's own select, as a Forge field with Forge's chevron.
import type * as React from 'react'
import { type VariantProps } from 'class-variance-authority'
import { Icon } from '@/components/icons'
import { cn } from '@/lib/utils'
import { fieldVariants } from './input'

function NativeSelect({
  className,
  size = 'default',
  ...props
}: Omit<React.ComponentProps<'select'>, 'size'> & VariantProps<typeof fieldVariants>) {
  return (
    <div data-slot="native-select-wrapper" className="relative inline-flex w-fit min-w-0">
      <select
        data-slot="native-select"
        className={cn(fieldVariants({ size }), 'w-full cursor-pointer appearance-none pr-7', className)}
        {...props}
      />
      <Icon
        name="chev-d"
        size={14}
        className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  )
}

function NativeSelectOption(props: React.ComponentProps<'option'>) {
  return <option data-slot="native-select-option" {...props} />
}

export { NativeSelect, NativeSelectOption }
