// shadcn's Native Select: the platform's own select, as a Forge field with Forge's chevron. It opens a list as a key does,
// so it answers the pointer as one.
import type * as React from 'react'
import { type VariantProps } from 'class-variance-authority'
import { Icon } from '@/components/icons'
import { cn } from '@/lib/utils'
import { fieldVariants } from './input'

// wide: it fills the room it is given, as a field of a form does; else it is as wide as its longest choice.
function NativeSelect({
  className,
  size = 'default',
  wide = false,
  ...props
}: Omit<React.ComponentProps<'select'>, 'size'> & VariantProps<typeof fieldVariants> & { wide?: boolean }) {
  return (
    <div data-slot="native-select-wrapper" className={cn('relative inline-flex min-w-0', wide ? 'w-full' : 'w-fit')}>
      <select
        data-slot="native-select"
        className={cn(fieldVariants({ size }), 'w-full cursor-pointer appearance-none truncate pr-7 transition-[border-color,box-shadow,background-color] not-disabled:hover:bg-key-hover', className)}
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
