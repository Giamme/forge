// A field or column label: label-small, sentence case in the body face, muted.
import type * as React from 'react'
import { cn } from '@/lib/utils'

function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return (
    <label
      data-slot="label"
      className={cn('label-small text-muted-foreground select-none', className)}
      {...props}
    />
  )
}

export { Label }
