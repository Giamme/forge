import type * as React from 'react'
import { cn } from '@/lib/utils'
import { fieldVariants } from './input'

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldVariants(), 'h-auto resize-y px-2.5 py-2 leading-[1.4]', className)}
      {...props}
    />
  )
}

export { Textarea }
