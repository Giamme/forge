import type * as React from 'react'
import { useGrows } from '@/lib/grows'
import { cn } from '@/lib/utils'
import { AS_TYPED, fieldVariants } from './input'

// `code` as an Input has it.
function Textarea({ className, code, ...props }: React.ComponentProps<'textarea'> & { code?: boolean }) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldVariants(), 'h-auto resize-y px-2.5 py-2 leading-[1.4]', code && 'font-mono text-[12px]', className)}
      {...(code && AS_TYPED)}
      {...props}
    />
  )
}

// GrowingTextarea is as high as the words in it, from its rows up to its max-height.
function GrowingTextarea({ value, className, ...props }: Omit<React.ComponentProps<typeof Textarea>, 'ref' | 'value'> & { value: string }) {
  return <Textarea ref={useGrows(value)} value={value} className={cn('resize-none', className)} {...props} />
}

export { GrowingTextarea, Textarea }
